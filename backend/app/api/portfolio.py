"""作品集顾问：对照 JD/缺口推荐可补上的精选项目（§2.6）。"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, latest_resume
from app.db import get_session
from app.grill.gaps import gap_context, resource_dto, search_resources, tags_for_gap
from app.models import GapItem, JdTarget, PortfolioProject, Resource

router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])

_STRONG = {"精通", "熟悉"}


async def _tutorials(db: AsyncSession, p: PortfolioProject) -> list[dict]:
    """B站中文精品视频课在前，项目自带的精选文档在后（去重，最多 4 条）。"""
    by_id = {r.id: r for r in (await db.scalars(
        select(Resource).where(Resource.id.in_(p.tutorial_resource_ids)))).all()}
    docs = [by_id[i] for i in p.tutorial_resource_ids if i in by_id]
    vids = await search_resources(db, p.covers_skills, limit=2, budget=60.0)
    seen = {r.id for r in vids}
    rows = vids + [r for r in docs if r.id not in seen]
    return [resource_dto(r) for r in rows[:4]]


@router.get("/advice")
async def advice(profile_id: str, jd_id: str | None = None, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, profile_id)
    row = await latest_resume(db, profile_id)
    skills = row.json.get("skills", []) if row else []

    missing: list[str] = []
    if jd_id:
        jd = await db.get(JdTarget, jd_id)
        if jd is None or jd.profile_id != profile_id:
            raise HTTPException(404, "JD not found")
        for req in (jd.structured_json or {}).get("required_skills", []):
            rl = req.lower()
            hit = next((s for s in skills if rl in s["name"].lower() or s["name"].lower() in rl), None)
            if hit is None or hit.get("verifiedLevel", "") not in _STRONG:
                missing.append(rl)
    else:
        gaps = (await db.scalars(select(GapItem).where(GapItem.profile_id == profile_id, GapItem.status == "open"))).all()
        seen_tags: set[str] = set()
        for g in gaps:
            text, missed, _ = await gap_context(db, g)
            for tag in tags_for_gap(g.skill_id, text, missed):
                if tag not in seen_tags:
                    seen_tags.add(tag)
                    missing.append(tag)

    projects = (await db.scalars(select(PortfolioProject))).all()
    wanted = set(missing)

    def overlap(p: PortfolioProject) -> int:
        return len(wanted & {t.lower() for t in p.covers_skills})

    ranked = sorted([p for p in projects if overlap(p) > 0], key=overlap, reverse=True)[:6]
    if not ranked:
        ranked = sorted(projects, key=lambda p: p.est_days)[:6]
    out = []
    for p in ranked:
        out.append({"id": p.id, "title": p.title, "difficulty": p.difficulty, "est_days": p.est_days,
                    "covers_skills": p.covers_skills, "acceptance": p.acceptance,
                    "covers_missing": sorted(wanted & {t.lower() for t in p.covers_skills}),
                    "tutorials": await _tutorials(db, p)})
    return {"missing": sorted(wanted), "projects": out}


@router.get("/projects")
async def list_projects(db: AsyncSession = Depends(get_session)):
    projects = (await db.scalars(select(PortfolioProject).order_by(PortfolioProject.id))).all()
    out = []
    for p in projects:
        out.append({"id": p.id, "title": p.title, "difficulty": p.difficulty, "est_days": p.est_days,
                    "covers_skills": p.covers_skills, "acceptance": p.acceptance,
                    "covers_missing": [], "tutorials": await _tutorials(db, p)})
    return out