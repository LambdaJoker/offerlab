import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Link } from "react-router-dom";
import Logo from "../components/Logo";
import { api } from "../lib/api";
import { previewFollowUp, previewInterrogate, type PreviewFollowUp, type PreviewVerdict } from "../lib/previewInterrogate";
import type { Overview } from "../lib/types";
import { useNavStore } from "../store/nav";
import { useProfileStore } from "../store/profile";
import "./landing.css";

const MODULE_ICONS: Record<string, ReactNode> = {
  resume: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 16h3" /></>,
  grill: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>,
  radar: <><circle cx="12" cy="12" r="8" /><path d="M12 12l5-5M12 4v2M20 12h-2" /></>,
  tracker: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 10h16M9 5v14" /></>,
  interview: <><rect x="9" y="3" width="6" height="10" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  growth: <><path d="M4 18l5-5 4 3 7-8" /><path d="M16 8h4v4" /></>,
  portfolio: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M9 6V4h6v2M3 12h18" /></>,
  debrief: <><path d="M4 6h16M4 12h11M4 18h8" /><circle cx="18" cy="16" r="3" /></>,
  generate: <><path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z" /><path d="M5 17h5M5 20h3" /></>,
};

function ModIcon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {MODULE_ICONS[name] ?? MODULE_ICONS.resume}
    </svg>
  );
}

const STEPS = [
  {
    icon: "grill",
    module: "grill",
    zh: "逐条拷打",
    summary: "三 Agent 协作审讯简历原文，答不上来的条目当场击穿",
    desc: "面试官看简历逐句追问，评估员按考点清单打分，导演状态机动态调节压力——不给提示、不看模板答案。",
    tags: ["HR 初筛", "技术面", "压力面"],
    meta: "3 Agents · 当场判定守住 / 存疑 / 击穿",
    cta: "去拷打室实战",
  },
  {
    icon: "growth",
    module: "growth",
    zh: "零幻觉补课",
    summary: "缺口只从精选库出课，146 门 B 站中文精品课全部实名可查",
    desc: "每一条击穿都映射成可执行补课清单：真实 BV 号与学时估算均经接口校验；库外缺口只提供搜索关键词，绝不编造链接。",
    tags: ["146 门精品课", "去重学时", "0 条编造"],
    meta: "271 条校验资源 · 真实学时",
    cta: "看成长补课图谱",
  },
  {
    icon: "resume",
    module: "resume",
    zh: "回写改简历",
    summary: "把夸大词句降级写实，一键同步回工作台与 A4 纸面",
    desc: "在拷打报告里逐条点击「采纳降级」或一键全部采纳，版本自动递进并支持随时对比、回滚、10 套模板切换与 PDF 导出。",
    tags: ["一键回写", "版本快照", "10 套模板"],
    meta: "击穿明细 → 简历正文",
    cta: "打开简历工坊",
  },
  {
    icon: "interview",
    module: "interview",
    zh: "复测防线",
    summary: "补课改完再打一轮，亲眼看防线指标从击穿拉回守住",
    desc: "能力图谱同步记录「自评」与「实测」双曲线，历史会话完整留档对比；防线回升看得见，告别心理安慰式改简历。",
    tags: ["四段防线", "自评 vs 实测", "防线回升"],
    meta: "守住 / 存疑 / 击穿 / 未问到",
    cta: "体验模拟面试",
  },
  {
    icon: "tracker",
    module: "tracker",
    zh: "精准投递",
    summary: "JD 双匹配分筛选可投岗位，看板 + 面试台账全程追踪到 Offer",
    desc: "用实测掌握度去对 JD 要求，拒绝“靠自评盲投”；从收藏岗位、简历生成、投递流转到每轮面试复盘形成完整档案。",
    tags: ["JD 双匹配分", "投递看板", "复盘闭环"],
    meta: "从投递流转到拿 Offer",
    cta: "查看面试台账",
  },
];

