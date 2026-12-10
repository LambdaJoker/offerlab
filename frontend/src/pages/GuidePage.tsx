import { Link } from "react-router-dom";
import { isWebDemo } from "../lib/mode";
import { useNavStore } from "../store/nav";
import { useProfileStore } from "../store/profile";

const MODULES = [
  { key: "resume", label: "简历工坊", desc: "支持 PDF / Word / 图片 / Markdown / JSON 导入，结构化编辑与一寸照，导出 PDF / JSON。" },
  { key: "grill", label: "简历拷打室", desc: "AI 面试官按简历条目逐条追问，按怀疑度与考点结算守住、击穿与存疑。" },
  { key: "radar", label: "实习雷达", desc: "公开源定时巡检 + 单条 URL 抓取 + 小书签采入，双匹配分对照「自评 vs 实测」。" },
  { key: "tracker", label: "面试台账", desc: "通知文本智能解析、邮箱 IMAP 只读同步与采集小书签三路入账，支持 CSV 导出。" },
  { key: "interview", label: "模拟面试", desc: "自我介绍 → 项目深挖 → 技术基础 → 场景题 → 反问，答不实会被继续追问。" },
  { key: "growth", label: "成长档案", desc: "自评与实测差值图谱，支持按缺口零幻觉自动找课与 B 站合集/收藏夹抓课。" },
  { key: "portfolio", label: "作品集顾问", desc: "按实测缺口或目标 JD 推荐补洞项目，一键带入简历草稿并附验收口径与教程。" },
  { key: "debrief", label: "面试复盘", desc: "录入真实面试被问倒的题，自动匹配精选库补课；库外一键跳转自动找课验真。" },
  { key: "generate", label: "文案生成", desc: "基于简历 + JD 一键生成自我介绍 / 求职信 / Boss直聘打招呼语，支持在线微调与导出。" },
];

const FAQ = [
  {
    q: "数据存在哪里？会不会上传？",
    a: "在线演示版的档案、简历版本、会话与台账只存当前浏览器的 localStorage，不上传任何服务器；本地完整版存本地 SQLite。清除浏览器站点数据即全部消失。",
  },
  {
    q: "怎么备份或迁移全部数据？",
    a: "可在设置页「数据备份」一键导出全量 JSON（含档案、简历全部版本、拷打与面试记录、补课清单、看板与台账），且在线演示版与本地完整版的全量备份已互通互导；简历工坊也支持单独导出简历 JSON。",
  },
  {
    q: "真实模型调用失败怎么办？",
    a: "拷打与面试会自动回退离线引擎，并在页面提示原因。可到设置页查看「浏览器可直连」探测结果、检查 Key 与模型名；被 CORS 拦截的服务商建议换预设或改用本地完整版。",
  },
  {
    q: "JD 数据是实时的吗？",
    a: isWebDemo
      ? "当前为在线演示版，JD 池使用抓取快照（2026-11-17），把招聘网站上的 JD 全文粘贴进来同样可立刻匹配。实时公开源抓取可运行本地完整版。"
      : "当前为本地完整版，支持对腾讯 / 阿里 / 网易 / 实习僧与 Remotive / Remote OK 等公开接口进行实时抓取，也可直接粘贴任意岗位的 JD 全文。",
  },
  {
    q: "导出 PDF 时「图片 PDF」和「打印 / ATS PDF」有什么区别？",
    a: "「图片 PDF」用于精准分页、原样留存排版与一寸照；如果你要投递需要机器解析关键字的校招/网申 ATS 系统，推荐使用「打印 / ATS PDF」通过浏览器另存为矢量可选文字 PDF。",
  },
  {
    q: "语音拷打需要什么条件？",
    a: "使用浏览器自带的语音合成朗读面试官问题，Chrome / Edge 一般自带中文语音；没有可用语音时会静默保留文字提问。",
  },
];

const BUILT = [
  "实时拷打与简历击穿标记",
  "一轮/二轮试拷打体验沙盒",
  "多模态简历附件导入（PDF / Word / 图片 / Markdown / JSON）与上传一键建档",
  "本地完整版可视化模型热配置（支持百炼 / DeepSeek / Kimi / GLM / Ollama）",
  "自动抓 JD 定时巡检、V2EX 源、单链接抓取与简历匹配度排序",
  "零幻觉自动找课 / B 站收藏夹与合集抓课",
  "投递状态智能解析 / IMAP 邮箱只读同步 / 网页采集小书签",
  "作品集一键带入简历草稿与 Boss直聘打招呼语生成",
  "双端全量 JSON 备份互通与单页体检",
];
const NEXT: string[] = [];

function SectionHead({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
    </div>
  );
}

