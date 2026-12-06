import { useRef, useState } from "react";
import { api } from "../../lib/api";
import { useProfileStore } from "../../store/profile";
import { ask, toast } from "../../store/ui";

interface BackupPayload {
  format?: string;
  exported_at?: string;
  profiles?: unknown[];
}

/** 本地完整版的全量备份：走后端 /api/backup，覆盖档案、简历版本、拷打、面试、JD、看板、台账、复盘与自定义课程。 */
export default function LocalBackupCard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onExport = async () => {
    setBusy(true);
    try {
      const data = await api.get<BackupPayload>("/backup/export");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `offerlab-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast(`已导出 ${data.profiles?.length ?? 0} 个档案的全部数据（不含模型密钥）`);
    } catch (err) {
      toast(`导出失败：${(err as Error).message}`, { tone: "warn" });
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    let parsed: BackupPayload;
    try {
      parsed = JSON.parse(await f.text());
    } catch {
      toast("文件不是有效的 JSON", { tone: "warn" });
      return;
    }
    if (parsed?.format !== "offerlab-backup" || !Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
      toast("不是有效的 OfferLab 备份（缺少档案数据）", { tone: "warn" });
      return;
    }
    const when = parsed.exported_at ? new Date(parsed.exported_at).toLocaleString("zh-CN") : "未知时间";
    const ok = await ask({
      title: "把备份里的档案恢复进来？",
      body: `备份导出时间：${when}，共 ${parsed.profiles.length} 个档案。恢复会新建档案，不会覆盖或删除现有数据。`,
      confirmLabel: "恢复为新档案",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await api.post<{ restored: number }>("/backup/import", parsed);
      await useProfileStore.getState().fetchProfiles();
      toast(`已恢复 ${res.restored} 个档案，可在档案馆查看`);
    } catch (err) {
      toast(`恢复失败：${(err as Error).message}`, { tone: "warn" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card rise p-5 sm:p-6" style={{ animationDelay: "80ms" }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">数据备份</h2>
        <span className="tag">本机 SQLite</span>
      </div>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
        一键导出全部业务数据为 JSON（档案 / 简历版本 / 拷打与面试记录 / JD / 看板 / 台账 / 复盘 / 自定义课程），
        换设备或重装前备份。导入会把备份里的档案恢复成新档案，不会覆盖现有数据。模型密钥不在备份内。
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary text-xs" disabled={busy} onClick={onExport}>
          {busy ? "处理中…" : "导出全部数据"}
        </button>
        <button type="button" className="btn-ghost text-xs" disabled={busy} onClick={() => fileRef.current?.click()}>
          导入备份
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={onFile} />
      </div>
    </section>
  );
}
