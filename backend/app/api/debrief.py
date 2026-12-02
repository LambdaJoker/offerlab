"""面试复盘 API（P2）：录入真实面试被问倒的题 → 缺口模型 → 定向补课（真实资源，库外只给关键词）。"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, new_id
from app.db import get_session
from app.grill.gaps import resource_dto, search_resources, tags_for_text
from app.models import DebriefItem, Resource

router = APIRouter(prefix="/api/profiles", tags=["debrief"])


class DebriefCreate(BaseModel):
    question: str
    answer: str = ""
    company: str = ""


class DebriefPatch(BaseModel):
    status: str


async def _dto(db: AsyncSession, d: DebriefItem) -> dict:
    rows = (await db.scalars(select(Resource).where(Resource.id.in_(d.resource_ids)))).all() if d.resource_ids else []
    if not rows:
        rows = await search_resources(db, d.tags)
    return {
        "id": d.id, "question": d.question, "answer": d.answer, "company": d.company,
        "status": d.status, "tags": d.tags, "created_at": d.created_at.isoformat(),
        "resources": [resource_dto(r) for r in rows],
        "est_hours": round(sum(r.est_hours for r in rows), 1),
        "search_keywords": [] if rows else d.tags,
    }


@router.post("/{pid}/debrief")
async def create_debrief(pid: str, body: DebriefCreate, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    if not body.question.strip():
        raise HTTPException(422, "题目不能为空")
    tags = tags_for_text(body.question + " " + body.answer)
    resources = await search_resources(db, tags)
    d = DebriefItem(id=new_id("db"), profile_id=pid, question=body.question.strip(),
                    answer=body.answer.strip(), company=body.company.strip(),
                    tags=tags, resource_ids=[r.id for r in resources], status="open")
    db.add(d)
    await db.commit()
    return await _dto(db, d)


@router.get("/{pid}/debrief")
async def list_debrief(pid: str, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    rows = (await db.scalars(select(DebriefItem).where(DebriefItem.profile_id == pid).order_by(DebriefItem.created_at.desc()))).all()
    return [await _dto(db, d) for d in rows]


@router.patch("/{pid}/debrief/{did}")
async def patch_debrief(pid: str, did: str, body: DebriefPatch, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    d = await db.get(DebriefItem, did)
    if d is None or d.profile_id != pid:
        raise HTTPException(404, "复盘条目不存在")
    if body.status not in ("open", "done"):
        raise HTTPException(422, "status must be open|done")
    d.status = body.status
    await db.commit()
    return {"id": d.id, "status": d.status}


@router.delete("/{pid}/debrief/{did}", status_code=204)
async def delete_debrief(pid: str, did: str, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    d = await db.get(DebriefItem, did)
    if d is None or d.profile_id != pid:
        raise HTTPException(404, "复盘条目不存在")
    await db.delete(d)
    await db.commit()