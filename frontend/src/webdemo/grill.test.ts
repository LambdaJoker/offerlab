import { describe, expect, it } from "vitest";
import { generateExamPoints, type Item } from "./exam";
import { prepareFocusItems } from "./grill";

const SAMPLE_ITEMS: Item[] = [
  { id: "pr-01-b1", kind: "bullet", context: "智能问答助手", text: "基于 LangGraph 编排三段式 Agent，上线后首响延迟降至 1.2s" },
  { id: "sk-01", kind: "skill", context: "核心技能", text: "RAG · 熟悉" },
  { id: "sk-02", kind: "skill", context: "核心技能", text: "PostgreSQL / Redis · 熟悉" },
];

describe("prepareFocusItems", () => {
  it("高重合问题直接挂到最匹配的简历条目", () => {
    const res = prepareFocusItems(SAMPLE_ITEMS, "LangGraph 编排三段式 Agent 怎么兜底？");
    expect(res.ft).toBe("pr-01-b1");
    expect(res.items).toHaveLength(3);
    expect(res.fq).toContain("LangGraph");
  });

  it("未命中现成条目时注入虚拟 focus-custom，避免静默丢题", () => {
    const res = prepareFocusItems(SAMPLE_ITEMS, "用 Redis 实现分布式锁与热点缓存时如何避免锁过期？");
    expect(res.ft).toBe("focus-custom");
    expect(res.items).toHaveLength(4);
    expect(res.items[0]).toMatchObject({ id: "focus-custom", context: "定向实战" });
  });

  it("短关键词重合新句仍走虚拟 focus-custom，不劫持通用技能标签", () => {
    const res = prepareFocusItems(SAMPLE_ITEMS, "用 Redis 实现分布式锁与热点缓存");
    expect(res.ft).toBe("focus-custom");
    expect(res.items[0]).toMatchObject({ id: "focus-custom", context: "定向实战" });
  });

  it("仅有两字泛词重合时不误挂到无关条目", () => {
    const res = prepareFocusItems(SAMPLE_ITEMS, "为什么选择延迟队列而不是定时轮询");
    expect(res.ft).toBe("focus-custom");
  });
});

describe("generateExamPoints", () => {
  it("传入目标 JD 文本时会前置插入 JD 关联考点", () => {
    const pts = generateExamPoints(SAMPLE_ITEMS, "熟悉 LangGraph Agent 编排与高并发限流");
    expect(pts[0].points[0].id).toBe("jd-1");
    expect(pts[0].points[0].q).toContain("LangGraph");
  });
});
