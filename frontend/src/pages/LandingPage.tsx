import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Link } from "react-router-dom";
import Logo from "../components/Logo";
import { useNavStore } from "../store/nav";
import { useProfileStore } from "../store/profile";
import "./landing.css";

const STEPS = [
  {
    zh: "拷打",
    en: "INTERROGATION",
    desc: "三 Agent 逐条审讯。答不上来的，当场击穿。",
    tags: ["HR 初筛", "技术面", "压力面"],
    meta: "3 Agents · 逐条审讯",
  },
  {
    zh: "补课",
    en: "LEARNING",
    desc: "缺口只从精选库出。B 站精品课，学时与链接都是真的。",
    tags: ["146 门课程", "真实学时", "0 条编造"],
    meta: "零幻觉资源库",
  },
  {
    zh: "改简历",
    en: "REWRITE",
    desc: "把吹过的牛降级，把真做过的写实。一键回写。",
    tags: ["逐条采纳", "版本回滚", "纸面同步"],
    meta: "击穿明细 → 简历正文",
  },
  {
    zh: "复测",
    en: "RETEST",
    desc: "再拷打一次，看防线有没有真的回升。",
    tags: ["四段防线", "击穿明细", "可解释"],
    meta: "守住 / 存疑 / 击穿 / 未问到",
  },
  {
    zh: "投递",
    en: "DELIVERY",
    desc: "JD 双匹配分、投递看板、面试台账，一路跟到 Offer。",
    tags: ["自评 vs 实测", "看板流转", "面试台账"],
    meta: "闭环最后一步",
  },
];

const SHOTS = [
  {
    key: "hall",
    src: "/showcase/shot-hall.png",
    width: 2880,
    height: 1600,
    title: "档案馆 · 作战室",
    note: "每份档案的唯一下一步",
    path: "offerlab / hall",
    alt: "OfferLab 档案馆界面：闭环进度与档案卡片",
  },
  {
    key: "resume",
    src: "/showcase/shot-resume.png",
    width: 2880,
    height: 1600,
    title: "简历工坊",
    note: "结构化编辑，导出 PDF / JSON",
    path: "offerlab / resume",
    alt: "OfferLab 简历工坊界面：结构化简历编辑与导出",
  },
  {
    key: "grill",
    src: "/showcase/shot-grill.png",
    width: 2880,
    height: 1600,
    title: "简历拷打室",
    note: "逐条击穿明细与一键采纳",
    path: "offerlab / grill",
    alt: "OfferLab 简历拷打室界面：拷打结果报告与防线明细",
  },
  {
    key: "growth",
    src: "/showcase/shot-growth.png",
    width: 2880,
    height: 1600,
    title: "成长档案",
    note: "自评 vs 实测能力图谱",
    path: "offerlab / growth",
    alt: "OfferLab 成长档案界面：能力图谱与补课清单",
  },
];

const STATS = [
  { value: 3, unit: "个", label: "Agent 协作", sub: "面试官 / 评估员 / 报告员" },
  { value: 146, unit: "门", label: "B 站精品课", sub: "BV 号逐条校验" },
  { value: 271, unit: "条", label: "精选资源", sub: "零幻觉补课库" },
  { value: 0, unit: "条", label: "编造链接", sub: "库外缺口只给关键词" },
];

/** 首屏简历上可点击的三条：AI 面试官会针对每一句追问 */
const LINES = [
  {
    id: "qps",
    text: "主导 · 峰值 QPS 12 万",
    q: "这个项目你主导？峰值 QPS 多少？",
    a: "呃……大概几万吧，没压测过。",
    verdict: "击穿",
    note: "无法量化 · 防线 -1",
    bars: 3,
    tone: "bad",
  },
  {
    id: "rag",
    text: "RAG 召回率提升 40%",
    q: "召回率怎么算的？评测集多大？",
    a: "……用自己写的 50 条测试集。",
    verdict: "存疑",
    note: "样本过小 · 待补测",
    bars: 3,
    tone: "warn",
  },
  {
    id: "agent",
    text: "多 Agent 编排 · 独立落地",
    q: "几个 Agent？失败怎么兜底？",
    a: "三个，超时重试两次后人工接管。",
    verdict: "守住",
    note: "可量化 · 有兜底",
    bars: 4,
    tone: "good",
  },
];

