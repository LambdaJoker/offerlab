from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, latest_resume
from app.db import get_session
from app.grill.engine import prepare_focus_items
from app.llm.exam import generate_exam_points
from app.models import JdTarget
from app.schemas.resume import Resume as ResumeSchema

router = APIRouter(prefix="/api/profiles", tags=["exam"])


class ExamPreviewRequest(BaseModel):
    jd_id: str | None = None
    focus: str | None = None


@router.post("/{profile_id}/exam-points/preview")
async def preview_exam_points(
    profile_id: str, body: ExamPreviewRequest, session: AsyncSession = Depends(get_session)
):
    await get_profile_or_404(session, profile_id)
    row = await latest_resume(session, profile_id)
    if row is None:
        raise HTTPException(404, "该档案还没有简历")
    resume = ResumeSchema.model_validate(row.json)
    items, ft, fq = prepare_focus_items(resume.interrogatable_items(), body.focus)

    jd_text = None
    if body.jd_id:
        jd = await session.get(JdTarget, body.jd_id)
        if jd and jd.profile_id == profile_id:
            jd_text = jd.raw_text

    points = await generate_exam_points(items, jd_text)
    if ft and fq:
        for p in points:
            if p["target"] == ft:
                p["points"] = [{"id": "focus-1", "q": fq, "weight": 2}] + p["points"]
                break
    meta = {it["id"]: it for it in items}
    return {"items": [{**p, "text": meta[p["target"]]["text"],
                       "context": meta[p["target"]]["context"],
                       "kind": meta[p["target"]]["kind"]} for p in points]}