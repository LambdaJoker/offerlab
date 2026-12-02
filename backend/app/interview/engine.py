"""模拟面试：五环节流程状态机，复用拷打室流式/评估客户端（§2.5）。"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.core.config import settings
from app.grill import manager
from app.llm import brain
from app.llm.client import json_chat, stream_chat
from app.models import InterviewSession, QuestionBank

STAGES = [("intro", "自我介绍"), ("project", "项目深挖"), ("tech", "技术基础"),
          ("scenario", "场景题"), ("reverse", "反问环节")]

# 环节内不限轮次：答得扎实才放行，答得弱就顺着弱点一直追问；
# 候选人卡壳（投降词/过短/重复上一答）或主动跳过时才进入下一环节。

EVAL_SYSTEM = """你是面试评估Agent。评估候选人本轮回答。只输出JSON：
{"score":0-100整数,"star":bool(是否有STAR结构),"quant":bool(是否有量化证据),"comment":"一句点评"}
回答具体、有结构、有量化才高分；空泛低分。"""

FOLLOWUP_SYSTEM = """你是面试官。候选人上一轮回答不足，针对给定弱点生成一个追问。
不复述候选人原话，不换话题，只输出问题本身，不超过80字。"""


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:12]}"


async def _pick_question(db: AsyncSession, role_tag: str, stage: str, jd_tags: list[str], seed: int) -> QuestionBank:
    rows = (await db.scalars(select(QuestionBank).where(QuestionBank.stage == stage))).all()
    pool = [r for r in rows if r.role_tag == role_tag] or [r for r in rows if r.role_tag == "ai"] or rows
    wanted = {t.lower() for t in jd_tags}

    def weight(r: QuestionBank) -> int:
        return len(wanted & {t.lower() for t in r.point_tags})

    scored = sorted(pool, key=weight, reverse=True)
    top_w = weight(scored[0])
    top = [r for r in scored if weight(r) == top_w] or scored
    return top[seed % len(top)]


async def _stream_question(db: AsyncSession, session: InterviewSession, q: QuestionBank) -> None:
    state = session.stage_state
    manager.push(session.id, "phase", {"phase": state["stages"][state["stage_idx"]]["id"], "turn": state["turns"] + 1,
                                       "round": state.get("stage_round", 1)})
    mock_q = brain.interview_question(q.question, state.get("label", ""), state.get("skills", []), state["turns"] + 1)
    text = ""
    async for token in stream_chat([{"role": "user", "content": f"以面试官身份提出这个问题，结合候选人简历方向自然引入，禁止复述候选人上一轮回答原话，只输出问题本身：{q.question}"}],
                                   mock_text=mock_q):
        text += token
        manager.push(session.id, "token", {"text": token})
    state["current_question"] = text
    state["current_point_tags"] = q.point_tags
    state["turns"] += 1
    state["history"].append({"stage": state["stages"][state["stage_idx"]]["id"], "round": state.get("stage_round", 1), "q": text})
    session.stage_state = state
    flag_modified(session, "stage_state")
    await db.commit()


async def _stream_followup(db: AsyncSession, session: InterviewSession, prev_q: str, prev_a: str, weakness: str) -> None:
    state = session.stage_state
    stage = state["stages"][state["stage_idx"]]
    rnd = state.get("stage_round", 1)
    manager.push(session.id, "phase", {"phase": stage["id"], "turn": state["turns"] + 1, "round": rnd})
    mock_q = brain.interview_followup(prev_q, prev_a, weakness, stage["label"], rnd)
    text = ""
    async for token in stream_chat([{"role": "system", "content": FOLLOWUP_SYSTEM},
                                    {"role": "user", "content": f"环节：{stage['label']}\n上一问：{prev_q}\n候选人上一答：{prev_a}\n弱点：{weakness}\n生成追问。"}],
                                   mock_text=mock_q):
        text += token
        manager.push(session.id, "token", {"text": token})
    state["current_question"] = text
    state["turns"] += 1
    state["history"].append({"stage": stage["id"], "round": rnd, "q": text})
    session.stage_state = state
    flag_modified(session, "stage_state")
    await db.commit()


async def opening(db: AsyncSession, session: InterviewSession) -> None:
    from app.api.profiles import latest_resume

    state = session.stage_state
    row = await latest_resume(db, session.profile_id)
    if row is not None:
        state["label"] = row.json.get("basics", {}).get("label", "")
        state["skills"] = [s.get("name", "") for s in row.json.get("skills", [])][:4]
    session.status = "probing"
    state["stage_round"] = 1
    await db.commit()
    q = await _pick_question(db, state["role_tag"], STAGES[0][0], state["jd_tags"], 0)
    await _stream_question(db, session, q)


def _mock_eval(answer: str, stage: str) -> dict:
    a = brain.analyze(answer)
    score = (80 if a["detailed"] else 45) + (5 if a["star"] else 0) + (5 if a["quant"] else 0) - (10 if a["vague"] else 0)
    score = max(0, min(100, score))
    return {"score": score, "star": a["star"], "quant": a["quant"],
            "comment": brain.interview_comment(a, stage, score)}


async def _advance(db: AsyncSession, session: InterviewSession, state: dict) -> bool:
    state["stage_idx"] += 1
    state["stage_round"] = 1
    end = state["stage_idx"] >= len(STAGES)
    session.stage_state = state
    flag_modified(session, "stage_state")
    await db.commit()
    if end:
        await closing(db, session)
    else:
        q = await _pick_question(db, state["role_tag"], STAGES[state["stage_idx"]][0], state["jd_tags"], state["turns"])
        await _stream_question(db, session, q)
    return end


async def process_answer(db: AsyncSession, session: InterviewSession, answer: str) -> bool:
    state = session.stage_state
    stage = state["stages"][state["stage_idx"]]
    stage.setdefault("rounds", [])
    state["history"][-1]["a"] = answer
    state["history"][-1]["round"] = len(stage["rounds"]) + 1
    verdict = await json_chat(
        [{"role": "system", "content": EVAL_SYSTEM},
         {"role": "user", "content": f"环节：{stage['label']}\n问题：{state['current_question']}\n回答：{answer}"}],
        model=settings.model_chat, temperature=0.2, mock_factory=lambda: _mock_eval(answer, stage["id"]),
    )
    issues = []
    if not verdict.get("star"):
        issues.append("缺 STAR 结构")
    if not verdict.get("quant") and stage["id"] != "reverse":
        issues.append("缺量化证据")
    score = max(0, min(100, int(verdict.get("score", 0) or 0)))
    is_stuck = brain.stuck(answer) or (bool(stage["rounds"]) and answer.strip() == stage["rounds"][-1]["a"].strip())
    round_rec = {"q": state["current_question"], "a": answer, "score": score,
                 "star": bool(verdict.get("star")), "quant": bool(verdict.get("quant")),
                 "comment": verdict.get("comment", ""), "issues": issues, "stuck": is_stuck}
    stage["rounds"].append(round_rec)
    rounds_done = len(stage["rounds"])
    advance = score >= (60 if stage["id"] == "reverse" else 75) or is_stuck
    if advance:
        agg = round(sum(r["score"] for r in stage["rounds"]) / rounds_done)
        comment = round_rec["comment"]
        if is_stuck and score < (60 if stage["id"] == "reverse" else 75):
            comment += " 思路卡住了，先放行，这块回去补。"
        stage.update({"status": "done", "score": agg, "comment": comment,
                      "issues": sorted({i for r in stage["rounds"] for i in r["issues"]})})
    session.stage_state = state
    flag_modified(session, "stage_state")
    await db.commit()
    manager.push(session.id, "inner_os", {"suspicion": 0, "text": round_rec["comment"]})
    manager.push(session.id, "verdict", {"target": stage["id"], "defense": stage["score"] if advance else score,
                                         "status": "done" if advance else "round", "round": rounds_done})

    if advance:
        return await _advance(db, session, state)
    state["stage_round"] = rounds_done + 1
    session.stage_state = state
    flag_modified(session, "stage_state")
    await db.commit()
    weakness = issues[0] if issues else ("回答空泛" if brain.analyze(answer)["vague"] else "深度不足")
    await _stream_followup(db, session, round_rec["q"], answer, weakness)
    return False


async def skip_stage(db: AsyncSession, session: InterviewSession) -> bool:
    """候选人主动表示没思路：结算当前环节并进入下一环节。"""
    state = session.stage_state
    stage = state["stages"][state["stage_idx"]]
    rounds = stage.setdefault("rounds", [])
    agg = round(sum(r["score"] for r in rounds) / len(rounds)) if rounds else 0
    stage.update({"status": "done", "score": agg,
                  "comment": rounds[-1]["comment"] if rounds else "未作答，主动跳过本环节。",
                  "issues": sorted({i for r in rounds for i in r["issues"]})})
    session.stage_state = state
    flag_modified(session, "stage_state")
    await db.commit()
    manager.push(session.id, "inner_os", {"suspicion": 0, "text": "他主动跳过了这个环节，记一笔。"})
    manager.push(session.id, "verdict", {"target": stage["id"], "defense": agg, "status": "done", "round": len(rounds)})
    return await _advance(db, session, state)


async def closing(db: AsyncSession, session: InterviewSession) -> None:
    session.status = "closing"
    await db.commit()
    manager.push(session.id, "phase", {"phase": "closing"})
    state = session.stage_state
    scores = [s["score"] for s in state["stages"] if s["score"] is not None]
    overall = round(sum(scores) / len(scores)) if scores else 0
    weak = [s["label"] for s in state["stages"] if s["score"] is not None and s["score"] < 60]
    async for token in stream_chat([{"role": "user", "content": "以面试官身份做收尾陈词，一句话，结合整体表现与偏弱环节，不要套话。"}],
                                   mock_text=brain.interview_close(overall, weak)):
        manager.push(session.id, "token", {"text": token})
    report = {
        "stages": state["stages"],
        "overall": overall,
        "expression_issues": sorted({i for s in state["stages"] for i in s["issues"]}),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    from app.grill.gaps import search_resources, tags_for_gap
    from app.models import GapItem

    for s in state["stages"]:
        if s["score"] is not None and s["score"] < 60:
            tags = tags_for_gap(f"iv-{s['id']}", s["label"] + " " + s["comment"],
                                [{"q": i} for i in s.get("issues", [])])
            res = await search_resources(db, tags)
            db.add(GapItem(id=new_id("gap"), profile_id=session.profile_id, skill_id=f"iv-{s['id']}",
                           source_session_id=session.id, status="open", resource_ids=[r.id for r in res]))
    session.report_json = report
    session.status = "reported"
    await db.commit()
    manager.push(session.id, "session_end", {"report_id": session.id})