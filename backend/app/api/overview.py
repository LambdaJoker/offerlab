"""档案馆首屏聚合：一次请求返回每份档案的闭环进度、防线统计与下一步建议。"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import (
    Application,
    CustomResource,
    DebriefItem,
    GapItem,
    GrillSession,
    InterviewSession,
    InterviewTrack,
    JdTarget,
    PortfolioProject,
    Profile,
    QuestionBank,
    Resource,
    Resume,
    SkillGraph,
)

router = APIRouter(prefix="/api/overview", tags=["overview"])


def _defense(data: dict) -> dict:
    out = {"bullets": 0, "interrogated": 0, "held": 0, "broken": 0}
    for section in ("experience", "projects"):
        for entry in data.get(section, []):
            for b in entry.get("bullets", []):
                out["bullets"] += 1
                d = b.get("x-defense") or {}
                for k in ("interrogated", "held", "broken"):
                    out[k] += int(d.get(k) or 0)
    return out


def _next_action(s: dict) -> dict:
    """按闭环顺序给出唯一下一步：缺什么补什么，不堆砌入口。"""
    if s["resume"]["bullets"] == 0:
        return {"module": "resume", "label": "先把简历写出来", "why": "还没有可拷打的经历条目"}
    if s["grill"]["sessions"] == 0:
        return {"module": "grill", "label": "开始首次拷打", "why": f"{s['resume']['bullets']} 条经历还没被实测过"}
    if s["gaps"]["open"] > 0:
        return {"module": "growth", "label": f"补 {s['gaps']['open']} 个缺口",
                "why": f"约 {s['gaps']['hours']}h，B站中文精品课优先"}
    if s["grill"]["broken"] > 0:
        return {"module": "grill", "label": "再拷打验证防线", "why": f"上轮击穿 {s['grill']['broken']} 条，补课后该回升了"}
    if s["radar"]["jds"] == 0:
        return {"module": "radar", "label": "粘贴目标 JD", "why": "有了 JD 才能算「你以为的 vs 实测」双匹配分"}
    if s["radar"]["applications"] == 0:
        return {"module": "radar", "label": "把岗位加入投递看板", "why": f"{s['radar']['jds']} 份 JD 已结构化，还没开始投"}
    if s["interview"]["sessions"] == 0:
        return {"module": "interview", "label": "来一场模拟面试", "why": "五阶段按你的简历方向出题"}
    if s["tracks"]["ongoing"] == 0:
        return {"module": "tracker", "label": "记录真实面试进度", "why": "投递之后用台账追踪每一轮"}
    return {"module": "grill", "label": "保持手感，再拷打一轮", "why": "闭环已跑通，防线需要定期复测"}


@router.get("")
async def overview(db: AsyncSession = Depends(get_session)):
    profiles = (await db.scalars(select(Profile).order_by(Profile.created_at))).all()
    resources = (await db.scalars(select(Resource))).all()
    custom_resources = (await db.scalars(select(CustomResource))).all()
    res_by_id = {r.id: r for r in [*resources, *custom_resources]}
    bili = [r for r in resources if r.platform == "bilibili" and r.type == "video" and r.lang == "zh"]

    rows = []
    for p in profiles:
        resume = (await db.scalars(
            select(Resume).where(Resume.profile_id == p.id).order_by(Resume.version.desc()).limit(1)
        )).first()
        data = resume.json if resume else {}
        defense = _defense(data)

        grills = (await db.scalars(
            select(GrillSession).where(GrillSession.profile_id == p.id).order_by(GrillSession.created_at)
        )).all()
        reports = [g for g in grills if g.report_json]
        latest = reports[-1] if reports else None
        first_broken = reports[0].report_json["summary"]["broken"] if reports else 0
        summary = latest.report_json["summary"] if latest else {"held": 0, "broken": 0, "doubt": 0}
        unasked = len([i for i in (latest.report_json.get("items", []) if latest else [])
                       if i["conclusion"] == "doubt" and i["coverage"] == 0 and i["defense"] >= 100])

        gaps = (await db.scalars(select(GapItem).where(GapItem.profile_id == p.id))).all()
        seen: set[str] = set()
        seen_res: set[str] = set()
        open_gaps, hours, gap_courses = [], 0.0, 0
        for g in gaps:
            if g.status != "open" or g.skill_id in seen:
                continue
            seen.add(g.skill_id)
            open_gaps.append(g)
            for rid in g.resource_ids:
                if rid in seen_res:
                    continue
                seen_res.add(rid)
                r = res_by_id.get(rid)
                if r:
                    hours += r.est_hours
                    gap_courses += 1
        done = len({g.skill_id for g in gaps if g.status == "done"} - seen)

        jds = (await db.scalars(select(JdTarget.id).where(JdTarget.profile_id == p.id))).all()
        apps = (await db.scalars(select(Application).where(Application.profile_id == p.id))).all()
        stages = {k: 0 for k in ("want", "applied", "interview", "offer", "rejected")}
        for a in apps:
            if a.stage in stages:
                stages[a.stage] += 1

        ivs = (await db.scalars(
            select(InterviewSession).where(InterviewSession.profile_id == p.id).order_by(InterviewSession.created_at)
        )).all()
        iv_reports = [i.report_json for i in ivs if i.report_json]

        tracks = (await db.scalars(select(InterviewTrack).where(InterviewTrack.profile_id == p.id))).all()
        debriefs = (await db.scalars(select(DebriefItem).where(DebriefItem.profile_id == p.id))).all()
        skills = (await db.scalars(select(SkillGraph).where(SkillGraph.profile_id == p.id))).all()

        s = {
            "id": p.id,
            "name": p.name,
            "target_role": p.target_role,
            "created_at": p.created_at.isoformat(),
            "demo": p.name.startswith("演示"),
            "resume": {
                "version": resume.version if resume else 0,
                "skills": len(data.get("skills", [])),
                "updated_at": data.get("x-meta", {}).get("updatedAt", ""),
                **defense,
            },
            "grill": {
                "sessions": len(reports),
                "latest_id": latest.id if latest else "",
                "latest_at": latest.created_at.isoformat() if latest else "",
                "turns": latest.report_json.get("turns", 0) if latest else 0,
                "suspicion": latest.report_json.get("suspicion", 0) if latest else 0,
                "held": summary["held"],
                "broken": summary["broken"],
                "doubt": summary["doubt"] - unasked,
                "unasked": unasked,
                "first_broken": first_broken,
                "recovered": max(0, first_broken - summary["broken"]) if len(reports) > 1 else 0,
            },
            "gaps": {"open": len(open_gaps), "done": done, "hours": round(hours, 1), "courses": gap_courses},
            "skills": {
                "total": len(skills),
                "verified": len([k for k in skills if k.verified]),
                "downgraded": len([k for k in skills if k.verified and k.claimed and k.verified != k.claimed]),
            },
            "radar": {"jds": len(jds), "applications": len(apps), "stages": stages},
            "interview": {
                "sessions": len(ivs),
                "overall": iv_reports[-1].get("overall", 0) if iv_reports else None,
            },
            "tracks": {
                "companies": len(tracks),
                "rounds": sum(len(t.rounds or []) for t in tracks),
                "ongoing": len([t for t in tracks if t.result == "ongoing"]),
                "offers": len([t for t in tracks if t.result == "offer"]),
            },
            "debrief": {"open": len([d for d in debriefs if d.status == "open"]), "total": len(debriefs)},
        }
        s["next"] = _next_action(s)
        rows.append(s)

    return {
        "profiles": rows,
        "library": {
            "resources": len(resources),
            "bili_zh": len(bili),
            "bili_hours": round(sum(r.est_hours for r in bili), 1),
            "questions": len((await db.scalars(select(QuestionBank.id))).all()),
            "projects": len((await db.scalars(select(PortfolioProject.id))).all()),
        },
    }