import { analyze } from "../webdemo/brain";
import { generateExamPoints } from "../webdemo/exam";

export interface PreviewVerdict {
  input: string;
  question: string;
  verdict: "击穿风险" | "存疑待补" | "相对扎实";
  tone: "bad" | "warn" | "good";
  bars: number;
  note: string;
  tags: string[];
  rewriteHint: string;
  nextProbe: string;
}

const OVERCLAIM_WORDS = ["精通", "主导", "独立", "全权", "资深", "深耕", "高并发", "亿级", "千万级"];

/**
 * 首页「30 秒现场试拷打」纯前端分析器：
 * 复用 webdemo 引擎的 analyze 与 generateExamPoints 规则，
 * 对访客输入的单句简历给出第一刀追问、风险标签与改写建议。
 */
export interface PreviewFollowUp {
  reply: string;
  verdict: "防线守住" | "仍存疑点" | "防线击穿";
  tone: "good" | "warn" | "bad";
  bars: number;
  feedback: string;
}

const FALLBACK_WORDS = ["重试", "降级", "限流", "熔断", "超时", "兜底", "压测", "基线", "监控", "报警", "评测集", "对照", "人工"];

/**
 * 首页沙盒第 2 轮「口头回击」判定：
 * 结合具体数字口径、技术方案细节与边界兜底词，实时反馈防线是否拉回。
 */
export function previewFollowUp(resumeLine: string, rawReply: string): PreviewFollowUp {
  const reply = rawReply.trim();
  const base = previewInterrogate(resumeLine);
  const a = analyze(reply);
  const hasFallback = FALLBACK_WORDS.some((w) => reply.includes(w));
  const vagueEvasion = /^(大概|差不多|忘了|记不清|没测过|不太清楚|没有|就是普通)/.test(reply) || reply.length < 10;

  let bars = base.bars;
  if (a.quant) bars += 1;
  if (hasFallback || a.anchor) bars += 1;
  if (a.detailed && a.nums.length >= 2) bars += 1;
  if (vagueEvasion && !a.quant) bars = Math.max(1, base.bars - 1);
  bars = Math.max(1, Math.min(4, bars));

  if (bars >= 4) {
    return {
      reply,
      verdict: "防线守住",
      tone: "good",
      bars: 4,
      feedback: "有量化基准也有兜底思路，这一刀扛住了。建议顺手把刚刚这句里的数字写进简历正文。",
    };
  }
  if (bars === 3) {
    return {
      reply,
      verdict: "仍存疑点",
      tone: "warn",
      bars: 3,
      feedback: hasFallback
        ? "兜底思路是对的，再补上具体峰值/延迟指标或压测样本规模就能彻底守住。"
        : "指标口径有了，面试官下一刀通常会追「依赖失败/流量翻倍时怎么兜底」。",
    };
  }
  return {
    reply,
    verdict: "防线击穿",
    tone: "bad",
    bars,
    feedback: "回答仍偏笼统，缺少可验证数字或边界兜底方案；建议进拷打室逐轮打磨。",
  };
}

export function previewInterrogate(raw: string): PreviewVerdict {
  const input = raw.trim();
  const a = analyze(input);
  const [{ points }] = generateExamPoints([
    { id: "preview-1", kind: "project", context: "首页试拷打", text: input },
  ]);

  const overclaims = OVERCLAIM_WORDS.filter((w) => input.includes(w));
  const anchor = a.anchor;
  const primaryPoint = points[0]?.q || "核心实现细节与指标口径";
  const secondaryPoint = points[1]?.q || "遇到的最大难点与取舍";

  let score = 1;
  if (a.quant) score += 1;
  if (anchor) score += 1;
  if (a.detailed && !a.vague && (a.star || a.nums.length >= 2 || a.domain.length >= 2)) score += 1;
  if (overclaims.length > 0 && !a.quant) score = Math.max(1, score - 1);
  const bars = Math.max(1, Math.min(4, score));

  const tags: string[] = [];
  if (overclaims.length > 0) tags.push(`含强宣称「${overclaims[0]}」`);
  if (!a.quant) tags.push("缺量化口径");
  else tags.push(`含指标 ${a.nums[0]}`);
  if (anchor) tags.push(`技术锚点 ${anchor}`);
  else tags.push("缺具体技术栈");
  if (input.length < 18) tags.push("描述过短");

  let question: string;
  if (overclaims.length > 0 && !a.quant) {
    question = `你写了「${overclaims[0]}」，具体体现在哪？峰值指标、压测基线和失败兜底分别是什么？`;
  } else if (a.quant && anchor) {
    question = `你提到用 ${anchor} 做到 ${a.nums[0]}，这个口径怎么测出来的？评测集多大、对照组是什么？`;
  } else if (anchor) {
    question = `「${anchor}」这块，${primaryPoint}？如果线上流量翻倍或依赖超时，你的降级方案是什么？`;
  } else {
    question = `这句话比较泛：${primaryPoint}？你个人独立负责的部分和最终可验证结果是什么？`;
  }

  let verdict: PreviewVerdict["verdict"];
  let tone: PreviewVerdict["tone"];
  let note: string;
  let rewriteHint: string;

  if (bars <= 2) {
    verdict = "击穿风险";
    tone = "bad";
    note = !a.quant ? "缺少量化基准 · 面试极易被追问到卡壳" : "技术细节不足 · 容易被判定为浮于表面";
    rewriteHint = anchor
      ? `建议改写为：说明「业务场景 + ${anchor} 具体方案/参数 + 对比基线与量化结果 + 异常兜底」。`
      : "建议改写为：补充具体技术组件名称、数据规模/延迟指标，以及你自己承担的关键取舍。";
  } else if (bars === 3) {
    verdict = "存疑待补";
    tone = "warn";
    note = "有核心亮点，但评测口径或边界兜底还可补强";
    rewriteHint = `已具备骨架，建议补一句「评测样本/压测条件」或「失败重试/降级策略」，能直接把防线拉满。`;
  } else {
    verdict = "相对扎实";
    tone = "good";
    note = "有技术锚点且带量化口径 · 经得起第一轮深挖";
    rewriteHint = "这句话信息密度较高；进拷打室可重点练习「为什么选它而不是替代方案」的深度追问。";
  }

  return {
    input,
    question,
    verdict,
    tone,
    bars,
    note,
    tags: tags.slice(0, 3),
    rewriteHint,
    nextProbe: `下一刀追问方向：${secondaryPoint}`,
  };
}