/** 真实拷打演示的三组问答 */
const DEMOS = [
  {
    id: "qps",
    q: "你说这个项目是你主导的，峰值 QPS 多少？",
    a: "呃……大概几万吧，没具体压测过。",
    verdict: "击穿",
    note: "无法量化 · 防线 -1",
    next: "下一问：数据从哪来？怎么压测？瓶颈在哪？",
    bars: 3,
    tone: "bad",
  },
  {
    id: "recall",
    q: "召回率提升 40% 是怎么算的？评测集多大？",
    a: "……用自己写的 50 条测试集。",
    verdict: "存疑",
    note: "样本过小 · 待补测",
    next: "下一问：为什么不用线上日志？指标怎么埋？",
    bars: 3,
    tone: "warn",
  },
  {
    id: "agent",
    q: "三个 Agent 怎么协作？失败怎么兜底？",
    a: "规划、执行、校验三段；超时重试两次后人工接管。",
    verdict: "守住",
    note: "可量化 · 有兜底",
    next: "下一问：人工接管的比例是多少？",
    bars: 4,
    tone: "good",
  },
];

const MODULES_TICKER = [
  "简历工坊",
  "拷打室",
  "补课雷达",
  "成长档案",
  "投递看板",
  "面试台账",
  "复盘",
  "档案馆",
  "使用指南",
];

/** 九大模块：文案与「使用指南」页保持一致，避免两处说法不同 */
const MODULES = [
  { key: "resume", label: "简历工坊", en: "RESUME", desc: "结构化编辑每段经历，支持一寸照、自定义纸张与模块，导出 PDF / JSON。" },
  { key: "grill", label: "简历拷打室", en: "INTERROGATION", desc: "AI 面试官按简历条目逐条追问，按怀疑度与考点结算守住、击穿与存疑。" },
  { key: "radar", label: "实习雷达", en: "JD RADAR", desc: "JD 粘贴或快照入库，双匹配分对照「自评 vs 实测」，一键收进投递看板。" },
  { key: "tracker", label: "面试台账", en: "TRACKER", desc: "一家公司一行，记录走到第几面、每轮结果与备注，支持 CSV 导出。" },
  { key: "interview", label: "模拟面试", en: "MOCK INTERVIEW", desc: "自我介绍 → 项目深挖 → 技术基础 → 场景题 → 反问，答不实会被继续追问。" },
  { key: "growth", label: "成长档案", en: "GROWTH", desc: "自评与实测差值图谱，按落差排序的补课清单，课程以 B站中文精品课为主。" },
  { key: "portfolio", label: "作品集顾问", en: "PORTFOLIO", desc: "按实测缺口或目标 JD 推荐能补洞的项目，附验收口径与精选教程。" },
  { key: "debrief", label: "面试复盘", en: "DEBRIEF", desc: "录入真实面试被问倒的题，自动匹配精选库补课；库外只给搜索关键词。" },
  { key: "generate", label: "文案生成", en: "COPYWRITING", desc: "基于简历 + JD 生成自我介绍 / 求职信，STAR 结构 + 量化，只引用简历素材。" },
];

/** 首页一屏一个模块：用于右侧指示点与键盘切换 */
const SECTIONS = [
  { id: "hero", label: "首屏" },
  { id: "steps", label: "五步闭环" },
  { id: "gallery", label: "作战室" },
  { id: "modules", label: "九大模块" },
  { id: "demo", label: "真实拷打" },
  { id: "stats", label: "数据边界" },
  { id: "manifesto", label: "我们的原则" },
  { id: "final", label: "开始" },
];

/** 截图自动轮播间隔；进度条与切换都由同一个 rAF 时钟驱动，暂停后从原进度继续 */
const SHOT_INTERVAL = 6500;