export default function GuidePage() {
  const last = useNavStore((s) => s.last);
  const profiles = useProfileStore((s) => s.profiles);
  const pid = profiles.some((p) => p.id === last) ? last : (profiles[0]?.id || "");
  const to = (module: string) => (pid ? `/p/${pid}/${module}` : "/hall");

  const steps = [
    { title: "新建求职档案", desc: "填写名称与目标岗位方向，一份档案贯穿全部模块。", href: "/hall#new" },
    { title: "改出一版能投的简历", desc: "结构化填写经历，补一寸照、调纸张，预览并导出 PDF。", href: to("resume") },
    { title: "先拷打，再投递", desc: "让 AI 按条目追问，拿到守住 / 击穿 / 存疑的结案报告。", href: to("grill") },
    { title: "按缺口补课并复测", desc: "把差距整理成补课清单，补完再拷打；投递过程记进台账与看板。", href: to("growth") },
  ];

  return (
    <div className="page-pad mx-auto max-w-4xl px-4 pb-16 sm:px-6">
      <header className="rise">
        <h1 className="text-3xl font-semibold tracking-tight">使用指南</h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted">
          一条闭环：建档 → 改简历 → 拷打 → 补课 → 投递 → 再拷打。下面按「怎么开始」和「每个模块干什么」展开，
          数据与密钥都留在你自己的设备上。
        </p>
      </header>

      <section className="mt-8">
        <SectionHead title="快速开始" hint={pid ? "已选档案，可直接进入" : "还没有档案？第一步就是建档"} />
        <ol className="card mt-3 divide-y divide-line/40 overflow-hidden">
          {steps.map((s, i) => (
            <li key={s.title}>
              <Link to={s.href} className="group flex items-center gap-4 px-4 py-3.5 transition hover:bg-bg/60">
                <span className="w-6 shrink-0 font-mono text-[11px] text-muted">{String(i + 1).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{s.title}</span>
                  <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{s.desc}</span>
                </span>
                <span className="shrink-0 text-[12px] text-muted transition group-hover:text-accent">进入 ›</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-9">
        <SectionHead title="模块手册" hint="点卡片直达" />
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((m, i) => (
            <Link
              key={m.key}
              to={to(m.key)}
              className="card card-hover rise group flex flex-col p-4"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold tracking-tight">{m.label}</h3>
                <span className="text-[11px] text-muted transition group-hover:text-accent">打开 ›</span>
              </div>
              <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{m.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-9">
        <SectionHead title="真实模型（可选）" />
        <div className="card mt-3 p-5">
          <p className="text-[13px] leading-relaxed text-muted">
            不配置模型时，拷打与面试使用离线确定性引擎：流程完整、不联网、不消耗额度，但措辞固定。
            在设置页填入任意 OpenAI 兼容服务商的地址、Key 与模型后，由浏览器直连并流式输出；Key 只存此浏览器的 localStorage。
          </p>
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            本地完整版同样可在「设置 → 模型服务」直接热切换百炼 / DeepSeek / Kimi / GLM / SiliconFlow / Ollama（免改 <code className="rounded bg-bg px-1.5 py-0.5 font-mono text-[11px]">.env</code> 与重启，密钥仅存本机 SQLite 且脱敏不导出），也兼容原有的 <code className="rounded bg-bg px-1.5 py-0.5 font-mono text-[11px]">backend/app/.env</code>。
          </p>
          <Link to="/settings" className="btn-soft mt-4">去设置模型服务</Link>
        </div>
      </section>

      <section className="mt-9">
        <SectionHead title="常见问题" />
        <div className="card mt-3 divide-y divide-line/40 px-4">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-medium marker:hidden [&::-webkit-details-marker]:hidden">
                {f.q}
                <span className="details-caret text-muted">＋</span>
              </summary>
              <p className="mt-2 pr-6 text-[12.5px] leading-relaxed text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mt-9">
        <details className="card px-4 py-3">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 marker:hidden [&::-webkit-details-marker]:hidden">
            <span className="text-[13px] font-medium">能力清单与进度</span>
            <span className="text-[11px] text-held">
              {NEXT.length > 0 ? `已落地 ${BUILT.length} · 规划中 ${NEXT.length}` : `已全部落地 ${BUILT.length} 项`}
            </span>
            <span className="ml-auto text-[11px] text-muted details-when-closed">展开查看</span>
            <span className="details-caret text-[12px] text-muted">＋</span>
          </summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {BUILT.map((name) => (
              <div key={name} className="flex items-center justify-between gap-3 rounded-xl bg-bg/60 px-3 py-2 text-[12px]">
                <span>{name}</span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-held">
                  <span className="h-1 w-1 rounded-full bg-held" />已落地
                </span>
              </div>
            ))}
            {NEXT.map((name) => (
              <div key={name} className="flex items-center justify-between gap-3 rounded-xl bg-bg/60 px-3 py-2 text-[12px] text-muted">
                <span>{name}</span>
                <span className="tag shrink-0">规划中</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted/80">只列已实现与明确规划中的能力，不承诺未定项。</p>
        </details>
      </section>

      <div className="mt-10 flex flex-wrap items-center gap-3 border-t border-line/50 pt-5">
        <Link to="/hall" className="btn-ghost">← 返回档案馆</Link>
        {pid && <Link to={`/p/${pid}/resume`} className="text-[12px] text-accent hover:underline">回到简历工坊</Link>}
        <Link to="/about" className="ml-auto text-[11px] text-muted hover:text-ink">原创声明</Link>
      </div>
    </div>
  );
}
