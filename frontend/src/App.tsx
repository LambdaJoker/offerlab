import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import LandingPage from "./pages/LandingPage";
import LoopStrip from "./components/LoopStrip";
import EmptyState from "./components/EmptyState";
import Overlays from "./components/Overlays";
import Logo from "./components/Logo";
import LlmModeBadge from "./components/LlmModeBadge";
import ProfileCard from "./components/ProfileCard";
import ProfileSwitcher from "./components/ProfileSwitcher";
import ResumeImportDialog from "./components/resume/ResumeImportDialog";
import SiteFooter from "./components/SiteFooter";
import { api } from "./lib/api";
import { isWebDemo } from "./lib/mode";
import type { Overview, Resume } from "./lib/types";
import { useProfileStore } from "./store/profile";
import { useNavStore } from "./store/nav";
import { ask, toast } from "./store/ui";

const PAGE_LOADERS = {
  resume: () => import("./pages/ResumeWorkshop"),
  grill: () => import("./pages/GrillRoom"),
  radar: () => import("./pages/RadarPage"),
  tracker: () => import("./pages/TrackerPage"),
  interview: () => import("./pages/InterviewPage"),
  growth: () => import("./pages/GrowthPage"),
  portfolio: () => import("./pages/PortfolioPage"),
  debrief: () => import("./pages/DebriefPage"),
  generate: () => import("./pages/GeneratePage"),
  ingest: () => import("./pages/IngestPage"),
  guide: () => import("./pages/GuidePage"),
  settings: () => import("./pages/SettingsPage"),
  about: () => import("./pages/AboutPage"),
};

// 悬停/聚焦时预取对应页面 chunk，避免第一次进入时的加载闪烁
function prefetch(key: string) {
  const load = (PAGE_LOADERS as Record<string, (() => Promise<unknown>) | undefined>)[key];
  if (load) void load();
}

const ResumeWorkshop = lazy(PAGE_LOADERS.resume);
const GrillRoom = lazy(PAGE_LOADERS.grill);
const RadarPage = lazy(PAGE_LOADERS.radar);
const TrackerPage = lazy(PAGE_LOADERS.tracker);
const InterviewPage = lazy(PAGE_LOADERS.interview);
const GrowthPage = lazy(PAGE_LOADERS.growth);
const PortfolioPage = lazy(PAGE_LOADERS.portfolio);
const DebriefPage = lazy(PAGE_LOADERS.debrief);
const GeneratePage = lazy(PAGE_LOADERS.generate);
const IngestPage = lazy(PAGE_LOADERS.ingest);
const GuidePage = lazy(PAGE_LOADERS.guide);
const SettingsPage = lazy(PAGE_LOADERS.settings);
const AboutPage = lazy(PAGE_LOADERS.about);

const MODULES = [
  { path: "resume", label: "简历", full: "简历工坊" },
  { path: "grill", label: "拷打", full: "简历拷打室" },
  { path: "radar", label: "雷达", full: "实习雷达" },
  { path: "tracker", label: "台账", full: "面试台账" },
  { path: "interview", label: "面试", full: "模拟面试" },
  { path: "growth", label: "成长", full: "成长档案" },
  { path: "portfolio", label: "作品集", full: "作品集顾问" },
  { path: "debrief", label: "复盘", full: "面试复盘" },
  { path: "generate", label: "文案", full: "文案生成" },
];

const LANDING_ANCHORS = [
  { id: "steps", label: "五步闭环" },
  { id: "gallery", label: "作战室" },
  { id: "modules", label: "九大模块" },
  { id: "demo", label: "现场试拷打" },
];

