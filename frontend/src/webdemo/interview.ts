// 模拟面试五环节引擎（移植自 backend/app/interview/engine.py）。
import { analyze, interviewClose, interviewComment, interviewFollowup, interviewQuestion, stuck } from "./brain";
import { searchResources, tagsForGap } from "./gaps";
import { chatJson, chatStream, closeMsgs, interviewEvalMsgs, interviewFollowupMsgs, interviewQuestionMsgs, judge, utterance } from "./llm";
import { push } from "./manager";
import { latestResume } from "./resume";
import { all, commit, insert, newId, nowIso, type Row } from "./store";

export const STAGES: [string, string][] = [
  ["intro", "自我介绍"], ["project", "项目深挖"], ["tech", "技术基础"],
  ["scenario", "场景题"], ["reverse", "反问环节"],
];

// 环节内不限轮次：答得扎实才放行，答得弱就顺着弱点一直追问；
// 候选人卡壳（投降词/过短/重复上一答）或主动跳过时才进入下一环节。

function pickQuestion(roleTag: string, stage: string, jdTags: string[], seed: number): Row {
  const rows = all("question_bank").filter((r) => r.stage === stage);
  const pool = rows.filter((r) => r.role_tag === roleTag).length
    ? rows.filter((r) => r.role_tag === roleTag)
    : rows.filter((r) => r.role_tag === "ai").length ? rows.filter((r) => r.role_tag === "ai") : rows;
  const wanted = new Set(jdTags.map((t) => t.toLowerCase()));
  const weight = (r: Row) => (r.point_tags as string[]).filter((t) => wanted.has(t.toLowerCase())).length;
  const scored = [...pool].sort((a, b) => weight(b) - weight(a));
  const topW = weight(scored[0]);
  const top = scored.filter((r) => weight(r) === topW);
  return (top.length ? top : scored)[seed % (top.length ? top.length : scored.length)];
}

async function streamQuestion(session: Row, q: Row): Promise<void> {
  const state = session.stage_state;
  push(session.id, "phase", { phase: state.stages[state.stage_idx].id, turn: state.turns + 1, round: state.stage_round || 1 });
  const mockQ = interviewQuestion(q.question, state.label || "", state.skills || [], state.turns + 1);
  let text = "";
  for await (const token of utterance(mockQ, (cfg) => chatStream(cfg, interviewQuestionMsgs(
    q.question, state.label || "", state.skills || [], state.turns + 1, state.stages[state.stage_idx].label,
  )))) {
    text += token;
    push(session.id, "token", { text: token });
  }
  state.current_question = text;
  state.current_point_tags = q.point_tags;
  state.turns += 1;
  state.history.push({ stage: state.stages[state.stage_idx].id, round: state.stage_round || 1, q: text });
  commit();
}

async function streamFollowup(session: Row, prevQ: string, prevA: string, weakness: string): Promise<void> {
  const state = session.stage_state;
  const stage = state.stages[state.stage_idx];
  const rnd = state.stage_round || 1;
  push(session.id, "phase", { phase: stage.id, turn: state.turns + 1, round: rnd });
  const mockQ = interviewFollowup(prevA, weakness, rnd);
  let text = "";
  for await (const token of utterance(mockQ, (cfg) => chatStream(cfg, interviewFollowupMsgs(stage.label, prevQ, prevA, weakness)))) {
    text += token;
    push(session.id, "token", { text: token });
  }
  state.current_question = text;
  state.turns += 1;
  state.history.push({ stage: stage.id, round: rnd, q: text });
  commit();
}

export async function opening(session: Row): Promise<void> {
  const state = session.stage_state;
  const row = latestResume(session.profile_id);
  if (row) {
    state.label = row.json.basics?.label || "";
    state.skills = (row.json.skills || []).slice(0, 4).map((s: Row) => s.name || "");
  }
  session.status = "probing";
  state.stage_round = 1;
  commit();
  await streamQuestion(session, pickQuestion(state.role_tag, STAGES[0][0], state.jd_tags, 0));
}

function mockEval(answer: string, stage: string): Row {
  const a = analyze(answer);
  let score = (a.detailed ? 80 : 45) + (a.star ? 5 : 0) + (a.quant ? 5 : 0) - (a.vague ? 10 : 0);
  score = Math.max(0, Math.min(100, score));
  return { score, star: a.star, quant: a.quant, comment: interviewComment(a, stage, score) };
}

async function advance(session: Row): Promise<boolean> {
  const state = session.stage_state;
  state.stage_idx += 1;
  state.stage_round = 1;
  const end = state.stage_idx >= STAGES.length;
  commit();
  if (end) await closing(session);
  else await streamQuestion(session, pickQuestion(state.role_tag, STAGES[state.stage_idx][0], state.jd_tags, state.turns));
  return end;
}

