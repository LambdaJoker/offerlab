import { resourceDto, searchResources, tagsForText } from "../gaps";
import { all, commit, get, insert, newId, nowIso, remove, type Row } from "../store";
import { err, isErr, ok, profileOr404, type Handler, type Res } from "./shared";

const RESULTS = new Set(["ongoing", "offer", "rejected", "withdrawn"]);
const ROUND_STATUS = new Set(["scheduled", "pending", "passed", "failed"]);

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

export const trackerRoutes: [string, string, Handler][] = [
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
];
