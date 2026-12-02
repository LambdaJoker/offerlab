import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ResumeDocument from "../components/resume/ResumeDocument";
import { downloadResume, useResumeStore } from "../store/resume";
import { PAPERS, loadPaper, paperPreset, savePaper } from "../lib/paper";
import type { PaperSize } from "../lib/paper";
import type { Resume } from "../lib/types";

function FieldErrors() {
  const errors = useResumeStore((s) => s.fieldErrors);
  const clear = useResumeStore((s) => s.clearErrors);
  if (errors.length === 0) return null;
  return (
    <div className="rounded-xl border border-seal/30 bg-seal/5 p-3 text-sm">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-seal">校验失败（精确到字段）</span>
        <button onClick={clear} className="text-xs text-muted hover:underline">关闭</button>
      </div>
      <ul className="mt-1 space-y-0.5 font-mono text-[12px] text-seal">
        {errors.map((e, i) => <li key={i}>{e.loc.join(".")} → {e.msg}</li>)}
      </ul>
    </div>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const importText = useResumeStore((s) => s.importText);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const submit = async () => {
    setBusy(true);
    const ok = await importText(text);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm">
      <div className="card rise w-full max-w-2xl p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold tracking-tight">导入简历 JSON</h3>
          <button onClick={onClose} className="text-muted hover:text-ink">✕</button>
        </div>
        <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)}
          className="input mt-3 font-mono text-[12px]"
          placeholder='{ "basics": { "name": "..." }, ... }' />
        <div className="mt-3 flex items-center gap-2">
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
          <button onClick={() => fileRef.current?.click()} className="btn-ghost">选择 .json 文件</button>
          <button onClick={submit} disabled={busy || !text.trim()} className="btn-primary ml-auto">
            {busy ? "校验中…" : "校验并导入"}
          </button>
        </div>
        <div className="mt-3"><FieldErrors /></div>
      </div>
    </div>
  );
}

