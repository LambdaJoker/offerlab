// 在线版路由表：镜像 backend/app/api/* 的全部 REST 契约（路径/状态码/detail 形状一致）。
import { generateExamPoints } from "./exam";
import { gapContext, resourceDto, searchResources, sortByRank, tagsForGap, tagsForText } from "./gaps";
import * as grill from "./grill";
import * as interview from "./interview";
import { extractJd } from "./jd";
import { emptyResume, interrogatableItems, latestResume, normalizeResume, saveResumeVersion, validateResume } from "./resume";
import { all, commit, get, insert, newId, nowIso, remove, type Row } from "./store";

export interface Res { status: number; body?: any; detail?: any }
const ok = (body: any, status = 200): Res => ({ status, body });
const err = (status: number, detail: any): Res => ({ status, detail });

const SOURCES: Record<string, Row> = {
  tencent: { label: "腾讯招聘", home: "https://careers.tencent.com", region: "cn" },
  alibaba: { label: "阿里招聘", home: "https://talent.alibaba.com", region: "cn" },
  netease: { label: "网易招聘", home: "https://hr.163.com", region: "cn" },
  shixiseng: { label: "实习僧", home: "https://www.shixiseng.com", region: "cn" },
  remotive: { label: "Remotive", home: "https://remotive.com", region: "global" },
  remoteok: { label: "Remote OK", home: "https://remoteok.com", region: "global" },
  jobicy: { label: "Jobicy", home: "https://jobicy.com", region: "global" },
  hn: { label: "HN Who is hiring", home: "https://news.ycombinator.com/submitted?id=whoishiring", region: "global" },
};
const BLOCKED: Record<string, Row> = {
  bytedance: { label: "字节跳动", home: "https://jobs.bytedance.com", reason: "网关拒绝匿名接口请求（HTTP 405）" },
  meituan: { label: "美团招聘", home: "https://zhaopin.meituan.com", reason: "岗位接口返回未授权（401）" },
  jd: { label: "京东招聘", home: "https://zhaopin.jd.com", reason: "接口返回 NotLogin，需登录" },
  baidu: { label: "百度招聘", home: "https://talent.baidu.com", reason: "接口需登录鉴权，匿名无数据" },
  huawei: { label: "华为招聘", home: "https://career.huawei.com", reason: "门户搜索页匿名返回 404（接口改版），无公开数据" },
  xiaomi: { label: "小米招聘", home: "https://hr.xiaomi.com", reason: "匿名仅返回 SPA 壳页，岗位列表走登录态接口" },
  pdd: { label: "拼多多招聘", home: "https://jobs.pinduoduo.com", reason: "jobs 域名匿名 302 跳集团首页，无公开列表接口" },
  kuaishou: { label: "快手招聘", home: "https://zhaopin.kuaishou.com", reason: "匿名跳转 .cn 壳页（约 2KB），列表需登录态" },
  didi: { label: "滴滴招聘", home: "https://talent.didiglobal.com", reason: "匿名仅返回 SPA 壳页，岗位列表需登录态" },
  zhipin: { label: "Boss直聘", home: "https://www.zhipin.com", reason: "风控拦截（环境异常 code 37），需浏览器登录态" },
  zhaopin: { label: "智联招聘", home: "https://www.zhaopin.com", reason: "搜索接口需登录 Cookie，匿名返回空结果" },
  "51job": { label: "前程无忧", home: "https://www.51job.com", reason: "搜索页匿名仅返回前端壳，列表接口需登录/风控" },
  liepin: { label: "猎聘", home: "https://www.liepin.com", reason: "匿名搜索页只给登录引导，不返回岗位数据" },
  lagou: { label: "拉勾招聘", home: "https://www.lagou.com", reason: "返回滑块风控验证页（captcha / waf）" },
};

const LEVEL_W: Record<string, number> = { 精通: 1.0, 熟悉: 0.7, 了解: 0.4, 薄弱: 0.1 };
const LEVEL_DOWN: Record<string, string> = { 精通: "熟悉", 熟悉: "了解", 了解: "薄弱", 薄弱: "薄弱" };
const WORD_DOWN: Record<string, string> = {
  精通: "熟悉", 熟悉: "了解", 主导: "参与", 负责: "参与",
  独立: "协作", 实现: "参与实现", 设计: "参与设计", 提升: "改善",
};
const RESULTS = new Set(["ongoing", "offer", "rejected", "withdrawn"]);
const ROUND_STATUS = new Set(["scheduled", "pending", "passed", "failed"]);

function profileOr404(pid: string): Row | Res {
  const p = get("profiles", pid);
  return p ?? err(404, `档案不存在: ${pid}`);
}
const isErr = (x: Row | Res): x is Res => "status" in x && !("id" in x);

function parseDate(s: string): string {
  if (!s) return nowIso();
  const d = new Date(s.replace("Z", "+00:00"));
  return isNaN(d.getTime()) ? nowIso() : d.toISOString();
}

function rounds(rs: Row[]): Row[] | Res {
  const out: Row[] = [];
  for (const r of rs || []) {
    if (!ROUND_STATUS.has(r.status)) return err(422, `未知轮次状态: ${r.status}`);
    out.push({ name: String(r.name || "").trim().slice(0, 20), date: r.date || "", status: r.status, note: r.note || "" });
  }
  return out;
}

const trackDto = (t: Row): Row => ({
  id: t.id, company: t.company, role: t.role, channel: t.channel, applied_at: t.applied_at,
  rounds: t.rounds, result: t.result, note: t.note, created_at: t.created_at, updated_at: t.updated_at,
});

