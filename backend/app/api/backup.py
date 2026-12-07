"""全量备份与恢复：把本机所有档案（含简历、拷打、面试、JD、投递、台账、补课清单）导出为单个 JSON，
并支持从备份恢复为新档案（所有主键重新生成，避免与现有数据冲突）。"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import new_id
from app.db import get_session
from app.models import (
    Application,
    CustomResource,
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

router = APIRouter(prefix="/api/backup", tags=["backup"])

FORMAT = "offerlab-backup"
VERSION = 1


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _parse(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


async def _export_profile(session: AsyncSession, profile: Profile) -> dict:
    pid = profile.id
    resumes = (await session.scalars(select(Resume).where(Resume.profile_id == pid).order_by(Resume.version))).all()
    jds = (await session.scalars(select(JdTarget).where(JdTarget.profile_id == pid))).all()
    sessions = (await session.scalars(select(GrillSession).where(GrillSession.profile_id == pid))).all()
    session_ids = [s.id for s in sessions]
    turns = (
        (await session.scalars(select(GrillTurn).where(GrillTurn.session_id.in_(session_ids)).order_by(GrillTurn.turn_no))).all()
        if session_ids
        else []
    )
    points = (
        (await session.scalars(select(ExamPoint).where(ExamPoint.session_id.in_(session_ids)))).all() if session_ids else []
    )
    interviews = (await session.scalars(select(InterviewSession).where(InterviewSession.profile_id == pid))).all()
    skills = (await session.scalars(select(SkillGraph).where(SkillGraph.profile_id == pid))).all()
    gaps = (await session.scalars(select(GapItem).where(GapItem.profile_id == pid))).all()
    apps = (await session.scalars(select(Application).where(Application.profile_id == pid))).all()
    debriefs = (await session.scalars(select(DebriefItem).where(DebriefItem.profile_id == pid))).all()
    tracks = (await session.scalars(select(InterviewTrack).where(InterviewTrack.profile_id == pid))).all()

    custom_ids: set[str] = set()
    for row in list(gaps) + list(debriefs):
        custom_ids.update(row.resource_ids or [])

    return {
        "profile": {"name": profile.name, "target_role": profile.target_role, "created_at": _iso(profile.created_at)},
        "resumes": [{"json": r.json, "version": r.version, "created_at": _iso(r.created_at)} for r in resumes],
        "jd_targets": [
            {"id": j.id, "raw_text": j.raw_text, "structured_json": j.structured_json, "created_at": _iso(j.created_at)}
            for j in jds
        ],
        "grill_sessions": [
            {
                "id": s.id,
                "jd_id": s.jd_id,
                "difficulty": s.difficulty,
                "status": s.status,
                "state_json": s.state_json,
                "report_json": s.report_json,
                "created_at": _iso(s.created_at),
                "turns": [
                    {
                        "turn_no": t.turn_no,
                        "target_item_id": t.target_item_id,
                        "question": t.question,
                        "answer": t.answer,
                        "verdict_json": t.verdict_json,
                    }
                    for t in turns
                    if t.session_id == s.id
                ],
                "points": [
                    {"resume_item_id": p.resume_item_id, "points_json": p.points_json} for p in points if p.session_id == s.id
                ],
            }
            for s in sessions
        ],
        "interview_sessions": [
            {
                "id": i.id,
                "jd_id": i.jd_id,
                "status": i.status,
                "stage_state": i.stage_state,
                "report_json": i.report_json,
                "created_at": _iso(i.created_at),
            }
            for i in interviews
        ],
        "skill_graph": [
            {"skill_id": s.skill_id, "claimed": s.claimed, "verified": s.verified, "updated_at": _iso(s.updated_at)}
            for s in skills
        ],
        "gap_items": [
            {
                "skill_id": g.skill_id,
                "source_session_id": g.source_session_id,
                "status": g.status,
                "resource_ids": g.resource_ids or [],
            }
            for g in gaps
        ],
        "applications": [{"jd_id": a.jd_id, "stage": a.stage, "note": a.note, "updated_at": _iso(a.updated_at)} for a in apps],
        "debrief_items": [
            {
                "question": d.question,
                "answer": d.answer,
                "company": d.company,
                "tags": d.tags or [],
                "resource_ids": d.resource_ids or [],
                "status": d.status,
                "created_at": _iso(d.created_at),
            }
            for d in debriefs
        ],
        "interview_tracks": [
            {
                "company": t.company,
                "role": t.role,
                "channel": t.channel,
                "applied_at": _iso(t.applied_at),
                "rounds": t.rounds or [],
                "result": t.result,
                "note": t.note,
                "created_at": _iso(t.created_at),
                "updated_at": _iso(t.updated_at),
            }
            for t in tracks
        ],
        "custom_resource_ids": sorted(custom_ids),
    }


async def _export_custom(session: AsyncSession, ids: list[str] | None = None) -> list[dict]:
    stmt = select(CustomResource)
    if ids is not None:
        stmt = stmt.where(CustomResource.id.in_(ids)) if ids else stmt.where(CustomResource.id == "")
    rows = (await session.scalars(stmt)).all()
    return [
        {
            "id": r.id,
            "title": r.title,
            "url": r.url,
            "type": r.type,
            "skill_tags": r.skill_tags or [],
            "est_hours": r.est_hours,
            "author": r.author,
            "note": r.note,
            "created_at": _iso(r.created_at),
        }
        for r in rows
    ]


async def _restore_custom(session: AsyncSession, rows: list[dict]) -> dict[str, str]:
    """按链接去重复用已有自定义课程，返回 旧 id -> 新 id 映射。"""
    mapping: dict[str, str] = {}
    for row in rows:
        old_id = row.get("id")
        url = (row.get("url") or "").strip()
        if not url:
            continue
        existing = (await session.scalars(select(CustomResource).where(CustomResource.url == url))).first()
        if existing is None:
            existing = CustomResource(
                id=new_id("cus"),
                title=row.get("title") or "未命名课程",
                url=url,
                type=row.get("type") or "video",
                skill_tags=row.get("skill_tags") or [],
                est_hours=float(row.get("est_hours") or 1),
                author=row.get("author") or "",
                note=row.get("note") or "",
                created_at=_parse(row.get("created_at")) or datetime.now(timezone.utc),
            )
            session.add(existing)
        if old_id:
            mapping[old_id] = existing.id
    return mapping


async def _import_profile(session: AsyncSession, bundle: dict, custom_map: dict[str, str]) -> Profile:
    info = bundle.get("profile") or {}
    profile = Profile(
        id=new_id("pf"),
        name=info.get("name") or "恢复的档案",
        target_role=info.get("target_role") or "",
        created_at=_parse(info.get("created_at")) or datetime.now(timezone.utc),
    )
    session.add(profile)

    for row in bundle.get("resumes") or []:
        session.add(
            Resume(
                id=new_id("rs"),
                profile_id=profile.id,
                json=row.get("json") or {},
                version=int(row.get("version") or 1),
                created_at=_parse(row.get("created_at")) or datetime.now(timezone.utc),
            )
        )

    jd_map: dict[str, str] = {}
    for row in bundle.get("jd_targets") or []:
        new_jd_id = new_id("jd")
        jd_map[row.get("id") or ""] = new_jd_id
        session.add(
            JdTarget(
                id=new_jd_id,
                profile_id=profile.id,
                raw_text=row.get("raw_text") or "",
                structured_json=row.get("structured_json"),
                created_at=_parse(row.get("created_at")) or datetime.now(timezone.utc),
            )
        )

    session_map: dict[str, str] = {}
    for row in bundle.get("grill_sessions") or []:
        new_sid = new_id("gs")
        session_map[row.get("id") or ""] = new_sid
        session.add(
            GrillSession(
                id=new_sid,
                profile_id=profile.id,
                jd_id=jd_map.get(row.get("jd_id") or ""),
                difficulty=row.get("difficulty") if row.get("difficulty") in ("hr", "tech", "pressure") else "tech",
                status=row.get("status") or "briefing",
                state_json=row.get("state_json"),
                report_json=row.get("report_json"),
                created_at=_parse(row.get("created_at")) or datetime.now(timezone.utc),
            )
        )
        for turn in row.get("turns") or []:
            session.add(
                GrillTurn(
                    id=new_id("gt"),
                    session_id=new_sid,
                    turn_no=int(turn.get("turn_no") or 1),
                    target_item_id=turn.get("target_item_id") or "",
                    question=turn.get("question") or "",
                    answer=turn.get("answer"),
                    verdict_json=turn.get("verdict_json"),
                )
            )
        for point in row.get("points") or []:
            session.add(
                ExamPoint(
                    id=new_id("ep"),
                    session_id=new_sid,
                    resume_item_id=point.get("resume_item_id") or "",
                    points_json=point.get("points_json") or {},
                )
            )

    for row in bundle.get("interview_sessions") or []:
        new_is_id = new_id("is")
        if row.get("id"):
            session_map[row["id"]] = new_is_id
        session.add(
            InterviewSession(
                id=new_is_id,
                profile_id=profile.id,
                jd_id=jd_map.get(row.get("jd_id") or ""),
                status=row.get("status") or "opening",
                stage_state=row.get("stage_state"),
                report_json=row.get("report_json"),
                created_at=_parse(row.get("created_at")) or datetime.now(timezone.utc),
            )
        )

    for row in bundle.get("skill_graph") or []:
        session.add(
            SkillGraph(
                id=new_id("sg"),
                profile_id=profile.id,
                skill_id=row.get("skill_id") or "",
                claimed=row.get("claimed") or "",
                verified=row.get("verified") or "",
                updated_at=_parse(row.get("updated_at")) or datetime.now(timezone.utc),
            )
        )

    def remap_resources(ids: list[str]) -> list[str]:
        return [custom_map.get(rid, rid) for rid in ids or []]

    for row in bundle.get("gap_items") or []:
        session.add(
            GapItem(
                id=new_id("gap"),
                profile_id=profile.id,
                skill_id=row.get("skill_id") or "",
                source_session_id=session_map.get(row.get("source_session_id") or ""),
                status=row.get("status") or "open",
                resource_ids=remap_resources(row.get("resource_ids") or []),
            )
        )

    for row in bundle.get("applications") or []:
        jd_id = jd_map.get(row.get("jd_id") or "")
        if not jd_id:
            continue
        session.add(
            Application(
                id=new_id("app"),
                profile_id=profile.id,
                jd_id=jd_id,
                stage=row.get("stage") or "want",
                note=row.get("note") or "",
                updated_at=_parse(row.get("updated_at")) or datetime.now(timezone.utc),
            )
        )

    for row in bundle.get("debrief_items") or []:
        session.add(
            DebriefItem(
                id=new_id("db"),
                profile_id=profile.id,
                question=row.get("question") or "",
                answer=row.get("answer") or "",
                company=row.get("company") or "",
                tags=row.get("tags") or [],
                resource_ids=remap_resources(row.get("resource_ids") or []),
                status=row.get("status") or "open",
                created_at=_parse(row.get("created_at")) or datetime.now(timezone.utc),
            )
        )

    for row in bundle.get("interview_tracks") or []:
        session.add(
            InterviewTrack(
                id=new_id("trk"),
                profile_id=profile.id,
                company=row.get("company") or "",
                role=row.get("role") or "",
                channel=row.get("channel") or "",
                applied_at=_parse(row.get("applied_at")) or datetime.now(timezone.utc),
                rounds=row.get("rounds") or [],
                result=row.get("result") or "ongoing",
                note=row.get("note") or "",
                created_at=_parse(row.get("created_at")) or datetime.now(timezone.utc),
                updated_at=_parse(row.get("updated_at")) or _parse(row.get("created_at")) or datetime.now(timezone.utc),
            )
        )

    return profile


@router.get("/export")
async def export_backup(session: AsyncSession = Depends(get_session)):
    profiles = (await session.scalars(select(Profile).order_by(Profile.created_at))).all()
    bundles = [await _export_profile(session, p) for p in profiles]
    custom = await _export_custom(session)
    return {
        "format": FORMAT,
        "version": VERSION,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "profiles": bundles,
        "custom_resources": custom,
    }


def _from_webdemo_data(data: dict) -> tuple[list[dict], list[dict]]:
    """将在浏览器导出的扁平表结构转换为按档案分包的 bundles + custom_resources。"""
    profiles = data.get("profiles") or []
    resumes = data.get("resumes") or []
    jds = data.get("jd_targets") or []
    turns_by_sid: dict[str, list[dict]] = {}
    for t in data.get("grill_turns") or []:
        turns_by_sid.setdefault(t.get("session_id") or "", []).append(t)
    points_by_sid: dict[str, list[dict]] = {}
    for p in data.get("exam_points") or []:
        points_by_sid.setdefault(p.get("session_id") or "", []).append(p)
    sessions_by_pid: dict[str, list[dict]] = {}
    for gs in data.get("grill_sessions") or []:
        sid = gs.get("id") or ""
        sessions_by_pid.setdefault(gs.get("profile_id") or "", []).append({
            **gs, "turns": turns_by_sid.get(sid, []), "points": points_by_sid.get(sid, []),
        })

    def by_pid(name: str) -> dict[str, list[dict]]:
        m: dict[str, list[dict]] = {}
        for r in data.get(name) or []:
            m.setdefault(r.get("profile_id") or "", []).append(r)
        return m

    r_pid, jd_pid = by_pid("resumes"), by_pid("jd_targets")
    iv_pid, sg_pid = by_pid("interview_sessions"), by_pid("skill_graph")
    g_pid, ap_pid = by_pid("gap_items"), by_pid("applications")
    db_pid, tr_pid = by_pid("debrief_items"), by_pid("interview_tracks")
    bundles = []
    for p in profiles:
        pid = p.get("id") or ""
        bundles.append({
            "profile": p, "resumes": r_pid.get(pid, []), "jd_targets": jd_pid.get(pid, []),
            "grill_sessions": sessions_by_pid.get(pid, []), "interview_sessions": iv_pid.get(pid, []),
            "skill_graph": sg_pid.get(pid, []), "gap_items": g_pid.get(pid, []),
            "applications": ap_pid.get(pid, []), "debrief_items": db_pid.get(pid, []),
            "interview_tracks": tr_pid.get(pid, []),
        })
    return bundles, data.get("custom_resources") or []


@router.post("/import")
async def import_backup(payload: dict, session: AsyncSession = Depends(get_session)):
    if payload.get("format") == FORMAT:
        bundles = payload.get("profiles") or []
        custom_rows = payload.get("custom_resources") or []
    elif payload.get("app") == "offerlab" and isinstance(payload.get("data"), dict):
        bundles, custom_rows = _from_webdemo_data(payload["data"])
    elif isinstance(payload.get("profiles"), list) and payload["profiles"] and isinstance(payload["profiles"][0], dict) and "name" in payload["profiles"][0]:
        bundles, custom_rows = _from_webdemo_data(payload)
    else:
        raise HTTPException(422, "不是 OfferLab 备份文件")
    if not isinstance(bundles, list) or not bundles:
        raise HTTPException(422, "备份里没有档案数据")

    custom_map = await _restore_custom(session, custom_rows)
    created: list[str] = []
    for bundle in bundles:
        profile = await _import_profile(session, bundle, custom_map)
        created.append(profile.id)
    await session.commit()
    return {"restored": len(created), "profile_ids": created}
