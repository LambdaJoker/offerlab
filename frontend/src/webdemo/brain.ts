// Mock 对话智能（移植自 backend/app/llm/brain.py）：确定性、贴合上下文、不复述原话。
const TECH_WORDS = [
  "redis", "mysql", "postgres", "faiss", "milvus", "rag", "llm", "agent", "fastapi",
  "django", "flask", "react", "vue", "kafka", "rabbitmq", "docker", "kubernetes", "k8s",
  "grpc", "websocket", "sse", "jwt", "oauth", "nginx", "linux", "python", "java", "golang",
  "rust", "typescript", "sql", "elasticsearch", "mongodb", "spark", "flink", "pytorch",
  "索引", "事务", "并发", "缓存", "分词", "向量", "召回", "微调", "量化", "吞吐", "延迟",
  "一致性", "幂等", "限流", "熔断", "分库", "分表", "消息队列", "线程", "协程", "内存",
  "哈希", "死锁", "降级", "灰度", "压测", "埋点", "转化率", "留存", "日活", "峰值",
];
const VAGUE_MARKERS = ["大概", "可能", "应该", "差不多", "一些", "很多", "比较", "还行", "一般",
  "随便", "忘记", "记不清", "不太清楚", "说不清", "差不多吧"];
const STAR_MARKERS = ["背景", "任务", "行动", "结果", "首先", "然后", "最后", "当时", "目标",
  "我负责", "最终", "于是", "为此"];
const STUCK_MARKERS = ["不知道", "不会", "没思路", "想不出", "想不起来", "跳过", "放弃", "没了",
  "就这些", "答不上", "没点子", "说不出来", "不了解"];

export function stuck(text: string): boolean {
  const t = (text || "").trim();
  return t.length < 6 || STUCK_MARKERS.some((k) => t.includes(k));
}

