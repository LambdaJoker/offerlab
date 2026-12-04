import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ResourceLink, { LangBadge, PlatformBadge, type Resource } from "../components/ResourceLink";
import { api } from "../lib/api";
import { toast } from "../store/ui";

interface Skill { id: string; name: string; claimedLevel: string; verifiedLevel?: string; lastVerifiedAt?: string }
interface Resume { skills: Skill[] }
interface Gap {
  id: string; target: string; status: string; source_session_id: string | null;
  text: string; conclusion: string;
  tags: string[]; resources: Resource[]; est_hours: number; search_keywords: string[];
}

const W: Record<string, number> = { 精通: 100, 熟悉: 70, 了解: 40, 薄弱: 15, "": 0 };
const delta = (s: Skill) => (s.verifiedLevel ? W[s.claimedLevel] - W[s.verifiedLevel] : null);

const GROUPS: { id: string; label: string; tags: string[] }[] = [
  { id: "llm", label: "大模型 / RAG", tags: ["llm", "rag", "transformer", "embedding", "rerank", "vector-db", "retrieval-eval", "prompt", "dl", "pytorch"] },
  { id: "agent", label: "Agent / LangChain", tags: ["agent", "langchain", "tool-calling"] },
  { id: "backend", label: "Python 后端", tags: ["python", "fastapi", "async", "pytest"] },
  { id: "frontend", label: "前端", tags: ["react", "typescript", "tailwind", "node"] },
  { id: "data", label: "数据库 / 缓存", tags: ["sql", "postgres", "mysql", "redis"] },
  { id: "ops", label: "部署 / 运维", tags: ["docker", "k8s", "linux", "git", "microservice", "kafka", "system-design"] },
  { id: "cs", label: "计算机基础", tags: ["os", "network", "cs-basics", "algo"] },
  { id: "cpp", label: "C/C++ 嵌入式", tags: ["cpp", "c", "rtos", "embedded"] },
  { id: "job", label: "面试 / 求职", tags: ["interview", "resume", "behavioral", "star", "quant"] },
];

function DeltaBadge({ s }: { s: Skill }) {
  const d = delta(s);
  if (d === null) return <span className="rounded-full bg-bg px-2 py-0.5 text-[10px] text-muted">未测</span>;
  if (d > 0) return <span className="rounded-full bg-seal/10 px-2 py-0.5 text-[10px] font-medium text-seal">高估 {d}</span>;
  if (d < 0) return <span className="rounded-full bg-held/10 px-2 py-0.5 text-[10px] font-medium text-held">低估 {-d}</span>;
  return <span className="rounded-full bg-bg px-2 py-0.5 text-[10px] text-muted">一致</span>;
}

