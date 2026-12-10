// 浏览器直连真实大模型（OpenAI 兼容协议）：密钥与配置只存 localStorage，请求不经过任何中间服务器。
import { useLlmStore } from "../store/llm";
import { toast } from "../store/ui";
import { streamMock } from "./manager";

export interface LlmCfg { baseUrl: string; apiKey: string; model: string }
export type MsgContent = string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;
export type Msg = { role: "system" | "user" | "assistant"; content: MsgContent };

export function llmCfg(): LlmCfg | null {
  const s = useLlmStore.getState();
  const base = s.baseUrl.trim().replace(/\/+$/, "");
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(base);
  if (!s.enabled || (!s.apiKey.trim() && !isLocal) || !s.model.trim() || !base) return null;
  return { baseUrl: base, apiKey: s.apiKey.trim() || "ollama", model: s.model.trim() };
}

export type ErrKind = "network" | "auth" | "notfound" | "rate" | "http" | "parse";
export class LlmError extends Error {
  constructor(msg: string, public kind: ErrKind) { super(msg); }
}

const NETWORK_MSG = "浏览器直连失败：网络不可达或服务商拦截跨域（CORS）。可换支持浏览器直连的预设，或改用本地完整版";

const auth = (cfg: LlmCfg) => ({ "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` });

async function httpError(res: Response): Promise<LlmError> {
  let detail = "";
  try {
    const j = await res.json();
    detail = j?.error?.message || j?.message || "";
  } catch { /* 非 JSON 错误体 */ }
  const tail = detail ? `：${detail}` : "";
  if (res.status === 401 || res.status === 403) return new LlmError(`密钥无效或无权限（HTTP ${res.status}）${tail}`, "auth");
  if (res.status === 404) return new LlmError(`接口路径或模型不存在（HTTP 404）${tail}`, "notfound");
  if (res.status === 429) return new LlmError(`限流或余额不足（HTTP 429）${tail}`, "rate");
  return new LlmError(`服务商返回 HTTP ${res.status}${tail}`, "http");
}

export async function listModels(cfg: LlmCfg): Promise<string[]> {
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/models`, { headers: { Authorization: `Bearer ${cfg.apiKey}` } });
  } catch { throw new LlmError(NETWORK_MSG, "network"); }
  if (!res.ok) throw await httpError(res);
  const j = await res.json();
  const ids = (j?.data || []).map((m: any) => m?.id).filter((x: any) => typeof x === "string");
  if (!ids.length) throw new LlmError("服务商返回空模型列表，请手动填写模型名", "parse");
  return ids.sort();
}

// 无密钥探测浏览器跨域直连是否可行：能读到任何 HTTP 状态即 CORS 放行，TypeError 即被拦截。
export async function probeDirect(baseUrl: string): Promise<boolean> {
  try {
    await fetch(`${baseUrl.replace(/\/+$/, "")}/models`, { method: "GET" });
    return true;
  } catch { return false; }
}

export async function* chatStream(cfg: LlmCfg, messages: Msg[], temperature = 0.7): AsyncGenerator<string> {
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST", headers: auth(cfg),
      body: JSON.stringify({ model: cfg.model, messages, stream: true, temperature }),
    });
  } catch { throw new LlmError(NETWORK_MSG, "network"); }
  if (!res.ok) throw await httpError(res);
  if (!res.body) throw new LlmError("服务商未返回流式响应体", "parse");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") return;
      try {
        const d = JSON.parse(payload)?.choices?.[0]?.delta?.content;
        if (typeof d === "string" && d) yield d;
      } catch { /* 不完整帧，继续读 */ }
    }
  }
}

function parseJsonContent<T>(content: string): T {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : content;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new LlmError("模型未按约定返回 JSON", "parse");
  return JSON.parse(raw.slice(start, end + 1)) as T;
}

export async function chatJson<T>(cfg: LlmCfg, messages: Msg[], timeoutMs = 45000): Promise<T> {
  const ac = new AbortController();
  const timer = window.setTimeout(() => ac.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST", headers: auth(cfg), signal: ac.signal,
        body: JSON.stringify({ model: cfg.model, messages, stream: false, temperature: 0.2 }),
      });
    } catch {
      throw new LlmError(ac.signal.aborted ? "判定调用超时（45s）" : NETWORK_MSG, "network");
    }
    if (!res.ok) throw await httpError(res);
    const j = await res.json();
    return parseJsonContent<T>(j?.choices?.[0]?.message?.content ?? "");
  } finally { window.clearTimeout(timer); }
}

// 流式话术：配置启用时真流式；失败 toast 明示原因，未产出任何 token 才回退离线 mock。
export async function* utterance(fallback: string, build?: (cfg: LlmCfg) => AsyncGenerator<string>): AsyncGenerator<string> {
  const cfg = llmCfg();
  if (cfg && build) {
    let got = false;
    try {
      for await (const t of build(cfg)) { got = true; yield t; }
      if (!got) throw new LlmError("模型返回空内容", "parse");
      return;
    } catch (e) {
      toast(`真实模型调用失败（${(e as Error).message}）${got ? "" : "，本轮已回退离线引擎"}`, { tone: "warn" });
      if (got) return;
    }
  }
  yield* streamMock(fallback);
}

// 结构化判定：失败 toast 明示并回退离线判定，导演数学始终由本地规则掌握。
export async function judge<T>(fallback: () => T, build?: (cfg: LlmCfg) => Promise<T>): Promise<T> {
  const cfg = llmCfg();
  if (cfg && build) {
    try { return await build(cfg); }
    catch (e) { toast(`真实模型判定失败（${(e as Error).message}），本轮使用离线判定`, { tone: "warn" }); }
  }
  return fallback();
}

// ---------- 提示词（与本地完整版同人格：不复述、追问、要量化） ----------
const PERSONA = "你是 OfferLab 的 AI 面试官，中文对话。规则：不复述候选人原话；每轮只问一个问题；追问要顺着上一轮回答里的具体名词或漏洞往下挖；要原理、取舍与量化证据；语气贴合给定风格；直接输出话术本身，不超过 90 字，无前缀无引号。";

export const grillQuestionMsgs = (itemText: string, focusQ: string, prevAnswer: string, turn: number, style: string, suspicion: number): Msg[] => [
  { role: "system", content: `${PERSONA}本轮风格：${style}。` },
  { role: "user", content: `简历条目：${itemText}\n本轮考点：${focusQ}\n候选人上一轮回答：${prevAnswer || "（开场，尚无回答）"}\n第 ${turn} 轮，当前怀疑度 ${suspicion}。生成本轮提问。` },
];

export const grillVerdictMsgs = (itemText: string, points: { id: string; q: string }[], answer: string): Msg[] => [
  { role: "system", content: "你是简历拷打的判定器。对照考点清单判断候选人回答实质命中了哪些考点：必须触及考点核心内容，仅提名词不算命中。只返回 JSON：{\"hit\":[\"命中的考点id\"],\"inner_os\":\"面试官内心 OS 一句口语性点评，不超过40字\"}。" },
  { role: "user", content: `简历条目：${itemText}\n考点清单：${JSON.stringify(points)}\n候选人回答：${answer}` },
];

export const interviewQuestionMsgs = (bankQ: string, label: string, skills: string[], turn: number, stageLabel: string): Msg[] => [
  { role: "system", content: `${PERSONA}当前环节：${stageLabel}。把题库问题结合候选人简历背景自然地问出来，可微调措辞但不得改变考点。` },
  { role: "user", content: `题库问题：${bankQ}\n岗位方向：${label || "未指定"}\n简历技能：${skills.join("、") || "无"}\n第 ${turn} 轮。生成提问。` },
];

export const interviewFollowupMsgs = (stageLabel: string, prevQ: string, prevA: string, weakness: string): Msg[] => [
  { role: "system", content: "你是面试官。候选人上一轮回答不足，针对给定弱点生成一个追问。不复述候选人原话，不换话题，只输出问题本身，不超过80字。" },
  { role: "user", content: `环节：${stageLabel}\n上一问：${prevQ}\n候选人上一答：${prevA}\n弱点：${weakness}\n生成追问。` },
];

export const interviewEvalMsgs = (stageLabel: string, question: string, answer: string): Msg[] => [
  { role: "system", content: "你是模拟面试评分器。按内容深度、STAR 结构、量化证据打分。只返回 JSON：{\"score\":0到100整数,\"star\":布尔,\"quant\":布尔,\"comment\":\"一句点评不超过60字\"}。反问环节按提问的信息量评分。" },
  { role: "user", content: `环节：${stageLabel}\n问题：${question}\n候选人回答：${answer}` },
];

export const closeMsgs = (kind: "grill" | "interview", facts: string): Msg[] => [
  { role: "system", content: `${PERSONA}现在是结案陈词：一句话总结本局结果并给出下一步行动建议，不超过 80 字。` },
  { role: "user", content: `场景：${kind === "grill" ? "简历拷打" : "模拟面试"}。结果事实：${facts}。生成结案陈词。` },
];

export const helloMsgs = (): Msg[] => [
  { role: "system", content: "你是 OfferLab 的 AI 面试官。用一句话自我介绍并表明要审用户的简历，不超过 40 字。" },
  { role: "user", content: "开场自我介绍。" },
];