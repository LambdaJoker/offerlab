import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../lib/api";
import { toast } from "../store/ui";

interface Round { name: string; date: string; status: string; note: string }
interface Track {
  id: string; company: string; role: string; channel: string; applied_at: string;
  rounds: Round[]; result: string; note: string; updated_at: string;
}
interface View { name: string; q: string; result: string; sort: string; order: string }

const ROUND_COLS = ["笔试", "一面", "二面", "三面", "HR面"];
const ROUND_PRESETS = [...ROUND_COLS, "加面", "交叉面", "总监面"];
const RESULTS = [
  { id: "ongoing", label: "进行中", cls: "bg-accent/10 text-accent" },
  { id: "offer", label: "Offer", cls: "bg-held/10 text-held" },
  { id: "rejected", label: "挂了", cls: "bg-seal/10 text-seal" },
  { id: "withdrawn", label: "已放弃", cls: "bg-ink/5 text-muted" },
];
const RSTATUS = [
  { id: "scheduled", label: "已约", dot: "bg-info", cls: "text-info" },
  { id: "pending", label: "等反馈", dot: "bg-warn", cls: "text-warn" },
  { id: "passed", label: "通过", dot: "bg-held", cls: "text-held" },
  { id: "failed", label: "挂了", dot: "bg-seal", cls: "text-seal" },
];
const SORTS = [
  { id: "applied_at", label: "投递时间" },
  { id: "updated_at", label: "最近更新" },
  { id: "rounds", label: "轮数" },
  { id: "company", label: "公司" },
];
const CHANNELS = ["官网投递", "Boss 直聘", "实习僧", "牛客内推", "拉勾", "猎聘", "内推", "其他"];

const rmeta = (s: string) => RSTATUS.find((x) => x.id === s) || RSTATUS[0];
const resmeta = (s: string) => RESULTS.find((x) => x.id === s) || RESULTS[0];
const d10 = (iso: string) => (iso || "").slice(0, 10);
const md = (d: string) => (d || "").slice(5, 10);
const emptyTrack = (): Track => ({
  id: "", company: "", role: "", channel: "官网投递", applied_at: new Date().toISOString().slice(0, 10),
  rounds: [], result: "ongoing", note: "", updated_at: "",
});

