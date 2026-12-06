import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { isWebDemo } from "../lib/mode";
import { useLlmStore } from "../store/llm";

/** 未配置模型密钥时，AI 生成内容是确定性演示数据 —— 在导航栏如实标注。 */
export default function LlmModeBadge() {
  const enabled = useLlmStore((s) => s.enabled);
  const apiKey = useLlmStore((s) => s.apiKey);
  const [serverMock, setServerMock] = useState<boolean | null>(null);

  useEffect(() => {
    if (isWebDemo) return;
    api
      .get<{ mode: string }>("/llm/status")
      .then((r) => setServerMock(r.mode === "mock"))
      .catch(() => setServerMock(null));
  }, []);

  const mock = isWebDemo ? !(enabled && apiKey.trim()) : serverMock;
  if (mock !== true) return null;

  return (
    <span
      title={
        isWebDemo
          ? "未在设置页配置模型密钥，AI 生成内容为演示数据"
          : "未配置 DASHSCOPE_API_KEY，AI 生成内容为演示数据"
      }
      className="shrink-0 rounded-full border border-grape/30 bg-grape/10 px-2 py-0.5 text-[10px] font-medium text-grape"
    >
      <span className="sm:hidden">演示</span>
      <span className="hidden sm:inline">演示数据</span>
    </span>
  );
}
