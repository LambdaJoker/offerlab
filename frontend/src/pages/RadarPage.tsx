import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { isWebDemo } from "../lib/mode";
import EmptyState from "../components/EmptyState";
import PoolAutomationBar, { type JdSchedule } from "../components/radar/PoolAutomationBar";
import type { Resume } from "../lib/types";
import { ask, toast } from "../store/ui";

interface Structured { title: string; company: string; required_skills: string[]; bonus_skills: string[]; salary: string; location: string; deadline: string }
interface Jd { id: string; structured: Structured }
interface Match { claimed_score: number; verified_score: number; missing: string[]; verified_detail: { skill: string; level: string }[] }
interface App { id: string; jd_id: string; stage: string; note: string; title: string }
interface PoolJob {
  id: string; source: string; source_label: string; region: string; source_url: string; company: string; title: string;
  location: string; salary: string; tags: string[]; posted_at: string | null; fetched_at: string;
  fit_score?: number; matched_skills?: string[];
}
interface SourceMeta { id: string; label: string; home: string; region: string }
interface BlockedMeta { id: string; label: string; home: string; reason: string }
interface CrawlStatus { source: string; label: string; home: string; region: string; ok: boolean; count: number; error: string }

const STAGES = [
  { id: "want", label: "想投" },
  { id: "applied", label: "已投" },
  { id: "interview", label: "面试中" },
  { id: "offer", label: "Offer" },
  { id: "rejected", label: "挂了" },
];
const SOURCE_TINT: Record<string, string> = {
  tencent: "bg-accent/10 text-accent",
  alibaba: "bg-warn/10 text-warn",
  netease: "bg-seal/10 text-seal",
  shixiseng: "bg-held/10 text-held",
  v2ex: "bg-info/10 text-info",
  remotive: "bg-grape/10 text-grape",
  remoteok: "bg-info/10 text-info",
  jobicy: "bg-ink/10 text-ink",
  hn: "bg-muted/15 text-muted",
};