function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (!items.length) return;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !("IntersectionObserver" in window)
    ) {
      items.forEach((item) => { item.dataset.revealed = "true"; });
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          (entry.target as HTMLElement).dataset.revealed = "true";
          io.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
    );
    items.forEach((item) => io.observe(item));
    return () => io.disconnect();
  }, []);
  return ref;
}

function Counter({ to }: { to: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || to === 0) {
      setValue(to);
      return;
    }
    let raf = 0;
    let started = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        io.disconnect();
        const step = (now: number) => {
          if (!started) started = now;
          const progress = Math.min(1, (now - started) / 1300);
          const eased = 1 - Math.pow(1 - progress, 3);
          setValue(Math.round(to * eased));
          if (progress < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to]);

  return (
    <span ref={ref} className="tabular-nums">
      {value.toLocaleString("zh-CN")}
    </span>
  );
}

export default function LandingPage() {
  const pageRef = useReveal();
  const tiltRef = useRef<HTMLDivElement>(null);
  const demoRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const profiles = useProfileStore((s) => s.profiles);
  const lastId = useNavStore((s) => s.last);

  const [activeStep, setActiveStep] = useState(0);
  const [demoRun, setDemoRun] = useState(0);
  const [demoIndex, setDemoIndex] = useState(0);
  const [lineIndex, setLineIndex] = useState(0);
  const [linePinned, setLinePinned] = useState(false);
  const [shotIndex, setShotIndex] = useState(0);
  const [shotPaused, setShotPaused] = useState(false);
  const shotElapsedRef = useRef(0);
  const [galleryLive, setGalleryLive] = useState(false);
  const galleryRef = useRef<HTMLDivElement>(null);
  const [activeSection, setActiveSection] = useState(0);
  const activeSectionRef = useRef(0);

  useEffect(() => {
    document.body.dataset.landing = "1";
    document.documentElement.style.backgroundColor = "#fbfbfd";
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const previous = meta?.getAttribute("content") ?? null;
    meta?.setAttribute("content", "#fbfbfd");
    return () => {
      delete document.body.dataset.landing;
      document.documentElement.style.backgroundColor = "";
      if (meta && previous !== null) meta.setAttribute("content", previous);
    };
  }, []);

  // 首屏简历三条自动轮播；用户点过之后停止自动切换，把控制权交给用户
  useEffect(() => {
    if (linePinned) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setLineIndex((value) => (value + 1) % LINES.length);
    }, 4600);
    return () => window.clearInterval(timer);
  }, [linePinned]);

  // 拷打演示自动切到下一组问答
  useEffect(() => {
    if (demoRun === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setDemoIndex((value) => (value + 1) % DEMOS.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [demoRun]);

  // 截图区进入视口才开始自动轮播，离开即停；鼠标悬停时暂停
  useEffect(() => {
    const el = galleryRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => { setGalleryLive(entries.some((entry) => entry.isIntersecting)); },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!galleryLive || shotPaused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // 进度条与切换共用这一个时钟：setInterval 与 CSS 动画各走各的时间时，
    // 悬停暂停再恢复会让进度条停在半路、切换却从头计时。
    let raf = 0;
    let last = 0;
    const step = (now: number) => {
      if (!last) last = now;
      shotElapsedRef.current += now - last;
      last = now;
      const ratio = Math.min(1, shotElapsedRef.current / SHOT_INTERVAL);
      galleryRef.current
        ?.querySelector<HTMLElement>(".shot-tab.on")
        ?.style.setProperty("--shot-progress", ratio.toFixed(4));
      if (shotElapsedRef.current >= SHOT_INTERVAL) {
        shotElapsedRef.current = 0;
        setShotIndex((value) => (value + 1) % SHOTS.length);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); };
  }, [galleryLive, shotPaused]);

  // 手动点标签：从头计时，避免点完立刻又被自动切换带走
  const pickShot = (index: number) => {
    shotElapsedRef.current = 0;
    setShotIndex(index);
    // 悬停暂停时 rAF 不在跑，新标签会沿用上次激活留下的旧进度，这里先手动归零
    galleryRef.current?.querySelectorAll<HTMLElement>(".shot-tab")[index]
      ?.style.setProperty("--shot-progress", "0");
  };

  // 轮播前把其余截图预热，避免自动切换时闪白
  useEffect(() => {
    if (!galleryLive) return;
    SHOTS.forEach((item) => {
      const img = new Image();
      img.src = item.src;
    });
  }, [galleryLive]);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${progress})`;
      const hero = pageRef.current?.querySelector<HTMLElement>(".lp-hero");
      if (hero) hero.style.setProperty("--hero-scroll", String(Math.min(window.scrollY, 1000)));
      let current = 0;
      SECTIONS.forEach((section, index) => {
        const el = document.getElementById(section.id);
        if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.45) current = index;
      });
      if (current !== activeSectionRef.current) {
        activeSectionRef.current = current;
        setActiveSection(current);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    const root = pageRef.current;
    if (!root) return;
    const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-step]"));
    if (!rows.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const index = Number(entry.target.getAttribute("data-step"));
          if (!Number.isNaN(index)) setActiveStep(index);
        });
      },
      { rootMargin: "-42% 0px -48% 0px", threshold: 0 },
    );
    rows.forEach((row) => io.observe(row));
    return () => io.disconnect();
  }, [pageRef]);

  useEffect(() => {
    const el = demoRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDemoRun(1);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setDemoRun((value) => (value === 0 ? 1 : value));
        io.disconnect();
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const onHeroMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse") return;
    const card = tiltRef.current;
    if (!card) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    card.style.transform = `rotateY(${x * 12 - 8}deg) rotateX(${-y * 10 + 5}deg) rotateZ(1.4deg)`;
    event.currentTarget.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty("--my", `${event.clientY - rect.top}px`);
  };

  const onHeroLeave = (event: ReactPointerEvent<HTMLElement>) => {
    if (tiltRef.current) tiltRef.current.style.transform = "";
    event.currentTarget.style.setProperty("--mx", "66%");
    event.currentTarget.style.setProperty("--my", "38%");
  };

  const onRootMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    const target = (event.target as HTMLElement).closest<HTMLElement>(".spot");
    if (!target) return;
    const rect = target.getBoundingClientRect();
    target.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    target.style.setProperty("--my", `${event.clientY - rect.top}px`);
  };

  const focusProfile = profiles.find((profile) => profile.id === lastId) || profiles[0];
  const primaryTo = focusProfile ? `/p/${focusProfile.id}/resume` : "/hall#new";
  const line = LINES[lineIndex];
  const demo = DEMOS[demoIndex];
  const shot = SHOTS[shotIndex];
  const pickLine = (index: number) => {
    setLineIndex(index);
    setLinePinned(true);
  };
  const moduleTo = (key: string) => (focusProfile ? `/p/${focusProfile.id}/${key}` : "/hall#new");

  const goSection = (index: number) => {
    const el = document.getElementById(SECTIONS[index].id);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: el.getBoundingClientRect().top + window.scrollY,
      behavior: reduce ? "auto" : "smooth",
    });
  };

  // 方向键整屏切换模块
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const next = event.key === "ArrowDown"
        ? Math.min(SECTIONS.length - 1, activeSectionRef.current + 1)
        : Math.max(0, activeSectionRef.current - 1);
      goSection(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div ref={pageRef} className="landing" onPointerMove={onRootMove}>
      <div className="lp-progress" aria-hidden>
        <span ref={progressRef} />
      </div>

      <nav className="lp-dots" aria-label="首页模块导航">
        {SECTIONS.map((section, index) => (
          <button
            key={section.id}
            type="button"
            data-label={section.label}
            aria-label={section.label}
            aria-current={index === activeSection ? "true" : undefined}
            className={index === activeSection ? "on" : ""}
            onClick={() => goSection(index)}
          />
        ))}
      </nav>

      <section className="lp-hero" id="hero" onPointerMove={onHeroMove} onPointerLeave={onHeroLeave}>
        <span className="lp-grid" aria-hidden />
        <span className="lp-spot" aria-hidden />
        <span className="lp-beam" aria-hidden />
        <span className="lp-grain" aria-hidden />
        <span className="lp-watermark" aria-hidden>问</span>

        <div className="lp-hero-inner">
          <div className="lp-copy">
            <p className="lp-kicker">
              <span className="kicker-rule" aria-hidden />
              OfferLab · AI 求职兵工厂
            </p>
            <h1 className="lp-title">
              <span className="title-line" style={{ "--d": "120ms" } as CSSProperties}>
                <span>让每一句简历，</span>
              </span>
              <span className="title-line" style={{ "--d": "240ms" } as CSSProperties}>
                <span>都经得起</span>
              </span>
              <span className="title-line" style={{ "--d": "360ms" } as CSSProperties}>
                <span><em>追问</em><i>。</i></span>
              </span>
            </h1>
            <p className="lp-sub">
              <span>AI 面试官逐条拷打你的简历，<br className="sm:hidden" />把答不上来的条目击穿、定位到考点；</span>
              <span>再从零幻觉精选库补课，改写后复测，<br className="sm:hidden" />直到防线真的回升。</span>
            </p>
            <div className="lp-actions">
              <Link to={primaryTo} className="lp-cta">
                {focusProfile ? "继续上次进度" : "开始使用"}
                <span aria-hidden>→</span>
              </Link>
              <Link to="/hall" className="lp-ghost">进入档案馆</Link>
            </div>
            <p className="lp-note">
              {focusProfile ? `当前档案 · ${focusProfile.name}` : "无需登录 · 数据只存本地 / 浏览器"}
            </p>
            <div className="lp-inline-stats">
              <span><b>3</b> Agent 协作</span>
              <span><b>146</b> 门 B 站精品课</span>
              <span><b>271</b> 条精选资源</span>
              <span><b className="is-red">0</b> 条编造链接</span>
            </div>
          </div>

          <div className="lp-visual">
            <div className="visual-parallax">
              <div className="visual-float">
                <div className="visual-tilt" ref={tiltRef}>
                  <div className="resume-sheet">
                    <span className="sheet-scan" aria-hidden />
                    <span className="paper-texture" aria-hidden />
                    <div className="sheet-head">
                      <div>
                        <b>张 三</b>
                        <span>AI 应用开发工程师</span>
                      </div>
                      <span className="sheet-photo" aria-hidden>照</span>
                    </div>
                    <span className="sheet-rule" aria-hidden />
                    <div className="sheet-sec">
                      <span>项目经历 · 点击任意一行</span>
                      {LINES.map((item, index) => (
                        <button
                          key={item.id}
                          type="button"
                          className={`sheet-item${index === lineIndex ? " on" : ""}`}
                          data-tone={item.tone}
                          aria-pressed={index === lineIndex}
                          onClick={() => pickLine(index)}
                        >
                          <b>{item.text}</b>
                          <i aria-hidden>{item.verdict}</i>
                        </button>
                      ))}
                    </div>
                    <div className="sheet-sec">
                      <span>技能</span>
                      <p>
                        <i>Python</i>
                        <i>React</i>
                        <i>K8s · 熟练</i>
                      </p>
                    </div>
                    <span className="scanline" aria-hidden />
                    <span className="sheet-pin"><i />3 条待追问</span>
                  </div>
                </div>

                <div className="float-q" key={line.id}>
                  <span className="q-stamp" data-tone={line.tone}>{line.verdict}</span>
                  <span className="q-who"><i /> AI 面试官</span>
                  <p className="q-text">{line.q}</p>
                  <p className="q-a"><span>我</span>{line.a}</p>
                  <div className="q-foot">
                    <span>防线</span>
                    <span className="q-bars">
                      {[0, 1, 2, 3].map((bar) => (
                        <i key={bar} className={bar < line.bars ? "" : "off"} />
                      ))}
                    </span>
                    <b>{line.bars} / 4</b>
                  </div>
                </div>

                <p className="visual-caption">点击简历上的任意一行，看 AI 怎么追问</p>
              </div>
            </div>
          </div>
        </div>

        <div className="lp-scroll" aria-hidden>
          <span>向下滚动</span>
          <i />
        </div>

        <div className="lp-ticker" aria-hidden>
          <span className="ticker-label">09 MODULES</span>
          <div className="ticker-track">
            {[...MODULES_TICKER, ...MODULES_TICKER].map((name, index) => (
              <span key={`${name}-${index}`}>{name}<i>◆</i></span>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section steps-section" id="steps">
        <div className="lp-container">
          <div className="lp-label" data-reveal>
            <span aria-hidden />
            01 / HOW IT WORKS · 五步闭环
          </div>
          <div className="lp-head">
            <h2 className="lp-h2" data-reveal>
              一套闭环，<br />把水分挤干。
            </h2>
            <p className="lp-lead" data-reveal style={{ "--d": "120ms" } as CSSProperties}>
              每一步都有可解释的数据：击穿了几条、缺口多少学时、防线从几条回升到几条。
            </p>
          </div>

          <div className="steps-grid">
            <aside className="step-rail" aria-hidden>
              <div className="rail-count">
                <b>{String(activeStep + 1).padStart(2, "0")}</b>
                <span>/ 05</span>
              </div>
              <div className="rail-list">
                {STEPS.map((step, index) => (
                  <span key={step.en} className={index === activeStep ? "on" : ""}>
                    <i />
                    {step.zh}
                  </span>
                ))}
              </div>
              <div className="rail-line">
                <span style={{ height: `${((activeStep + 1) / STEPS.length) * 100}%` }} />
              </div>
            </aside>

            <div className="step-list">
              {STEPS.map((step, index) => (
                <article
                  key={step.en}
                  className={`step-row ${index === activeStep ? "is-active" : ""}`}
                  data-step={index}
                  data-reveal
                  style={{ "--d": `${index * 60}ms` } as CSSProperties}
                >
                  <span className="step-index" aria-hidden>{String(index + 1).padStart(2, "0")}</span>
                  <div className="step-body">
                    <p className="step-meta">STEP {String(index + 1).padStart(2, "0")} · {step.en}</p>
                    <h3 className="step-title">{step.zh}</h3>
                    <p className="step-desc">{step.desc}</p>
                    <div className="step-tags">
                      {step.tags.map((tag) => <span key={tag}>{tag}</span>)}
                    </div>
                  </div>
                  <span className="step-side">{step.meta}</span>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section gallery-section" id="gallery">
        <div className="lp-container">
          <div className="lp-label" data-reveal>
            <span aria-hidden />
            02 / PRODUCT · 作战室
          </div>
          <div className="lp-head">
            <h2 className="lp-h2" data-reveal>
              每一屏，<br />都有下一步。
            </h2>
            <p className="lp-lead" data-reveal style={{ "--d": "120ms" } as CSSProperties}>
              档案馆不是一张空列表，而是全局闭环进度 + 每份档案的唯一下一步。
            </p>
          </div>

          <div
            className={`gallery-body${galleryLive ? " is-auto" : ""}`}
            ref={galleryRef}
            onPointerEnter={(event) => { if (event.pointerType === "mouse") setShotPaused(true); }}
            onPointerLeave={(event) => { if (event.pointerType === "mouse") setShotPaused(false); }}
          >
            <div className="shots-tabs" role="tablist" aria-label="产品截图">
              {SHOTS.map((item, index) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={index === shotIndex}
                  className={`shot-tab spot${index === shotIndex ? " on" : ""}`}
                  onClick={() => pickShot(index)}
                >
                  <span className="spot-glow" aria-hidden />
                  <span className="shot-tab-index">{String(index + 1).padStart(2, "0")}</span>
                  <span className="shot-tab-text">
                    <b>{item.title}</b>
                    <i>{item.note}</i>
                  </span>
                </button>
              ))}
            </div>

            <figure className="shot-stage" key={shot.key}>
              <div className="shot-frame">
                <div className="shot-bar">
                  <span className="shot-dots"><i /><i /><i /></span>
                  <span className="shot-path">{shot.path}</span>
                  <span className="shot-live">LIVE</span>
                </div>
                <div className="shot-view">
                  <img
                    src={shot.src}
                    width={shot.width}
                    height={shot.height}
                    alt={shot.alt}
                    decoding="async"
                  />
                </div>
              </div>
            </figure>
          </div>
        </div>
      </section>

      <section className="lp-section modules-section" id="modules">
        <div className="lp-container">
          <div className="lp-label" data-reveal>
            <span aria-hidden />
            03 / MODULES · 九大模块
          </div>
          <div className="lp-head">
            <h2 className="lp-h2" data-reveal>
              九个模块，<br />一条闭环。
            </h2>
            <p className="lp-lead" data-reveal style={{ "--d": "120ms" } as CSSProperties}>
              从写简历到拿 Offer，每一步都有对应模块接手；数据留在本地，不用在几个工具之间来回切。
            </p>
          </div>

          <div className="modules-grid">
            {MODULES.map((module, index) => (
              <Link
                key={module.key}
                to={moduleTo(module.key)}
                className="module-card spot"
                data-reveal
                style={{ "--d": `${index * 45}ms` } as CSSProperties}
              >
                <span className="spot-glow" aria-hidden />
                <span className="module-index">{String(index + 1).padStart(2, "0")}</span>
                <b>{module.label}</b>
                <em>{module.en}</em>
                <p>{module.desc}</p>
                <span className="module-go" aria-hidden>进入 →</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section demo-section" id="demo">
        <div className="lp-container demo-grid">
          <div className="demo-copy" data-reveal>
            <div className="lp-label">
              <span aria-hidden />
              04 / LIVE DEMO · 真实拷打
            </div>
            <h2 className="lp-h2">答不上来，<br />就是击穿。</h2>
            <p className="lp-lead">
              面试官只问简历上写过的东西。写「主导」，就追问峰值；
              写「高并发」，就追问压测。答不上来，就是击穿。
            </p>
            <ul className="demo-points">
              <li><b>内心 OS</b><span>前端看得到戏剧化心理活动，考点只存服务端。</span></li>
              <li><b>四段防线</b><span>守住 / 存疑 / 击穿 / 未问到，不虚报。</span></li>
              <li><b>结案即行动</b><span>每条击穿给到考点级明细，一键回写简历。</span></li>
            </ul>
          </div>

          <div className="demo-card" ref={demoRef} data-reveal>
            <div className="demo-top">
              <span className="demo-live"><i /> 实时演示</span>
              <span className="demo-dots" role="tablist" aria-label="切换演示问答">
                {DEMOS.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={index === demoIndex}
                    aria-label={`第 ${index + 1} 组问答`}
                    className={index === demoIndex ? "on" : ""}
                    onClick={() => setDemoIndex(index)}
                  />
                ))}
              </span>
              <button type="button" className="demo-replay" onClick={() => setDemoRun((value) => value + 1)}>
                ↻ 重播
              </button>
            </div>
            <div className={`demo-stage ${demoRun > 0 ? "is-run" : ""}`} key={`${demoIndex}-${demoRun}`}>
              <div className="demo-line demo-q">
                <span className="demo-who">AI 面试官</span>
                <p>{demo.q}</p>
              </div>
              <div className="demo-line demo-a">
                <span className="demo-who">你</span>
                <p>{demo.a}</p>
              </div>
              <span className="demo-stamp" data-tone={demo.tone}>
                {demo.verdict}
                <small>{demo.note}</small>
              </span>
            </div>
            <div className="demo-foot">
              <span className="demo-score">
                防线
                <span className="demo-bars" key={demoIndex}>
                  {[0, 1, 2, 3].map((bar) => (
                    <i key={bar} className={bar < demo.bars ? "" : "off"} />
                  ))}
                </span>
                {demo.bars} / 4
              </span>
              <span>{demo.next}</span>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section stats-section" id="stats">
        <div className="lp-container">
          <div className="lp-label" data-reveal>
            <span aria-hidden />
            05 / THE EVIDENCE · 数据边界
          </div>
          <div className="lp-head">
            <h2 className="lp-h2" data-reveal>
              这些数字，<br />不是修辞。
            </h2>
            <p className="lp-lead" data-reveal style={{ "--d": "120ms" } as CSSProperties}>
              补课资源只从精选库出，B 站课程 BV 号逐个校验；库外缺口只给搜索关键词。
            </p>
          </div>

          <div className="stats-grid">
            {STATS.map((stat, index) => (
              <div
                key={stat.label}
                className="stat"
                data-reveal
                style={{ "--d": `${index * 80}ms` } as CSSProperties}
              >
                <p className="stat-value">
                  <Counter to={stat.value} />
                  <small>{stat.unit}</small>
                </p>
                <p className="stat-label">{stat.label}</p>
                <p className="stat-sub">{stat.sub}</p>
              </div>
            ))}
          </div>
          <p className="stats-foot" data-reveal>
            所有补课资源只从精选库出；库外缺口只给搜索关键词，<b>绝不编造链接</b>。
          </p>
        </div>
      </section>

      <section className="lp-manifesto" id="manifesto">
        <span className="manifesto-ghost" aria-hidden>真</span>
        <div className="lp-container">
          <span className="lp-label" data-reveal>
            <span aria-hidden />
            06 / OUR RULE · 我们的原则
          </span>
          <p className="manifesto-title" data-reveal>
            简历可以优化，<br /><em>但不能虚构。</em>
          </p>
          <p className="manifesto-note" data-reveal style={{ "--d": "120ms" } as CSSProperties}>
            OfferLab 不替你吹牛，只帮你把吹过的牛补上。所有建议仅作求职准备参考，
            不构成任何录用或薪资承诺。
          </p>
        </div>
      </section>

      <section className="lp-final" id="final">
        <span className="final-glow" aria-hidden />
        <span className="final-edge final-edge-l" aria-hidden>LOCAL-FIRST</span>
        <span className="final-edge final-edge-r" aria-hidden>NO LOGIN</span>
        <div className="lp-container final-inner">
          <p className="lp-label" data-reveal>07 / START HERE · 开始</p>
          <h2 className="final-title" data-reveal style={{ "--d": "80ms" } as CSSProperties}>
            先把水分挤干，<br /><em>再去投递。</em>
          </h2>
          <p className="final-sub" data-reveal style={{ "--d": "160ms" } as CSSProperties}>
            不用等到面试那天，才知道哪句话经不起追问。
          </p>
          <div className="lp-actions final-actions" data-reveal style={{ "--d": "240ms" } as CSSProperties}>
            <span className="final-cta-wrap">
              <Link to="/hall" className="lp-cta">
                进入作战室
                <span aria-hidden>→</span>
              </Link>
              <span className="final-pulse" aria-hidden />
            </span>
            <Link to="/guide" className="lp-ghost">阅读使用指南</Link>
          </div>
          <p className="lp-note" data-reveal style={{ "--d": "300ms" } as CSSProperties}>
            无登录 · 无账号 · 简历可随时导出 JSON 带走
          </p>
        </div>
      </section>

      <footer className="lp-footer">
        <div className="lp-container lp-footer-inner">
          <span className="footer-brand">
            <Logo size={20} />
            <b>OfferLab · AI 求职兵工厂</b>
          </span>
          <div className="footer-meta">
            <span className="footer-note">个人原创作品 · 演示数据均为虚构示例</span>
            <nav aria-label="页脚导航">
              <Link to="/hall">档案馆</Link>
              <Link to="/guide">使用指南</Link>
              <Link to="/about">原创声明</Link>
              <Link to="/settings">设置</Link>
            </nav>
            <span className="footer-status"><i />本地优先 · 无需登录</span>
            <span>© 2026 · 作者保留所有权利</span>
            <button
              type="button"
              className="footer-top"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            >
              回到顶部 ↑
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
