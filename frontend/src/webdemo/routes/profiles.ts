import { RESUME_PARSE_SYSTEM, heuristicParseResume, normalizeParsedResume } from "../../lib/resumeParser";
import { generateExamPoints } from "../exam";
import { prepareFocusItems } from "../grill";
import { gapContext, resourceDto, searchResources, sortByRank, tagsForGap } from "../gaps";
import { chatJson, chatStream, llmCfg } from "../llm";
import { emptyResume, hydrateResumeSkills, interrogatableItems, latestResume, normalizeResume, saveResumeVersion, validateResume } from "../resume";
import { all, commit, get, insert, newId, nowIso, remove, type Row } from "../store";
import { err, isErr, ok, profileOr404, type Handler, type Res } from "./shared";

const LEVEL_DOWN: Record<string, string> = { 精通: "熟悉", 熟悉: "了解", 了解: "薄弱", 薄弱: "薄弱" };
const WORD_DOWN: Record<string, string> = {
  参与实现: "参与实现", 参与设计: "参与设计",
  主导实现: "参与实现", 负责实现: "参与实现",
  主导设计: "参与设计", 负责设计: "参与设计",
  精通: "熟悉", 熟悉: "了解", 主导: "参与", 负责: "参与",
  独立: "协助", 实现: "参与实现", 设计: "参与设计", 提升: "改善",
};
const WORD_RE = new RegExp(Object.keys(WORD_DOWN).sort((a, b) => b.length - a.length).join("|"), "g");

function downgradeText(text: string): string {
  return text.replace(WORD_RE, (m) => WORD_DOWN[m] || m);
}

