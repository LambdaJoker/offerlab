"""模拟面试 API（§2.5 / §5.4）。"""
import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sse_starlette.sse import EventSourceResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404
from app.db import get_session
from app.grill import manager
from app.interview import engine
from app.models import InterviewSession, JdTarget, QuestionBank

router = APIRouter(prefix="/api/interview", tags=["interview"])


class StartRequest(BaseModel):
    profile_id: str
    jd_id: str | None = None
    role_tag: str = "ai"


class AnswerRequest(BaseModel):
    answer: str


@router.post("/sessions")
async def start(body: StartRequest, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, body.profile_id)
    jd_tags: list[str] = []
    if body.jd_id:
        jd = await db.get(JdTarget, body.jd_id)
        if jd and jd.profile_id == body.profile_id and jd.structured_json:
            jd_tags = jd.structured_json.get("required_skills", [])
    session = InterviewSession(id=engine.new_id("is"), profile_id=body.profile_id, jd_id=body.jd_id)
    session.stage_state = {
        "role_tag": body.role_tag, "jd_tags": jd_tags, "stage_idx": 0, "turns": 0, "stage_round": 1,
        "current_question": "", "current_point_tags": [], "history": [],
        "stages": [{"id": i, "label": l, "status": "pending", "score": None, "comment": "", "issues": [], "rounds": []} for i, l in engine.STAGES],
    }
    session.status = "opening"
    db.add(session)
    await db.commit()
    await engine.opening(db, session)
    return {"session_id": session.id, "status": session.status}


@router.get("/sessions")
async def list_sessions(
    profile_id: str, limit: int = 50, offset: int = 0, db: AsyncSession = Depends(get_session)
):
    """会话历史按时间倒序分页：一份档案练久了也不会一次把全部记录拉回来。"""
    await get_profile_or_404(db, profile_id)
    rows = (await db.scalars(
        select(InterviewSession)
        .where(InterviewSession.profile_id == profile_id)
        .order_by(InterviewSession.created_at.desc())
        .limit(max(1, min(limit, 200)))
        .offset(max(0, offset))
    )).all()
    return [{"id": s.id, "status": s.status, "created_at": s.created_at.isoformat()} for s in rows]


@router.get("/bank-preview")
async def bank_preview(role_tag: str = "ai", db: AsyncSession = Depends(get_session)):
    rows = (await db.scalars(select(QuestionBank).where(QuestionBank.role_tag == role_tag))).all()
    by_stage: dict[str, int] = {}
    tags: list[str] = []
    for r in rows:
        by_stage[r.stage] = by_stage.get(r.stage, 0) + 1
        for t in r.point_tags or []:
            if t not in tags:
                tags.append(t)
    return {"role_tag": role_tag, "total": len(rows), "by_stage": by_stage, "tags": tags[:8]}


@router.get("/sessions/{sid}/stream")
async def stream(sid: str, db: AsyncSession = Depends(get_session)):
    session = await db.get(InterviewSession, sid)
    if session is None:
        raise HTTPException(404, "会话不存在")

    async def gen():
        async for item in manager.subscribe(sid):
            yield {"event": item["event"], "data": json.dumps(item["data"], ensure_ascii=False)}

    return EventSourceResponse(gen())


@router.post("/sessions/{sid}/answer")
async def answer(sid: str, body: AnswerRequest, db: AsyncSession = Depends(get_session)):
    session = await db.get(InterviewSession, sid)
    if session is None:
        raise HTTPException(404, "会话不存在")
    if session.status != "probing":
        raise HTTPException(400, f"当前状态不可作答: {session.status}")
    ended = await engine.process_answer(db, session, body.answer)
    return {"ended": ended, "status": session.status}


@router.post("/sessions/{sid}/skip")
async def skip(sid: str, db: AsyncSession = Depends(get_session)):
    session = await db.get(InterviewSession, sid)
    if session is None:
        raise HTTPException(404, "会话不存在")
    if session.status != "probing":
        raise HTTPException(400, f"当前状态不可跳过: {session.status}")
    ended = await engine.skip_stage(db, session)
    return {"ended": ended, "status": session.status}


@router.get("/sessions/{sid}/report")
async def report(sid: str, db: AsyncSession = Depends(get_session)):
    session = await db.get(InterviewSession, sid)
    if session is None:
        raise HTTPException(404, "会话不存在")
    if session.report_json is None:
        raise HTTPException(400, "报告尚未生成")
    return session.report_json


@router.delete("/sessions/{sid}", status_code=204)
async def delete_session(sid: str, db: AsyncSession = Depends(get_session)):
    from sqlalchemy import delete
    from app.models import GapItem

    session = await db.get(InterviewSession, sid)
    if session is None:
        raise HTTPException(404, "会话不存在")
    await db.execute(delete(GapItem).where(GapItem.source_session_id == sid))
    await db.delete(session)
    await db.commit()