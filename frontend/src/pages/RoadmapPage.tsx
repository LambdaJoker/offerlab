import { Link } from "react-router-dom";

const BUILT = [
  { name: "面试复盘", desc: "录入真实面试被问倒的题 → 更新缺口模型 → 精选库定向补课。", tag: "已落地 · 面试复盘" },
  { name: "自我介绍 / 求职信生成", desc: "基于共享档案 + JD 一键生成，STAR 结构 + 量化口径，成果只来自简历。", tag: "已落地 · 文案生成" },
  { name: "语音拷打", desc: "Web Speech API 朗读面试官问题（zh-CN），拷打室顶栏开关。", tag: "已落地 · 拷打室" },
];

const NEXT = [
  { name: "多模态简历解析", desc: "上传 PDF/图片简历自动结构化入库（OCR + 版面分析）。", tag: "规划中" },
  { name: "投递追踪自动化", desc: "对接招聘平台状态，看板自动流转 + 提醒。", tag: "规划中" },
];

export default function RoadmapPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <header className="rise">
        <h1 className="text-3xl font-semibold tracking-tight">Roadmap · 演进规划</h1>
        <p className="mt-2 text-muted">M2 闭环已保底；P2 彩蛋模块已全部落地，均复用现有引擎与共享档案。进入任一档案即可使用。</p>
      </header>

      <h2 className="mt-8 text-lg font-semibold text-held">P2 · 已落地</h2>
      <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {BUILT.map((m) => (
          <div key={m.name} className="card card-hover rise border-held/30 p-5">
            <div className="flex items-center justify-between">
              <span className="font-semibold">{m.name}</span>
              <span className="rounded-full bg-held/10 px-2 py-0.5 text-[11px] font-medium text-held">{m.tag}</span>
            </div>
            <p className="mt-2 text-sm text-muted">{m.desc}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-8 text-lg font-semibold text-muted">后续 · 规划中</h2>
      <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {NEXT.map((m) => (
          <div key={m.name} className="card rise p-5 opacity-80">
            <div className="flex items-center justify-between">
              <span className="font-semibold">{m.name}</span>
              <span className="tag">{m.tag}</span>
            </div>
            <p className="mt-2 text-sm text-muted">{m.desc}</p>
          </div>
        ))}
      </div>

      <Link to="/hall" className="btn-soft mt-8 inline-flex">← 返回档案馆</Link>
    </div>
  );
}