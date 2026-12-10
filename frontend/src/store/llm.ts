import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  keyHint: string;
  consoleUrl: string;
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: "dashscope", name: "阿里百炼 DashScope",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus",
    keyHint: "百炼控制台 → API-KEY 管理", consoleUrl: "https://bailian.console.aliyun.com/",
  },
  {
    id: "deepseek", name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat",
    keyHint: "DeepSeek 开放平台 → API keys", consoleUrl: "https://platform.deepseek.com/",
  },
  {
    id: "moonshot", name: "Moonshot Kimi",
    baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k",
    keyHint: "Moonshot 开放平台 → API Key 管理", consoleUrl: "https://platform.moonshot.cn/",
  },
  {
    id: "zhipu", name: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash",
    keyHint: "智谱开放平台 → API Keys", consoleUrl: "https://open.bigmodel.cn/",
  },
  {
    id: "siliconflow", name: "SiliconFlow 硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct",
    keyHint: "SiliconFlow 控制台 → API 密钥", consoleUrl: "https://cloud.siliconflow.cn/",
  },
  {
    id: "openai", name: "OpenAI",
    baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini",
    keyHint: "OpenAI Platform → API keys", consoleUrl: "https://platform.openai.com/",
  },
  {
    id: "ollama", name: "Ollama 本地模型",
    baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:7b",
    keyHint: "本机运行 ollama serve（需开启 OLLAMA_ORIGINS=*），Key 可随便填如 ollama", consoleUrl: "https://ollama.com/",
  },
  {
    id: "custom", name: "自定义（OpenAI 兼容）",
    baseUrl: "", model: "",
    keyHint: "任何兼容 /chat/completions 与 /models 的服务", consoleUrl: "",
  },
];

export const providerById = (id: string): ProviderPreset =>
  PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];

interface LlmState {
  enabled: boolean;
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  patch: (p: Partial<Pick<LlmState, "enabled" | "providerId" | "baseUrl" | "apiKey" | "model">>) => void;
  applyProvider: (id: string) => void;
  clearKey: () => void;
}

export const useLlmStore = create<LlmState>()(
  persist(
    (set) => ({
      enabled: false,
      providerId: "dashscope",
      baseUrl: PROVIDERS[0].baseUrl,
      apiKey: "",
      model: PROVIDERS[0].model,
      patch: (p) => set(p),
      applyProvider: (id) => {
        const p = providerById(id);
        set({ providerId: id, baseUrl: p.baseUrl, model: p.model });
      },
      clearKey: () => set({ apiKey: "", enabled: false }),
    }),
    { name: "offerlab-llm-v1" },
  ),
);