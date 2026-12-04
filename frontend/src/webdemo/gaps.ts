// 缺口→资源匹配（移植自 backend/app/grill/gaps.py）：只从精选库出，库外只给搜索关键词。
import { all, get, insert, type Row } from "./store";

const KEYWORD_TAGS: [string[], string[]][] = [
  [["rerank", "重排"], ["rerank", "rag"]],
  [["embedding", "向量", "嵌入"], ["embedding", "rag"]],
  [["milvus", "chroma", "faiss", "向量库", "向量数据库"], ["vector-db", "rag"]],
  [["rag", "检索", "召回", "知识库"], ["rag", "vector-db", "retrieval-eval"]],
  [["langchain", "langgraph"], ["langchain", "agent"]],
  [["agent", "tool", "工单", "路由"], ["agent", "tool-calling", "langchain"]],
  [["transformer", "注意力", "attention", "大模型", "llm", "qwen", "gpt", "幻觉"], ["llm", "transformer"]],
  [["深度学习", "神经网络", "pytorch", "微调", "lora", "训练"], ["dl", "pytorch", "llm"]],
  [["fastapi", "接口", "api", "后端"], ["fastapi", "python"]],
  [["异步", "asyncio", "协程", "并发"], ["async", "python"]],
  [["react", "前端", "tailwind"], ["react", "tailwind"]],
  [["typescript", "类型体操"], ["typescript"]],
  [["node", "npm"], ["node"]],
  [["固件", "rtos", "嵌入式", "ota", "stm32", "单片机"], ["rtos", "embedded", "cpp"]],
  [["c/c++", "cpp", "c++"], ["cpp"]],
  [["prompt", "提示"], ["prompt"]],
  [["postgres", "sql", "数据库", "mysql"], ["sql", "postgres", "mysql"]],
  [["redis", "缓存"], ["redis"]],
  [["docker", "部署", "容器", "k8s", "kubernetes"], ["docker", "k8s"]],
  [["kafka", "消息队列", "mq"], ["kafka", "system-design"]],
  [["分布式", "微服务", "高并发", "系统设计"], ["system-design", "microservice"]],
  [["算法", "leetcode", "刷题", "动态规划", "二叉树", "复杂度"], ["algo"]],
  [["tcp", "http", "三次握手", "计算机网络", "拥塞"], ["network"]],
  [["操作系统", "进程", "线程", "死锁", "内存管理", "虚拟内存"], ["os"]],
  [["linux", "shell", "命令行"], ["linux"]],
  [["git", "版本控制", "分支管理"], ["git"]],
  [["pytest", "单元测试", "测试"], ["pytest"]],
  [["简历", "量化"], ["resume"]],
  [["自我介绍", "star", "行为面"], ["behavioral", "star"]],
  [["谈薪", "薪资", "压价"], ["salary"]],
  [["面试", "八股"], ["interview"]],
];

const TIER_ORDER: Record<string, number> = { A: 0, B: 1, C: 2 };
const TYPE_ORDER: Record<string, number> = { video: 0, course: 1, doc: 2, practice: 3, "video-search": 4 };

export function resourceRank(r: Row, tags?: string[]): number[] {
  const bili = r.platform === "bilibili" && r.type === "video" ? 0 : 1;
  let rel = 0;
  let longCourse = 0;
  if (tags && tags.length) {
    const have = new Set((r.skill_tags as string[]).map((t) => t.toLowerCase()));
    const n = tags.length;
    rel = -tags.reduce((acc, t, i) => acc + (have.has(t.toLowerCase()) ? (n - i) * (i === 0 ? 2 : 1) : 0), 0);
    longCourse = r.est_hours <= 12 ? 0 : 1;
  }
  return [bili, rel, longCourse, TIER_ORDER[r.quality_tier] ?? 9, TYPE_ORDER[r.type] ?? 5, r.est_hours];
}

