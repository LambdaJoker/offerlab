"""面试台账 API：时间序记录每家公司的每一轮面试（P3）。"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, new_id
from app.db import get_session
from app.models import InterviewTrack

router = APIRouter(prefix="/api/profiles", tags=["tracks"])

RESULTS = {"ongoing", "offer", "rejected", "withdrawn"}
ROUND_STATUS = {"scheduled", "pending", "passed", "failed"}


class RoundIn(BaseModel):
    name: str
    date: str = ""
    status: str = "scheduled"
    note: str = ""


class TrackIn(BaseModel):
    company: str
    role: str = ""
    channel: str = ""
    applied_at: str = ""
    rounds: list[RoundIn] = []
    result: str = "ongoing"
    note: str = ""


class TrackPatch(BaseModel):
    company: str | None = None
    role: str | None = None
    channel: str | None = None
    applied_at: str | None = None
    rounds: list[RoundIn] | None = None
    result: str | None = None
    note: str | None = None


def _parse_date(s: str) -> datetime:
    if not s:
        return datetime.now(timezone.utc)
    d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _rounds(rs: list[RoundIn]) -> list[dict]:
    out = []
    for r in rs:
        if r.status not in ROUND_STATUS:
            raise HTTPException(422, f"未知轮次状态: {r.status}")
        out.append({"name": r.name.strip()[:20], "date": r.date, "status": r.status, "note": r.note})
    return out


def _dto(t: InterviewTrack) -> dict:
    return {"id": t.id, "company": t.company, "role": t.role, "channel": t.channel,
            "applied_at": t.applied_at.isoformat(), "rounds": t.rounds, "result": t.result,
            "note": t.note, "created_at": t.created_at.isoformat(), "updated_at": t.updated_at.isoformat()}


@router.get("/{pid}/tracks")
async def list_tracks(pid: str, result: str = "", q: str = "", sort: str = "applied_at",
                      order: str = "desc", db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    rows = (await db.scalars(select(InterviewTrack).where(InterviewTrack.profile_id == pid))).all()
    if result:
        rows = [r for r in rows if r.result == result]
    if q:
        ql = q.lower()
        rows = [r for r in rows if ql in f"{r.company} {r.role} {r.channel} {r.note}".lower()]
    key = {"company": lambda r: r.company, "updated_at": lambda r: r.updated_at,
           "rounds": lambda r: len(r.rounds)}.get(sort, lambda r: r.applied_at)
    rows.sort(key=key, reverse=(order != "asc"))
    return [_dto(r) for r in rows]


@router.post("/{pid}/tracks", status_code=201)
async def create_track(pid: str, body: TrackIn, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    if not body.company.strip():
        raise HTTPException(422, "公司名不能为空")
    if body.result not in RESULTS:
        raise HTTPException(422, f"未知结果: {body.result}")
    t = InterviewTrack(id=new_id("tr"), profile_id=pid, company=body.company.strip(), role=body.role,
                       channel=body.channel, applied_at=_parse_date(body.applied_at),
                       rounds=_rounds(body.rounds), result=body.result, note=body.note)
    db.add(t)
    await db.commit()
    return _dto(t)


@router.patch("/{pid}/tracks/{tid}")
async def patch_track(pid: str, tid: str, body: TrackPatch, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    t = await db.get(InterviewTrack, tid)
    if t is None or t.profile_id != pid:
        raise HTTPException(404, "记录不存在")
    if body.company is not None:
        t.company = body.company.strip()
    if body.role is not None:
        t.role = body.role
    if body.channel is not None:
        t.channel = body.channel
    if body.applied_at is not None:
        t.applied_at = _parse_date(body.applied_at)
    if body.rounds is not None:
        t.rounds = _rounds(body.rounds)
    if body.result is not None:
        if body.result not in RESULTS:
            raise HTTPException(422, f"未知结果: {body.result}")
        t.result = body.result
    if body.note is not None:
        t.note = body.note
    t.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return _dto(t)


@router.delete("/{pid}/tracks/{tid}", status_code=204)
async def delete_track(pid: str, tid: str, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    t = await db.get(InterviewTrack, tid)
    if t is None or t.profile_id != pid:
        raise HTTPException(404, "记录不存在")
    await db.delete(t)
    await db.commit()