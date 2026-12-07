// 考点生成器 mock（移植自 backend/app/llm/exam.py）。在线版考点存浏览器内存，仅本会话可见。
export interface Point { id: string; q: string; weight: number }
export interface Item { id: string; kind: string; context: string; text: string }

const pts = (pairs: [string, number][]): Point[] => pairs.map(([q, w], i) => ({ id: `p${i + 1}`, q, weight: w }));

const RAG_POINTS = pts([
  ["chunk 切分策略与依据", 1], ["embedding 模型选型理由", 1], ["检索效果如何评估", 2],
  ["rerank 是否必要/怎么做", 2], ["幻觉与拒答处理", 1],
]);
const AGENT_POINTS = pts([
  ["Agent 状态/路由如何设计", 1], ["tool-calling 的 schema 与失败重试", 2],
  ["分类准确率 92% 的评测集与口径", 2], ["多 Agent 间上下文如何传递", 1], ["幻觉/错误工具调用的兜底", 1],
]);
const QUANT_POINTS = pts([
  ["该量化数字的测量口径与基线", 2], ["核心实现细节与技术方案", 1], ["遇到的最大难点与权衡", 1],
  ["方案为何优于替代方案", 1], ["底层原理是否理解", 1],
]);
const GENERIC_POINTS = pts([
  ["技术选型理由", 1], ["核心实现细节", 2], ["量化结果如何测得", 2], ["最大难点与权衡", 1], ["底层原理", 1],
]);
const SKILL_POINTS = pts([
  ["原理理解程度", 2], ["实际应用场景与落地经验", 1], ["与同类技术的对比取舍", 1],
  ["踩过的坑与边界情况", 1], ["掌握程度的可验证证据", 1],
]);

function mockPoints(item: Item): Point[] {
  const text = item.text;
  if (item.kind === "skill") return text.includes("RAG") ? RAG_POINTS : SKILL_POINTS;
  if (["RAG", "检索", "rerank", "召回"].some((k) => text.includes(k))) return RAG_POINTS;
  if (["Agent", "tool-calling", "工单"].some((k) => text.includes(k))) return AGENT_POINTS;
  if (["%", "率", "延迟", "降至", "提升"].some((k) => text.includes(k))) return QUANT_POINTS;
  return GENERIC_POINTS;
}

export function generateExamPoints(items: Item[], jdText?: string | null): { target: string; points: Point[] }[] {
  const jdTokens = (jdText || "")
    .split(/[^a-zA-Z0-9\u4e00-\u9fa5+#.]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 24);
  return items.map((it) => {
    let points = mockPoints(it).slice(0, 6);
    if (jdTokens.length) {
      const low = it.text.toLowerCase();
      const hits = jdTokens.filter((k) => low.includes(k.toLowerCase())).slice(0, 2);
      const jdPoint: Point = hits.length
        ? { id: "jd-1", q: `目标 JD 重点要求「${hits.join(" / ")}」的线上边界与取舍`, weight: 2 }
        : { id: "jd-1", q: "该经历对目标岗位核心职责的可迁移证明", weight: 2 };
      points = [jdPoint, ...points].slice(0, 6);
    }
    if (points.length < 4) points = [...points, ...mockPoints(it)].slice(0, 4);
    return { target: it.id, points };
  });
}