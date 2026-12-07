"""面试台账 API：时间序记录每家公司的每一轮面试 + 通知解析 / 邮箱 IMAP 只读同步。"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, new_id
from app.automation.email_sync import (
    default_imap_config,
    fetch_recruitment_notices,
    mask_imap_config,
    test_imap_connection,
)
from app.automation.track_parser import merge_round_into_track, parse_notices
from app.db import get_session
from app.models import AppConfig, InterviewTrack

router = APIRouter(prefix="/api/profiles", tags=["tracks"])
automation_router = APIRouter(prefix="/api/automation", tags=["tracks"])

RESULTS = {"ongoing", "offer", "rejected", "withdrawn"}
ROUND_STATUS = {"scheduled", "pending", "passed", "failed"}
_IMAP_KEY = "imap_config"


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


class ParseNoticeIn(BaseModel):
    text: str
    default_channel: str = ""
    source_url: str = ""
    subject: str = ""


class SyncItemIn(BaseModel):
    company: str
    role: str = ""
    round_name: str = "一面"
    round_status: str = "scheduled"
    date: str = ""
    result: str = "ongoing"
    channel: str = ""
    note: str = ""
    matched_track_id: str | None = None


class ApplySyncIn(BaseModel):
    items: list[SyncItemIn]


class ImapConfigIn(BaseModel):
    preset: str = "qq"
    host: str = "imap.qq.com"
    port: int = 993
    ssl: bool = True
    username: str = ""
    password: str | None = None
    folder: str = "INBOX"
    days: int = 14


class EmailSyncIn(BaseModel):
    days: int | None = None


@router.post("/{pid}/tracks/parse-notice")
async def parse_track_notice(pid: str, body: ParseNoticeIn, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    if not body.text.strip():
        raise HTTPException(422, "请先粘贴通知或页面正文")
    existing = [_dto(r) for r in (await db.scalars(select(InterviewTrack).where(InterviewTrack.profile_id == pid))).all()]
    items = parse_notices(
        body.text,
        subject=body.subject,
        default_channel=body.default_channel,
        source_url=body.source_url,
        existing_tracks=existing,
    )
    return {"items": items}


@router.post("/{pid}/tracks/apply-sync")
async def apply_track_sync(pid: str, body: ApplySyncIn, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    created = updated = 0
    touched_rows: list[InterviewTrack] = []
    now = datetime.now(timezone.utc)
    for item in body.items:
        comp = item.company.strip()
        if not comp:
            continue
        rstatus = item.round_status if item.round_status in ROUND_STATUS else "scheduled"
        res = item.result if item.result in RESULTS else "ongoing"
        payload = {
            "round_name": item.round_name,
            "round_status": rstatus,
            "date": item.date,
            "note": item.note,
        }
        target = await db.get(InterviewTrack, item.matched_track_id) if item.matched_track_id else None
        if target and target.profile_id == pid:
            target.rounds = merge_round_into_track(target.rounds, payload)
            if item.role and not target.role:
                target.role = item.role[:120]
            if item.channel and not target.channel:
                target.channel = item.channel[:40]
            if res in ("offer", "rejected") or target.result == "ongoing":
                target.result = res
            target.updated_at = now
            updated += 1
            touched_rows.append(target)
        else:
            rounds_init = merge_round_into_track([], payload)
            tr = InterviewTrack(
                id=new_id("tr"),
                profile_id=pid,
                company=comp[:120],
                role=item.role[:120],
                channel=(item.channel or "通知同步")[:40],
                applied_at=_parse_date(item.date),
                rounds=rounds_init,
                result=res,
                note=item.note[:200],
            )
            db.add(tr)
            created += 1
            touched_rows.append(tr)
    await db.commit()
    return {"created": created, "updated": updated, "tracks": [_dto(t) for t in touched_rows]}


async def _load_imap_cfg(db: AsyncSession) -> dict:
    row = await db.get(AppConfig, _IMAP_KEY)
    return {**default_imap_config(), **(row.value_json if row else {})}


async def _save_imap_cfg(db: AsyncSession, cfg: dict) -> dict:
    row = await db.get(AppConfig, _IMAP_KEY)
    if row is None:
        row = AppConfig(key=_IMAP_KEY, value_json=cfg)
        db.add(row)
    else:
        row.value_json = cfg
    await db.commit()
    return cfg


@automation_router.get("/imap")
async def get_imap_settings(db: AsyncSession = Depends(get_session)):
    return mask_imap_config(await _load_imap_cfg(db))


@automation_router.put("/imap")
async def put_imap_settings(body: ImapConfigIn, db: AsyncSession = Depends(get_session)):
    cur = await _load_imap_cfg(db)
    next_cfg = {
        **cur,
        "preset": body.preset,
        "host": body.host.strip(),
        "port": max(1, min(65535, body.port)),
        "ssl": body.ssl,
        "username": body.username.strip(),
        "folder": (body.folder or "INBOX").strip(),
        "days": max(1, min(60, body.days)),
        "last_error": "",
    }
    if body.password is not None and body.password.strip():
        next_cfg["password"] = body.password.strip()
    elif body.password == "":
        next_cfg["password"] = ""
    saved = await _save_imap_cfg(db, next_cfg)
    return mask_imap_config(saved)


@automation_router.post("/imap/test")
async def test_imap(body: ImapConfigIn | None = None, db: AsyncSession = Depends(get_session)):
    cur = await _load_imap_cfg(db)
    cfg = {
        **cur,
        **(body.model_dump(exclude_none=True) if body else {}),
    }
    if body and (body.password is None or not body.password.strip()):
        cfg["password"] = cur.get("password", "")
    try:
        return await test_imap_connection(cfg)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"邮箱连接失败：{e}") from e


@router.post("/{pid}/tracks/sync-email")
async def sync_tracks_from_email(pid: str, body: EmailSyncIn | None = None, db: AsyncSession = Depends(get_session)):
    await get_profile_or_404(db, pid)
    cfg = await _load_imap_cfg(db)
    existing = [_dto(r) for r in (await db.scalars(select(InterviewTrack).where(InterviewTrack.profile_id == pid))).all()]
    try:
        res = await fetch_recruitment_notices(cfg, existing, days=body.days if body else None)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # noqa: BLE001
        await _save_imap_cfg(db, {**cfg, "last_error": str(e)[:160]})
        raise HTTPException(400, f"邮箱同步失败：{e}") from e
    await _save_imap_cfg(db, {**cfg, "last_sync_at": datetime.now(timezone.utc).isoformat(), "last_error": ""})
    return res