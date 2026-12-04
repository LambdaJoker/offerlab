export interface Round { name: string; date: string; status: string; note: string }
export interface Track {
  id: string; company: string; role: string; channel: string; applied_at: string;
  rounds: Round[]; result: string; note: string; updated_at: string;
}
export interface DebriefItem { id: string; question: string; company: string; status: string }
export interface View { name: string; q: string; result: string; sort: string; order: string }

export const ROUND_COLS = ["笔试", "一面", "二面", "三面", "HR面"];
export const ROUND_PRESETS = [...ROUND_COLS, "加面", "交叉面", "总监面"];
export const RESULTS = [
  { id: "ongoing", label: "进行中", cls: "bg-accent/10 text-accent" },
  { id: "offer", label: "Offer", cls: "bg-held/10 text-held" },
  { id: "rejected", label: "挂了", cls: "bg-seal/10 text-seal" },
  { id: "withdrawn", label: "已放弃", cls: "bg-ink/5 text-muted" },
];
export const RSTATUS = [
  { id: "scheduled", label: "已约", dot: "bg-info", cls: "text-info" },
  { id: "pending", label: "等反馈", dot: "bg-warn", cls: "text-warn" },
  { id: "passed", label: "通过", dot: "bg-held", cls: "text-held" },
  { id: "failed", label: "挂了", dot: "bg-seal", cls: "text-seal" },
];
export const SORTS = [
  { id: "applied_at", label: "投递时间" },
  { id: "updated_at", label: "最近更新" },
  { id: "rounds", label: "轮数" },
  { id: "company", label: "公司" },
];
export const CHANNELS = ["官网投递", "Boss 直聘", "实习僧", "牛客内推", "拉勾", "猎聘", "内推", "其他"];

export const rmeta = (s: string) => RSTATUS.find((x) => x.id === s) || RSTATUS[0];
export const resmeta = (s: string) => RESULTS.find((x) => x.id === s) || RESULTS[0];
export const d10 = (iso: string) => (iso || "").slice(0, 10);
export const md = (d: string) => (d || "").slice(5, 10);
export const emptyTrack = (): Track => ({
  id: "", company: "", role: "", channel: "官网投递", applied_at: new Date().toISOString().slice(0, 10),
  rounds: [], result: "ongoing", note: "", updated_at: "",
});
export const fmtLocal = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return fmtLocal(d);
};
export const dayGap = (a: string, b: string) =>
  Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / 86400000);
export const dayLabel = (n: number) => (n === 0 ? "今天" : n === 1 ? "明天" : n === 2 ? "后天" : `${n} 天后`);

export interface FunnelStep { label: string; n: number; pct: number; cls: string }

export function computeFunnel(rows: Track[]): FunnelStep[] {
  const applied = rows.length;
  const interviewed = rows.filter((t) => t.rounds.some((r) => r.name !== "笔试")).length;
  const passed = rows.filter((t) => t.rounds.some((r) => r.name !== "笔试" && r.status === "passed")).length;
  const offers = rows.filter((t) => t.result === "offer").length;
  const pct = (n: number) => (applied ? Math.round((n / applied) * 100) : 0);
  return [
    { label: "投递", n: applied, pct: applied ? 100 : 0, cls: "bg-accent/60" },
    { label: "进面", n: interviewed, pct: pct(interviewed), cls: "bg-info/70" },
    { label: "过面", n: passed, pct: pct(passed), cls: "bg-held/70" },
    { label: "Offer", n: offers, pct: pct(offers), cls: "bg-held" },
  ];
}

export interface Weekly { start: string; today: string; added: number; interviews: number; passed: number; pending: number }

export function computeWeekly(rows: Track[]): Weekly {
  const today = fmtLocal(new Date());
  const start = addDays(today, -6);
  const inRange = (d: string) => { const x = d10(d); return !!x && x >= start && x <= today; };
  let added = 0, interviews = 0, passed = 0, pending = 0;
  for (const t of rows) {
    if (inRange(t.applied_at)) added++;
    for (const r of t.rounds) {
      if (inRange(r.date)) { if (r.name !== "笔试") { interviews++; if (r.status === "passed") passed++; } }
      if (r.status === "pending") pending++;
    }
  }
  return { start, today, added, interviews, passed, pending };
}

export interface Stats { total: number; ongoing: number; offer: number; rejected: number; withdrawn: number; rounds: number }

export function computeStats(rows: Track[]): Stats {
  return {
    total: rows.length,
    ongoing: rows.filter((r) => r.result === "ongoing").length,
    offer: rows.filter((r) => r.result === "offer").length,
    rejected: rows.filter((r) => r.result === "rejected").length,
    withdrawn: rows.filter((r) => r.result === "withdrawn").length,
    rounds: rows.reduce((n, r) => n + r.rounds.length, 0),
  };
}

export interface Reminder { t: Track; r: Round; i: number; days: number }

export function computeReminders(rows: Track[]): Reminder[] {
  const today = fmtLocal(new Date());
  const end = addDays(today, 3);
  const out: Reminder[] = [];
  for (const t of rows) t.rounds.forEach((r, i) => {
    if (r.status !== "scheduled" || !r.date) return;
    if (r.date >= today && r.date <= end) out.push({ t, r, i, days: dayGap(today, r.date) });
  });
  return out.sort((a, b) => a.r.date.localeCompare(b.r.date));
}

export interface Stale { t: Track; days: number }

/** 该跟进的记录：还在进行中、下一轮没约上、最近一次动静已经超过 days 天。 */
export function computeStale(rows: Track[], days = 7): Stale[] {
  const today = fmtLocal(new Date());
  const out: Stale[] = [];
  for (const t of rows) {
    if (t.result !== "ongoing") continue;
    // 已经约好下一轮的走面试提醒，不算冷掉
    if (t.rounds.some((r) => r.status === "scheduled" && !!r.date && r.date >= today)) continue;
    const dates = [d10(t.applied_at), d10(t.updated_at), ...t.rounds.map((r) => d10(r.date))].filter(Boolean).sort();
    const last = dates[dates.length - 1];
    if (!last) continue;
    const gap = dayGap(last, today);
    if (gap >= days) out.push({ t, days: gap });
  }
  return out.sort((a, b) => b.days - a.days);
}

export function countOverdue(rows: Track[]): number {
  const today = fmtLocal(new Date());
  return rows.reduce((n, t) => n + t.rounds.filter((r) => r.status === "scheduled" && !!r.date && r.date < today).length, 0);
}
