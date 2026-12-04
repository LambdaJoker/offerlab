import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import ResourceLink from "../components/ResourceLink";
import { api } from "../lib/api";

interface Jd { id: string; structured: { title: string } }
interface Tut { id: string; title: string; url: string; quality_tier: string }
interface Proj { id: string; title: string; difficulty: string; est_days: number; covers_skills: string[]; acceptance: string; covers_missing: string[]; tutorials: Tut[] }
interface Advice { missing: string[]; projects: Proj[] }

const DIFF: Record<string, { label: string; cls: string }> = {
  easy: { label: "入门", cls: "bg-held/10 text-held" },
  mid: { label: "进阶", cls: "bg-warn/10 text-warn" },
  hard: { label: "挑战", cls: "bg-seal/10 text-seal" },
};

function ProjectCard({ p }: { p: Proj }) {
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
        <div className="text-[10px] font-medium text-muted">参考教程</div>
        <ul className="mt-1.5 space-y-2">
          {p.tutorials.map((t) => <li key={t.id}><ResourceLink r={t} showMeta={false} /></li>)}
        </ul>
      </div>
    </div>
  );
}

export default function PortfolioPage() {
  const { id } = useParams();
  const [jds, setJds] = useState<Jd[]>([]);
  const [jd, setJd] = useState("");
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [all, setAll] = useState<Proj[]>([]);
  const [diff, setDiff] = useState("all");
  const [q, setQ] = useState("");

  useEffect(() => { api.get<Jd[]>(`/profiles/${id}/jds`).then(setJds); }, [id]);
  useEffect(() => {
    const query = jd ? `&jd_id=${jd}` : "";
    api.get<Advice>(`/portfolio/advice?profile_id=${id}${query}`).then(setAdvice);
  }, [id, jd]);
  useEffect(() => { if (showAll && all.length === 0) api.get<Proj[]>("/portfolio/projects").then(setAll); }, [showAll, all.length]);

  const filtered = useMemo(() => all.filter((p) =>
    (diff === "all" || p.difficulty === diff) &&
    (!q.trim() || (p.title + p.covers_skills.join(" ")).toLowerCase().includes(q.trim().toLowerCase()))
  ), [all, diff, q]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">作品集顾问</h2>
          <p className="mt-1 text-sm text-muted">按你的实测缺口 / 目标 JD 推荐「做完就能补上洞」的项目，附验收口径与精选教程。</p>
        </div>
        <select value={jd} onChange={(e) => setJd(e.target.value)} className="input ml-auto w-64">
          <option value="">按当前补课缺口推荐</option>
          {jds.map((j) => <option key={j.id} value={j.id}>对照 JD：{j.structured.title}</option>)}
        </select>
      </div>

      {advice && (
        <>
          <p className="mt-3 text-xs text-muted">待补缺口：{advice.missing.length ? advice.missing.join("、") : "无（已按工期推荐入门项目）"}</p>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {advice.projects.map((p) => <ProjectCard key={p.id} p={p} />)}
          </div>
        </>
      )}

      <div className="mt-10 flex flex-wrap items-center gap-3 border-t border-line/50 pt-6">
        <h3 className="text-lg font-semibold tracking-tight">完整项目库</h3>
        <span className="text-sm text-muted">{all.length > 0 ? `${all.length} 个预设项目 · 按难度与技能筛选` : "更多难度与方向的练习项目，按技能筛选"}</span>
        <button onClick={() => setShowAll((v) => !v)} className="btn-soft ml-auto text-xs">{showAll ? "收起" : "浏览全部 →"}</button>
      </div>

      {showAll && (
        <div className="rise mt-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="seg">
              {[["all", "全部"], ["easy", "入门"], ["mid", "进阶"], ["hard", "挑战"]].map(([v, l]) => (
                <button key={v} onClick={() => setDiff(v)} className={`seg-item ${diff === v ? "active" : ""}`}>{l}</button>
              ))}
            </div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索项目 / 技能，如 rag、redis…" className="input ml-auto w-64" />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((p) => <ProjectCard key={p.id} p={p} />)}
          </div>
          {filtered.length === 0 && <p className="mt-4 text-sm text-muted">没有匹配的项目。换个关键词或难度试试。</p>}
        </div>
      )}
    </div>
  );
}