function VersionsDialog({ onClose }: { onClose: () => void }) {
  const versions = useResumeStore((s) => s.versions);
  const version = useResumeStore((s) => s.version);
  const rollback = useResumeStore((s) => s.rollback);
  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm">
      <div className="card rise w-full max-w-md p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold tracking-tight">版本快照</h3>
          <button onClick={onClose} className="text-muted hover:text-ink">✕</button>
        </div>
        <ul className="mt-3 max-h-80 space-y-1.5 overflow-auto">
          {versions.map((v) => (
            <li key={v.id} className="flex items-center justify-between rounded-xl border border-line/50 bg-bg px-3 py-2 text-sm">
              <span className="font-mono">v{v.version}{v.version === version && <span className="ml-1 text-accent">（当前）</span>}</span>
              <span className="text-[11px] text-muted">{new Date(v.created_at).toLocaleString("zh-CN")}</span>
              <button onClick={async () => { await rollback(v.id); onClose(); }} disabled={v.version === version}
                className="text-xs font-medium text-accent hover:underline disabled:opacity-40">回滚</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function JsonView() {
  const draft = useResumeStore((s) => s.draft);
  const profileId = useResumeStore((s) => s.profileId);
  const setDraft = useResumeStore((s) => s.setDraft);
  const [text, setText] = useState(() => JSON.stringify(draft, null, 2));
  const [err, setErr] = useState("");
  useEffect(() => {
    const cur = useResumeStore.getState().draft;
    setText(JSON.stringify(cur, null, 2));
    setErr("");
  }, [profileId]);
  if (!draft) return null;
  const onChange = (v: string) => {
    setText(v);
    try {
      const parsed = JSON.parse(v) as Resume;
      if (!parsed.basics) throw new Error("缺少 basics");
      setErr("");
      setDraft(() => parsed);
    } catch (e) {
      setErr(String(e));
    }
  };
  return (
    <div className="mx-auto max-w-[820px]">
      <textarea value={text} onChange={(e) => onChange(e.target.value)} spellCheck={false}
        className="h-[75vh] w-full rounded-2xl border border-line/50 bg-[#1d1d1f] p-4 font-mono text-[12px] leading-relaxed text-[#f5f5f7] outline-none focus:border-accent" />
      {err && <p className="mt-2 font-mono text-[11px] text-seal">JSON 未生效：{err}</p>}
    </div>
  );
}

export default function ResumeWorkshop() {
  const { id } = useParams();
  const { draft, dirty, saving, version, load, save } = useResumeStore();
  const [view, setView] = useState<"doc" | "json">("doc");
  const [showImport, setShowImport] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [paper, setPaper] = useState<PaperSize>(loadPaper);
  const paperMeta = paperPreset(paper);
  useEffect(() => { savePaper(paper); }, [paper]);

  useEffect(() => { if (id) load(id); }, [id, load]);
  if (!draft) return <div className="p-8 text-muted">调卷中…</div>;
  const isEmpty = !draft.basics.summary && draft.skills.length === 0 && draft.projects.length === 0 && draft.experience.length === 0 && draft.education.length === 0;

  return (
    <div>
      <style media="print">{`@page { size: ${paperMeta.page}; }`}</style>
      <div className="no-print sticky top-[5.625rem] z-30 mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line/60 bg-surface/95 px-3 py-2 shadow-[0_4px_16px_rgba(0,0,0,0.06)] backdrop-blur-xl sm:top-[6.125rem]">
        <div className="seg">
          <button onClick={() => setView("doc")} className={`seg-item ${view === "doc" ? "active" : ""}`}>纸面</button>
          <button onClick={() => setView("json")} className={`seg-item ${view === "json" ? "active" : ""}`}>JSON</button>
        </div>
        <button className="btn-ghost" onClick={() => setShowImport(true)}>导入</button>
        <button className="btn-ghost" onClick={() => downloadResume(draft, `${id}-resume.json`)}>导出</button>
        <label className="flex items-center gap-1.5 rounded-full border border-line bg-surface pl-3 text-xs text-muted transition hover:bg-bg focus-within:border-accent">
          纸张
          <select value={paper} onChange={(e) => setPaper(e.target.value as PaperSize)}
            className="appearance-none rounded-full bg-transparent py-2 pl-0.5 text-xs text-ink outline-none"
            aria-label="打印纸张尺寸">
            {PAPERS.map((p) => <option key={p.id} value={p.id}>{p.label} · {p.mm}</option>)}
          </select>
          <span aria-hidden className="pointer-events-none pr-3 text-[9px] text-muted">▾</span>
        </label>
        <button className="btn-ghost" onClick={() => window.print()}>打印 / PDF</button>
        <button className="btn-ghost" onClick={() => setShowVersions(true)}>版本 v{version}</button>
        <span className="hidden text-xs text-muted sm:inline">点击纸面任意元素块即可编辑</span>
        <button onClick={() => save()} disabled={saving || !dirty} className="btn-primary ml-auto">
          {saving ? "保存中…" : dirty ? "保存修改 *" : "已保存"}
        </button>
      </div>
      <div className="no-print mb-4"><FieldErrors /></div>

      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/20 bg-accent/[0.04] px-4 py-2.5">
        <p className="text-xs text-muted">简历填得差不多了？让 AI 面试官逐条拷问，答不上来的地方就是真面上的洞。</p>
        <Link to={`/p/${id}/grill`} className="btn-ghost shrink-0 border-accent/30 text-accent hover:bg-accent/10">
          进入简历拷打室 ›
        </Link>
      </div>

      {view === "doc" ? (
        <>
          {isEmpty && (
            <div className="no-print mx-auto mb-3 max-w-[820px] rounded-xl border border-dashed border-line bg-bg px-4 py-2.5 text-xs leading-relaxed text-muted">
              纸面还是空的：点击任意区块即可就地编辑，或点上方「导入」粘贴已有简历 JSON；填完记得保存，再去拷打室接受检验。
            </div>
          )}
          <ResumeDocument width={paperMeta.width} />
        </>
      ) : <JsonView />}

      {showImport && <ImportDialog onClose={() => setShowImport(false)} />}
      {showVersions && <VersionsDialog onClose={() => setShowVersions(false)} />}
    </div>
  );
}