/** 投递通知智能解析、台账增量合并与浏览器采集小书签生成器（前后端通用） */
import type { Round, Track } from "./tracker";

export interface SyncCandidate {
  company: string;
  role: string;
  round_name: string;
  round_status: "scheduled" | "pending" | "passed" | "failed";
  date: string;
  result: "ongoing" | "offer" | "rejected" | "withdrawn";
  channel: string;
  note: string;
  matched_track_id: string | null;
  matched_company: string;
  action: "update" | "create";
  raw_snippet: string;
  uid?: string;
  subject?: string;
  sender?: string;
  received_at?: string;
}

export interface IngestPayload {
  title: string;
  h1: string;
  url: string;
  ld?: string;
  text: string;
  mode?: "auto" | "jd" | "track";
}

const COMPANY_STOP =
  /(科技有限公司|网络科技有限公司|信息技术有限公司|股份有限公司|有限公司|集团|科技|校园招聘|社招|招聘组|招聘团队|hr团队|hr|校招)$/i;

const KNOWN_COMPANIES = [
  "字节跳动", "腾讯", "阿里巴巴", "阿里云", "蚂蚁集团", "美团", "京东", "百度", "华为", "小米",
  "快手", "拼多多", "滴滴", "网易", "哔哩哔哩", "B站", "米哈游", "小红书", "携程", "商汤",
  "智谱AI", "MiniMax", "月之暗面", "Kimi", "DeepSeek", "宇树", "大疆", "Shopee", "Shein",
];

const CHANNELS = ["Boss直聘", "牛客", "实习僧", "邮箱", "内推", "小红书", "拉勾", "猎聘", "智联"];

export function normalizeCompany(name: string): string {
  let s = (name || "").trim().replace(/[\s·\-_/()（）【】[\]]+/g, "").toLowerCase();
  for (let i = 0; i < 4; i++) {
    const next = s.replace(COMPANY_STOP, "");
    if (!next || next === s) break;
    s = next;
  }
  return s;
}

function extractCompany(block: string, subject = ""): string {
  const joined = `${subject}\n${block}`;
  for (const m of joined.matchAll(/[【[]([^【[\]】]{2,24})[】\]]/g)) {
    const cand = m[1].trim();
    if (/通知|邀请|面试|笔试|系统|重要|提醒|回复/.test(cand)) continue;
    const cleaned = cand.replace(/(校园招聘|社会招聘|招聘|校招|HR|官方)$/, "").trim();
    if (cleaned.length >= 2) return cleaned.slice(0, 24);
  }
  const pats = [
    /(?:感谢您(?:投递|应聘|关注|参加)|欢迎加入|欢迎参加)\s*([^\s，,。！!：:]{2,20}?)(?:的|校园|20\d{2}|面试|笔试|岗位|实习)/,
    /来自\s*([^\s，,。！!：:]{2,20}?)\s*(?:HR|面试官|招聘)/,
    /([^\s，,。！!：:]{2,16}?)(?:校园招聘|面试邀约|笔试邀请|录用通知)/,
  ];
  for (const p of pats) {
    const pm = joined.match(p);
    if (pm?.[1]) {
      const c = pm[1].replace(/(校园招聘|校招|招聘|公司)$/, "").trim();
      if (c.length >= 2 && c.length <= 20 && !/(我们|您的|同学|先生|女士|请您)/.test(c)) return c;
    }
  }
  const low = joined.toLowerCase();
  for (const k of KNOWN_COMPANIES) {
    if (low.includes(k.toLowerCase())) return k === "B站" ? "哔哩哔哩" : k;
  }
  return "";
}

function extractRole(block: string, subject = ""): string {
  const joined = `${subject}\n${block}`;
  const pats = [
    /(?:应聘岗位|投递岗位|面试岗位|职位名称|岗位名称|应聘职位|岗位|职位)[：:\s]+([^\n，,。；;()（）]{2,36})/,
    /申请的[「【[]?([^\n，,。；;】\]」]{2,34}?)[」】\]]?(?:岗位|职位|进入|已|目前|初筛)/,
    /(?:邀请您参加|进入)\s*(?:[^\s\-—·]{2,12}\s*[-—·]\s*)([^\n，,。]{3,28}(?:工程师|实习生|开发|算法|产品|经理|架构师|研究员|分析))/,
  ];
  for (const p of pats) {
    const m = joined.match(p);
    if (m?.[1]) {
      const role = m[1].replace(/[「」【】[\]]/g, "").trim();
      if (role.length >= 2 && role.length <= 36) return role;
    }
  }
  const m2 = joined.match(
    /((?:AI|LLM|Agent|RAG|大模型|后端|前端|全栈|算法|Python|Java|Go|C\+\+|数据|测试|产品)[^\n，,。；;]{0,16}(?:开发|工程师|实习生|实习))/i,
  );
  return m2?.[1] ? m2[1].trim().slice(0, 36) : "";
}

