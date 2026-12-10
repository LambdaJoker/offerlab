import base64
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.llm.resume_parse import extract_docx_bytes, normalize_parsed_resume, parse_multimodal_resume
from app.models import (
    Application,
    DebriefItem,
    ExamPoint,
    GapItem,
    GrillSession,
    GrillTurn,
    InterviewSession,
    InterviewTrack,
    JdTarget,
    Profile,
    Resume,
    SkillGraph,
)
from app.schemas.profile import ProfileCreate, ProfileOut, ProfileUpdate, RollbackRequest
from app.schemas.resume import Resume as ResumeSchema
from app.schemas.resume import empty_resume

router = APIRouter(prefix="/api/profiles", tags=["profiles"])
resume_parse_router = APIRouter(prefix="/api/resumes", tags=["profiles"])


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:12]}"


def profile_out(p: Profile) -> ProfileOut:
    return ProfileOut(id=p.id, name=p.name, target_role=p.target_role, created_at=p.created_at.isoformat())


async def get_profile_or_404(session: AsyncSession, profile_id: str) -> Profile:
    p = await session.get(Profile, profile_id)
    if p is None:
        raise HTTPException(404, f"档案不存在: {profile_id}")
    return p


async def latest_resume(session: AsyncSession, profile_id: str) -> Resume | None:
    stmt = select(Resume).where(Resume.profile_id == profile_id).order_by(Resume.version.desc()).limit(1)
    return (await session.execute(stmt)).scalar_one_or_none()


async def _hydrate_skills(session: AsyncSession, profile_id: str, data: dict) -> dict:
    skills = data.get("skills")
    if not skills:
        return data
    rows = (await session.scalars(select(SkillGraph).where(SkillGraph.profile_id == profile_id))).all()
    by_id = {r.skill_id: r for r in rows if r.verified}
    if not by_id:
        return data
    changed = False
    out_skills = []
    for s in skills:
        sg = by_id.get(s.get("id"))
        if sg and not s.get("verifiedLevel"):
            s = {**s, "verifiedLevel": sg.verified, "lastVerifiedAt": s.get("lastVerifiedAt") or sg.updated_at.date().isoformat()}
            changed = True
        out_skills.append(s)
    return {**data, "skills": out_skills} if changed else data


async def save_resume_version(session: AsyncSession, profile_id: str, data: dict) -> Resume:
    data = await _hydrate_skills(session, profile_id, data)
    max_ver = (
        await session.execute(select(func.max(Resume.version)).where(Resume.profile_id == profile_id))
    ).scalar()
    row = Resume(id=new_id("rs"), profile_id=profile_id, json=data, version=(max_ver or 0) + 1)
    session.add(row)
    await sync_skill_graph(session, profile_id, data)
    await session.commit()
    return row


async def sync_skill_graph(session: AsyncSession, profile_id: str, data: dict) -> None:
    parsed = ResumeSchema.model_validate(data)
    for s in parsed.skills:
        stmt = select(SkillGraph).where(SkillGraph.profile_id == profile_id, SkillGraph.skill_id == s.id)
        row = (await session.execute(stmt)).scalar_one_or_none()
        if row is None:
            session.add(
                SkillGraph(
                    id=new_id("sg"), profile_id=profile_id, skill_id=s.id,
                    claimed=s.claimedLevel, verified=s.verifiedLevel,
                )
            )
        else:
            row.claimed = s.claimedLevel
            if s.verifiedLevel:
                row.verified = s.verifiedLevel
            row.updated_at = datetime.now(timezone.utc)


@router.get("", response_model=list[ProfileOut])
async def list_profiles(session: AsyncSession = Depends(get_session)):
    rows = (await session.execute(select(Profile).order_by(Profile.created_at))).scalars().all()
    return [profile_out(p) for p in rows]


@router.post("", response_model=ProfileOut, status_code=201)
async def create_profile(body: ProfileCreate, session: AsyncSession = Depends(get_session)):
    p = Profile(id=new_id("pf"), name=body.name, target_role=body.target_role)
    session.add(p)
    await session.flush()
    session.add(
        Resume(id=new_id("rs"), profile_id=p.id, json=empty_resume(body.name, p.id), version=1)
    )
    await session.commit()
    return profile_out(p)


@router.get("/{profile_id}", response_model=ProfileOut)
async def get_profile(profile_id: str, session: AsyncSession = Depends(get_session)):
    return profile_out(await get_profile_or_404(session, profile_id))


