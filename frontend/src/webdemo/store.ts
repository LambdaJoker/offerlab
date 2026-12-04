// 在线演示版数据层：首启 fetch 快照种子，之后 localStorage 持久化（数据只存访客浏览器）。
export type Row = Record<string, any>;

const KEY = "offerlab-webdemo-v3";
const JD_KEY = "offerlab-webdemo-jd-v1";
const STATIC_TABLES = ["resources", "question_bank", "portfolio_projects"];
const LAZY_TABLES = ["jd_pool"];

let tables: Record<string, Row[]> | null = null;
let initPromise: Promise<void> | null = null;
let lazyPromise: Promise<void> | null = null;
let saveTimer: number | undefined;

// JD 池单独存一个 key，避免每次保存简历都重复序列化近百万字符
function readJdCache(): Row[] | null {
  try {
    const raw = localStorage.getItem(JD_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    const rows = Array.isArray(v) ? v : v?.jd_pool;
    return Array.isArray(rows) && rows.length ? rows : null;
  } catch {
    return null;
  }
}

// SQLite 快照里 JSON 列可能是字符串，统一还原为对象/数组
function hydrate(rows: Row[]): Row[] {
  for (const r of rows) {
    for (const [k, v] of Object.entries(r)) {
      if (typeof v === "string" && (v[0] === "{" || v[0] === "[")) {
        try {
          const parsed = JSON.parse(v);
          if (parsed && typeof parsed === "object") r[k] = parsed;
        } catch { /* 普通文本，保持原样 */ }
      }
    }
  }
  return rows;
}

export function init(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const res = await fetch(`${import.meta.env.BASE_URL}webdemo/seed.json`);
      if (!res.ok) throw new Error("演示数据加载失败");
      const seed: Record<string, Row[]> = await res.json();
      let saved: Record<string, Row[]> | null = null;
      try {
        saved = JSON.parse(localStorage.getItem(KEY) || "null");
      } catch {
        saved = null;
      }
      tables = {};
      for (const [name, rows] of Object.entries(seed)) {
        tables[name] = hydrate(saved && !STATIC_TABLES.includes(name) && Array.isArray(saved[name]) ? saved[name] : rows);
      }
      const cachedJd = readJdCache() || (saved && Array.isArray(saved.jd_pool) ? saved.jd_pool : null);
      for (const name of LAZY_TABLES) {
        tables[name] = hydrate(name === "jd_pool" ? cachedJd || [] : []);
      }
    })();
  }
  return initPromise;
}

// 大表只在真正用到时取（雷达页），取到后写入 localStorage，下次免网络
function loadLazy(): Promise<void> {
  if (!lazyPromise) {
    lazyPromise = (async () => {
      const res = await fetch(`${import.meta.env.BASE_URL}webdemo/seed-jd.json`);
      if (!res.ok) throw new Error("演示数据加载失败");
      const seed: Record<string, Row[]> = await res.json();
      for (const name of LAZY_TABLES) {
        if (tables && !tables[name]?.length) tables[name] = hydrate(seed[name] || []);
      }
      if (tables?.["jd_pool"]?.length) {
        try {
          localStorage.setItem(JD_KEY, JSON.stringify({ jd_pool: tables["jd_pool"] }));
        } catch { /* 配额不足时每次打开雷达重新取快照 */ }
      }
    })().catch(() => { /* 保持空表，雷达页会提示无数据 */ });
  }
  return lazyPromise;
}

export async function ensure(name: string): Promise<void> {
  if (!tables) await init();
  if (LAZY_TABLES.includes(name) && !t(name).length) await loadLazy();
}

function t(name: string): Row[] {
  if (!tables) throw new Error("webdemo store not initialized");
  if (!tables[name]) tables[name] = [];
  return tables[name];
}

export function all(name: string): Row[] {
  return t(name);
}

export function get(name: string, id: string): Row | undefined {
  return t(name).find((r) => r.id === id);
}

export function insert(name: string, row: Row): Row {
  t(name).push(row);
  commit();
  return row;
}

export function remove(name: string, pred: (r: Row) => boolean): void {
  tables![name] = t(name).filter((r) => !pred(r));
  commit();
}

export function commit(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    if (!tables) return;
    const out: Record<string, Row[]> = {};
    for (const [name, rows] of Object.entries(tables)) {
      if (!STATIC_TABLES.includes(name) && !LAZY_TABLES.includes(name)) out[name] = rows;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(out));
    } catch {
      // 浏览器存储配额满时放弃持久化，本次会话仍可用
    }
  }, 250);
}

export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}