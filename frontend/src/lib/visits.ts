export interface VisitStats {
  total: number;
  firstAt: string;
  days: Record<string, number>;
}

export interface DayBucket {
  key: string;
  label: string;
  count: number;
  isToday: boolean;
}

const KEY = "offerlab-visits-v1";
const KEEP_DAYS = 60;

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function read(): VisitStats | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as VisitStats;
    if (!v || typeof v.total !== "number" || typeof v.days !== "object" || !v.days) return null;
    return v;
  } catch {
    return null;
  }
}

function recordVisit(): VisitStats {
  const now = new Date();
  const today = dayKey(now);
  const base = read();
  const days: Record<string, number> = { ...(base?.days ?? {}) };
  days[today] = (days[today] ?? 0) + 1;

  const cutoff = dayKey(new Date(now.getTime() - KEEP_DAYS * 86400000));
  for (const k of Object.keys(days)) {
    if (k < cutoff) delete days[k];
  }

  const next: VisitStats = {
    total: (base?.total ?? 0) + 1,
    firstAt: base?.firstAt || now.toISOString(),
    days,
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage unavailable or full: keep the in-memory count for this session
  }
  return next;
}

let recorded = false;

export function recordVisitOnce(): VisitStats {
  if (recorded) return read() ?? recordVisit();
  recorded = true;
  return recordVisit();
}

export function lastDays(stats: VisitStats, n = 7): DayBucket[] {
  const out: DayBucket[] = [];
  const now = new Date();
  const week = ["日", "一", "二", "三", "四", "五", "六"];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = dayKey(d);
    out.push({ key, label: week[d.getDay()], count: stats.days[key] ?? 0, isToday: i === 0 });
  }
  return out;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}.${mm}.${dd}`;
}

/* ---------- 全站累计访问（第三方公共计数器 abacus） ---------- */

export interface GlobalVisits {
  total: number;
  live: boolean;
  at?: string;
}

const GLOBAL_KEY = "offerlab-global-visits-v1";
const GLOBAL_URL = "https://abacus.jasoncameron.dev/hit/offerlab-tianchi/site-visits";

export function cachedGlobalVisits(): GlobalVisits | null {
  try {
    const raw = localStorage.getItem(GLOBAL_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { total?: unknown; at?: unknown };
    const total = Number(v.total);
    if (!Number.isFinite(total) || total < 0) return null;
    return { total, live: false, at: typeof v.at === "string" ? v.at : undefined };
  } catch {
    return null;
  }
}

let globalInflight: Promise<GlobalVisits | null> | null = null;

export function fetchGlobalVisits(): Promise<GlobalVisits | null> {
  if (globalInflight) return globalInflight;
  globalInflight = (async () => {
    const cached = cachedGlobalVisits();
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(GLOBAL_URL, { signal: ctrl.signal, cache: "no-store", referrerPolicy: "no-referrer" });
      window.clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { value?: unknown };
      const total = Number(data.value);
      if (!Number.isFinite(total) || total < 0) throw new Error("bad payload");
      const at = new Date().toISOString();
      try {
        localStorage.setItem(GLOBAL_KEY, JSON.stringify({ total, at }));
      } catch {
        // storage unavailable: still show the live value for this session
      }
      return { total, live: true, at };
    } catch {
      return cached;
    }
  })();
  return globalInflight;
}