function extractDate(block: string, subject = ""): string {
  const joined = `${subject}\n${block}`;
  const nowYear = new Date().getFullYear();
  const iso = joined.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) {
    const [, y, mo, d] = iso;
    if (+mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31) {
      return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    }
  }
  const cn = joined.match(/(?:(20\d{2})年)?(\d{1,2})月(\d{1,2})[日号]/);
  if (cn) {
    const y = cn[1] || String(nowYear);
    const mo = Number(cn[2]);
    const d = Number(cn[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return new Date().toISOString().slice(0, 10);
}

function extractRoundAndStatus(block: string, subject = ""): {
  round_name: string;
  round_status: SyncCandidate["round_status"];
  result: SyncCandidate["result"];
} {
  const low = `${subject}\n${block}`.toLowerCase();
  const isRejected = /(感谢信|很遗憾|遗憾地|未能通过|未能匹配|暂不匹配|不合适|不再推进|流程结束|已结束|淘汰|落选|unfortunately|not moving forward)/.test(low);
  const isOffer = /(录用通知|发放offer|正式offer|offer邮件|录用意向|意向书|恭喜您获得|恭喜录用|谈薪)/.test(low)
    || (/\boffer\b/.test(low) && /(恭喜|录用|签|入职|薪资)/.test(low));
  const isScheduled = /(面试邀请|约面|面试通知|笔试邀请|笔试通知|测评通知|邀请您参加|请准时参加|面试时间|腾讯会议|飞书会议|zoom|牛客笔试|面试链接|预约面试)/.test(low);
  const isPassed = /(已通过|面试通过|笔试通过|进入下一轮|晋级|进入复试|通过初筛)/.test(low);

  let round_name = "一面";
  if (isOffer) round_name = low.includes("hr") ? "HR面" : low.includes("二面") ? "二面" : "三面";
  else if (/(hr面|hrbp|综合面|总监面)/.test(low)) round_name = "HR面";
  else if (/(三面|3面|终面|最终面)/.test(low)) round_name = "三面";
  else if (/(二面|2面|复试|second round)/.test(low)) round_name = "二面";
  else if (/(一面|1面|初试|技术面|电话面|first round)/.test(low)) round_name = "一面";
  else if (/(笔试|在线编程|上机测试|coding test)/.test(low)) round_name = "笔试";
  else if (/(测评|性格测试|行测|心理测试)/.test(low)) round_name = "测评";
  else if (/(投递成功|收到您的简历|已收到简历|网申|简历筛选)/.test(low)) round_name = "简历";

  if (isRejected) return { round_name, round_status: "failed", result: "rejected" };
  if (isOffer) return { round_name, round_status: "passed", result: "offer" };
  if (isScheduled) return { round_name, round_status: "scheduled", result: "ongoing" };
  if (isPassed) return { round_name, round_status: "passed", result: "ongoing" };
  return { round_name, round_status: "pending", result: "ongoing" };
}

function extractNote(block: string, subject = "", sourceUrl = ""): string {
  const parts: string[] = [];
  if (subject.trim()) parts.push(subject.trim().slice(0, 50));
  const tm = block.match(/(?:时间[：:\s]*)?(\d{1,2}[:：]\d{2}(?:\s*[-~至]\s*\d{1,2}[:：]\d{2})?)/);
  if (tm?.[1]) parts.push(`时间 ${tm[1].replace(/：/g, ":")}`);
  const mm = block.match(/(?:会议号|入会号)[：:\s#]*([0-9\- ]{6,16})/);
  if (mm?.[1]) parts.push(`会议号 ${mm[1].trim()}`);
  if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
    try {
      const host = new URL(sourceUrl).hostname;
      if (host) parts.push(`来源 ${host}`);
    } catch { /* ignore invalid url */ }
  }
  if (parts.length) return parts.join(" · ").slice(0, 140);
  const first = block.split(/\r?\n/).find((ln) => ln.trim()) || "";
  return first.trim().slice(0, 120);
}

function extractChannel(block: string, defaultChannel = "", sourceUrl = ""): string {
  const low = `${block}\n${sourceUrl}`.toLowerCase();
  for (const ch of CHANNELS) {
    if (low.includes(ch.toLowerCase())) return ch;
  }
  if (sourceUrl) {
    const lowUrl = sourceUrl.toLowerCase();
    if (lowUrl.includes("zhipin.com")) return "Boss直聘";
    if (lowUrl.includes("nowcoder.com")) return "牛客";
    if (lowUrl.includes("shixiseng.com")) return "实习僧";
    if (/^https?:\/\//i.test(sourceUrl)) return "官网";
  }
  return defaultChannel || "通知解析";
}

export function parseNotices(
  text: string,
  opts: { subject?: string; defaultChannel?: string; sourceUrl?: string; existingTracks?: Track[] } = {},
): SyncCandidate[] {
  const raw = (text || "").trim();
  if (!raw) return [];
  const blocks = raw.split(/\n\s*[-=]{3,}\s*\n|\n{3,}/).map((s) => s.trim()).filter(Boolean);
  const list = blocks.length > 1 ? blocks : [raw];
  const tracks = opts.existingTracks || [];

  return list.map((block) => {
    const company = extractCompany(block, opts.subject);
    const role = extractRole(block, opts.subject);
    const { round_name, round_status, result } = extractRoundAndStatus(block, opts.subject);
    const date = extractDate(block, opts.subject);
    const channel = extractChannel(block, opts.defaultChannel, opts.sourceUrl);
    const note = extractNote(block, opts.subject, opts.sourceUrl);
    const nc = normalizeCompany(company);
    const matched = nc.length >= 2
      ? tracks.find((t) => {
          const nt = normalizeCompany(t.company);
          return nt && (nt === nc || (nt.length >= 2 && (nt.includes(nc) || nc.includes(nt))));
        })
      : undefined;

    return {
      company: company || matched?.company || "",
      role: role || matched?.role || "",
      round_name,
      round_status,
      date,
      result,
      channel,
      note,
      matched_track_id: matched?.id ?? null,
      matched_company: matched?.company || "",
      action: matched ? "update" : "create",
      raw_snippet: `${opts.subject || ""} ${block}`.replace(/\s+/g, " ").trim().slice(0, 180),
    };
  });
}

export function mergeRoundIntoTrack(rounds: Round[], item: Pick<SyncCandidate, "round_name" | "round_status" | "date" | "note">): Round[] {
  const rname = (item.round_name || "一面").trim().slice(0, 20);
  const copy = rounds.map((r) => ({ ...r }));
  if (rname === "简历") return copy;
  const idx = copy.findIndex((r) => r.name === rname);
  if (idx === -1) {
    copy.push({ name: rname, date: (item.date || "").slice(0, 10), status: item.round_status || "scheduled", note: (item.note || "").slice(0, 200) });
  } else {
    const cur = copy[idx];
    if (item.date) cur.date = item.date.slice(0, 10);
    cur.status = item.round_status || cur.status;
    if (item.note && !(cur.note || "").includes(item.note)) {
      cur.note = [cur.note, item.note].filter(Boolean).join(" · ").slice(0, 200);
    }
  }
  return copy;
}

export function encodeIngestPayload(payload: IngestPayload): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function decodeIngestPayload(raw: string): IngestPayload | null {
  try {
    const clean = raw.replace(/^#?payload=/, "").trim();
    if (!clean) return null;
    const b64 = clean.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (clean.length % 4)) % 4);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<IngestPayload>;
    if (!parsed || typeof parsed.text !== "string") return null;
    return {
      title: String(parsed.title || ""),
      h1: String(parsed.h1 || ""),
      url: String(parsed.url || ""),
      ld: parsed.ld ? String(parsed.ld) : "",
      text: parsed.text,
      mode: parsed.mode === "jd" || parsed.mode === "track" ? parsed.mode : "auto",
    };
  } catch {
    return null;
  }
}

export function buildBookmarkletHref(origin: string, pid: string, mode: "auto" | "jd" | "track" = "auto"): string {
  const target = `${origin.replace(/\/+$/, "")}/p/${encodeURIComponent(pid)}/ingest?mode=${mode}`;
  // 自包含小书签：只在用户主动点击书签的已登录页面读 DOM 正文，绝不触碰 Cookie
  const code = `(function(){try{var t=(document.body&&document.body.innerText||'').replace(/\\s+\\n/g,'\\n').slice(0,5500);var ld='';var s=document.querySelector('script[type="application/ld+json"]');if(s)ld=s.textContent||'';var p={title:document.title||'',h1:(document.querySelector('h1')||{}).innerText||'',url:location.href,ld:ld.slice(0,1500),text:t,mode:'${mode}'};var u=new TextEncoder().encode(JSON.stringify(p));var b='';for(var i=0;i<u.length;i++)b+=String.fromCharCode(u[i]);var tok=btoa(b).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText('[OfferLab采集]\\n'+p.title+'\\n'+p.url+'\\n\\n'+p.text).catch(function(){});}var w=window.open('${target}#payload='+tok,'_blank');if(!w)alert('弹窗被浏览器拦截，页面正文已复制到剪贴板，回 OfferLab 直接粘贴即可导入！');}catch(e){alert('采集失败: '+e.message);}})();`;
  return `javascript:${encodeURIComponent(code)}`;
}