function NavBar() {
  const { pathname } = useLocation();
  const isLanding = pathname === "/";
  const pid = pathname.match(/^\/p\/([^/]+)/)?.[1];
  const module = pathname.match(/^\/p\/[^/]+\/([^/?]+)/)?.[1] || "resume";
  const setLast = useNavStore((s) => s.setLast);
  const last = useNavStore((s) => s.last);
  const profiles = useProfileStore((s) => s.profiles);
  const validLast = profiles.some((p) => p.id === last) ? last : (profiles[0]?.id || "");
  const mobileNavRef = useRef<HTMLElement>(null);
  useEffect(() => { if (pid) setLast(pid); }, [pid, setLast]);
  useEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav) return;
    const active = nav.querySelector<HTMLElement>(".nav-pill.active");
    active?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [module, pid]);
  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };
  const navPid = pid;
  const pills = navPid ? MODULES.map((m) => (
    <NavLink key={m.path} to={`/p/${navPid}/${m.path}`} title={m.full} aria-label={m.full}
      onMouseEnter={() => prefetch(m.path)} onFocus={() => prefetch(m.path)}
      className={({ isActive }) => `nav-pill ${isActive ? "active" : ""}`}>
      {m.label}
    </NavLink>
  )) : null;
  return (
    <header className={`glass-nav no-print fixed inset-x-0 top-0 z-50 ${isLanding ? "landing-nav" : ""}`}>
      <div className={`mx-auto flex h-12 items-center gap-1.5 px-3 sm:h-14 sm:gap-3 sm:px-6 ${isLanding ? "max-w-[min(1408px,95vw)]" : "max-w-7xl"}`}>
        <NavLink to="/" className="flex shrink-0 items-center gap-2">
          <Logo size={26} />
          <span className={`text-[15px] font-semibold tracking-tight ${navPid ? "hidden lg:inline" : "inline"}`}>OfferLab</span>
        </NavLink>
        {isWebDemo && (
          <span title="数据只存你的浏览器 · AI 为本地 mock 引擎 · JD 池为抓取快照"
            className={`hidden shrink-0 rounded-full border border-line/60 bg-bg px-2 py-0.5 text-[10px] font-medium text-muted ${isLanding ? "lg:inline-flex" : "sm:inline-flex"}`}>
            在线演示
          </span>
        )}
        {!isLanding && <LlmModeBadge />}
        {isLanding && (
          <>
            <span aria-hidden className="mx-1 hidden h-4 w-px shrink-0 bg-line/60 md:block" />
            <nav aria-label="首页导览" className="hidden items-center gap-0 md:flex lg:gap-0.5">
              {LANDING_ANCHORS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => scrollToSection(a.id)}
                  className="nav-pill cursor-pointer px-2 lg:px-3"
                >
                  {a.label}
                </button>
              ))}
            </nav>
          </>
        )}
        {pills && (
          <>
            <span aria-hidden className="mx-1 hidden h-4 w-px shrink-0 bg-line/60 lg:block" />
            <nav aria-label="模块导航"
              className="no-scrollbar hidden min-w-0 flex-1 items-center gap-0.5 overflow-x-auto lg:flex">
              {pills}
            </nav>
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          {navPid
            ? <ProfileSwitcher pid={navPid} module={module} />
            : <NavLink to="/hall" className={({ isActive }) => `nav-pill px-2.5 sm:px-3 ${isActive ? "active" : ""}`}>档案馆</NavLink>}
          <span aria-hidden className="hidden h-4 w-px shrink-0 bg-line/60 lg:block" />
          <NavLink to="/settings" onMouseEnter={() => prefetch("settings")} onFocus={() => prefetch("settings")}
            className={({ isActive }) => `nav-pill px-2 sm:px-3 ${isActive ? "active" : ""}`}>设置</NavLink>
          <NavLink to="/guide" onMouseEnter={() => prefetch("guide")} onFocus={() => prefetch("guide")}
            className={({ isActive }) => `nav-pill inline-flex px-2 sm:px-3 ${isActive ? "active" : ""}`}>指南</NavLink>
          {isLanding && (
            <Link to={validLast ? `/p/${validLast}/grill` : "/hall"}
              className="btn-primary ml-1 hidden h-8 px-3.5 text-xs sm:inline-flex">
              {validLast ? "进拷打室 →" : "开始使用 →"}
            </Link>
          )}
        </div>
      </div>
      {pills && (
        <div className="relative lg:hidden">
          <nav ref={mobileNavRef} aria-label="移动端模块导航"
            className="no-scrollbar mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto border-t border-line/40 px-3 py-1 pr-10 sm:px-6">
            {pills}
          </nav>
          <span aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-linear-to-l from-white/90 via-white/70 to-transparent" />
        </div>
      )}
    </header>
  );
}

