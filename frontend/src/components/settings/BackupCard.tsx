import { useEffect, useRef, useState } from "react";
import { ask, toast } from "../../store/ui";

const DATA_KEY = "offerlab-webdemo-v3";

const DEMO_TABLES = [
  "profiles", "resumes", "jd_targets", "grill_sessions", "grill_turns", "exam_points",
  "interview_sessions", "skill_graph", "gap_items", "applications", "debrief_items",
  "interview_tracks", "custom_resources",
];

interface LocalBundle {
  profile?: { id?: string };
  resumes?: Record<string, unknown>[];
  jd_targets?: Record<string, unknown>[];
  grill_sessions?: (Record<string, unknown> & {
    id?: string;
    turns?: Record<string, unknown>[];
    points?: Record<string, unknown>[];
  })[];
  interview_sessions?: Record<string, unknown>[];
  skill_graph?: Record<string, unknown>[];
  gap_items?: Record<string, unknown>[];
  applications?: Record<string, unknown>[];
  debrief_items?: Record<string, unknown>[];
  interview_tracks?: Record<string, unknown>[];
}

function convertLocalBackup(parsed: Record<string, unknown>): Record<string, unknown[]> | null {
  const bundles = parsed.profiles;
  if (!Array.isArray(bundles) || bundles.length === 0) return null;
  const out: Record<string, unknown[]> = Object.fromEntries(DEMO_TABLES.map((t) => [t, []]));
  if (Array.isArray(parsed.custom_resources)) out.custom_resources = parsed.custom_resources;
  for (const b of bundles as LocalBundle[]) {
    if (!b || typeof b !== "object" || !b.profile) continue;
    const pid = b.profile.id || "";
    out.profiles.push(b.profile);
    for (const r of b.resumes || []) out.resumes.push({ profile_id: pid, ...r });
    for (const j of b.jd_targets || []) out.jd_targets.push({ profile_id: pid, ...j });
    for (const gs of b.grill_sessions || []) {
      const { turns = [], points = [], ...sessionRow } = gs;
      out.grill_sessions.push({ profile_id: pid, ...sessionRow });
      for (const t of turns) out.grill_turns.push({ session_id: gs.id, ...t });
      for (const p of points) out.exam_points.push({ session_id: gs.id, ...p });
    }
    for (const iv of b.interview_sessions || []) out.interview_sessions.push({ profile_id: pid, ...iv });
    for (const sg of b.skill_graph || []) out.skill_graph.push({ profile_id: pid, ...sg });
    for (const g of b.gap_items || []) out.gap_items.push({ profile_id: pid, ...g });
    for (const a of b.applications || []) out.applications.push({ profile_id: pid, ...a });
    for (const d of b.debrief_items || []) out.debrief_items.push({ profile_id: pid, ...d });
    for (const trk of b.interview_tracks || []) out.interview_tracks.push({ profile_id: pid, ...trk });
  }
  return out.profiles.length ? out : null;
}

export default function BackupCard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [stat, setStat] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const store = await import("../../webdemo/store");
        await store.init();
        const p = store.all("profiles").length;
        const t = store.all("interview_tracks").length;
        const b = store.all("debrief_items").length;
        setStat(p || t || b ? `${p} 个档案 · ${t} 条台账 · ${b} 条复盘` : "还没有本地数据，导出会得到一个空备份");
      } catch {
        setStat("本地数据读取失败");
      }
    })();
  }, []);

  const onExport = async () => {
    let data: Record<string, unknown> = {};
    try {
      // 首访数据只在内存里，先落盘再导出，避免导出空备份
      const { commit } = await import("../../webdemo/store");
      commit();
      await new Promise((r) => setTimeout(r, 400));
      data = JSON.parse(localStorage.getItem(DATA_KEY) || "{}") || {};
    } catch {
      toast("本地数据读取失败，无法导出", { tone: "warn" });
      return;
    }
    const backup = { app: "offerlab", kind: "webdemo-backup", version: 1, exported_at: new Date().toISOString(), data };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `offerlab-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast("已导出全部数据（不含模型密钥）");
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(await f.text());
    } catch {
      toast("文件不是有效的 JSON", { tone: "warn" });
      return;
    }
    // 兼容 webdemo-backup、裸表结构、以及本地完整版 offerlab-backup
    let data: unknown = parsed?.app === "offerlab" && parsed?.data ? parsed.data : parsed;
    if (parsed?.format === "offerlab-backup") {
      data = convertLocalBackup(parsed);
    }
    const profiles = (data as { profiles?: unknown } | null)?.profiles;
    if (!data || typeof data !== "object" || !Array.isArray(profiles) || profiles.length === 0) {
      toast("不是有效的 OfferLab 备份（缺少档案数据）", { tone: "warn" });
      return;
    }
    const when = typeof parsed?.exported_at === "string" ? new Date(parsed.exported_at).toLocaleString("zh-CN") : "未知时间";
    const ok = await ask({
      title: "用这份备份覆盖当前数据？",
      body: `备份导出时间：${when}。导入后将覆盖此浏览器现有的档案、简历、台账与复盘，并刷新页面。建议先导出一份当前数据。`,
      confirmLabel: "覆盖并导入",
      danger: true,
    });
    if (!ok) return;
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
    location.reload();
  };

  return (
    <section className="card rise p-5 sm:p-6" style={{ animationDelay: "80ms" }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">数据备份</h2>
        <span className="tag">仅此浏览器</span>
      </div>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
        一键导出全部业务数据为 JSON（档案 / 简历版本 / 台账 / 复盘 / 拷打与面试记录 / 看板），换浏览器或存档前备份；导入会覆盖当前数据。
        模型密钥与 JD 池快照不在备份内，导入后 JD 池自动重新加载。
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary text-xs" onClick={onExport}>导出全部数据</button>
        <button type="button" className="btn-ghost text-xs" onClick={() => fileRef.current?.click()}>导入备份</button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={onFile} />
        <span className="text-[11px] text-muted">{stat}</span>
      </div>
    </section>
  );
}
