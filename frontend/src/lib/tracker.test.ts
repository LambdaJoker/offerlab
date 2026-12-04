import { describe, expect, it } from "vitest";
import { computeReminders, computeStale, dayGap, type Track } from "./tracker";

const shift = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const track = (over: Partial<Track> = {}): Track => ({
  id: "t1", company: "某公司", role: "后端", channel: "官网投递", applied_at: shift(-20),
  rounds: [], result: "ongoing", note: "", updated_at: shift(-20), ...over,
});

describe("dayGap", () => {
  it("按自然日相减，跨月也正确", () => {
    expect(dayGap("2026-03-01", "2026-03-08")).toBe(7);
    expect(dayGap("2026-02-27", "2026-03-02")).toBe(3);
    expect(dayGap("2026-03-08", "2026-03-01")).toBe(-7);
  });
});

describe("computeStale", () => {
  it("进行中、没约下一轮、超过 7 天没动静的才提醒", () => {
    const rows = [
      track({ id: "stale", company: "冷掉公司", applied_at: shift(-20), updated_at: shift(-20) }),
      track({ id: "fresh", company: "刚投公司", applied_at: shift(-1), updated_at: shift(-1) }),
    ];
    const out = computeStale(rows);
    expect(out.map((x) => x.t.id)).toEqual(["stale"]);
    expect(out[0].days).toBe(20);
  });

  it("已经约好下一轮的不算冷掉", () => {
    const rows = [track({
      applied_at: shift(-20), updated_at: shift(-20),
      rounds: [{ name: "一面", date: shift(2), status: "scheduled", note: "" }],
    })];
    expect(computeStale(rows)).toEqual([]);
  });

  it("最近动静取投递 / 轮次 / 更新时间里最新的一天", () => {
    const rows = [track({
      applied_at: shift(-20), updated_at: shift(-20),
      rounds: [{ name: "一面", date: shift(-12), status: "pending", note: "" }],
    })];
    expect(computeStale(rows)[0].days).toBe(12);
  });

  it("已结束（Offer / 挂了 / 已放弃）不提醒", () => {
    const rows = ["offer", "rejected", "withdrawn"].map((result, i) =>
      track({ id: `x${i}`, result, applied_at: shift(-30), updated_at: shift(-30) }));
    expect(computeStale(rows)).toEqual([]);
  });

  it("按冷掉的天数从多到少排", () => {
    const rows = [
      track({ id: "a", applied_at: shift(-10), updated_at: shift(-10) }),
      track({ id: "b", applied_at: shift(-25), updated_at: shift(-25) }),
    ];
    expect(computeStale(rows).map((x) => x.t.id)).toEqual(["b", "a"]);
  });
});

describe("computeReminders", () => {
  it("只提醒未来 3 天内已约的轮次，并按日期排序", () => {
    const rows = [
      track({ id: "soon", rounds: [{ name: "一面", date: shift(1), status: "scheduled", note: "" }] }),
      track({ id: "later", rounds: [{ name: "二面", date: shift(5), status: "scheduled", note: "" }] }),
      track({ id: "past", rounds: [{ name: "一面", date: shift(-1), status: "scheduled", note: "" }] }),
      track({ id: "done", rounds: [{ name: "一面", date: shift(1), status: "passed", note: "" }] }),
    ];
    const out = computeReminders(rows);
    expect(out.map((x) => x.t.id)).toEqual(["soon"]);
    expect(out[0].days).toBe(1);
  });
});
