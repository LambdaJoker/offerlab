import { describe, expect, it } from "vitest";
import { heuristicParseResume, normalizeParsedResume } from "./resumeParser";

const SAMPLE_MD = `
# 李四
求职意向：AI 应用开发工程师
手机：13912345678 | 邮箱：lisi@example.com | GitHub: github.com/lisi-ai

## 教育经历
上海交通大学  本科  软件工程  2023.09 - 2027.06
GPA 3.82/4.0（专业前 8%）

## 专业技能
- Python / FastAPI：精通异步接口开发与 SSE 流式编排
- RAG / LangGraph：熟悉混合检索重排与多 Agent 状态机

## 项目经历
企业级 RAG 知识库问答平台  2026.03 - 2026.06
- 基于 BGE-M3 + BM25 混合召回与 Reranker 重排，Top-3 命中率从 64% 提升至 89%
- 使用 Redis 缓存高频 query 向量，P99 延迟稳定在 320ms

## 实习经历
字节跳动 | AI 研发实习生  2026.07 - 2026.10
- 参与 Agent 工具调用评测流水线建设，覆盖 420 条回归用例
`;

describe("resumeParser", () => {
  it("从 Markdown / PDF 纯文本离线提取完整结构化简历并赋予唯一稳定 ID", () => {
    const raw = heuristicParseResume(SAMPLE_MD);
    const res = normalizeParsedResume(raw, "pf-test");

    expect(res.basics.name).toBe("李四");
    expect(res.basics.label).toBe("AI 应用开发工程师");
    expect(res.basics.phone).toBe("13912345678");
    expect(res.basics.email).toBe("lisi@example.com");
    expect(res.basics.github).toBe("https://github.com/lisi-ai");

    expect(res.education).toHaveLength(1);
    expect(res.education[0].school).toBe("上海交通大学");
    expect(res.education[0].gpa).toContain("3.82");

    expect(res.skills.length).toBeGreaterThanOrEqual(2);
    expect(res.skills[0]).toMatchObject({ id: "sk-01", claimedLevel: "精通" });

    expect(res.projects).toHaveLength(1);
    expect(res.projects[0].bullets).toHaveLength(2);
    expect(res.projects[0].bullets[0].id).toBe("pr-01-b1");

    expect(res.experience).toHaveLength(1);
    expect(res.experience[0].org).toBe("字节跳动");
    expect(res.experience[0].bullets[0].id).toBe("ex-01-b1");
  });

  it("兼容标准 JSON Resume (work / institution / highlights) 归一化导入", () => {
    const res = normalizeParsedResume({
      basics: { name: "王五", label: "后端开发工程师", url: "https://wangwu.dev" },
      education: [{ institution: "浙江大学", studyType: "硕士", area: "计算机技术", startDate: "2024-09", endDate: "2027-03" }],
      work: [{ name: "腾讯云", position: "后台开发实习生", highlights: ["优化网关限流策略，QPS 提升 35%"] }],
      skills: [{ name: "Go", level: "精通", keywords: ["Gin", "gRPC"] }],
    });
    expect(res.basics.website).toBe("https://wangwu.dev");
    expect(res.education[0].school).toBe("浙江大学");
    expect(res.experience[0].org).toBe("腾讯云");
    expect(res.experience[0].bullets[0].text).toContain("35%");
    expect(res.skills[0].detail).toBe("Gin、gRPC");
  });

  it("按熟练度前缀行拆解技能清单（如 精通/熟悉: A, B, C）", () => {
    const raw = heuristicParseResume(`陈思远
后端开发工程师
技能
精通：Go、MySQL、Redis
了解: Kafka, Rust
`);
    const res = normalizeParsedResume(raw);
    expect(res.basics.name).toBe("陈思远");
    expect(res.skills.map((s) => s.name)).toEqual(["Go", "MySQL", "Redis", "Kafka", "Rust"]);
    expect(res.skills[0].claimedLevel).toBe("精通");
    expect(res.skills[3].claimedLevel).toBe("了解");
  });
});