function matchScore(required: string[], skills: Row[], field: string): [number, Row[]] {
  const detail: Row[] = [];
  let total = 0;
  for (const req of required) {
    const rl = req.toLowerCase();
    const hit = skills.find((s) => rl.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(rl));
    const level = (hit || {})[field] || "";
    const w = LEVEL_W[level] || 0;
    total += w;
    detail.push({ skill: req, level: level || "缺失", weight: w });
  }
  return [required.length ? Math.round((100 * total) / required.length) : 0, detail];
}

function defenseOf(data: Row): Row {
  const out: Row = { bullets: 0, interrogated: 0, held: 0, broken: 0 };
  for (const section of ["experience", "projects"]) {
    for (const entry of data[section] || []) {
      for (const b of entry.bullets || []) {
        out.bullets += 1;
        const d = b["x-defense"] || {};
        for (const k of ["interrogated", "held", "broken"]) out[k] += Number(d[k] || 0);
      }
    }
  }
  return out;
}

function nextAction(s: Row): Row {
  if (s.resume.bullets === 0) return { module: "resume", label: "先把简历写出来", why: "还没有可拷打的经历条目" };
  if (s.grill.sessions === 0) return { module: "grill", label: "开始首次拷打", why: `${s.resume.bullets} 条经历还没被实测过` };
  if (s.gaps.open > 0) return { module: "growth", label: `补 ${s.gaps.open} 个缺口`, why: `约 ${s.gaps.hours}h，B站中文精品课优先` };
  if (s.grill.broken > 0) return { module: "grill", label: "再拷打验证防线", why: `上轮击穿 ${s.grill.broken} 条，补课后该回升了` };
  if (s.radar.jds === 0) return { module: "radar", label: "粘贴目标 JD", why: "有了 JD 才能算「你以为的 vs 实测」双匹配分" };
  if (s.radar.applications === 0) return { module: "radar", label: "把岗位加入投递看板", why: `${s.radar.jds} 份 JD 已结构化，还没开始投` };
  if (s.interview.sessions === 0) return { module: "interview", label: "来一场模拟面试", why: "五阶段按你的简历方向出题" };
  if (s.tracks.ongoing === 0) return { module: "tracker", label: "记录真实面试进度", why: "投递之后用台账追踪每一轮" };
  return { module: "grill", label: "保持手感，再拷打一轮", why: "闭环已跑通，防线需要定期复测" };
}