export async function processAnswer(session: Row, answer: string): Promise<boolean> {
  const state = session.stage_state;
  const stage = state.stages[state.stage_idx];
  stage.rounds = stage.rounds || [];
  state.history[state.history.length - 1].a = answer;
  state.history[state.history.length - 1].round = stage.rounds.length + 1;
  const verdict = await judge(
    () => mockEval(answer, stage.id),
    async (cfg) => {
      const v = await chatJson<{ score?: number; star?: boolean; quant?: boolean; comment?: string }>(
        cfg, interviewEvalMsgs(stage.label, state.current_question, answer),
      );
      const score = Math.max(0, Math.min(100, Math.round(Number(v.score) || 0)));
      return { score, star: !!v.star, quant: !!v.quant, comment: v.comment || interviewComment(analyze(answer), stage.id, score) };
    },
  );
  const issues: string[] = [];
  if (!verdict.star) issues.push("缺 STAR 结构");
  if (!verdict.quant && stage.id !== "reverse") issues.push("缺量化证据");
  const score = Math.max(0, Math.min(100, Math.round(Number(verdict.score) || 0)));
  const isStuck = stuck(answer) || (stage.rounds.length > 0 && answer.trim() === stage.rounds[stage.rounds.length - 1].a.trim());
  const roundRec = { q: state.current_question, a: answer, score, star: !!verdict.star, quant: !!verdict.quant, comment: verdict.comment || "", issues, stuck: isStuck };
  stage.rounds.push(roundRec);
  const roundsDone = stage.rounds.length;
  const threshold = stage.id === "reverse" ? 60 : 75;
  const advanceNow = score >= threshold || isStuck;
  if (advanceNow) {
    const agg = Math.round(stage.rounds.reduce((s: number, r: Row) => s + r.score, 0) / roundsDone);
    let comment = roundRec.comment;
    if (isStuck && score < threshold) comment += " 思路卡住了，先放行，这块回去补。";
    Object.assign(stage, { status: "done", score: agg, comment, issues: [...new Set(stage.rounds.flatMap((r: Row) => r.issues))].sort() });
  }
  commit();
  push(session.id, "inner_os", { suspicion: 0, text: roundRec.comment });
  push(session.id, "verdict", { target: stage.id, defense: advanceNow ? stage.score : score, status: advanceNow ? "done" : "round", round: roundsDone });

  if (advanceNow) return advance(session);
  state.stage_round = roundsDone + 1;
  commit();
  const weakness = issues[0] || (analyze(answer).vague ? "回答空泛" : "深度不足");
  await streamFollowup(session, roundRec.q, answer, weakness);
  return false;
}

export async function skipStage(session: Row): Promise<boolean> {
  const state = session.stage_state;
  const stage = state.stages[state.stage_idx];
  const rounds = stage.rounds || [];
  const agg = rounds.length ? Math.round(rounds.reduce((s: number, r: Row) => s + r.score, 0) / rounds.length) : 0;
  Object.assign(stage, {
    status: "done", score: agg,
    comment: rounds.length ? rounds[rounds.length - 1].comment : "未作答，主动跳过本环节。",
    issues: [...new Set(rounds.flatMap((r: Row) => r.issues))].sort(),
  });
  commit();
  push(session.id, "inner_os", { suspicion: 0, text: "他主动跳过了这个环节，记一笔。" });
  push(session.id, "verdict", { target: stage.id, defense: agg, status: "done", round: rounds.length });
  return advance(session);
}

export async function closing(session: Row): Promise<void> {
  session.status = "closing";
  commit();
  push(session.id, "phase", { phase: "closing" });
  const state = session.stage_state;
  const scores = state.stages.filter((s: Row) => s.score !== null).map((s: Row) => s.score);
  const overall = scores.length ? Math.round(scores.reduce((a: number, b: number) => a + b, 0) / scores.length) : 0;
  const weak = state.stages.filter((s: Row) => s.score !== null && s.score < 60).map((s: Row) => s.label);
  for await (const token of utterance(interviewClose(overall, weak), (cfg) => chatStream(cfg, closeMsgs(
    "interview", `整体${overall}分，偏弱环节：${weak.join("、") || "无"}`,
  )))) {
    push(session.id, "token", { text: token });
  }
  const report = {
    stages: state.stages, overall,
    expression_issues: [...new Set(state.stages.flatMap((s: Row) => s.issues))].sort(),
    created_at: nowIso(),
  };
  for (const s of state.stages) {
    if (s.score !== null && s.score < 60) {
      const tags = tagsForGap(`iv-${s.id}`, `${s.label} ${s.comment}`, (s.issues || []).map((i: string) => ({ q: i })));
      const res = searchResources(tags);
      insert("gap_items", {
        id: newId("gap"), profile_id: session.profile_id, skill_id: `iv-${s.id}`,
        source_session_id: session.id, status: "open", resource_ids: res.map((r) => r.id),
      });
    }
  }
  session.report_json = report;
  session.status = "reported";
  commit();
  push(session.id, "session_end", { report_id: session.id });
}