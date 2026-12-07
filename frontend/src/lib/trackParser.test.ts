import { describe, expect, it } from "vitest";
import {
  buildBookmarkletHref,
  decodeIngestPayload,
  encodeIngestPayload,
  mergeRoundIntoTrack,
  normalizeCompany,
  parseNotices,
} from "./trackParser";
import type { Track } from "./tracker";

const EXISTING: Track[] = [
  {
    id: "tr-bd",
    company: "字节跳动科技有限公司",
    role: "AI应用开发实习生",
    channel: "官网",
    applied_at: "2026-12-01T00:00:00Z",
    rounds: [{ name: "笔试", date: "2026-12-03", status: "passed", note: "" }],
    result: "ongoing",
    note: "",
    updated_at: "2026-12-03T00:00:00Z",
  },
];

describe("trackParser", () => {
  it("normalizeCompany 剥离有限公司等后缀并匹配已有台账", () => {
    expect(normalizeCompany("字节跳动科技有限公司")).toBe("字节跳动");
    const out = parseNotices(
      "【字节跳动】同学你好，诚挚邀请您参加AI应用开发实习生一面，面试时间：2026年12月9日 14:30，腾讯会议号 123-456-789。",
      { existingTracks: EXISTING },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      company: "字节跳动",
      role: "AI应用开发实习生",
      round_name: "一面",
      round_status: "scheduled",
      date: "2026-12-09",
      result: "ongoing",
      matched_track_id: "tr-bd",
      action: "update",
    });
  });

  it("识别感谢信并标为 failed + rejected", () => {
    const out = parseNotices("感谢您关注美团校园招聘！很遗憾地通知您，您的背景与后端开发工程师暂不匹配，本次流程已结束。");
    expect(out[0]).toMatchObject({
      company: "美团",
      round_status: "failed",
      result: "rejected",
      action: "create",
    });
  });

  it("识别 Offer 并支持轮次增量合并", () => {
    const out = parseNotices("恭喜您获得腾讯 AI工程师 正式Offer（录用意向书），HR将尽快联系谈薪。", { existingTracks: EXISTING });
    expect(out[0]).toMatchObject({ company: "腾讯", round_status: "passed", result: "offer" });
    const merged = mergeRoundIntoTrack(EXISTING[0].rounds, {
      round_name: "一面",
      round_status: "scheduled",
      date: "2026-12-09",
      note: "腾讯会议",
    });
    expect(merged).toHaveLength(2);
    expect(merged[1].name).toBe("一面");
  });

  it("Bookmarklet 载荷编解码往返一致", () => {
    const token = encodeIngestPayload({
      title: "招聘 - Agent 工程师",
      h1: "Agent 工程师",
      url: "https://example.com/job/1",
      text: "负责 RAG 与 Agent 编排",
      mode: "jd",
    });
    const decoded = decodeIngestPayload(`#payload=${token}`);
    expect(decoded).toMatchObject({ title: "招聘 - Agent 工程师", mode: "jd" });
    const href = buildBookmarkletHref("http://127.0.0.1:5173", "pf-1", "auto");
    expect(href.startsWith("javascript:")).toBe(true);
  });
});