const SHOTS = [
  {
    key: "hall",
    src: "/showcase/shot-hall.png",
    width: 1440,
    height: 800,
    title: "档案馆 · 作战室",
    note: "全局 5 步闭环进度 + 每份档案的唯一下一步",
    path: "offerlab / hall",
    alt: "OfferLab 档案馆界面：闭环进度与档案卡片",
  },
  {
    key: "resume",
    src: "/showcase/shot-resume.png",
    width: 1440,
    height: 800,
    title: "简历工坊",
    note: "所见即所得 A4 纸面、10 套模板、PDF 与 JSON 导入导出",
    path: "offerlab / resume",
    alt: "OfferLab 简历工坊界面：结构化简历编辑与导出",
  },
  {
    key: "grill",
    src: "/showcase/shot-grill.png",
    width: 1440,
    height: 800,
    title: "简历拷打室",
    note: "实时追问流、逐条击穿明细与一键采纳降级",
    path: "offerlab / grill",
    alt: "OfferLab 简历拷打室界面：拷打结果报告与防线明细",
  },
  {
    key: "growth",
    src: "/showcase/shot-growth.png",
    width: 1440,
    height: 800,
    title: "成长档案",
    note: "自评 vs 实测落差排序 + 去重 B 站中文补课清单",
    path: "offerlab / growth",
    alt: "OfferLab 成长档案界面：能力图谱与补课清单",
  },
];

const STATS = [
  { value: 3, unit: "个", label: "Agent 协作", sub: "面试官 / 评估员 / 导演状态机" },
  { value: 146, unit: "门", label: "B 站精品课", sub: "BV 号逐条经接口校验" },
  { value: 271, unit: "条", label: "精选资源", sub: "零幻觉补课资源库" },
  { value: 0, unit: "条", label: "编造链接", sub: "库外缺口只给搜索关键词" },
];

const LINES = [
  {
    id: "qps",
    text: "主导 · 峰值 QPS 12 万",
    q: "这个项目你主导？峰值 QPS 多少？",
    a: "呃……大概几万吧，没压测过。",
    verdict: "击穿",
    bars: 3,
    tone: "bad",
  },
  {
    id: "rag",
    text: "RAG 召回率提升 40%",
    q: "召回率怎么算的？评测集多大？",
    a: "……用自己写的 50 条测试集。",
    verdict: "存疑",
    bars: 3,
    tone: "warn",
  },
  {
    id: "agent",
    text: "多 Agent 编排 · 独立落地",
    q: "几个 Agent？失败怎么兜底？",
    a: "三个，超时重试两次后人工接管。",
    verdict: "守住",
    bars: 4,
    tone: "good",
  },
];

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

const SANDBOX_CHIPS = [
  "精通高并发微服务架构，支撑核心业务",
  "用 Redis 实现分布式锁与热点缓存",
  "负责 React 前端首屏加载性能优化",
];

const MODULES_TICKER = [
  "简历工坊",
  "拷打室",
  "实习雷达",
  "成长档案",
  "投递看板",
  "面试台账",
  "作品集顾问",
  "面试复盘",
  "文案生成",
];

const MODULES = [
  { key: "resume", group: "写简历", label: "简历工坊", desc: "结构化编辑每段经历，支持 10 套模板、一寸照与自定义纸张，导出 PDF / JSON。" },
  { key: "grill", group: "旗舰内核", label: "简历拷打室", desc: "AI 面试官按简历条目逐条追问，按怀疑度与考点结算守住、击穿与存疑。" },
  { key: "growth", group: "闭环补课", label: "成长档案", desc: "自评与实测差值图谱，按落差排序的补课清单，B站中文精品课直达。" },
  { key: "radar", group: "岗位匹配", label: "实习雷达", desc: "JD 粘贴或快照入库，双匹配分对照「自评 vs 实测」，一键收进看板。" },
  { key: "tracker", group: "投递追踪", label: "面试台账", desc: "一家公司一行，记录走到第几面、每轮结果与备注，支持 CSV 导出。" },
  { key: "interview", group: "实战演练", label: "模拟面试", desc: "自我介绍 → 项目深挖 → 技术基础 → 场景题 → 反问，答不实继续追问。" },
  { key: "portfolio", group: "缺口补强", label: "作品集顾问", desc: "按实测缺口或目标 JD 推荐能补洞的项目，附验收口径与精选教程。" },
  { key: "debrief", group: "复盘沉淀", label: "面试复盘", desc: "录入真实面试被问倒的题，自动匹配精选库补课；库外只给关键词。" },
  { key: "generate", group: "投递物料", label: "文案生成", desc: "基于简历 + JD 生成自我介绍 / 求职信，STAR 结构 + 量化，不编造。" },
];