function overview(): Res {
  const resources = all("resources");
  const resById = new Map(resources.map((r) => [r.id, r]));
  const bili = resources.filter((r) => r.platform === "bilibili" && r.type === "video" && r.lang === "zh");
  const rows: Row[] = [];
  for (const p of [...all("profiles")].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const resume = latestResume(p.id);
    const data = resume ? resume.json : {};
    const grills = all("grill_sessions").filter((g) => g.profile_id === p.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const reports = grills.filter((g) => g.report_json);
    const latest = reports[reports.length - 1];
    const firstBroken = reports.length ? reports[0].report_json.summary.broken : 0;
    const summary = latest ? latest.report_json.summary : { held: 0, broken: 0, doubt: 0 };
    const unasked = (latest ? latest.report_json.items || [] : []).filter((i: Row) => i.conclusion === "doubt" && i.coverage === 0 && i.defense >= 100).length;

    const gaps = all("gap_items").filter((g) => g.profile_id === p.id);
    const seen = new Set<string>();
    const openGaps: Row[] = [];
    let hours = 0, courses = 0;
    for (const g of gaps) {
      if (g.status !== "open" || seen.has(g.skill_id)) continue;
      seen.add(g.skill_id);
      openGaps.push(g);
      for (const rid of g.resource_ids) {
        const r = resById.get(rid);
        if (r) { hours += r.est_hours; courses += 1; }
      }
    }
    const done = new Set(gaps.filter((g) => g.status === "done").map((g) => g.skill_id)).size
      - [...seen].filter((id) => gaps.some((g) => g.status === "done" && g.skill_id === id)).length;

    const jds = all("jd_targets").filter((j) => j.profile_id === p.id);
    const apps = all("applications").filter((a) => a.profile_id === p.id);
    const stages: Record<string, number> = { want: 0, applied: 0, interview: 0, offer: 0, rejected: 0 };
    for (const a of apps) if (a.stage in stages) stages[a.stage] += 1;

    const ivs = all("interview_sessions").filter((i) => i.profile_id === p.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
    const ivReports = ivs.filter((i) => i.report_json).map((i) => i.report_json);
    const tracks = all("interview_tracks").filter((t) => t.profile_id === p.id);
    const debriefs = all("debrief_items").filter((d) => d.profile_id === p.id);
    const skills = all("skill_graph").filter((k) => k.profile_id === p.id);

    const s: Row = {
      id: p.id, name: p.name, target_role: p.target_role, created_at: p.created_at,
      demo: p.name.startsWith("演示"),
      resume: {
        version: resume ? resume.version : 0,
        skills: (data.skills || []).length,
        updated_at: data["x-meta"]?.updatedAt || "",
        ...defenseOf(data),
      },
      grill: {
        sessions: reports.length,
        latest_id: latest ? latest.id : "",
        latest_at: latest ? latest.created_at : "",
        turns: latest ? latest.report_json.turns || 0 : 0,
        suspicion: latest ? latest.report_json.suspicion || 0 : 0,
        held: summary.held, broken: summary.broken, doubt: summary.doubt - unasked, unasked,
        first_broken: firstBroken,
        recovered: reports.length > 1 ? Math.max(0, firstBroken - summary.broken) : 0,
      },
      gaps: { open: openGaps.length, done, hours: Math.round(hours * 10) / 10, courses },
      skills: {
        total: skills.length,
        verified: skills.filter((k) => k.verified).length,
        downgraded: skills.filter((k) => k.verified && k.claimed && k.verified !== k.claimed).length,
      },
      radar: { jds: jds.length, applications: apps.length, stages },
      interview: { sessions: ivs.length, overall: ivReports.length ? ivReports[ivReports.length - 1].overall || 0 : null },
      tracks: {
        companies: tracks.length,
        rounds: tracks.reduce((a, t) => a + (t.rounds || []).length, 0),
        ongoing: tracks.filter((t) => t.result === "ongoing").length,
        offers: tracks.filter((t) => t.result === "offer").length,
      },
      debrief: { open: debriefs.filter((d) => d.status === "open").length, total: debriefs.length },
    };
    s.next = nextAction(s);
    rows.push(s);
  }
  return ok({
    profiles: rows,
    library: {
      resources: resources.length, bili_zh: bili.length,
      bili_hours: Math.round(bili.reduce((a, r) => a + r.est_hours, 0) * 10) / 10,
      questions: all("question_bank").length, projects: all("portfolio_projects").length,
    },
  });
}

function tutorials(p: Row): Row[] {
  const byId = new Map(all("resources").map((r) => [r.id, r]));
  const docs = (p.tutorial_resource_ids as string[]).map((i) => byId.get(i)).filter(Boolean) as Row[];
  const vids = searchResources(p.covers_skills, 2, 60.0);
  const seen = new Set(vids.map((r) => r.id));
  return [...vids, ...docs.filter((r) => !seen.has(r.id))].slice(0, 4).map(resourceDto);
}

function gapDto(g: Row): Row {
  const [text, missed, conclusion] = gapContext(g);
  const tags = tagsForGap(g.skill_id, text, missed);
  let rows = g.resource_ids.length ? (all("resources").filter((r) => g.resource_ids.includes(r.id))) : [];
  if (!rows.length) rows = searchResources(tags);
  rows = sortByRank(rows, tags);
  return {
    id: g.id, target: g.skill_id, status: g.status, source_session_id: g.source_session_id,
    text, conclusion, missed_points: missed, tags,
    resources: rows.map(resourceDto),
    est_hours: Math.round(rows.reduce((a, r) => a + r.est_hours, 0) * 10) / 10,
    search_keywords: rows.length ? [] : tags,
  };
}

function debriefDto(d: Row): Row {
  let rows = d.resource_ids.length ? all("resources").filter((r) => d.resource_ids.includes(r.id)) : [];
  if (!rows.length) rows = searchResources(d.tags);
  return {
    id: d.id, question: d.question, answer: d.answer, company: d.company, status: d.status,
    tags: d.tags, created_at: d.created_at, resources: rows.map(resourceDto),
    est_hours: Math.round(rows.reduce((a, r) => a + r.est_hours, 0) * 10) / 10,
    search_keywords: rows.length ? [] : d.tags,
  };
}

function mockGenerate(kind: string, resume: Row, jd: Row | null): string {
  const basics = resume.basics || {};
  const name = basics.name || "候选人";
  const label = basics.label || (jd ? jd.title : "") || "目标岗位";
  const skills = (resume.skills || []).slice(0, 4).map((s: Row) => s.name);
  const skillStr = skills.length ? skills.join("、") : "相关技术";
  const bullets: string[] = [];
  for (const p of resume.projects || []) for (const b of p.bullets || []) bullets.push(b.text);
  for (const e of resume.experience || []) for (const b of e.bullets || []) bullets.push(b.text);
  const highlight = bullets[0] || "在项目中积累了扎实的落地经验";
  const company = jd ? jd.company : "";
  if (kind === "self_intro") {
    return `面试官好，我是${name}，应聘${label}。我熟悉${skillStr}。代表性成果：${highlight}。这段经历让我具备了岗位所需的核心能力，希望有机会加入团队，把经验转化为实际价值。`;
  }
  return `尊敬的${company || "招聘团队"}：\n\n您好！我是${name}，诚挚应聘${label}一职。我熟悉${skillStr}，与岗位要求高度契合。\n\n在过往实践中，${highlight}。这些成果证明我具备岗位所需的技术深度与落地能力。\n\n期待能加入贵团队，以量化成果持续创造价值。感谢您的时间，盼复。\n\n${name}`;
}

function putResume(pid: string, body: Row): Res {
  const data = normalizeResume(body || {});
  const errs = validateResume(data);
  if (errs.length) return err(422, errs);
  data["x-meta"].profileId = pid;
  data["x-meta"].updatedAt = nowIso();
  const row = saveResumeVersion(pid, data);
  return ok({ version: row.version, resume: row.json });
}

type Ctx = { p: Record<string, string>; q: URLSearchParams; body: any };
type Handler = (c: Ctx) => Res | Promise<Res>;
const routes: [string, string, Handler][] = [
  ["GET", "/api/health", () => ok({ status: "ok", service: "offerlab" })],
  ["GET", "/api/overview", () => overview()],
  ["GET", "/api/llm/status", () => ok({ mode: "mock" })],

  ["GET", "/api/profiles", () => ok([...all("profiles")].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((p) => ({ id: p.id, name: p.name, target_role: p.target_role, created_at: p.created_at })))],
  ["POST", "/api/profiles", ({ body }) => {
    const p = insert("profiles", { id: newId("pf"), name: body.name, target_role: body.target_role || "", created_at: nowIso() });
    insert("resumes", { id: newId("rs"), profile_id: p.id, json: emptyResume(body.name, p.id), version: 1, created_at: nowIso() });
    return ok({ id: p.id, name: p.name, target_role: p.target_role, created_at: p.created_at }, 201);
  }],
  ["GET", "/api/profiles/:pid", ({ p }) => {
    const r = profileOr404(p.pid);
    return isErr(r) ? r : ok({ id: r.id, name: r.name, target_role: r.target_role, created_at: r.created_at });
  }],
  ["PUT", "/api/profiles/:pid", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    if (body.name != null) r.name = body.name;
    if (body.target_role != null) r.target_role = body.target_role;
    commit();
    return ok({ id: r.id, name: r.name, target_role: r.target_role, created_at: r.created_at });
  }],
  ["DELETE", "/api/profiles/:pid", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const sids = new Set(all("grill_sessions").filter((g) => g.profile_id === p.pid).map((g) => g.id));
    remove("grill_turns", (t) => sids.has(t.session_id));
    remove("exam_points", (e) => sids.has(e.session_id));
    for (const table of ["grill_sessions", "interview_sessions", "resumes", "jd_targets", "skill_graph", "gap_items", "debrief_items", "applications", "interview_tracks"]) {
      remove(table, (x) => x.profile_id === p.pid);
    }
    remove("profiles", (x) => x.id === p.pid);
    return ok(undefined, 204);
  }],
  ["GET", "/api/profiles/:pid/resume", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const row = latestResume(p.pid);
    return row ? ok(row.json) : err(404, "该档案还没有简历");
  }],
  ["PUT", "/api/profiles/:pid/resume", ({ p, body }) => {
    const r = profileOr404(p.pid);
    return isErr(r) ? r : putResume(p.pid, body);
  }],
  ["POST", "/api/profiles/:pid/resume/import", ({ p, body }) => {
    const r = profileOr404(p.pid);
    return isErr(r) ? r : putResume(p.pid, body);
  }],
  ["GET", "/api/profiles/:pid/resume/export", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const row = latestResume(p.pid);
    return row ? ok(row.json) : err(404, "该档案还没有简历");
  }],
  ["GET", "/api/profiles/:pid/resume/versions", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    return ok(all("resumes").filter((x) => x.profile_id === p.pid).sort((a, b) => b.version - a.version).map((x) => ({ id: x.id, version: x.version, created_at: x.created_at })));
  }],
  ["POST", "/api/profiles/:pid/resume/rollback", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const target = get("resumes", body.version_id);
    if (!target || target.profile_id !== p.pid) return err(404, `版本不存在: ${body.version_id}`);
    const row = saveResumeVersion(p.pid, target.json);
    return ok({ version: row.version, resume: row.json });
  }],
  ["POST", "/api/profiles/:pid/exam-points/preview", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const row = latestResume(p.pid);
    if (!row) return err(404, "该档案还没有简历");
    const items = interrogatableItems(row.json);
    const points = generateExamPoints(items);
    const meta = new Map(items.map((it) => [it.id, it]));
    return ok({ items: points.map((pt) => ({ ...pt, text: meta.get(pt.target)!.text, context: meta.get(pt.target)!.context, kind: meta.get(pt.target)!.kind })) });
  }],

  ["GET", "/api/profiles/:pid/gaps", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const gaps = all("gap_items").filter((g) => g.profile_id === p.pid).sort((a, b) => a.id.localeCompare(b.id));
    const byTarget = new Map<string, Row>();
    for (const g of gaps) {
      const cur = byTarget.get(g.skill_id);
      if (!cur || (cur.status === "done" && g.status === "open")) byTarget.set(g.skill_id, g);
    }
    return ok([...byTarget.values()].map(gapDto));
  }],
  ["POST", "/api/profiles/:pid/gaps", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const skillId = String(body.skill_id || "").trim();
    if (!skillId) return err(422, "skill_id 不能为空");
    const ids = [...new Set<string>(body.resource_ids || [])];
    if (ids.length) {
      const found = new Set(all("resources").filter((x) => ids.includes(x.id)).map((x) => x.id));
      const missing = ids.filter((i) => !found.has(i));
      if (missing.length) return err(422, `资源不存在：${missing.join(", ")}`);
    }
    const existing = all("gap_items").find((g) => g.profile_id === p.pid && g.skill_id === skillId && !g.source_session_id && g.status === "open");
    if (existing) {
      existing.resource_ids = [...new Set([...existing.resource_ids, ...ids])].slice(0, 6);
      commit();
      return ok({ id: existing.id, skill_id: skillId, resource_ids: existing.resource_ids, merged: true });
    }
    const g = insert("gap_items", { id: newId("gap"), profile_id: p.pid, skill_id: skillId, source_session_id: null, status: "open", resource_ids: ids.slice(0, 6) });
    return ok({ id: g.id, skill_id: skillId, resource_ids: g.resource_ids, merged: false }, 201);
  }],
  ["PATCH", "/api/profiles/:pid/gaps/:gid", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const g = get("gap_items", p.gid);
    if (!g || g.profile_id !== p.pid) return err(404, "gap not found");
    if (!["open", "done"].includes(body.status)) return err(422, "status must be open|done");
    g.status = body.status;
    commit();
    return ok({ id: g.id, status: g.status });
  }],
  ["DELETE", "/api/profiles/:pid/gaps/:gid", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const g = get("gap_items", p.gid);
    if (!g || g.profile_id !== p.pid) return err(404, "gap not found");
    remove("gap_items", (x) => x.id === p.gid);
    return ok(undefined, 204);
  }],
  ["POST", "/api/profiles/:pid/suggestions/:sid/apply", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const src = get("grill_sessions", body.session_id);
    if (!src || src.profile_id !== p.pid || !src.report_json) return err(404, "session/report not found");
    const item = src.report_json.items.find((i: Row) => i.target === p.sid);
    if (!item) return err(404, "suggestion target not in report");
    if (!["downgrade", "delete"].includes(body.action)) return err(422, "action must be downgrade|delete");
    const row = latestResume(p.pid);
    if (!row) return err(404, "resume not found");
    const data = row.json;
    let changed = false;
    for (const s of data.skills || []) {
      if (s.id === p.sid) {
        if (body.action === "delete") data.skills = data.skills.filter((x: Row) => x.id !== p.sid);
        else s.claimedLevel = LEVEL_DOWN[s.claimedLevel || "熟悉"] || "了解";
        changed = true;
      }
    }
    if (!changed) {
      for (const section of ["experience", "projects"]) {
        for (const entry of data[section] || []) {
          for (const b of entry.bullets || []) {
            if (b.id === p.sid) {
              if (body.action === "delete") entry.bullets = entry.bullets.filter((x: Row) => x.id !== p.sid);
              else {
                let t = b.text;
                for (const [k, v] of Object.entries(WORD_DOWN)) t = t.split(k).join(v);
                b.text = t;
              }
              changed = true;
            }
          }
        }
      }
    }
    if (!changed) return err(404, "target not found in resume");
    const saved = saveResumeVersion(p.pid, data);
    return ok({ applied: body.action, target: p.sid, version: saved.version, resume: data });
  }],

  ["GET", "/api/profiles/:pid/jds", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    return ok(all("jd_targets").filter((j) => j.profile_id === p.pid).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((j) => ({ id: j.id, structured: j.structured_json, created_at: j.created_at })));
  }],
  ["GET", "/api/profiles/:pid/match/:jdId", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const jd = get("jd_targets", p.jdId);
    if (!jd || jd.profile_id !== p.pid) return err(404, "JD not found");
    const row = latestResume(p.pid);
    const skills = row ? row.json.skills || [] : [];
    const req = (jd.structured_json || {}).required_skills || [];
    const [claimed, cDetail] = matchScore(req, skills, "claimedLevel");
    const [verified, vDetail] = matchScore(req, skills, "verifiedLevel");
    return ok({ claimed_score: claimed, verified_score: verified, claimed_detail: cDetail, verified_detail: vDetail, missing: vDetail.filter((d) => d.weight === 0).map((d) => d.skill) });
  }],
  ["GET", "/api/profiles/:pid/applications", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    return ok(all("applications").filter((a) => a.profile_id === p.pid).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((a) => {
      const jd = get("jd_targets", a.jd_id);
      return { id: a.id, jd_id: a.jd_id, stage: a.stage, note: a.note, title: jd ? (jd.structured_json || {}).title || "" : "", updated_at: a.updated_at };
    }));
  }],
  ["POST", "/api/profiles/:pid/applications", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const jd = get("jd_targets", body.jd_id);
    if (!jd || jd.profile_id !== p.pid) return err(404, "JD not found");
    const a = insert("applications", { id: newId("ap"), profile_id: p.pid, jd_id: body.jd_id, stage: body.stage || "want", note: body.note || "", updated_at: nowIso() });
    return ok({ id: a.id, stage: a.stage }, 201);
  }],
  ["PATCH", "/api/profiles/:pid/applications/:aid", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const a = get("applications", p.aid);
    if (!a || a.profile_id !== p.pid) return err(404, "application not found");
    if (body.stage != null) a.stage = body.stage;
    if (body.note != null) a.note = body.note;
    a.updated_at = nowIso();
    commit();
    return ok({ id: a.id, stage: a.stage, note: a.note });
  }],

  ["GET", "/api/profiles/:pid/tracks", ({ p, q }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    let rows = all("interview_tracks").filter((t) => t.profile_id === p.pid);
    const result = q.get("result") || "";
    const ql = (q.get("q") || "").toLowerCase();
    if (result) rows = rows.filter((t) => t.result === result);
    if (ql) rows = rows.filter((t) => `${t.company} ${t.role} ${t.channel} ${t.note}`.toLowerCase().includes(ql));
    const sort = q.get("sort") || "applied_at";
    const key = (t: Row): string | number => sort === "company" ? t.company : sort === "updated_at" ? t.updated_at : sort === "rounds" ? (t.rounds || []).length : t.applied_at;
    rows = [...rows].sort((a, b) => {
      const ka = key(a), kb = key(b);
      const c = typeof ka === "number" && typeof kb === "number" ? ka - kb : String(ka).localeCompare(String(kb));
      return (q.get("order") || "desc") === "asc" ? c : -c;
    });
    return ok(rows.map(trackDto));
  }],
  ["POST", "/api/profiles/:pid/tracks", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    if (!String(body.company || "").trim()) return err(422, "公司名不能为空");
    if (!RESULTS.has(body.result || "ongoing")) return err(422, `未知结果: ${body.result}`);
    const rs = rounds(body.rounds || []);
    if (isErr(rs)) return rs;
    const t = insert("interview_tracks", {
      id: newId("tr"), profile_id: p.pid, company: body.company.trim(), role: body.role || "",
      channel: body.channel || "", applied_at: parseDate(body.applied_at || ""), rounds: rs,
      result: body.result || "ongoing", note: body.note || "", created_at: nowIso(), updated_at: nowIso(),
    });
    return ok(trackDto(t), 201);
  }],
  ["PATCH", "/api/profiles/:pid/tracks/:tid", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const t = get("interview_tracks", p.tid);
    if (!t || t.profile_id !== p.pid) return err(404, "记录不存在");
    if (body.company != null) t.company = body.company.trim();
    if (body.role != null) t.role = body.role;
    if (body.channel != null) t.channel = body.channel;
    if (body.applied_at != null) t.applied_at = parseDate(body.applied_at);
    if (body.rounds != null) {
      const rs = rounds(body.rounds);
      if (isErr(rs)) return rs;
      t.rounds = rs;
    }
    if (body.result != null) {
      if (!RESULTS.has(body.result)) return err(422, `未知结果: ${body.result}`);
      t.result = body.result;
    }
    if (body.note != null) t.note = body.note;
    t.updated_at = nowIso();
    commit();
    return ok(trackDto(t));
  }],
  ["DELETE", "/api/profiles/:pid/tracks/:tid", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const t = get("interview_tracks", p.tid);
    if (!t || t.profile_id !== p.pid) return err(404, "记录不存在");
    remove("interview_tracks", (x) => x.id === p.tid);
    return ok(undefined, 204);
  }],

  ["GET", "/api/profiles/:pid/debrief", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    return ok(all("debrief_items").filter((d) => d.profile_id === p.pid).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(debriefDto));
  }],
  ["POST", "/api/profiles/:pid/debrief", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    if (!String(body.question || "").trim()) return err(422, "题目不能为空");
    const tags = tagsForText(`${body.question} ${body.answer || ""}`);
    const resources = searchResources(tags);
    const d = insert("debrief_items", {
      id: newId("db"), profile_id: p.pid, question: body.question.trim(), answer: (body.answer || "").trim(),
      company: (body.company || "").trim(), tags, resource_ids: resources.map((x) => x.id), status: "open", created_at: nowIso(),
    });
    return ok(debriefDto(d));
  }],
  ["PATCH", "/api/profiles/:pid/debrief/:did", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const d = get("debrief_items", p.did);
    if (!d || d.profile_id !== p.pid) return err(404, "复盘条目不存在");
    if (!["open", "done"].includes(body.status)) return err(422, "status must be open|done");
    d.status = body.status;
    commit();
    return ok({ id: d.id, status: d.status });
  }],
  ["DELETE", "/api/profiles/:pid/debrief/:did", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const d = get("debrief_items", p.did);
    if (!d || d.profile_id !== p.pid) return err(404, "复盘条目不存在");
    remove("debrief_items", (x) => x.id === p.did);
    return ok(undefined, 204);
  }],
  ["POST", "/api/profiles/:pid/generate", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const KINDS: Record<string, string> = { self_intro: "自我介绍", cover_letter: "求职信" };
    if (!KINDS[body.kind || "self_intro"]) return err(422, `kind must be one of ${Object.keys(KINDS)}`);
    const row = latestResume(p.pid);
    if (!row) return err(404, "该档案还没有简历");
    let jd: Row | null = null;
    if (body.jd_id) {
      const j = get("jd_targets", body.jd_id);
      if (j && j.structured_json) jd = j.structured_json;
    }
    const kind = body.kind || "self_intro";
    return ok({ kind, label: KINDS[kind], text: mockGenerate(kind, row.json, jd).trim(), jd_id: body.jd_id ?? null });
  }],

  ["GET", "/api/grill/sessions", ({ q }) => {
    const pid = q.get("profile_id") || "";
    const r = profileOr404(pid);
    if (isErr(r)) return r;
    return ok(all("grill_sessions").filter((s) => s.profile_id === pid).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((s) => ({ id: s.id, difficulty: s.difficulty, status: s.status, created_at: s.created_at })));
  }],
  ["POST", "/api/grill/sessions", async ({ body }) => {
    if (!grill.DIFFICULTY[body.difficulty || "tech"]) return err(400, `未知难度: ${body.difficulty}`);
    const r = profileOr404(body.profile_id);
    if (isErr(r)) return r;
    const row = latestResume(body.profile_id);
    if (!row) return err(404, "该档案还没有简历");
    const items = interrogatableItems(row.json);
    if (!items.length) return err(400, "简历没有可拷打的条目");
    let jdText: string | null = null;
    if (body.jd_id) {
      const jd = get("jd_targets", body.jd_id);
      if (jd) jdText = jd.raw_text;
    }
    void jdText; // 在线 mock 考点不随 JD 加权，与本地 mock 行为一致
    const session = insert("grill_sessions", { id: newId("gs"), profile_id: body.profile_id, jd_id: body.jd_id ?? null, difficulty: body.difficulty || "tech", status: "briefing", state_json: null, report_json: null, created_at: nowIso() });
    grill.briefing(session, items);
    await grill.opening(session);
    return ok({ session_id: session.id, status: session.status });
  }],
  ["POST", "/api/grill/sessions/:sid/answer", async ({ p, body }) => {
    const s = get("grill_sessions", p.sid);
    if (!s) return err(404, "会话不存在");
    if (s.status !== "probing") return err(400, `当前状态不可作答: ${s.status}`);
    const ended = await grill.processAnswer(s, body.answer);
    return ok({ ended, status: s.status });
  }],
  ["GET", "/api/grill/sessions/:sid/report", ({ p }) => {
    const s = get("grill_sessions", p.sid);
    if (!s) return err(404, "会话不存在");
    return s.report_json ? ok(s.report_json) : err(400, "报告尚未生成");
  }],

  ["GET", "/api/interview/bank-preview", ({ q }) => {
    const roleTag = q.get("role_tag") || "ai";
    const rows = all("question_bank").filter((r) => r.role_tag === roleTag);
    const byStage: Record<string, number> = {};
    const tags: string[] = [];
    for (const r of rows) {
      byStage[r.stage] = (byStage[r.stage] || 0) + 1;
      for (const t of r.point_tags || []) if (!tags.includes(t)) tags.push(t);
    }
    return ok({ role_tag: roleTag, total: rows.length, by_stage: byStage, tags: tags.slice(0, 8) });
  }],
  ["GET", "/api/interview/sessions", ({ q }) => {
    const pid = q.get("profile_id") || "";
    const r = profileOr404(pid);
    if (isErr(r)) return r;
    return ok(all("interview_sessions").filter((s) => s.profile_id === pid).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((s) => ({ id: s.id, status: s.status, created_at: s.created_at })));
  }],
  ["POST", "/api/interview/sessions", async ({ body }) => {
    const r = profileOr404(body.profile_id);
    if (isErr(r)) return r;
    let jdTags: string[] = [];
    if (body.jd_id) {
      const jd = get("jd_targets", body.jd_id);
      if (jd && jd.structured_json) jdTags = jd.structured_json.required_skills || [];
    }
    const session = insert("interview_sessions", {
      id: newId("is"), profile_id: body.profile_id, jd_id: body.jd_id ?? null, status: "opening",
      stage_state: {
        role_tag: body.role_tag || "ai", jd_tags: jdTags, stage_idx: 0, turns: 0, stage_round: 1,
        current_question: "", current_point_tags: [], history: [],
        stages: interview.STAGES.map(([id, label]) => ({ id, label, status: "pending", score: null, comment: "", issues: [], rounds: [] })),
      },
      report_json: null, created_at: nowIso(),
    });
    await interview.opening(session);
    return ok({ session_id: session.id, status: session.status });
  }],
  ["POST", "/api/interview/sessions/:sid/answer", async ({ p, body }) => {
    const s = get("interview_sessions", p.sid);
    if (!s) return err(404, "会话不存在");
    if (s.status !== "probing") return err(400, `当前状态不可作答: ${s.status}`);
    const ended = await interview.processAnswer(s, body.answer);
    return ok({ ended, status: s.status });
  }],
  ["POST", "/api/interview/sessions/:sid/skip", async ({ p }) => {
    const s = get("interview_sessions", p.sid);
    if (!s) return err(404, "会话不存在");
    if (s.status !== "probing") return err(400, `当前状态不可跳过: ${s.status}`);
    const ended = await interview.skipStage(s);
    return ok({ ended, status: s.status });
  }],
  ["GET", "/api/interview/sessions/:sid/report", ({ p }) => {
    const s = get("interview_sessions", p.sid);
    if (!s) return err(404, "会话不存在");
    return s.report_json ? ok(s.report_json) : err(400, "报告尚未生成");
  }],

  ["GET", "/api/resources", ({ q }) => {
    let rows = all("resources");
    const skills = (q.get("skills") || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (skills.length) rows = rows.filter((r) => (r.skill_tags as string[]).some((t) => skills.includes(t.toLowerCase())));
    const platform = q.get("platform") || "", lang = q.get("lang") || "", type = q.get("type") || "";
    if (platform) rows = rows.filter((r) => r.platform === platform);
    if (lang) rows = rows.filter((r) => r.lang === lang);
    if (type) rows = rows.filter((r) => r.type === type);
    const ql = (q.get("q") || "").trim().toLowerCase();
    if (ql) rows = rows.filter((r) => `${r.title} ${r.author} ${(r.skill_tags || []).join(" ")}`.toLowerCase().includes(ql));
    rows = sortByRank(rows, skills.length ? skills : undefined);
    const limit = Math.min(1000, Math.max(1, Number(q.get("limit") || 300)));
    return ok(rows.slice(0, limit).map(resourceDto));
  }],

  ["GET", "/api/portfolio/advice", ({ q }) => {
    const pid = q.get("profile_id") || "";
    const r = profileOr404(pid);
    if (isErr(r)) return r;
    const row = latestResume(pid);
    const skills = row ? row.json.skills || [] : [];
    let missing: string[] = [];
    const jdId = q.get("jd_id");
    if (jdId) {
      const jd = get("jd_targets", jdId);
      if (!jd || jd.profile_id !== pid) return err(404, "JD not found");
      for (const req of (jd.structured_json || {}).required_skills || []) {
        const rl = req.toLowerCase();
        const hit = skills.find((s: Row) => rl.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(rl));
        if (!hit || !["精通", "熟悉"].includes(hit.verifiedLevel || "")) missing.push(rl);
      }
    } else {
      const gaps = all("gap_items").filter((g) => g.profile_id === pid && g.status === "open");
      for (const g of gaps) missing.push(...g.skill_id.split("-").filter((t: string) => /^[a-z]+$/i.test(t)).map((t: string) => t.toLowerCase()));
      missing = missing.length ? tagsForText(missing.join(" ")) : [];
    }
    const wanted = new Set(missing);
    const projects = all("portfolio_projects");
    const overlap = (p: Row) => (p.covers_skills as string[]).filter((t) => wanted.has(t.toLowerCase())).length;
    let ranked = projects.filter((p) => overlap(p) > 0).sort((a, b) => overlap(b) - overlap(a)).slice(0, 6);
    if (!ranked.length) ranked = [...projects].sort((a, b) => a.est_days - b.est_days).slice(0, 6);
    return ok({
      missing: [...wanted].sort(),
      projects: ranked.map((p) => ({
        id: p.id, title: p.title, difficulty: p.difficulty, est_days: p.est_days,
        covers_skills: p.covers_skills, acceptance: p.acceptance,
        covers_missing: [...wanted].filter((t) => (p.covers_skills as string[]).map((x) => x.toLowerCase()).includes(t)).sort(),
        tutorials: tutorials(p),
      })),
    });
  }],
  ["GET", "/api/portfolio/projects", () => ok([...all("portfolio_projects")].sort((a, b) => a.id.localeCompare(b.id)).map((p) => ({
    id: p.id, title: p.title, difficulty: p.difficulty, est_days: p.est_days,
    covers_skills: p.covers_skills, acceptance: p.acceptance, covers_missing: [], tutorials: tutorials(p),
  })))],

  ["POST", "/api/jds/extract", ({ body }) => {
    const r = profileOr404(body.profile_id);
    if (isErr(r)) return r;
    const structured = extractJd(body.raw_text);
    const row = insert("jd_targets", { id: newId("jd"), profile_id: body.profile_id, raw_text: body.raw_text, structured_json: structured, created_at: nowIso() });
    return ok({ jd_id: row.id, structured });
  }],
  ["GET", "/api/jd-pool", ({ q }) => {
    let rows = [...all("jd_pool")].sort((a, b) => (b.fetched_at || "").localeCompare(a.fetched_at || "") || (b.posted_at || "").localeCompare(a.posted_at || ""));
    const source = q.get("source") || "";
    if (source) rows = rows.filter((r) => r.source === source);
    const ql = (q.get("q") || "").toLowerCase();
    if (ql) rows = rows.filter((r) => `${r.title} ${r.company} ${(r.tags || []).join(" ")}`.toLowerCase().includes(ql));
    const limit = Number(q.get("limit") || 200);
    const snapshotAt = all("jd_pool").reduce((m, r) => (r.fetched_at > m ? r.fetched_at : m), "");
    return ok({
      sources: Object.entries(SOURCES).map(([id, v]) => ({ id, ...v })),
      blocked: Object.entries(BLOCKED).map(([id, v]) => ({ id, ...v })),
      total: rows.length,
      snapshot_at: snapshotAt,
      webdemo: true,
      jobs: rows.slice(0, limit).map((r) => ({
        id: r.id, source: r.source, source_label: SOURCES[r.source]?.label || r.source,
        region: SOURCES[r.source]?.region || "global", source_url: r.source_url, company: r.company,
        title: r.title, location: r.location, salary: r.salary, tags: r.tags,
        posted_at: r.posted_at || null, fetched_at: r.fetched_at,
      })),
    });
  }],
  ["POST", "/api/jd-pool/crawl", ({ body }) => {
    const wanted: string[] = body.sources?.length ? body.sources : Object.keys(SOURCES);
    const statuses = wanted.filter((s) => SOURCES[s]).map((s) => ({
      source: s, label: SOURCES[s].label, home: SOURCES[s].home, region: SOURCES[s].region || "global",
      ok: false, count: 0,
      error: "在线演示版不支持实时抓取（浏览器跨域限制）：JD 池为快照，请用粘贴导入或运行本地完整版",
    }));
    return ok({ added: 0, updated: 0, total: all("jd_pool").length, statuses });
  }],
  ["POST", "/api/jd-pool/:jid/adopt", ({ p, body }) => {
    const r = profileOr404(body.profile_id);
    if (isErr(r)) return r;
    const row = get("jd_pool", p.jid);
    if (!row) return err(404, "抓取池岗位不存在");
    const structured = extractJd(row.raw_text || row.title);
    Object.assign(structured, {
      title: row.title, company: row.company,
      location: row.location || structured.location || "",
      salary: row.salary || structured.salary || "",
    });
    if (row.tags?.length) structured.required_skills = [...new Set([...row.tags, ...(structured.required_skills || [])])].slice(0, 12);
    const jd = insert("jd_targets", {
      id: newId("jd"), profile_id: body.profile_id,
      raw_text: `${row.company} · ${row.title}\n${row.location} ${row.salary}\n来源: ${row.source_url}\n\n${row.raw_text}`,
      structured_json: structured, created_at: nowIso(),
    });
    return ok({ jd_id: jd.id, structured });
  }],
];