function LibraryBand({ lib }: { lib: Overview["library"] }) {
  const items = [
    { v: lib.resources, unit: "条", label: "精选资源" },
    { v: lib.bili_zh, unit: "门", label: "B站精品课", tone: "text-bili" },
    { v: lib.questions, unit: "道", label: "面试题库" },
    { v: lib.projects, unit: "个", label: "作品预设" },
  ];
  return (
    <section className="card rise mt-7 flex flex-wrap items-center gap-x-5 gap-y-2.5 px-4 py-3.5" style={{ animationDelay: "260ms" }}>
      {items.map((it, idx) => (
        <div key={it.label} className="flex items-baseline gap-1.5">
          {idx > 0 && <span className="mr-3 hidden h-3.5 w-px self-center bg-line sm:inline-block" aria-hidden />}
          <span className={`text-[17px] font-bold tabular-nums tracking-tight ${it.tone || "text-ink"}`}>
            {it.v}<span className="ml-0.5 text-[11px] font-medium text-muted">{it.unit}</span>
          </span>
          <span className="text-[11px] font-medium text-muted">{it.label}</span>
        </div>
      ))}
      <span className="ml-auto text-[11px] leading-relaxed text-muted">BV 号逐条经 B站接口校验 · 库外缺口只给搜索关键词，不编造链接</span>
    </section>
  );
}