export default function GrowthPage() {
  const { id } = useParams();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [filter, setFilter] = useState<"all" | "open" | "done">("all");

  const [lib, setLib] = useState<Resource[]>([]);
  const [libGroup, setLibGroup] = useState("");
  const [libLang, setLibLang] = useState("");
  const [libPlatform, setLibPlatform] = useState("bilibili");
  const [libSort, setLibSort] = useState<"rec" | "short">("rec");
  const [hideAdded, setHideAdded] = useState(false);
  const [libQ, setLibQ] = useState("");
  const [adding, setAdding] = useState("");

  const loadGaps = async () => { setGaps(await api.get<Gap[]>(`/profiles/${id}/gaps`)); };
  useEffect(() => {
    api.get<Resume>(`/profiles/${id}/resume`).then((r) => setSkills(r.skills || []));
    loadGaps();
    api.get<Resource[]>("/resources?limit=600").then(setLib);
  }, [id]);

  const toggle = async (g: Gap) => {
    const next = g.status === "done" ? "open" : "done";
    setGaps((gs) => gs.map((x) => (x.id === g.id ? { ...x, status: next } : x)));
    try {
      await api.patch(`/profiles/${id}/gaps/${g.id}`, { status: next });
    } catch {
      setGaps((gs) => gs.map((x) => (x.id === g.id ? { ...x, status: g.status } : x)));
      toast("更新失败，已回滚", { tone: "warn" });
    }
  };

  const inPlan = useMemo(() => new Set(gaps.flatMap((g) => g.resources.map((r) => r.id))), [gaps]);

  const addCourse = async (r: Resource) => {
    const skill = (libGroup && GROUPS.find((g) => g.id === libGroup)?.label) || r.skill_tags?.[0] || "自学";
    setAdding(r.id);
    try {
      await api.post(`/profiles/${id}/gaps`, { skill_id: skill, resource_ids: [r.id] });
      await loadGaps();
      toast(`已加入补课清单：${r.title.slice(0, 22)}…`, { tone: "ok" });
    } catch (e) {
      toast(`加入失败：${(e as Error).message}`, { tone: "warn" });
    } finally { setAdding(""); }
  };

  const removeGap = async (g: Gap) => {
    const payload = { skill_id: g.target, resource_ids: g.resources.map((r) => r.id) };
    setGaps((gs) => gs.filter((x) => x.id !== g.id));
    try {
      await api.del(`/profiles/${id}/gaps/${g.id}`);
      toast("已移出补课清单", {
        tone: "warn",
        undo: async () => {
          await api.post(`/profiles/${id}/gaps`, payload);
          await loadGaps();
          toast("已撤销移出", { tone: "ok" });
        },
      });
    } catch {
      await loadGaps();
      toast("移除失败，已恢复", { tone: "warn" });
    }
  };

  const sorted = useMemo(() => [...skills].sort((a, b) => (delta(b) ?? -999) - (delta(a) ?? -999)), [skills]);
  const verified = skills.filter((s) => s.verifiedLevel).length;
  const over = skills.filter((s) => (delta(s) ?? 0) > 0).length;
  const openGaps = gaps.filter((g) => g.status !== "done");
  const openHours = openGaps.reduce((n, g) => n + g.est_hours, 0);
  const shownGaps = gaps.filter((g) => filter === "all" || (filter === "open" ? g.status !== "done" : g.status === "done"));
  const biliZh = lib.filter((r) => r.platform === "bilibili" && r.type === "video" && r.lang === "zh").length;
  const addedCount = lib.filter((r) => inPlan.has(r.id)).length;

  const groups = useMemo(() => GROUPS.map((g) => ({
    ...g, n: lib.filter((r) => r.platform === "bilibili" && r.type === "video" && r.skill_tags?.some((t) => g.tags.includes(t))).length,
  })).filter((g) => g.n > 0), [lib]);

  const shownLib = useMemo(() => {
    let out = lib;
    if (libPlatform) out = out.filter((r) => r.platform === libPlatform);
    if (libPlatform === "bilibili") out = out.filter((r) => r.type === "video" || r.type === "video-search");
    if (libLang) out = out.filter((r) => r.lang === libLang);
    if (libGroup) {
      const tags = GROUPS.find((g) => g.id === libGroup)?.tags || [];
      out = out.filter((r) => r.skill_tags?.some((t) => tags.includes(t)));
    }
    if (libQ.trim()) {
      const q = libQ.trim().toLowerCase();
      out = out.filter((r) => `${r.title} ${r.author || ""} ${(r.skill_tags || []).join(" ")}`.toLowerCase().includes(q));
    }
    if (hideAdded) out = out.filter((r) => !inPlan.has(r.id));
    if (libSort === "short") {
      out = [...out].sort((a, b) =>
        (a.type === "video-search" ? 1 : 0) - (b.type === "video-search" ? 1 : 0) || (a.est_hours || 0) - (b.est_hours || 0));
    }
    return out.slice(0, 120);
  }, [lib, libPlatform, libLang, libGroup, libQ, libSort, hideAdded, inPlan]);

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">成长档案</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          记录每项技能「你以为的 vs 拷打实测的」差值，并把差值变成可执行的补课清单。课程以 B站中文精品课为主（英文经典保留），落差越大越优先补——补完再拷打，差值归零即为真实掌握。
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="card p-4"><div className="text-2xl font-semibold">{skills.length}</div><div className="mt-0.5 text-xs text-muted">技能总数</div></div>
        <div className="card p-4"><div className="text-2xl font-semibold text-accent">{verified}</div><div className="mt-0.5 text-xs text-muted">已实测</div></div>
        <div className="card p-4"><div className="text-2xl font-semibold text-seal">{over}</div><div className="mt-0.5 text-xs text-muted">存在高估</div></div>
        <div className="card p-4"><div className="text-2xl font-semibold text-warn">{openHours}h</div><div className="mt-0.5 text-xs text-muted">待补课 {openGaps.length} 项</div></div>
        <div className="card col-span-2 p-4 sm:col-span-1"><div className="text-2xl font-semibold text-bili">{biliZh}</div><div className="mt-0.5 text-xs text-muted">B站中文精品课</div></div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold tracking-tight">能力图谱 · 自评 vs 实测</h3>
            <div className="flex items-center gap-3 text-[10px] text-muted">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent" />自评</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-held" />实测</span>
            </div>
          </div>
          <p className="mt-1 text-xs text-muted">按落差从大到小排序，优先补最「虚」的技能。</p>
          <div className="mt-4 space-y-4">
            {sorted.map((s) => (
              <div key={s.id}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold">{s.name}</span>
                  <span className="flex items-center gap-2">
                    <DeltaBadge s={s} />
                    <span className="font-mono text-[10px] text-muted">{s.id}</span>
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="w-8 text-[10px] text-muted">自评</span>
                  <div className="track h-2 flex-1"><div className="bg-accent" style={{ width: `${W[s.claimedLevel] ?? 0}%` }} /></div>
                  <span className="w-8 text-[10px] font-medium text-accent">{s.claimedLevel}</span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="w-8 text-[10px] text-muted">实测</span>
                  <div className="track h-2 flex-1"><div className="bg-held" style={{ width: `${W[s.verifiedLevel || ""] ?? 0}%` }} /></div>
                  <span className="w-8 text-[10px] font-medium text-held">{s.verifiedLevel || "未测"}</span>
                </div>
                {s.lastVerifiedAt && <div className="mt-0.5 pl-10 text-[10px] text-muted">最近实测 {s.lastVerifiedAt}</div>}
              </div>
            ))}
            {skills.length === 0 && <p className="text-xs text-muted">暂无技能。先在简历工坊添加。</p>}
          </div>
        </div>

        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold tracking-tight">补课清单</h3>
            <Link to={`/p/${id}/grill`} className="btn-soft text-xs">再拷打验证 →</Link>
          </div>
          <div className="seg mt-3">
            {([["all", "全部"], ["open", "未完成"], ["done", "已完成"]] as const).map(([v, l]) => (
              <button key={v} onClick={() => setFilter(v)} className={`seg-item ${filter === v ? "active" : ""}`}>{l}</button>
            ))}
          </div>
          <div className="mt-4 space-y-2.5">
            {shownGaps.map((g) => (
              <div key={g.id} className={`rounded-xl border border-line/50 bg-bg p-3 ${g.status === "done" ? "opacity-60" : ""}`}>
                <div className="flex items-center gap-2">
                  <input type="checkbox" checked={g.status === "done"} onChange={() => toggle(g)} className="h-4 w-4 accent-held" />
                  <span className="id-badge">{g.target}</span>
                  <span className="tag">{!g.source_session_id ? "自主选课" : g.conclusion === "interview" ? "模拟面试" : "拷打实测"}</span>
                  <span className="ml-auto text-[11px] font-medium text-accent">{g.est_hours}h</span>
                  {!g.source_session_id && (
                    <button onClick={() => removeGap(g)} title="移出清单"
                      className="rounded-full px-1.5 text-xs text-muted transition hover:bg-seal/10 hover:text-seal">✕</button>
                  )}
                </div>
                <p className="mt-1.5 line-clamp-1 pl-6 text-[11px] text-muted" title={g.text}>{g.text}</p>
                {g.resources.length > 0 ? (
                  <ul className="mt-2 space-y-2">
                    {g.resources.map((r) => <li key={r.id}><ResourceLink r={r} /></li>)}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-muted">库内暂无对应课，搜索关键词：{g.search_keywords.join("、")}</p>
                )}
              </div>
            ))}
            {shownGaps.length === 0 && <p className="text-xs text-muted">{filter === "done" ? "还没有已完成的补课。" : "暂无缺口。去拷打室跑一局，或在下方自主选课。"}</p>}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-line/50 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold tracking-tight">精选课程库 · 自主选课</h3>
              <p className="mt-0.5 text-xs text-muted">
                B站中文精品课优先，BV 号逐个经 B站接口校验，标题 / UP主 / 集数 / 学时取自真实返回；库外只给搜索关键词，绝不编造链接。
              </p>
            </div>
            <div className="seg">
              {[{ id: "bilibili", label: "B站课程" }, { id: "docs", label: "文档" }, { id: "", label: "全部" }].map((p) => (
                <button key={p.id} onClick={() => setLibPlatform(p.id)} className={`seg-item ${libPlatform === p.id ? "active" : ""}`}>{p.label}</button>
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button onClick={() => setLibGroup("")}
              className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${libGroup === "" ? "border-accent bg-accent/10 text-accent" : "border-line bg-bg text-muted hover:text-ink"}`}>
              全部方向
            </button>
            {groups.map((g) => (
              <button key={g.id} onClick={() => setLibGroup(libGroup === g.id ? "" : g.id)}
                className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${libGroup === g.id ? "border-accent bg-accent/10 text-accent" : "border-line bg-bg text-muted hover:text-ink"}`}>
                {g.label} <span className="font-mono opacity-60">{g.n}</span>
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="seg">
              {[{ id: "", label: "中英不限" }, { id: "zh", label: "中文" }, { id: "en", label: "英文" }].map((l) => (
                <button key={l.id} onClick={() => setLibLang(l.id)} className={`seg-item ${libLang === l.id ? "active" : ""}`}>{l.label}</button>
              ))}
            </div>
            <div className="seg">
              {([["rec", "推荐排序"], ["short", "短课优先"]] as const).map(([v, l]) => (
                <button key={v} onClick={() => setLibSort(v)} className={`seg-item ${libSort === v ? "active" : ""}`}>{l}</button>
              ))}
            </div>
            <button onClick={() => setHideAdded((v) => !v)}
              className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${hideAdded ? "border-held bg-held/10 text-held" : "border-line bg-bg text-muted hover:text-ink"}`}>
              只看未加入
            </button>
            <input value={libQ} onChange={(e) => setLibQ(e.target.value)} placeholder="搜课程 / UP主 / 技能…" className="input max-w-64 flex-1" />
            <span className="ml-auto text-xs text-muted">{shownLib.length} 门 · 已加入 {addedCount} 门</span>
          </div>
        </div>
        <div className="grid max-h-[62vh] grid-cols-1 gap-3 overflow-auto p-4 sm:grid-cols-2 xl:grid-cols-3">
          {shownLib.map((r) => {
            const added = inPlan.has(r.id);
            return (
              <div key={r.id} className="card card-hover flex flex-col p-3.5">
                <div className="flex items-center gap-1.5">
                  <PlatformBadge r={r} />
                  <LangBadge lang={r.lang} />
                  <span className="ml-auto rounded bg-held/10 px-1 font-mono text-[10px] text-held"
                    title={r.quality_tier === "A" ? "A 级精品：高播放量 / 口碑 UP主" : r.quality_tier === "B" ? "B 级：可用补充" : "C 级：搜索关键词兜底"}>
                    {r.quality_tier}
                  </span>
                </div>
                <a href={r.url} target="_blank" rel="noreferrer"
                  className="mt-2 line-clamp-2 text-sm font-medium leading-snug hover:text-accent hover:underline">
                  {r.title}
                </a>
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="min-w-0 flex-1 truncate">{r.author || "精选资源"}</span>
                  {!!r.episodes && <span className="shrink-0">{r.episodes === 1 ? "单集专题" : `${r.episodes} 集`}</span>}
                  {!!r.est_hours && (
                    <span className={`shrink-0 rounded px-1 font-medium ${r.est_hours <= 2 ? "bg-held/10 text-held" : r.est_hours > 12 ? "bg-warn/10 text-warn" : "bg-bg text-muted"}`}
                      title={r.est_hours <= 2 ? "短专题：一次坐下就能补完" : r.est_hours > 12 ? "长线全套：建议拆分到多天" : "中等篇幅"}>
                      约 {r.est_hours}h
                    </span>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {(r.skill_tags || []).slice(0, 4).map((t) => <span key={t} className="tag">{t}</span>)}
                </div>
                <button onClick={() => addCourse(r)} disabled={added || adding === r.id}
                  className={`mt-3 w-full ${added ? "btn-ghost cursor-default text-held" : "btn-soft"}`}>
                  {added ? "✓ 已在补课清单" : adding === r.id ? "加入中…" : "＋ 加入补课清单"}
                </button>
              </div>
            );
          })}
          {shownLib.length === 0 && (
            <p className="col-span-full py-12 text-center text-sm text-muted">没有匹配的课程，换个方向或关键词。</p>
          )}
        </div>
      </div>
    </div>
  );
}