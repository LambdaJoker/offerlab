import { isWebDemo } from "../lib/mode";
import { ask } from "../store/ui";
import BackupCard from "../components/settings/BackupCard";
import LocalBackupCard from "../components/settings/LocalBackupCard";
import LocalModelCard from "../components/settings/LocalModelCard";
import ModelCard from "../components/settings/ModelCard";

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
        "支持网页导入 PDF / Word (.docx) / Markdown / JSON 简历文件，文件均在本地浏览器内离线提取解析；在线版与本地完整版全量 JSON 备份可双向互导。",
        "JD 池内置真实抓取快照，受限站点可使用「网页采集小书签」或直接粘贴正文导入。",
      ]
    : [
        "全部业务数据只存本地 SQLite（backend 目录单文件），无登录、无账号、不上传任何第三方。",
        "模型 API Key 与邮箱 IMAP 授权码仅存本机（SQLite 或 backend/app/.env），前端读取时全程脱敏，且导出全量 JSON 备份时自动剥离所有密钥。",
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
        {isWebDemo ? <ModelCard /> : <LocalModelCard />}
        {isWebDemo ? <BackupCard /> : <LocalBackupCard />}
        <PrivacyCard />
      </div>
    </div>
  );
}
