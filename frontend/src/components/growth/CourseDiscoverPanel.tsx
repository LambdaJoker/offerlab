import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { toast } from "../../store/ui";

interface DiscoveredCourse {
  id: string;
  title: string;
  url: string;
  type: string;
  skill_tags: string[];
  quality_tier: string;
  est_hours: number;
  platform: string;
  lang: string;
  author: string;
  episodes: number;
  views?: number;
  stars?: number;
  in_library?: boolean;
}

interface Props {
  initialQuery?: string;
  suggestions: string[];
  onAdopted: (target: "library" | "custom") => Promise<void> | void;
  onClose: () => void;
}

export default function CourseDiscoverPanel({ initialQuery = "", suggestions, onAdopted, onClose }: Props) {
  const [query, setQuery] = useState(initialQuery || suggestions[0] || "LangGraph Agent");
  const [includeBili, setIncludeBili] = useState(true);
  const [includeGithub, setIncludeGithub] = useState(true);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState("");
  const [items, setItems] = useState<DiscoveredCourse[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [adopting, setAdopting] = useState(false);
  const autoSearchedRef = useRef("");

  const search = async (kw?: string) => {
    const q = (kw ?? query).trim();
    if (!q) return;
    if (kw !== undefined) setQuery(kw);
    setSearching(true);
    setNote("");
    try {
      const res = await api.post<{ items: DiscoveredCourse[]; note?: string }>("/resources/discover", {
        query: q,
        include_bilibili: includeBili,
        include_github: includeGithub,
        max_results: 8,
      });
      const list = res.items || [];
      setItems(list);
      setPicked(new Set(list.filter((x) => !x.in_library).slice(0, 4).map((x) => x.id)));
      setNote(res.note || "");
      if (!list.length) {
        toast("未检索到符合时长/星标门槛的真实课程，可换更具体的关键词", { tone: "info" });
      }
    } catch (e) {
      toast(`自动找课失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    const kw = initialQuery.trim();
    if (!kw || autoSearchedRef.current === kw) return;
    autoSearchedRef.current = kw;
    void search(kw);
    // 仅在外部传入的新 initialQuery 变化时自动执行一次检索
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const adopt = async (target: "library" | "custom") => {
    const selected = items.filter((x) => picked.has(x.id));
    if (!selected.length) return;
    setAdopting(true);
    try {
      const res = await api.post<{ added: number; skipped: number }>("/resources/discover/adopt", {
        items: selected,
        target,
      });
      await onAdopted(target);
      setItems((list) => list.map((x) => (picked.has(x.id) ? { ...x, in_library: true } : x)));
      setPicked(new Set());
      toast(
        target === "library"
          ? `已将 ${res.added} 门真实课程收入精选库并刷新缺口选课（跳过重复 ${res.skipped}）`
          : `已将 ${res.added} 门真实课程存入「我的自定义课程」（跳过重复 ${res.skipped}）`,
        { tone: "ok" },
      );
    } catch (e) {
      toast(`入库失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setAdopting(false);
    }
  };

  return (
    <div className="space-y-3 border-b border-line/50 bg-bg/75 px-5 py-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-semibold text-ink">🔍 自动发现并逐条验真课程</span>
          <span className="ml-2 text-[11px] text-muted">严格逐条核验 B 站 view 接口与 GitHub Star，绝不编造链接</span>
        </div>
        <button type="button" onClick={onClose} className="text-[11px] text-muted transition hover:text-ink">收起</button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }}
          placeholder="输入技能或缺口关键词，如：Redis 分布式锁、LangGraph Agent、RAG 重排…"
          className="input min-w-0 flex-1 sm:max-w-sm"
        />
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
          <input type="checkbox" checked={includeBili} onChange={(e) => setIncludeBili(e.target.checked)} />
          B 站视频（核验播放/时长）
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
          <input type="checkbox" checked={includeGithub} onChange={(e) => setIncludeGithub(e.target.checked)} />
          GitHub 实战库
        </label>
        <button type="button" onClick={() => search()} disabled={searching || !query.trim()} className="btn-primary text-xs">
          {searching ? "检索验真中…" : "搜索真实课程"}
        </button>
      </div>

      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted">按我的缺口快捷搜：</span>
          {suggestions.slice(0, 6).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => search(s)}
              className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] text-muted transition hover:border-accent hover:text-accent"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {note && <p className="text-[11px] text-warn">{note}</p>}

      {items.length > 0 && (
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted">已验真 {items.length} 条真实结果 · 已选 {picked.size} 条</span>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => adopt("custom")} disabled={adopting || picked.size === 0} className="btn-soft text-xs">
                存入自定义课程 ({picked.size})
              </button>
              <button type="button" onClick={() => adopt("library")} disabled={adopting || picked.size === 0} className="btn-primary text-xs">
                {adopting ? "写入中…" : `写入精选库并更新缺口 (${picked.size})`}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((r) => {
              const checked = picked.has(r.id);
              return (
                <label
                  key={r.id}
                  className={`subcard flex cursor-pointer flex-col gap-1.5 p-3 transition ${checked ? "border-accent/60 bg-accent/[0.04]" : ""}`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={r.in_library}
                      onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })}
                    />
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${r.platform === "bilibili" ? "bg-bili/10 text-bili" : "bg-ink/10 text-ink"}`}>
                      {r.platform === "bilibili" ? "B站已验真" : "GitHub"}
                    </span>
                    <span className="rounded bg-held/10 px-1 font-mono text-[10px] text-held">{r.quality_tier}</span>
                    {r.in_library && <span className="ml-auto text-[10px] font-medium text-held">已在库中</span>}
                  </div>
                  <a href={r.url} target="_blank" rel="noreferrer" className="line-clamp-2 font-medium text-ink hover:text-accent hover:underline">
                    {r.title}
                  </a>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    <span>{r.author || "作者"}</span>
                    {r.platform === "bilibili" && r.views != null && (
                      <span>{r.views >= 10000 ? `${(r.views / 10000).toFixed(1)}万播放` : `${r.views}播放`}</span>
                    )}
                    {r.stars != null && <span>★ {r.stars}</span>}
                    {r.episodes > 1 && <span>{r.episodes}集</span>}
                    <span>约 {r.est_hours}h</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {r.skill_tags.slice(0, 4).map((t) => <span key={t} className="tag">{t}</span>)}
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