function cmpRank(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export function sortByRank(rows: Row[], tags?: string[]): Row[] {
  return [...rows].sort((x, y) => cmpRank(resourceRank(x, tags), resourceRank(y, tags)));
}

export function tagsForText(text: string): string[] {
  const low = text.toLowerCase();
  const tags: string[] = [];
  for (const [keys, t] of KEYWORD_TAGS) {
    if (keys.some((k) => low.includes(k))) tags.push(...t);
  }
  if (!tags.length) tags.push("interview", "cs-basics");
  return [...new Set(tags)];
}

const IV_STAGE_TAGS: Record<string, string[]> = {
  "iv-intro": ["star", "behavioral", "resume"],
  "iv-project": ["star", "resume", "behavioral"],
  "iv-tech": ["algo", "os", "network", "interview"],
  "iv-scenario": ["system-design", "microservice", "interview"],
  "iv-reverse": ["salary", "interview"],
};

export function tagsForGap(skillId: string, text: string, missed: { q: string }[]): string[] {
  const base = tagsForText(text + " " + missed.map((p) => p.q).join(" "));
  return [...new Set([...(IV_STAGE_TAGS[skillId] || []), ...base])];
}

export function gapContext(g: Row): [string, { q: string }[], string] {
  if (!g.source_session_id) return [`自主选课 · ${g.skill_id}`, [], "manual"];
  const src = get("grill_sessions", g.source_session_id);
  if (src && src.report_json) {
    const item = src.report_json.items.find((i: Row) => i.target === g.skill_id);
    if (item) return [item.text, item.missed_points, item.conclusion];
  }
  const iv = get("interview_sessions", g.source_session_id);
  if (iv && iv.report_json) {
    const stage = (iv.report_json.stages || []).find((s: Row) => `iv-${s.id}` === g.skill_id);
    if (stage) {
      return [`模拟面试 · ${stage.label || ""}：${stage.comment || ""}`, (stage.issues || []).map((i: string) => ({ q: i })), "interview"];
    }
  }
  return [g.skill_id, [], "doubt"];
}

export function searchResources(tags: string[], limit = 3, budget = 20.0): Row[] {
  const wanted = new Set(tags.map((t) => t.toLowerCase()));
  const hit = all("resources").filter((r) => (r.skill_tags as string[]).some((t) => wanted.has(t.toLowerCase())));
  const sorted = sortByRank(hit, tags);
  const out: Row[] = [];
  let hours = 0;
  for (const r of sorted) {
    if (out.length && hours + r.est_hours > budget) break;
    out.push(r);
    hours += r.est_hours;
    if (out.length >= limit) break;
  }
  return out;
}

export function createGaps(session: Row, report: Row): void {
  for (const item of report.items) {
    if (item.conclusion === "held" || !item.missed_points.length) continue;
    // 未被追问到的条目不算薄弱，不生成补课缺口
    if (item.conclusion === "doubt" && item.coverage === 0 && item.defense >= 100) continue;
    const exists = all("gap_items").some((g) => g.profile_id === session.profile_id && g.skill_id === item.target && g.source_session_id === session.id);
    if (exists) continue;
    const text = item.text + " " + item.missed_points.map((p: Row) => p.q).join(" ");
    const tags = tagsForText(text);
    const resources = searchResources(tags);
    insert("gap_items", {
      id: `gap-${session.id.slice(-6)}-${item.target}`, profile_id: session.profile_id,
      skill_id: item.target, source_session_id: session.id, status: "open",
      resource_ids: resources.map((r) => r.id),
    });
  }
}

export function resourceDto(r: Row): Row {
  return {
    id: r.id, title: r.title, url: r.url, type: r.type, skill_tags: r.skill_tags,
    quality_tier: r.quality_tier, est_hours: r.est_hours, platform: r.platform,
    lang: r.lang, author: r.author, episodes: r.episodes,
    custom: r.platform === "custom" || r.quality_tier === "custom",
    note: r.note || "",
  };
}