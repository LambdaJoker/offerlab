import * as grill from "../grill";
import { interrogatableItems, latestResume } from "../resume";
import { all, get, insert, newId, nowIso, remove } from "../store";
import { err, isErr, ok, profileOr404, type Handler } from "./shared";

export const grillRoutes: [string, string, Handler][] = [
  ["GET", "/api/grill/sessions", ({ q }) => {
    const pid = q.get("profile_id") || "";
    const r = profileOr404(pid);
    if (isErr(r)) return r;
    return ok(all("grill_sessions").filter((s) => s.profile_id === pid).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((s) => ({
      id: s.id,
      difficulty: s.difficulty,
      status: s.status,
      created_at: s.created_at,
      ...(s.report_json?.summary ? { summary: s.report_json.summary } : {}),
    })));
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
    grill.briefing(session, items, typeof body.focus === "string" ? body.focus : undefined);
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
  ["DELETE", "/api/grill/sessions/:sid", ({ p }) => {
    const s = get("grill_sessions", p.sid);
    if (!s) return err(404, "会话不存在");
    remove("grill_turns", (t) => t.session_id === p.sid);
    remove("exam_points", (x) => x.session_id === p.sid);
    remove("gap_items", (g) => g.source_session_id === p.sid);
    remove("grill_sessions", (x) => x.id === p.sid);
    return { status: 204 };
  }],
  ["GET", "/api/grill/sessions/:sid/report", ({ p }) => {
    const s = get("grill_sessions", p.sid);
    if (!s) return err(404, "会话不存在");
    return s.report_json ? ok(s.report_json) : err(400, "报告尚未生成");
  }],
];
