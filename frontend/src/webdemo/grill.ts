// 拷打室旗舰内核（移植自 backend/app/grill/engine.py）：导演为纯规则状态机。
import { analyze, grillClose, grillOs, grillQuestion } from "./brain";
import { generateExamPoints, type Item } from "./exam";
import { createGaps } from "./gaps";
import { chatJson, chatStream, closeMsgs, grillQuestionMsgs, grillVerdictMsgs, judge, utterance } from "./llm";
import { push } from "./manager";
import { latestResume, saveResumeVersion } from "./resume";
import { all, commit, get, insert, newId, nowIso, type Row } from "./store";

export const DIFFICULTY: Record<string, { label: string; gain: number; loss: number; style: string }> = {
  hr: { label: "HR 初筛", gain: 8, loss: 15, style: "温和但较真，广而浅，验证经历真实性" },
  tech: { label: "技术面", gain: 12, loss: 20, style: "专业追问，深挖技术细节与原理" },
  pressure: { label: "压力面", gain: 18, loss: 30, style: "质疑一切，要求量化证据，压迫感强" },
};
export const BUDGET = 12;

const level = (coverage: number): string =>
  coverage >= 0.8 ? "精通" : coverage >= 0.5 ? "熟悉" : coverage > 0 ? "了解" : "薄弱";

function writeBack(session: Row, report: Row): void {
  const row = latestResume(session.profile_id);
  if (!row) return;
  const data = row.json;
  const skillIds = new Set((data.skills || []).map((s: Row) => s.id));
  const stamp = nowIso().slice(0, 10);
  for (const item of report.items) {
    const t = item.target;
    if (skillIds.has(t)) {
      for (const s of data.skills) {
        if (s.id === t) {
          s.verifiedLevel = level(item.coverage);
          s.lastVerifiedAt = stamp;
          (s["x-evidence"] ||= []).push(`${session.id}#turn-${session.state_json.turn}`);
        }
      }
    } else {
      for (const section of ["experience", "projects"]) {
        for (const entry of data[section] || []) {
          for (const b of entry.bullets || []) {
            if (b.id === t) {
              const d = (b["x-defense"] ||= { interrogated: 0, held: 0, broken: 0 });
              d.interrogated += 1;
              if (item.conclusion === "held") d.held += 1;
              else if (item.conclusion === "broken") d.broken += 1;
            }
          }
        }
      }
    }
  }
  saveResumeVersion(session.profile_id, data);
}

// 最长公共子串：把复盘原题和最相关的简历条目对上，决定定向考点的落点
function lcsScore(a: string, b: string): number {
  const n = a.length, m = b.length;
  if (!n || !m) return 0;
  let prev = new Array<number>(m + 1).fill(0);
  let best = 0;
  for (let i = 1; i <= n; i++) {
    const cur = new Array<number>(m + 1).fill(0);
    for (let j = 1; j <= m; j++) {
      if (a[i - 1] === b[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) best = cur[j];
      }
    }
    prev = cur;
  }
  return best;
}

function normMatch(s: string): string {
  return s.toLowerCase().replace(/\s+/g, "");
}

function focusTarget(items: Item[], focus: string): string | null {
  const nf = normMatch(focus.slice(0, 200));
  if (!nf) return null;
  let best: string | null = null;
  let bestScore = 0;
  for (const it of items) {
    const nt = normMatch(`${it.context} ${it.text}`.slice(0, 200));
    const s = lcsScore(nf, nt);
    if (s > bestScore) { bestScore = s; best = it.id; }
  }
  const threshold = Math.min(nf.length, Math.max(8, Math.ceil(nf.length * 0.4)));
  return bestScore >= threshold ? best : null;
}

export function prepareFocusItems(items: Item[], focus?: string | null): { items: Item[]; ft: string | null; fq: string } {
  const fq = (focus || "").trim().slice(0, 200);
  if (!fq) return { items, ft: null, fq: "" };
  const ft = focusTarget(items, fq);
  if (ft) return { items, ft, fq };
  const customId = "focus-custom";
  return { items: [{ id: customId, kind: "bullet", context: "定向实战", text: fq }, ...items], ft: customId, fq };
}

