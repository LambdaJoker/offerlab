import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { toast } from "../../store/ui";

interface Preset {
  id: string;
  name: string;
  base_url: string;
  model_chat: string;
  model_report: string;
  model_vision: string;
  hint: string;
}

interface ServerLlmConfig {
  enabled: boolean;
  provider_id: string;
  base_url: string;
  model_chat: string;
  model_report: string;
  model_vision: string;
  has_api_key: boolean;
  env_has_key: boolean;
  active_source: "ui" | "env" | "mock";
  active_model: string;
  has_vision: boolean;
  presets: Preset[];
}

export default function LocalModelCard() {
  const [cfg, setCfg] = useState<ServerLlmConfig | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);

  useEffect(() => {
    api.get<ServerLlmConfig>("/llm/config").then(setCfg).catch(() => {});
  }, []);

  if (!cfg) {
    return <section className="card h-48 animate-pulse p-5 sm:p-6" />;
  }

  const curPreset = cfg.presets.find((p) => p.id === cfg.provider_id);

  const pickPreset = (p: Preset) => {
    setModels([]);
    setCfg({
      ...cfg,
      provider_id: p.id,
      base_url: p.base_url || cfg.base_url,
      model_chat: p.model_chat || cfg.model_chat,
      model_report: p.model_report || p.model_chat || cfg.model_report,
      model_vision: p.model_vision,
    });
  };

  const save = async (nextEnabled?: boolean) => {
    setSaving(true);
    try {
      const saved = await api.put<ServerLlmConfig>("/llm/config", {
        enabled: nextEnabled ?? cfg.enabled,
        provider_id: cfg.provider_id,
        base_url: cfg.base_url,
        api_key: apiKey.trim() ? apiKey.trim() : undefined,
        model_chat: cfg.model_chat,
        model_report: cfg.model_report || cfg.model_chat,
        model_vision: cfg.model_vision,
      });
      setCfg(saved);
      setApiKey("");
      window.dispatchEvent(new Event("offerlab-llm-changed"));
      toast(
        saved.active_source === "ui"
          ? `已启用真实模型（${saved.active_model}），无需重启后端立即生效`
          : saved.active_source === "env"
            ? "已切回 .env 默认模型配置"
            : "已保存并切回离线确定性 mock 引擎",
        { tone: "ok" },
      );
    } catch (e) {
      toast(`保存失败：${(e as Error).message}`, { tone: "warn" });
    } finally {
      setSaving(false);
    }
  };

  const clearSavedKey = async () => {
    setSaving(true);
    try {
      const saved = await api.put<ServerLlmConfig>("/llm/config", {
        enabled: false,
        provider_id: cfg.provider_id,
        base_url: cfg.base_url,
        api_key: "",
        model_chat: cfg.model_chat,
        model_report: cfg.model_report,
        model_vision: cfg.model_vision,
      });
      setCfg(saved);
      setApiKey("");
      window.dispatchEvent(new Event("offerlab-llm-changed"));
      toast("已清除网页端保存的本机密钥", { tone: "warn" });
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    try {
      const res = await api.post<{ ok: boolean; model: string; reply: string; latency_ms: number }>("/llm/test", {
        base_url: cfg.base_url,
        api_key: apiKey.trim() || undefined,
        model_chat: cfg.model_chat,
      });
      toast(`连接成功（${res.latency_ms} ms）· ${res.model} 回复：${res.reply}`, { tone: "ok" });
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setTesting(false);
    }
  };

  const pullModels = async () => {
    setLoadingModels(true);
    try {
      const res = await api.post<{ models: string[] }>("/llm/models", {
        base_url: cfg.base_url,
        api_key: apiKey.trim() || undefined,
      });
      setModels(res.models || []);
      toast(`已拉取 ${res.models.length} 个可用模型`, { tone: "ok" });
    } catch (e) {
      toast((e as Error).message, { tone: "warn" });
    } finally {
      setLoadingModels(false);
    }
  };

  const statusBadge =
    cfg.active_source === "ui"
      ? { text: `网页热配置生效中 · ${cfg.active_model}`, cls: "bg-held/10 text-held" }
      : cfg.active_source === "env"
        ? { text: `.env 密钥生效中 · ${cfg.active_model}`, cls: "bg-accent/10 text-accent" }
        : { text: "离线确定性 Mock 模式", cls: "bg-grape/10 text-grape" };

  return (
    <section className="card rise space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">模型服务（本机后端热切换）</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
            由本地 FastAPI 后端发起请求（无浏览器跨域限制），保存后即时生效，无需手动改 <code className="rounded bg-bg px-1 font-mono text-[11px]">.env</code> 或重启服务；密钥仅存本机 SQLite 且脱敏返回，绝不进入 JSON 备份。
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-[11px] font-semibold ${statusBadge.cls}`}>
          {statusBadge.text}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {cfg.presets.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => pickPreset(p)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
              cfg.provider_id === p.id ? "border-accent bg-accent/10 text-accent" : "border-line bg-bg text-muted hover:text-ink"
            }`}
          >
            {p.name}
          </button>
        ))}
      </div>

      {curPreset?.hint && <p className="text-[11.5px] text-muted">{curPreset.hint}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted sm:col-span-2">
          接口地址（OpenAI 兼容 Base URL）
          <input
            value={cfg.base_url}
            onChange={(e) => setCfg({ ...cfg, base_url: e.target.value })}
            placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"
            className="input mt-1 w-full font-mono text-xs"
          />
        </label>

        <label className="text-xs text-muted sm:col-span-2">
          API Key（{cfg.provider_id === "ollama" ? "本地 Ollama 可留空" : cfg.has_api_key ? "本机已保存密钥，留空则沿用原密钥" : "输入服务商密钥"}）
          <div className="mt-1 flex gap-2">
            <input
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                cfg.has_api_key
                  ? "••••••••••••••••（已加密存本机，留空不修改）"
                  : cfg.env_has_key
                    ? "当前未设网页密钥（正使用 .env 中的 DASHSCOPE_API_KEY）"
                    : "sk-..."
              }
              className="input flex-1 font-mono text-xs"
            />
            <button type="button" onClick={() => setShowKey((v) => !v)} className="btn-ghost shrink-0 text-xs">
              {showKey ? "隐藏" : "显示"}
            </button>
            <button type="button" onClick={pullModels} disabled={loadingModels} className="btn-soft shrink-0 text-xs">
              {loadingModels ? "拉取中…" : "拉取模型"}
            </button>
          </div>
        </label>

        <label className="text-xs text-muted">
          对话 / 拷打模型
          <input
            value={cfg.model_chat}
            onChange={(e) => setCfg({ ...cfg, model_chat: e.target.value })}
            placeholder="qwen-plus / deepseek-chat"
            className="input mt-1 w-full font-mono text-xs"
          />
        </label>

        <label className="text-xs text-muted">
          报告 / 结构化提取模型
          <input
            value={cfg.model_report}
            onChange={(e) => setCfg({ ...cfg, model_report: e.target.value })}
            placeholder="qwen-max（留空同对话模型）"
            className="input mt-1 w-full font-mono text-xs"
          />
        </label>

        <label className="text-xs text-muted sm:col-span-2">
          多模态视觉模型（可选 · 用于识别图片简历与扫描件 PDF）
          <input
            value={cfg.model_vision}
            onChange={(e) => setCfg({ ...cfg, model_vision: e.target.value })}
            placeholder="如 qwen-vl-plus / gpt-4o-mini / glm-4v-flash（纯文本模型可留空）"
            className="input mt-1 w-full font-mono text-xs"
          />
        </label>
      </div>

      {models.length > 0 && (
        <div className="rounded-xl border border-line/60 bg-bg/60 p-3">
          <div className="mb-1.5 text-[11px] text-muted">点击填入对话模型（共 {models.length} 个）：</div>
          <div className="flex max-h-28 flex-wrap gap-1.5 overflow-auto">
            {models.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setCfg({ ...cfg, model_chat: m })}
                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                  cfg.model_chat === m ? "border-accent bg-accent/10 text-accent" : "border-line bg-surface text-muted hover:text-ink"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/50 pt-3">
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
          <button
            type="button"
            role="switch"
            aria-checked={cfg.enabled}
            className="switch"
            data-on={cfg.enabled}
            onClick={() => {
              const next = !cfg.enabled;
              setCfg({ ...cfg, enabled: next });
              void save(next);
            }}
          >
            <span />
          </button>
          启用网页端模型配置
        </label>

        <div className="flex flex-wrap items-center gap-2">
          {cfg.has_api_key && (
            <button type="button" onClick={clearSavedKey} disabled={saving} className="btn-ghost text-xs text-seal">
              清除已存密钥
            </button>
          )}
          <button type="button" onClick={runTest} disabled={testing} className="btn-soft text-xs">
            {testing ? "测活中…" : "测试连接"}
          </button>
          <button type="button" onClick={() => save()} disabled={saving} className="btn-primary text-xs">
            {saving ? "保存中…" : "保存并生效"}
          </button>
        </div>
      </div>
    </section>
  );
}