export default function RadarPage() {
  const { id } = useParams();
  const [raw, setRaw] = useState("");
  const [jds, setJds] = useState<Jd[]>([]);
  const [sel, setSel] = useState<string>("");
  const [match, setMatch] = useState<Match | null>(null);
  const [apps, setApps] = useState<App[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<string>("");

  const [pool, setPool] = useState<PoolJob[]>([]);
  const [poolLoading, setPoolLoading] = useState(true);
  const [sources, setSources] = useState<SourceMeta[]>([]);
  const [blocked, setBlocked] = useState<BlockedMeta[]>([]);
  const [hint, setHint] = useState<BlockedMeta | null>(null);
  const [poolTotal, setPoolTotal] = useState(0);
  const [snapshotAt, setSnapshotAt] = useState("");
  const [query, setQuery] = useState("ai llm agent");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [crawling, setCrawling] = useState(false);
  const [statuses, setStatuses] = useState<CrawlStatus[]>([]);
  const [crawlNote, setCrawlNote] = useState("");
  const [poolSource, setPoolSource] = useState("");
  const [poolRegion, setPoolRegion] = useState("");
  const [poolSort, setPoolSort] = useState<"" | "fit">("");
  const [poolQ, setPoolQ] = useState("");
  const [schedule, setSchedule] = useState<JdSchedule | null>(null);
  const [showBookmarklet, setShowBookmarklet] = useState(false);
  const [adopting, setAdopting] = useState("");
  const [addingBoard, setAddingBoard] = useState(false);
  const [resume, setResume] = useState<Resume | null>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);

  const loadJds = async () => {
    try { setJds(await api.get<Jd[]>(`/profiles/${id}/jds`)); }
    catch (e) { toast(`JD 列表读取失败：${(e as Error).message}`, { tone: "warn" }); }
  };
  const loadApps = async () => {
    try { setApps(await api.get<App[]>(`/profiles/${id}/applications`)); }
    catch { setApps([]); }
  };
  const loadPool = async (sortOverride?: "" | "fit") => {
    setPoolLoading(true);
    try {
      const sort = sortOverride ?? poolSort;
      const qs = new URLSearchParams({ profile_id: id || "" });
      if (sort) qs.set("sort", sort);
      const r = await api.get<{
        sources: SourceMeta[]; blocked: BlockedMeta[]; schedule?: JdSchedule;
        total: number; jobs: PoolJob[]; snapshot_at?: string;
      }>(`/jd-pool?${qs.toString()}`);
      setSources(r.sources); setBlocked(r.blocked || []); setPool(r.jobs); setPoolTotal(r.total);
      setSchedule(r.schedule || null);
      setSnapshotAt(r.snapshot_at || "");
      setPicked((p) => (p.size ? p : new Set(r.sources.filter((s) => s.region === "cn").map((s) => s.id))));
    } catch (e) {
      toast(`抓取池读取失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setPoolLoading(false);
    }
  };
  useEffect(() => {
    setSel("");
    setMatch(null);
    setRaw("");
    loadJds();
    loadApps();
    loadPool();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    api.get<Resume>(`/profiles/${id}/resume`).then(setResume).catch(() => setResume(null));
  }, [id]);

  const extract = async () => {
    if (!raw.trim()) return;
    setBusy(true);
    try {
      const r = await api.post<{ jd_id: string }>("/jds/extract", { profile_id: id, raw_text: raw });
      setRaw(""); await loadJds(); setSel(r.jd_id);
      toast("已解析结构化 JD", { tone: "ok" });
    } catch (e) {
      toast(`提取失败：${(e as Error).message}`, { tone: "warn" });
    } finally { setBusy(false); }
  };

  const doCrawl = async () => {
    setCrawling(true); setCrawlNote("");
    try {
      const r = await api.post<{ added: number; updated: number; total: number; statuses: CrawlStatus[] }>(
        "/jd-pool/crawl", { query, sources: [...picked] });
      setStatuses(r.statuses);
      setCrawlNote(`抓取完成：新增 ${r.added} 条，刷新 ${r.updated} 条，池内共 ${r.total} 条。`);
      await loadPool();
    } catch (e) {
      setCrawlNote(`抓取失败：${(e as Error).message}`);
    } finally { setCrawling(false); }
  };

  const adopt = async (jid: string) => {
    setAdopting(jid);
    try {
      const r = await api.post<{ jd_id: string }>(`/jd-pool/${jid}/adopt`, { profile_id: id });
      await loadJds(); setSel(r.jd_id);
      setCrawlNote("已采纳进个人雷达，下方可做双匹配分。");
    } catch (e) {
      setCrawlNote(`采纳失败：${(e as Error).message}`);
    } finally { setAdopting(""); }
  };

  useEffect(() => {
    if (!sel) { setMatch(null); return; }
    api.get<Match>(`/profiles/${id}/match/${sel}`).then(setMatch)
      .catch((e) => { setMatch(null); toast(`匹配分计算失败：${(e as Error).message}`, { tone: "warn" }); });
  }, [sel, id]);

  const addToBoard = async () => {
    if (!sel || addingBoard) return;
    if (apps.some((a) => a.jd_id === sel)) {
      toast("该岗位已在下方投递看板里", { tone: "info" });
      return;
    }
    setAddingBoard(true);
    try {
      await api.post(`/profiles/${id}/applications`, { jd_id: sel, stage: "want" });
      await loadApps();
      toast("已加入下方「想投」看板", { tone: "ok" });
    } catch (e) {
      toast(`加入看板失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setAddingBoard(false);
    }
  };
  const move = async (aid: string, stage: string) => {
    const prev = apps;
    setApps((a) => a.map((x) => (x.id === aid ? { ...x, stage } : x)));
    try {
      await api.patch(`/profiles/${id}/applications/${aid}`, { stage });
    } catch (e) {
      setApps(prev);
      toast(`更新阶段失败：${(e as Error).message}`, { tone: "warn" });
    }
  };
  const deleteApp = async (aid: string) => {
    const prev = apps;
    setApps((a) => a.filter((x) => x.id !== aid));
    try {
      await api.del(`/profiles/${id}/applications/${aid}`);
      toast("已从看板移除", { tone: "warn" });
    } catch (e) {
      setApps(prev);
      toast(`移除失败：${(e as Error).message}`, { tone: "warn" });
    }
  };
  const deleteJd = async (jdId: string, label: string) => {
    const ok = await ask({
      title: `删除 JD「${label}」？`,
      body: "如果该岗位已加入下方投递看板，对应卡片也会一并移除。",
      confirmLabel: "确认删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/profiles/${id}/jds/${jdId}`);
      setJds((list) => list.filter((x) => x.id !== jdId));
      setApps((list) => list.filter((a) => a.jd_id !== jdId));
      if (sel === jdId) setSel("");
      toast(`已删除 JD「${label}」`, { tone: "warn" });
    } catch (e) {
      toast(`删除 JD 失败：${(e as Error).message}`, { tone: "warn" });
    }
  };

  const selJd = jds.find((j) => j.id === sel);
  const coverage = useMemo(() => {
    if (!selJd || !resume) return null;
    const hay = [
      resume.basics.label, resume.basics.summary,
      ...(resume.skills ?? []).map((s) => `${s.name} ${s.detail || ""}`),
      ...(resume.education ?? []).flatMap((e) => [e.major, ...(e.courses ?? [])]),
      ...(resume.experience ?? []).flatMap((e) => [e.summary, ...(e.bullets ?? []).map((b) => b.text)]),
      ...(resume.projects ?? []).flatMap((p) => [...(p.stack ?? []), ...(p.bullets ?? []).map((b) => b.text)]),
      ...(resume.sections ?? []).flatMap((s) => (s.items ?? []).flatMap((i) => [i.heading, i.sub, ...(i.bullets ?? []).map((b) => b.text)])),
    ].join("\n").toLowerCase();
    const keys = [...new Set([...selJd.structured.required_skills, ...selJd.structured.bonus_skills])].filter(Boolean);
    const hit = keys.filter((k) => hay.includes(k.toLowerCase()));
    const miss = keys.filter((k) => !hay.includes(k.toLowerCase()));
    return { hit, miss };
  }, [selJd, resume]);

  const poolShown = useMemo(() => {
    let out = pool;
    if (poolRegion) out = out.filter((j) => j.region === poolRegion);
    if (poolSource) out = out.filter((j) => j.source === poolSource);
    if (poolQ.trim()) {
      const ql = poolQ.trim().toLowerCase();
      out = out.filter((j) => `${j.title} ${j.company} ${j.tags.join(" ")}`.toLowerCase().includes(ql));
    }
    return out;
  }, [pool, poolRegion, poolSource, poolQ]);
  const cnSources = sources.filter((s) => s.region === "cn");
  const globalSources = sources.filter((s) => s.region !== "cn");
  const focusPaste = () => {
    pasteRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    pasteRef.current?.focus();
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-ink">实习雷达</h1>
        <p className="mt-1 text-sm text-muted">全网公开岗快照与手动粘贴 JD 并用，对比「你以为的 vs 拷打实测」双匹配分，再收入投递看板。</p>
      </header>
      <div className="card rise p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">全网 JD 抓取</h2>
            <p className="mt-1 text-xs text-muted">
              {isWebDemo
                ? "在线演示版的 JD 池是真实抓取快照（含来源与抓取时间），不支持浏览器实时抓取；粘贴 JD 全文照常可用。实时抓取请运行本地完整版。全部数据只存你的浏览器。"
                : "国内直连腾讯 / 阿里 / 网易 / 实习僧 / V2EX 公开接口；字节 / 美团 / 京东 / 百度 / 华为 / 小米 / 拼多多 / 快手 / 滴滴与 Boss直聘 / 智联 / 前程无忧 / 猎聘 / 拉勾需登录或风控，可用网页采集小书签或在下方粘贴 JD。海外：Remotive / Remote OK / Jobicy / HN。全部只读公开页，不传 Cookie 到云端。"}
            </p>
          </div>
          {isWebDemo ? (
            <span className="rounded-full border border-line bg-bg px-3 py-1 text-[11px] font-medium text-muted">
              快照{snapshotAt ? ` · 抓取于 ${snapshotAt.slice(0, 10)}` : ""} · 实时抓取见本地完整版
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="关键词，空格分隔（如 ai llm agent）"
                className="input w-64" />
              <button onClick={doCrawl} disabled={crawling || picked.size === 0} className="btn-primary text-xs">
                {crawling ? "抓取中…" : "开始抓取"}
              </button>
            </div>
          )}
        </div>
        <div className="mt-3 space-y-1.5">
          {[{ name: "国内", list: cnSources }, { name: "海外", list: globalSources }].map((g) => (
            <div key={g.name} className="flex flex-wrap items-center gap-1.5">
              <span className="w-8 shrink-0 text-[11px] font-medium text-muted">{g.name}</span>
              {g.list.map((s) => (
                <button key={s.id} onClick={() => setPicked((p) => { const n = new Set(p); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); return n; })}
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${picked.has(s.id) ? "border-accent bg-accent/10 text-accent" : "border-line bg-bg text-muted hover:text-ink"}`}>
                  {s.label}
                </button>
              ))}
              {g.name === "国内" && blocked.map((b) => (
                <button key={b.id} onClick={() => setHint(hint?.id === b.id ? null : b)} title={b.reason}
                  className={`inline-flex items-center gap-1 rounded-full border border-dashed px-3 py-1 text-[11px] font-medium transition ${hint?.id === b.id ? "border-warn bg-warn/10 text-warn" : "border-line bg-surface text-muted hover:border-warn/60 hover:text-ink"}`}>
                  <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.4">
                    <rect x="2.2" y="5.2" width="7.6" height="5" rx="1.2" /><path d="M4 5.2V3.6a2 2 0 0 1 4 0v1.6" />
                  </svg>
                  {b.label}
                </button>
              ))}
              {g.name === "国内" && (
                <span className="ml-auto text-[11px] text-muted">池内 {poolTotal} 条 · {isWebDemo ? "仅存你的浏览器" : "仅存本地 SQLite"}</span>
              )}
            </div>
          ))}
        </div>
        {hint ? (
          <div className="mt-3 rounded-xl border border-warn/30 bg-warn/5 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-warn">{hint.label}</span>
              <span className="text-[11px] text-muted">{hint.reason}</span>
              <a href={hint.home} target="_blank" rel="noreferrer" className="text-[11px] text-accent hover:underline">官网 ↗</a>
              <button onClick={() => setShowBookmarklet(true)} className="btn-soft ml-auto text-[11px]">用小书签采集</button>
              <button onClick={focusPaste} className="btn-soft text-[11px]">粘贴导入 →</button>
              <button onClick={() => setHint(null)} className="rounded-full px-1.5 text-[11px] text-muted transition hover:text-ink" aria-label="关闭">×</button>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              在该站打开岗位、复制 JD 全文，用下方「粘贴 JD」一样进雷达做双匹配——能公开拿的才拿，拿不到的诚实降级。
            </p>
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-muted">
            带锁芯片 = 需登录 / 风控站点（{blocked.length} 家）：点芯片看实测受限原因，粘贴 JD 全文同等进雷达。
          </p>
        )}
        {statuses.length > 0 && (
          <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
            {statuses.map((s) => (
              <div key={s.source} className={`rounded-xl border px-3 py-2 text-[11px] ${s.ok ? "border-held/30 bg-held/5" : "border-seal/30 bg-seal/5"}`}>
                <div className="flex items-center justify-between font-medium">
                  <a href={s.home} target="_blank" rel="noreferrer" className="hover:underline">{s.label}</a>
                  <span className={s.ok ? "text-held" : "text-seal"}>{s.ok ? `${s.count} 条` : "失败"}</span>
                </div>
                {!s.ok && <div className="mt-0.5 break-all text-seal/80">{s.error}</div>}
              </div>
            ))}
          </div>
        )}
        {crawlNote && <p className="mt-2 text-xs text-accent">{crawlNote}</p>}
        {id && (
          <PoolAutomationBar
            profileId={id}
            schedule={schedule}
            pickedSources={[...picked]}
            showBookmarklet={showBookmarklet}
            onToggleBookmarklet={() => setShowBookmarklet((v) => !v)}
            onScheduleSaved={setSchedule}
            onFillPaste={(text) => { setRaw(text); focusPaste(); }}
            onAdopted={async (jdId) => { await loadJds(); setSel(jdId); }}
          />
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line/50 px-4 py-3">
          <span className="text-sm font-semibold">抓取池</span>
          <div className="seg">
            {[{ id: "", label: "全部" }, { id: "cn", label: "国内" }, { id: "global", label: "海外" }].map((r) => (
              <button key={r.id} onClick={() => { setPoolRegion(r.id); setPoolSource(""); }}
                className={`seg-item ${poolRegion === r.id ? "active" : ""}`}>{r.label}</button>
            ))}
          </div>
          <div className="seg">
            {([{ id: "", label: "最新抓取" }, { id: "fit", label: "按简历匹配度" }] as const).map((s) => (
              <button key={s.id} onClick={() => { setPoolSort(s.id); void loadPool(s.id); }}
                className={`seg-item ${poolSort === s.id ? "active" : ""}`}>{s.label}</button>
            ))}
          </div>
          <select value={poolSource} onChange={(e) => setPoolSource(e.target.value)} className="input w-auto py-1.5 text-xs">
            <option value="">全部来源</option>
            {sources.filter((s) => !poolRegion || s.region === poolRegion).map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <input value={poolQ} onChange={(e) => setPoolQ(e.target.value)} placeholder="过滤岗位 / 公司 / 标签…" className="input w-full sm:max-w-56 sm:flex-1" />
          <span className="ml-auto text-xs text-muted">{poolShown.length} 条</span>
        </div>
        <div className="border-b border-line/40 px-4 py-1.5 text-[11px] text-muted sm:hidden">左右滑动表格，查看薪资、标签与发布日</div>
        <div className="max-h-[46vh] overflow-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-xs">
            <thead className="glass-sticky sticky top-0 z-10">
              <tr className="border-b border-line/60 text-[11px] text-muted">
                <th className="px-4 py-2.5 font-medium">来源</th>
                <th className="px-4 py-2.5 font-medium">公司</th>
                <th className="px-4 py-2.5 font-medium">岗位</th>
                <th className="px-4 py-2.5 font-medium">地点</th>
                <th className="px-4 py-2.5 font-medium">薪资</th>
                <th className="px-4 py-2.5 font-medium">标签</th>
                <th className="px-4 py-2.5 font-medium">发布</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {poolShown.map((j) => (
                <tr key={j.id} className="border-b border-line/40 transition last:border-0 hover:bg-bg/70">
                  <td className="px-4 py-2.5">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium ${SOURCE_TINT[j.source] || "bg-bg text-muted"}`}>{j.source_label}</span>
                  </td>
                  <td className="px-4 py-2.5 font-medium">{j.company || "—"}</td>
                  <td className="max-w-72 px-4 py-2.5">
                    <a href={j.source_url} target="_blank" rel="noreferrer" className="line-clamp-2 hover:text-accent hover:underline">{j.title}</a>
                    {!!j.fit_score && j.fit_score > 0 && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${j.fit_score >= 60 ? "bg-held/10 text-held" : "bg-accent/10 text-accent"}`}>
                          简历匹配 {j.fit_score}%
                        </span>
                        {(j.matched_skills || []).slice(0, 3).map((sk) => (
                          <span key={sk} className="text-[10px] text-muted">{sk}</span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-muted">{j.location || "—"}</td>
                  <td className="px-4 py-2.5 font-mono text-muted">{j.salary || "—"}</td>
                  <td className="max-w-56 px-4 py-2.5">
                    <span className="flex flex-wrap gap-1">{j.tags.slice(0, 4).map((t) => <span key={t} className="tag">{t}</span>)}</span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-muted">{(j.posted_at || "").slice(0, 10) || "—"}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <button onClick={() => adopt(j.id)} disabled={adopting === j.id} className="btn-soft whitespace-nowrap text-[11px]">
                      {adopting === j.id ? "采纳中…" : "采纳"}
                    </button>
                  </td>
                </tr>
              ))}
              {poolShown.length === 0 && (
                <tr><td colSpan={8} className="px-6 py-12 text-center text-sm text-muted">
                  {poolLoading ? "正在载入 JD 快照…" : pool.length === 0 ? "池是空的。点「开始抓取」从国内大厂官网与海外公开源拉一批真实 JD。" : "没有匹配的岗位，换个过滤词。"}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <div className="card p-4">
            <div className="text-sm font-semibold">粘贴 JD（Boss / 智联 / 京东…）</div>
            <textarea ref={pasteRef} rows={6} value={raw} onChange={(e) => setRaw(e.target.value)}
              placeholder="受限站点无法匿名抓取：在带锁芯片对应的官网打开岗位，复制 JD 全文粘贴到这里…"
              className="input mt-2 resize-none" />
            <button onClick={extract} disabled={busy || !raw.trim()} className="btn-primary mt-2 w-full">
              {busy ? "提取中…" : "结构化提取"}
            </button>
          </div>
          <div className="card p-4">
            <div className="text-sm font-semibold">已解析 JD</div>
            <div className="mt-2 space-y-1.5">
              {jds.map((j) => {
                const label = `${j.structured.company ? `${j.structured.company} · ` : ""}${j.structured.title}`;
                return (
                  <div key={j.id}
                    className={`flex items-center gap-1 rounded-xl border px-3 py-2 text-xs transition ${sel === j.id ? "border-accent bg-accent/5 font-medium text-accent" : "border-line/50 bg-bg hover:bg-surface"}`}>
                    <button onClick={() => setSel(j.id)} className="min-w-0 flex-1 truncate text-left">{label}</button>
                    <button type="button" onClick={() => deleteJd(j.id, label)} aria-label={`删除 ${label}`}
                      className="shrink-0 rounded px-1 text-[10px] text-muted transition hover:bg-seal/10 hover:text-seal">✕</button>
                  </div>
                );
              })}
              {jds.length === 0 && (
                <EmptyState
                  compact
                  title="还没有解析过的 JD"
                  desc="把招聘网站上的 JD 全文粘贴到上方文本框，提取后即可对照简历做匹配体检。"
                  action={{ label: "粘贴一条 JD", onClick: () => { pasteRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); pasteRef.current?.focus(); } }}
                />
              )}
            </div>
          </div>
        </div>

        <div className="space-y-5">
          {!selJd && jds.length > 0 && (
            <div className="card p-5 text-xs text-muted">
              点击左侧「已解析 JD」中的任意岗位，即可生成简历关键词体检与「自评 vs 实测」双匹配分。
            </div>
          )}
          {selJd && (
            <div className="card rise p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-semibold tracking-tight">{selJd.structured.title}</h3>
                <button onClick={addToBoard} disabled={addingBoard} className="btn-soft shrink-0 text-xs">
                  {apps.some((a) => a.jd_id === sel) ? "✓ 已在看板" : addingBoard ? "加入中…" : "+ 加入看板"}
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-muted">
                {selJd.structured.company && <span className="tag">{selJd.structured.company}</span>}
                {selJd.structured.location && <span className="tag">{selJd.structured.location}</span>}
                {selJd.structured.salary && <span className="tag">{selJd.structured.salary}</span>}
                {selJd.structured.deadline && <span className="tag">截止 {selJd.structured.deadline}</span>}
              </div>
              <div className="mt-3 text-xs"><span className="text-muted">要求：</span>{selJd.structured.required_skills.join(" / ")}</div>
              {selJd.structured.bonus_skills.length > 0 && <div className="mt-1 text-xs"><span className="text-muted">加分：</span>{selJd.structured.bonus_skills.join(" / ")}</div>}
              {coverage && (coverage.hit.length + coverage.miss.length > 0) && (
                <div className="mt-3 rounded-xl border border-line/50 bg-bg/60 p-3">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium">简历关键词体检</span>
                    <span className="text-muted">覆盖 {coverage.hit.length}/{coverage.hit.length + coverage.miss.length} · 本地字面比对</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {coverage.hit.map((k) => (
                      <span key={k} className="rounded-full bg-held/10 px-2 py-0.5 text-[10px] font-medium text-held">✓ {k}</span>
                    ))}
                    {coverage.miss.map((k) => (
                      <span key={k} className="rounded-full bg-seal/10 px-2 py-0.5 text-[10px] font-medium text-seal">缺 {k}</span>
                    ))}
                  </div>
                  {coverage.miss.length > 0 && (
                    <p className="mt-1.5 text-[10px] text-muted">未提及不代表不会：确有其事再写进简历，别硬塞——拷打会穿。</p>
                  )}
                </div>
              )}
              {match && (
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-line/50 bg-bg p-4 text-center">
                    <div className="text-xs text-muted">你以为的匹配度</div>
                    <div className="mt-1 text-3xl font-semibold text-accent">{match.claimed_score}</div>
                  </div>
                  <div className="rounded-xl border border-seal/30 bg-seal/5 p-4 text-center">
                    <div className="text-xs text-muted">实测匹配度</div>
                    <div className="mt-1 text-3xl font-semibold text-seal">{match.verified_score}</div>
                  </div>
                  <div className="col-span-2 text-xs text-muted">
                    实测缺口：{match.missing.length ? match.missing.join("、") : "无"}
                  </div>
                </div>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/50 pt-3">
                <Link to={`/p/${id}/generate?jd_id=${sel}`} className="btn-soft text-xs">生成针对性文案</Link>
                <Link to={`/p/${id}/grill?jd_id=${sel}`} className="btn-soft text-xs">按此 JD 拷打</Link>
                <Link to={`/p/${id}/interview?jd_id=${sel}`} className="btn-soft text-xs">按此 JD 模拟面</Link>
                <Link to={`/p/${id}/portfolio?jd_id=${sel}`} className="btn-soft text-xs">按缺口找项目</Link>
                <Link
                  to={`/p/${id}/tracker?new=1&company=${encodeURIComponent(selJd.structured.company || "")}&role=${encodeURIComponent(selJd.structured.title || "")}`}
                  className="btn-ghost ml-auto text-xs"
                >
                  记入面试台账 ›
                </Link>
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-baseline justify-between px-0.5">
              <span className="text-sm font-semibold tracking-tight">投递看板</span>
              <span className="text-[11px] text-muted">拖拽卡片、或点击阶段选择器切换状态</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {STAGES.map((s) => {
                const cards = apps.filter((a) => a.stage === s.id);
                return (
                  <div key={s.id} onDragOver={(e) => e.preventDefault()}
                    onDrop={() => { if (drag) move(drag, s.id); setDrag(""); }}
                    className="card min-h-[160px] p-2.5">
                    <div className="mb-2 flex items-center justify-center gap-1.5 border-b border-line/50 pb-1.5 text-xs font-semibold text-muted">
                      {s.label}
                      <span className="rounded-full bg-white/80 px-1.5 py-0.5 font-mono text-[10px] font-normal">{cards.length}</span>
                    </div>
                    <div className="space-y-2">
                      {cards.map((a) => {
                        const jdMeta = jds.find((j) => j.id === a.jd_id)?.structured;
                        return (
                          <div key={a.id} draggable onDragStart={() => setDrag(a.id)}
                            className="subcard cursor-grab space-y-1.5 p-2.5 text-xs active:cursor-grabbing">
                            <div className="flex items-start justify-between gap-1.5">
                              <span className="font-medium leading-snug">{a.title || a.jd_id}</span>
                              <button type="button" onClick={() => deleteApp(a.id)} aria-label="从看板移除"
                                className="shrink-0 rounded px-1 text-[10px] text-muted transition hover:bg-seal/10 hover:text-seal">✕</button>
                            </div>
                            <select
                              aria-label={`切换 ${a.title || "岗位"} 投递阶段`}
                              value={a.stage}
                              onChange={(e) => move(a.id, e.target.value)}
                              className="input h-7 px-2 py-0.5 text-[11px]"
                            >
                              {STAGES.map((st) => <option key={st.id} value={st.id}>{st.label}</option>)}
                            </select>
                            <div className="flex items-center justify-between text-[10.5px]">
                              <button type="button" onClick={() => setSel(a.jd_id)} className="text-muted hover:text-accent">看匹配</button>
                              <Link
                                to={`/p/${id}/tracker?new=1&company=${encodeURIComponent(jdMeta?.company || "")}&role=${encodeURIComponent(jdMeta?.title || a.title || "")}`}
                                className="font-medium text-accent hover:underline"
                              >
                                记入台账 ›
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                      {cards.length === 0 && (
                        <div className="rounded-xl border border-dashed border-line/60 px-2 py-4 text-center text-[10px] text-muted/70">暂无</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}