@router.put("/{profile_id}", response_model=ProfileOut)
async def update_profile(profile_id: str, body: ProfileUpdate, session: AsyncSession = Depends(get_session)):
    p = await get_profile_or_404(session, profile_id)
    if body.name is not None:
        p.name = body.name
    if body.target_role is not None:
        p.target_role = body.target_role
    await session.commit()
    return profile_out(p)


@router.delete("/{profile_id}", status_code=204)
async def delete_profile(profile_id: str, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, profile_id)
    session_ids = select(GrillSession.id).where(GrillSession.profile_id == profile_id)
    await session.execute(delete(GrillTurn).where(GrillTurn.session_id.in_(session_ids)))
    await session.execute(delete(ExamPoint).where(ExamPoint.session_id.in_(session_ids)))
    for model in (
        GrillSession,
        InterviewSession,
        Resume,
        JdTarget,
        SkillGraph,
        GapItem,
        DebriefItem,
        Application,
        InterviewTrack,
    ):
        await session.execute(delete(model).where(model.profile_id == profile_id))
    await session.execute(delete(Profile).where(Profile.id == profile_id))
    await session.commit()


@router.get("/{profile_id}/resume")
async def get_resume(profile_id: str, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, profile_id)
    row = await latest_resume(session, profile_id)
    if row is None:
        raise HTTPException(404, "该档案还没有简历")
    return await _hydrate_skills(session, profile_id, row.json)


@router.put("/{profile_id}/resume")
async def put_resume(profile_id: str, body: ResumeSchema, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, profile_id)
    data = body.model_dump(by_alias=True)
    data["x-meta"]["profileId"] = profile_id
    data["x-meta"]["updatedAt"] = datetime.now(timezone.utc).isoformat()
    row = await save_resume_version(session, profile_id, data)
    return {"version": row.version, "resume": row.json}


@router.post("/{profile_id}/resume/import")
async def import_resume(profile_id: str, body: ResumeSchema, session: AsyncSession = Depends(get_session)):
    return await put_resume(profile_id, body, session)


@router.get("/{profile_id}/resume/export")
async def export_resume(profile_id: str, session: AsyncSession = Depends(get_session)):
    p = await get_profile_or_404(session, profile_id)
    row = await latest_resume(session, profile_id)
    if row is None:
        raise HTTPException(404, "该档案还没有简历")
    return JSONResponse(
        row.json,
        headers={"Content-Disposition": f'attachment; filename="{p.id}-resume.json"'},
    )


@router.get("/{profile_id}/resume/versions")
async def list_versions(profile_id: str, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, profile_id)
    stmt = select(Resume).where(Resume.profile_id == profile_id).order_by(Resume.version.desc())
    rows = (await session.execute(stmt)).scalars().all()
    return [{"id": r.id, "version": r.version, "created_at": r.created_at.isoformat()} for r in rows]


@router.get("/{profile_id}/resume/versions/{version_id}")
async def get_version(profile_id: str, version_id: str, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, profile_id)
    target = await session.get(Resume, version_id)
    if target is None or target.profile_id != profile_id:
        raise HTTPException(404, f"版本不存在: {version_id}")
    return {"id": target.id, "version": target.version, "created_at": target.created_at.isoformat(), "resume": target.json}


@router.post("/{profile_id}/resume/rollback")
async def rollback_resume(profile_id: str, body: RollbackRequest, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, profile_id)
    target = await session.get(Resume, body.version_id)
    if target is None or target.profile_id != profile_id:
        raise HTTPException(404, f"版本不存在: {body.version_id}")
    row = await save_resume_version(session, profile_id, target.json)
    return {"version": row.version, "resume": row.json}


class ResumeParseRequest(BaseModel):
    text: str = ""
    images: list[str] = []
    raw_json: dict | None = None
    docx_base64: str = ""
    profile_id: str = ""


@resume_parse_router.post("/parse")
async def parse_resume_attachment(body: ResumeParseRequest):
    if body.raw_json and isinstance(body.raw_json, dict):
        try:
            normalized = normalize_parsed_resume(body.raw_json, profile_id=body.profile_id)
            return {"resume": normalized, "mode": "json", "note": "已解析并校验 JSON 简历结构"}
        except Exception as e:  # noqa: BLE001
            raise HTTPException(422, f"JSON 简历结构无效：{e}") from e

    text = body.text.strip()
    if not text and body.docx_base64:
        try:
            text = extract_docx_bytes(base64.b64decode(body.docx_base64))
        except Exception as e:  # noqa: BLE001
            raise HTTPException(422, str(e)) from e

    try:
        return await parse_multimodal_resume(text=text, images=body.images, profile_id=body.profile_id)
    except (ValueError, RuntimeError) as e:
        raise HTTPException(400, str(e)) from e