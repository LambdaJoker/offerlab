import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { toast } from "../store/ui";

interface Jd { id: string; structured: { title?: string; company?: string; required_skills?: string[] } | null }
interface ResumeLite {
  skills: { name: string }[];
  projects: { id: string; name: string; bullets: { id: string; text: string }[] }[];
  experience: { id: string; org: string; bullets: { id: string; text: string }[] }[];
}
const KINDS = [
  ["self_intro", "自我介绍"],
  ["cover_letter", "求职信"],
  ["greeting", "打招呼语"],
] as const;

export default function GeneratePage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const jdParam = params.get("jd_id") || "";
  const [kind, setKind] = useState<string>("self_intro");
  const [jds, setJds] = useState<Jd[]>([]);
  const [jdId, setJdId] = useState(jdParam);
  const [results, setResults] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [resume, setResume] = useState<ResumeLite | null>(null);

  useEffect(() => {
    setJdId(jdParam);
    setResults({});
    setCopied(false);
    api.get<Jd[]>(`/profiles/${id}/jds`).then(setJds).catch(() => setJds([]));
    api.get<ResumeLite>(`/profiles/${id}/resume`).then(setResume).catch(() => setResume(null));
  }, [id, jdParam]);

  const material = useMemo(() => {
    if (!resume) return [];
    const all = [
      ...resume.projects.flatMap((p) => p.bullets.map((b) => ({ ...b, from: p.name }))),
      ...resume.experience.flatMap((e) => e.bullets.map((b) => ({ ...b, from: e.org }))),
    ];
    return all.filter((b) => /\d/.test(b.text)).slice(0, 4);
  }, [resume]);
  const jdSel = jds.find((j) => j.id === jdId);
  const text = results[kind] || "";

  const generate = async () => {
    setBusy(true); setCopied(false);
    try {
      const r = await api.post<{ text: string }>(`/profiles/${id}/generate`, { kind, jd_id: jdId || null });
      setResults((prev) => ({ ...prev, [kind]: r.text }));
    } catch (err) {
      toast(`生成失败：${(err as Error).message}`, { tone: "warn" });
    } finally { setBusy(false); }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      toast("已复制到剪贴板");
    } catch {
      toast("浏览器拒绝自动复制，请手动全选文案复制", { tone: "warn" });
    }
  };

  const downloadTxt = () => {
    const label = KINDS.find(([v]) => v === kind)?.[1] || kind;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${label}-${id || "offerlab"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast(`已导出 ${label}.txt`);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-ink">文案生成</h1>
        <p className="mt-1 text-sm text-muted">基于共享档案简历 + 目标 JD 一键生成，STAR 结构 + 量化口径。成果只来自简历，不编造。</p>
      </header>

      <div className="card flex flex-wrap items-center gap-4 p-5">
        <div className="seg">
          {KINDS.map(([v, l]) => (
            <button key={v} onClick={() => { setKind(v); setCopied(false); }} className={`seg-item ${kind === v ? "active" : ""}`}>{l}</button>
          ))}
        </div>
        <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
          <span className="label shrink-0">目标 JD</span>
          <select value={jdId} onChange={(e) => setJdId(e.target.value)} className="input w-full sm:w-56" aria-label="目标 JD（可选）">
            <option value="">不指定（通用）</option>
            {jds.map((j) => <option key={j.id} value={j.id}>{j.structured?.title || j.structured?.company || j.id}</option>)}
          </select>
        </label>
        <button onClick={generate} disabled={busy} className="btn-primary sm:ml-auto">{busy ? "生成中…" : "一键生成"}</button>
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">将引用的简历素材</span>
          <span className="text-[11px] text-muted">{material.length} 条量化经历 · {resume?.skills.length ?? 0} 项技能</span>
        </div>
        {material.length > 0 ? (
          <ul className="mt-2 space-y-1.5">
            {material.map((b) => (
              <li key={b.id} className="flex items-baseline gap-2 text-xs text-muted">
                <span className="shrink-0 font-mono text-[10px] text-accent">{b.id}</span>
                <span className="line-clamp-1">{b.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>简历还没有量化成果（数字 / 百分比）。先去简历工坊补一条「从 X 提升到 Y」，生成更有说服力。</span>
            <Link to={`/p/${id}/resume`} className="font-medium text-accent hover:underline">去简历工坊 ›</Link>
          </div>
        )}
        {jdSel?.structured?.required_skills?.length ? (
          <div className="mt-3 border-t border-line/50 pt-2.5">
            <span className="label">JD 要求 · 生成将对齐</span>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {jdSel.structured.required_skills.slice(0, 8).map((s) => <span key={s} className="tag">{s}</span>)}
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/50 pt-2.5 text-[11px] text-muted">
            <span>未指定 JD：按简历求职方向生成通用口径。挂一个 JD 会让措辞对齐岗位要求。</span>
            {jds.length === 0 && <Link to={`/p/${id}/radar`} className="font-medium text-accent hover:underline">去实习雷达解析 JD ›</Link>}
          </div>
        )}
      </div>

      {text ? (
        <div className="card rise p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/50 pb-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">{KINDS.find(([v]) => v === kind)?.[1]}</span>
              <span className="rounded-full bg-bg px-2 py-0.5 font-mono text-[11px] text-muted">{text.replace(/\s+/g, "").length} 字</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={copy} className="btn-soft text-xs">{copied ? "已复制 ✓" : "复制"}</button>
              <button onClick={downloadTxt} className="btn-ghost text-xs">导出 .txt</button>
              <button onClick={generate} disabled={busy} className="btn-ghost text-xs disabled:opacity-50">再生成</button>
            </div>
          </div>
          <textarea
            value={text}
            onChange={(e) => setResults((prev) => ({ ...prev, [kind]: e.target.value }))}
            rows={kind === "greeting" ? 5 : 9}
            aria-label="编辑生成的求职文案"
            className="input mt-3 w-full resize-y font-sans text-sm leading-relaxed"
          />
          <p className="mt-1.5 text-[11px] text-muted">可直接在线微调措辞后再复制投递。</p>
        </div>
      ) : (
        <div className="card flex flex-col items-center border-dashed px-6 py-10 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-muted" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 8.5V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h6.5L19 8.5Z" />
              <path d="M13 3v5.5h6M9 13h6M9 17h4" />
            </svg>
          </span>
          <p className="mt-3 text-sm font-medium">生成的{KINDS.find(([v]) => v === kind)?.[1]}会出现在这里</p>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">选择类型与 JD 后点「一键生成」，STAR 结构 + 简历里的量化口径，生成后可复制或再生成一版。</p>
        </div>
      )}
    </div>
  );
}