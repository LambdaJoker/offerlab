import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ResumeDocument from "../components/resume/ResumeDocument";
import ResumeModulesDialog from "../components/resume/ResumeModulesDialog";
import { downloadResume, useResumeStore } from "../store/resume";
import { toast } from "../store/ui";
import { renderResumePdf } from "../lib/pdf";
import {
  PAPERS, PAPER_LIMITS, CUSTOM_PAPER, fmtMm, loadPaper, paperFileTag, paperLabel, paperWidth, savePaper,
} from "../lib/paper";
import type { PaperChoice, PaperPreset } from "../lib/paper";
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

function PaperDialog({
  value, onApply, onClose,
}: {
  value: PaperChoice; onApply: (p: PaperChoice) => void; onClose: () => void;
}) {
  const [id, setId] = useState(value.id);
  const [w, setW] = useState(fmtMm(value.wMm));
  const [h, setH] = useState(fmtMm(value.hMm));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const wNum = Number(w);
  const hNum = Number(h);
  const inRange = (v: number, [lo, hi]: readonly [number, number]) => Number.isFinite(v) && v >= lo && v <= hi;
  const valid = inRange(wNum, PAPER_LIMITS.w) && inRange(hNum, PAPER_LIMITS.h);

  const choose = (p: PaperPreset) => {
    setId(p.id);
    setW(fmtMm(p.wMm));
    setH(fmtMm(p.hMm));
  };
  const edit = (setter: (v: string) => void) => (v: string) => {
    setId(CUSTOM_PAPER);
    setter(v);
  };
  const apply = () => {
    if (!valid) return;
    onApply({ id, wMm: wNum, hMm: hNum });
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="纸张尺寸" onClick={(e) => e.stopPropagation()}
        className="card rise w-full max-w-md p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold tracking-tight">纸张尺寸</h3>
            <p className="text-[11px] text-muted">用于屏幕预览、PDF 预览与浏览器打印</p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink">✕</button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {PAPERS.map((p) => (
            <button key={p.id} onClick={() => choose(p)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                id === p.id ? "border-accent bg-accent/10 text-accent" : "border-line bg-bg text-muted hover:border-accent/40"
              }`}>
              {p.label} · {fmtMm(p.wMm)} × {fmtMm(p.hMm)} mm
            </button>
          ))}
          <span className={`rounded-full border px-3 py-1 text-xs font-medium ${
            id === CUSTOM_PAPER ? "border-accent bg-accent/10 text-accent" : "border-dashed border-line bg-bg text-muted"
          }`}>自定义</span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-muted">宽度（mm）</span>
            <input type="number" min={PAPER_LIMITS.w[0]} max={PAPER_LIMITS.w[1]} step="0.1" value={w}
              onChange={(e) => edit(setW)(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-muted">高度（mm）</span>
            <input type="number" min={PAPER_LIMITS.h[0]} max={PAPER_LIMITS.h[1]} step="0.1" value={h}
              onChange={(e) => edit(setH)(e.target.value)} className="input" />
          </label>
        </div>
        <p className={`mt-1.5 text-[11px] ${valid ? "text-muted" : "text-seal"}`}>
          {valid
            ? `预览宽度约 ${Math.round((wNum * 96) / 25.4)} px · 范围 ${PAPER_LIMITS.w[0]}–${PAPER_LIMITS.w[1]} × ${PAPER_LIMITS.h[0]}–${PAPER_LIMITS.h[1]} mm`
            : `宽需在 ${PAPER_LIMITS.w[0]}–${PAPER_LIMITS.w[1]} mm、高需在 ${PAPER_LIMITS.h[0]}–${PAPER_LIMITS.h[1]} mm 之间`}
        </p>

        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost">取消</button>
          <button onClick={apply} disabled={!valid} className="btn-primary">应用尺寸</button>
        </div>
      </div>
    </div>
  );
}

function PdfPreviewDialog({
  url, name, pages, paperLabel, onClose,
}: {
  url: string; name: string; pages: number; paperLabel: string; onClose: () => void;
}) {
  const [imgs, setImgs] = useState<string[]>([]);
  const [progress, setProgress] = useState("正在准备预览…");
  const [err, setErr] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let dead = false;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const doc = await pdfjs.getDocument({ url }).promise;
      const out: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        if (dead) return;
        setProgress(`渲染第 ${i} / ${doc.numPages} 页…`);
        const page = await doc.getPage(i);
        const viewport = page.getViewport({ scale: 1.6 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("无法创建画布");
        await page.render({ canvasContext: ctx, viewport }).promise;
        out.push(canvas.toDataURL("image/jpeg", 0.92));
      }
      if (!dead) setImgs(out);
    })().catch((e) => {
      if (!dead) setErr(e instanceof Error ? e.message : String(e));
    });
    return () => { dead = true; };
  }, [url]);

  return (
    <div className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-ink/40 p-3 backdrop-blur-sm sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="PDF 预览" onClick={(e) => e.stopPropagation()}
        className="card rise flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-line/60 px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold tracking-tight">PDF 预览</h3>
            <p className="text-[11px] text-muted">{paperLabel} · 共 {imgs.length || pages} 页 · 与下载文件一致</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <a href={url} download={name} className="btn-primary">下载 PDF</a>
            <button onClick={onClose} className="btn-ghost">关闭</button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-bg px-4 py-4">
          {err ? (
            <div className="mx-auto mt-10 max-w-md rounded-xl border border-seal/30 bg-seal/5 p-4 text-center text-sm">
              <p className="font-medium text-seal">预览渲染失败</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">当前浏览器未能渲染 PDF：{err}。可点右上角「下载 PDF」后用本地阅读器查看。</p>
            </div>
          ) : imgs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-accent/25 border-t-accent" aria-hidden />
              {progress}
            </div>
          ) : (
            <div className="mx-auto flex max-w-[840px] flex-col gap-5">
              {imgs.map((src, i) => (
                <figure key={i}>
                  <img src={src} alt={`第 ${i + 1} 页`} className="w-full rounded-lg border border-line/60 bg-white shadow-[0_6px_24px_rgba(0,0,0,0.1)]" />
                  <figcaption className="mt-1.5 text-center text-[11px] text-muted">第 {i + 1} / {imgs.length} 页</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ResumeWorkshop() {
  const { id } = useParams();
  const { draft, dirty, saving, version, load, save } = useResumeStore();
  const [view, setView] = useState<"doc" | "json">("doc");
  const [showImport, setShowImport] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [showPaper, setShowPaper] = useState(false);
  const [showModules, setShowModules] = useState(false);
  const [paper, setPaper] = useState<PaperChoice>(loadPaper);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdf, setPdf] = useState<{ url: string; pages: number; name: string } | null>(null);
  const pdfUrl = useRef<string | null>(null);
  useEffect(() => { savePaper(paper); }, [paper]);
  useEffect(() => () => {
    if (pdfUrl.current) URL.revokeObjectURL(pdfUrl.current);
  }, []);

  useEffect(() => { if (id) load(id); }, [id, load]);
  if (!draft) return <div className="p-8 text-muted">调卷中…</div>;
  const isEmpty = !draft.basics.summary && draft.skills.length === 0 && draft.projects.length === 0 && draft.experience.length === 0 && draft.education.length === 0 && (draft.sections?.length ?? 0) === 0;

  const closePdf = () => {
    if (pdfUrl.current) URL.revokeObjectURL(pdfUrl.current);
    pdfUrl.current = null;
    setPdf(null);
  };

  const openPdfPreview = async () => {
    setPdfBusy(true);
    try {
      window.dispatchEvent(new Event("resume-close-edit"));
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const el = document.querySelector<HTMLElement>(".print-area");
      if (!el) throw new Error("未找到简历纸面");
      const { blob, pages } = await renderResumePdf(el, paper);
      if (pdfUrl.current) URL.revokeObjectURL(pdfUrl.current);
      pdfUrl.current = URL.createObjectURL(blob);
      setPdf({ url: pdfUrl.current, pages, name: `${draft.basics.name || "简历"}-${paperFileTag(paper)}.pdf` });
    } catch (e) {
      toast(`PDF 预览生成失败：${e instanceof Error ? e.message : String(e)}`, { tone: "warn" });
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div>
      <style media="print">{`@page { size: ${paper.wMm}mm ${paper.hMm}mm; }`}</style>
      <div className="no-print sticky top-[5.625rem] z-30 mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line/60 bg-surface/95 px-3 py-2 shadow-[0_4px_16px_rgba(0,0,0,0.06)] backdrop-blur-xl sm:top-[6.125rem]">
        <div className="seg">
          <button onClick={() => setView("doc")} className={`seg-item ${view === "doc" ? "active" : ""}`}>纸面</button>
          <button onClick={() => setView("json")} className={`seg-item ${view === "json" ? "active" : ""}`}>JSON</button>
        </div>
        <button className="btn-ghost" onClick={() => setShowImport(true)}>导入</button>
        <button className="btn-ghost" onClick={() => downloadResume(draft, `${id}-resume.json`)}>导出</button>
        <button className="btn-ghost" onClick={() => setShowPaper(true)} title="选择或自定义纸张尺寸">
          纸张 {paperLabel(paper).split(" · ")[0]}
        </button>
        <button className="btn-ghost" onClick={openPdfPreview} disabled={pdfBusy || view === "json"}
          title={view === "json" ? "切回纸面后可预览 PDF" : undefined}>
          {pdfBusy ? "生成中…" : "预览 PDF"}
        </button>
        <button className="btn-ghost" onClick={() => window.print()}>打印 / PDF</button>
        <button className="btn-ghost" onClick={() => setShowModules(true)}>模块</button>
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
          <ResumeDocument width={paperWidth(paper)} />
          <div className="no-print mx-auto mt-3" style={{ maxWidth: paperWidth(paper) }}>
            <button onClick={() => setShowModules(true)}
              className="w-full rounded-2xl border border-dashed border-line bg-surface/60 px-4 py-2.5 text-xs font-medium text-accent transition hover:border-accent hover:bg-accent/5">
              ＋ 添加 / 管理模块（荣誉、证书、校园经历、作品集…）
            </button>
          </div>
        </>
      ) : <JsonView />}

      {showImport && <ImportDialog onClose={() => setShowImport(false)} />}
      {showVersions && <VersionsDialog onClose={() => setShowVersions(false)} />}
      {showPaper && <PaperDialog value={paper} onApply={(p) => { setPaper(p); setShowPaper(false); }} onClose={() => setShowPaper(false)} />}
      {showModules && <ResumeModulesDialog onClose={() => setShowModules(false)} />}
      {pdf && <PdfPreviewDialog url={pdf.url} name={pdf.name} pages={pdf.pages} paperLabel={paperLabel(paper)} onClose={closePdf} />}
    </div>
  );
}