export default function TrackerPage() {
  const { id } = useParams();
  const [rows, setRows] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [result, setResult] = useState("");
  const [sort, setSort] = useState("applied_at");
  const [order, setOrder] = useState("desc");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Track | null>(null);
  const [focusRound, setFocusRound] = useState(-1);
  const [saving, setSaving] = useState(false);
  const [views, setViews] = useState<View[]>([]);

  const viewKey = `offerlab-tracks-views-${id}`;
  useEffect(() => {
    try { setViews(JSON.parse(localStorage.getItem(viewKey) || "[]")); } catch { setViews([]); }
  }, [viewKey]);
  const persistViews = (v: View[]) => { setViews(v); localStorage.setItem(viewKey, JSON.stringify(v)); };

  const load = async () => {
    setLoading(true);
    try {
      setRows(await api.get<Track[]>(`/profiles/${id}/tracks?sort=${sort}&order=${order}`));
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); setSel(new Set()); }, [id, sort, order]);

  const showToast = (msg: string, undo?: () => void) =>
    toast(msg, { tone: undo ? "warn" : /失败|不能为空/.test(msg) ? "warn" : "ok", undo });

  const filtered = useMemo(() => {
    let out = rows;
    if (result) out = out.filter((r) => r.result === result);
    if (q.trim()) {
      const ql = q.trim().toLowerCase();
      out = out.filter((r) => `${r.company} ${r.role} ${r.channel} ${r.note}`.toLowerCase().includes(ql));
    }
    return out;
  }, [rows, result, q]);

  const cols = useMemo(() => {
    const extra = new Set<string>();
    rows.forEach((r) => r.rounds.forEach((x) => { if (!ROUND_COLS.includes(x.name)) extra.add(x.name); }));
    return [...ROUND_COLS, ...[...extra].sort()];
  }, [rows]);

  const stats = useMemo(() => ({
    total: rows.length,
    ongoing: rows.filter((r) => r.result === "ongoing").length,
    offer: rows.filter((r) => r.result === "offer").length,
    rejected: rows.filter((r) => r.result === "rejected").length,
    withdrawn: rows.filter((r) => r.result === "withdrawn").length,
    rounds: rows.reduce((n, r) => n + r.rounds.length, 0),
  }), [rows]);

  const roundOf = (t: Track, name: string) => t.rounds.find((r) => r.name === name);

  const saveDraft = async () => {
    if (!draft || !draft.company.trim()) { showToast("公司名不能为空"); return; }
    setSaving(true);
    const body = {
      company: draft.company.trim(), role: draft.role, channel: draft.channel,
      applied_at: draft.applied_at, rounds: draft.rounds, result: draft.result, note: draft.note,
    };
    const isNew = !draft.id;
    const optimistic: Track = { ...draft, id: draft.id || `tmp-${Date.now()}`, updated_at: new Date().toISOString() };
    setRows((rs) => (isNew ? [optimistic, ...rs] : rs.map((r) => (r.id === draft.id ? optimistic : r))));
    setDraft(null);
    try {
      const saved = isNew
        ? await api.post<Track>(`/profiles/${id}/tracks`, body)
        : await api.patch<Track>(`/profiles/${id}/tracks/${draft.id}`, body);
      setRows((rs) => rs.map((r) => (r.id === optimistic.id ? saved : r)));
      showToast(isNew ? `已记录 ${saved.company}` : `已更新 ${saved.company}`);
    } catch (e) {
      setRows((rs) => (isNew ? rs.filter((r) => r.id !== optimistic.id) : rs.map((r) => (r.id === draft.id ? draft : r))));
      showToast(`保存失败：${(e as Error).message}`);
    } finally { setSaving(false); }
  };

  const removeTracks = async (ids: string[]) => {
    const removed = rows.filter((r) => ids.includes(r.id));
    if (!removed.length) return;
    setRows((rs) => rs.filter((r) => !ids.includes(r.id)));
    setSel(new Set());
    setDraft(null);
    try {
      await Promise.all(ids.map((tid) => api.del(`/profiles/${id}/tracks/${tid}`)));
      showToast(`已删除 ${removed.length} 条记录`, async () => {
        const restored = await Promise.all(removed.map((r) => api.post<Track>(`/profiles/${id}/tracks`, {
          company: r.company, role: r.role, channel: r.channel, applied_at: d10(r.applied_at),
          rounds: r.rounds, result: r.result, note: r.note,
        })));
        setRows((rs) => [...restored, ...rs]);
        showToast("已撤销删除");
      });
    } catch (e) {
      setRows((rs) => [...removed, ...rs]);
      showToast(`删除失败：${(e as Error).message}`);
    }
  };

  const bulkResult = async (value: string) => {
    const ids = [...sel];
    const before = rows.filter((r) => ids.includes(r.id)).map((r) => ({ id: r.id, result: r.result }));
    setRows((rs) => rs.map((r) => (ids.includes(r.id) ? { ...r, result: value } : r)));
    setSel(new Set());
    try {
      await Promise.all(ids.map((tid) => api.patch(`/profiles/${id}/tracks/${tid}`, { result: value })));
      showToast(`已将 ${ids.length} 条标记为「${resmeta(value).label}」`, async () => {
        await Promise.all(before.map((b) => api.patch(`/profiles/${id}/tracks/${b.id}`, { result: b.result })));
        setRows((rs) => rs.map((r) => { const b = before.find((x) => x.id === r.id); return b ? { ...r, result: b.result } : r; }));
        showToast("已撤销批量标记");
      });
    } catch (e) {
      setRows((rs) => rs.map((r) => { const b = before.find((x) => x.id === r.id); return b ? { ...r, result: b.result } : r; }));
      showToast(`批量更新失败：${(e as Error).message}`);
    }
  };

  const exportCsv = () => {
    const head = ["公司", "岗位", "渠道", "投递日期", ...cols, "结果", "备注"];
    const lines = filtered.map((r) => [
      r.company, r.role, r.channel, d10(r.applied_at),
      ...cols.map((c) => { const x = roundOf(r, c); return x ? `${x.date} ${rmeta(x.status).label}${x.note ? ` (${x.note})` : ""}` : ""; }),
      resmeta(r.result).label, r.note.replace(/\n/g, " "),
    ]);
    const csv = [head, ...lines].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `面试台账-${id}.csv`; a.click();
    URL.revokeObjectURL(url);
    showToast(`已导出 ${filtered.length} 条 CSV`);
  };

  const saveView = () => {
    const name = window.prompt("视图名称", `${resmeta(result || "ongoing").label || "全部"} · ${SORTS.find((s) => s.id === sort)?.label}`);
    if (!name) return;
    persistViews([...views.filter((v) => v.name !== name), { name, q, result, sort, order }]);
    showToast(`视图「${name}」已保存`);
  };
  const applyView = (v: View) => { setQ(v.q); setResult(v.result); setSort(v.sort); setOrder(v.order); };

  const toggleSel = (tid: string) => setSel((s) => { const n = new Set(s); n.has(tid) ? n.delete(tid) : n.add(tid); return n; });
  const allChecked = filtered.length > 0 && filtered.every((r) => sel.has(r.id));

  const setRound = (i: number, patch: Partial<Round>) =>
    setDraft((d) => d && { ...d, rounds: d.rounds.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const addRound = () => setDraft((d) => {
    if (!d) return d;
    const used = new Set(d.rounds.map((r) => r.name));
    const name = ROUND_PRESETS.find((p) => !used.has(p)) || `第${d.rounds.length + 1}轮`;
    return { ...d, rounds: [...d.rounds, { name, date: new Date().toISOString().slice(0, 10), status: "scheduled", note: "" }] };
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">面试台账</h2>
          <p className="mt-1 text-sm text-muted">以时间为序，一家公司一行：投了哪家、走到第几面、每轮结果与备注，一眼看全。</p>
        </div>
        <div className="flex gap-2">
          <button onClick={exportCsv} className="btn-ghost text-xs">导出 CSV</button>
          <button onClick={() => { setDraft(emptyTrack()); setFocusRound(-1); }} className="btn-primary text-xs">+ 新增记录</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "投递", value: stats.total, filter: "", cls: "text-ink" },
          { label: "进行中", value: stats.ongoing, filter: "ongoing", cls: "text-accent" },
          { label: "Offer", value: stats.offer, filter: "offer", cls: "text-held" },
          { label: "挂了", value: stats.rejected, filter: "rejected", cls: "text-seal" },
          { label: "已放弃", value: stats.withdrawn, filter: "withdrawn", cls: "text-muted" },
          { label: "累计轮次", value: stats.rounds, filter: "", cls: "text-grape" },
        ].map((s) => (
          <button key={s.label} onClick={() => setResult(s.filter)}
            className={`card card-hover p-3 text-left ${result === s.filter && s.filter ? "ring-2 ring-accent" : ""}`}>
            <div className="text-[11px] text-muted">{s.label}</div>
            <div className={`mt-0.5 text-2xl font-semibold ${s.cls}`}>{s.value}</div>
          </button>
        ))}
      </div>

      <div className="card flex flex-wrap items-center gap-2 p-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索公司 / 岗位 / 渠道 / 备注…"
          className="input max-w-64 flex-1" />
        <div className="seg">
          {SORTS.map((s) => (
            <button key={s.id} onClick={() => setSort(s.id)} className={`seg-item ${sort === s.id ? "active" : ""}`}>{s.label}</button>
          ))}
        </div>
        <button onClick={() => setOrder((o) => (o === "desc" ? "asc" : "desc"))} className="btn-ghost px-3 text-xs" title="切换升/降序">
          {order === "desc" ? "↓ 新→旧" : "↑ 旧→新"}
        </button>
        <button onClick={saveView} className="btn-soft text-xs">保存视图</button>
        {views.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {views.map((v) => (
              <span key={v.name} className="inline-flex items-center gap-1 rounded-full bg-bg px-2 py-1 text-[11px]">
                <button onClick={() => applyView(v)} className="font-medium text-accent hover:underline">{v.name}</button>
                <button onClick={() => persistViews(views.filter((x) => x.name !== v.name))} className="text-muted hover:text-seal">×</button>
              </span>
            ))}
          </div>
        )}
        <span className="ml-auto text-xs text-muted">{filtered.length} / {rows.length} 条</span>
      </div>

      {sel.size > 0 && (
        <div className="card rise flex flex-wrap items-center gap-2 border-accent/40 bg-accent/5 p-3">
          <span className="text-xs font-medium text-accent">已选 {sel.size} 条</span>
          {RESULTS.map((r) => (
            <button key={r.id} onClick={() => bulkResult(r.id)} className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${r.cls}`}>标记{r.label}</button>
          ))}
          <button onClick={() => removeTracks([...sel])} className="btn-danger text-[11px]">批量删除</button>
          <button onClick={() => setSel(new Set())} className="btn-ghost text-[11px]">取消选择</button>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="max-h-[62vh] overflow-auto">
          <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-surface/95 backdrop-blur">
              <tr className="border-b border-line/60 text-[11px] text-muted">
                <th className="w-8 px-3 py-2.5">
                  <input type="checkbox" checked={allChecked} onChange={() => setSel(allChecked ? new Set() : new Set(filtered.map((r) => r.id)))}
                    className="h-3.5 w-3.5 accent-[#0071e3]" />
                </th>
                <th className="px-3 py-2.5 font-medium">公司 / 岗位</th>
                <th className="px-3 py-2.5 font-medium">渠道</th>
                <th className="px-3 py-2.5 font-medium">投递</th>
                {cols.map((c) => <th key={c} className="px-3 py-2.5 font-medium">{c}</th>)}
                <th className="px-3 py-2.5 font-medium">结果</th>
                <th className="px-3 py-2.5 font-medium">备注</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id} onClick={() => { setDraft({ ...t, applied_at: d10(t.applied_at) }); setFocusRound(-1); }}
                  className="cursor-pointer border-b border-line/40 transition last:border-0 hover:bg-bg/70">
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={sel.has(t.id)} onChange={() => toggleSel(t.id)} className="h-3.5 w-3.5 accent-[#0071e3]" />
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="text-[13px] font-semibold">{t.company}</div>
                    <div className="text-muted">{t.role || "—"}</div>
                  </td>
                  <td className="px-3 py-2.5 text-muted">{t.channel || "—"}</td>
                  <td className="px-3 py-2.5 font-mono text-muted">{d10(t.applied_at)}</td>
                  {cols.map((c) => {
                    const r = roundOf(t, c);
                    const i = t.rounds.findIndex((x) => x.name === c);
                    return (
                      <td key={c} className="px-3 py-2.5">
                        {r ? (
                          <button onClick={(e) => { e.stopPropagation(); setDraft({ ...t, applied_at: d10(t.applied_at) }); setFocusRound(i); }}
                            className={`inline-flex items-center gap-1.5 rounded-full bg-bg px-2 py-1 font-mono text-[11px] ${rmeta(r.status).cls} transition hover:ring-1 hover:ring-accent/40`}
                            title={r.note || rmeta(r.status).label}>
                            <span className={`h-1.5 w-1.5 rounded-full ${rmeta(r.status).dot}`} />
                            {md(r.date) || "未定"}
                          </button>
                        ) : <span className="text-line">—</span>}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2.5">
                    <span className={`seal-stamp ${resmeta(t.result).cls}`}>{resmeta(t.result).label}</span>
                  </td>
                  <td className="max-w-52 px-3 py-2.5 text-muted"><span className="line-clamp-2">{t.note || "—"}</span></td>
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => removeTracks([t.id])} className="rounded-full px-2 py-1 text-[11px] text-seal opacity-60 transition hover:bg-seal/10 hover:opacity-100">删除</button>
                  </td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && (
                <tr><td colSpan={cols.length + 8} className="px-6 py-14 text-center text-sm text-muted">
                  {rows.length === 0 ? "还没有面试记录。点「+ 新增记录」记下第一家。" : "没有匹配的记录，换个筛选或搜索词。"}
                </td></tr>
              )}
              {loading && <tr><td colSpan={cols.length + 8} className="px-6 py-14 text-center text-sm text-muted">调卷中…</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line/50 bg-bg/50 px-4 py-2 text-[11px] text-muted">
          <span>轮次状态：</span>
          {RSTATUS.map((s) => <span key={s.id} className="inline-flex items-center gap-1"><span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />{s.label}</span>)}
          <span className="ml-auto">点击行或轮次徽标编辑 · 数据存本地，可导出 CSV 带走</span>
        </div>
      </div>

      {draft && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-ink/25 backdrop-blur-sm" onClick={() => setDraft(null)} />
          <aside className="rise relative flex h-full w-full max-w-[440px] flex-col overflow-y-auto border-l border-line/50 bg-surface shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line/50 bg-surface/95 px-5 py-3 backdrop-blur">
              <h3 className="text-sm font-semibold">{draft.id ? `编辑 · ${draft.company}` : "新增面试记录"}</h3>
              <button onClick={() => setDraft(null)} className="rounded-full px-2 py-1 text-muted transition hover:bg-bg">×</button>
            </div>
            <div className="space-y-3 px-5 py-4">
              <label className="block"><span className="label">公司 *</span>
                <input className="input mt-1" value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} placeholder="如：月之暗面" /></label>
              <label className="block"><span className="label">岗位</span>
                <input className="input mt-1" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} placeholder="如：AI 应用开发实习生" /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="label">渠道</span>
                  <select className="input mt-1" value={draft.channel} onChange={(e) => setDraft({ ...draft, channel: e.target.value })}>
                    {[...new Set([...CHANNELS, draft.channel])].filter(Boolean).map((c) => <option key={c}>{c}</option>)}
                  </select></label>
                <label className="block"><span className="label">投递日期</span>
                  <input type="date" className="input mt-1" value={d10(draft.applied_at)} onChange={(e) => setDraft({ ...draft, applied_at: e.target.value })} /></label>
              </div>
              <div><span className="label">结果</span>
                <div className="seg mt-1 w-full">
                  {RESULTS.map((r) => (
                    <button key={r.id} onClick={() => setDraft({ ...draft, result: r.id })}
                      className={`seg-item flex-1 ${draft.result === r.id ? "active" : ""}`}>{r.label}</button>
                  ))}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span className="label">面试轮次（{draft.rounds.length}）</span>
                  <button onClick={addRound} className="btn-soft text-[11px]">+ 添加轮次</button>
                </div>
                <div className="mt-2 space-y-2">
                  {draft.rounds.map((r, i) => (
                    <div key={i} className={`rounded-xl border p-2.5 ${focusRound === i ? "border-accent ring-2 ring-accent/20" : "border-line/50 bg-bg/50"}`}>
                      <div className="flex items-center gap-1.5">
                        <select className="input flex-1 px-2 py-1 text-xs" value={r.name} onChange={(e) => setRound(i, { name: e.target.value })}>
                          {[...new Set([...ROUND_PRESETS, r.name])].map((p) => <option key={p}>{p}</option>)}
                        </select>
                        <input type="date" className="input w-36 px-2 py-1 text-xs" value={r.date} onChange={(e) => setRound(i, { date: e.target.value })} />
                        <button onClick={() => setDraft({ ...draft, rounds: draft.rounds.filter((_, j) => j !== i) })}
                          className="rounded-full px-1.5 text-seal hover:bg-seal/10">×</button>
                      </div>
                      <div className="seg mt-1.5 w-full">
                        {RSTATUS.map((s) => (
                          <button key={s.id} onClick={() => setRound(i, { status: s.id })}
                            className={`seg-item flex-1 px-1 text-[11px] ${r.status === s.id ? "active" : ""}`}>{s.label}</button>
                        ))}
                      </div>
                      <input className="input mt-1.5 px-2 py-1 text-xs" value={r.note} placeholder="本轮备注：问了什么 / 表现如何"
                        onChange={(e) => setRound(i, { note: e.target.value })} />
                    </div>
                  ))}
                  {draft.rounds.length === 0 && <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-[11px] text-muted">还没约面？先记投递，之后逐轮补。</p>}
                </div>
              </div>
              <label className="block"><span className="label">备注</span>
                <textarea rows={3} className="input mt-1 resize-none" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                  placeholder="整体感受 / 待复盘问题 / offer 细节…" /></label>
            </div>
            <div className="sticky bottom-0 mt-auto flex items-center gap-2 border-t border-line/50 bg-surface/95 px-5 py-3 backdrop-blur">
              <button onClick={saveDraft} disabled={saving || !draft.company.trim()} className="btn-primary flex-1 text-xs">{saving ? "保存中…" : "保存"}</button>
              {draft.id && <button onClick={() => removeTracks([draft.id])} className="btn-danger text-xs">删除</button>}
              <button onClick={() => setDraft(null)} className="btn-ghost text-xs">取消</button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}