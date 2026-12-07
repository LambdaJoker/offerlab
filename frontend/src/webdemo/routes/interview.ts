import * as interview from "../interview";
import { all, get, insert, newId, nowIso, remove } from "../store";
import { err, isErr, ok, profileOr404, type Handler } from "./shared";

export const interviewRoutes: [string, string, Handler][] = [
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
    const limit = Math.max(1, Math.min(Number(q.get("limit") || 50), 200));
    const offset = Math.max(0, Number(q.get("offset") || 0));
    const rows = all("interview_sessions").filter((s) => s.profile_id === pid)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(offset, offset + limit)
      .map((s) => ({ id: s.id, status: s.status, created_at: s.created_at }));
    return ok(rows);
  }],
  ["POST", "/api/interview/sessions", async ({ body }) => {
    const r = profileOr404(body.profile_id);
    if (isErr(r)) return r;
    let jdTags: string[] = [];
    if (body.jd_id) {
      const jd = get("jd_targets", body.jd_id);
      if (jd && jd.profile_id === body.profile_id && jd.structured_json) jdTags = jd.structured_json.required_skills || [];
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
  ["DELETE", "/api/interview/sessions/:sid", ({ p }) => {
    const s = get("interview_sessions", p.sid);
    if (!s) return err(404, "会话不存在");
    remove("gap_items", (g) => g.source_session_id === p.sid);
    remove("interview_sessions", (x) => x.id === p.sid);
    return { status: 204 };
  }],
];
