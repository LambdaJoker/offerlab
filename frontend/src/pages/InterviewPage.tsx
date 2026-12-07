import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { openStream } from "../lib/stream";
import { ask, toast } from "../store/ui";

const STAGES = [
  { id: "intro", label: "自我介绍" },
  { id: "project", label: "项目深挖" },
  { id: "tech", label: "技术基础" },
  { id: "scenario", label: "场景题" },
  { id: "reverse", label: "反问环节" },
];
interface Msg { role: "interviewer" | "user"; text: string }
interface Round { q: string; a: string; score: number; comment: string; issues: string[] }
interface StageState { id: string; label: string; status: string; score: number | null; comment: string; issues: string[]; rounds?: Round[] }
interface Report { stages: StageState[]; overall: number; expression_issues: string[] }
interface ResumeLite { basics: { label: string }; skills: { name: string }[]; projects: { stack: string[] }[] }

const ROLE_META: Record<string, { label: string; kw: string[] }> = {
  ai: { label: "AI 应用 / 大模型方向", kw: ["rag", "agent", "llm", "prompt", "embedding", "vector", "langchain", "rerank", "大模型", "ai", "nlp", "transformer", "pytorch", "深度学习", "机器学习", "qwen"] },
  backend: { label: "后端 / 服务端方向", kw: ["fastapi", "django", "flask", "spring", "mysql", "postgres", "redis", "kafka", "docker", "k8s", "kubernetes", "微服务", "后端", "go", "java", "node", "sql", "数据库", "分布式"] },
  embedded: { label: "嵌入式 / 系统方向", kw: ["cpp", "c++", "rtos", "freertos", "zephyr", "stm32", "arm", "嵌入式", "单片机", "固件", "驱动", "linux", "os", "操作系统", "c语言"] },
};

function detectRole(r: ResumeLite | null): { tag: string; evidence: string[] } {
  const parts = [r?.basics?.label || "", ...(r?.skills || []).map((s) => s.name), ...(r?.projects || []).flatMap((p) => p.stack || [])];
  const text = parts.join(" ").toLowerCase();
  let best = "ai"; let bestScore = 0; const evidence: string[] = [];
  for (const [tag, meta] of Object.entries(ROLE_META)) {
    const hits = meta.kw.filter((k) => text.includes(k));
    if (hits.length > bestScore) { best = tag; bestScore = hits.length; evidence.length = 0; evidence.push(...hits); }
  }
  return { tag: best, evidence: evidence.slice(0, 6) };
}

