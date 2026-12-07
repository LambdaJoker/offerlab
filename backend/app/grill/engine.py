"""拷打室旗舰内核：面试官/评估/导演 三 Agent + 状态机（§5）。导演为纯规则，非 LLM。"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.config import settings
from app.grill import manager
from app.llm import brain
from app.llm.client import is_mock, json_chat, stream_chat
from app.llm.exam import generate_exam_points
from app.models import ExamPoint, GrillSession, GrillTurn
from app.schemas.resume import Resume as ResumeSchema


def _level(coverage: float) -> str:
    if coverage >= 0.8:
        return "精通"
    if coverage >= 0.5:
        return "熟悉"
    if coverage > 0:
        return "了解"
    return "薄弱"


async def write_back(db: AsyncSession, session: GrillSession, report: dict) -> None:
    """能力图谱回写：verifiedLevel 按覆盖率、bullet x-defense 计数（§2.3）。"""
    from app.api.profiles import latest_resume, save_resume_version

    row = await latest_resume(db, session.profile_id)
    if row is None:
        return
    data = row.json
    skill_ids = {s["id"] for s in data.get("skills", [])}
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    for item in report["items"]:
        t = item["target"]
        if t in skill_ids:
            for s in data["skills"]:
                if s["id"] == t:
                    s["verifiedLevel"] = _level(item["coverage"])
                    s["lastVerifiedAt"] = stamp
                    s.setdefault("x-evidence", []).append(f"{session.id}#turn-{session.state_json['turn']}")
        else:
            for section in ("experience", "projects"):
                for entry in data.get(section, []):
                    for b in entry.get("bullets", []):
                        if b["id"] == t:
                            d = b.setdefault("x-defense", {"interrogated": 0, "held": 0, "broken": 0})
                            d["interrogated"] += 1
                            if item["conclusion"] == "held":
                                d["held"] += 1
                            elif item["conclusion"] == "broken":
                                d["broken"] += 1
    await save_resume_version(db, session.profile_id, data)

DIFFICULTY = {
    "hr": {"label": "HR 初筛", "gain": 8, "loss": 15, "style": "温和但较真，广而浅，验证经历真实性"},
    "tech": {"label": "技术面", "gain": 12, "loss": 20, "style": "专业追问，深挖技术细节与原理"},
    "pressure": {"label": "压力面", "gain": 18, "loss": 30, "style": "质疑一切，要求量化证据，压迫感强"},
}
BUDGET = 12


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:12]}"


def _lcs_score(a: str, b: str) -> int:
    """最长公共子串：用于把复盘原题对到最相关的简历条目。"""
    n, m = len(a), len(b)
    if not n or not m:
        return 0
    prev = [0] * (m + 1)
    best = 0
    for i in range(1, n + 1):
        cur = [0] * (m + 1)
        ai = a[i - 1]
        for j in range(1, m + 1):
            if ai == b[j - 1]:
                cur[j] = prev[j - 1] + 1
                if cur[j] > best:
                    best = cur[j]
        prev = cur
    return best


def _norm_match(s: str) -> str:
    return "".join(s.lower().split())


def _focus_target(items: list[dict], focus: str) -> str | None:
    nf = _norm_match(focus[:200])
    if not nf:
        return None
    best_id, best_score = None, 0
    for it in items:
        nt = _norm_match(f"{it.get('context', '')} {it.get('text', '')}"[:200])
        s = _lcs_score(nf, nt)
        if s > best_score:
            best_id, best_score = it["id"], s
    threshold = min(len(nf), max(8, (len(nf) * 40 + 99) // 100))
    return best_id if best_score >= threshold else None


def prepare_focus_items(items: list[dict], focus: str | None) -> tuple[list[dict], str | None, str]:
    """匹配最相关简历条目；若未命中（如首页试拷打或外部复盘题），注入虚拟定向条目以免静默丢题。"""
    fq = (focus or "").strip()[:200]
    if not fq:
        return items, None, ""
    ft = _focus_target(items, fq)
    if ft:
        return items, ft, fq
    ft = "focus-custom"
    return [{"id": ft, "kind": "bullet", "context": "定向实战", "text": fq}, *items], ft, fq


async def briefing(db: AsyncSession, session: GrillSession, resume: ResumeSchema, jd_text: str | None,
                   focus: str | None = None) -> dict:
    items, ft, fq = prepare_focus_items(resume.interrogatable_items(), focus)
    points = await generate_exam_points(items, jd_text)
    points_map = {row["target"]: row["points"] for row in points}
    if ft and fq:
        points_map[ft] = [{"id": "focus-1", "q": fq, "weight": 2}] + points_map[ft]
    for it in items:
        db.add(ExamPoint(id=new_id("ep"), resume_item_id=it["id"], session_id=session.id,
                         points_json={"target": it["id"], "points": points_map[it["id"]]}))
    state = {
        "difficulty": session.difficulty,
        "suspicion": 0,
        "turn": 0,
        "budget": BUDGET,
        "current_target": None,
        "items": {it["id"]: {"defense": 100, "status": "active", "context": it["context"], "text": it["text"], "hit": []} for it in items},
        "points": points_map,
        "focus_target": ft,
        "focus": fq or None,
    }
    session.state_json = state
    session.status = "opening"
    await db.commit()
    return state


def _choose_target(state: dict) -> str | None:
    active = [i for i, v in state["items"].items() if v["status"] == "active"]
    if not active:
        return None
    if state["suspicion"] > 70 and state["current_target"] in active:
        return state["current_target"]
    return min(active, key=lambda i: state["items"][i]["defense"])


async def _stream_question(db: AsyncSession, session: GrillSession, target: str) -> str:
    state = session.state_json
    item = state["items"][target]
    points = state["points"][target]
    uncovered = [p for p in points if p["id"] not in item["hit"]]
    focus = uncovered[0] if uncovered else points[0]
    diff = DIFFICULTY[state["difficulty"]]

    turns = (await db.execute(select(GrillTurn).where(GrillTurn.session_id == session.id).order_by(GrillTurn.turn_no))).scalars().all()
    history = "\n".join(f"Q{t.turn_no}: {t.question}\nA{t.turn_no}: {t.answer or ''}" for t in turns[-4:])

    manager.push(session.id, "phase", {"phase": "probing", "turn": state["turn"] + 1, "target": target})

    prev_answer = turns[-1].answer if turns else ""
    mock_q = brain.grill_question(item["text"], focus["q"], prev_answer or "", state["turn"] + 1,
                                  state["difficulty"], state["suspicion"])
    messages = [
        {"role": "system", "content": f"你是简历拷打面试官。风格：{diff['style']}。当前怀疑度{state['suspicion']}。针对目标条目追问一个未覆盖考点，语气符合档位。禁止复述候选人上一轮的原话或简历原文整句，要基于其回答里的具体技术点/数字继续深挖；每轮换一个切入角度，只输出问题本身，不要解释。"},
        {"role": "user", "content": f"目标条目：{item['context']}：{item['text']}\n待覆盖考点：{focus['q']}\n最近问答：\n{history}\n请提出下一个追问。"},
    ]
    question = ""
    async for token in stream_chat(messages, model=settings.model_chat, temperature=0.8, mock_text=mock_q):
        question += token
        manager.push(session.id, "token", {"text": token})

    state["turn"] += 1
    state["current_target"] = target
    session.state_json = state
    flag_modified(session, "state_json")
    db.add(GrillTurn(id=new_id("gt"), session_id=session.id, turn_no=state["turn"], target_item_id=target, question=question))
    await db.commit()
    return question


async def opening(db: AsyncSession, session: GrillSession) -> None:
    state = session.state_json
    projects = [i for i, v in state["items"].items() if i.startswith("pr-")]
    target = state.get("focus_target") or (projects[0] if projects else _choose_target(state))
    session.status = "probing"
    await db.commit()
    await _stream_question(db, session, target)


EVAL_SYSTEM = """你是面试评估Agent。对照考点清单评估候选人本轮回答。只输出JSON：
{"hit":["命中的考点id"],"missed":["未命中/含糊的考点id"],"suspicion_delta":整数,"inner_os":"一句面试官内心独白"}
判定必须引用考点id；回答具体、有细节、有量化口径才算命中；空泛/背模板算未命中。inner_os 要戏剧化、口语化。"""


def _mock_verdict(state: dict, target: str, answer: str) -> dict:
    points = state["points"][target]
    already = set(state["items"][target]["hit"])
    uncovered = [p for p in points if p["id"] not in already]
    a = brain.analyze(answer)
    n_hit = 2 if (a["detailed"] and not a["vague"]) else (1 if a["detailed"] else 0)
    hit = [p["id"] for p in uncovered[:n_hit]]
    missed = [p["id"] for p in points if p["id"] not in hit]
    delta = -5 if hit else DIFFICULTY[state["difficulty"]]["gain"] + (4 if a["vague"] else 0)
    return {"hit": hit, "missed": missed, "suspicion_delta": delta, "inner_os": ""}


async def process_answer(db: AsyncSession, session: GrillSession, answer: str) -> bool:
    """评估+导演，推送事件；返回是否收网。"""
    state = session.state_json
    target = state["current_target"]
    diff = DIFFICULTY[state["difficulty"]]
    turn = (await db.execute(select(GrillTurn).where(GrillTurn.session_id == session.id, GrillTurn.turn_no == state["turn"]))).scalar_one()
    turn.answer = answer

    points = state["points"][target]
    mock_factory = lambda: _mock_verdict(state, target, answer)
    verdict = await json_chat(
        [{"role": "system", "content": EVAL_SYSTEM},
         {"role": "user", "content": f"考点：{points}\n问题：{turn.question}\n回答：{answer}"}],
        model=settings.model_chat, temperature=0.2, mock_factory=mock_factory,
    )
    hit = [h for h in verdict.get("hit", []) if h in {p["id"] for p in points}]
    missed = [p["id"] for p in points if p["id"] not in hit]

    item = state["items"][target]
    item["hit"] = list(set(item["hit"]) | set(hit))
    if hit:
        item["defense"] = min(100, item["defense"] + 8)
    else:
        item["defense"] = max(0, item["defense"] - diff["loss"])
    state["suspicion"] = max(0, min(100, state["suspicion"] + verdict.get("suspicion_delta", diff["gain"] if missed else -5)))
    if item["defense"] < 30:
        item["status"] = "broken"
    elif set(item["hit"]) >= {p["id"] for p in points}:
        item["status"] = "held"

    os_text = (brain.grill_os(hit, missed, item["defense"], state["suspicion"], state["turn"], state["difficulty"])
               if is_mock() else verdict.get("inner_os", ""))
    turn.verdict_json = {"target": target, "hit": hit, "missed": missed, "defense": item["defense"], "suspicion": state["suspicion"], "inner_os": os_text}
    session.state_json = state
    flag_modified(session, "state_json")
    await db.commit()

    manager.push(session.id, "inner_os", {"suspicion": state["suspicion"], "text": os_text})
    manager.push(session.id, "verdict", {"target": target, "hit": hit, "missed": missed, "defense": item["defense"], "status": item["status"]})

    next_target = _choose_target(state)
    end = next_target is None or state["turn"] >= state["budget"]
    if end:
        await closing(db, session)
    else:
        await _stream_question(db, session, next_target)
    return end


def build_report(session: GrillSession) -> dict:
    state = session.state_json
    per_item = []
    counts = {"held": 0, "broken": 0, "doubt": 0}
    for item_id, v in state["items"].items():
        points = state["points"][item_id]
        coverage = len(v["hit"]) / len(points) if points else 0
        if v["status"] == "broken":
            conclusion = "broken"
        elif v["status"] == "held":
            conclusion = "held"
        else:
            conclusion = "doubt"
        counts[conclusion] += 1
        missed = [p for p in points if p["id"] not in v["hit"]]
        per_item.append({
            "target": item_id, "text": v["text"], "defense": v["defense"], "coverage": round(coverage, 2),
            "conclusion": conclusion, "hit": v["hit"], "missed_points": missed,
            "suggestion": (f"建议将措辞降级或删除该条（防线{v['defense']}，覆盖率{coverage:.0%}）" if conclusion == "broken" else ""),
        })
    return {"summary": counts, "items": per_item, "suspicion": state["suspicion"], "turns": state["turn"], "created_at": datetime.now(timezone.utc).isoformat()}


async def closing(db: AsyncSession, session: GrillSession) -> None:
    session.status = "closing"
    await db.commit()
    manager.push(session.id, "phase", {"phase": "closing"})
    report = build_report(session)
    mock_close = brain.grill_close(report["summary"], report["suspicion"])
    async for token in stream_chat([{"role": "user", "content": "以面试官身份做收尾陈词，一句话，结合本场击穿/守住条数，不要套话。"}], mock_text=mock_close):
        manager.push(session.id, "token", {"text": token})
    await write_back(db, session, report)
    from app.grill.gaps import create_gaps

    await create_gaps(db, session, report)
    session.report_json = report
    session.status = "reported"
    await db.commit()
    manager.push(session.id, "session_end", {"report_id": session.id})