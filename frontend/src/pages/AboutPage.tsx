import { Link } from "react-router-dom";
import Logo from "../components/Logo";

const DEPENDENCIES = ["React", "React Router", "Zustand", "Vite", "Tailwind CSS", "FastAPI", "SQLAlchemy", "Pydantic", "sse-starlette", "aiosqlite", "uvicorn"];

const SECTIONS: { title: string; paras: string[] }[] = [
  {
    title: "一、作品构成与原创范围",
    paras: [
      "「OfferLab · AI 求职兵工厂」为天池大赛个人参赛作品。除本文明确列出的开源依赖与外部引用外，界面设计、Logo（深色圆角徽记上、由验证勾与上升箭头合成的记号）、组件与引擎代码、产品文案，均由作者独立完成。",
      "Logo 为本项目专门绘制，随站点一同发布（favicon 与站内标记同源），未套用任何现成商标、图标库或第三方素材。",
    ],
  },
  {
    title: "二、开源依赖与许可证",
    paras: [
      "本项目基于以下开源项目构建，均遵循其各自的开源许可证（如 MIT / Apache-2.0 / BSD / PSF 等），作者仅在其许可范围内使用：",
    ],
  },
  {
    title: "三、外部引用与数据说明",
    paras: [
      "「成长档案」中的 B 站课程仅引用公开页面链接，以及接口返回的标题、UP 主、集数与学时，不转载视频内容；库外缺口只给出搜索关键词，不编造资源链接。",
      "「实习雷达」中的招聘信息（JD）来自公开页面抓取快照或用户手动粘贴导入，仅用于匹配演示，不构成转载；对受限来源在页面中如实标注原因。",
      "演示档案（含「张三」等示例）中的姓名、院校、公司、投递记录均为虚构示例，不对应任何真实个人或真实求职记录。",
      "页脚的「全站累计访问」由第三方公共计数服务 abacus（abacus.jasoncameron.dev）提供，仅记录页面打开次数，不收集访客身份信息；本机访问曲线仅保存在访客浏览器的 localStorage，不上传服务器。",
    ],
  },
  {
    title: "四、生成式 AI 使用说明",
    paras: [
      "拷打、模拟面试等对话内容，可由用户自行配置的大模型服务（如阿里云百炼、DeepSeek 等）实时生成；密钥仅保存在用户浏览器本地，不上传服务器。在线演示版默认使用离线 mock 引擎，并在页面中如实标注。",
      "开发过程中使用了 AI 编程助手辅助编码、调试与文案润色，最终内容由作者审校并对真实性负责；「诚实呈现」「零幻觉资源」是作者主动设定的产品约束。",
    ],
  },
  {
    title: "五、数据与隐私",
    paras: [
      "本站无账号体系。本地版数据保存在本机 SQLite；在线演示版数据保存在访客浏览器的 localStorage，不上传服务器，简历可随时导出 JSON 带走。清除浏览器数据或使用设置页的「重置演示数据」会删除本地内容。",
    ],
  },
  {
    title: "六、使用许可与免责",
    paras: [
      "未经作者书面许可，不得复制、转载、镜像或商业使用本作品及 Logo，大赛评审、展示与学习交流除外。",
      "站内 AI 建议仅作求职准备参考，不构成任何录用或薪资承诺。如对声明内容有疑问，可通过大赛组委会联系作者。",
    ],
  },
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-10 sm:px-6">
      <section className="rise">
        <Logo size={64} className="drop-shadow-sm" />
        <p className="label mt-5">原创声明 · Original Work Statement</p>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">关于本作品与它的边界</h1>
        <p className="mt-3 max-w-2xl text-[13px] leading-7 text-muted">
          这份声明说明作品的原创范围、使用的开源依赖、外部引用与 AI 使用方式，以及数据与使用许可。写下来，是为了让评分与展示有据可查。
        </p>
      </section>

      <div className="mt-8 space-y-3">
        {SECTIONS.map((s, i) => (
          <section key={s.title} className="card rise p-5" style={{ animationDelay: `${80 + i * 40}ms` }}>
            <h2 className="text-sm font-semibold tracking-tight">{s.title}</h2>
            {s.paras.map((p) => (
              <p key={p.slice(0, 12)} className="mt-2 text-[13px] leading-7 text-ink/75">{p}</p>
            ))}
            {i === 1 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {DEPENDENCIES.map((d) => (
                  <span key={d} className="rounded-full border border-line/60 bg-bg px-2.5 py-0.5 font-mono text-[11px] text-muted">{d}</span>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      <section className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line/50 bg-surface/70 px-5 py-4 text-xs text-muted">
        <span>© 2026 OfferLab · 作者保留所有权利 · 最后更新 2026-12</span>
        <Link to="/hall" className="font-medium text-accent hover:underline">回到档案馆 ›</Link>
      </section>
    </div>
  );
}
