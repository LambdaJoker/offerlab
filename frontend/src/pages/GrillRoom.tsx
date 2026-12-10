import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import ResourceLink from "../components/ResourceLink";
import { useFocusTrap } from "../components/useFocusTrap";
import { api } from "../lib/api";
import { openStream } from "../lib/stream";
import { useProfileStore } from "../store/profile";
import { toast } from "../store/ui";
import { ask } from "../store/ui";

type Stage = "config" | "play" | "report";
interface Msg { role: "interviewer" | "user"; text: string }
interface OsItem { suspicion: number; text: string }
interface Def { value: number; status: string; text: string; coverage?: number }
interface ReportItem { target: string; text: string; defense: number; coverage: number; conclusion: string; missed_points: { id: string; q: string }[]; suggestion: string }
interface Report { summary: { held: number; broken: number; doubt: number }; items: ReportItem[]; suspicion: number; turns: number }
interface Res { id: string; title: string; url: string; type: string; quality_tier: string; est_hours: number; platform?: string; lang?: string; author?: string; episodes?: number }
interface Gap { id: string; target: string; status: string; text: string; conclusion: string; missed_points: { id: string; q: string }[]; tags: string[]; resources: Res[]; est_hours: number; search_keywords: string[] }
interface PreviewItem { target: string; text?: string; context?: string; kind?: string }

const DIFFS = [
  { id: "hr", label: "HR 初筛", desc: "广而浅，验证经历真实性" },
  { id: "tech", label: "技术面", desc: "深挖技术细节与原理" },
  { id: "pressure", label: "压力面", desc: "质疑一切，要求量化证据" },
];

function DefenseBar({ d }: { d: Def }) {
  const untested = d.coverage === 0 && d.status === "doubt";
  const color = untested ? "bg-line/70" : d.status === "broken" ? "bg-seal" : d.status === "doubt" || d.value < 60 ? "bg-warn" : "bg-held";
  const label = untested ? "未问到" : d.status === "broken" ? "已击穿" : d.status === "doubt" ? `存疑 ${d.value}` : String(d.value);
  const tone = untested ? "text-muted" : d.status === "broken" ? "text-seal" : d.status === "doubt" ? "text-warn" : "text-held";
  return (
    <div className="mb-2.5">
      <div className="flex items-start justify-between gap-2 text-[11px]">
        <span className="line-clamp-2 min-w-0 flex-1 leading-snug text-muted" title={d.text}>{d.text}</span>
        <span className={`shrink-0 font-semibold ${tone}`} title={untested ? "本局没有追问到这一条，防线值不代表已验证" : undefined}>{label}</span>
      </div>
      <div className="track mt-1"><div className={color} style={{ width: untested ? "100%" : `${d.value}%` }} /></div>
    </div>
  );
}

