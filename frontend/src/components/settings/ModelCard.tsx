import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { PROVIDERS, providerById, useLlmStore } from "../../store/llm";
import { ask, toast } from "../../store/ui";

type Probe = "unknown" | "checking" | "ok" | "blocked";

function StateChip({ tone, children }: { tone: "on" | "warn" | "off"; children: ReactNode }) {
  const cls =
    tone === "on" ? "bg-held/10 text-held"
    : tone === "warn" ? "bg-warn/10 text-warn"
    : "bg-bg text-muted";
  const dot = tone === "on" ? "bg-held" : tone === "warn" ? "bg-warn" : "bg-muted/60";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {children}
    </span>
  );
}

export default function ModelCard() {
  const { enabled, providerId, baseUrl, apiKey, model, patch, applyProvider, clearKey } = useLlmStore();
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [modelMsg, setModelMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [probe, setProbe] = useState<Probe>("unknown");
  const [testing, setTesting] = useState(false);
  const [testOut, setTestOut] = useState("");
  const [testErr, setTestErr] = useState("");
  const [lastTest, setLastTest] = useState<"ok" | "err" | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const outRef = useRef<HTMLDivElement>(null);

  const preset = providerById(providerId);
  const cfg = () => ({ baseUrl: baseUrl.trim().replace(/\/+$/, ""), apiKey: apiKey.trim(), model: model.trim() });

  const missing = [
    !baseUrl.trim() && "接口地址",
    !apiKey.trim() && "API Key",
    !model.trim() && "模型",
  ].filter(Boolean) as string[];
  const ready = missing.length === 0;
  const hasKey = !!apiKey.trim();

  const runProbe = useCallback(async (url: string) => {
    if (!url.trim()) { setProbe("unknown"); return; }
    setProbe("checking");
    const { probeDirect } = await import("../../webdemo/llm");
    setProbe((await probeDirect(url.trim())) ? "ok" : "blocked");
  }, []);

  useEffect(() => { runProbe(useLlmStore.getState().baseUrl); }, [providerId, runProbe]);

  useEffect(() => {
    outRef.current?.scrollTo({ top: outRef.current.scrollHeight });
  }, [testOut, testing]);

  const fetchModels = async () => {
    const c = cfg();
    if (!c.baseUrl || !c.apiKey) { setModelMsg({ text: "先填接口地址与密钥", ok: false }); return; }
    setFetching(true); setModelMsg(null);
    try {
      const { listModels } = await import("../../webdemo/llm");
      const ids = await listModels(c);
      setModels(ids);
      setModelMsg({ text: `获取到 ${ids.length} 个可用模型，点上方标签即可选用`, ok: true });
      if (!model.trim()) patch({ model: ids[0] });
    } catch (e) {
      setModelMsg({ text: (e as Error).message, ok: false });
    } finally { setFetching(false); }
  };

  const runTest = async () => {
    const c = cfg();
    if (!ready) { setTestErr("先填全接口地址、密钥与模型"); return; }
    setTesting(true); setTestOut(""); setTestErr(""); setLastTest(null); setLatency(null); setModelMsg(null);
    const t0 = performance.now();
    let firstAt = 0;
    let got = 0;
    try {
      const { chatStream, helloMsgs } = await import("../../webdemo/llm");
      for await (const t of chatStream(c, helloMsgs())) {
        if (!firstAt) { firstAt = Math.round(performance.now() - t0); setLatency(firstAt); }
        got += t.length;
        setTestOut((s) => s + t);
      }
      if (!got) throw new Error("服务商返回空内容");
      setLastTest("ok");
    } catch (e) {
      setTestErr((e as Error).message);
      setLastTest("err");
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
    setModels([]); setTestOut(""); setTestErr(""); setLastTest(null); setLatency(null); setModelMsg(null);
    toast("密钥已清除，真实模型已关闭", { tone: "warn" });
  };

  return (
    <section className="card rise p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">模型服务</h2>
        {enabled
          ? <StateChip tone={ready ? "on" : "warn"}>{ready ? "已启用" : "待补全"}</StateChip>
          : <StateChip tone="off">离线引擎</StateChip>}
      </div>
      <p className="mt-1 max-w-[52ch] text-[12px] leading-relaxed text-muted">
        启用后，简历拷打与模拟面试由浏览器直连服务商，流式输出；未启用或调用失败时使用离线引擎。
        改动实时保存在此浏览器。
      </p>

      <p className="mt-3 text-[11px] text-muted/80">选服务商 → 填接口与 Key → 获取模型 → 测试连接</p>

      <div className="mt-4 h-px bg-line/40" />

      <div className="mt-4">
        <span className="label">服务商</span>
        <div className="mt-1.5 grid gap-4 sm:grid-cols-2">
          <select
            className="input"
            value={providerId}
            onChange={(e) => { applyProvider(e.target.value); setModels([]); setModelMsg(null); setLastTest(null); }}
          >
            {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <div className="flex h-[38px] items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px]">
              <span className={`h-1.5 w-1.5 rounded-full ${
                probe === "ok" ? "bg-held" : probe === "blocked" ? "bg-seal" : probe === "checking" ? "animate-pulse bg-warn" : "bg-line"
              }`} />
              <span className={probe === "ok" ? "text-held" : probe === "blocked" ? "text-seal" : "text-muted"}>
                {probe === "ok" ? "浏览器可直连" : probe === "blocked" ? "被 CORS 拦截" : probe === "checking" ? "探测中…" : "未探测"}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <button type="button" className="text-[11px] text-muted transition hover:text-ink" onClick={() => runProbe(baseUrl)}>
                重新探测
              </button>
              {preset.consoleUrl && (
                <a href={preset.consoleUrl} target="_blank" rel="noreferrer" className="text-[11px] text-accent hover:underline">
                  控制台 ›
                </a>
              )}
            </span>
          </div>
        </div>
        {probe === "blocked" && (
          <p className="mt-2 rounded-lg bg-warn/5 px-3 py-2 text-[11px] leading-relaxed text-warn">
            该服务商未对浏览器开放跨域访问，启用后会回退离线引擎。可换一个服务商，或用本地完整版走后端调用。
          </p>
        )}
      </div>

      <div className="mt-5 h-px bg-line/40" />

      <div className="mt-4 space-y-4">
        <label className="flex flex-col gap-1.5">
          <span className="label">接口地址（OpenAI 兼容，含 /v1）</span>
          <input
            className="input font-mono text-[12px]"
            value={baseUrl}
            placeholder="https://…/v1"
            onChange={(e) => patch({ baseUrl: e.target.value })}
            onBlur={() => runProbe(baseUrl)}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="flex items-baseline justify-between gap-2">
            <span className="label">API Key</span>
            <span className="text-[11px] text-muted/80">{hasKey ? "已保存 · 仅此浏览器" : "只存此浏览器，勿在公共电脑填写"}</span>
          </span>
          <div className="relative">
            <input
              className="input pr-[4.5rem] font-mono text-[12px]"
              type={showKey ? "text" : "password"}
              value={apiKey}
              placeholder={preset.keyHint}
              autoComplete="off"
              onChange={(e) => patch({ apiKey: e.target.value })}
            />
            <button
              type="button"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full px-2.5 py-1 text-[11px] text-muted transition hover:bg-bg hover:text-ink"
              onClick={() => setShowKey((v) => !v)}
            >
              {showKey ? "隐藏" : "显示"}
            </button>
          </div>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="flex items-baseline justify-between gap-2">
            <span className="label">模型</span>
            <button
              type="button"
              className="text-[11px] text-accent transition hover:underline disabled:opacity-40"
              disabled={fetching}
              onClick={fetchModels}
            >
              {fetching ? "获取中…" : "从服务商获取可用模型 ›"}
            </button>
          </span>
          <input
            className="input font-mono text-[12px]"
            value={model}
            list="llm-model-list"
            placeholder="如 qwen-plus"
            onChange={(e) => patch({ model: e.target.value })}
          />
          <datalist id="llm-model-list">{models.map((m) => <option key={m} value={m} />)}</datalist>
        </label>

        {models.length > 0 && (
          <div className="max-h-28 overflow-y-auto rounded-xl border border-line/50 bg-bg/50 p-2.5">
            <div className="flex flex-wrap gap-1.5">
              {models.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => patch({ model: m })}
                  className={`rounded-full border px-2.5 py-1 font-mono text-[11px] transition ${
                    m === model
                      ? "border-accent/60 bg-accent/10 text-accent"
                      : "border-line/60 bg-surface text-muted hover:border-line hover:text-ink"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        )}
        {modelMsg && (
          <p className={`text-[11px] leading-relaxed ${modelMsg.ok ? "text-held" : "text-seal"}`}>{modelMsg.text}</p>
        )}
      </div>

      <div className="mt-5 rounded-xl bg-bg px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-medium">启用真实模型</div>
            <div className="mt-0.5 text-[11px] text-muted">拷打 / 面试流式调用；关闭时全程离线引擎</div>
          </div>
          <button type="button" role="switch" aria-checked={enabled} aria-label="启用真实模型"
            className="switch" data-on={enabled} onClick={() => patch({ enabled: !enabled })}><span /></button>
        </div>
        {enabled && !ready && (
          <p className="mt-2 text-[11px] leading-relaxed text-warn">还缺 {missing.join("、")}，启用状态下会回退离线引擎。</p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={testing || !ready} onClick={runTest}
          title={ready ? undefined : "先补全接口地址、API Key 与模型"}>
          {testing ? "流式测试中…" : "测试流式连接"}
        </button>
        <button
          type="button"
          className="rounded-full px-3 py-1.5 text-[13px] text-seal/90 transition hover:bg-seal/10 disabled:opacity-40"
          disabled={!hasKey && !enabled}
          onClick={onClear}
        >
          清除密钥并关闭
        </button>
        <span className="text-[11px] text-muted/80">
          {ready ? "测试会真实调用一次，消耗少量 token" : "补全上方配置后可测试"}
        </span>
      </div>

      {(testOut || testErr || testing) && (
        <div className="mt-3 overflow-hidden rounded-xl border border-line/60">
          <div className="flex items-center justify-between border-b border-line/50 bg-bg/60 px-3 py-2">
            <span className="label">流式预览</span>
            <span className="flex items-center gap-2">
              {latency != null && <span className="tag">首字 {latency} ms</span>}
              {lastTest === "ok" && <StateChip tone="on">连接通过</StateChip>}
              {lastTest === "err" && <StateChip tone="warn">连接失败</StateChip>}
            </span>
          </div>
          <div ref={outRef} className="max-h-48 overflow-y-auto bg-surface px-3.5 py-2.5">
            {(testOut || testing) && (
              <p aria-live="polite" className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed">
                {testOut}{testing && <span className="text-accent">▌</span>}
              </p>
            )}
            {testErr && <p className="text-[12px] leading-relaxed text-seal">{testErr}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