function Hall() {
  const { fetchProfiles, createProfile, deleteProfile } = useProfileStore();
  const navigate = useNavigate();
  const location = useLocation();
  const last = useNavStore((s) => s.last);
  const [ov, setOv] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [creating, setCreating] = useState(false);
  const [showImportCreate, setShowImportCreate] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setOv(await api.get<Overview>("/overview"));
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    fetchProfiles().then(() => {
      const nav = useNavStore.getState();
      const list = useProfileStore.getState().profiles;
      if (!nav.last && list.length) nav.setLast(list[0].id);
    });
    load();
  }, [fetchProfiles, load]);

  useEffect(() => {
    if (location.hash !== "#new") return;
    const el = document.getElementById("new-profile");
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => nameRef.current?.focus(), 350);
  }, [location.hash, ov]);

  const focus = ov?.profiles.find((p) => p.id === last) || ov?.profiles[0];

  const jump = (module: string) => {
    if (!focus) { toast("先新建一份求职档案", { tone: "warn" }); return; }
    navigate(`/p/${focus.id}/${module}`);
  };

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      const p = await createProfile(name.trim(), role.trim());
      setName(""); setRole("");
      toast(`已建档「${p.name}」，先去简历工坊填经历`, { tone: "ok" });
      await load();
      navigate(`/p/${p.id}/resume`);
    } catch (err) {
      toast(`建档失败：${(err as Error).message}`, { tone: "warn" });
    } finally { setCreating(false); }
  };

  const onCreateFromResume = async (parsed: Resume) => {
    const baseName = parsed.basics.name?.trim() || "我的档案";
    const targetRole = parsed.basics.label?.trim() || "";
    const profileName = targetRole && !baseName.includes(targetRole) ? `${baseName} · ${targetRole.slice(0, 14)}` : baseName;
    const p = await createProfile(profileName, targetRole);
    await api.post(`/profiles/${p.id}/resume/import`, {
      ...parsed,
      "x-meta": { ...parsed["x-meta"], profileId: p.id, updatedAt: new Date().toISOString() },
    });
    toast(`已根据简历创建档案「${p.name}」并自动填好内容`, { tone: "ok" });
    await load();
    navigate(`/p/${p.id}/resume`);
    return true;
  };

  const onDelete = async (id: string, pname: string) => {
    const ok = await ask({
      title: `销毁档案「${pname}」？`,
      body: "该档案的简历全部版本、拷打会话与报告、补课清单、JD、投递看板与面试台账都会一并删除，且无法撤销。建议先在简历工坊导出 JSON 备份。",
      confirmLabel: "销毁档案",
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteProfile(id);
      const nav = useNavStore.getState();
      if (nav.last === id) nav.setLast(useProfileStore.getState().profiles[0]?.id || "");
      toast(`已销毁「${pname}」`, { tone: "warn" });
      await load();
    } catch (err) {
      toast(`销毁失败：${(err as Error).message}`, { tone: "warn" });
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
      <section className="rise pb-7 pt-8 text-center sm:pb-8 sm:pt-11">
        <span className="inline-flex items-center gap-2 rounded-full border border-ink/10 bg-surface px-3.5 py-1 text-[11px] font-semibold tracking-wide text-muted shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <span className="h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_0_3px_rgba(0,113,227,0.14)]" />
          OfferLab · 本地优先工作台
        </span>
        <h1 className="hero-title mx-auto mt-5 max-w-4xl font-bold text-ink">
          你的简历，<span className="text-accent">AI 来审。</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-[16px] leading-relaxed text-muted sm:text-[17px]">
          拷打 → 补课 → 改简历 → 再拷打 → 投递 · 把“写过”练成实测的掌握
        </p>
        {focus && (
          <div className="mt-6 flex flex-col items-center gap-2">
            <button onClick={() => navigate(`/p/${focus.id}/${focus.next.module}`)}
              className="btn-primary group h-10 px-6 text-sm">
              继续 · {focus.next.label}
              <span className="transition-transform group-hover:translate-x-0.5" aria-hidden>→</span>
            </button>
            <span className="text-[11px] font-medium text-muted">当前档案 · {focus.name}</span>
          </div>
        )}
      </section>

      {failed && (
        <div className="card p-8 text-center">
          <p className="text-sm text-muted">{isWebDemo ? "演示数据加载失败，请刷新重试。" : "读不到后端数据。请确认后端已在 127.0.0.1:8000 启动。"}</p>
          <button onClick={load} className="btn-primary mt-4">重试</button>
        </div>
      )}

      {!ov && !failed && (
        <div className="space-y-4">
          <div className="card h-28 animate-pulse" />
          <div className="grid gap-4 md:grid-cols-2">
            {[0, 1].map((i) => <div key={i} className="card h-72 animate-pulse" />)}
          </div>
        </div>
      )}

      {ov && (
        <>
          <LoopStrip profiles={ov.profiles} activeModule={focus?.next.module || "grill"} onJump={jump} />

          <div className="mt-8 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-[22px] font-bold tracking-tight text-ink">档案馆</h2>
            </div>
            <span className="rounded-full border border-white/80 bg-white/75 px-3 py-1 text-[11px] font-medium text-muted backdrop-blur-md">{ov.profiles.length} 份档案 · 点卡片直达下一步</span>
          </div>

          {ov.profiles.length === 0 && (
            <EmptyState
              className="mt-4"
              title="还没有求职档案"
              desc="一份档案 = 一份简历 + 它的拷打记录、补课清单与投递台账。建好档先去简历工坊填经历。"
              action={{
                label: "填名称开始建档",
                onClick: () => {
                  document.getElementById("new-profile")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  window.setTimeout(() => nameRef.current?.focus(), 350);
                },
              }}
            />
          )}

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {ov.profiles.map((p, i) => (
              <ProfileCard key={p.id} p={p} index={i} onDelete={() => onDelete(p.id, p.name)} />
            ))}
          </div>

          <form id="new-profile" onSubmit={onCreate}
            className="card rise mt-4 flex flex-wrap items-end gap-3 p-5 sm:p-6" style={{ animationDelay: "220ms" }}>
            <div className="flex w-full flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-semibold tracking-tight">新建求职档案</h3>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">{isWebDemo ? "无登录、无账号，数据只存你的浏览器（localStorage），支持上传 PDF / Word / 图片 / JSON 一键建档。" : "无登录、无账号，数据只存本地 SQLite，支持上传 PDF / Word / 图片 / JSON 一键建档。"}</p>
              </div>
              <button type="button" onClick={() => setShowImportCreate(true)} className="btn-soft text-xs">
                📄 上传简历一键建档
              </button>
            </div>
            <label className="flex min-w-48 flex-1 flex-col gap-1.5">
              <span className="label">档案名称</span>
              <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} placeholder="如：张三 · AI 应用开发" className="input" />
            </label>
            <label className="flex min-w-48 flex-1 flex-col gap-1.5">
              <span className="label">目标岗位方向</span>
              <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="如：AI 应用开发工程师" className="input" />
            </label>
            <button type="submit" disabled={creating || !name.trim()} className="btn-primary h-[38px]">
              {creating ? "建档中…" : "+ 新建档案"}
            </button>
          </form>

          {showImportCreate && (
            <ResumeImportDialog
              title="上传简历一键建档（PDF / Word / 图片 / MD / JSON）"
              confirmLabel="创建档案并写入简历"
              onConfirm={onCreateFromResume}
              onClose={() => setShowImportCreate(false)}
            />
          )}

          <LibraryBand lib={ov.library} />
        </>
      )}
    </div>
  );
}

function ProfileMissing() {
  useEffect(() => { document.title = "档案不存在 · OfferLab"; }, []);
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center sm:py-28">
      <p className="text-5xl font-semibold tracking-tight text-accent/25" aria-hidden>404</p>
      <h1 className="mt-4 text-xl font-semibold tracking-tight">档案不存在</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">这份档案可能已被删除，或链接里的编号不完整。回档案馆重新进入即可。</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link to="/hall" className="btn-primary">回档案馆</Link>
        <Link to="/guide" className="btn-ghost">使用指南</Link>
      </div>
    </div>
  );
}