function seed(...parts: unknown[]): number {
  const s = parts.map(String).join("|");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function pick(pool: string[], ...seedParts: unknown[]): string {
  return pool[seed(...seedParts) % pool.length];
}

export function rotate(pool: string[], n: number): string {
  return pool[((n % pool.length) + pool.length) % pool.length];
}

export interface Analysis {
  len: number; nums: string[]; quant: boolean; star: boolean; latin: string[];
  domain: string[]; anchor: string | null; vague: boolean; detailed: boolean;
}

export function analyze(text: string): Analysis {
  const t = (text || "").trim();
  const nums = [...t.matchAll(/(?<![A-Za-z0-9])\d+(?:\.\d+)?\s*(?:%|ms|s|QPS|qps|万|k|K|倍|条|个|次|人|天|小时|块|元)?/g)]
    .map((m) => m[0].trim()).filter(Boolean);
  const latin = [...t.matchAll(/[A-Za-z][A-Za-z0-9_+#.\-]{2,}/g)].map((m) => m[0]);
  const domain = TECH_WORDS.filter((w) => t.toLowerCase().includes(w.toLowerCase()));
  const anchor = latin[0] ?? domain[0] ?? null;
  return {
    len: t.length, nums, quant: nums.length > 0,
    star: STAR_MARKERS.some((k) => t.includes(k)),
    latin, domain, anchor,
    vague: VAGUE_MARKERS.some((k) => t.includes(k)) || t.length < 25,
    detailed: t.length >= 40,
  };
}

const strip = (q: string) => q.replace(/[？?。.]+$/, "");

// ---------- 拷打室 ----------
export function grillQuestion(itemText: string, focusQ: string, prevAnswer: string, turn: number,
  difficulty: string, _suspicion: number): string {
  const a = analyze(prevAnswer);
  const focus = strip(focusQ);
  let lead: string;
  if (turn <= 1) {
    lead = rotate([
      `先看你这条：${itemText}。`,
      `简历上写「${itemText}」，我们逐条过。`,
      `开场第一条，${itemText}。`,
    ], turn);
  } else if (a.anchor) {
    lead = rotate([
      `你刚提到 ${a.anchor}，顺着这个往下挖。`,
      `有意思，你用了 ${a.anchor}。那我问细一点。`,
      `别停在 ${a.anchor} 这个名字上，我要听里面的东西。`,
      `${a.anchor} 这块你既然写了，就讲透。`,
    ], turn);
  } else if (a.vague) {
    lead = rotate([
      "刚才那段太飘了，落不了地。换个角度问。",
      "你绕开了关键处。我直接问。",
      "没听到实的东西，再来。",
    ], turn);
  } else {
    lead = rotate(["继续，下一个点。", "好，往下追。", "这条还没完，接着问。"], turn);
  }
  const tail = {
    hr: rotate(["说清楚就行，不用紧张。", "给我个能核实的说法。", "简单讲，但别空。"], turn),
    tech: rotate(["要原理和取舍，不要名词堆砌。", "讲到实现层，别停在概念。", "给出你的判断依据。"], turn),
    pressure: rotate(["量化口径呢？别给我形容词。", "证据在哪？空口无凭。", "这说法站得住吗？我要数字。"], turn),
  }[difficulty] ?? "";
  return `${lead}${focus}？${tail}`;
}

export function grillOs(hit: string[], missed: string[], defense: number, suspicion: number, turn: number): string {
  if (hit.length && !missed.length) {
    return rotate([
      `嗯，这条防线${defense}了，算他守住了。换下一条。`,
      "细节对得上，不是背的。行，记一笔。",
      `覆盖满了，${defense} 防线挺稳。有点东西。`,
      "这回答落地了，怀疑度往下压一点。",
    ], turn);
  }
  if (hit.length) {
    return rotate([
      `命中一部分，但还有${missed.length}个点没碰。防线${defense}，继续磨。`,
      "半对半错，先记命中，剩下的追到底。",
      `沾边了但没讲透，${defense} 防线先挂着。`,
    ], turn);
  }
  return rotate([
    `空的。防线掉到${defense}，再追紧一点。`,
    "这回答虚得厉害，怀疑度往上加。",
    `没一个考点沾边，${defense} 防线快穿了。`,
    "背模板呢？我不吃这套，继续压。",
    `怀疑度${suspicion}了，这条基本站不住。`,
  ], turn);
}

export function grillClose(counts: Record<string, number>, suspicion: number): string {
  if (counts.broken >= 2) {
    return pick([
      `今天${counts.broken}条防线被击穿，怀疑度${suspicion}。回去把这几条措辞降级或补实，再来。`,
      "击穿的不止一处。简历不是写出来的，是答出来的。补课去。",
    ], counts.broken, suspicion);
  }
  if (counts.held >= 2) {
    return pick([
      `${counts.held}条守住了，不错。但别松劲，剩下的疑问点补完再来复拷。`,
      "大部分防线稳固，这份简历有底气。保持。",
    ], counts.held);
  }
  return pick([
    "有守有穿，中间地带最危险。把疑问点补成命中，再来一局。",
    `怀疑度停在${suspicion}。不算差，但还不够硬。继续磨。`,
  ], suspicion);
}

// ---------- 模拟面试 ----------
export function interviewQuestion(bankQ: string, label: string, skills: string[], turn: number): string {
  const q = strip(bankQ);
  const skill = skills[0] || null;
  let lead = "";
  if (skill && turn % 2 === 1) {
    lead = pick([`你简历里写了 ${skill}，`, `结合你的 ${skill} 背景，`, `看你有 ${skill} 经验，`], skill, turn);
  } else if (label) {
    lead = pick([`针对${label}这个方向，`, `按${label}岗位的要求，`, ""], label, turn);
  }
  return `${lead}${q}？`;
}

export function interviewFollowup(prevA: string, weakness: string, roundNo: number): string {
  const a = analyze(prevA);
  const anchor = a.anchor;
  let lead: string;
  let tail: string;
  if (weakness === "缺量化证据") {
    lead = rotate(["还是没听到数字。", "方向对，但缺口径。", "别给我形容词。"], roundNo);
    tail = rotate([
      `${anchor || "这块"}到底提升多少？给个能复现的口径。`,
      "规模、延迟、收益，挑一个报数。",
      "基线多少、改后多少、怎么测的？",
    ], roundNo);
  } else if (weakness === "缺 STAR 结构") {
    lead = rotate(["信息有但结构散。", "听不到主线。", "你跳步了。"], roundNo);
    tail = rotate([
      `把${anchor || "这件事"}按背景→任务→行动→结果重讲一遍。`,
      "你当时的行动是什么、结果是什么？补这两步。",
      "先结论再过程，重说。",
    ], roundNo);
  } else if (anchor) {
    lead = rotate([`你刚提到 ${anchor}，但没讲透。`, `${anchor} 这块我不放过。`, `顺着 ${anchor} 再下一层。`], roundNo);
    tail = rotate([
      "为什么选这个方案？对比过哪些替代？",
      "底层原理是什么？去掉这一步会怎样？",
      "这里最难的坑是什么？你怎么解决的？",
    ], roundNo);
  } else {
    lead = rotate(["刚才那段太浅。", "这个点我不放过。", "再下一层。"], roundNo);
    tail = rotate([
      "为什么选这个方案？对比过哪些替代？",
      "底层原理是什么？去掉这一步会怎样？",
      "这里最难的坑是什么？你怎么解决的？",
    ], roundNo);
  }
  return `${lead}${tail}`;
}

export function interviewComment(a: Analysis, stageId: string, score: number): string {
  const bits: string[] = [];
  bits.push(a.quant ? `有量化（${a.nums[0]}）` : "缺量化证据");
  bits.push(a.star ? "结构清楚" : "缺 STAR 闭环");
  if (a.vague) bits.push("措辞偏虚");
  if (stageId === "reverse") {
    return pick([
      score >= 70 ? "反问有信息量，说明做过功课。" : "反问太泛，问点团队/业务/成长的具体问题。",
      score >= 70 ? "这个问题问到了点子上。" : "别问薪资福利开场，先问业务与技术挑战。",
    ], score);
  }
  const tail = pick([
    "补一句业务收益就更完整。",
    "把『我做了什么』换成『带来了什么改变』。",
    "细节再落地一点，别停在流程描述。",
    "下次先给结论再展开。",
  ], stageId, score);
  return bits.join("，") + "。" + tail;
}

export function interviewClose(overall: number, weak: string[]): string {
  if (overall >= 80) {
    return pick([
      `整体${overall}分，表达和结构都在线。保持这个状态去真面。`,
      "表现不错，几个环节都稳。回去等好消息吧。",
    ], overall);
  }
  if (weak.length) {
    return pick([
      `整体${overall}分，${weak.join("、")}偏弱。针对性补一轮再来。`,
      `${overall}分，问题集中在${weak.join("、")}。别慌，能练出来。`,
    ], overall, weak);
  }
  return pick([
    `整体${overall}分，中规中矩。把量化和结构再打磨一下。`,
    "面试结束，表现已记录。还有提升空间，继续练。",
  ], overall);
}
