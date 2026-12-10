/** 简历文本确定性结构化提取与 Schema 规范化（支持离线解析与大模型/标准 JSON Resume 输出归一化） */
import type { Bullet, CustomSection, EducationItem, ExperienceItem, ProjectItem, Resume, SkillItem } from "./types";

export const RESUME_PARSE_SYSTEM = `你是精准的中文简历结构化解析器。将输入的简历内容转化为严格符合以下结构的 JSON 对象（只输出 JSON，绝不编造原文没有的经历或数字）：
{
  "basics": {"name": "姓名", "label": "求职意向/目标岗位", "email": "邮箱", "phone": "手机号", "gender": "", "age": "", "summary": "个人总结", "website": "", "github": ""},
  "education": [{"school": "学校", "degree": "本科/硕士", "major": "专业", "start": "2022-09", "end": "2026-06", "gpa": "", "courses": [], "honors": []}],
  "skills": [{"name": "技能名(如 Python / RAG / Redis)", "claimedLevel": "精通|熟悉|了解", "detail": "原文该项技能具体描述"}],
  "projects": [{"name": "项目名", "stack": ["技术栈"], "link": "", "bullets": ["职责与量化成果条目1", "条目2"]}],
  "experience": [{"org": "公司/机构", "role": "岗位", "start": "2025-06", "end": "2025-09", "summary": "", "bullets": ["工作成果1", "工作成果2"]}],
  "sections": [{"title": "荣誉奖项或校园经历", "items": [{"heading": "标题", "sub": "", "meta": "时间", "bullets": ["详情"]}]}]
}`;

const SEC_PATTERNS: [string, RegExp][] = [
  ["education", /^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:教育经历|教育背景|学历背景|education)\s*[:：]?$/i],
  ["skills", /^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:专业技能|技能清单|技术栈|核心技能|个人技能|技能|skills|technical\s+skills)\s*[:：]?$/i],
  ["experience", /^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:实习经历|工作经历|工作经验|实习经验|work\s+experience|experience|internship)\s*[:：]?$/i],
  ["projects", /^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:项目经历|项目经验|核心项目|开源项目|projects)\s*[:：]?$/i],
  ["summary", /^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:个人总结|自我评价|个人优势|个人简介|summary|profile|about\s+me)\s*[:：]?$/i],
  ["honors", /^(?:[0-9一二三四五六七八九十]+[、.．\s]*)?(?:荣誉奖项|获奖情况|竞赛获奖|证书资质|校园经历|honors|awards|certificates)\s*[:：]?$/i],
];

const KNOWN_TECH = [
  "Python", "FastAPI", "Django", "Flask", "Java", "Spring", "Golang", "Go", "C++", "Rust",
  "TypeScript", "JavaScript", "React", "Vue", "Next.js", "Node.js", "Tailwind", "SQL", "MySQL",
  "PostgreSQL", "Redis", "MongoDB", "Kafka", "RabbitMQ", "Docker", "Kubernetes", "K8s", "Linux",
  "Git", "PyTorch", "TensorFlow", "LLM", "RAG", "LangChain", "LangGraph", "Agent", "Milvus", "FAISS",
];

const DATE_SPAN_RE =
  /((?:20\d{2}|19\d{2})[./年-]\d{1,2}(?:[./月-]\d{1,2}日?)?)\s*(?:[-~—–至到]+)\s*((?:20\d{2}|19\d{2})[./年-]\d{1,2}(?:[./月-]\d{1,2}日?)?|至今|现在|present|current)/i;

const cleanLine = (line: string) => line.replace(/^[\s#>*]+/, "").replace(/\*\*(.*?)\*\*/g, "$1").trim();
const isBullet = (line: string) => /^(?:[-•·▪▸►*+]|\d+[.)、])\s+/.test(line.trim());
const stripBullet = (line: string) => line.trim().replace(/^(?:[-•·▪▸►*+]|\d+[.)、])\s+/, "").trim();

function detectLevel(text: string): "了解" | "熟悉" | "精通" {
  if (/(精通|深入|核心|熟练掌握)/.test(text)) return "精通";
  if (/(了解|初步|接触|基础)/.test(text)) return "了解";
  return "熟悉";
}