export default function GrillRoom() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const sessionParam = params.get("session");
  const focusParam = params.get("focus") || "";
  const jdParam = params.get("jd_id") || "";
  const profile = useProfileStore((s) => s.profiles.find((p) => p.id === id));
  const [stage, setStage] = useState<Stage>("config");
  const [difficulty, setDifficulty] = useState("pressure");
  const [focusQ, setFocusQ] = useState(focusParam);
  const [jdId, setJdId] = useState(jdParam);
  const [jds, setJds] = useState<{ id: string; structured: { company: string; title: string } }[]>([]);
  const focusCompany = params.get("company") || "";
  const [messages, setMessages] = useState<Msg[]>([]);
  const [answer, setAnswer] = useState("");
  const [osFeed, setOsFeed] = useState<OsItem[]>([]);
  const [suspicion, setSuspicion] = useState(0);
  const [defense, setDefense] = useState<Record<string, Def>>({});
  const [report, setReport] = useState<Report | null>(null);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [sessions, setSessions] = useState<{ id: string; difficulty: string; status: string; created_at: string; summary?: { held: number; broken: number; doubt: number } }[]>([]);
  const [applied, setApplied] = useState<Record<string, string>>({});
  const [batchApplying, setBatchApplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [waitingAi, setWaitingAi] = useState(false);
  const [showPanel, setShowPanel] = useState(true);
  const [mobilePanel, setMobilePanel] = useState(false);
  const [voiceOn, setVoiceOn] = useState(() => localStorage.getItem("grill-voice") === "1");
  const sidRef = useRef("");
  const esRef = useRef<EventSource | null>(null);
  const liveIdx = useRef(-1);
  const endedRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const voiceOnRef = useRef(voiceOn);
  const voiceBuf = useRef("");
  const voiceTimer = useRef<number | undefined>(undefined);
  const streamIdleTimer = useRef<number | undefined>(undefined);
  const drawerRef = useRef<HTMLElement>(null);
  useFocusTrap(drawerRef, mobilePanel, () => setMobilePanel(false));

  useEffect(() => { voiceOnRef.current = voiceOn; localStorage.setItem("grill-voice", voiceOn ? "1" : "0"); if (!voiceOn) window.speechSynthesis?.cancel(); }, [voiceOn]);
  useEffect(() => () => {
    esRef.current?.close();
    window.speechSynthesis?.cancel();
    if (voiceTimer.current) clearTimeout(voiceTimer.current);
    if (streamIdleTimer.current) clearTimeout(streamIdleTimer.current);
  }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, osFeed]);

  const speak = (text: string) => {
    if (!voiceOnRef.current || !window.speechSynthesis || !text.trim()) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN"; u.rate = 1.05;
    const zh = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith("zh"));
    if (zh) u.voice = zh;
    window.speechSynthesis.speak(u);
  };

  const reset = () => {
    endedRef.current = true;
    esRef.current?.close();
    window.speechSynthesis?.cancel();
    voiceBuf.current = "";
    if (streamIdleTimer.current) clearTimeout(streamIdleTimer.current);
    setStreaming(false);
    setWaitingAi(false);
    setStage("config");
    setMessages([]);
    setOsFeed([]);
    setSuspicion(0);
    setDefense({});
    setReport(null);
    setGaps([]);
    setApplied({});
    setMobilePanel(false);
  };

  const abandon = async () => {
    const ok = await ask({
      title: "放弃这一局？",
      body: "放弃后本局不会生成结案报告，也无法接着答。问答记录仍留在历史列表里，可以随时删除。",
      confirmLabel: "放弃本局",
      danger: true,
    });
    if (!ok) return;
    reset();
    toast("已放弃本局，问答记录仍留在历史里", { tone: "warn" });
  };

  const start = async () => {
    setBusy(true);
    try {
      const preview = await api.post<{ items: PreviewItem[] }>(`/profiles/${id}/exam-points/preview`, {
        ...(jdId ? { jd_id: jdId } : {}),
        ...(focusQ.trim() ? { focus: focusQ.trim() } : {}),
      });
      const def: Record<string, Def> = {};
      preview.items.forEach((it) => { def[it.target] = { value: 100, status: "active", text: it.text || it.target }; });
      setDefense(def);
      const res = await api.post<{ session_id: string }>("/grill/sessions", {
        profile_id: id,
        difficulty,
        ...(jdId ? { jd_id: jdId } : {}),
        ...(focusQ.trim() ? { focus: focusQ.trim() } : {}),
      });
      sidRef.current = res.session_id;
      setMessages([]); setOsFeed([]); setSuspicion(0); setReport(null); setApplied({}); setWaitingAi(true); setStreaming(false);
      setStage("play");
      window.scrollTo({ top: 0, behavior: "smooth" });
      loadSessions();

      const es = openStream(`/api/grill/sessions/${res.session_id}/stream`);
      esRef.current = es;
      endedRef.current = false;
      es.addEventListener("phase", () => {
        setWaitingAi(false);
        setStreaming(true);
        setMessages((m) => { liveIdx.current = m.length; return [...m, { role: "interviewer", text: "" }]; });
      });
      es.addEventListener("token", (e) => {
        const { text } = JSON.parse((e as MessageEvent).data);
        setStreaming(true);
        if (streamIdleTimer.current) clearTimeout(streamIdleTimer.current);
        streamIdleTimer.current = window.setTimeout(() => setStreaming(false), 550);
        setMessages((m) => m.map((x, i) => (i === liveIdx.current ? { ...x, text: x.text + text } : x)));
        voiceBuf.current += text;
        if (voiceTimer.current) clearTimeout(voiceTimer.current);
        voiceTimer.current = window.setTimeout(() => { const t = voiceBuf.current; voiceBuf.current = ""; speak(t); }, 500);
      });
      es.addEventListener("inner_os", (e) => { const d = JSON.parse((e as MessageEvent).data); setSuspicion(d.suspicion); setOsFeed((f) => [...f, d]); });
      es.addEventListener("verdict", (e) => { const d = JSON.parse((e as MessageEvent).data); setDefense((m) => ({ ...m, [d.target]: { ...m[d.target], value: d.defense, status: d.status } })); });
      es.addEventListener("session_end", async () => {
        endedRef.current = true;
        setStreaming(false);
        setWaitingAi(false);
        es.close();
        try {
          const rep = await api.get<Report>(`/grill/sessions/${sidRef.current}/report`);
          setReport(rep);
          setStage("report");
          window.scrollTo({ top: 0, behavior: "smooth" });
          await loadGaps();
          loadSessions();
        } catch (err) {
          toast(`报告读取失败：${(err as Error).message}`, { tone: "warn" });
        }
      });
      es.onerror = () => {
        es.close();
        setStreaming(false);
        setWaitingAi(false);
        if (esRef.current === es && !endedRef.current) toast("审讯流中断，可点「加载最近报告」查看已结案内容", { tone: "warn" });
      };
    } catch (err) {
      toast(`开局失败：${(err as Error).message}`, { tone: "warn" });
      setStage("config");
    } finally { setBusy(false); }
  };

  const loadGaps = async () => {
    try {
      setGaps(await api.get<Gap[]>(`/profiles/${id}/gaps`));
    } catch (err) {
      toast(`加载补课缺口失败：${(err as Error).message}`, { tone: "warn" });
    }
  };
  const loadSessions = async () => {
    try {
      setSessions(await api.get<{ id: string; difficulty: string; status: string; created_at: string; summary?: { held: number; broken: number; doubt: number } }[]>(`/grill/sessions?profile_id=${id}`));
    } catch { setSessions([]); }
  };
  const removeSession = async (sid: string) => {
    const ok = await ask({
      title: "删除这场拷打记录？",
      body: "会话问答、考点清单与由它产生的补课缺口会一并删除，不可恢复。",
      confirmLabel: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/grill/sessions/${sid}`);
      setSessions((list) => list.filter((s) => s.id !== sid));
      if (sidRef.current === sid) reset();
      await loadGaps();
      toast("已删除该场拷打记录", { tone: "warn" });
    } catch (err) {
      toast(`删除失败：${(err as Error).message}`, { tone: "warn" });
    }
  };

  const openReport = async (sid: string) => {
    endedRef.current = true;
    esRef.current?.close();
    setStreaming(false);
    setWaitingAi(false);
    sidRef.current = sid;
    setApplied({});
    try {
      const rep = await api.get<Report>(`/grill/sessions/${sid}/report`);
      setReport(rep);
      setSuspicion(rep.suspicion);
      const def: Record<string, Def> = {};
      rep.items.forEach((it) => { def[it.target] = { value: it.defense, status: it.conclusion, text: it.text, coverage: it.coverage }; });
      setDefense(def);
      await loadGaps();
      setStage("report");
      setMobilePanel(false);
    } catch (err) {
      toast(`报告读取失败：${(err as Error).message}`, { tone: "warn" });
    }
  };

  const loadLastReport = async () => {
    try {
      const list = await api.get<{ id: string; status: string }[]>(`/grill/sessions?profile_id=${id}`);
      const last = list.find((s) => s.status === "reported");
      if (!last) { toast("还没有结案报告，先拷打一局", { tone: "warn" }); return; }
      await openReport(last.id);
    } catch (err) {
      toast(`读取历史报告失败：${(err as Error).message}`, { tone: "warn" });
    }
  };

  useEffect(() => {
    if (!sessionParam) return;
    openReport(sessionParam).catch(() => toast("这份报告读不到了，可能已随档案销毁", { tone: "warn" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionParam]);

  useEffect(() => {
    reset();
    loadSessions();
    api.get<{ id: string; structured: { company: string; title: string } }[]>(`/profiles/${id}/jds`)
      .then(setJds).catch(() => setJds([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => { setFocusQ(focusParam); }, [id, focusParam]);
  useEffect(() => { setJdId(jdParam); }, [id, jdParam]);

  const apply = async (target: string, action: "downgrade" | "delete") => {
    try {
      const r = await api.post<{ version: number; updated_text?: string }>(`/profiles/${id}/suggestions/${target}/apply`, { session_id: sidRef.current, action });
      setApplied((m) => ({ ...m, [target]: `${action === "delete" ? "已删除" : "已降级"} · v${r.version}` }));
      if (r.updated_text) {
        setReport((rep) => (rep ? { ...rep, items: rep.items.map((it) => (it.target === target ? { ...it, text: r.updated_text! } : it)) } : rep));
      }
      toast(`${action === "delete" ? "已删除该条" : "已降级措辞"}，简历更新到 v${r.version}`, { tone: "ok" });
    } catch (err) {
      toast(`回写失败：${(err as Error).message}`, { tone: "warn" });
    }
  };

  const applyAllBroken = async (targets: string[]) => {
    if (!targets.length || batchApplying) return;
    setBatchApplying(true);
    try {
      const r = await api.post<{ version: number; targets: string[]; updated_texts?: Record<string, string> }>(
        `/profiles/${id}/suggestions/apply-batch`,
        { session_id: sidRef.current, targets, action: "downgrade" },
      );
      setApplied((m) => {
        const next = { ...m };
        r.targets.forEach((t) => { next[t] = `已降级 · v${r.version}`; });
        return next;
      });
      if (r.updated_texts) {
        setReport((rep) => (rep ? {
          ...rep,
          items: rep.items.map((it) => (r.updated_texts![it.target] ? { ...it, text: r.updated_texts![it.target] } : it)),
        } : rep));
      }
      toast(`已合并降级 ${r.targets.length} 条击穿项，简历更新到 v${r.version}`, { tone: "ok" });
    } catch (err) {
      toast(`批量回写失败：${(err as Error).message}`, { tone: "warn" });
    } finally {
      setBatchApplying(false);
    }
  };

  const copyReport = async () => {
    if (!report) return;
    const lines = [
      `# OfferLab 拷打结案报告 · ${profile?.name || id}`,
      `- 总轮次：${report.turns} · 怀疑度：${report.suspicion} · 守住 ${report.summary.held} / 击穿 ${report.summary.broken}`,
      "",
      ...report.items.map((it) => {
        const tag = it.conclusion === "doubt" && it.coverage === 0 ? "未问到" : it.conclusion === "broken" ? "已击穿" : it.conclusion === "held" ? "守住" : "存疑";
        const pts = it.missed_points.map((p) => `  - 漏点：${p.q}`).join("\n");
        const sug = it.suggestion ? `  - 建议：${it.suggestion}` : "";
        return [`### [${tag}] ${it.target}（防线 ${it.defense}）`, it.text, pts, sug].filter(Boolean).join("\n");
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast("已复制完整 Markdown 报告到剪贴板", { tone: "ok" });
    } catch {
      toast("浏览器拦截了剪贴板写入，请允许权限后重试", { tone: "warn" });
    }
  };

  const toggleGap = async (g: Gap) => {
    const next = g.status === "done" ? "open" : "done";
    try {
      await api.patch(`/profiles/${id}/gaps/${g.id}`, { status: next });
      setGaps((gs) => gs.map((x) => (x.id === g.id ? { ...x, status: next } : x)));
    } catch (err) {
      toast(`状态更新失败：${(err as Error).message}`, { tone: "warn" });
    }
  };

  const submit = async () => {
    if (!answer.trim() || busy) return;
    const text = answer.trim(); setAnswer("");
    setMessages((m) => [...m, { role: "user", text }]);
    setBusy(true);
    setStreaming(false);
    setWaitingAi(true);
    try {
      await api.post(`/grill/sessions/${sidRef.current}/answer`, { answer: text });
    } catch (err) {
      setWaitingAi(false);
      toast(`提交失败：${(err as Error).message}`, { tone: "warn" });
    } finally { setBusy(false); }
  };

  const panel = (
    <>
      <div className="subcard p-4">
        <div className="flex justify-between text-sm font-semibold"><span>怀疑度</span><span className={suspicion > 70 ? "text-seal" : "text-accent"}>{suspicion}</span></div>
        <div className="track mt-2"><div className="bg-seal" style={{ width: `${suspicion}%` }} /></div>
        <div className="mt-3 max-h-44 space-y-1.5 overflow-auto">
          {osFeed.slice(-8).map((o, i) => <div key={i} className="rounded-lg bg-bg/80 px-2.5 py-1.5 text-xs text-muted">「{o.text}」</div>)}
          {osFeed.length === 0 && <p className="text-xs text-muted">{stage === "report" ? "结案报告不回放内心 OS，逐条结论见左侧报告。" : "开局后显示面试官内心 OS。"}</p>}
        </div>
      </div>
      <div className="subcard p-4">
        <div className="mb-1 text-sm font-semibold">条目防线</div>
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-held" />稳固</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-warn" />危险</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-seal" />击穿</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-line" />未问到</span>
        </div>
        {Object.entries(defense).map(([t, d]) => <DefenseBar key={t} d={d} />)}
        {Object.keys(defense).length === 0 && <p className="text-xs text-muted">开局后显示各条目防线。</p>}
      </div>
    </>
  );

  return (
    <div className={`card flex overflow-hidden ${stage === "config" ? "min-h-[calc(100dvh-9rem)] sm:min-h-[calc(100dvh-9.5rem)] lg:h-[calc(100dvh-6.8rem)]" : "h-[calc(100dvh-9rem)] sm:h-[calc(100dvh-9.5rem)] lg:h-[calc(100dvh-6.8rem)]"}`}>
      {/* 左会话栏（桌面） */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-line/50 bg-white/35 p-4 lg:flex">
        <div className="subcard p-3">
          <div className="label">当前档案</div>
          <div className="mt-1 truncate text-sm font-semibold tracking-tight">{profile?.name || id}</div>
          <div className="mt-0.5 truncate text-[11px] text-muted">{profile?.target_role || "未填目标岗位"}</div>
        </div>
        <div className="mt-4 label">难度档位</div>
        <div className="mt-2 space-y-1.5">
          {DIFFS.map((d) => (
            <button key={d.id} onClick={() => stage === "config" && setDifficulty(d.id)}
              className={`w-full rounded-xl border px-3 py-2 text-left transition ${difficulty === d.id ? "border-accent bg-accent/5" : "border-line/50 bg-surface hover:bg-bg"} ${stage !== "config" ? "opacity-60" : ""}`}>
              <div className={`text-sm font-medium ${difficulty === d.id ? "text-accent" : ""}`}>{d.label}</div>
              <div className="text-[11px] text-muted">{d.desc}</div>
            </button>
          ))}
        </div>
        <div className="mt-4 label">历史会话</div>
        <div className="mt-2 max-h-40 space-y-1 overflow-auto">
          {sessions.map((s) => (
            <div key={s.id} className="flex items-center gap-1 rounded-lg border border-line/50 bg-surface px-2 py-1.5">
              <button
                onClick={() => (s.status === "reported" ? openReport(s.id) : toast("这场还没结案", { tone: "warn" }))}
                className="min-w-0 flex-1 text-left"
              >
                <div className="truncate text-[11px] font-medium">
                  {DIFFS.find((d) => d.id === s.difficulty)?.label || s.difficulty} · {s.status === "reported" ? "已结案" : "进行中"}
                </div>
                <div className="truncate text-[10px] text-muted">
                  {new Date(s.created_at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                  {s.summary && <span className="ml-1.5 font-mono text-held">{s.summary.held}守</span>}
                  {s.summary && s.summary.broken > 0 && <span className="ml-1 font-mono text-seal">{s.summary.broken}击</span>}
                </div>
              </button>
              <button
                onClick={() => removeSession(s.id)}
                title="删除这场记录"
                className="shrink-0 rounded px-1 text-[11px] text-muted transition hover:bg-seal/10 hover:text-seal"
              >
                ✕
              </button>
            </div>
          ))}
          {sessions.length === 0 && <p className="text-[11px] text-muted">还没有拷打记录。</p>}
        </div>
        <div className={`${stage === "config" ? "mt-4" : "mt-auto pt-4"} space-y-2`}>
          <button onClick={loadLastReport} className="btn-ghost w-full text-xs">加载最近报告</button>
          {stage !== "config" && <button onClick={reset} className="btn-soft w-full text-xs">新开一局</button>}
          <div className="text-center text-[11px] text-muted">{stage === "play" ? `审讯中 · 怀疑度 ${suspicion}` : stage === "report" ? "已结案" : "待开局"}</div>
        </div>
      </aside>

      {/* 中间对话 */}
      <section aria-label="拷打对话与报告区" className="flex min-w-0 flex-1 flex-col bg-white/50">
        <div className="flex items-center justify-between gap-2 border-b border-line/50 px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <h1 className="shrink-0 text-sm font-semibold tracking-tight">简历拷打室</h1>
            {stage === "play" && <span className="shrink-0 rounded-full bg-bg px-2 py-0.5 text-[11px] text-muted">第 {messages.filter((m) => m.role === "interviewer").length} 轮</span>}
            <span className="hidden min-w-0 truncate text-[11px] text-muted xl:inline">{profile?.name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            <button onClick={() => setVoiceOn((v) => !v)} className="flex items-center gap-1.5 text-xs text-muted" aria-pressed={voiceOn}>
              <span className="hidden sm:inline">语音朗读</span>
              <span className="switch" data-on={voiceOn}><span /></span>
            </button>
            <button onClick={() => setMobilePanel(true)} className="text-xs font-medium text-accent lg:hidden">
              {stage === "config" ? `历史${sessions.length ? `（${sessions.length}）` : ""}` : `防线 ${suspicion > 0 ? suspicion : ""}`}
            </button>
            {stage !== "config" && (
              <button onClick={() => setShowPanel((v) => !v)} className="hidden text-xs font-medium text-accent hover:underline lg:inline">{showPanel ? "收起防线 »" : "« 展开防线"}</button>
            )}
            {stage === "play" && <button onClick={abandon} className="btn-ghost px-2.5 py-1 text-[11px]">放弃本局</button>}
            {stage !== "config" && <button onClick={reset} className="btn-ghost px-2.5 py-1 text-[11px] lg:hidden">新局</button>}
          </div>
        </div>

        {stage === "config" && (
          <div className="flex flex-1 items-center justify-center overflow-auto p-4 sm:p-8">
            <div className="rise grid w-full max-w-3xl gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-10">
              <div className="text-center lg:text-left">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-seal/10 lg:mx-0">
                  <svg viewBox="0 0 24 24" className="h-6 w-6 text-seal" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.5" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
                  </svg>
                </div>
                <h2 className="mt-4 text-2xl font-semibold tracking-tight">你的简历，AI 来审。</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">选择难度开始。AI 面试官逐条拷问简历，答不上来的就是真实面试会被打穿的洞。</p>
                {focusQ && (
                  <div className="mx-auto mt-3 flex max-w-sm items-start gap-2 rounded-xl border border-info/30 bg-info/5 px-3 py-2 text-left lg:mx-0">
                    <span className="mt-0.5 shrink-0 text-[10px] font-semibold text-info">定向考点</span>
                    <span className="min-w-0 flex-1 text-[12px] leading-snug">
                      {focusQ}
                      {focusCompany && <span className="text-muted"> · 来自 {focusCompany} 的复盘</span>}
                    </span>
                    <button onClick={() => setFocusQ("")} className="shrink-0 px-1 text-muted transition hover:text-seal" title="本次不拷打这题">×</button>
                  </div>
                )}
                {jds.length > 0 && (
                  <label className="mx-auto mt-3 block max-w-sm text-left lg:mx-0">
                    <span className="label">目标 JD 加权（可选）</span>
                    <select value={jdId} onChange={(e) => setJdId(e.target.value)} className="input mt-1 text-xs">
                      <option value="">通用简历拷打（不限岗位）</option>
                      {jds.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.structured.company ? `${j.structured.company} · ` : ""}{j.structured.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="mt-4 grid grid-cols-3 gap-1.5 lg:hidden">
                  {DIFFS.map((d) => (
                    <button key={d.id} onClick={() => setDifficulty(d.id)}
                      className={`seg-item justify-center border ${difficulty === d.id ? "border-accent bg-accent/5 font-medium text-accent" : "border-line/60 bg-surface"}`}>
                      {d.label}
                    </button>
                  ))}
                </div>
                <button onClick={start} disabled={busy} className="btn-primary mt-5 w-full bg-seal py-2.5 hover:bg-seal/90 lg:w-auto lg:px-8">
                  {busy ? "备课中（生成考点）…" : `开始拷打（${DIFFS.find((d) => d.id === difficulty)?.label}）`}
                </button>
                <button onClick={loadLastReport} className="btn-ghost mt-2 w-full text-xs lg:hidden">加载最近报告</button>
              </div>

              <div className="subcard p-4 text-left sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">拷打机制</span>
                  <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted">Mechanics</span>
                </div>
                <ul className="mt-3 space-y-2">
                  {[
                    ["逐条拷打", "技能与项目条目逐个过，防线实时掉血"],
                    ["内心 OS", "面试官怀疑度与心理活动全程可见"],
                    ["结案补课", "击穿项一键回写简历 + 精选补课清单"],
                  ].map(([t, d]) => (
                    <li key={t} className="flex items-start gap-2">
                      <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-seal/60" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium">{t}</div>
                        <div className="mt-0.5 text-[11px] leading-relaxed text-muted">{d}</div>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 border-t border-line/50 pt-2.5 text-[11px] leading-relaxed text-muted">动态追问：答得扎实才放行，答得虚会顺着弱点继续深挖；整局答完自动生成结案报告。</p>
              </div>
            </div>
          </div>
        )}

        {stage === "report" && report && (
          <div className="flex-1 overflow-auto p-4 sm:p-6">
            <div className="mx-auto max-w-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold tracking-tight">拷打结案报告</h2>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted">{report.turns} 轮 · 怀疑度 {report.suspicion}</span>
                  <button type="button" onClick={copyReport} className="btn-ghost px-2.5 py-1 text-[11px]">复制报告</button>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
                <div className="subcard p-3 text-center sm:p-4"><div className="text-2xl font-semibold text-held">{report.summary.held}</div><div className="mt-1 text-xs text-muted">守住</div></div>
                <div className="subcard p-3 text-center sm:p-4"><div className="text-2xl font-semibold text-seal">{report.summary.broken}</div><div className="mt-1 text-xs text-muted">击穿</div></div>
                <div className="subcard p-3 text-center sm:p-4"><div className="text-2xl font-semibold text-warn">{report.items.filter((i) => i.coverage > 0 && i.conclusion === "doubt").length}</div><div className="mt-1 text-xs text-muted">存疑</div></div>
                <div className="subcard p-3 text-center sm:p-4"><div className="text-2xl font-semibold text-muted">{report.items.filter((i) => i.coverage === 0 && i.conclusion === "doubt").length}</div><div className="mt-1 text-xs text-muted">未问到</div></div>
              </div>
              {(() => {
                const brokenTargets = report.items.filter((i) => i.conclusion === "broken" && i.target !== "focus-custom").map((i) => i.target);
                const pendingTargets = brokenTargets.filter((t) => !applied[t]);
                if (!brokenTargets.length) return null;
                return (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-seal/20 bg-seal/[0.04] px-4 py-3">
                    <div className="min-w-0 text-xs">
                      <span className="font-semibold text-ink">击穿处理进度：{brokenTargets.length - pendingTargets.length} / {brokenTargets.length} 条已回写</span>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {pendingTargets.length > 0
                          ? "先把击穿条目降级写实，再去成长档案按缺口补课。"
                          : "击穿条目已全部回写，下一步去成长档案补课并回来复测。"}
                      </p>
                    </div>
                    {pendingTargets.length > 1 ? (
                      <button type="button" onClick={() => applyAllBroken(pendingTargets)} disabled={batchApplying} className="btn-primary shrink-0 text-xs">
                        {batchApplying ? "批量回写中…" : `一键采纳全部降级（${pendingTargets.length}）`}
                      </button>
                    ) : pendingTargets.length === 0 ? (
                      <Link to={`/p/${id}/growth`} className="btn-soft shrink-0 text-xs">去成长档案补课 →</Link>
                    ) : null}
                  </div>
                );
              })()}
              <div className="mt-4 space-y-3">
                {report.items.map((it) => (
                  <div key={it.target} className="subcard p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="id-badge">{it.target}</span>
                      <span className={`seal-stamp ${it.conclusion === "doubt" && it.coverage === 0 ? "bg-bg text-muted" : it.conclusion === "held" ? "held" : it.conclusion === "doubt" ? "doubt" : "broken"}`}>
                        {it.conclusion === "doubt" && it.coverage === 0 ? "未问到" : it.conclusion === "broken" ? "已击穿" : it.conclusion === "held" ? "守住" : "存疑"}
                      </span>
                      <span className="ml-auto text-[11px] text-muted">
                        {it.conclusion === "doubt" && it.coverage === 0 ? "本局未追问 · 不计入防线" : `防线 ${it.defense} · 覆盖 ${Math.round(it.coverage * 100)}%`}
                      </span>
                    </div>
                    <p className="mt-2 text-sm">{it.text}</p>
                    {it.missed_points.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-xs text-seal">{it.missed_points.map((p) => <li key={p.id}>· {p.id} {p.q}</li>)}</ul>
                    )}
                    {it.suggestion && <p className="mt-2 text-xs text-accent">{it.suggestion}</p>}
                    {it.conclusion === "broken" && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {it.target === "focus-custom" ? (
                          <Link to={`/p/${id}/resume`} className="btn-soft text-xs">去简历工坊补充并量化这段描述 →</Link>
                        ) : applied[it.target] ? (
                          <span className="text-[11px] font-medium text-held">{applied[it.target]}（已回写简历）</span>
                        ) : (
                          <>
                            <button onClick={() => apply(it.target, "downgrade")} className="btn-soft text-xs">一键采纳降级</button>
                            <button onClick={() => apply(it.target, "delete")} className="btn-danger text-xs">删除该条</button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {gaps.length > 0 && (
                <div className="mt-8">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold tracking-tight">补课清单</h3>
                    <button onClick={reset} className="btn-primary text-xs">再拷打验证 →</button>
                  </div>
                  <p className="mt-1 text-xs text-muted">缺口 → 精选资源 → 预计学时。B站中文精品课优先，库外缺口只给搜索关键词，不编造链接。</p>
                  <div className="mt-3 space-y-3">
                    {gaps.map((g) => (
                      <div key={g.id} className={`subcard p-4 ${g.status === "done" ? "opacity-60" : ""}`}>
                        <div className="flex flex-wrap items-center gap-2">
                          <input type="checkbox" checked={g.status === "done"} onChange={() => toggleGap(g)} className="h-4 w-4 accent-held" aria-label={`标记 ${g.target} 补课完成`} />
                          <span className="id-badge">{g.target}</span>
                          <span className="text-[11px] text-muted">{g.tags.join(" / ")}</span>
                          <span className="ml-auto text-[11px] font-medium text-accent">预计 {g.est_hours}h</span>
                        </div>
                        <p className="mt-1.5 text-xs text-muted">{g.text}</p>
                        {g.resources.length > 0 ? (
                          <ul className="mt-2 space-y-2">
                            {g.resources.map((r) => <li key={r.id}><ResourceLink r={r} /></li>)}
                          </ul>
                        ) : (
                          <p className="mt-2 text-xs text-muted">库外缺口，搜索关键词：{g.search_keywords.join("、")}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-6 flex flex-wrap gap-2 border-t border-line/50 pt-4">
                <Link to={`/p/${id}/growth`} className="btn-soft text-xs">去成长档案看落差 →</Link>
                <Link to={`/p/${id}/resume`} className="btn-ghost text-xs">回简历工坊修改</Link>
                <button onClick={reset} className="btn-ghost ml-auto text-xs">再拷打一局</button>
              </div>
            </div>
          </div>
        )}

        {stage === "play" && (
          <>
            <div className="flex-1 space-y-4 overflow-auto px-3 py-4 sm:px-6 sm:py-5">
              {messages.map((m, i) => (
                <div key={i} className={`flex items-end gap-2 ${m.role === "user" ? "justify-end" : ""}`}>
                  {m.role === "interviewer" && (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-seal/10">
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-seal" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.5" />
                      </svg>
                    </span>
                  )}
                  <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[80%] sm:px-4 ${m.role === "user" ? "bg-accent text-white" : "bg-bg/90 text-ink"}`}>
                    {m.role === "interviewer" && <div className="mb-1 text-[10px] font-medium text-seal">面试官</div>}
                    {m.text}
                    {streaming && m.role === "interviewer" && i === messages.length - 1 && <span className="ml-0.5 inline-block animate-pulse">▌</span>}
                  </div>
                  {m.role === "user" && <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-white">我</span>}
                </div>
              ))}
              {waitingAi && !streaming && (
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-seal/70" />
                  面试官正在评估上一轮回答并准备下一问…
                </div>
              )}
              <div ref={bottomRef} />
            </div>
            <div className="border-t border-line/50 p-2.5 sm:p-3">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 px-1 text-[10.5px] text-muted">
                <span>答题加分维度：</span>
                {["具体数值与评测口径", "压测/异常兜底方案", "为什么选它而非替代品"].map((tip) => (
                  <button
                    key={tip}
                    type="button"
                    onClick={() => setAnswer((prev) => (prev ? `${prev}（补充${tip}：）` : `关于${tip}：`))}
                    className="rounded-full border border-line/60 bg-bg px-2 py-0.5 transition hover:border-accent/40 hover:text-accent"
                  >
                    + {tip}
                  </button>
                ))}
              </div>
              <div className="flex items-end gap-2 rounded-2xl border border-line/60 bg-bg p-2 transition focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
                <textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
                  placeholder="作答…（Enter 提交）答得具体、有量化口径才能守住防线。"
                  className="max-h-40 flex-1 resize-none bg-transparent px-2 text-sm outline-none" />
                <button onClick={submit} disabled={busy || !answer.trim()} className="btn-primary shrink-0">发送</button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* 右防线面板（桌面） */}
      {showPanel && stage !== "config" && (
        <aside className="hidden w-72 shrink-0 space-y-4 overflow-auto border-l border-line/50 bg-white/35 p-4 lg:block">
          {panel}
        </aside>
      )}

      {/* 防线 / 历史抽屉（移动） */}
      {mobilePanel && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <div className="fade-in absolute inset-0 bg-ink/25 backdrop-blur-[2px]" onClick={() => setMobilePanel(false)} />
          <aside ref={drawerRef} role="dialog" aria-modal="true" aria-label={stage === "config" ? "配置与历史记录" : "防线与内心 OS"} tabIndex={-1}
            className="sheet-in absolute inset-y-0 right-0 flex w-[min(21rem,90vw)] flex-col gap-4 overflow-auto border-l border-line/50 bg-bg p-4 pt-16 outline-none">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">{stage === "config" ? "配置与历史记录" : "防线与内心 OS"}</span>
              <button onClick={() => setMobilePanel(false)} className="btn-ghost px-2.5 py-1 text-xs">关闭</button>
            </div>
            {stage !== "config" && panel}
            {stage === "config" && (
              <>
                <div className="subcard space-y-2 p-4">
                  <div className="label">难度档位</div>
                  {DIFFS.map((d) => (
                    <button key={d.id} onClick={() => setDifficulty(d.id)}
                      className={`w-full rounded-xl border px-3 py-2 text-left text-sm transition ${difficulty === d.id ? "border-accent bg-accent/5 font-medium text-accent" : "border-line/50 bg-white"}`}>
                      {d.label}<span className="ml-1 text-[11px] font-normal text-muted">{d.desc}</span>
                    </button>
                  ))}
                </div>
                <div className="subcard space-y-2 p-4">
                  <div className="label">历史会话（{sessions.length}）</div>
                  {sessions.length === 0 ? (
                    <p className="text-[11px] text-muted">还没有拷打记录。</p>
                  ) : (
                    <div className="max-h-56 space-y-1.5 overflow-auto">
                      {sessions.map((s) => (
                        <div key={s.id} className="flex items-center gap-1 rounded-lg border border-line/50 bg-white px-2.5 py-1.5">
                          <button
                            onClick={() => (s.status === "reported" ? openReport(s.id) : toast("这场还没结案", { tone: "warn" }))}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate text-[11px] font-medium">
                              {DIFFS.find((d) => d.id === s.difficulty)?.label || s.difficulty} · {s.status === "reported" ? "已结案" : "进行中"}
                            </div>
                            <div className="truncate text-[10px] text-muted">
                              {new Date(s.created_at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                              {s.summary && <span className="ml-1.5 font-mono text-held">{s.summary.held}守</span>}
                              {s.summary && s.summary.broken > 0 && <span className="ml-1 font-mono text-seal">{s.summary.broken}击</span>}
                            </div>
                          </button>
                          <button onClick={() => removeSession(s.id)} aria-label="删除这场记录"
                            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-seal/10 hover:text-seal">✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
            <button onClick={loadLastReport} className="btn-ghost w-full text-xs">加载最近报告</button>
          </aside>
        </div>
      )}
    </div>
  );
}