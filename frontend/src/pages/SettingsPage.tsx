import { useCallback, useEffect, useState } from "react";
import { isWebDemo } from "../lib/mode";
import { PROVIDERS, providerById, useLlmStore } from "../store/llm";
import { ask, toast } from "../store/ui";

type Probe = "unknown" | "checking" | "ok" | "blocked";

function ModelCard() {
  const { enabled, providerId, baseUrl, apiKey, model, patch, applyProvider, clearKey } = useLlmStore();
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [modelMsg, setModelMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [probe, setProbe] = useState<Probe>("unknown");
  const [testing, setTesting] = useState(false);
  const [testOut, setTestOut] = useState("");
  const [testErr, setTestErr] = useState("");

  const preset = providerById(providerId);
  const cfg = () => ({ baseUrl: baseUrl.trim().replace(/\/+$/, ""), apiKey: apiKey.trim(), model: model.trim() });

  const runProbe = useCallback(async (url: string) => {
    if (!url.trim()) { setProbe("unknown"); return; }
    setProbe("checking");
    const { probeDirect } = await import("../webdemo/llm");
    setProbe((await probeDirect(url.trim())) ? "ok" : "blocked");
  }, []);

  useEffect(() => { runProbe(baseUrl); }, [providerId, runProbe]);

  const fetchModels = async () => {
    const c = cfg();
    if (!c.baseUrl || !c.apiKey) { setModelMsg({ text: "先填接口地址与密钥", ok: false }); return; }
    setFetching(true); setModelMsg(null);
    try {
      const { listModels } = await import("../webdemo/llm");
      const ids = await listModels(c);
      setModels(ids);
      setModelMsg({ text: `获取到 ${ids.length} 个可用模型，可在模型栏下拉选择`, ok: true });
      if (!model.trim()) patch({ model: ids[0] });
    } catch (e) {
      setModelMsg({ text: (e as Error).message, ok: false });
    } finally { setFetching(false); }
  };

  const runTest = async () => {
    const c = cfg();
    if (!c.baseUrl || !c.apiKey || !c.model) { setTestErr("先填全接口地址、密钥与模型"); return; }
    setTesting(true); setTestOut(""); setTestErr("");
    try {
      const { chatStream, helloMsgs } = await import("../webdemo/llm");
      for await (const t of chatStream(c, helloMsgs())) setTestOut((s) => s + t);
    } catch (e) {
      setTestErr((e as Error).message);
    } finally { setTesting(false); }
  };

  const onClear = async () => {
    const ok = await ask({
      title: "清除密钥并关闭真实模型？",
      body: "密钥将从此浏览器的 localStorage 删除，拷打/面试回到离线引擎。此操作不影响你的档案数据。",
      confirmLabel: "清除密钥",
      danger: true,
    });
    if (!ok) return;
    clearKey();
    setModels([]); setTestOut(""); setTestErr("");
    toast("密钥已清除，真实模型已关闭", { tone: "warn" });
  };

  return (
    <section className="card rise p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">模型服务</h2>
        <span className="text-[11px] text-muted">改动实时保存到此浏览器 · offerlab-llm-v1</span>
      </div>
      <p className="mt-1 text-[12px] leading-relaxed text-muted">
        启用后，简历拷打 / 模拟面试由浏览器直连你配置的服务商，流式输出；
        未启用或调用失败时使用离线引擎并明确提示。导演规则与防线数学始终在本地。
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="label">服务商预设</span>
          <select className="input" value={providerId} onChange={(e) => { applyProvider(e.target.value); setModels([]); setModelMsg(null); }}>
            {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="label">浏览器直连（实测）</span>
          <div className="flex h-[38px] items-center gap-2">
            {probe === "checking" && <span className="tag">探测中…</span>}
            {probe === "ok" && <span className="seal-stamp held">可直连</span>}
            {probe === "blocked" && <span className="seal-stamp broken">被 CORS 拦截</span>}
            {probe === "unknown" && <span className="tag">未探测</span>}
            {preset.consoleUrl && (
              <a href={preset.consoleUrl} target="_blank" rel="noreferrer" className="text-[12px] text-accent hover:underline">
                去控制台拿 Key ›
              </a>
            )}
          </div>
        </div>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="label">接口地址（OpenAI 兼容，含 /v1）</span>
          <input className="input font-mono text-[12px]" value={baseUrl} placeholder="https://…/v1"
            onChange={(e) => patch({ baseUrl: e.target.value })} onBlur={() => runProbe(baseUrl)} />
        </label>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="label">API Key（只存此浏览器，明文 localStorage，勿在公共电脑配置）</span>
          <div className="flex gap-2">
            <input className="input font-mono text-[12px]" type={showKey ? "text" : "password"} value={apiKey}
              placeholder={preset.keyHint} autoComplete="off" onChange={(e) => patch({ apiKey: e.target.value })} />
            <button type="button" className="btn-ghost shrink-0 px-3" onClick={() => setShowKey((v) => !v)}>
              {showKey ? "隐藏" : "显示"}
            </button>
          </div>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label">模型</span>
          <input className="input font-mono text-[12px]" value={model} list="llm-model-list" placeholder="如 qwen-plus"
            onChange={(e) => patch({ model: e.target.value })} />
          <datalist id="llm-model-list">{models.map((m) => <option key={m} value={m} />)}</datalist>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="label">可用模型</span>
          <button type="button" className="btn-soft h-[38px]" disabled={fetching} onClick={fetchModels}>
            {fetching ? "获取中…" : "一键获取可用模型"}
          </button>
        </div>
      </div>
      {modelMsg && (
        <p className={`mt-2 text-[12px] ${modelMsg.ok ? "text-held" : "text-seal"}`}>{modelMsg.text}</p>
      )}

      <div className="mt-5 flex items-center justify-between gap-3 rounded-xl bg-bg px-4 py-3">
        <div>
          <div className="text-sm font-medium">启用真实模型</div>
          <div className="mt-0.5 text-[11px] text-muted">拷打 / 面试流式调用上述模型</div>
        </div>
        <button type="button" className="switch" data-on={enabled} onClick={() => patch({ enabled: !enabled })}><span /></button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary" disabled={testing} onClick={runTest}>
          {testing ? "流式测试中…" : "测试流式连接"}
        </button>
        <button type="button" className="btn-danger" onClick={onClear}>清除密钥并关闭</button>
      </div>
      {(testOut || testErr || testing) && (
        <div className="mt-3 rounded-xl border border-line/60 bg-bg p-3">
          <div className="label mb-1.5">流式预览</div>
          <p className="min-h-5 whitespace-pre-wrap font-mono text-[12px] leading-relaxed">
            {testOut}{testing && <span className="text-accent">▌</span>}
          </p>
          {testErr && <p className="mt-1.5 text-[12px] text-seal">{testErr}</p>}
        </div>
      )}
    </section>
  );
}

function LocalKeyCard() {
  return (
    <section className="card rise p-5 sm:p-6">
      <h2 className="text-lg font-semibold tracking-tight">模型服务</h2>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        本地完整版的密钥配置在 <span className="font-mono text-[12px]">backend/app/.env</span> 的
        <span className="font-mono text-[12px]"> DASHSCOPE_API_KEY</span>（百炼 Qwen），由后端持有，浏览器不接触密钥。
        不填 Key 时自动使用离线确定性 mock，闭环仍可完整演示。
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
      body: "将清除此浏览器中的全部档案、会话、台账与看板数据，刷新后回到初始示例档案。密钥配置不受影响。建议先在简历工坊导出 JSON 备份。",
      confirmLabel: "重置演示数据",
      danger: true,
    });
    if (!ok) return;
    localStorage.removeItem("offerlab-webdemo-v3");
    location.reload();
  };
  return (
    <section className="card rise p-5 sm:p-6" style={{ animationDelay: "120ms" }}>
      <h2 className="text-lg font-semibold tracking-tight">数据与隐私</h2>
      <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-muted">
        {isWebDemo ? (
          <>
            <li>· 全部业务数据（档案 / 简历版本 / 会话 / 台账 / 看板）只存此浏览器 localStorage（offerlab-webdemo-v3），不上传任何服务器。</li>
            <li>· 模型密钥只存此浏览器 localStorage（offerlab-llm-v1）；启用后请求由浏览器直连服务商，OfferLab 无中间服务器、不经手密钥与对话。</li>
            <li>· 清除浏览器站点数据即全部消失；简历可在简历工坊导出 JSON 带走。</li>
            <li>· JD 池为抓取快照（2026-11-17），在线版不做实时抓取；粘贴导入可用。</li>
          </>
        ) : (
          <>
            <li>· 全部业务数据只存本地 SQLite（backend 目录单文件），无登录、无账号、不上传任何第三方。</li>
            <li>· API Key 仅存本地 backend/app/.env；简历可随时导出 JSON 带走。</li>
            <li>· 考点清单与怀疑度只存服务端，前端只见内心 OS 摘要（防背题）。</li>
          </>
        )}
      </ul>
      {isWebDemo && (
        <button type="button" className="btn-danger mt-4" onClick={onReset}>重置演示数据</button>
      )}
    </section>
  );
}

export default function SettingsPage() {
  return (
    <div className="page-pad mx-auto max-w-3xl px-4 pb-16 sm:px-6">
      <header className="rise pb-5">
        <h1 className="text-2xl font-semibold tracking-tight">设置</h1>
        <p className="mt-1 text-[13px] text-muted">模型与数据，都在你自己的设备上。</p>
      </header>
      <div className="space-y-4">
        {isWebDemo ? <ModelCard /> : <LocalKeyCard />}
        <PrivacyCard />
      </div>
    </div>
  );
}