export function heuristicParseResume(rawText: string): Record<string, unknown> {
  const lines = (rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const joined = lines.join("\n");

  const email = joined.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] || "";
  const phone = joined.match(/(?:(?:\+?86)[-\s]?)?(1[3-9]\d{9})/)?.[1] || "";
  let github = joined.match(/https?:\/\/github\.com\/[A-Za-z0-9_.-]+|github\.com\/[A-Za-z0-9_.-]+/i)?.[0] || "";
  if (github && !github.startsWith("http")) github = `https://${github}`;
  const age = joined.match(/(\d{2})\s*岁/)?.[1] || "";
  const genderM = joined.match(/(?:性别[:：\s]*)([男女])|(?:^|[\s|｜/·])([男女])(?:$|[\s|｜/·])/);
  const gender = genderM?.[1] || genderM?.[2] || "";
  const roleM = joined.match(/(?:求职意向|目标岗位|应聘岗位|意向岗位)[:：\s]*([^\n|｜/]{2,28})/);

  let name = joined.match(/(?:姓名)[:：\s]*([^\s|｜/，,]{2,12})/)?.[1]?.trim() || "";
  if (!name) {
    for (const ln of lines.slice(0, 5)) {
      const c = cleanLine(ln).split(/[\s|｜/·]+/)[0]?.trim() || "";
      if (c.length >= 2 && c.length <= 10 && !/(简历|求职|电话|邮箱|@|工程师|大学|学院)/.test(c)) {
        name = c;
        break;
      }
    }
  }

  let label = roleM?.[1]?.trim() || "";
  if (!label) {
    for (const ln of lines.slice(0, 8)) {
      const m = ln.match(/([A-Za-z0-9\u4e00-\u9fa5][A-Za-z0-9\u4e00-\u9fa5 +#-]{1,20}(?:工程师|实习生|开发|算法|经理|研究员|架构师|产品))/);
      if (m?.[1]) {
        label = m[1].trim();
        break;
      }
    }
  }

  const buckets: Record<string, string[]> = {
    header: [], summary: [], education: [], skills: [], projects: [], experience: [], honors: [],
  };
  let curSec = "header";
  for (const ln of lines) {
    const cleaned = cleanLine(ln);
    let hitSec = "";
    if (cleaned.length <= 20) {
      for (const [key, pat] of SEC_PATTERNS) {
        if (pat.test(cleaned)) {
          hitSec = key;
          break;
        }
      }
    }
    if (hitSec) {
      curSec = hitSec;
      continue;
    }
    buckets[curSec].push(ln);
  }

  const education: Record<string, unknown>[] = [];
  const eduLines = buckets.education.length
    ? buckets.education
    : buckets.header.filter((ln) => /(大学|学院|University|College)/i.test(ln));
  let curEdu: Record<string, unknown> | null = null;
  for (const ln of eduLines) {
    const c = stripBullet(cleanLine(ln));
    const sch = c.match(/([^\s|｜/·，,]{2,20}(?:大学|学院|University|Institute|College))/i);
    if (sch?.[1]) {
      if (curEdu) education.push(curEdu);
      const dt = c.match(DATE_SPAN_RE);
      const deg = c.match(/(博士|硕士|研究生|本科|学士|大专|Master|Bachelor|Ph\.?D)/i);
      let rest = c.replace(sch[1], " ");
      if (dt) rest = rest.replace(dt[0], " ");
      if (deg) rest = rest.replace(deg[1], " ");
      const parts = rest.split(/[|｜/·，,\s]+/).map((p) => p.trim()).filter((p) => p.length >= 2);
      curEdu = {
        school: sch[1],
        degree: deg?.[1] || "",
        major: parts[0]?.slice(0, 24) || "",
        start: dt?.[1] || "",
        end: dt?.[2] || "",
        gpa: "",
        courses: [] as string[],
        honors: [] as string[],
      };
    } else if (curEdu) {
      if (/(GPA|绩点|排名|前\s*\d+%)/i.test(c) && !curEdu.gpa) curEdu.gpa = c.slice(0, 40);
      else if (/(主修|课程)/.test(c)) {
        curEdu.courses = c.replace(/^.*?(?:课程|主修)[:：\s]*/, "").split(/[,，、/；;\s]+/).filter(Boolean).slice(0, 10);
      } else if (/(奖|荣誉|优秀|竞赛)/.test(c)) {
        (curEdu.honors as string[]).push(c.slice(0, 60));
      }
    }
  }
  if (curEdu) education.push(curEdu);

  const skills: Record<string, unknown>[] = [];
  const seenSk = new Set<string>();
  for (const ln of buckets.skills) {
    const c = stripBullet(cleanLine(ln));
    if (!c) continue;
    const colon = c.match(/^([A-Za-z0-9+#./\u4e00-\u9fa5\s]{2,22})[:：]\s*(.+)$/);
    if (colon) {
      const skName = colon[1].trim();
      const detail = colon[2].trim();
      if (/^(?:精通|熟练掌握|熟练使用|熟练|熟悉|了解|掌握|常用|基础)$/.test(skName) && /[/、,，;；]/.test(detail)) {
        const lvl = detectLevel(skName);
        for (const tok of detail.split(/[/、,，;；]+/)) {
          const t = tok.trim();
          if (((t.length >= 2 && t.length <= 24) || /^[CR]$/i.test(t)) && !seenSk.has(t.toLowerCase())) {
            seenSk.add(t.toLowerCase());
            skills.push({ name: t, claimedLevel: lvl, detail: "" });
          }
        }
        continue;
      }
      if (!seenSk.has(skName.toLowerCase())) {
        seenSk.add(skName.toLowerCase());
        skills.push({ name: skName.slice(0, 30), claimedLevel: detectLevel(c), detail: detail.slice(0, 140) });
      }
    } else if (c.length <= 45 && /[/、,，]/.test(c)) {
      for (const tok of c.split(/[/、,，;；]+/)) {
        const t = tok.trim();
        if (t.length >= 2 && t.length <= 24 && !seenSk.has(t.toLowerCase())) {
          seenSk.add(t.toLowerCase());
          skills.push({ name: t, claimedLevel: detectLevel(t), detail: "" });
        }
      }
    } else {
      const hitTech = KNOWN_TECH.find((t) => c.toLowerCase().includes(t.toLowerCase()));
      const skName = hitTech || c.split(/\s+/)[0].slice(0, 20);
      if (skName && !seenSk.has(skName.toLowerCase())) {
        seenSk.add(skName.toLowerCase());
        skills.push({ name: skName, claimedLevel: detectLevel(c), detail: c.slice(0, 140) });
      }
    }
  }
  if (!skills.length) {
    for (const tech of KNOWN_TECH) {
      const esc = tech.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(?<![A-Za-z])${esc}(?![A-Za-z])`, "i").test(joined)) {
        skills.push({ name: tech, claimedLevel: "熟悉", detail: "" });
        if (skills.length >= 8) break;
      }
    }
  }

  const parseBlocks = (secLines: string[], kind: "projects" | "experience") => {
    const items: Record<string, unknown>[] = [];
    let cur: Record<string, unknown> | null = null;
    for (const rawLn of secLines) {
      const c = cleanLine(rawLn);
      if (!c) continue;
      const dt = c.match(DATE_SPAN_RE);
      const bullet = isBullet(rawLn) || isBullet(c);
      const looksHeader = !bullet && (Boolean(dt) || (c.length <= 46 && !/[。；;]$/.test(c)));
      if (looksHeader && (!cur || (cur.bullets as string[]).length > 0 || dt)) {
        if (cur && ((cur.bullets as string[]).length || cur.name || cur.org)) items.push(cur);
        const titlePart = dt ? c.replace(dt[0], " ").trim() : c;
        const segs = titlePart.split(/\s*[|｜·—–-]\s*|\s{2,}/).map((p) => p.trim()).filter(Boolean);
        if (kind === "projects") {
          cur = {
            name: (segs[0] || titlePart).slice(0, 50),
            stack: KNOWN_TECH.filter((t) => c.toLowerCase().includes(t.toLowerCase())).slice(0, 6),
            link: "",
            bullets: [] as string[],
          };
        } else {
          cur = {
            org: (segs[0] || titlePart).slice(0, 40),
            role: (segs[1] || label || "实习生").slice(0, 36),
            start: dt?.[1] || "",
            end: dt?.[2] || "",
            summary: "",
            bullets: [] as string[],
          };
        }
      } else {
        const btxt = stripBullet(c);
        if (!btxt) continue;
        if (!cur) {
          cur = kind === "projects"
            ? { name: "核心项目经历", stack: [] as string[], link: "", bullets: [] as string[] }
            : { org: "实习/工作经历", role: label || "研发工程师", start: "", end: "", summary: "", bullets: [] as string[] };
        }
        (cur.bullets as string[]).push(btxt.slice(0, 240));
        if (kind === "projects") {
          const st = cur.stack as string[];
          for (const t of KNOWN_TECH) {
            if (st.length < 6 && btxt.toLowerCase().includes(t.toLowerCase()) && !st.includes(t)) st.push(t);
          }
        }
      }
    }
    if (cur && ((cur.bullets as string[]).length || cur.name || cur.org)) items.push(cur);
    return items;
  };

  const sections: Record<string, unknown>[] = [];
  if (buckets.honors.length) {
    const hon = buckets.honors.map((x) => stripBullet(cleanLine(x))).filter(Boolean);
    if (hon.length) {
      sections.push({
        title: "荣誉与校园经历",
        items: [{ heading: "获奖与经历汇总", sub: "", meta: "", bullets: hon.slice(0, 10) }],
      });
    }
  }

  return {
    basics: {
      name: name || "未命名候选人",
      label,
      email,
      phone,
      gender,
      age,
      summary: buckets.summary.map((x) => stripBullet(cleanLine(x))).join(" ").slice(0, 300),
      website: "",
      github,
    },
    education,
    skills,
    projects: parseBlocks(buckets.projects, "projects"),
    experience: parseBlocks(buckets.experience, "experience"),
    sections,
  };
}

export function normalizeParsedResume(raw: Record<string, unknown>, profileId = ""): Resume {
  const bIn = (raw.basics && typeof raw.basics === "object" ? raw.basics : {}) as Record<string, unknown>;
  const mkBullets = (list: unknown, prefix: string): Bullet[] => {
    if (!Array.isArray(list)) return [];
    const out: Bullet[] = [];
    for (const item of list) {
      const text = String(typeof item === "object" && item !== null ? (item as Record<string, unknown>).text || "" : item || "").trim();
      if (!text) continue;
      out.push({
        id: `${prefix}-b${out.length + 1}`,
        text: text.slice(0, 300),
        "x-defense": { interrogated: 0, held: 0, broken: 0 },
      });
    }
    return out;
  };

  const education: EducationItem[] = [];
  for (const e of (Array.isArray(raw.education) ? raw.education : [])) {
    if (!e || typeof e !== "object") continue;
    const er = e as Record<string, unknown>;
    const school = String(er.school || er.institution || "").trim();
    if (!school && !er.major) continue;
    education.push({
      id: `ed-${String(education.length + 1).padStart(2, "0")}`,
      school: school.slice(0, 60),
      degree: String(er.degree || er.studyType || "").trim().slice(0, 24),
      major: String(er.major || er.area || "").trim().slice(0, 40),
      start: String(er.start || er.startDate || "").trim().slice(0, 20),
      end: String(er.end || er.endDate || "").trim().slice(0, 20),
      gpa: String(er.gpa || er.score || "").trim().slice(0, 30),
      courses: (Array.isArray(er.courses) ? er.courses : []).map((c) => String(c).trim().slice(0, 30)).filter(Boolean).slice(0, 12),
      honors: (Array.isArray(er.honors) ? er.honors : []).map((h) => String(h).trim().slice(0, 60)).filter(Boolean).slice(0, 8),
    });
  }

  const skills: SkillItem[] = [];
  const seenSk = new Set<string>();
  for (const s of (Array.isArray(raw.skills) ? raw.skills : [])) {
    const sr = (typeof s === "string" ? { name: s, claimedLevel: "熟悉" } : s) as Record<string, unknown>;
    if (!sr || typeof sr !== "object") continue;
    const sname = String(sr.name || "").trim().slice(0, 40);
    if (!sname || seenSk.has(sname.toLowerCase())) continue;
    seenSk.add(sname.toLowerCase());
    const rawLvl = String(sr.claimedLevel || sr.level || "熟悉").trim();
    const lvl = rawLvl === "了解" || rawLvl === "熟悉" || rawLvl === "精通" ? rawLvl : detectLevel(rawLvl);
    const kwDetail = Array.isArray(sr.keywords) ? sr.keywords.map((k) => String(k).trim()).filter(Boolean).join("、") : "";
    skills.push({
      id: `sk-${String(skills.length + 1).padStart(2, "0")}`,
      name: sname,
      claimedLevel: lvl,
      verifiedLevel: String(sr.verifiedLevel || ""),
      lastVerifiedAt: String(sr.lastVerifiedAt || ""),
      detail: String(sr.detail || kwDetail || "").trim().slice(0, 160),
      "x-evidence": [],
    });
  }

  const projects: ProjectItem[] = [];
  for (const p of (Array.isArray(raw.projects) ? raw.projects : [])) {
    if (!p || typeof p !== "object") continue;
    const pr = p as Record<string, unknown>;
    const pid = `pr-${String(projects.length + 1).padStart(2, "0")}`;
    let bullets = mkBullets(pr.bullets || pr.highlights || [], pid);
    if (!bullets.length && pr.description) bullets = mkBullets([pr.description], pid);
    const pname = String(pr.name || "").trim().slice(0, 60);
    if (!pname && !bullets.length) continue;
    const stackRaw = pr.stack || pr.keywords || [];
    const stack = (typeof stackRaw === "string" ? stackRaw.split(/[,，/、\s]+/) : Array.isArray(stackRaw) ? stackRaw : [])
      .map((x) => String(x).trim().slice(0, 24)).filter(Boolean).slice(0, 8);
    projects.push({
      id: pid,
      name: pname || `项目 ${projects.length + 1}`,
      stack,
      link: String(pr.link || pr.url || "").trim().slice(0, 160),
      bullets,
    });
  }

  const expIn = Array.isArray(raw.experience) ? raw.experience : Array.isArray(raw.work) ? raw.work : [];
  const experience: ExperienceItem[] = [];
  for (const ex of expIn) {
    if (!ex || typeof ex !== "object") continue;
    const er = ex as Record<string, unknown>;
    const eid = `ex-${String(experience.length + 1).padStart(2, "0")}`;
    const bullets = mkBullets(er.bullets || er.highlights || [], eid);
    const org = String(er.org || er.name || er.company || "").trim().slice(0, 60);
    if (!org && !bullets.length) continue;
    experience.push({
      id: eid,
      org: org || "实习单位",
      role: String(er.role || er.position || "").trim().slice(0, 40),
      start: String(er.start || er.startDate || "").trim().slice(0, 20),
      end: String(er.end || er.endDate || "").trim().slice(0, 20),
      summary: String(er.summary || "").trim().slice(0, 200),
      bullets,
    });
  }

  const sections: CustomSection[] = [];
  for (const sec of (Array.isArray(raw.sections) ? raw.sections : [])) {
    if (!sec || typeof sec !== "object") continue;
    const sr = sec as Record<string, unknown>;
    const sid = `sec-${String(sections.length + 1).padStart(2, "0")}`;
    const items: CustomSection["items"] = [];
    for (const it of (Array.isArray(sr.items) ? sr.items : [])) {
      if (!it || typeof it !== "object") continue;
      const ir = it as Record<string, unknown>;
      const iid: string = `${sid}-i${items.length + 1}`;
      const bullets = mkBullets(ir.bullets || [], iid);
      const heading = String(ir.heading || "").trim().slice(0, 60);
      if (!heading && !bullets.length) continue;
      items.push({
        id: iid,
        heading: heading || "条目",
        sub: String(ir.sub || "").trim().slice(0, 60),
        meta: String(ir.meta || "").trim().slice(0, 30),
        bullets,
      });
    }
    if (items.length) {
      sections.push({
        id: sid,
        title: String(sr.title || "附加模块").trim().slice(0, 30),
        items,
      });
    }
  }

  return {
    basics: {
      name: String(bIn.name || raw.name || "未命名候选人").trim().slice(0, 40) || "未命名候选人",
      label: String(bIn.label || bIn.title || "").trim().slice(0, 60),
      email: String(bIn.email || "").trim().slice(0, 80),
      phone: String(bIn.phone || "").trim().slice(0, 30),
      gender: String(bIn.gender || "").trim().slice(0, 10),
      age: String(bIn.age || "").trim().slice(0, 10),
      summary: String(bIn.summary || "").trim().slice(0, 500),
      photo: String(bIn.photo || ""),
      website: String(bIn.website || bIn.url || "").trim().slice(0, 160),
      github: String(bIn.github || "").trim().slice(0, 160),
    },
    education,
    skills,
    experience,
    projects,
    sections,
    "x-meta": {
      schemaVersion: "1.0",
      profileId,
      updatedAt: new Date().toISOString(),
      hidden: [],
    },
  };
}
