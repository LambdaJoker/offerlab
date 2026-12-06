import type { ReactNode } from "react";
import type { OverviewProfile } from "../lib/types";

const ICONS: Record<string, ReactNode> = {
  grill: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>,
  growth: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M4 18.5V5.5M9 7h6M9 10.5h6" /></>,
  resume: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h4" /></>,
  retest: <><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /><path d="M9 12l2.2 2.2L15.5 10" /></>,
  tracker: <><path d="M3 11l18-7-7 18-2.5-7.5z" /><path d="M11.5 14.5L21 4" /></>,
};

function Node({ id, label, value, unit, sub, active, wide, onClick }: {
  id: string; label: string; value: number; unit: string; sub: string; active: boolean; wide?: boolean; onClick: () => void;
}) {
  return (
    <button onClick={onClick} title={sub}
      className={`group/node flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition sm:px-2 lg:px-3 ${
        active
          ? "border-accent/45 bg-accent/[0.06]"
          : "border-transparent hover:border-line hover:bg-surface-2/80"
      }`}>
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${active ? "bg-accent/12 text-accent" : "bg-surface-2 text-muted"}`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"
          className="h-3.5 w-3.5" aria-hidden>
          {ICONS[id]}
        </svg>
      </span>
      <span className="flex min-w-0 flex-col">
        <span className={`truncate text-[10px] font-medium ${active ? "text-accent" : "text-muted"}`}>{label}</span>
        <span className="text-[16px] font-semibold leading-tight tracking-tight tabular-nums">
          {value}<span className="ml-0.5 text-[10px] font-normal text-muted">{unit}</span>
        </span>
      </span>
      {wide && (
        <span className="ml-auto truncate text-[11px] font-medium text-muted sm:hidden">{sub} ›</span>
      )}
      {active && <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-accent ${wide ? "hidden sm:inline-block sm:ml-auto" : "ml-auto"}`} aria-hidden />}
    </button>
  );
}

export default function LoopStrip({ profiles, activeModule, onJump }: {
  profiles: OverviewProfile[]; activeModule: string; onJump: (module: string) => void;
}) {
  const sum = (f: (p: OverviewProfile) => number) => profiles.reduce((a, p) => a + f(p), 0);
  const broken = sum((p) => p.grill.broken);
  const hours = Math.round(sum((p) => p.gaps.hours) * 10) / 10;
  const downgraded = sum((p) => p.skills.downgraded);
  const recovered = sum((p) => p.grill.recovered);
  const offers = sum((p) => p.tracks.offers);

  const nodes = [
    { id: "grill", module: "grill", label: "① 拷打", value: sum((p) => p.grill.sessions), unit: "场", sub: `累计击穿 ${broken} 条` },
    { id: "growth", module: "growth", label: "② 补课", value: sum((p) => p.gaps.open), unit: "缺口", sub: `${hours}h · B站中文精品课` },
    { id: "resume", module: "resume", label: "③ 改简历", value: downgraded, unit: "项", sub: "一键降级 / 删除回写" },
    { id: "retest", module: "grill", label: "④ 复测", value: recovered, unit: "条", sub: recovered ? "防线已回升" : "补课后回来验证" },
    { id: "tracker", module: "tracker", label: "⑤ 投递", value: sum((p) => p.tracks.companies), unit: "家", sub: `Offer ${offers} · 台账追踪` },
  ];

  return (
    <section className="card rise p-3" style={{ animationDelay: "60ms" }}>
      <div className="flex items-baseline justify-between px-1 pb-2 pt-0.5">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold tracking-tight">
          求职闭环
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-ink/70">5 步闭环</span>
        </h2>
        <span className="hidden text-[11px] text-muted sm:inline">全部档案实时进度 · 点任一环节直达</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5 sm:flex sm:items-stretch sm:gap-1 sm:overflow-visible">
        {nodes.map((n, i) => (
          <div key={n.id} className={`flex min-w-0 items-center gap-1 sm:flex-1 ${i === nodes.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}>
            <Node {...n} wide={i === nodes.length - 1} active={activeModule === n.module && (n.id !== "retest" || recovered > 0)} onClick={() => onJump(n.module)} />
            {i < nodes.length - 1 && <span className="hidden shrink-0 text-[11px] text-line sm:inline" aria-hidden>›</span>}
          </div>
        ))}
      </div>
    </section>
  );
}