export default function InterviewPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const jdParam = params.get("jd_id") || "";
  const [stage, setStage] = useState<"config" | "play" | "report">("config");
  const [jdId, setJdId] = useState(jdParam);
  const [jds, setJds] = useState<{ id: string; structured: { company: string; title: string } }[]>([]);
  const [resume, setResume] = useState<ResumeLite | null>(null);
  const [bank, setBank] = useState<{ total: number; by_stage: Record<string, number>; tags: string[] } | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [answer, setAnswer] = useState("");
  const [cur, setCur] = useState("intro");
  const [round, setRound] = useState(1);
  const [roundScore, setRoundScore] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [scores, setScores] = useState<Record<string, number>>({});
  const [os, setOs] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [waitingAi, setWaitingAi] = useState(false);
  const [sessions, setSessions] = useState<{ id: string; status: string; created_at: string }[]>([]);
  const sidRef = useRef("");
  const esRef = useRef<EventSource | null>(null);
  const liveIdx = useRef(-1);
  const endedRef = useRef(false);
  const streamIdleTimer = useRef<number | undefined>(undefined);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => {
    esRef.current?.close();
    if (streamIdleTimer.current) clearTimeout(streamIdleTimer.current);
  }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const derived = detectRole(resume);
  const roleLabel = resume?.basics?.label?.trim() || ROLE_META[derived.tag].label;

  useEffect(() => {
    api.get<{ total: number; by_stage: Record<string, number>; tags: string[] }>(`/interview/bank-preview?role_tag=${derived.tag}`)
      .then(setBank).catch(() => setBank(null));
  }, [derived.tag]);

  const loadSessions = () =>
    api.get<{ id: string; status: string; created_at: string }[]>(`/interview/sessions?profile_id=${id}&limit=10`)
      .then(setSessions)
      .catch(() => setSessions([]));

  useEffect(() => {
    endedRef.current = true;
    esRef.current?.close();
    esRef.current = null;
    if (streamIdleTimer.current) clearTimeout(streamIdleTimer.current);
    setStage("config");
    setMessages([]);
    setScores({});
    setOs("");
    setCur("intro");
    setRound(1);
    setRoundScore(null);
    setReport(null);
    setExpanded({});
    setStreaming(false);
    setWaitingAi(false);
    api.get<ResumeLite>(`/profiles/${id}/resume`).then(setResume).catch(() => setResume(null));
    api.get<{ id: string; structured: { company: string; title: string } }[]>(`/profiles/${id}/jds`)
      .then(setJds).catch(() => setJds([]));
    loadSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => { setJdId(jdParam); }, [id, jdParam]);

  const openReport = async (sid: string) => {
    try {
      const rep = await api.get<Report>(`/interview/sessions/${sid}/report`);
      const next: Record<string, number> = {};
      rep.stages.forEach((s) => { if (s.score != null) next[s.id] = s.score; });
      setScores(next);
      setReport(rep);
      setExpanded({});
      setStage("report");
    } catch (err) {
      toast(`报告读不到了：${(err as Error).message}`, { tone: "warn" });
    }
  };

  const removeSession = async (sid: string) => {
    const ok = await ask({
      title: "删除这场模拟面试？",
      body: "对应的面试记录与弱项补课缺口将一并移除，不可撤销。",
      confirmLabel: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/interview/sessions/${sid}`);
      setSessions((list) => list.filter((x) => x.id !== sid));
      toast("已删除面试记录", { tone: "warn" });
    } catch (err) {
      toast(`删除失败：${(err as Error).message}`, { tone: "warn" });
    }
  };

  const copyReport = async () => {
    if (!report) return;
    const lines = [
      `# OfferLab 模拟面试报告 · ${roleLabel}`,
      `- 综合评分：${report.overall}`,
      ...(report.expression_issues.length ? [`- 表达问题：${report.expression_issues.join("、")}`] : []),
      "",
      ...report.stages.map((s) => {
        const rounds = (s.rounds || []).map((r, ri) => `  - 第${ri + 1}轮（${r.score}分）：${r.q}\n    答：${r.a}`).join("\n");
        return [`### ${s.label} · ${s.score ?? "—"} 分`, s.comment, s.issues.length ? `短板：${s.issues.join("、")}` : "", rounds].filter(Boolean).join("\n");
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast("已复制完整面试报告到剪贴板", { tone: "ok" });
    } catch {
      toast("浏览器拦截了剪贴板写入，请允许权限后重试", { tone: "warn" });
    }
  };

  const start = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ session_id: string }>("/interview/sessions", {
        profile_id: id, role_tag: derived.tag, ...(jdId ? { jd_id: jdId } : {}),
      });
      sidRef.current = r.session_id;
      setMessages([]); setScores({}); setOs(""); setCur("intro"); setRound(1); setRoundScore(null);
      setStreaming(false); setWaitingAi(true); endedRef.current = false;
      setStage("play");
      loadSessions();
      const es = openStream(`/api/interview/sessions/${r.session_id}/stream`);
      esRef.current = es;
      es.addEventListener("phase", (e) => {
        const d = JSON.parse((e as MessageEvent).data);
        setWaitingAi(false);
        setStreaming(true);
        if (d.phase && d.phase !== "closing") { setCur(d.phase); setRound(d.round || 1); }
        setMessages((m) => { liveIdx.current = m.length; return [...m, { role: "interviewer", text: "" }]; });
      });
      es.addEventListener("token", (e) => {
        const { text } = JSON.parse((e as MessageEvent).data);
        setStreaming(true);
        if (streamIdleTimer.current) clearTimeout(streamIdleTimer.current);
        streamIdleTimer.current = window.setTimeout(() => setStreaming(false), 550);
        setMessages((m) => m.map((x, i) => (i === liveIdx.current ? { ...x, text: x.text + text } : x)));
      });
      es.addEventListener("inner_os", (e) => { setOs(JSON.parse((e as MessageEvent).data).text); });
      es.addEventListener("verdict", (e) => { const d = JSON.parse((e as MessageEvent).data); if (d.status === "round") { setRoundScore(d.defense); } else { setScores((s) => ({ ...s, [d.target]: d.defense })); setRoundScore(null); } });
      es.addEventListener("session_end", async () => {
        endedRef.current = true;
        setStreaming(false);
        setWaitingAi(false);
        es.close();
        try {
          setReport(await api.get<Report>(`/interview/sessions/${sidRef.current}/report`));
          setStage("report");
          loadSessions();
        } catch (err) {
          toast(`报告读取失败：${(err as Error).message}`, { tone: "warn" });
          setStage("config");
        }
      });
      es.onerror = () => {
        es.close();
        setStreaming(false);
        setWaitingAi(false);
        if (esRef.current === es && !endedRef.current) toast("模拟面试连接中断，已完成的场次可在历史记录查看", { tone: "warn" });
      };
    } catch (err) {
      toast(`开局失败：${(err as Error).message}`, { tone: "warn" });
      setStage("config");
    } finally { setBusy(false); }
  };

  const abandon = async () => {
    const ok = await ask({
      title: "放弃这一局？",
      body: "放弃后本局不会生成评分报告，也无法接着答。",
      confirmLabel: "放弃本局",
      danger: true,
    });
    if (!ok) return;
    esRef.current?.close();
    esRef.current = null;
    setMessages([]); setScores({}); setOs(""); setReport(null);
    setStage("config");
    loadSessions();
    toast("已放弃本局", { tone: "warn" });
  };

  const submit = async () => {
    if (!answer.trim() || busy) return;
    const t = answer.trim(); setAnswer("");
    setMessages((m) => [...m, { role: "user", text: t }]);
    setBusy(true);
    setStreaming(false);
    setWaitingAi(true);
    try {
      await api.post(`/interview/sessions/${sidRef.current}/answer`, { answer: t });
    } catch (err) {
      setWaitingAi(false);
      toast(`提交失败：${(err as Error).message}`, { tone: "warn" });
    } finally { setBusy(false); }
  };

  const skip = async () => {
    if (busy) return;
    setMessages((m) => [...m, { role: "user", text: "（没思路了，跳过这个环节）" }]);
    setBusy(true);
    setStreaming(false);
    setWaitingAi(true);
    try {
      await api.post(`/interview/sessions/${sidRef.current}/skip`);
    } catch (err) {
      setWaitingAi(false);
      toast(`跳过失败：${(err as Error).message}`, { tone: "warn" });
    } finally { setBusy(false); }
  };

  return (
    <div className={`card flex flex-col overflow-hidden ${stage === "config" ? "min-h-[calc(100dvh-9rem)] sm:min-h-[calc(100dvh-9.5rem)] lg:h-[calc(100dvh-6.8rem)]" : "h-[calc(100dvh-9rem)] sm:h-[calc(100dvh-9.5rem)] lg:h-[calc(100dvh-6.8rem)]"}`}>
      <div className="flex items-center gap-1.5 border-b border-line/50 bg-white/45 px-4 py-3 sm:px-5">
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
          {STAGES.map((s, i) => {
            const active = cur === s.id && stage === "play";
            return (
              <div key={s.id} className="flex shrink-0 items-center gap-1.5">
                <div className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${active ? "bg-accent text-white" : scores[s.id] != null ? "bg-held/10 text-held" : "bg-bg text-muted"}`}>
                  {i + 1} {s.label}
                  {active ? ` · 第${round}轮${roundScore != null ? ` · 上轮${roundScore}` : ""}` : scores[s.id] != null ? ` · ${scores[s.id]}` : ""}
                </div>
                {i < STAGES.length - 1 && <span className="text-muted/50">›</span>}
              </div>
            );
          })}
        </div>
        <div className="ml-2 flex shrink-0 items-center gap-2">
          <h1 className="text-[12px] font-semibold text-muted">模拟面试</h1>
          {stage === "play" && (
            <button onClick={abandon} className="rounded-full px-2.5 py-1 text-[11px] text-muted transition hover:bg-seal/10 hover:text-seal">放弃本局</button>
          )}
        </div>
      </div>

      {stage === "config" && (
        <div className="flex flex-1 items-center justify-center overflow-auto p-4 sm:p-8">
          <div className="rise grid w-full max-w-4xl gap-6 lg:grid-cols-[0.95fr_1.05fr] lg:items-center lg:gap-10">
            <div className="text-center lg:text-left">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-accent/10 lg:mx-0">
                <svg viewBox="0 0 24 24" className="h-6 w-6 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                </svg>
              </div>
              <h2 className="mt-4 text-2xl font-semibold tracking-tight">完整面试流程演练</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">自我介绍 → 项目深挖 → 技术基础 → 场景题 → 反问。每环节不限轮次：答得扎实才放行，答得虚就顺着弱点一直追问；真没思路了可以主动跳过。</p>
              <button onClick={start} disabled={busy} className="btn-primary mt-5 w-full py-2.5 lg:w-auto lg:px-8">{busy ? "准备中…" : "开始模拟面试"}</button>
            </div>

            <div className="space-y-3">
              <div className="subcard p-4">
                <div className="flex items-center justify-between">
                  <span className="label">面试岗位 · 自动识别自简历</span>
                  <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent">{ROLE_META[derived.tag].label}</span>
                </div>
                <div className="mt-2 text-lg font-semibold tracking-tight">{roleLabel}</div>
                {derived.evidence.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {derived.evidence.map((e) => <span key={e} className="tag">{e}</span>)}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted">简历技能较少，默认按 AI 应用方向抽题。先在简历工坊补充技能与项目栈。</p>
                )}
                <p className="mt-3 border-t border-line/50 pt-2 text-[11px] text-muted">识别依据：求职方向 + 技能清单 + 项目技术栈。无需手动选择岗位。</p>
                {jds.length > 0 && (
                  <label className="mt-3 block border-t border-line/50 pt-2.5">
                    <span className="label">目标 JD 加权（可选 · 优先抽中岗位技能考点）</span>
                    <select value={jdId} onChange={(e) => setJdId(e.target.value)} className="input mt-1 text-xs">
                      <option value="">通用方向题库（不限 JD）</option>
                      {jds.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.structured.company ? `${j.structured.company} · ` : ""}{j.structured.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <div className="subcard p-4">
                <div className="flex items-center justify-between">
                  <span className="label">五环节 · 题库覆盖</span>
                  <span className="text-[11px] text-muted">{bank ? `${bank.total} 题 · 按方向题库抽题` : "题库加载中…"}</span>
                </div>
                <div className="mt-2 grid grid-cols-5 gap-1.5">
                  {STAGES.map((s, i) => (
                    <div key={s.id} className="rounded-xl bg-bg/90 px-1 py-2 text-center">
                      <div className="font-mono text-[10px] text-muted">{i + 1}</div>
                      <div className="mt-0.5 text-[11px] font-medium leading-tight">{s.label}</div>
                      <div className="mt-1 font-mono text-[11px] text-accent">{bank ? `${bank.by_stage[s.id] || 0} 题` : "…"}</div>
                    </div>
                  ))}
                </div>
                {bank && bank.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">{bank.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>
                )}
                <p className="mt-2 border-t border-line/50 pt-2 text-[11px] text-muted">环节内动态追问：达标或主动跳过进入下一环节；低于 60 分的薄弱环节会自动写入成长档案补课清单。</p>
              </div>

              {sessions.length > 0 && (
                <div className="subcard p-4">
                  <div className="flex items-center justify-between">
                    <span className="label">最近的模拟面试</span>
                    <span className="text-[11px] text-muted">最近 {sessions.length} 场</span>
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {sessions.map((s) => (
                      <li key={s.id} className="flex items-center gap-2 text-xs">
                        <span className="font-mono text-[11px] text-muted">{s.created_at.slice(0, 16).replace("T", " ")}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${s.status === "reported" ? "bg-held/10 text-held" : "bg-bg text-muted"}`}>
                          {s.status === "reported" ? "已结案" : "未完成"}
                        </span>
                        <span className="ml-auto flex items-center gap-2">
                          {s.status === "reported" && (
                            <button onClick={() => openReport(s.id)} className="text-[11px] font-medium text-accent hover:underline">查看报告</button>
                          )}
                          <button type="button" onClick={() => removeSession(s.id)} aria-label="删除该场面试记录"
                            className="rounded px-1 text-[11px] text-muted transition hover:bg-seal/10 hover:text-seal">✕</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {stage === "report" && report && (
        <div className="flex-1 overflow-auto p-6">
          <div className="mx-auto max-w-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold tracking-tight">模拟面试报告</h2>
              <div className="flex items-center gap-2.5">
                <button type="button" onClick={copyReport} className="btn-ghost px-2.5 py-1 text-[11px]">复制报告</button>
                <span className="text-3xl font-semibold text-accent">{report.overall}</span>
              </div>
            </div>
            {report.expression_issues.length > 0 && (
              <p className="mt-2 text-xs text-seal">表达问题：{report.expression_issues.join("、")}</p>
            )}
            <div className="mt-4 space-y-3">
              {report.stages.map((s) => (
                <div key={s.id} className="subcard p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">{s.label}</span>
                    <span className={`text-sm font-semibold ${(s.score ?? 0) >= 60 ? "text-held" : "text-seal"}`}>{s.score}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted">{s.comment}</p>
                  {s.issues.length > 0 && <p className="mt-1 text-xs text-seal">{s.issues.join("、")}</p>}
                  {s.rounds && s.rounds.length > 0 && (
                    <>
                      <button onClick={() => setExpanded((e) => ({ ...e, [s.id]: !e[s.id] }))}
                        className="mt-2 text-[11px] font-medium text-accent">
                        {expanded[s.id] ? "收起问答" : `查看 ${s.rounds.length} 轮问答 ▸`}
                      </button>
                      {expanded[s.id] && (
                        <div className="mt-2 space-y-2 border-t border-line/50 pt-2">
                          {s.rounds.map((r, ri) => (
                            <div key={ri} className="rounded-xl bg-bg p-3">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-medium text-muted">第 {ri + 1} 轮</span>
                                <span className={`font-semibold ${r.score >= 60 ? "text-held" : "text-seal"}`}>{r.score}</span>
                              </div>
                              <p className="mt-1 text-xs font-medium">{r.q}</p>
                              <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{r.a}</p>
                              {r.comment && <p className="mt-1 text-[11px] text-muted">{r.comment}</p>}
                              {r.issues.length > 0 && <p className="mt-0.5 text-[11px] text-seal">{r.issues.join("、")}</p>}
                              {r.score < 60 && (
                                <div className="mt-2 flex flex-wrap gap-2 border-t border-line/40 pt-1.5 text-[11px]">
                                  <Link
                                    to={`/p/${id}/debrief?q=${encodeURIComponent(r.q)}&a=${encodeURIComponent(r.a || "")}`}
                                    className="font-medium text-accent hover:underline"
                                  >
                                    记入面试复盘 ›
                                  </Link>
                                  <Link
                                    to={`/p/${id}/grill?focus=${encodeURIComponent(r.q)}`}
                                    className="font-medium text-seal hover:underline"
                                  >
                                    拷打室单练这题 ›
                                  </Link>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button onClick={() => { setStage("config"); setReport(null); }} className="btn-soft">再来一局</button>
              <Link to={`/p/${id}/growth`} className="btn-ghost text-xs">去成长档案补课 ›</Link>
            </div>
          </div>
        </div>
      )}

      {stage === "play" && (
        <>
          <div className="flex-1 space-y-4 overflow-auto px-6 py-5">
            {os && (
              <div className="flex items-center gap-2 rounded-xl border border-accent/20 bg-accent/5 px-3 py-2 text-xs text-muted">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                <span>面试官内心：「{os}」</span>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : ""}`}>
                <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed sm:max-w-[80%] ${m.role === "user" ? "bg-accent text-white" : "bg-white/85 text-ink"}`}>
                  {m.role === "interviewer" && <div className="mb-1 text-[10px] font-medium text-seal">面试官</div>}
                  {m.text}
                  {streaming && m.role === "interviewer" && i === messages.length - 1 && <span className="ml-0.5 inline-block animate-pulse">▌</span>}
                </div>
              </div>
            ))}
            {waitingAi && !streaming && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <span className="h-2 w-2 animate-pulse rounded-full bg-accent/70" />
                面试官正在评估回答并准备下一问…
              </div>
            )}
            <div ref={bottomRef} />
          </div>
          <div className="border-t border-line/50 bg-white/45 p-2.5 sm:p-3">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5 px-1 text-[10.5px] text-muted">
              <span>答题框架：</span>
              {["背景与目标（S/T）", "关键决策与量化结果（A/R）", "压测与失败兜底"].map((tip) => (
                <button
                  key={tip}
                  type="button"
                  onClick={() => setAnswer((prev) => (prev ? `${prev}\n${tip}：` : `${tip}：`))}
                  className="rounded-full border border-line/70 bg-white/75 px-2 py-0.5 text-ink/80 transition hover:border-accent/50 hover:text-accent"
                >
                  ＋ {tip}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-line/60 bg-white/85 p-2 transition focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15 sm:flex-nowrap">
              <textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
                placeholder="作答…（Enter 提交）用 STAR 结构 + 量化证据拿高分。"
                className="min-w-[200px] max-h-40 flex-1 resize-none bg-transparent px-2 text-sm outline-none" />
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                <button onClick={skip} disabled={busy} className="shrink-0 rounded-xl px-2.5 py-1.5 text-xs text-muted transition hover:bg-bg hover:text-ink disabled:opacity-40">没思路了 ›</button>
                <button onClick={submit} disabled={busy || !answer.trim()} className="btn-primary">发送</button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}