export function briefing(session: Row, rawItems: Item[], focus?: string, jdText?: string | null): void {
  const { items, ft, fq } = prepareFocusItems(rawItems, focus);
  const points = generateExamPoints(items, jdText);
  const pointsMap: Record<string, any> = {};
  for (const row of points) pointsMap[row.target] = row.points;
  if (ft && fq) pointsMap[ft] = [{ id: "focus-1", q: fq, weight: 2 }, ...pointsMap[ft]];
  for (const it of items) {
    insert("exam_points", { id: newId("ep"), resume_item_id: it.id, session_id: session.id, points_json: { target: it.id, points: pointsMap[it.id] } });
  }
  session.state_json = {
    difficulty: session.difficulty, suspicion: 0, turn: 0, budget: BUDGET, current_target: null,
    items: Object.fromEntries(items.map((it) => [it.id, { defense: 100, status: "active", context: it.context, text: it.text, hit: [] }])),
    points: pointsMap,
    focus_target: ft,
    focus: fq || null,
  };
  session.status = "opening";
  commit();
}

function chooseTarget(state: Row): string | null {
  const active = Object.keys(state.items).filter((i) => state.items[i].status === "active");
  if (!active.length) return null;
  if (state.suspicion > 70 && active.includes(state.current_target)) return state.current_target;
  return active.reduce((min, i) => (state.items[i].defense < state.items[min].defense ? i : min), active[0]);
}

async function streamQuestion(session: Row, target: string): Promise<string> {
  const state = session.state_json;
  const item = state.items[target];
  const points = state.points[target];
  const uncovered = points.filter((p: Row) => !item.hit.includes(p.id));
  const focus = uncovered[0] || points[0];
  const turns = all("grill_turns").filter((t) => t.session_id === session.id).sort((a, b) => a.turn_no - b.turn_no);
  const prevAnswer = turns.length ? turns[turns.length - 1].answer || "" : "";
  push(session.id, "phase", { phase: "probing", turn: state.turn + 1, target });
  const mockQ = grillQuestion(item.text, focus.q, prevAnswer, state.turn + 1, state.difficulty, state.suspicion);
  let question = "";
  for await (const token of utterance(mockQ, (cfg) => chatStream(cfg, grillQuestionMsgs(
    item.text, focus.q, prevAnswer, state.turn + 1, DIFFICULTY[state.difficulty].style, state.suspicion,
  )))) {
    question += token;
    push(session.id, "token", { text: token });
  }
  state.turn += 1;
  state.current_target = target;
  insert("grill_turns", { id: newId("gt"), session_id: session.id, turn_no: state.turn, target_item_id: target, question, answer: null, verdict_json: null });
  commit();
  return question;
}

export async function opening(session: Row): Promise<void> {
  const state = session.state_json;
  const projects = Object.keys(state.items).filter((i) => i.startsWith("pr-"));
  const target = state.focus_target || projects[0] || chooseTarget(state);
  session.status = "probing";
  commit();
  await streamQuestion(session, target!);
}

function mockVerdict(state: Row, target: string, answer: string): Row {
  const points = state.points[target];
  const already = new Set(state.items[target].hit);
  const uncovered = points.filter((p: Row) => !already.has(p.id));
  const a = analyze(answer);
  const nHit = a.detailed && !a.vague ? 2 : a.detailed ? 1 : 0;
  const hit = uncovered.slice(0, nHit).map((p: Row) => p.id);
  const missed = points.filter((p: Row) => !hit.includes(p.id)).map((p: Row) => p.id);
  const delta = hit.length ? -5 : DIFFICULTY[state.difficulty].gain + (a.vague ? 4 : 0);
  return { hit, missed, suspicion_delta: delta, inner_os: "" };
}