export async function handle(method: string, url: string, body?: any): Promise<Res> {
  const u = new URL(url, "http://webdemo.local");
  const segs = u.pathname.split("/").filter(Boolean);
  for (const [m, pattern, fn] of routes) {
    if (m !== method) continue;
    const ps = pattern.split("/").filter(Boolean);
    if (ps.length !== segs.length) continue;
    const params: Record<string, string> = {};
    let match = true;
    for (let i = 0; i < ps.length; i++) {
      if (ps[i].startsWith(":")) params[ps[i].slice(1)] = decodeURIComponent(segs[i]);
      else if (ps[i] !== segs[i]) { match = false; break; }
    }
    if (!match) continue;
    return fn({ p: params, q: u.searchParams, body });
  }
  return err(404, `Not Found: ${method} ${u.pathname}`);
}

export function streamSessionId(url: string): { kind: string; id: string } | null {
  const u = new URL(url, "http://webdemo.local");
  const m = u.pathname.match(/^\/api\/(grill|interview)\/sessions\/([^/]+)\/stream$/);
  return m ? { kind: m[1], id: m[2] } : null;
}

export function sessionExists(kind: string, id: string): boolean {
  const table = kind === "grill" ? "grill_sessions" : "interview_sessions";
  return !!get(table, id);
}