function ProfileLayout() {
  const { id } = useParams();
  const profiles = useProfileStore((s) => s.profiles);
  const loaded = useProfileStore((s) => s.loaded);
  const fetchProfiles = useProfileStore((s) => s.fetchProfiles);
  useEffect(() => { if (!loaded) fetchProfiles().catch(() => {}); }, [loaded, fetchProfiles]);
  if (!loaded) return <PageFallback />;
  if (!profiles.some((p) => p.id === id)) return <ProfileMissing />;
  return (
    <div className="page-pad mx-auto max-w-7xl px-3 sm:px-6">
      <Routes>
        <Route index element={<Navigate to="resume" replace />} />
        <Route path="resume" element={<ResumeWorkshop />} />
        <Route path="grill" element={<GrillRoom />} />
        <Route path="radar" element={<RadarPage />} />
        <Route path="tracker" element={<TrackerPage />} />
        <Route path="interview" element={<InterviewPage />} />
        <Route path="growth" element={<GrowthPage />} />
        <Route path="portfolio" element={<PortfolioPage />} />
        <Route path="debrief" element={<DebriefPage />} />
        <Route path="generate" element={<GeneratePage />} />
        <Route path="ingest" element={<IngestPage />} />
        <Route path="*" element={<Navigate to="resume" replace />} />
      </Routes>
    </div>
  );
}

const STATIC_TITLES: Record<string, string> = {
  "/hall": "档案馆",
  "/guide": "使用指南",
  "/settings": "设置",
  "/about": "原创声明",
};

function titleFor(pathname: string): string {
  if (pathname === "/") return "";
  if (pathname === "/roadmap") return "使用指南";
  const mod = pathname.match(/^\/p\/[^/]+\/([^/?#]+)/)?.[1];
  if (mod) return MODULES.find((m) => m.path === mod)?.full || "";
  if (/^\/p\/[^/]+\/?$/.test(pathname)) return "简历工坊";
  return STATIC_TITLES[pathname.replace(/\/+$/, "")] || "页面不存在";
}

function usePageTitle(pathname: string) {
  useEffect(() => {
    const label = titleFor(pathname);
    document.title = label ? `${label} · OfferLab` : "OfferLab · AI 求职兵工厂";
  }, [pathname]);
}

function PageFallback() {
  return (
    <div role="status" aria-live="polite" className="mx-auto flex max-w-3xl items-center justify-center gap-2 px-4 py-24 text-sm text-muted">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent/25 border-t-accent" aria-hidden />
      加载中…
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center sm:py-28">
      <p className="text-5xl font-semibold tracking-tight text-accent/25" aria-hidden>404</p>
      <h1 className="mt-4 text-xl font-semibold tracking-tight">这个页面不存在</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">链接可能过期或拼写有误。回档案馆继续，或先看看使用指南。</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link to="/hall" className="btn-primary">去档案馆</Link>
        <Link to="/guide" className="btn-ghost">使用指南</Link>
      </div>
    </div>
  );
}

export default function App() {
  const fetchProfiles = useProfileStore((s) => s.fetchProfiles);
  const { pathname, hash } = useLocation();
  const inProfile = pathname.startsWith("/p/");
  const isLanding = pathname === "/";
  usePageTitle(pathname);
  useEffect(() => { fetchProfiles(); }, [fetchProfiles]);
  useEffect(() => {
    // 首页是长页面，路由切换后回到顶部；带 hash 的链接交给页面内定位
    if (hash) return;
    const html = document.documentElement;
    const previous = html.style.scrollBehavior;
    html.style.scrollBehavior = "auto";
    window.scrollTo(0, 0);
    html.style.scrollBehavior = previous;
  }, [pathname, hash]);
  return (
    <div className="flex min-h-screen w-full min-w-0 flex-col overflow-x-clip">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white">
        跳到主要内容
      </a>
      <NavBar />
      <main id="main" tabIndex={-1} className={`w-full min-w-0 flex-1 outline-none ${
        isLanding ? "pt-0" : inProfile ? "pt-[5.5rem] sm:pt-[6rem] lg:pt-14" : "pt-12 sm:pt-14"
      }`}>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/hall" element={<Hall />} />
            <Route path="/guide" element={<GuidePage />} />
            <Route path="/roadmap" element={<Navigate to="/guide" replace />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/p/:id/*" element={<ProfileLayout />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      {!isLanding && <SiteFooter />}
      <Overlays />
    </div>
  );
}