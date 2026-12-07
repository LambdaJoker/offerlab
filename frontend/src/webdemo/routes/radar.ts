import { gapContext, resourceDto, searchResources, sortByRank, tagsForGap, tagsForText } from "../gaps";
import { extractJd } from "../jd";
import { latestResume } from "../resume";
import { all, commit, ensure, get, insert, newId, nowIso, remove, type Row } from "../store";
import { err, isErr, ok, profileOr404, type Handler } from "./shared";

// 与后端 custom_resources.normalize_url 保持一致的判重口径
// 与课程身份无关的统计参数：任何站点都去掉
const ANALYTICS_PARAMS = new Set([
  "share_source", "share_medium", "share_plat", "share_session_id", "share_tag", "share_times",
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "gclid", "fbclid", "msclkid", "igshid", "_hsenc", "_hsmi",
]);
// B 站站内参数（含分 P 序号 p）：只对 B 站链接剥离，其它站点的 p / t / from 可能是业务参数
const BILI_PARAMS = new Set(["vd_source", "spm_id_from", "from", "seid", "ref", "bbid", "ts", "t", "spm", "p"]);
const BV_RE = /BV[0-9A-Za-z]{10}/;

function normalizeUrl(raw: string): string {
  const url = String(raw || "").trim();
  if (!url) return "";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const host = parsed.hostname.toLowerCase();
  const isBili = host.endsWith("bilibili.com") || host === "b23.tv";
  // BV 只认路径里的：查询串里碰巧出现的 BV 字样不代表这是一条视频
  const bv = parsed.pathname.match(BV_RE);
  if (bv && isBili) return `https://www.bilibili.com/video/${bv[0]}`;
  const drop = isBili ? new Set([...ANALYTICS_PARAMS, ...BILI_PARAMS]) : ANALYTICS_PARAMS;
  const scheme = isBili ? "https" : parsed.protocol.replace(":", "") || "https";
  const kept = [...parsed.searchParams.entries()].filter(([k]) => !drop.has(k.toLowerCase()));
  const query = kept.length ? `?${new URLSearchParams(kept).toString()}` : "";
  const path = parsed.pathname.replace(/\/+$/, "") || "/";
  // 非 B 站保留锚点：#/route 常常就是页面身份
  const hash = isBili ? "" : parsed.hash;
  return `${scheme}://${host}${parsed.port ? `:${parsed.port}` : ""}${path}${query}${hash}`;
}

function findDuplicate(url: string, excludeId?: string): { source: "" | "custom" | "library"; title: string } {
  const target = normalizeUrl(url);
  if (!target) return { source: "", title: "" };
  const custom = all("custom_resources").find((r) => r.id !== excludeId && normalizeUrl(r.url) === target);
  if (custom) return { source: "custom", title: String(custom.title || "") };
  const lib = all("resources").find((r) => normalizeUrl(r.url) === target);
  if (lib) return { source: "library", title: String(lib.title || "") };
  return { source: "", title: "" };
}

