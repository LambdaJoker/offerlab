import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sse_starlette.sse import EventSourceResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, latest_resume
from app.db import get_session
from app.grill import engine, manager
from app.models import ExamPoint, GapItem, GrillSession, GrillTurn, JdTarget
from app.schemas.resume import Resume as ResumeSchema

router = APIRouter(prefix="/api/grill", tags=["grill"])


class StartRequest(BaseModel):
    profile_id: str
    difficulty: str = "tech"
    jd_id: str | None = None
    focus: str | None = None


class AnswerRequest(BaseModel):
    answer: str


@router.post("/sessions")
async def start_session(body: StartRequest, db: AsyncSession = Depends(get_session)):
    if body.difficulty not in engine.DIFFICULTY:
        raise HTTPException(400, f"未知难度: {body.difficulty}")
    await get_profile_or_404(db, body.profile_id)
    row = await latest_resume(db, body.profile_id)
    if row is None:
        raise HTTPException(404, "该档案还没有简历")
    resume = ResumeSchema.model_validate(row.json)
    if not resume.interrogatable_items():
        raise HTTPException(400, "简历没有可拷打的条目")

    jd_text = None
    if body.jd_id:
        jd = await db.get(JdTarget, body.jd_id)
        if jd and jd.profile_id == body.profile_id:
            jd_text = jd.raw_text

    session = GrillSession(id=engine.new_id("gs"), profile_id=body.profile_id, jd_id=body.jd_id, difficulty=body.difficulty)
    db.add(session)
    await db.commit()

    await engine.briefing(db, session, resume, jd_text, body.focus)
    await engine.opening(db, session)
    return {"session_id": session.id, "status": session.status}


@router.get("/sessions")
async def list_sessions(profile_id: str, db: AsyncSession = Depends(get_session)):
    from sqlalchemy import select

    await get_profile_or_404(db, profile_id)
    rows = (await db.scalars(
        select(GrillSession).where(GrillSession.profile_id == profile_id).order_by(GrillSession.created_at.desc())
    )).all()
    return [
        {
            "id": s.id,
            "difficulty": s.difficulty,
            "status": s.status,
            "created_at": s.created_at.isoformat(),
            **({"summary": s.report_json.get("summary")} if s.report_json and s.report_json.get("summary") else {}),
        }
        for s in rows
    ]


@router.get("/sessions/{session_id}/stream")
async def stream(session_id: str, db: AsyncSession = Depends(get_session)):
    session = await db.get(GrillSession, session_id)
    if session is None:
        raise HTTPException(404, "会话不存在")

    async def gen():
        async for item in manager.subscribe(session_id):
            yield {"event": item["event"], "data": json.dumps(item["data"], ensure_ascii=False)}

    return EventSourceResponse(gen())


@router.post("/sessions/{session_id}/answer")
async def answer(session_id: str, body: AnswerRequest, db: AsyncSession = Depends(get_session)):
    session = await db.get(GrillSession, session_id)
    if session is None:
        raise HTTPException(404, "会话不存在")
    if session.status != "probing":
        raise HTTPException(400, f"当前状态不可作答: {session.status}")
    ended = await engine.process_answer(db, session, body.answer)
    return {"ended": ended, "status": session.status}


@router.delete("/sessions/{session_id}", status_code=204)
async def delete_session(session_id: str, db: AsyncSession = Depends(get_session)):
    from sqlalchemy import delete, select

    session = await db.get(GrillSession, session_id)
    if session is None:
        raise HTTPException(404, "会话不存在")
    await db.execute(delete(GrillTurn).where(GrillTurn.session_id == session_id))
    await db.execute(delete(ExamPoint).where(ExamPoint.session_id == session_id))
    # 缺口若来自这场拷打，一并清掉，避免留下指向已删除会话的孤儿记录
    await db.execute(delete(GapItem).where(GapItem.source_session_id == session_id))
    await db.execute(delete(GrillSession).where(GrillSession.id == session_id))
    await db.commit()


@router.get("/sessions/{session_id}/report")
async def report(session_id: str, db: AsyncSession = Depends(get_session)):
    session = await db.get(GrillSession, session_id)
    if session is None:
        raise HTTPException(404, "会话不存在")
    if session.report_json is None:
        raise HTTPException(400, "报告尚未生成")
    return session.report_json