/** 六大整屏模块，对应桌面端 scroll-snap 整屏滚动 */
const SECTIONS = [
  { id: "hero", label: "首屏" },
  { id: "steps", label: "五步闭环" },
  { id: "gallery", label: "作战室" },
  { id: "modules", label: "九大模块" },
  { id: "demo", label: "现场试拷打" },
  { id: "stats", label: "数据与出发" },
];

const SHOT_INTERVAL = 6500;
const STEP_INTERVAL = 4800;

function useReveal(ref: RefObject<HTMLDivElement | null>) {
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
      { threshold: 0.08, rootMargin: "0px 0px -2% 0px" },
    );
    items.forEach((item) => {
      const rect = item.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.96) {
        item.dataset.revealed = "true";
      } else {
        io.observe(item);
      }
    });
    return () => io.disconnect();
  }, [ref]);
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
          const progress = Math.min(1, (now - started) / 1000);
          const eased = 1 - Math.pow(1 - progress, 3);
          setValue(Math.round(to * eased));
          if (progress < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      },
      { threshold: 0.25 },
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
  const pageRef = useRef<HTMLDivElement>(null);
  useReveal(pageRef);
  const tiltRef = useRef<HTMLDivElement>(null);
  const demoRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLElement>(null);
  const galleryRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);

  const profiles = useProfileStore((s) => s.profiles);
  const lastId = useNavStore((s) => s.last);

  const [activeStep, setActiveStep] = useState(0);
  const [stepsLive, setStepsLive] = useState(false);
  const [stepsPaused, setStepsPaused] = useState(false);

  const [demoRun, setDemoRun] = useState(0);
  const [demoIndex, setDemoIndex] = useState(0);
  const [lineIndex, setLineIndex] = useState(0);
  const [linePinned, setLinePinned] = useState(false);
  const [shotIndex, setShotIndex] = useState(0);
  const [shotPaused, setShotPaused] = useState(false);
  const shotElapsedRef = useRef(0);
  const [galleryLive, setGalleryLive] = useState(false);

  const [activeSection, setActiveSection] = useState(0);
  const activeSectionRef = useRef(0);
  const [libCounts, setLibCounts] = useState({ bili: 146, total: 271 });
  const [sandboxInput, setSandboxInput] = useState("");
  const [sandboxResult, setSandboxResult] = useState<PreviewVerdict | null>(null);
  const [replyInput, setReplyInput] = useState("");
  const [sandboxReply, setSandboxReply] = useState<PreviewFollowUp | null>(null);
  const sandboxInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    api.get<Overview>("/overview")
      .then((ov) => {
        if (!alive || !ov?.library) return;
        setLibCounts({ bili: ov.library.bili_zh, total: ov.library.resources });
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    document.body.dataset.landing = "1";
    document.documentElement.classList.add("is-landing-snap");
    document.documentElement.style.backgroundColor = "#edf3ff";
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const previous = meta?.getAttribute("content") ?? null;
    meta?.setAttribute("content", "#edf3ff");
    return () => {
      delete document.body.dataset.landing;
      document.documentElement.classList.remove("is-landing-snap");
      document.documentElement.style.backgroundColor = "";
      if (meta && previous !== null) meta.setAttribute("content", previous);
    };
  }, []);

  useEffect(() => {
    if (linePinned) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setLineIndex((value) => (value + 1) % LINES.length);
    }, 4400);
    return () => window.clearInterval(timer);
  }, [linePinned]);

  useEffect(() => {
    const el = stepsRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => { setStepsLive(entries.some((entry) => entry.isIntersecting)); },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!stepsLive || stepsPaused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % STEPS.length);
    }, STEP_INTERVAL);
    return () => window.clearInterval(timer);
  }, [stepsLive, stepsPaused]);

  useEffect(() => {
    if (demoRun === 0 || sandboxResult) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setDemoIndex((value) => (value + 1) % DEMOS.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [demoRun, sandboxResult]);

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

  const pickShot = (index: number) => {
    shotElapsedRef.current = 0;
    setShotIndex(index);
    galleryRef.current?.querySelectorAll<HTMLElement>(".shot-tab")[index]
      ?.style.setProperty("--shot-progress", "0");
  };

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
      { threshold: 0.3 },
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
    event.currentTarget.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty("--my", `${event.clientY - rect.top}px`);
    if ((event.target as HTMLElement).closest(".resume-sheet")) {
      card.style.transform = "rotateY(-2deg) rotateX(1deg) rotateZ(0deg)";
      return;
    }
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    card.style.transform = `rotateY(${x * 9 - 5}deg) rotateX(${-y * 7 + 3}deg) rotateZ(0.6deg)`;
  };

  const onHeroLeave = (event: ReactPointerEvent<HTMLElement>) => {
    if (tiltRef.current) tiltRef.current.style.transform = "";
    event.currentTarget.style.setProperty("--mx", "68%");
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
  const activeStepData = STEPS[activeStep];

  const pickLine = (index: number) => {
    setLineIndex(index);
    setLinePinned(true);
  };
  const runSandbox = (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    setSandboxInput(t);
    setSandboxResult(previewInterrogate(t));
    setSandboxReply(null);
    setReplyInput("");
    setDemoRun((v) => v + 1);
  };
  const onSandboxSubmit = (e: FormEvent) => {
    e.preventDefault();
    runSandbox(sandboxInput);
  };
  const runReply = (raw: string) => {
    if (!sandboxResult || !raw.trim()) return;
    setReplyInput(raw.trim());
    setSandboxReply(previewFollowUp(sandboxResult.input, raw));
  };
  const onReplySubmit = (e: FormEvent) => {
    e.preventDefault();
    runReply(replyInput);
  };
  const moduleTo = (key: string) => (focusProfile ? `/p/${focusProfile.id}/${key}` : "/hall#new");

  const goSection = (index: number) => {
    const el = document.getElementById(SECTIONS[index].id);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.tagName === "BUTTON" ||
        target.tagName === "A" ||
        target.isContentEditable ||
        target.closest('[role="tab"]')
      )) return;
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
      {/* 全页统一流动极光渐变层（无黑白切换断层） */}
      <div className="lp-aurora" aria-hidden>
        <div className="aurora-layer aurora-sky" />
        <div className="aurora-layer aurora-mint" />
        <div className="aurora-layer aurora-rose" />
        <div className="aurora-grid" />
      </div>

      <div className="lp-progress" aria-hidden>
        <span ref={progressRef} />
      </div>

      <nav className="lp-dots" aria-label="首页整屏导航">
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

      {/* SCREEN 1 · HERO */}
      <section className="lp-screen lp-hero" id="hero" onPointerMove={onHeroMove} onPointerLeave={onHeroLeave}>
        <div className="lp-hero-inner">
          <div className="lp-copy">
            <span className="lp-badge">
              <i aria-hidden />
              <span>OfferLab · 本地优先工作台</span>
            </span>
            <h1 className="lp-title">
              <span className="title-line" style={{ "--d": "70ms" } as CSSProperties}>
                <span>让每一句简历，</span>
              </span>
              <span className="title-line" style={{ "--d": "165ms" } as CSSProperties}>
                <span>都经得起</span>
              </span>
              <span className="title-line" style={{ "--d": "260ms" } as CSSProperties}>
                <span><em>追问</em><i>。</i></span>
              </span>
            </h1>
            <p className="lp-sub">
              AI 面试官逐条拷打你的简历，把答不上来的条目当场击穿；再从零幻觉精选库补课、回写简历、复测防线，直到真的过关。
            </p>
            <div className="lp-actions">
              <Link to={primaryTo} className="lp-cta">
                <span>{focusProfile ? "继续上次进度" : "开始使用"}</span>
                <span aria-hidden>→</span>
              </Link>
              <Link to="/hall" className="lp-ghost">进入档案馆</Link>
              <button
                type="button"
                className="lp-try-link"
                onClick={() => {
                  goSection(4);
                  window.setTimeout(() => sandboxInputRef.current?.focus(), 480);
                }}
              >
                30 秒试拷打 ↓
              </button>
            </div>
            <p className="lp-note">
              {focusProfile ? `当前档案 · ${focusProfile.name}` : "无需登录 · 数据只存本地 / 浏览器"}
            </p>
            <div className="lp-inline-stats">
              <span><b>3</b> Agent 协作</span>
              <span><b>{libCounts.bili}</b> 门 B 站精品课</span>
              <span><b>{libCounts.total}</b> 条精选资源</span>
              <span><b className="is-red">0</b> 条编造链接</span>
            </div>
          </div>

          <div className="lp-visual">
            <div className="visual-float">
              <div className="visual-tilt" ref={tiltRef}>
                <div className="resume-sheet">
                  <div className="sheet-head">
                    <div>
                      <span className="sheet-eyebrow">RESUME DOSSIER</span>
                      <b>张 三</b>
                      <span className="sheet-role">AI 应用开发工程师 · 2027 届</span>
                    </div>
                    <div className="sheet-head-right">
                      <span className="sheet-pin"><i />3 条待追问</span>
                      <span className="sheet-photo" aria-hidden>一寸照</span>
                    </div>
                  </div>
                  <span className="sheet-rule" aria-hidden />
                  <div className="sheet-sec">
                    <span>项目经历 · 点击任意一条</span>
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
                    <span>技能标签</span>
                    <p>
                      <i>Python</i>
                      <i>RAG / LangGraph</i>
                      <i>K8s · 熟练</i>
                    </p>
                  </div>
                </div>
              </div>

              <div className="float-q" key={line.id}>
                <span className="q-stamp" data-tone={line.tone}>{line.verdict}</span>
                <span className="q-who"><i /> AI 面试官 · 追问第 {lineIndex + 1} 条</span>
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

              <p className="visual-caption">
                点击上方简历条目预览追问 ·{" "}
                <button
                  type="button"
                  className="visual-try-btn"
                  onClick={() => {
                    goSection(4);
                    window.setTimeout(() => sandboxInputRef.current?.focus(), 480);
                  }}
                >
                  或测测你写的那一句 →
                </button>
              </p>
            </div>
          </div>
        </div>

        <div className="lp-ticker" aria-hidden>
          <span className="ticker-label">09 MODULES</span>
          <div className="ticker-viewport">
            <div className="ticker-track">
              {[...MODULES_TICKER, ...MODULES_TICKER, ...MODULES_TICKER, ...MODULES_TICKER].map((name, index) => (
                <span key={`${name}-${index}`}>{name}<i>◆</i></span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* SCREEN 2 · 五步闭环 */}
      <section
        className="lp-screen steps-section"
        id="steps"
        ref={stepsRef}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") setStepsPaused(true); }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setStepsPaused(false); }}
      >
        <div className="lp-container">
          <div className="lp-head">
            <div>
              <span className="lp-tag" data-reveal>01 · 五步闭环</span>
              <h2 className="lp-h2" data-reveal>一套闭环，把水分挤干。</h2>
            </div>
            <p className="lp-lead" data-reveal style={{ "--d": "90ms" } as CSSProperties}>
              每一步都有可解释数据：击穿几条、缺多少学时、防线回升到几条。点击任意阶段查看机制。
            </p>
          </div>

          <div className="steps-stage">
            <div className="steps-beam" aria-hidden>
              <svg viewBox="0 0 1000 12" preserveAspectRatio="none">
                <line x1="80" y1="6" x2="920" y2="6" className="beam-track" />
                <line x1="80" y1="6" x2="920" y2="6" className="beam-flow" />
              </svg>
            </div>

            <div className="steps-rail-cards" role="tablist" aria-label="五步闭环阶段">
              {STEPS.map((step, index) => (
                <button
                  key={step.zh}
                  type="button"
                  role="tab"
                  aria-selected={index === activeStep}
                  className={`step-card spot${index === activeStep ? " is-active" : ""}`}
                  data-reveal
                  style={{ "--d": `${index * 60}ms` } as CSSProperties}
                  onMouseEnter={() => setActiveStep(index)}
                  onClick={() => setActiveStep(index)}
                >
                  <div className="step-card-top">
                    <span className="step-icon"><ModIcon name={step.icon} /></span>
                    <span className="step-num">{String(index + 1).padStart(2, "0")}</span>
                  </div>
                  <h3>{step.zh}</h3>
                  <p>{step.summary}</p>
                  <span className="step-card-bar" aria-hidden />
                </button>
              ))}
            </div>

            <div className="step-spotlight" key={activeStepData.zh}>
              <div className="spot-left">
                <span className="spot-badge">
                  <ModIcon name={activeStepData.icon} />
                  STEP {String(activeStep + 1).padStart(2, "0")} / 05 · {activeStepData.zh}
                </span>
                <p className="spot-desc">{activeStepData.desc}</p>
              </div>
              <div className="spot-right">
                <div className="spot-tags">
                  {activeStepData.tags.map((tag) => <span key={tag}>{tag}</span>)}
                </div>
                <div className="spot-foot">
                  <span className="spot-meta">{activeStepData.meta}</span>
                  <Link to={moduleTo(activeStepData.module)} className="spot-link">
                    {activeStepData.cta} →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SCREEN 3 · 作战室实景 */}
      <section className="lp-screen gallery-section" id="gallery">
        <div className="lp-container">
          <div className="lp-head">
            <div>
              <span className="lp-tag" data-reveal>02 · 作战室实景</span>
              <h2 className="lp-h2" data-reveal>每一屏，都有下一步。</h2>
            </div>
            <p className="lp-lead" data-reveal style={{ "--d": "90ms" } as CSSProperties}>
              档案馆不是静态列表，而是全局闭环进度 + 每份档案的唯一下一步。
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
                  <Link
                    to={shot.key === "hall" ? "/hall" : moduleTo(shot.key)}
                    className="shot-open"
                  >
                    打开页面 →
                  </Link>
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

      {/* SCREEN 4 · 九大模块 */}
      <section className="lp-screen modules-section" id="modules">
        <div className="lp-container">
          <div className="lp-head">
            <div>
              <span className="lp-tag" data-reveal>03 · 九大模块</span>
              <h2 className="lp-h2" data-reveal>九个模块，一条闭环。</h2>
            </div>
            <p className="lp-lead" data-reveal style={{ "--d": "90ms" } as CSSProperties}>
              从写简历到拿 Offer 全链路接管；数据本地留存，不用在多款工具间来回切换。
            </p>
          </div>

          <div className="modules-grid">
            {MODULES.map((module, index) => (
              <Link
                key={module.key}
                to={moduleTo(module.key)}
                className={`module-card spot${module.key === "grill" ? " is-flagship" : ""}`}
                data-reveal
                style={{ "--d": `${index * 45}ms` } as CSSProperties}
              >
                <div className="module-top">
                  <span className="module-icon"><ModIcon name={module.key} /></span>
                  <span className="module-group">{module.group}</span>
                  <span className="module-go" aria-hidden>→</span>
                </div>
                <b>{module.label}</b>
                <p>{module.desc}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* SCREEN 5 · 现场试拷打 */}
      <section className="lp-screen demo-section" id="demo">
        <div className="lp-container demo-grid">
          <div className="demo-copy" data-reveal>
            <span className="lp-tag">04 · 现场试拷打</span>
            <h2 className="lp-h2">答不上来，<br />就是击穿。</h2>
            <p className="lp-lead">
              面试官只问你简历里写过的东西。写「主导」就追峰值，写「高并发」就追压测。现在输入你简历上的一句话，立刻试拷打。
            </p>
            <ul className="demo-points">
              <li className="spot"><b>内心 OS</b><span>前端呈现戏剧化面试官思考，核心考点仅留存后台防背题。</span></li>
              <li className="spot"><b>四段防线</b><span>守住 / 存疑 / 击穿 / 未问到，如实计分不虚报掌握度。</span></li>
              <li className="spot"><b>结案即行动</b><span>每条击穿精准对应考点明细，支持一键回写降级或直达补课。</span></li>
            </ul>
          </div>

          <div className="demo-card spot" ref={demoRef} data-reveal>
            <div className="demo-top">
              <span className="demo-live"><i /> {sandboxResult ? "现场试拷打" : "实时演示"}</span>
              <span className="demo-dots" role="tablist" aria-label="切换演示问答">
                {DEMOS.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={!sandboxResult && index === demoIndex}
                    aria-label={`第 ${index + 1} 组问答`}
                    className={!sandboxResult && index === demoIndex ? "on" : ""}
                    onClick={() => { setSandboxResult(null); setDemoIndex(index); }}
                  />
                ))}
              </span>
              {sandboxResult ? (
                <button type="button" className="demo-replay" onClick={() => setSandboxResult(null)}>
                  ← 回看示例
                </button>
              ) : (
                <button type="button" className="demo-replay" onClick={() => setDemoRun((value) => value + 1)}>
                  ↻ 重播
                </button>
              )}
            </div>

            <form className="demo-try" onSubmit={onSandboxSubmit}>
              <div className="demo-try-row">
                <input
                  ref={sandboxInputRef}
                  type="text"
                  value={sandboxInput}
                  onChange={(e) => setSandboxInput(e.target.value)}
                  placeholder="输入你简历里的一句话，立刻试拷打…"
                  aria-label="输入你简历里的一句话"
                />
                <button type="submit" disabled={!sandboxInput.trim()}>
                  现场追问
                </button>
              </div>
              <div className="demo-chips">
                <span>试试点选：</span>
                {SANDBOX_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    className={sandboxResult?.input === chip ? "on" : ""}
                    onClick={() => runSandbox(chip)}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </form>

            {sandboxResult ? (
              <div className="demo-stage demo-stage-sandbox is-run" key={`sb-${sandboxResult.input}-${sandboxReply ? "r" : "q"}-${demoRun}`}>
                <div className="demo-line demo-a">
                  <span className="demo-who">你写在简历上</span>
                  <p>{sandboxResult.input}</p>
                </div>
                <div className="demo-line demo-q">
                  <span className="demo-who">AI 面试官 · 第一刀追问</span>
                  <p>{sandboxResult.question}</p>
                </div>
                {sandboxReply ? (
                  <>
                    <div className="demo-line demo-a">
                      <span className="demo-who">你的口头回击</span>
                      <p>{sandboxReply.reply}</p>
                    </div>
                    <div className="demo-diag">
                      <p className="demo-diag-hint">{sandboxReply.feedback}</p>
                    </div>
                    <span className="demo-stamp" data-tone={sandboxReply.tone}>
                      {sandboxReply.verdict}
                      <small>防线由 {sandboxResult.bars}/4 → {sandboxReply.bars}/4</small>
                    </span>
                  </>
                ) : (
                  <>
                    <div className="demo-diag">
                      <div className="demo-diag-tags">
                        {sandboxResult.tags.map((tag) => <span key={tag}>{tag}</span>)}
                      </div>
                      <p className="demo-diag-hint">{sandboxResult.rewriteHint}</p>
                    </div>
                    <form className="demo-reply-row" onSubmit={onReplySubmit}>
                      <input
                        type="text"
                        value={replyInput}
                        onChange={(e) => setReplyInput(e.target.value)}
                        placeholder="试着口头回应这句追问（补量化/兜底）…"
                        aria-label="回应追问"
                      />
                      <button
                        type="button"
                        className="demo-sample-reply"
                        onClick={() => runReply("压测 1.5万 QPS、P99 18ms，依赖超时降级本地缓存并触发限流。")}
                      >
                        参考回击
                      </button>
                      <button type="submit" disabled={!replyInput.trim()}>
                        回击测防线
                      </button>
                    </form>
                    <span className="demo-stamp" data-tone={sandboxResult.tone}>
                      {sandboxResult.verdict}
                      <small>{sandboxResult.note}</small>
                    </span>
                  </>
                )}
              </div>
            ) : (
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
            )}

            <div className="demo-foot">
              <span className="demo-score">
                防线
                <span className="demo-bars" key={sandboxReply ? `${sandboxReply.bars}` : sandboxResult ? sandboxResult.input : demoIndex}>
                  {[0, 1, 2, 3].map((bar) => (
                    <i key={bar} className={bar < (sandboxReply ? sandboxReply.bars : sandboxResult ? sandboxResult.bars : demo.bars) ? "" : "off"} />
                  ))}
                </span>
                {sandboxReply ? sandboxReply.bars : sandboxResult ? sandboxResult.bars : demo.bars} / 4
              </span>
              {sandboxResult ? (
                <Link
                  to={focusProfile
                    ? `/p/${focusProfile.id}/grill?focus=${encodeURIComponent(sandboxResult.input)}`
                    : "/hall#new"}
                  className="demo-deep-link"
                >
                  带着这句进拷打室实战 →
                </Link>
              ) : (
                <span>{demo.next}</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* SCREEN 6 · 数据边界 + 行动收口 + 页脚 */}
      <section className="lp-screen closing-screen" id="stats">
        <div className="lp-container closing-wrap">
          <div className="lp-head">
            <div>
              <span className="lp-tag" data-reveal>05 · 数据边界</span>
              <h2 className="lp-h2" data-reveal>这些数字，不是修辞。</h2>
            </div>
            <p className="lp-lead" data-reveal style={{ "--d": "90ms" } as CSSProperties}>
              补课只从校验精选库出课，库外缺口仅给搜索关键词，<b>绝不编造链接</b>。
            </p>
          </div>

          <div className="stats-grid">
            {STATS.map((stat, index) => {
              const val = stat.label === "B 站精品课" ? libCounts.bili : stat.label === "精选资源" ? libCounts.total : stat.value;
              return (
                <div
                  key={stat.label}
                  className={`stat spot${stat.value === 0 ? " stat-zero" : ""}`}
                  data-reveal
                  style={{ "--d": `${index * 65}ms` } as CSSProperties}
                >
                  <p className="stat-value">
                    <Counter to={val} />
                    <small>{stat.unit}</small>
                  </p>
                  <p className="stat-label">{stat.label}</p>
                  <p className="stat-sub">{stat.sub}</p>
                </div>
              );
            })}
          </div>

          <div className="final-prism spot" id="final" data-reveal style={{ "--d": "160ms" } as CSSProperties}>
            <div className="final-prism-copy">
              <span className="lp-tag">本地优先 · 无需登录</span>
              <h2 className="final-title">先把水分挤干，<em>再去投递。</em></h2>
              <p className="final-sub">
                OfferLab 不替你吹牛，只帮你把写过的每一句话补扎实。简历数据全留本地，可随时导出 JSON 带走。
              </p>
            </div>
            <div className="final-prism-cta">
              <Link to={focusProfile ? `/p/${focusProfile.id}/grill` : "/hall"} className="lp-cta">
                <span>{focusProfile ? "进入简历拷打室" : "进入作战室"}</span>
                <span aria-hidden>→</span>
              </Link>
              <Link to="/guide" className="lp-ghost">阅读使用指南</Link>
            </div>
          </div>
        </div>

        <footer className="lp-footer">
          <div className="lp-container lp-footer-inner">
            <span className="footer-brand">
              <Logo size={18} />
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
      </section>
    </div>
  );
}