export async function processAnswer(session: Row, answer: string): Promise<boolean> {
  const state = session.state_json;
  const target = state.current_target;
  const diff = DIFFICULTY[state.difficulty];
  const turn = all("grill_turns").find((t) => t.session_id === session.id && t.turn_no === state.turn)!;
  turn.answer = answer;

  const points = state.points[target];
  const verdict = await judge(
    () => mockVerdict(state, target, answer),
    async (cfg) => {
      const v = await chatJson<{ hit?: string[]; inner_os?: string }>(
        cfg, grillVerdictMsgs(state.items[target].text, points.map((p: Row) => ({ id: p.id, q: p.q })), answer),
      );
      const ids = new Set(points.map((p: Row) => p.id));
      const hit = (v.hit || []).filter((h) => ids.has(h));
      return {
        hit,
        missed: points.filter((p: Row) => !hit.includes(p.id)).map((p: Row) => p.id),
        suspicion_delta: hit.length ? -5 : diff.gain + (analyze(answer).vague ? 4 : 0),
        inner_os: (v.inner_os || "").slice(0, 60),
      };
    },
  );
  const pointIds = new Set(points.map((p: Row) => p.id));
  const hit = (verdict.hit || []).filter((h: string) => pointIds.has(h));
  const missed = points.filter((p: Row) => !hit.includes(p.id)).map((p: Row) => p.id);

  const item = state.items[target];
  item.hit = [...new Set([...item.hit, ...hit])];
  if (hit.length) item.defense = Math.min(100, item.defense + 8);
  else item.defense = Math.max(0, item.defense - diff.loss);
  state.suspicion = Math.max(0, Math.min(100, state.suspicion + (verdict.suspicion_delta ?? (missed.length ? diff.gain : -5))));
  if (item.defense < 30) item.status = "broken";
  else if (points.every((p: Row) => item.hit.includes(p.id))) item.status = "held";

  const osText = verdict.inner_os || grillOs(hit, missed, item.defense, state.suspicion, state.turn);
  turn.verdict_json = { target, hit, missed, defense: item.defense, suspicion: state.suspicion, inner_os: osText };
  commit();

  push(session.id, "inner_os", { suspicion: state.suspicion, text: osText });
  push(session.id, "verdict", { target, hit, missed, defense: item.defense, status: item.status });

  const nextTarget = chooseTarget(state);
  const end = nextTarget === null || state.turn >= state.budget;
  if (end) await closing(session);
  else await streamQuestion(session, nextTarget!);
  return end;
}

export function buildReport(session: Row): Row {
  const state = session.state_json;
  const perItem: Row[] = [];
  const counts: Record<string, number> = { held: 0, broken: 0, doubt: 0 };
  for (const [itemId, v] of Object.entries<any>(state.items)) {
    const points = state.points[itemId];
    const coverage = points.length ? v.hit.length / points.length : 0;
    const conclusion = v.status === "broken" ? "broken" : v.status === "held" ? "held" : "doubt";
    counts[conclusion] += 1;
    const missed = points.filter((p: Row) => !v.hit.includes(p.id));
    perItem.push({
      target: itemId, text: v.text, defense: v.defense, coverage: Math.round(coverage * 100) / 100,
      conclusion, hit: v.hit, missed_points: missed,
      suggestion: conclusion === "broken" ? `建议将措辞降级或删除该条（防线${v.defense}，覆盖率${Math.round(coverage * 100)}%）` : "",
    });
  }
  return { summary: counts, items: perItem, suspicion: state.suspicion, turns: state.turn, created_at: nowIso() };
}

export async function closing(session: Row): Promise<void> {
  session.status = "closing";
  commit();
  push(session.id, "phase", { phase: "closing" });
  const report = buildReport(session);
  for await (const token of utterance(grillClose(report.summary, report.suspicion), (cfg) => chatStream(cfg, closeMsgs(
    "grill", `守住${report.summary.held}条、击穿${report.summary.broken}条、存疑${report.summary.doubt}条，怀疑度${report.suspicion}，共${report.turns}轮`,
  )))) {
    push(session.id, "token", { text: token });
  }
  writeBack(session, report);
  createGaps(session, report);
  session.report_json = report;
  session.status = "reported";
  commit();
  push(session.id, "session_end", { report_id: session.id });
}

export function getSession(id: string): Row | undefined {
  return get("grill_sessions", id);
}