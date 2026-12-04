import { md, type FunnelStep, type Weekly } from "../../lib/tracker";

export default function FunnelCard({ funnel, weekly }: { funnel: FunnelStep[]; weekly: Weekly }) {
  return (
    <div className="card rise grid gap-4 p-4 lg:grid-cols-[1.15fr_1fr] lg:items-center">
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-semibold">求职漏斗</span>
          <span className="text-[11px] text-muted">按已录入记录计算</span>
        </div>
        <div className="mt-2.5 space-y-2">
          {funnel.map((f) => (
            <div key={f.label} className="flex items-center gap-2">
              <span className="w-9 shrink-0 text-[11px] text-muted">{f.label}</span>
              <div className="track"><div className={f.cls} style={{ width: `${Math.max(f.pct, f.n > 0 ? 3 : 0)}%` }} /></div>
              <span className="w-16 shrink-0 text-right font-mono text-[11px]">
                {f.n}<span className="text-muted"> · {f.pct}%</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="border-t border-line/40 pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-semibold">近 7 天</span>
          <span className="font-mono text-[11px] text-muted">{md(weekly.start)} – {md(weekly.today)}</span>
        </div>
        <div className="mt-2.5 grid grid-cols-4 gap-2">
          {[
            { label: "新增投递", n: weekly.added, cls: "text-accent" },
            { label: "面试轮次", n: weekly.interviews, cls: "text-info" },
            { label: "轮次通过", n: weekly.passed, cls: "text-held" },
            { label: "等反馈", n: weekly.pending, cls: "text-warn" },
          ].map((x) => (
            <div key={x.label} className="rounded-xl bg-bg/60 px-1.5 py-2 text-center">
              <div className={`text-lg font-semibold leading-tight ${x.cls}`}>{x.n}</div>
              <div className="mt-0.5 text-[10px] text-muted">{x.label}</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[10.5px] leading-relaxed text-muted">只统计已录入的投递与轮次；「进面/过面」不含笔试，「等反馈」为当前全部待回音轮次。</p>
      </div>
    </div>
  );
}
