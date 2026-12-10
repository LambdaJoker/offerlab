import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import EmptyState from "../components/EmptyState";
import ResourceLink from "../components/ResourceLink";
import { api } from "../lib/api";
import { toast } from "../store/ui";

interface Jd { id: string; structured: { title: string } }
interface Tut { id: string; title: string; url: string; quality_tier: string }
interface Proj { id: string; title: string; difficulty: string; est_days: number; covers_skills: string[]; acceptance: string; covers_missing: string[]; tutorials: Tut[] }
interface Advice { missing: string[]; projects: Proj[] }

const DIFF: Record<string, { label: string; cls: string }> = {
  easy: { label: "入门", cls: "bg-held/10 text-held" },
  mid: { label: "进阶", cls: "bg-warn/10 text-warn" },
  hard: { label: "挑战", cls: "bg-seal/10 text-seal" },
};

function ProjectCard({ p, pid }: { p: Proj; pid?: string }) {
  const d = DIFF[p.difficulty] || DIFF.mid;
  return (
    <div className="card card-hover rise flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-semibold leading-snug">{p.title}</span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${d.cls}`}>{d.label}</span>
      </div>
      <div className="mt-1.5 text-[11px] text-muted">预计 {p.est_days} 天</div>
      <div className="mt-2 flex flex-wrap gap-1">
        {(p.covers_missing.length ? p.covers_missing : p.covers_skills).slice(0, 5).map((s) => (
          <span key={s} className={`rounded-full px-2 py-0.5 text-[10px] ${p.covers_missing.includes(s) ? "bg-accent/10 font-medium text-accent" : "bg-bg text-muted"}`}>{s}</span>
        ))}
      </div>
      <p className="mt-2.5 text-xs leading-relaxed text-muted">验收：{p.acceptance}</p>
      <div className="mt-auto border-t border-line/50 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium text-muted">参考教程</span>
          {pid && (
            <Link
              to={`/p/${pid}/resume?add_project=${encodeURIComponent(JSON.stringify({
                name: p.title,
                stack: p.covers_skills.slice(0, 6),
                acceptance: p.acceptance,
              }))}`}
              className="text-[10.5px] font-medium text-accent hover:underline"
            >
              带入简历草稿 ›
            </Link>
          )}
        </div>
        <ul className="mt-1.5 space-y-2">
          {p.tutorials.map((t) => <li key={t.id}><ResourceLink r={t} showMeta={false} /></li>)}
        </ul>
      </div>
    </div>
  );
}

export default function PortfolioPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const jdParam = params.get("jd_id") || "";
  const [jds, setJds] = useState<Jd[]>([]);
  const [jd, setJd] = useState(jdParam);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [adviceLoading, setAdviceLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [all, setAll] = useState<Proj[]>([]);
  const [diff, setDiff] = useState("all");
  const [q, setQ] = useState("");

  useEffect(() => {
    setJd(jdParam);
    setAdvice(null);
    api.get<Jd[]>(`/profiles/${id}/jds`).then(setJds).catch(() => setJds([]));
  }, [id, jdParam]);
  useEffect(() => {
    setAdviceLoading(true);
    const query = jd ? `&jd_id=${jd}` : "";
    api.get<Advice>(`/portfolio/advice?profile_id=${id}${query}`)
      .then(setAdvice)
      .catch((e) => {
        setAdvice(null);
        toast(`推荐读取失败：${(e as Error).message}`, { tone: "warn" });
      })
      .finally(() => setAdviceLoading(false));
  }, [id, jd]);
  useEffect(() => {
    if (showAll && all.length === 0) {
      api.get<Proj[]>("/portfolio/projects").then(setAll)
        .catch((e) => toast(`项目库读取失败：${(e as Error).message}`, { tone: "warn" }));
    }
  }, [showAll, all.length]);

  const filtered = useMemo(() => all.filter((p) =>
    (diff === "all" || p.difficulty === diff) &&
    (!q.trim() || (p.title + p.covers_skills.join(" ")).toLowerCase().includes(q.trim().toLowerCase()))
  ), [all, diff, q]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">作品集顾问</h1>
          <p className="mt-1 text-sm text-muted">按你的实测缺口 / 目标 JD 推荐「做完就能补上洞」的项目，附验收口径与精选教程。</p>
        </div>
        <select value={jd} onChange={(e) => setJd(e.target.value)} aria-label="选择推荐依据：补课缺口或目标 JD" className="input w-full sm:ml-auto sm:w-64">
          <option value="">按当前补课缺口推荐</option>
          {jds.map((j) => <option key={j.id} value={j.id}>对照 JD：{j.structured.title}</option>)}
        </select>
      </div>

      {adviceLoading && !advice && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="card h-56 animate-pulse" />)}
        </div>
      )}

      {advice && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>匹配关键词：{advice.missing.length ? advice.missing.join("、") : "暂无明显缺口（已按工期推荐入门项目）"}</span>
            <Link to={`/p/${id}/growth`} className="font-medium text-accent hover:underline">去成长档案看补课清单 ›</Link>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {advice.projects.map((p) => <ProjectCard key={p.id} p={p} pid={id} />)}
          </div>
        </>
      )}

      <div className="mt-10 flex flex-wrap items-center gap-3 border-t border-line/50 pt-6">
        <h2 className="text-lg font-semibold tracking-tight">完整项目库</h2>
        <span className="text-sm text-muted">{all.length > 0 ? `${all.length} 个预设项目 · 按难度与技能筛选` : "更多难度与方向的练习项目，按技能筛选"}</span>
        <button onClick={() => setShowAll((v) => !v)} className="btn-soft ml-auto text-xs">{showAll ? "收起" : "浏览全部 →"}</button>
      </div>

      {showAll && (
        <div className="rise">
          <div className="flex flex-wrap items-center gap-2">
            <div className="seg">
              {[["all", "全部"], ["easy", "入门"], ["mid", "进阶"], ["hard", "挑战"]].map(([v, l]) => (
                <button key={v} onClick={() => setDiff(v)} className={`seg-item ${diff === v ? "active" : ""}`}>{l}</button>
              ))}
            </div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索项目 / 技能，如 rag、redis…" className="input w-full sm:ml-auto sm:w-64" />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((p) => <ProjectCard key={p.id} p={p} pid={id} />)}
          </div>
          {filtered.length === 0 && (
            <EmptyState
              className="mt-4"
              compact
              title="没有匹配的项目"
              desc="换个关键词或重置难度筛选看看全部预设项目。"
              action={{ label: "清空筛选", onClick: () => { setDiff("all"); setQ(""); } }}
            />
          )}
        </div>
      )}
    </div>
  );
}