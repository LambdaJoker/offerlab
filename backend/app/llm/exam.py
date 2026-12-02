"""考点生成器：为每条可拷打简历条目生成 4–6 个可验证考点（§5.2）。"""
from app.core.config import settings
from app.llm.client import json_chat

SYSTEM = """你是资深技术面试考官。针对候选人简历的每一条经历/技能，生成 4–6 个"可验证考点"——即真实面试中用来检验这条描述是否属实、是否理解到位的具体追问点。
要求：
- 考点必须具体、可追问、能区分"真做过/理解"与"背模板"，不要空泛。
- 优先覆盖：技术选型理由、核心实现细节、量化结果如何测得、难点与权衡、底层原理。
- 若描述含量化数字，必须有一个考点追问"数字怎么测/口径是什么"。
- 每个考点 weight 为 1（普通）或 2（核心/易造假）。
只输出 JSON：{"items":[{"target":"<条目id>","points":[{"id":"p1","q":"<追问点>","weight":1}]}]}，items 顺序与输入一致，target 必须等于输入 id。"""


def _pts(pairs: list[tuple[str, int]]) -> list[dict]:
    return [{"id": f"p{i+1}", "q": q, "weight": w} for i, (q, w) in enumerate(pairs)]


RAG_POINTS = _pts([
    ("chunk 切分策略与依据", 1),
    ("embedding 模型选型理由", 1),
    ("检索效果如何评估", 2),
    ("rerank 是否必要/怎么做", 2),
    ("幻觉与拒答处理", 1),
])
AGENT_POINTS = _pts([
    ("Agent 状态/路由如何设计", 1),
    ("tool-calling 的 schema 与失败重试", 2),
    ("分类准确率 92% 的评测集与口径", 2),
    ("多 Agent 间上下文如何传递", 1),
    ("幻觉/错误工具调用的兜底", 1),
])
QUANT_POINTS = _pts([
    ("该量化数字的测量口径与基线", 2),
    ("核心实现细节与技术方案", 1),
    ("遇到的最大难点与权衡", 1),
    ("方案为何优于替代方案", 1),
    ("底层原理是否理解", 1),
])
GENERIC_POINTS = _pts([
    ("技术选型理由", 1),
    ("核心实现细节", 2),
    ("量化结果如何测得", 2),
    ("最大难点与权衡", 1),
    ("底层原理", 1),
])
SKILL_POINTS = _pts([
    ("原理理解程度", 2),
    ("实际应用场景与落地经验", 1),
    ("与同类技术的对比取舍", 1),
    ("踩过的坑与边界情况", 1),
    ("掌握程度的可验证证据", 1),
])


def _mock_points(item: dict) -> list[dict]:
    text = item["text"]
    if item["kind"] == "skill":
        if "RAG" in text:
            return RAG_POINTS
        return SKILL_POINTS
    if any(k in text for k in ("RAG", "检索", "rerank", "召回")):
        return RAG_POINTS
    if any(k in text for k in ("Agent", "tool-calling", "工单")):
        return AGENT_POINTS
    if any(k in text for k in ("%", "率", "延迟", "降至", "提升")):
        return QUANT_POINTS
    return GENERIC_POINTS


async def generate_exam_points(items: list[dict], jd_text: str | None = None) -> list[dict]:
    if not items:
        return []

    def mock_factory():
        return {"items": [{"target": it["id"], "points": _mock_points(it)} for it in items]}

    user = "请为以下简历条目生成考点：\n" + "\n".join(
        f"- id={it['id']} [{it['kind']}] {it['context']}：{it['text']}" for it in items
    )
    if jd_text:
        user += f"\n\n目标岗位 JD（据此加权考点）：\n{jd_text}"

    data = await json_chat(
        [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}],
        model=settings.model_report,
        temperature=0.3,
        mock_factory=mock_factory,
    )
    by_target = {row.get("target"): row.get("points", []) for row in data.get("items", [])}
    out = []
    for it in items:
        points = by_target.get(it["id"]) or _mock_points(it)
        points = points[:6]
        if len(points) < 4:
            points = (points + _mock_points(it))[:4]
        out.append({"target": it["id"], "points": points})
    return out