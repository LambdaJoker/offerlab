"""M2 闭环 API：补课清单（缺口→资源→学时）+ 措辞建议一键采纳回写简历。"""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.profiles import get_profile_or_404, latest_resume, new_id, save_resume_version
from app.db import get_session
from app.grill.gaps import gap_context, resource_dto, resource_rank, search_resources, tags_for_gap
from app.models import CustomResource, GapItem, GrillSession, Resource

router = APIRouter(prefix="/api/profiles", tags=["loop"])


async def load_resources(session: AsyncSession, ids: list[str]) -> list:
    """按 id 取资源：精选库 + 用户自定义课程，保持用户选择顺序。"""
    if not ids:
        return []
    rows = list((await session.scalars(select(Resource).where(Resource.id.in_(ids)))).all())
    rows += list((await session.scalars(select(CustomResource).where(CustomResource.id.in_(ids)))).all())
    order = {rid: i for i, rid in enumerate(ids)}
    return sorted(rows, key=lambda r: order.get(r.id, len(order)))

_LEVEL_DOWN = {"精通": "熟悉", "熟悉": "了解", "了解": "薄弱", "薄弱": "薄弱"}
_WORD_DOWN = {
    "参与实现": "参与实现", "参与设计": "参与设计",
    "主导实现": "参与实现", "负责实现": "参与实现",
    "主导设计": "参与设计", "负责设计": "参与设计",
    "精通": "熟悉", "熟悉": "了解", "主导": "参与", "负责": "参与",
    "独立": "协助", "实现": "参与实现", "设计": "参与设计", "提升": "改善",
}
_WORD_RE = re.compile("|".join(sorted(_WORD_DOWN, key=len, reverse=True)))


def _downgrade_text(text: str) -> str:
    """按词边界降级简历表述，避免多次采纳出现「参与参与实现」等重复前缀。"""
    return _WORD_RE.sub(lambda m: _WORD_DOWN[m.group(0)], text)


def _apply_target(data: dict, sid: str, action: str) -> tuple[bool, str]:
    for s in data.get("skills", []):
        if s["id"] == sid:
            if action == "delete":
                data["skills"] = [x for x in data["skills"] if x["id"] != sid]
                return True, ""
            s["claimedLevel"] = _LEVEL_DOWN.get(s.get("claimedLevel", "熟悉"), "了解")
            return True, f"{s['name']} · {s['claimedLevel']}"
    for section in ("experience", "projects"):
        for entry in data.get(section, []):
            bullets = entry.get("bullets", [])
            for b in bullets:
                if b["id"] == sid:
                    if action == "delete":
                        entry["bullets"] = [x for x in bullets if x["id"] != sid]
                        return True, ""
                    b["text"] = _downgrade_text(b["text"])
                    return True, b["text"]
    return False, ""


class GapPatch(BaseModel):
    status: str


class GapCreate(BaseModel):
    skill_id: str
    resource_ids: list[str] = []


class ApplyBody(BaseModel):
    session_id: str
    action: str = "downgrade"  # downgrade | delete


class ApplyBatchBody(BaseModel):
    session_id: str
    targets: list[str]
    action: str = "downgrade"


@router.get("/{pid}/gaps")
async def list_gaps(pid: str, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, pid)
    gaps = (await session.scalars(select(GapItem).where(GapItem.profile_id == pid).order_by(GapItem.id))).all()
    by_target: dict[str, GapItem] = {}
    for g in gaps:
        cur = by_target.get(g.skill_id)
        if cur is None or (cur.status == "done" and g.status == "open"):
            by_target[g.skill_id] = g
    out = []
    for g in by_target.values():
        text, missed, conclusion = await gap_context(session, g)
        tags = tags_for_gap(g.skill_id, text, missed)
        rows = await load_resources(session, g.resource_ids)
        if not rows:
            rows = await search_resources(session, tags)
        rows = sorted(rows, key=lambda r: resource_rank(r, tags))
        out.append({
            "id": g.id, "target": g.skill_id, "status": g.status,
            "source_session_id": g.source_session_id,
            "text": text, "conclusion": conclusion,
            "missed_points": missed, "tags": tags,
            "resources": [resource_dto(r) for r in rows],
            "est_hours": round(sum(r.est_hours for r in rows), 1),
            "search_keywords": [] if rows else tags,
        })
    return out


