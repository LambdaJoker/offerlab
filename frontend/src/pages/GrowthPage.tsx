import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import ResourceLink, { LangBadge, PlatformBadge, type Resource } from "../components/ResourceLink";
import EmptyState from "../components/EmptyState";
import CourseDiscoverPanel from "../components/growth/CourseDiscoverPanel";
import { api } from "../lib/api";
import { toast } from "../store/ui";

interface Skill { id: string; name: string; claimedLevel: string; verifiedLevel?: string; lastVerifiedAt?: string }
interface Resume { skills: Skill[] }
interface LibPage { items: Resource[]; total: number; offset: number; limit: number }
interface InspectResult {
  ok: boolean;
  reason?: string;
  title?: string;
  author?: string;
  est_hours?: number;
  episodes?: number;
  url?: string;
  duplicate?: boolean;
  duplicate_source?: "custom" | "library" | null;
  duplicate_title?: string | null;
}
interface BatchResult { url: string; status: "created" | "skipped"; title?: string; reason?: string; retryable?: boolean }
interface BatchResponse { created: number; skipped: number; results: BatchResult[] }
const LIB_PAGE = 120;
/** 课程库首屏渲染多少门：命中更多时用「加载更多」逐批放出来，而不是硬砍掉 */
const LIB_RENDER_STEP = 60;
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
  const [searchParams, setSearchParams] = useSearchParams();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [filter, setFilter] = useState<"all" | "open" | "done">("all");

  const [lib, setLib] = useState<Resource[]>([]);
  const [libBase, setLibBase] = useState<Resource[]>([]);
  const [libTotal, setLibTotal] = useState(0);
  const [libLoading, setLibLoading] = useState(false);
  const libReqRef = useRef(0);
  const libSectionRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [custom, setCustom] = useState<Resource[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Resource | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const tagOptions = useMemo(() => {
    const count = new Map<string, number>();
    lib.forEach((r) => (r.skill_tags || []).forEach((t) => count.set(t, (count.get(t) || 0) + 1)));
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([t]) => t);
  }, [lib]);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ title: "", url: "", hours: "2", tags: "", author: "", note: "" });
  const [showBatch, setShowBatch] = useState(false);
  const [showDiscover, setShowDiscover] = useState(false);
  const [discoverInitQ, setDiscoverInitQ] = useState("");
  const [colUrl, setColUrl] = useState("");
  const [colBusy, setColBusy] = useState(false);
  const [batchText, setBatchText] = useState("");
  const [batching, setBatching] = useState(false);
  const [batchResult, setBatchResult] = useState<BatchResponse | null>(null);
  const [libGroup, setLibGroup] = useState("");
  const [libLang, setLibLang] = useState("");
  const [libPlatform, setLibPlatform] = useState("bilibili");
  const [libSort, setLibSort] = useState<"rec" | "short">("rec");
  const [hideAdded, setHideAdded] = useState(false);
  const [libQ, setLibQ] = useState("");
  const [libCap, setLibCap] = useState(LIB_RENDER_STEP);
  const [adding, setAdding] = useState("");

  const loadGaps = useCallback(async () => {
    try {
      setGaps(await api.get<Gap[]>(`/profiles/${id}/gaps`));
    } catch (err) {
      toast(`加载补课清单失败：${(err as Error).message}`, { tone: "warn" });
    }
  }, [id]);
  const loadLib = async (query: string) => {
    const seq = ++libReqRef.current;
    setLibLoading(true);
    const qs = query ? `&q=${encodeURIComponent(query)}` : "";
    try {
      const first = await api.get<LibPage>(`/resources?limit=${LIB_PAGE}&offset=0${qs}`);
      if (seq !== libReqRef.current) return;
      let acc = first.items;
      setLib(acc);
      setLibTotal(first.total);
      if (!query) setLibBase(acc);
      let offset = first.items.length;
      while (offset < first.total) {
        const next = await api.get<LibPage>(`/resources?limit=${LIB_PAGE}&offset=${offset}${qs}`);
        if (seq !== libReqRef.current) return;
        if (!next.items.length) break;
        acc = [...acc, ...next.items];
        setLib(acc);
        if (!query) setLibBase(acc);
        offset += next.items.length;
      }
    } catch {
      /* 保留已加载的部分，筛选仍可用 */
    } finally {
      if (seq === libReqRef.current) setLibLoading(false);
    }
  };
  // 关键词搜索走后端（覆盖全库），其余筛选在已加载数据上即时完成
  useEffect(() => {
    const timer = window.setTimeout(() => { loadLib(libQ.trim()); }, libQ.trim() ? 320 : 0);
    return () => window.clearTimeout(timer);
  }, [libQ]);
  useEffect(() => {
    setLibCap(LIB_RENDER_STEP);
  }, [libPlatform, libLang, libGroup, libSort, hideAdded, libQ]);
  const loadCustom = useCallback(async () => {
    try { setCustom(await api.get<Resource[]>("/custom-resources")); } catch { setCustom([]); }
  }, []);
  useEffect(() => {
    api.get<Resume>(`/profiles/${id}/resume`).then((r) => setSkills(r.skills || [])).catch(() => setSkills([]));
    loadGaps();
    loadCustom();
  }, [id, loadGaps, loadCustom]);
  useEffect(() => {
    const kw = searchParams.get("discover")?.trim();
    if (!kw) return;
    setDiscoverInitQ(kw);
    setShowDiscover(true);
    setShowForm(false);
    setShowBatch(false);
    setSearchParams({}, { replace: true });
    window.setTimeout(() => libSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
  }, [searchParams, setSearchParams]);

  const inspectLink = (url: string) =>
    api.post<InspectResult>("/custom-resources/inspect", { url, exclude_id: editing?.id ?? null });

  const submitCustom = async (e: FormEvent) => {
    e.preventDefault();
    if (form.title.trim().length < 2 || !form.url.trim()) { toast("课程名至少 2 个字且链接必填", { tone: "warn" }); return; }
    setSaving(true);
    try {
      // 判重统一交给后端：链接会先归一化（去跟踪参数 / 分 P / 尾斜杠），且不受课程库分页加载进度影响
      const check = await inspectLink(form.url.trim());
      if (check.duplicate && check.duplicate_source === "custom") {
        toast(`已有相同链接的自定义课程「${check.duplicate_title || ""}」`, { tone: "warn" });
        return;
      }
      if (check.duplicate && check.duplicate_source === "library") {
        toast(`精选库已有「${check.duplicate_title || "同名课程"}」，仍会保存为自定义课程`, { tone: "warn" });
      }
      const body = {
        title: form.title.trim(),
        url: check.url || form.url.trim(),
        est_hours: Number(form.hours) || 1,
        skill_tags: form.tags.split(/[,，\s]+/).filter(Boolean),
        author: form.author.trim(),
        note: form.note.trim(),
      };
      if (editing) {
        const updated = await api.patch<Resource>(`/custom-resources/${editing.id}`, body);
        setCustom((cs) => cs.map((x) => (x.id === editing.id ? updated : x)));
        toast("已更新自定义课程", { tone: "ok" });
      } else {
        const created = await api.post<Resource>("/custom-resources", body);
        setCustom((cs) => [created, ...cs]);
        setLibPlatform("custom");
        toast("已添加自定义课程，可直接加入补课清单", { tone: "ok" });
      }
      setForm({ title: "", url: "", hours: "2", tags: "", author: "", note: "" });
      setEditing(null);
      setShowForm(false);
    } catch (err) {
      toast(`${editing ? "更新" : "添加"}失败：${(err as Error).message}`, { tone: "warn" });
    } finally { setSaving(false); }
  };

  const inspectUrl = async () => {
    const url = form.url.trim();
    if (!url) { toast("先粘贴课程链接", { tone: "warn" }); return; }
    setInspecting(true);
    try {
      const res = await inspectLink(url);
      if (!res.ok) {
        // 识别不了也要把归一化后的链接与重复情况带回来
        if (res.url) setForm((f) => ({ ...f, url: res.url || f.url }));
        toast(
          res.duplicate
            ? `${res.reason || "无法自动识别"}；课程库里已有相同链接（${res.duplicate_title || ""}）`
            : res.reason || "识别失败，请手动填写",
          { tone: "warn" },
        );
        return;
      }
      // 用户主动点了「识别」：以识别结果为准，覆盖已填的标题 / 讲师 / 学时
      setForm((f) => ({
        ...f,
        url: res.url || f.url,
        title: res.title || f.title,
        author: res.author || f.author,
        hours: String(res.est_hours ?? f.hours),
      }));
      if (res.duplicate) {
        const where = res.duplicate_source === "library" ? "精选库" : "自定义课程";
        toast(`已识别，但${where}已有相同链接「${res.duplicate_title || ""}」`, { tone: "warn" });
      } else {
        toast(`已识别：${res.episodes ? `${res.episodes} 集 · ` : ""}约 ${res.est_hours} 小时`, { tone: "ok" });
      }
    } catch (err) {
      toast(`识别失败：${(err as Error).message}`, { tone: "warn" });
    } finally {
      setInspecting(false);
    }
  };

  const scrollForm = () => window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 40);

  const startEdit = (r: Resource) => {
    setShowBatch(false);
    setEditing(r);
    setForm({
      title: r.title,
      url: r.url,
      hours: String(r.est_hours ?? 1),
      tags: (r.skill_tags || []).join(", "),
      author: r.author || "",
      note: r.note || "",
    });
    setShowForm(true);
    scrollForm();
  };

  const submitBatch = async () => {
    const items = batchText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const hit = line.match(/https?:\/\/\S+/i);
        if (!hit) return { url: line, title: "" };
        const title = line.replace(hit[0], "").replace(/[\s【】[\]()（）「」《》|｜]+/g, " ").trim();
        return { url: hit[0], title };
      });
    if (!items.length) { toast("先粘贴课程链接，每行一个", { tone: "warn" }); return; }
    if (items.length > 50) toast(`单次最多导入 50 条，本次只处理前 50 条（多余 ${items.length - 50} 条请分批）`, { tone: "warn" });
    setBatching(true);
    try {
      const res = await api.post<BatchResponse>("/custom-resources/batch", { items: items.slice(0, 50) });
      setBatchResult(res);
      if (res.created) await loadCustom();
      if (res.created) {
        setLibPlatform("custom");
        setBatchText("");
        toast(`已导入 ${res.created} 门课程${res.skipped ? `，跳过 ${res.skipped} 条` : ""}`, { tone: "ok" });
      } else {
        toast(`没有导入任何课程，跳过 ${res.skipped} 条`, { tone: "warn" });
      }
    } catch (err) {
      toast(`批量导入失败：${(err as Error).message}`, { tone: "warn" });
    } finally { setBatching(false); }
  };

  // 批量导入里因为「识别不出课程名」被跳过的条目：把链接带进新增表单，用户补个课程名就能存
  const fillFormFromSkipped = (url: string) => {
    setShowBatch(false);
    setEditing(null);
    setForm({ title: "", url, hours: "2", tags: "", author: "", note: "" });
    setShowForm(true);
    scrollForm();
  };

  const removeCustom = async (r: Resource) => {
    setCustom((cs) => cs.filter((x) => x.id !== r.id));
    try {
      await api.del(`/custom-resources/${r.id}`);
      toast("已删除自定义课程", {
        tone: "warn",
        undo: async () => {
          try {
            const back = await api.post<Resource>("/custom-resources", {
              title: r.title,
              url: r.url,
              est_hours: r.est_hours ?? 1,
              skill_tags: r.skill_tags || [],
              type: r.type || "video",
              author: r.author || "",
              note: r.note || "",
            });
            setCustom((cs) => [back, ...cs]);
            toast("已撤销删除", { tone: "ok" });
          } catch (err) {
            toast(`撤销失败：${(err as Error).message}`, { tone: "warn" });
          }
        },
      });
    } catch {
      await loadCustom();
      toast("删除失败，已恢复", { tone: "warn" });
    }
  };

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
          try {
            await api.post(`/profiles/${id}/gaps`, payload);
            await loadGaps();
            toast("已撤销移出", { tone: "ok" });
          } catch (err) {
            toast(`撤销失败：${(err as Error).message}`, { tone: "warn" });
          }
        },
      });
    } catch {
      await loadGaps();
      toast("移除失败，已恢复", { tone: "warn" });
    }
  };

  const sorted = useMemo(() => [...skills].sort((a, b) => (delta(b) ?? -999) - (delta(a) ?? -999)), [skills]);
  const discoverSuggestions = useMemo(() => {
    const kws = new Set<string>();
    gaps.filter((g) => g.status !== "done").forEach((g) => (g.search_keywords || []).forEach((k) => kws.add(k)));
    sorted.filter((s) => (delta(s) ?? 0) > 0).forEach((s) => kws.add(s.name));
    return [...kws].slice(0, 6);
  }, [gaps, sorted]);
  const verified = skills.filter((s) => s.verifiedLevel).length;
  const over = skills.filter((s) => (delta(s) ?? 0) > 0).length;
  const openGaps = gaps.filter((g) => g.status !== "done");
  const sumGapHours = (list: Gap[]) => {
    const seen = new Set<string>();
    let total = 0;
    for (const g of list) {
      if (!g.resources.length) {
        total += g.est_hours || 0;
        continue;
      }
      for (const r of g.resources) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        total += r.est_hours || 0;
      }
    }
    return Math.round(total * 10) / 10;
  };
  const openHours = useMemo(() => sumGapHours(openGaps), [openGaps]);
  const doneGaps = gaps.filter((g) => g.status === "done");
  const doneHours = useMemo(() => sumGapHours(doneGaps), [doneGaps]);
  const totalHours = Math.round((openHours + doneHours) * 10) / 10;
  const gapPct = gaps.length ? Math.round((doneGaps.length / gaps.length) * 100) : 0;
  const shownGaps = gaps.filter((g) => filter === "all" || (filter === "open" ? g.status !== "done" : g.status === "done"));
  const allLib = useMemo(() => [...custom, ...lib], [custom, lib]);
  const statLib = libBase.length ? libBase : lib;
  const biliZh = statLib.filter((r) => r.platform === "bilibili" && r.type === "video" && r.lang === "zh").length;
  const addedCount = allLib.filter((r) => inPlan.has(r.id)).length;

  const groups = useMemo(() => GROUPS.map((g) => ({
    ...g, n: statLib.filter((r) => r.platform === "bilibili" && r.type === "video" && r.skill_tags?.some((t) => g.tags.includes(t))).length,
  })).filter((g) => g.n > 0), [statLib]);

  const shownLib = useMemo(() => {
    let out = allLib;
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
    // 命中数与实际渲染分开：命中太多时先渲染一批，剩下的交给「加载更多」
    return { items: out.slice(0, libCap), total: out.length };
  }, [allLib, libPlatform, libLang, libGroup, libQ, libSort, hideAdded, inPlan, libCap]);

  const clearLibFilters = () => {
    setLibPlatform(""); setLibLang(""); setLibGroup(""); setLibQ(""); setHideAdded(false);
    setLibCap(LIB_RENDER_STEP);
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-ink">成长档案</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          记录每项技能「你以为的 vs 拷打实测的」差值，并把差值变成可执行的补课清单。课程以 B站中文精品课为主（英文经典保留），落差越大越优先补——补完再拷打，差值归零即为真实掌握。
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="card p-4"><div className="text-2xl font-semibold">{skills.length}</div><div className="mt-0.5 text-xs text-muted">技能总数</div></div>
        <div className="card p-4"><div className="text-2xl font-semibold text-accent">{verified}</div><div className="mt-0.5 text-xs text-muted">已实测</div></div>
        <div className="card p-4"><div className="text-2xl font-semibold text-seal">{over}</div><div className="mt-0.5 text-xs text-muted">存在高估</div></div>
        <div className="card p-4" title="多条缺口命中同一门课时按去重后净学时统计">
          <div className="text-2xl font-semibold text-warn">{openHours}h</div>
          <div className="mt-0.5 text-xs text-muted">待补课 {openGaps.length} 项（去重）</div>
        </div>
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
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 pl-10 text-[10.5px]">
                  <span className="text-muted">{s.lastVerifiedAt ? `最近实测 ${s.lastVerifiedAt}` : "尚未实测"}</span>
                  {(W[s.claimedLevel] ?? 0) > (W[s.verifiedLevel || ""] ?? 0) && (
                    <span className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setLibPlatform("");
                          setLibQ(s.name);
                          libSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                        }}
                        className="font-medium text-accent hover:underline"
                      >
                        去选课 ›
                      </button>
                      <Link to={`/p/${id}/grill?focus=${encodeURIComponent(s.name)}`} className="font-medium text-seal hover:underline">
                        拷打复测 ›
                      </Link>
                    </span>
                  )}
                </div>
              </div>
            ))}
            {skills.length === 0 && (
              <EmptyState
                compact
                title="还没有技能"
                desc="简历里写的技能会出现在这里，拷打之后给出实测等级与高估 / 低估差值。"
                action={{ label: "去简历工坊添加技能", to: `/p/${id}/resume` }}
              />
            )}
          </div>
        </div>

        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold tracking-tight">补课清单</h3>
            <Link to={`/p/${id}/grill`} className="btn-soft text-xs">再拷打验证 →</Link>
          </div>
          <div className="seg mt-3">
            {([
              ["all", `全部 (${gaps.length})`],
              ["open", `未完成 (${openGaps.length})`],
              ["done", `已完成 (${doneGaps.length})`],
            ] as const).map(([v, l]) => (
              <button key={v} onClick={() => setFilter(v)} className={`seg-item ${filter === v ? "active" : ""}`}>{l}</button>
            ))}
          </div>
          {gaps.length > 0 && (
            <div className="mt-3 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>补课进度 {doneGaps.length} / {gaps.length} 项（已学 {doneHours}h / 共 {totalHours}h）</span>
                <span className="font-mono font-semibold text-held">{gapPct}%</span>
              </div>
              <div className="track h-1.5"><div className="bg-held" style={{ width: `${gapPct}%` }} /></div>
            </div>
          )}
          <div className="mt-4 space-y-2.5">
            {shownGaps.map((g) => (
              <div key={g.id} className={`subcard p-3 ${g.status === "done" ? "opacity-60" : ""}`}>
                <div className="flex items-center gap-2">
                  <input type="checkbox" checked={g.status === "done"} onChange={() => toggle(g)} className="h-4 w-4 accent-held" aria-label={`标记 ${g.target} 补课完成`} />
                  <span className="id-badge">{g.target}</span>
                  <span className="tag">{!g.source_session_id ? "自主选课" : g.conclusion === "interview" ? "模拟面试" : "拷打实测"}</span>
                  <span className="ml-auto text-[11px] font-medium text-accent">{Math.round(g.est_hours * 10) / 10}h</span>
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
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span>库内暂无对应课，搜索关键词：{g.search_keywords.join("、")}</span>
                    {g.search_keywords.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDiscoverInitQ(g.search_keywords.slice(0, 2).join(" "));
                          setShowDiscover(true);
                          setShowForm(false);
                          setShowBatch(false);
                          window.setTimeout(() => libSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
                        }}
                        className="font-medium text-accent hover:underline"
                      >
                        去自动找课验真 ›
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
            {shownGaps.length === 0 && (
              filter === "done" ? (
                <p className="text-xs text-muted">还没有已完成的补课。</p>
              ) : (
                <EmptyState
                  compact
                  title="暂无缺口"
                  desc="去拷打室跑一局，答不上来的考点会自动变成补课清单；也可以在下方课程库里自主选课。"
                  action={{ label: "去拷打室跑一局", to: `/p/${id}/grill` }}
                />
              )
            )}
          </div>
        </div>
      </div>

      <div ref={libSectionRef} className="card overflow-hidden">
        <div className="border-b border-line/50 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold tracking-tight">精选课程库 · 自主选课</h3>
              <p className="mt-0.5 text-xs text-muted">
                B站中文精品课优先，BV 号逐个经 B站接口校验，标题 / UP主 / 集数 / 学时取自真实返回；库外只给搜索关键词，绝不编造链接。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="seg">
                {[{ id: "bilibili", label: "B站课程" }, { id: "github", label: "GitHub" }, { id: "docs", label: "文档" }, { id: "custom", label: "自定义" }, { id: "", label: "全部" }].map((p) => (
                  <button key={p.id} onClick={() => setLibPlatform(p.id)} className={`seg-item ${libPlatform === p.id ? "active" : ""}`}>{p.label}</button>
                ))}
              </div>
              <button onClick={() => { setShowDiscover((v) => !v); setShowForm(false); setShowBatch(false); }} className="btn-soft text-xs">
                {showDiscover ? "收起找课" : "🔍 自动找课"}
              </button>
              <button onClick={() => { setShowForm((v) => !v); setShowBatch(false); setShowDiscover(false); setEditing(null); }} className="btn-soft text-xs">
                {showForm ? "收起表单" : "＋ 添加自定义课程"}
              </button>
              <button onClick={() => { setShowBatch((v) => !v); setShowForm(false); setShowDiscover(false); }} className="btn-soft text-xs">
                {showBatch ? "收起批量导入" : "批量导入"}
              </button>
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
            <span className="ml-auto text-xs text-muted">
              {libLoading ? "加载中…" : `命中 ${shownLib.total} / ${libTotal} 门`} · 已加入 {addedCount} 门
            </span>
          </div>
        </div>
        {showDiscover && (
          <CourseDiscoverPanel
            initialQuery={discoverInitQ}
            suggestions={discoverSuggestions}
            onAdopted={async (target) => {
              if (target === "custom") setLibPlatform("custom");
              else if (libPlatform === "custom" || libPlatform === "bilibili") setLibPlatform("");
              await Promise.all([loadLib(libQ.trim()), loadCustom(), loadGaps()]);
            }}
            onClose={() => setShowDiscover(false)}
          />
        )}
        {showBatch && (
            <div className="border-b border-line/50 bg-bg/75 px-5 py-4">
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line/60 bg-surface/60 px-3 py-2 text-[11px]">
                <span className="shrink-0 font-medium text-ink">从 B 站公开收藏夹 / 合集一键拉取：</span>
                <input
                  value={colUrl}
                  onChange={(e) => setColUrl(e.target.value)}
                  placeholder="粘贴 B 站收藏夹链接（带 fid=）或合集视频链接（BV...）"
                  className="input min-w-0 flex-1"
                />
                <button
                  type="button"
                  disabled={colBusy || !colUrl.trim()}
                  onClick={async () => {
                    setColBusy(true);
                    try {
                      const res = await api.post<{ ok: boolean; reason?: string; collection_title?: string; items?: { url: string; title: string; duplicate?: boolean }[] }>(
                        "/custom-resources/inspect-collection",
                        { url: colUrl.trim() },
                      );
                      if (!res.ok) { toast(res.reason || "拉取失败", { tone: "warn" }); return; }
                      const lines = (res.items || []).filter((x) => !x.duplicate).map((x) => `${x.url} ${x.title}`);
                      if (!lines.length) { toast("该列表中的视频都已在库内", { tone: "info" }); return; }
                      setBatchText((prev) => [prev.trim(), ...lines].filter(Boolean).join("\n"));
                      toast(`已从「${res.collection_title || "合集"}」拉出 ${lines.length} 条新视频，点「开始导入」即可入库`, { tone: "ok" });
                    } catch (err) {
                      toast((err as Error).message, { tone: "warn" });
                    } finally {
                      setColBusy(false);
                    }
                  }}
                  className="btn-soft shrink-0 text-xs"
                >
                  {colBusy ? "拉取中…" : "一键解析合集"}
                </button>
              </div>
              <label className="block text-[11px] text-muted">
                每行一个课程链接；B 站链接会自动识别课程名 / 讲师 / 学时，其它链接请在链接后面写上课程名
                <textarea
                  value={batchText}
                  onChange={(e) => setBatchText(e.target.value)}
                  rows={4}
                  placeholder={"https://www.bilibili.com/video/BVxxxxxxxxxx\nhttps://www.bilibili.com/video/BVyyyyyyyyyy\nhttps://example.com/course 分布式系统公开课"}
                  className="input mt-1.5 w-full resize-y font-mono text-[11px]"
                />
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={submitBatch} disabled={batching} className="btn-primary text-xs">
                  {batching ? "导入中…" : "开始导入"}
                </button>
                <span className="text-[11px] text-muted">单次最多 50 条；已存在的链接会自动跳过。</span>
              </div>
              {batchResult && (
                <div className="subcard mt-3 p-3 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <b>导入结果</b>
                    <span className="text-held">成功 {batchResult.created} 门</span>
                    <span className="text-muted">跳过 {batchResult.skipped} 条</span>
                    <button type="button" onClick={() => setBatchResult(null)} className="ml-auto text-muted transition hover:text-ink">收起</button>
                  </div>
                  {batchResult.results.some((r) => r.status === "skipped") && (
                    <ul className="mt-2 space-y-1 text-muted">
                      {batchResult.results.filter((r) => r.status === "skipped").slice(0, 8).map((r, i) => (
                        <li key={`${r.url}-${i}`} className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-warn">跳过</span>
                          <span className="max-w-[22rem] truncate font-mono text-[10px]" title={r.url}>{r.url}</span>
                          <span>{r.reason}</span>
                          {r.retryable && (
                            <button
                              type="button"
                              onClick={() => fillFormFromSkipped(r.url)}
                              className="font-medium text-accent hover:underline"
                            >
                              手动填写
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
        )}
        {showForm && (
            <form ref={formRef} onSubmit={submitCustom} className="grid grid-cols-1 gap-3 border-b border-line/50 bg-bg/75 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-[11px] text-muted sm:col-span-2">
                课程名 *（至少 2 个字）
                <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="例如：RAG 实战 · 从零搭建企业知识库" className="input mt-1 w-full" required minLength={2} maxLength={120} />
              </label>
              <label className="text-[11px] text-muted sm:col-span-2">
                课程链接 *（http / https）
                <div className="mt-1 flex gap-2">
                  <input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })}
                    placeholder="https://www.bilibili.com/video/BV..." className="input w-full" required maxLength={500} />
                  <button type="button" onClick={inspectUrl} disabled={inspecting} className="btn-soft shrink-0 text-xs">
                    {inspecting ? "识别中…" : "识别"}
                  </button>
                </div>
              </label>
              <label className="text-[11px] text-muted">
                预计学时（小时）
                <input type="number" min="0.5" max="200" step="0.5" value={form.hours}
                  onChange={(e) => setForm({ ...form, hours: e.target.value })} className="input mt-1 w-full" />
              </label>
              <label className="text-[11px] text-muted">
                讲师 / 来源
                <input value={form.author} onChange={(e) => setForm({ ...form, author: e.target.value })}
                  placeholder="UP 主 / 机构 / 书名" className="input mt-1 w-full" maxLength={60} />
              </label>
              <label className="text-[11px] text-muted sm:col-span-2">
                技能标签（逗号分隔，最多 6 个）
                <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })}
                  list="custom-tag-options" placeholder="rag, vector-db, python" className="input mt-1 w-full" />
                <datalist id="custom-tag-options">
                  {tagOptions.map((t) => <option key={t} value={t} />)}
                </datalist>
              </label>
              <label className="text-[11px] text-muted sm:col-span-2">
                备注
                <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })}
                  placeholder="为什么补这门课 / 目标" className="input mt-1 w-full" maxLength={200} />
              </label>
              <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
                <button type="submit" disabled={saving} className="btn-primary text-xs">
                  {saving ? "保存中…" : editing ? "保存修改" : "保存到自定义课程"}
                </button>
                <button type="button" onClick={() => setShowForm(false)} className="btn-ghost text-xs">取消</button>
                <span className="text-[11px] text-muted">自定义课程与精选库分开存储，不会被精选库校验覆盖。</span>
              </div>
            </form>
        )}
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {shownLib.items.map((r) => {
            const added = inPlan.has(r.id);
            return (
              <div key={r.id} className="subcard card-hover flex flex-col p-3.5">
                <div className="flex items-center gap-1.5">
                  {!r.custom && <PlatformBadge r={r} />}
                  <LangBadge lang={r.lang} />
                  {r.custom ? (
                    <>
                      <span className="ml-auto rounded bg-accent/10 px-1.5 font-mono text-[10px] text-accent"
                        title="你自己添加的课程，不参与精选库校验">自建</span>
                      <button onClick={() => startEdit(r)} title="编辑自定义课程"
                        className="rounded-full px-1 text-xs text-muted transition hover:bg-accent/10 hover:text-accent">✎</button>
                      <button onClick={() => removeCustom(r)} title="删除自定义课程"
                        className="rounded-full px-1 text-xs text-muted transition hover:bg-seal/10 hover:text-seal">✕</button>
                    </>
                  ) : (
                    <span className="ml-auto rounded bg-held/10 px-1 font-mono text-[10px] text-held"
                      title={r.quality_tier === "A" ? "A 级精品：高播放量 / 口碑 UP主" : r.quality_tier === "B" ? "B 级：可用补充" : "C 级：搜索关键词兜底"}>
                      {r.quality_tier}
                    </span>
                  )}
                </div>
                <a href={r.url} target="_blank" rel="noreferrer"
                  className="mt-2 line-clamp-2 text-sm font-medium leading-snug hover:text-accent hover:underline">
                  {r.title}
                </a>
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="min-w-0 flex-1 truncate">{r.author || (r.custom ? "自建课程" : "精选资源")}</span>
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
                {r.note && <p className="mt-1.5 line-clamp-1 text-[11px] text-muted" title={r.note}>{r.note}</p>}
                <button onClick={() => addCourse(r)} disabled={added || adding === r.id}
                  className={`mt-3 w-full ${added ? "btn-ghost cursor-default text-held" : "btn-soft"}`}>
                  {added ? "✓ 已在补课清单" : adding === r.id ? "加入中…" : "＋ 加入补课清单"}
                </button>
              </div>
            );
          })}
          {shownLib.items.length === 0 && (
            <div className="col-span-full">
              <EmptyState
                title="没有匹配的课程"
                desc="当前的方向 / 语言 / 关键词 / 只看未加入 组合下没有命中任何课程，清掉筛选就能看到全部。"
                action={{ label: "清空筛选", onClick: clearLibFilters }}
              />
            </div>
          )}
          {shownLib.items.length > 0 && shownLib.total > shownLib.items.length && (
            <div className="col-span-full flex flex-col items-center gap-2 py-3">
              <span className="text-[11px] text-muted">
                命中 {shownLib.total} 门，已显示前 {shownLib.items.length} 门
              </span>
              <button onClick={() => setLibCap((n) => n + LIB_RENDER_STEP)} className="btn-soft text-xs">
                加载更多（还有 {shownLib.total - shownLib.items.length} 门）
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}