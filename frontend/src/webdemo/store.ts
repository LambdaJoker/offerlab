// 在线演示版数据层：首启 fetch 快照种子，之后 localStorage 持久化（数据只存访客浏览器）。
export type Row = Record<string, any>;

const KEY = "offerlab-webdemo-v2";
const STATIC_TABLES = ["resources", "question_bank", "portfolio_projects"];

let tables: Record<string, Row[]> | null = null;
let initPromise: Promise<void> | null = null;
let saveTimer: number | undefined;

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
    })();
  }
  return initPromise;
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
      if (!STATIC_TABLES.includes(name)) out[name] = rows;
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