const SOURCES: Record<string, Row> = {
  tencent: { label: "腾讯招聘", home: "https://careers.tencent.com", region: "cn" },
  alibaba: { label: "阿里招聘", home: "https://talent.alibaba.com", region: "cn" },
  netease: { label: "网易招聘", home: "https://hr.163.com", region: "cn" },
  shixiseng: { label: "实习僧", home: "https://www.shixiseng.com", region: "cn" },
  v2ex: { label: "V2EX 酷工作", home: "https://www.v2ex.com/go/jobs", region: "cn" },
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
  ["DELETE", "/api/profiles/:pid/jds/:jdId", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const jd = get("jd_targets", p.jdId);
    if (!jd || jd.profile_id !== p.pid) return err(404, "JD not found");
    remove("applications", (a) => a.profile_id === p.pid && a.jd_id === p.jdId);
    remove("jd_targets", (x) => x.id === p.jdId);
    return ok(undefined, 204);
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
  ["DELETE", "/api/profiles/:pid/applications/:aid", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const a = get("applications", p.aid);
    if (!a || a.profile_id !== p.pid) return err(404, "application not found");
    remove("applications", (x) => x.id === p.aid);
    return ok(undefined, 204);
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
    const limit = Math.min(500, Math.max(1, Number(q.get("limit") || 120)));
    const offset = Math.max(0, Number(q.get("offset") || 0));
    return ok({ items: rows.slice(offset, offset + limit).map(resourceDto), total: rows.length, offset, limit });
  }],

  ["GET", "/api/custom-resources", () =>
    ok([...all("custom_resources")].reverse().map(resourceDto))],

  ["POST", "/api/custom-resources", ({ body }) => {
    const title = String(body?.title || "").trim();
    const url = String(body?.url || "").trim();
    if (title.length < 2) return err(422, "课程名至少 2 个字");
    if (!/^https?:\/\//i.test(url)) return err(422, "链接需以 http:// 或 https:// 开头");
    const dup = findDuplicate(url);
    if (dup.source === "custom") return err(409, `已有相同链接的自定义课程「${dup.title}」`);
    const row: Row = {
      id: newId("cus"), title, url: normalizeUrl(url),
      type: ["video", "course", "doc", "practice"].includes(body?.type) ? body.type : "video",
      skill_tags: (body?.skill_tags || []).map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6),
      quality_tier: "custom",
      est_hours: Math.round(Math.min(200, Math.max(0.1, Number(body?.est_hours) || 1)) * 10) / 10,
      platform: "custom", lang: "zh",
      author: String(body?.author || "").trim(),
      note: String(body?.note || "").trim(),
      created_at: nowIso(),
    };
    insert("custom_resources", row);
    return ok(resourceDto(row), 201);
  }],

  ["POST", "/api/custom-resources/inspect", ({ body }) => {
    const url = String(body?.url || "").trim();
    if (!/^https?:\/\//i.test(url)) return err(422, "链接需以 http:// 或 https:// 开头");
    const dup = findDuplicate(url, body?.exclude_id ? String(body.exclude_id) : undefined);
    return ok({
      ok: false,
      url: normalizeUrl(url),
      duplicate: !!dup.source,
      duplicate_source: dup.source || null,
      duplicate_title: dup.title || null,
      reason: "在线演示版不支持自动识别，请手动填写课程信息",
    });
  }],

  ["POST", "/api/custom-resources/batch", ({ body }) => {
    const items = Array.isArray(body?.items) ? body.items.slice(0, 50) : [];
    if (!items.length) return err(422, "没有可导入的链接");
    const results: Row[] = [];
    let created = 0;
    for (const item of items) {
      const url = String(item?.url || "").trim();
      const title = String(item?.title || "").trim();
      if (!/^https?:\/\//i.test(url)) {
        results.push({ url, status: "skipped", reason: "链接需以 http:// 或 https:// 开头" });
        continue;
      }
      const dup = findDuplicate(url);
      if (dup.source === "custom") {
        results.push({ url: normalizeUrl(url), status: "skipped", reason: `已存在相同链接的自定义课程「${dup.title}」` });
        continue;
      }
      if (dup.source === "library") {
        results.push({ url: normalizeUrl(url), status: "skipped", reason: `精选库已有「${dup.title}」，无需重复添加` });
        continue;
      }
      if (title.length < 2) {
        results.push({ url: normalizeUrl(url), status: "skipped", reason: "在线演示版无法自动识别，请在该行链接后补上课程名", retryable: true });
        continue;
      }
      const row = insert("custom_resources", {
        id: newId("cus"), title: title.slice(0, 120), url: normalizeUrl(url),
        type: "video", skill_tags: [], quality_tier: "custom",
        est_hours: 1, platform: "custom", lang: "zh",
        author: "", note: "", created_at: nowIso(),
      });
      created += 1;
      results.push({ url: row.url, status: "created", title: row.title });
    }
    return ok({ created, skipped: results.length - created, results }, 201);
  }],

  ["PATCH", "/api/custom-resources/:rid", ({ p, body }) => {
    const row = get("custom_resources", p.rid);
    if (!row) return err(404, "自定义课程不存在");
    const title = String(body?.title || "").trim();
    const url = String(body?.url || "").trim();
    if (title.length < 2) return err(422, "课程名至少 2 个字");
    if (!/^https?:\/\//i.test(url)) return err(422, "链接需以 http:// 或 https:// 开头");
    const dup = findDuplicate(url, p.rid);
    if (dup.source === "custom") return err(409, `已有相同链接的自定义课程「${dup.title}」`);
    const next: Row = {
      ...row,
      title,
      url: normalizeUrl(url),
      type: ["video", "course", "doc", "practice"].includes(body?.type) ? body.type : row.type,
      skill_tags: (body?.skill_tags || []).map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6),
      est_hours: Math.round(Math.min(200, Math.max(0.1, Number(body?.est_hours) || 1)) * 10) / 10,
      author: String(body?.author || "").trim(),
      note: String(body?.note || "").trim(),
    };
    remove("custom_resources", (r) => r.id === p.rid);
    insert("custom_resources", next);
    return ok(resourceDto(next));
  }],

  ["DELETE", "/api/custom-resources/:rid", ({ p }) => {
    if (!get("custom_resources", p.rid)) return err(404, "自定义课程不存在");
    for (const table of ["gap_items", "debrief_items"]) {
      for (const item of all(table)) {
        if (Array.isArray(item.resource_ids) && item.resource_ids.includes(p.rid)) {
          item.resource_ids = item.resource_ids.filter((x: string) => x !== p.rid);
        }
      }
    }
    remove("custom_resources", (r) => r.id === p.rid);
    return { status: 204 };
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
      const allTags: string[] = [];
      for (const g of gaps) {
        const [text, missed] = gapContext(g);
        allTags.push(...tagsForGap(g.skill_id, text, missed));
      }
      missing = [...new Set(allTags)];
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
    const pid = q.get("profile_id") || "";
    const tokens: string[] = [];
    if (pid) {
      const res = latestResume(pid);
      for (const s of res?.json?.skills || []) {
        const n = String(s.name || "").trim().toLowerCase();
        if (n) tokens.push(n);
        n.split(/[/、,，\s]+/).forEach((p) => { if (p.length >= 2) tokens.push(p); });
      }
      for (const pr of res?.json?.projects || []) {
        for (const st of pr.stack || []) {
          const s = String(st).trim().toLowerCase();
          if (s.length >= 2) tokens.push(s);
        }
      }
    }
    const uniqTokens = [...new Set(tokens)];
    const limit = Number(q.get("limit") || 200);
    const snapshotAt = all("jd_pool").reduce((m, r) => (r.fetched_at > m ? r.fetched_at : m), "");
    const jobs = rows.map((r) => {
      const tags = ((r.tags || []) as string[]).map((t) => String(t).toLowerCase());
      const hay = `${r.title} ${tags.join(" ")} ${String(r.raw_text || "").slice(0, 1500)}`.toLowerCase();
      const matched = uniqTokens.filter((t) => tags.includes(t) || hay.includes(t));
      const denom = Math.max(3, Math.min(8, tags.length || 5));
      const fitScore = uniqTokens.length ? Math.min(100, Math.round((matched.length * 100) / denom)) : 0;
      return {
        id: r.id, source: r.source, source_label: SOURCES[r.source]?.label || r.source,
        region: SOURCES[r.source]?.region || "global", source_url: r.source_url, company: r.company,
        title: r.title, location: r.location, salary: r.salary, tags: r.tags,
        posted_at: r.posted_at || null, fetched_at: r.fetched_at,
        fit_score: fitScore, matched_skills: matched.slice(0, 6),
      };
    });
    if (q.get("sort") === "fit" && uniqTokens.length) {
      jobs.sort((a, b) => b.fit_score - a.fit_score || String(b.fetched_at).localeCompare(String(a.fetched_at)));
    }
    return ok({
      sources: Object.entries(SOURCES).map(([id, v]) => ({ id, ...v })),
      blocked: Object.entries(BLOCKED).map(([id, v]) => ({ id, ...v })),
      schedule: { enabled: false, interval_hours: 12, query: "ai llm agent", sources: Object.keys(SOURCES), last_run_at: snapshotAt || null, last_added: 0, last_updated: 0, last_error: "" },
      total: jobs.length,
      snapshot_at: snapshotAt,
      webdemo: true,
      jobs: jobs.slice(0, limit),
    });
  }],
  ["GET", "/api/jd-pool/schedule", () =>
    ok({ enabled: false, interval_hours: 12, query: "ai llm agent", sources: Object.keys(SOURCES), last_run_at: null, last_added: 0, last_updated: 0, last_error: "", webdemo: true })],
  ["PUT", "/api/jd-pool/schedule", () =>
    err(400, "在线演示版不支持后台定时巡检（浏览器无后台常驻进程）；请运行本地完整版启用定时抓 JD")],
  ["POST", "/api/jd-pool/fetch-url", ({ body }) =>
    ok({
      ok: false,
      url: String(body?.url || ""),
      reason: "在线演示版受浏览器跨域（CORS）限制无法直连目标招聘站点",
      hint: "可用下方「网页采集小书签」在目标页面一键采入，或直接粘贴 JD 正文导入。",
    })],
  ["POST", "/api/resources/discover", async ({ body }) => {
    const query = String(body?.query || "").trim();
    if (!query) return err(422, "请输入搜索关键词");
    const existingUrls = new Set([...all("resources"), ...all("custom_resources")].map((r) => normalizeUrl(r.url)));
    const items: Row[] = [];
    if (body?.include_github !== false) {
      try {
        const resp = await fetch(
          `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=6`,
          { headers: { Accept: "application/vnd.github+json" } },
        );
        if (resp.ok) {
          const j = await resp.json() as { items?: { id: number; full_name: string; description?: string; html_url: string; stargazers_count: number; topics?: string[]; owner?: { login?: string } }[] };
          for (const repo of j.items || []) {
            if ((repo.stargazers_count || 0) < 50) continue;
            const desc = repo.description || "";
            const url = repo.html_url || "";
            items.push({
              id: `gh-${repo.id}`,
              title: desc ? `${repo.full_name}：${desc.slice(0, 80)}` : repo.full_name,
              url,
              type: "practice",
              skill_tags: tagsForText(`${repo.full_name} ${desc} ${(repo.topics || []).join(" ")} ${query}`).slice(0, 6),
              quality_tier: repo.stargazers_count >= 1000 ? "A" : "B",
              est_hours: 4,
              platform: "github",
              lang: /[\u4e00-\u9fff]/.test(desc) ? "zh" : "en",
              author: repo.owner?.login || "",
              episodes: 0,
              views: repo.stargazers_count,
              stars: repo.stargazers_count,
              in_library: existingUrls.has(normalizeUrl(url)),
            });
          }
        }
      } catch { /* GitHub API unavailable in offline mode */ }
    }
    return ok({
      query,
      items,
      note: body?.include_bilibili !== false
        ? "在线演示版受浏览器跨域限制已实时检索 GitHub 开源教程；如需同步自动检索并验真 B 站视频，请使用本地完整版。"
        : "",
    });
  }],
  ["POST", "/api/resources/discover/adopt", ({ body }) => {
    const items = Array.isArray(body?.items) ? body.items : [];
    const target = body?.target === "custom" ? "custom_resources" : "resources";
    const existing = new Set(all(target).map((r) => normalizeUrl(r.url)));
    let added = 0;
    let skipped = 0;
    const created: Row[] = [];
    for (const item of items) {
      const url = normalizeUrl(String(item?.url || ""));
      if (!url || existing.has(url)) { skipped += 1; continue; }
      const row = insert(target, {
        id: target === "custom_resources" ? newId("cus") : String(item.id || newId("res")),
        title: String(item.title || "").slice(0, 120),
        url,
        type: item.type || "practice",
        skill_tags: (item.skill_tags || []).slice(0, 6),
        quality_tier: target === "custom_resources" ? "custom" : (item.quality_tier || "B"),
        est_hours: Number(item.est_hours) || 2,
        platform: target === "custom_resources" ? "custom" : (item.platform || "github"),
        lang: item.lang || "zh",
        author: String(item.author || ""),
        episodes: Number(item.episodes) || 0,
        note: target === "custom_resources" ? "自动发现验真入库" : undefined,
        created_at: target === "custom_resources" ? nowIso() : undefined,
      });
      existing.add(url);
      added += 1;
      created.push(resourceDto(row));
    }
    return ok({ added, skipped, items: created }, 201);
  }],
  ["POST", "/api/custom-resources/inspect-collection", ({ body }) =>
    ok({
      ok: false,
      reason: "在线演示版受浏览器跨域限制无法拉取 B 站收藏夹/合集列表，请在下方「批量导入」按行粘贴 BV 链接 + 课程名，或使用本地完整版。",
      items: [],
      url: String(body?.url || ""),
    })],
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
