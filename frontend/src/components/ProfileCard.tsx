import { useNavigate } from "react-router-dom";
import type { OverviewProfile } from "../lib/types";

export default function ProfileCard({ p, index, onDelete }: { p: OverviewProfile; index: number; onDelete: () => void }) {
  const navigate = useNavigate();
  const g = p.grill;
  const total = g.held + g.broken + g.doubt + g.unasked;
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  const go = (module: string, query = "") => navigate(`/p/${p.id}/${module}${query}`);

  const status = g.recovered > 0
    ? { cls: "bg-held/10 text-held", dot: "bg-held", text: `防线回升 +${g.recovered}` }
    : g.broken > 0
      ? { cls: "bg-seal/10 text-seal", dot: "bg-seal", text: `击穿 ${g.broken} 条待修` }
      : g.held > 0
        ? { cls: "bg-held/10 text-held", dot: "bg-held", text: g.doubt === 0 && g.unasked === 0 ? "全部守住" : `守住 ${g.held} 条` }
        : { cls: "bg-bg text-muted", dot: "bg-line", text: "尚未拷打" };

  return (
    <article
      tabIndex={0}
      className="card card-hover rise group flex cursor-pointer flex-col p-5 outline-none focus-visible:ring-2 focus-visible:ring-accent sm:p-6"
      style={{ animationDelay: `${100 + index * 60}ms` }}
      onClick={() => go(p.next.module)}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
          e.preventDefault();
          go(p.next.module);
        }
      }}
    >
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[17px] font-semibold tracking-tight transition group-hover:text-accent">{p.name}</h3>
          <p className="mt-1 truncate text-xs text-muted">目标：{p.target_role || "未填写"}</p>
        </div>
        {p.demo && <span className="shrink-0 rounded-full bg-grape/10 px-2 py-0.5 text-[10px] font-medium text-grape">演示</span>}
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-semibold ${status.cls}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
          {status.text}
        </span>
      </header>

      <div className="mt-5">
        <div className="flex items-baseline justify-between text-[11px] text-muted">
          <span>最近一轮防线</span>
          {total > 0
            ? <span className="tabular-nums">守住 {g.held} · 存疑 {g.doubt} · 击穿 {g.broken}</span>
            : <span>还没被拷打过</span>}
        </div>
        <div className="track mt-2 flex">
          {total > 0 ? (
            <>
              <div className="bg-held" style={{ width: `${pct(g.held)}%` }} />
              <div className="bg-warn" style={{ width: `${pct(g.doubt)}%` }} />
              <div className="bg-seal" style={{ width: `${pct(g.broken)}%` }} />
              <div className="bg-line/70" style={{ width: `${pct(g.unasked)}%` }} />
            </>
          ) : <div className="w-full bg-line/40" />}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted">
        <span>拷打 <b className="font-semibold tabular-nums text-ink">{g.sessions}</b> 场</span>
        <span className="h-2.5 w-px bg-line/70" aria-hidden />
        <span>待补 <b className={`font-semibold tabular-nums ${p.gaps.open ? "text-warn" : "text-held"}`}>{p.gaps.open}</b> 缺口</span>
        <span>补课 <b className="font-semibold tabular-nums text-ink">{p.gaps.hours}h</b></span>
        <span>台账 <b className="font-semibold tabular-nums text-ink">{p.tracks.companies}</b> 家</span>
        {p.interview.overall !== null && <span>面试 <b className="font-semibold tabular-nums text-ink">{p.interview.overall}</b></span>}
        {p.tracks.offers > 0 && <span className="font-semibold text-held">Offer {p.tracks.offers}</span>}
      </div>

      <div className="mt-auto pt-5">
        <div className="flex items-center gap-3 rounded-xl border border-accent/15 bg-accent/[0.04] p-3 transition group-hover:border-accent/30 group-hover:bg-accent/[0.08]">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-semibold text-white" aria-hidden>→</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-accent">下一步 · {p.next.label}</span>
            <span className="block truncate text-[11px] text-muted">{p.next.why}</span>
          </span>
        </div>
      </div>

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3 text-[11px] text-muted">
        <span className="tabular-nums">{p.resume.skills} 技能 · {p.resume.bullets} 条经历 · {new Date(p.created_at).toLocaleDateString("zh-CN")} 建档</span>
        <span className="ml-auto flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {g.latest_id && (
            <button onClick={() => go("grill", `?session=${g.latest_id}`)} className="rounded-full px-2 py-1 text-accent transition hover:bg-accent/10">结案报告</button>
          )}
          <button onClick={onDelete} className="rounded-full px-2 py-1 text-seal transition hover:bg-seal/10 focus-visible:opacity-100 sm:opacity-45 sm:group-hover:opacity-100">销毁</button>
        </span>
      </footer>
    </article>
  );
}
