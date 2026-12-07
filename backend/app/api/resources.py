from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.custom_resources import normalize_url
from app.automation.course_fetcher import discover_courses
from app.db import get_session, refresh_gap_resources
from app.grill.gaps import resource_dto, resource_rank
from app.models import CustomResource, Resource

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


class DiscoverBody(BaseModel):
    query: str = Field(min_length=1, max_length=80)
    include_bilibili: bool = True
    include_github: bool = True
    max_results: int = Field(default=8, ge=1, le=16)


class AdoptCourseItem(BaseModel):
    id: str
    title: str = Field(min_length=2, max_length=120)
    url: str = Field(min_length=8, max_length=500)
    type: str = "video"
    skill_tags: list[str] = Field(default_factory=list, max_length=6)
    quality_tier: str = "B"
    est_hours: float = 1.0
    platform: str = "bilibili"
    lang: str = "zh"
    author: str = ""
    episodes: int = 0


class AdoptCoursesBody(BaseModel):
    items: list[AdoptCourseItem] = Field(min_length=1, max_length=30)
    target: str = "library"  # library | custom


@router.post("/discover")
async def discover_public_courses(body: DiscoverBody, session: AsyncSession = Depends(get_session)):
    """零幻觉公开找课：仅返回经 B 站 view / GitHub API 实测验真的课程候选。"""
    existing = {
        normalize_url(u)
        for u in list((await session.scalars(select(Resource.url))).all())
        + list((await session.scalars(select(CustomResource.url))).all())
    }
    return await discover_courses(
        body.query,
        existing,
        include_bilibili=body.include_bilibili,
        include_github=body.include_github,
        max_results=body.max_results,
    )


@router.post("/discover/adopt", status_code=201)
async def adopt_discovered_courses(body: AdoptCoursesBody, session: AsyncSession = Depends(get_session)):
    from app.api.profiles import new_id

    existing_urls = {normalize_url(u) for u in (await session.scalars(select(Resource.url))).all()}
    custom_urls = {normalize_url(u) for u in (await session.scalars(select(CustomResource.url))).all()}
    added = skipped = 0
    created_items: list[dict] = []
    for item in body.items:
        host = (urlsplit(item.url).hostname or "").lower()
        if not (host.endswith("bilibili.com") or host == "github.com"):
            skipped += 1
            continue
        key = normalize_url(item.url)
        if body.target == "custom":
            if key in custom_urls:
                skipped += 1
                continue
            row = CustomResource(
                id=new_id("cus"),
                title=item.title.strip()[:120],
                url=key,
                type=item.type if item.type in ("video", "course", "doc", "practice") else "video",
                skill_tags=[t.strip().lower() for t in item.skill_tags if t.strip()][:6],
                est_hours=max(0.1, round(item.est_hours, 1)),
                platform="custom",
                lang=item.lang or "zh",
                author=item.author[:60],
                note="自动发现验真入库",
            )
            session.add(row)
            custom_urls.add(key)
            created_items.append(resource_dto(row))
            added += 1
        else:
            if key in existing_urls:
                skipped += 1
                continue
            rid = item.id[:32] if item.id else new_id("res")
            if await session.get(Resource, rid):
                rid = new_id("res")
            row = Resource(
                id=rid,
                title=item.title.strip()[:180],
                url=key,
                type=item.type if item.type in ("video", "course", "doc", "practice") else "video",
                skill_tags=[t.strip().lower() for t in item.skill_tags if t.strip()][:6],
                quality_tier=item.quality_tier if item.quality_tier in ("A", "B", "C") else "B",
                est_hours=max(0.1, round(item.est_hours, 1)),
                platform=item.platform if item.platform in ("bilibili", "github", "docs", "course") else "bilibili",
                lang=item.lang or "zh",
                author=item.author[:80],
                episodes=max(0, item.episodes),
                origin="discovered",
            )
            session.add(row)
            existing_urls.add(key)
            created_items.append(resource_dto(row))
            added += 1
    await session.commit()
    if body.target != "custom" and added > 0:
        await refresh_gap_resources(session)
    return {"added": added, "skipped": skipped, "items": created_items}