import { resourceDto, searchResources, sortByRank, tagsForText } from "../gaps";
import { extractJd } from "../jd";
import { latestResume } from "../resume";
import { all, commit, ensure, get, insert, newId, nowIso, type Row } from "../store";
import { err, isErr, ok, profileOr404, type Handler } from "./shared";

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

function tutorials(p: Row): Row[] {
  const byId = new Map(all("resources").map((r) => [r.id, r]));
  const docs = (p.tutorial_resource_ids as string[]).map((i) => byId.get(i)).filter(Boolean) as Row[];
  const vids = searchResources(p.covers_skills, 2, 60.0);
  const seen = new Set(vids.map((r) => r.id));
  return [...vids, ...docs.filter((r) => !seen.has(r.id))].slice(0, 4).map(resourceDto);
}

export const radarRoutes: [string, string, Handler][] = [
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
  ["GET", "/api/jd-pool", async ({ q }) => {
    await ensure("jd_pool");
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
  ["POST", "/api/jd-pool/crawl", async ({ body }) => {
    await ensure("jd_pool");
    const wanted: string[] = body.sources?.length ? body.sources : Object.keys(SOURCES);
    const statuses = wanted.filter((s) => SOURCES[s]).map((s) => ({
      source: s, label: SOURCES[s].label, home: SOURCES[s].home, region: SOURCES[s].region || "global",
      ok: false, count: 0,
      error: "在线演示版不支持实时抓取（浏览器跨域限制）：JD 池为快照，请用粘贴导入或运行本地完整版",
    }));
    return ok({ added: 0, updated: 0, total: all("jd_pool").length, statuses });
  }],
  ["POST", "/api/jd-pool/:jid/adopt", async ({ p, body }) => {
    await ensure("jd_pool");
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
