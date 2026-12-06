import { describe, expect, it } from "vitest";
import { previewFollowUp, previewInterrogate } from "./previewInterrogate";

describe("previewInterrogate", () => {
  it("flags vague overclaim without numbers as high risk", () => {
    const res = previewInterrogate("精通高并发微服务架构");
    expect(res.tone).toBe("bad");
    expect(res.bars).toBeLessThanOrEqual(2);
    expect(res.tags).toContain("缺量化口径");
    expect(res.question).toContain("精通");
  });

  it("rewards specific tech anchor + quantification + detail", () => {
    const res = previewInterrogate(
      "使用 FastAPI + Redis 缓存与限流降级重构网关，P99 延迟从 180ms 降至 32ms，支撑 1.2万 QPS 压测通过",
    );
    expect(res.tone).toBe("good");
    expect(res.bars).toBe(4);
    expect(res.tags.some((t) => t.startsWith("含指标"))).toBe(true);
  });

  it("gives mid-tier doubt verdict when partially grounded", () => {
    const res = previewInterrogate("基于 RAG 检索增强问答，召回率提升 40%");
    expect(["warn", "good"]).toContain(res.tone);
    expect(res.bars).toBeGreaterThanOrEqual(3);
  });

  it("rebounds defense to 4/4 when follow-up reply includes metrics and fallback", () => {
    const fu = previewFollowUp(
      "用 Redis 实现分布式锁与热点缓存",
      "压测单节点 1.8万 QPS、P99 12ms；使用 Redisson 看门狗自动续期，Redis 超时触发本地 Caffeine 二级缓存降级并限流。",
    );
    expect(fu.tone).toBe("good");
    expect(fu.bars).toBe(4);
    expect(fu.verdict).toBe("防线守住");
  });

  it("drops or breaks defense when follow-up reply is vague evasion", () => {
    const fu = previewFollowUp("精通高并发微服务架构", "记不清了，没具体压测过");
    expect(fu.tone).toBe("bad");
    expect(fu.bars).toBe(1);
    expect(fu.verdict).toBe("防线击穿");
  });
});
