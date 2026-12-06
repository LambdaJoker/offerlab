export interface Resource {
  id: string;
  title: string;
  url: string;
  type?: string;
  quality_tier: string;
  est_hours?: number;
  platform?: string;
  lang?: string;
  author?: string;
  episodes?: number;
  skill_tags?: string[];
  custom?: boolean;
  note?: string;
}

const PLATFORM: Record<string, { label: string; cls: string }> = {
  bilibili: { label: "B站", cls: "bg-bili/10 text-bili" },
  github: { label: "GitHub", cls: "bg-ink/8 text-ink" },
  practice: { label: "刷题", cls: "bg-grape/10 text-grape" },
  docs: { label: "文档", cls: "bg-bg text-muted" },
  custom: { label: "自建", cls: "bg-accent/10 text-accent" },
};

export function PlatformBadge({ r }: { r: Resource }) {
  const search = r.type === "video-search";
  const p = PLATFORM[r.platform || "docs"] || PLATFORM.docs;
  return (
    <span className={`inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${search ? "bg-bili/10 text-bili" : p.cls}`}>
      {(r.platform === "bilibili" || search) && <span aria-hidden>▶</span>}
      {search ? "B站搜索" : p.label}
    </span>
  );
}

export function LangBadge({ lang }: { lang?: string }) {
  if (!lang) return null;
  return lang === "zh"
    ? <span className="shrink-0 rounded-md bg-held/10 px-1.5 py-0.5 text-[10px] font-medium text-held">中文</span>
    : <span className="shrink-0 rounded-md bg-info/10 px-1.5 py-0.5 text-[10px] font-medium text-info">EN</span>;
}

export default function ResourceLink({ r, showMeta = true }: { r: Resource; showMeta?: boolean }) {
  const meta = [
    r.author,
    r.episodes ? `${r.episodes} 集` : "",
    r.est_hours ? `${r.est_hours}h` : "",
  ].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0">
      <div className="flex items-start gap-1.5">
        <PlatformBadge r={r} />
        <LangBadge lang={r.lang} />
        <a href={r.url} target="_blank" rel="noreferrer"
          className="min-w-0 flex-1 text-xs leading-snug text-accent hover:underline">
          <span className="line-clamp-2">{r.title}</span>
        </a>
        {r.quality_tier !== "custom" && (
          <span className="shrink-0 rounded bg-held/10 px-1 font-mono text-[10px] text-held">{r.quality_tier}</span>
        )}
      </div>
      {showMeta && meta && <div className="mt-0.5 pl-0.5 text-[10px] text-muted">{meta}</div>}
    </div>
  );
}