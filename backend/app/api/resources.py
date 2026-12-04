from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.grill.gaps import resource_dto, resource_rank
from app.models import Resource

router = APIRouter(prefix="/api/resources", tags=["resources"])


@router.get("")
async def list_resources(
    skills: str = Query("", description="逗号分隔的技能标签，如 rag,fastapi"),
    platform: str = Query("", description="bilibili / docs / github / search"),
    lang: str = Query("", description="zh / en"),
    type: str = Query("", description="video / course / doc / practice / video-search"),
    q: str = Query("", description="标题 / UP主 / 技能标签 关键词"),
    offset: int = Query(0, ge=0),
    limit: int = Query(120, ge=1, le=500),
    session: AsyncSession = Depends(get_session),
):
    rows = (await session.scalars(select(Resource))).all()
    wanted = {s.strip().lower() for s in skills.split(",") if s.strip()}
    if wanted:
        rows = [r for r in rows if wanted & {t.lower() for t in r.skill_tags}]
    if platform:
        rows = [r for r in rows if r.platform == platform]
    if lang:
        rows = [r for r in rows if r.lang == lang]
    if type:
        rows = [r for r in rows if r.type == type]
    if q.strip():
        ql = q.strip().lower()
        rows = [r for r in rows if ql in f"{r.title} {r.author} {' '.join(r.skill_tags)}".lower()]
    order = [s.strip().lower() for s in skills.split(",") if s.strip()]
    rows = sorted(rows, key=lambda r: resource_rank(r, order or None))
    total = len(rows)
    page = rows[offset : offset + limit]
    return {"items": [resource_dto(r) for r in page], "total": total, "offset": offset, "limit": limit}