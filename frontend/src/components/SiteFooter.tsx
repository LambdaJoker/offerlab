import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Logo from "./Logo";
import {
  cachedGlobalVisits,
  fetchGlobalVisits,
  formatDate,
  lastDays,
  recordVisitOnce,
  type DayBucket,
  type GlobalVisits,
  type VisitStats,
} from "../lib/visits";

function GitHubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3 w-3 fill-current">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

function Spark({ days }: { days: DayBucket[] }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
      {days.map((d, i) => {
        const h = d.count === 0 ? 1.5 : Math.max(3, Math.round((d.count / max) * 10));
        return (
          <rect
            key={d.key}
            x={i * 3}
            y={12 - h}
            width="2"
            height={h}
            rx="0.8"
            fill="currentColor"
            opacity={d.isToday ? 1 : 0.36}
          />
        );
      })}
    </svg>
  );
}

function VisitReport() {
  const [stats] = useState<VisitStats>(() => recordVisitOnce());
  const [global, setGlobal] = useState<GlobalVisits | null | undefined>(() => cachedGlobalVisits() ?? undefined);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    fetchGlobalVisits().then((g) => {
      if (alive) setGlobal(g);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const days = lastDays(stats, 7);
  const today = days[days.length - 1]?.count ?? 0;
  const max = Math.max(1, ...days.map((d) => d.count));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="inline-flex items-center gap-1.5 rounded-full border border-line/60 bg-surface/70 px-2.5 py-1 text-[11px] text-muted transition hover:border-line hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="text-accent">
          <Spark days={days} />
        </span>
        <span className="tabular-nums">
          {global
            ? `全站累计 ${global.total.toLocaleString("zh-CN")} 次`
            : global === null
              ? `本机访问 ${stats.total} 次`
              : "访问报表"}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="访问次数报表"
          className="pop-in absolute bottom-full left-0 z-30 mb-2 w-[248px] rounded-2xl border border-line/70 bg-surface p-3.5 shadow-[0_18px_44px_rgba(0,0,0,0.14)] lg:left-auto lg:right-0"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium tracking-tight text-ink">访问报表</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="关闭报表"
              className="-mr-1 rounded-md px-1 text-sm leading-none text-muted transition hover:text-ink"
            >
              ×
            </button>
          </div>

          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold leading-none tabular-nums text-ink">
              {global ? global.total.toLocaleString("zh-CN") : "—"}
            </span>
            <span className="text-[11px] text-muted">全站累计访问</span>
          </div>
          <div className="mt-1 text-[10px] leading-4 text-muted">
            {global
              ? global.live
                ? "公共计数器实时统计 · 跨设备汇总"
                : "计数服务暂不可用，显示上次获取值"
              : "全站计数暂不可用，仅显示本机数据"}
          </div>
          <div className="mt-2 flex items-baseline justify-between border-t border-line/60 pt-2 text-[11px] text-muted">
            <span>本机今日 <span className="tabular-nums text-ink">{today}</span> 次</span>
            <span>首次 {formatDate(stats.firstAt)}</span>
          </div>
          <div className="mt-1.5 text-[10px] text-muted">本机近 7 天打开次数（仅存本地）</div>

          <div className="mt-1.5 flex items-end justify-between gap-1">
            {days.map((d) => {
              const h = d.count === 0 ? 2 : Math.max(6, Math.round((d.count / max) * 48));
              return (
                <div key={d.key} className="flex flex-1 flex-col items-center" title={`${d.key} · 访问 ${d.count} 次`}>
                  <span
                    className={`mb-1 text-[8px] leading-none tabular-nums ${
                      d.count === 0 ? "text-transparent" : d.isToday ? "text-accent" : "text-ink/45"
                    }`}
                  >
                    {d.count}
                  </span>
                  <div className="flex h-12 w-full items-end">
                    <div
                      className={`w-full rounded-t-[2px] ${d.isToday ? "bg-accent" : "bg-ink/20"}`}
                      style={{ height: `${h}px` }}
                    />
                  </div>
                  <span className={`mt-1 text-[9px] leading-none ${d.isToday ? "font-medium text-ink" : "text-muted"}`}>
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>

          <p className="mt-2.5 border-t border-line/60 pt-2 text-[10px] leading-4 text-muted">
            全站数字来自 abacus.jasoncameron.dev 公共计数器，仅统计页面打开次数、不含访客信息；本机曲线只保存在你的浏览器，不上传。
          </p>
        </div>
      )}
    </div>
  );
}

export default function SiteFooter() {
  return (
    <footer className="no-print mt-12 border-t border-line/50 bg-surface/40">
      <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-4 py-5 text-[11px] text-muted sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:px-6">
        <span className="flex items-center gap-2">
          <Logo size={18} />
          <span className="font-medium text-ink">OfferLab · AI 求职兵工厂</span>
        </span>
        <span>个人原创作品 · 演示数据均为虚构示例</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:ml-auto">
          <VisitReport />
          <Link to="/guide" className="whitespace-nowrap transition hover:text-ink hover:underline">使用指南</Link>
          <a href="https://github.com/LambdaJoker/offerlab" target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line/70 bg-surface px-2.5 py-1 text-[11px] font-medium text-ink shadow-[0_1px_1px_rgba(0,0,0,0.03)] transition hover:border-ink/25 hover:bg-bg">
            <GitHubMark />
            GitHub
            <span className="text-muted/80" aria-hidden>↗</span>
          </a>
          <Link to="/about" className="whitespace-nowrap transition hover:text-ink hover:underline">原创声明</Link>
          <Link to="/hall" className="whitespace-nowrap transition hover:text-ink hover:underline">档案馆</Link>
          <span className="whitespace-nowrap">© 2026</span>
        </div>
      </div>
    </footer>
  );
}