@router.patch("/{pid}/gaps/{gid}")
async def patch_gap(pid: str, gid: str, body: GapPatch, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, pid)
    g = await session.get(GapItem, gid)
    if g is None or g.profile_id != pid:
        raise HTTPException(404, "gap not found")
    if body.status not in ("open", "done"):
        raise HTTPException(422, "status must be open|done")
    siblings = (await session.scalars(
        select(GapItem).where(GapItem.profile_id == pid, GapItem.skill_id == g.skill_id)
    )).all()
    for sib in siblings:
        sib.status = body.status
    await session.commit()
    return {"id": g.id, "status": g.status}


@router.post("/{pid}/gaps", status_code=201)
async def create_gap(pid: str, body: GapCreate, session: AsyncSession = Depends(get_session)):
    """自主选课：把精选库里的课加入补课清单（不经过拷打）。"""
    await get_profile_or_404(session, pid)
    skill_id = body.skill_id.strip()
    if not skill_id:
        raise HTTPException(422, "skill_id 不能为空")
    ids = list(dict.fromkeys(body.resource_ids))
    if ids:
        found = {r.id for r in await load_resources(session, ids)}
        missing = [i for i in ids if i not in found]
        if missing:
            raise HTTPException(422, f"资源不存在：{', '.join(missing)}")
    existing = (await session.scalars(
        select(GapItem).where(GapItem.profile_id == pid, GapItem.skill_id == skill_id,
                              GapItem.source_session_id.is_(None), GapItem.status == "open")
    )).first()
    if existing:
        merged = list(dict.fromkeys(existing.resource_ids + ids))[:24]
        existing.resource_ids = merged
        await session.commit()
        return {"id": existing.id, "skill_id": skill_id, "resource_ids": merged, "merged": True}
    g = GapItem(id=new_id("gap"), profile_id=pid, skill_id=skill_id, source_session_id=None,
                status="open", resource_ids=ids[:24])
    session.add(g)
    await session.commit()
    return {"id": g.id, "skill_id": skill_id, "resource_ids": g.resource_ids, "merged": False}


@router.delete("/{pid}/gaps/{gid}", status_code=204)
async def delete_gap(pid: str, gid: str, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, pid)
    g = await session.get(GapItem, gid)
    if g is None or g.profile_id != pid:
        raise HTTPException(404, "gap not found")
    await session.delete(g)
    await session.commit()


@router.post("/{pid}/suggestions/apply-batch")
async def apply_suggestions_batch(pid: str, body: ApplyBatchBody, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, pid)
    src = await session.get(GrillSession, body.session_id)
    if src is None or src.profile_id != pid or not src.report_json:
        raise HTTPException(404, "session/report not found")
    if body.action not in ("downgrade", "delete"):
        raise HTTPException(422, "action must be downgrade|delete")
    valid_targets = {i["target"] for i in src.report_json.get("items", [])}
    row = await latest_resume(session, pid)
    if row is None:
        raise HTTPException(404, "resume not found")
    data = row.json
    applied_targets: list[str] = []
    updated_texts: dict[str, str] = {}
    for sid in body.targets:
        if sid not in valid_targets:
            continue
        ok, new_text = _apply_target(data, sid, body.action)
        if ok:
            applied_targets.append(sid)
            if new_text:
                updated_texts[sid] = new_text
    if not applied_targets:
        raise HTTPException(404, "no matching targets found in resume")
    saved = await save_resume_version(session, pid, data)
    return {"applied": body.action, "targets": applied_targets, "updated_texts": updated_texts,
            "version": saved.version, "resume": data}


@router.post("/{pid}/suggestions/{sid}/apply")
async def apply_suggestion(pid: str, sid: str, body: ApplyBody, session: AsyncSession = Depends(get_session)):
    await get_profile_or_404(session, pid)
    src = await session.get(GrillSession, body.session_id)
    if src is None or src.profile_id != pid or not src.report_json:
        raise HTTPException(404, "session/report not found")
    item = next((i for i in src.report_json["items"] if i["target"] == sid), None)
    if item is None:
        raise HTTPException(404, "suggestion target not in report")
    if body.action not in ("downgrade", "delete"):
        raise HTTPException(422, "action must be downgrade|delete")

    row = await latest_resume(session, pid)
    if row is None:
        raise HTTPException(404, "resume not found")
    data = row.json
    changed, new_text = _apply_target(data, sid, body.action)
    if not changed:
        raise HTTPException(404, "target not found in resume")
    row = await save_resume_version(session, pid, data)
    return {"applied": body.action, "target": sid, "updated_text": new_text, "version": row.version, "resume": data}