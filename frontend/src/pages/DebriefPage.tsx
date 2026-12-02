import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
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
  const [items, setItems] = useState<Item[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [company, setCompany] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => setItems(await api.get<Item[]>(`/profiles/${id}/debrief`));
  useEffect(() => { load(); }, [id]);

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
    await api.patch(`/profiles/${id}/debrief/${it.id}`, { status: it.status === "done" ? "open" : "done" });
    await load();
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
    await api.del(`/profiles/${id}/debrief/${it.id}`);
    toast("已删除复盘记录", {
      tone: "warn",
      undo: async () => {
        await api.post(`/profiles/${id}/debrief`, { question: it.question, answer: it.answer, company: it.company });
        await load();
        toast("已撤销删除", { tone: "ok" });
      },
    });
  };

  return (
    <div className="mx-auto max-w-3xl">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">面试复盘</h2>
        <p className="mt-1 text-sm text-muted">录入真实面试答不上的题 → 自动匹配精选库定向补课。库外缺口只给搜索关键词，不编造链接。</p>
      </header>

      <form onSubmit={add} className="card mt-5 space-y-3 p-5">
        <textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)}
          placeholder="被问倒的题，如：RAG 的 rerank 怎么做？embedding 怎么选？"
          className="input resize-none" />
        <div className="flex flex-wrap gap-2">
          <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="公司（可选）" className="input w-40" />
          <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="你当时的回答（可选，用于更准匹配）" className="input min-w-48 flex-1" />
          <button type="submit" disabled={busy || !question.trim()} className="btn-primary">{busy ? "匹配中…" : "+ 记录并补课"}</button>
        </div>
      </form>

      <div className="mt-5 space-y-3">
        {items.length === 0 && <p className="text-sm text-muted">还没有复盘记录。面试被问倒了？记下来，定向补。</p>}
        {items.map((it) => (
          <div key={it.id} className={`card p-4 ${it.status === "done" ? "opacity-60" : ""}`}>
            <div className="flex items-start gap-3">
              <input type="checkbox" checked={it.status === "done"} onChange={() => toggle(it)} className="mt-1 h-4 w-4 accent-held" />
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
                    <p className="text-xs text-muted">库外缺口，搜索关键词：{it.search_keywords.join(" / ")}</p>
                  )}
                </div>
              </div>
              <button onClick={() => remove(it)} className="btn-danger text-xs">删除</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}