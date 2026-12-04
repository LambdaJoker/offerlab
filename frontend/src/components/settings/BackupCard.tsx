import { useEffect, useRef, useState } from "react";
import { ask, toast } from "../../store/ui";

const DATA_KEY = "offerlab-webdemo-v3";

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
    let parsed: { app?: string; data?: unknown; exported_at?: string } | null = null;
    try {
      parsed = JSON.parse(await f.text());
    } catch {
      toast("文件不是有效的 JSON", { tone: "warn" });
      return;
    }
    // 备份文件外面可能包一层 { app, data, exported_at }，也可能就是裸数据
    const data: unknown = parsed?.app === "offerlab" && parsed?.data ? parsed.data : parsed;
    const profiles = (data as { profiles?: unknown } | null)?.profiles;
    if (!data || typeof data !== "object" || !Array.isArray(profiles) || profiles.length === 0) {
      toast("不是有效的 OfferLab 备份（缺少档案数据）", { tone: "warn" });
      return;
    }
    const when = parsed?.exported_at ? new Date(parsed.exported_at).toLocaleString("zh-CN") : "未知时间";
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
