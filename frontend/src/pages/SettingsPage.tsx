import { isWebDemo } from "../lib/mode";
import { ask } from "../store/ui";
import BackupCard from "../components/settings/BackupCard";
import LocalBackupCard from "../components/settings/LocalBackupCard";
import ModelCard from "../components/settings/ModelCard";

function LocalKeyCard() {
  return (
    <section className="card rise p-5 sm:p-6">
      <h2 className="text-lg font-semibold tracking-tight">模型服务</h2>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        本地完整版的密钥配置在 <code className="rounded bg-bg px-1.5 py-0.5 font-mono text-[11.5px]">backend/app/.env</code> 的
        <code className="ml-1 rounded bg-bg px-1.5 py-0.5 font-mono text-[11.5px]">DASHSCOPE_API_KEY</code>（百炼 Qwen），
        由后端持有，浏览器不接触密钥。不填 Key 时自动使用离线确定性 mock，闭环仍可完整演示。
      </p>
      <p className="mt-2 text-[12px] leading-relaxed text-muted">
        「浏览器直连任意服务商」的配置页仅在线演示版提供：密钥存访客自己的 localStorage，请求不经过任何中间服务器。
      </p>
    </section>
  );
}

function PrivacyCard() {
  const onReset = async () => {
    const ok = await ask({
      title: "重置演示数据？",
      body: "将清除此浏览器中的全部档案、会话、台账与看板数据，刷新后回到初始示例档案。密钥配置不受影响。建议先在上方「数据备份」导出 JSON 备份。",
      confirmLabel: "重置演示数据",
      danger: true,
    });
    if (!ok) return;
    localStorage.removeItem("offerlab-webdemo-v3");
    localStorage.removeItem("offerlab-last-profile");
    location.reload();
  };
  const items = isWebDemo
    ? [
        "全部业务数据（档案 / 简历版本 / 会话 / 台账 / 看板）只存此浏览器 localStorage（offerlab-webdemo-v3），不上传任何服务器。",
        "模型密钥只存此浏览器 localStorage（offerlab-llm-v1）；启用后请求由浏览器直连服务商，OfferLab 无中间服务器、不经手密钥与对话。",
        "清除浏览器站点数据即全部消失；可在「数据备份」导出全部数据 JSON 带走，换浏览器再导入。",
        "JD 池为抓取快照（2026-11-17），在线版不做实时抓取；粘贴导入可用。",
      ]
    : [
        "全部业务数据只存本地 SQLite（backend 目录单文件），无登录、无账号、不上传任何第三方。",
        "API Key 仅存本地 backend/app/.env；可在「数据备份」导出全部数据 JSON 带走。",
        "考点清单与怀疑度只存服务端，前端只见内心 OS 摘要（防背题）。",
      ];
  return (
    <section className="card rise p-5 sm:p-6" style={{ animationDelay: "120ms" }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">数据与隐私</h2>
        {isWebDemo && (
          <button type="button" className="btn-danger" onClick={onReset}>重置演示数据</button>
        )}
      </div>
      <ul className="mt-4 space-y-2.5 rounded-xl bg-bg/50 px-4 py-3.5 text-[12.5px] leading-relaxed text-muted">
        {items.map((t) => (
          <li key={t} className="flex gap-2.5">
            <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-muted/50" />
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function SettingsPage() {
  return (
    <div className="page-pad mx-auto max-w-4xl px-4 pb-16 sm:px-6">
      <header className="rise pb-5">
        <h1 className="text-2xl font-semibold tracking-tight">设置</h1>
        <p className="mt-1 text-[13px] text-muted">模型与数据，都在你自己的设备上。</p>
      </header>
      <div className="space-y-4">
        {isWebDemo ? <ModelCard /> : <LocalKeyCard />}
        {isWebDemo ? <BackupCard /> : <LocalBackupCard />}
        <PrivacyCard />
      </div>
    </div>
  );
}
