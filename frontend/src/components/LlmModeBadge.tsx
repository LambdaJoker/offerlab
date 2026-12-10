import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { isWebDemo } from "../lib/mode";
import { useLlmStore } from "../store/llm";

/** 未配置模型密钥时，AI 生成内容是确定性演示数据 —— 在导航栏如实标注，热更新配置后即时刷新。 */
export default function LlmModeBadge() {
  const enabled = useLlmStore((s) => s.enabled);
  const apiKey = useLlmStore((s) => s.apiKey);
  const baseUrl = useLlmStore((s) => s.baseUrl);
  const [serverMock, setServerMock] = useState<boolean | null>(null);

  const refreshServer = useCallback(() => {
    if (isWebDemo) return;
    api
      .get<{ mode: string }>("/llm/status")
      .then((r) => setServerMock(r.mode === "mock"))
      .catch(() => setServerMock(null));
  }, []);

  useEffect(() => {
    refreshServer();
    if (isWebDemo) return;
    window.addEventListener("offerlab-llm-changed", refreshServer);
    return () => window.removeEventListener("offerlab-llm-changed", refreshServer);
  }, [refreshServer]);

  const isLocalWebUrl = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(baseUrl.trim());
  const mock = isWebDemo ? !(enabled && (apiKey.trim() || isLocalWebUrl)) : serverMock;
  if (mock !== true) return null;

  return (
    <span
      title="未启用大模型密钥，当前 AI 追问与解析使用离线确定性引擎；可在「设置 → 模型服务」一键接入真实模型"
      className="shrink-0 rounded-full border border-grape/30 bg-grape/10 px-2 py-0.5 text-[10px] font-medium text-grape"
    >
      <span className="sm:hidden">演示</span>
      <span className="hidden sm:inline">演示数据</span>
    </span>
  );
}
