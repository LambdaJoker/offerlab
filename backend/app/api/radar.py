"""实习雷达 API：JD 提取 / 双匹配分 / 投递看板 / 全网公开源抓取池（§2.4）。"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, latest_resume, new_id
from app.automation.jd_scheduler import (
    crawl_and_store,
    fetch_jd_from_url,
    get_jd_schedule,
    resume_skill_tokens,
    save_jd_schedule,
    score_pool_job,
)
from app.crawl import BLOCKED, SOURCES
from app.db import get_session
from app.llm.jd import extract_jd
from app.models import Application, JdPool, JdTarget

router = APIRouter(tags=["radar"])

_LEVEL_W = {"精通": 1.0, "熟悉": 0.7, "了解": 0.4, "薄弱": 0.1}


class JdExtract(BaseModel):
    profile_id: str
    raw_text: str


class AppCreate(BaseModel):
    jd_id: str
    stage: str = "want"
    note: str = ""


class AppPatch(BaseModel):
    stage: str | None = None
    note: str | None = None


@router.post("/api/jds/extract")
async def jd_extract(body: JdExtract, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, body.profile_id)
    structured = await extract_jd(body.raw_text)
    row = JdTarget(id=new_id("jd"), profile_id=body.profile_id, raw_text=body.raw_text, structured_json=structured)
    db.add(row)
    await db.commit()
    return {"jd_id": row.id, "structured": structured}


@router.get("/api/profiles/{pid}/jds")
async def list_jds(pid: str, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    rows = (await db.scalars(select(JdTarget).where(JdTarget.profile_id == pid).order_by(JdTarget.created_at.desc()))).all()
    return [{"id": r.id, "structured": r.structured_json, "created_at": r.created_at.isoformat()} for r in rows]


@router.delete("/api/profiles/{pid}/jds/{jd_id}", status_code=204)
async def delete_jd(pid: str, jd_id: str, db: AsyncSession = Depends(get_session)):
    from sqlalchemy import delete

    await get_profile_or_404(db, pid)
    jd = await db.get(JdTarget, jd_id)
    if jd is None or jd.profile_id != pid:
        raise HTTPException(404, "JD not found")
    await db.execute(delete(Application).where(Application.profile_id == pid, Application.jd_id == jd_id))
    await db.delete(jd)
    await db.commit()


def _match(required: list[str], skills: list[dict], field: str) -> tuple[float, list[dict]]:
    detail = []
    total = 0.0
    for req in required:
        rl = req.lower()
        hit = next((s for s in skills if rl in s["name"].lower() or s["name"].lower() in rl), None)
        level = (hit or {}).get(field, "") or ""
        w = _LEVEL_W.get(level, 0.0)
        total += w
        detail.append({"skill": req, "level": level or "缺失", "weight": w})
    score = round(100 * total / len(required)) if required else 0
    return score, detail


@router.get("/api/profiles/{pid}/match/{jd_id}")
async def match(pid: str, jd_id: str, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    jd = await db.get(JdTarget, jd_id)
    if jd is None or jd.profile_id != pid:
        raise HTTPException(404, "JD not found")
    row = await latest_resume(db, pid)
    skills = row.json.get("skills", []) if row else []
    req = (jd.structured_json or {}).get("required_skills", [])
    claimed, c_detail = _match(req, skills, "claimedLevel")
    verified, v_detail = _match(req, skills, "verifiedLevel")
    return {"claimed_score": claimed, "verified_score": verified,
            "claimed_detail": c_detail, "verified_detail": v_detail,
            "missing": [d["skill"] for d in v_detail if d["weight"] == 0]}


@router.get("/api/profiles/{pid}/applications")
async def list_apps(pid: str, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    rows = (await db.scalars(select(Application).where(Application.profile_id == pid).order_by(Application.updated_at.desc()))).all()
    out = []
    for a in rows:
        jd = await db.get(JdTarget, a.jd_id)
        out.append({"id": a.id, "jd_id": a.jd_id, "stage": a.stage, "note": a.note,
                    "title": (jd.structured_json or {}).get("title", "") if jd else "",
                    "updated_at": a.updated_at.isoformat()})
    return out


@router.post("/api/profiles/{pid}/applications", status_code=201)
async def create_app(pid: str, body: AppCreate, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    jd = await db.get(JdTarget, body.jd_id)
    if jd is None or jd.profile_id != pid:
        raise HTTPException(404, "JD not found")
    a = Application(id=new_id("ap"), profile_id=pid, jd_id=body.jd_id, stage=body.stage, note=body.note)
    db.add(a)
    await db.commit()
    return {"id": a.id, "stage": a.stage}


@router.patch("/api/profiles/{pid}/applications/{aid}")
async def patch_app(pid: str, aid: str, body: AppPatch, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    a = await db.get(Application, aid)
    if a is None or a.profile_id != pid:
        raise HTTPException(404, "application not found")
    if body.stage is not None:
        a.stage = body.stage
    if body.note is not None:
        a.note = body.note
    await db.commit()
    return {"id": a.id, "stage": a.stage, "note": a.note}


@router.delete("/api/profiles/{pid}/applications/{aid}", status_code=204)
async def delete_app(pid: str, aid: str, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    a = await db.get(Application, aid)
    if a is None or a.profile_id != pid:
        raise HTTPException(404, "application not found")
    await db.delete(a)
    await db.commit()


class CrawlRequest(BaseModel):
    query: str = "ai"
    sources: list[str] = []


class SchedulePatch(BaseModel):
    enabled: bool | None = None
    interval_hours: int | None = None
    query: str | None = None
    sources: list[str] | None = None


class FetchUrlRequest(BaseModel):
    url: str
    profile_id: str | None = None
    adopt: bool = False


class AdoptRequest(BaseModel):
    profile_id: str


def _pool_dto(r: JdPool, tokens: list[str] | None = None) -> dict:
    meta = SOURCES.get(r.source, {})
    score, matched = score_pool_job(r, tokens or [])
    return {"id": r.id, "source": r.source, "source_label": meta.get("label", r.source),
            "region": meta.get("region", "global"),
            "source_url": r.source_url, "company": r.company, "title": r.title, "location": r.location,
            "salary": r.salary, "tags": r.tags, "posted_at": r.posted_at.isoformat() if r.posted_at else None,
            "fetched_at": r.fetched_at.isoformat(),
            "fit_score": score, "matched_skills": matched}


@router.get("/api/jd-pool")
async def list_pool(source: str = "", q: str = "", profile_id: str = "", sort: str = "",
                    limit: int = 200, db: AsyncSession = Depends(get_session)):
    stmt = select(JdPool).order_by(JdPool.fetched_at.desc(), JdPool.posted_at.desc().nullslast())
    if source:
        stmt = stmt.where(JdPool.source == source)
    rows = (await db.scalars(stmt)).all()
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in f"{r.title} {r.company} {' '.join(r.tags)}".lower()]
    tokens: list[str] = []
    if profile_id:
        res_row = await latest_resume(db, profile_id)
        tokens = resume_skill_tokens(res_row.json if res_row else None)
    dtos = [_pool_dto(r, tokens) for r in rows]
    if sort == "fit" and tokens:
        dtos.sort(key=lambda d: (-d["fit_score"], d["fetched_at"] or ""), reverse=False)
    schedule = await get_jd_schedule(db)
    return {"sources": [{"id": k, **v} for k, v in SOURCES.items()],
            "blocked": [{"id": k, **v} for k, v in BLOCKED.items()],
            "schedule": schedule,
            "total": len(dtos), "jobs": dtos[:limit]}


@router.post("/api/jd-pool/crawl")
async def crawl_pool(body: CrawlRequest, db: AsyncSession = Depends(get_session)):
    res = await crawl_and_store(db, body.query, body.sources)
    await save_jd_schedule(db, {
        "last_run_at": datetime.now(timezone.utc).isoformat(),
        "last_added": res["added"],
        "last_updated": res["updated"],
        "last_error": "",
    })
    return res


@router.get("/api/jd-pool/schedule")
async def read_schedule(db: AsyncSession = Depends(get_session)):
    return await get_jd_schedule(db)


@router.put("/api/jd-pool/schedule")
async def update_schedule(body: SchedulePatch, db: AsyncSession = Depends(get_session)):
    return await save_jd_schedule(db, body.model_dump(exclude_none=True))


@router.post("/api/jd-pool/fetch-url")
async def fetch_pool_url(body: FetchUrlRequest, db: AsyncSession = Depends(get_session)):
    try:
        res = await fetch_jd_from_url(body.url)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "reason": f"抓取失败：{e}", "url": body.url}
    if not res.get("ok"):
        return res
    if body.adopt and body.profile_id:
        await get_profile_or_404(db, body.profile_id)
        structured = await extract_jd(res["raw_text"])
        if res.get("title") and not structured.get("title"):
            structured["title"] = res["title"]
        if res.get("company") and not structured.get("company"):
            structured["company"] = res["company"]
        row = JdTarget(
            id=new_id("jd"), profile_id=body.profile_id,
            raw_text=res["raw_text"], structured_json=structured,
        )
        db.add(row)
        await db.commit()
        return {**res, "jd_id": row.id, "structured": structured}
    return res


@router.post("/api/jd-pool/{jid}/adopt")
async def adopt_pool(jid: str, body: AdoptRequest, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, body.profile_id)
    row = await db.get(JdPool, jid)
    if row is None:
        raise HTTPException(404, "抓取池岗位不存在")
    structured = await extract_jd(row.raw_text or row.title)
    structured.update({"title": row.title, "company": row.company,
                       "location": row.location or structured.get("location", ""),
                       "salary": row.salary or structured.get("salary", "")})
    if row.tags:
        structured["required_skills"] = list(dict.fromkeys(row.tags + structured.get("required_skills", [])))[:12]
    jd = JdTarget(id=new_id("jd"), profile_id=body.profile_id,
                  raw_text=f"{row.company} · {row.title}\n{row.location} {row.salary}\n来源: {row.source_url}\n\n{row.raw_text}",
                  structured_json=structured)
    db.add(jd)
    await db.commit()
    return {"jd_id": jd.id, "structured": structured}