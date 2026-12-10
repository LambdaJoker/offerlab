import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import ResourceLink from "../components/ResourceLink";
import { api } from "../lib/api";
import { ask, toast } from "../store/ui";

interface Res { id: string; title: string; url: string; quality_tier: string; est_hours: number }
interface Item {
  id: string; question: string; answer: string; company: string; status: string;
  tags: string[]; resources: Res[]; est_hours: number; search_keywords: string[]; created_at: string;
}

export default function DebriefPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const [items, setItems] = useState<Item[]>([]);
  const [question, setQuestion] = useState(() => search.get("q") || "");
  const [answer, setAnswer] = useState(() => search.get("a") || search.get("answer") || "");
  const [company, setCompany] = useState(() => search.get("company") || "");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setItems(await api.get<Item[]>(`/profiles/${id}/debrief`));
    } catch (err) {
      toast(`复盘记录读取失败：${(err as Error).message}`, { tone: "warn" });
    }
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    setQuestion(search.get("q") || "");
    setAnswer(search.get("a") || search.get("answer") || "");
    setCompany(search.get("company") || "");
  }, [id, search]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    try {
      await api.post(`/profiles/${id}/debrief`, { question: question.trim(), answer: answer.trim(), company: company.trim() });
      setQuestion(""); setAnswer(""); setCompany("");
      await load();
      toast("已记录，补课资源已从精选库匹配", { tone: "ok" });
    } catch (err) {
      toast(`记录失败：${(err as Error).message}`, { tone: "warn" });
    } finally { setBusy(false); }
  };

  const toggle = async (it: Item) => {
    const next = it.status === "done" ? "open" : "done";
    setItems((xs) => xs.map((x) => (x.id === it.id ? { ...x, status: next } : x)));
    try {
      await api.patch(`/profiles/${id}/debrief/${it.id}`, { status: next });
    } catch (err) {
      setItems((xs) => xs.map((x) => (x.id === it.id ? it : x)));
      toast(`更新失败：${(err as Error).message}`, { tone: "warn" });
    }
  };
  const remove = async (it: Item) => {
    const ok = await ask({
      title: "删除这条复盘？",
      body: `「${it.question}」及其匹配到的补课资源会一并移除。删除后 7 秒内可撤销。`,
      confirmLabel: "删除",
      danger: true,
    });
    if (!ok) return;
    setItems((xs) => xs.filter((x) => x.id !== it.id));
    try {
      await api.del(`/profiles/${id}/debrief/${it.id}`);
      toast("已删除复盘记录", {
        tone: "warn",
        undo: async () => {
          try {
            await api.post(`/profiles/${id}/debrief`, { question: it.question, answer: it.answer, company: it.company });
            await load();
            toast("已撤销删除", { tone: "ok" });
          } catch (err) {
            toast(`撤销失败：${(err as Error).message}`, { tone: "warn" });
          }
        },
      });
    } catch (err) {
      await load();
      toast(`删除失败：${(err as Error).message}`, { tone: "warn" });
    }
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-ink">面试复盘</h1>
        <p className="mt-1 text-sm text-muted">录入真实面试答不上的题 → 自动匹配精选库定向补课。库外缺口只给搜索关键词，不编造链接。</p>
      </header>

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <div className="space-y-4">
          <form onSubmit={add} className="card space-y-3 p-5">
            <label className="block">
              <span className="label">被问倒的题</span>
              <textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)}
                placeholder="如：RAG 的 rerank 怎么做？embedding 怎么选？"
                className="input mt-1 resize-none" />
            </label>
            <div className="flex flex-wrap gap-2">
              <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="公司（可选）" className="input min-w-0 flex-1 sm:w-40 sm:flex-none" />
              <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="你当时的回答（可选，用于更准匹配）" className="input min-w-0 flex-1" />
              <button type="submit" disabled={busy || !question.trim()} className="btn-primary w-full sm:w-auto">{busy ? "匹配中…" : "+ 记录并补课"}</button>
            </div>
          </form>

          <div className="space-y-3">
            {items.length === 0 && (
              <div className="card flex flex-col items-center border-dashed px-6 py-10 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg">
                  <svg viewBox="0 0 24 24" className="h-5 w-5 text-muted" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 6h16M4 12h10M4 18h7" />
                  </svg>
                </span>
                <p className="mt-3 text-sm font-medium">还没有复盘记录</p>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted">面试被问倒了？把原题记下来，这里会自动挂上精选补课资源，勾掉学完的缺口就归零。</p>
              </div>
            )}
            {items.map((it) => (
              <div key={it.id} className={`card p-4 ${it.status === "done" ? "opacity-60" : ""}`}>
                <div className="flex items-start gap-3">
                  <input type="checkbox" checked={it.status === "done"} onChange={() => toggle(it)} aria-label={`标记「${it.question}」完成`} className="mt-1 h-4 w-4 accent-held" />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-semibold ${it.status === "done" ? "line-through" : ""}`}>{it.question}</span>
                      {it.company && <span className="tag">{it.company}</span>}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-muted">
                      {it.tags.map((t) => <span key={t} className="tag">{t}</span>)}
                      <span className="ml-1 font-medium text-accent">预计 {it.est_hours}h</span>
                    </div>
                    {it.answer && <p className="mt-1.5 text-xs text-muted">当时回答：{it.answer}</p>}
                    <div className="mt-2 space-y-2">
                      {it.resources.map((r) => <ResourceLink key={r.id} r={r} />)}
                      {it.resources.length === 0 && it.search_keywords.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span>库外缺口，搜索关键词：{it.search_keywords.join(" / ")}</span>
                          <button
                            type="button"
                            onClick={() => navigate(`/p/${id}/growth?discover=${encodeURIComponent(it.search_keywords.slice(0, 2).join(" "))}`)}
                            className="font-medium text-accent hover:underline"
                          >
                            去自动找课验真 ›
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <button onClick={() => {
                      const p = new URLSearchParams({ focus: it.question });
                      if (it.company) p.set("company", it.company);
                      navigate(`/p/${id}/grill?${p.toString()}`);
                    }} className="btn-soft whitespace-nowrap text-[11px]">拿这题再练</button>
                    <button onClick={() => remove(it)} className="btn-danger text-[11px]">删除</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <aside className="card space-y-4 p-4 lg:sticky lg:top-20">
          <div>
            <div className="text-sm font-semibold">怎么用</div>
            <ol className="mt-2 space-y-2">
              {[
                ["记原题", "把面试官的原话敲进去，越具体匹配越准"],
                ["挂资源", "自动匹配精选库课程与文档，B站中文优先"],
                ["勾完成", "学完打勾，标记这道面试真题已完成"],
                ["再练一遍", "点「拿这题再练」，进拷打室把它设为定向考点复测"],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/10 font-mono text-[10px] font-semibold text-accent">{i + 1}</span>
                  <div className="min-w-0">
                    <div className="text-xs font-medium">{t}</div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-muted">{d}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="border-t border-line/50 pt-3">
            <div className="label">示例问题 · 点一下填入</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {["RAG 的 rerank 怎么做？", "Embedding 模型怎么选？", "LangGraph 和 LangChain 的区别？", "如何评估检索效果？"].map((q) => (
                <button key={q} type="button" onClick={() => setQuestion(q)}
                  className="rounded-full border border-line/60 bg-bg px-2.5 py-1 text-[11px] text-muted transition hover:border-accent/40 hover:text-accent">
                  {q}
                </button>
              ))}
            </div>
          </div>
          <p className="border-t border-line/50 pt-3 text-[11px] leading-relaxed text-muted">精选库外的缺口只给搜索关键词，不编造链接。</p>
        </aside>
      </div>
    </div>
  );
}