function applyTarget(data: Row, sid: string, action: string): { ok: boolean; newText: string } {
  for (const s of data.skills || []) {
    if (s.id === sid) {
      if (action === "delete") {
        data.skills = data.skills.filter((x: Row) => x.id !== sid);
        return { ok: true, newText: "" };
      }
      s.claimedLevel = LEVEL_DOWN[s.claimedLevel || "熟悉"] || "了解";
      return { ok: true, newText: `${s.name} · ${s.claimedLevel}` };
    }
  }
  for (const section of ["experience", "projects"]) {
    for (const entry of data[section] || []) {
      for (const b of entry.bullets || []) {
        if (b.id === sid) {
          if (action === "delete") {
            entry.bullets = entry.bullets.filter((x: Row) => x.id !== sid);
            return { ok: true, newText: "" };
          }
          b.text = downgradeText(b.text);
          return { ok: true, newText: b.text };
        }
      }
    }
  }
  return { ok: false, newText: "" };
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
  const customResources = all("custom_resources");
  const resById = new Map([...resources, ...customResources].map((r) => [r.id, r]));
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
    const seenRes = new Set<string>();
    const openGaps: Row[] = [];
    let hours = 0, courses = 0;
    for (const g of gaps) {
      if (g.status !== "open" || seen.has(g.skill_id)) continue;
      seen.add(g.skill_id);
      openGaps.push(g);
      for (const rid of g.resource_ids) {
        if (seenRes.has(rid)) continue;
        seenRes.add(rid);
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

function gapDto(g: Row): Row {
  const [text, missed, conclusion] = gapContext(g);
  const tags = tagsForGap(g.skill_id, text, missed);
  let rows = g.resource_ids.length
    ? [...all("resources"), ...all("custom_resources")].filter((r) => g.resource_ids.includes(r.id))
    : [];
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
  if (kind === "greeting") {
    return `您好！看到贵司在招${label}，我非常感兴趣。我是${name}，熟悉${skillStr}，过往曾落地：${highlight}。和岗位方向很贴合，方便发一份完整简历给您看看吗？`;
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

export const profileRoutes: [string, string, Handler][] = [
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
    return row ? ok(hydrateResumeSkills(p.pid, row.json)) : err(404, "该档案还没有简历");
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
  ["GET", "/api/profiles/:pid/resume/versions/:vid", ({ p }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const target = get("resumes", p.vid);
    if (!target || target.profile_id !== p.pid) return err(404, `版本不存在: ${p.vid}`);
    return ok({ id: target.id, version: target.version, created_at: target.created_at, resume: target.json });
  }],
  ["POST", "/api/profiles/:pid/resume/rollback", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const target = get("resumes", body.version_id);
    if (!target || target.profile_id !== p.pid) return err(404, `版本不存在: ${body.version_id}`);
    const row = saveResumeVersion(p.pid, target.json);
    return ok({ version: row.version, resume: row.json });
  }],
  ["POST", "/api/profiles/:pid/exam-points/preview", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const row = latestResume(p.pid);
    if (!row) return err(404, "该档案还没有简历");
    const rawItems = interrogatableItems(row.json);
    const { items, ft, fq } = prepareFocusItems(rawItems, typeof body?.focus === "string" ? body.focus : undefined);
    let jdText: string | null = null;
    if (body?.jd_id) {
      const jd = get("jd_targets", body.jd_id);
      if (jd && jd.profile_id === p.pid) jdText = jd.raw_text;
    }
    const points = generateExamPoints(items, jdText);
    if (ft && fq) {
      for (const rowPt of points) {
        if (rowPt.target === ft) {
          rowPt.points = [{ id: "focus-1", q: fq, weight: 2 }, ...rowPt.points];
          break;
        }
      }
    }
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
      const found = new Set([...all("resources"), ...all("custom_resources")]
        .filter((x) => ids.includes(x.id)).map((x) => x.id));
      const missing = ids.filter((i) => !found.has(i));
      if (missing.length) return err(422, `资源不存在：${missing.join(", ")}`);
    }
    const existing = all("gap_items").find((g) => g.profile_id === p.pid && g.skill_id === skillId && !g.source_session_id && g.status === "open");
    if (existing) {
      existing.resource_ids = [...new Set([...existing.resource_ids, ...ids])].slice(0, 24);
      commit();
      return ok({ id: existing.id, skill_id: skillId, resource_ids: existing.resource_ids, merged: true });
    }
    const g = insert("gap_items", { id: newId("gap"), profile_id: p.pid, skill_id: skillId, source_session_id: null, status: "open", resource_ids: ids.slice(0, 24) });
    return ok({ id: g.id, skill_id: skillId, resource_ids: g.resource_ids, merged: false }, 201);
  }],
  ["PATCH", "/api/profiles/:pid/gaps/:gid", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const g = get("gap_items", p.gid);
    if (!g || g.profile_id !== p.pid) return err(404, "gap not found");
    if (!["open", "done"].includes(body.status)) return err(422, "status must be open|done");
    for (const sib of all("gap_items")) {
      if (sib.profile_id === p.pid && sib.skill_id === g.skill_id) sib.status = body.status;
    }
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
  ["POST", "/api/profiles/:pid/suggestions/apply-batch", ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const src = get("grill_sessions", body.session_id);
    if (!src || src.profile_id !== p.pid || !src.report_json) return err(404, "session/report not found");
    if (!["downgrade", "delete"].includes(body.action)) return err(422, "action must be downgrade|delete");
    const validTargets = new Set<string>((src.report_json.items || []).map((i: Row) => i.target));
    const row = latestResume(p.pid);
    if (!row) return err(404, "resume not found");
    const data = row.json;
    const appliedTargets: string[] = [];
    const updatedTexts: Record<string, string> = {};
    for (const sid of body.targets || []) {
      if (!validTargets.has(sid)) continue;
      const res = applyTarget(data, sid, body.action);
      if (res.ok) {
        appliedTargets.push(sid);
        if (res.newText) updatedTexts[sid] = res.newText;
      }
    }
    if (!appliedTargets.length) return err(404, "no matching targets found in resume");
    const saved = saveResumeVersion(p.pid, data);
    return ok({ applied: body.action, targets: appliedTargets, updated_texts: updatedTexts, version: saved.version, resume: data });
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
    const { ok: changed, newText } = applyTarget(data, p.sid, body.action);
    if (!changed) return err(404, "target not found in resume");
    const saved = saveResumeVersion(p.pid, data);
    return ok({ applied: body.action, target: p.sid, updated_text: newText, version: saved.version, resume: data });
  }],

  ["POST", "/api/resumes/parse", async ({ body }) => {
    const pid = String(body?.profile_id || "");
    if (body?.raw_json && typeof body.raw_json === "object" && !Array.isArray(body.raw_json)) {
      const resume = normalizeParsedResume(body.raw_json as Record<string, unknown>, pid);
      return ok({ resume, mode: "json", note: "已解析并校验 JSON 简历结构" });
    }
    const text = String(body?.text || "").trim();
    const images: string[] = Array.isArray(body?.images)
      ? body.images.filter((u: unknown): u is string => typeof u === "string" && u.startsWith("data:image/")).slice(0, 3)
      : [];
    const cfg = llmCfg();

    if (images.length && !text) {
      if (!cfg) {
        return err(400, "识别图片/扫描版 PDF 简历需先在「设置 → 模型服务」启用支持视觉的模型（如 gpt-4o-mini / qwen-vl-plus / glm-4v-flash）");
      }
      try {
        const parsed = await chatJson<Record<string, unknown>>(cfg, [
          { role: "system", content: RESUME_PARSE_SYSTEM },
          {
            role: "user",
            content: [
              { type: "text", text: "请完整识别图片中的中文/英文简历信息并输出结构化 JSON。" },
              ...images.map((url) => ({ type: "image_url" as const, image_url: { url } })),
            ],
          },
        ], 60000);
        return ok({ resume: normalizeParsedResume(parsed, pid), mode: "vision_llm", note: "已由浏览器直连视觉模型识别结构化" });
      } catch (e) {
        return err(400, `视觉模型识别失败：${(e as Error).message}`);
      }
    }

    if (!text) return err(400, "未提取到有效简历文本，请检查文件是否为空");

    if (cfg) {
      try {
        const parsed = await chatJson<Record<string, unknown>>(cfg, [
          { role: "system", content: RESUME_PARSE_SYSTEM },
          { role: "user", content: text.slice(0, 12000) },
        ], 50000);
        return ok({ resume: normalizeParsedResume(parsed, pid), mode: "llm", note: "已由真实大模型完成精准字段拆解" });
      } catch {
        // 真实模型超时或被 CORS 拦截时无缝回退本地离线规则
      }
    }
    const raw = heuristicParseResume(text);
    return ok({
      resume: normalizeParsedResume(raw, pid),
      mode: "heuristic",
      note: "已由浏览器离线规则引擎完成解析（在设置页接入真实模型可进一步提升细粒度拆分）",
    });
  }],

  ["POST", "/api/profiles/:pid/generate", async ({ p, body }) => {
    const r = profileOr404(p.pid);
    if (isErr(r)) return r;
    const KINDS: Record<string, string> = { self_intro: "自我介绍", cover_letter: "求职信", greeting: "打招呼语" };
    const kind = body.kind || "self_intro";
    if (!KINDS[kind]) return err(422, `kind must be one of ${Object.keys(KINDS)}`);
    const row = latestResume(p.pid);
    if (!row) return err(404, "该档案还没有简历");
    let jd: Row | null = null;
    if (body.jd_id) {
      const j = get("jd_targets", body.jd_id);
      if (j && j.profile_id === p.pid && j.structured_json) jd = j.structured_json;
    }
    const cfg = llmCfg();
    if (cfg) {
      try {
        const jdDesc = jd
          ? `\n目标JD：${jd.title || ""} @ ${jd.company || ""}，要求技能：${(jd.required_skills || []).join(", ")}`
          : "";
        const expBullets = (row.json.experience || []).flatMap((e: Row) => (e.bullets || []).map((b: Row) => b.text));
        const projBullets = (row.json.projects || []).flatMap((pr: Row) => (pr.bullets || []).map((b: Row) => b.text));
        const sys = "你是求职文案Agent。基于候选人简历与目标JD撰写中文文案。自我介绍约150字口语化STAR结构；求职信约300字突出量化匹配；打招呼语80-120字用于Boss直聘/内推首条开场白（岗位+技能+1条硬核量化成果+礼貌邀约）。只输出正文，所有成果必须来自简历，严禁编造。";
        const user = `候选人信息：${JSON.stringify(row.json.basics || {})}\n技能：${(row.json.skills || []).map((s: Row) => s.name).join("、")}\n工作/实习成果：${expBullets.join("；")}\n项目成果：${projBullets.join("；")}${jdDesc}\n\n请撰写：${KINDS[kind]}`;
        let out = "";
        for await (const tk of chatStream(cfg, [{ role: "system", content: sys }, { role: "user", content: user }], 0.6)) {
          out += tk;
        }
        if (out.trim()) return ok({ kind, label: KINDS[kind], text: out.trim(), jd_id: body.jd_id ?? null });
      } catch { /* 回退离线模板 */ }
    }
    return ok({ kind, label: KINDS[kind], text: mockGenerate(kind, row.json, jd).trim(), jd_id: body.jd_id ?? null });
  }],
];
