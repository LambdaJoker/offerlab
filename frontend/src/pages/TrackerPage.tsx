import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import FunnelCard from "../components/tracker/FunnelCard";
import SyncNoticePanel, { type SyncTab } from "../components/tracker/SyncNoticePanel";
import TrackDrawer from "../components/tracker/TrackDrawer";
import { buildBriefHtml } from "../lib/brief";
import { api } from "../lib/api";
import {
  RESULTS, ROUND_COLS, RSTATUS, SORTS,
  computeFunnel, computeReminders, computeStale, computeStats, computeWeekly, countOverdue,
  d10, dayLabel, emptyTrack, md, resmeta, rmeta,
  type DebriefItem, type Round, type Track, type View,
} from "../lib/tracker";
import { toast } from "../store/ui";

export default function TrackerPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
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
  const [namingView, setNamingView] = useState(false);
  const [viewName, setViewName] = useState("");
  const [syncPanel, setSyncPanel] = useState<SyncTab | null>(null);

  const viewKey = `offerlab-tracks-views-${id}`;
  useEffect(() => {
    try { setViews(JSON.parse(localStorage.getItem(viewKey) || "[]")); } catch { setViews([]); }
  }, [viewKey]);
  const persistViews = (v: View[]) => { setViews(v); localStorage.setItem(viewKey, JSON.stringify(v)); };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await api.get<Track[]>(`/profiles/${id}/tracks?sort=${sort}&order=${order}`));
    } catch (e) {
      toast(`台账读取失败：${(e as Error).message}`, { tone: "warn" });
    } finally { setLoading(false); }
  }, [id, sort, order]);
  useEffect(() => { load(); setSel(new Set()); }, [load]);
  useEffect(() => {
    if (params.get("new") !== "1") return;
    setDraft({
      ...emptyTrack(),
      company: params.get("company") || "",
      role: params.get("role") || "",
    });
    setFocusRound(-1);
    setParams({}, { replace: true });
  }, [params, setParams]);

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

  const stats = useMemo(() => computeStats(rows), [rows]);
  const reminders = useMemo(() => computeReminders(rows), [rows]);
  const stale = useMemo(() => computeStale(rows), [rows]);
  const overdueCount = useMemo(() => countOverdue(rows), [rows]);
  const funnel = useMemo(() => computeFunnel(rows), [rows]);
  const weekly = useMemo(() => computeWeekly(rows), [rows]);

  const roundOf = (t: Track, name: string) => t.rounds.find((r) => r.name === name);

  const openRound = (t: Track, i: number) => {
    setDraft({ ...t, applied_at: d10(t.applied_at) });
    setFocusRound(i);
  };

  const openBrief = async (t: Track, r: Round) => {
    let debriefs: DebriefItem[] = [];
    try { debriefs = await api.get<DebriefItem[]>(`/profiles/${id}/debrief`); } catch { /* 复盘取不到也不挡速览卡 */ }
    const w = window.open("", "_blank");
    if (!w) { showToast("浏览器拦截了新窗口，允许弹窗后再点一次"); return; }
    w.document.write(buildBriefHtml(t, r, debriefs));
    w.document.close();
  };

  const saveDraft = async () => {
    if (!draft || !draft.company.trim()) { showToast("公司名不能为空"); return; }
    setSaving(true);
    const body = {
      company: draft.company.trim(), role: draft.role, channel: draft.channel,
      applied_at: draft.applied_at, rounds: draft.rounds, result: draft.result, note: draft.note,
    };
    const isNew = !draft.id;
    const prevRow = !isNew ? rows.find((r) => r.id === draft.id) : undefined;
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
      setRows((rs) => (isNew ? rs.filter((r) => r.id !== optimistic.id) : prevRow ? rs.map((r) => (r.id === draft.id ? prevRow : r)) : rs));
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
        try {
          const restored = await Promise.all(removed.map((r) => api.post<Track>(`/profiles/${id}/tracks`, {
            company: r.company, role: r.role, channel: r.channel, applied_at: d10(r.applied_at),
            rounds: r.rounds, result: r.result, note: r.note,
          })));
          setRows((rs) => [...restored, ...rs]);
          showToast("已撤销删除");
        } catch (err) {
          showToast(`撤销失败：${(err as Error).message}`);
        }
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

  const openSaveView = () => {
    const prefix = result ? resmeta(result).label : "全部";
    setViewName(`${prefix} · ${SORTS.find((s) => s.id === sort)?.label}`);
    setNamingView(true);
  };
  const confirmSaveView = (e?: React.FormEvent) => {
    e?.preventDefault();
    const name = viewName.trim();
    if (!name) return;
    persistViews([...views.filter((v) => v.name !== name), { name, q, result, sort, order }]);
    setNamingView(false);
    showToast(`视图「${name}」已保存`);
  };
  const applyView = (v: View) => { setQ(v.q); setResult(v.result); setSort(v.sort); setOrder(v.order); };

  const toggleSel = (tid: string) => setSel((s) => { const n = new Set(s); if (n.has(tid)) n.delete(tid); else n.add(tid); return n; });
  const allChecked = filtered.length > 0 && filtered.every((r) => sel.has(r.id));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">面试台账</h1>
          <p className="mt-1 text-sm text-muted">以时间为序，一家公司一行：投了哪家、走到第几面、每轮结果与备注，一眼看全。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setSyncPanel((p) => (p === "notice" ? null : "notice"))} className="btn-soft text-xs">
            ✨ 智能识别通知
          </button>
          <button type="button" onClick={() => setSyncPanel((p) => (p === "email" ? null : "email"))} className="btn-soft text-xs">
            ✉ 邮箱/书签同步
          </button>
          <button onClick={exportCsv} className="btn-ghost text-xs">导出 CSV</button>
          <button onClick={() => { setDraft(emptyTrack()); setFocusRound(-1); }} className="btn-primary text-xs">+ 新增记录</button>
        </div>
      </div>

      {syncPanel && id && (
        <SyncNoticePanel
          profileId={id}
          initialTab={syncPanel}
          onSynced={load}
          onClose={() => setSyncPanel(null)}
        />
      )}

      {(reminders.length > 0 || overdueCount > 0 || stale.length > 0) && (
        <div className="card rise flex flex-wrap items-center gap-2 border-info/30 bg-info/5 px-4 py-3">
          {(reminders.length > 0 || overdueCount > 0) && (
            <>
              <span className="shrink-0 text-xs font-semibold text-info">面试提醒</span>
              {reminders.slice(0, 3).map((x) => (
                <button key={`${x.t.id}-${x.i}`} onClick={() => openRound(x.t, x.i)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:ring-1 hover:ring-info/50">
                  <span className="h-1.5 w-1.5 rounded-full bg-info" />
                  {dayLabel(x.days)} · {x.t.company} · {x.r.name}
                </button>
              ))}
              {reminders.length > 3 && <span className="text-[11px] text-muted">还有 {reminders.length - 3} 轮</span>}
              {overdueCount > 0 && <span className="text-[11px] text-warn">另有 {overdueCount} 轮已过日期，记得更新结果</span>}
            </>
          )}
          {stale.length > 0 && (
            <>
              <span className="shrink-0 text-xs font-semibold text-warn">待跟进</span>
              {stale.slice(0, 3).map((x) => (
                <button key={x.t.id} onClick={() => { setDraft({ ...x.t, applied_at: d10(x.t.applied_at) }); setFocusRound(-1); }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:ring-1 hover:ring-warn/50"
                  title="超过 7 天没有任何进展，点开记一条跟进或约下一轮">
                  <span className="h-1.5 w-1.5 rounded-full bg-warn" />
                  {x.t.company} · {x.days} 天没动静
                </button>
              ))}
              {stale.length > 3 && <span className="text-[11px] text-muted">还有 {stale.length - 3} 家</span>}
            </>
          )}
          <span className="ml-auto hidden text-[11px] text-muted sm:inline">按轮次日期与最近动静自动计算</span>
        </div>
      )}

      {rows.length > 0 && <FunnelCard funnel={funnel} weekly={weekly} />}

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
          className="input w-full sm:max-w-64 sm:flex-1" />
        <div className="seg no-scrollbar max-w-full overflow-x-auto">
          {SORTS.map((s) => (
            <button key={s.id} onClick={() => setSort(s.id)} className={`seg-item ${sort === s.id ? "active" : ""}`}>{s.label}</button>
          ))}
        </div>
        <button onClick={() => setOrder((o) => (o === "desc" ? "asc" : "desc"))} className="btn-ghost px-3 text-xs" title="切换升/降序">
          {order === "desc" ? "↓ 新→旧" : "↑ 旧→新"}
        </button>
        {namingView ? (
          <form onSubmit={confirmSaveView} className="flex items-center gap-1.5">
            <input
              autoFocus
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setNamingView(false); }}
              placeholder="输入视图名称"
              aria-label="视图名称"
              className="input h-8 w-36 px-2.5 text-xs"
            />
            <button type="submit" disabled={!viewName.trim()} className="btn-primary h-8 px-2.5 text-xs">保存</button>
            <button type="button" onClick={() => setNamingView(false)} className="btn-ghost h-8 px-2 text-xs">取消</button>
          </form>
        ) : (
          <button onClick={openSaveView} className="btn-soft text-xs">保存视图</button>
        )}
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

      {/* 移动端卡片视图（免横向拖表） */}
      <div className="space-y-2.5 md:hidden">
        {loading && <div className="card px-4 py-10 text-center text-sm text-muted">调卷中…</div>}
        {!loading && filtered.length === 0 && (
          <div className="card px-4 py-10 text-center text-sm text-muted">
            {rows.length === 0 ? "还没有面试记录。点「+ 新增记录」记下第一家。" : "没有匹配的记录，换个筛选或搜索词。"}
          </div>
        )}
        {filtered.map((t) => (
          <div
            key={t.id}
            tabIndex={0}
            onClick={() => { setDraft({ ...t, applied_at: d10(t.applied_at) }); setFocusRound(-1); }}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
                e.preventDefault();
                setDraft({ ...t, applied_at: d10(t.applied_at) });
                setFocusRound(-1);
              }
            }}
            className="card space-y-2 p-3.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <div className="flex items-start gap-2">
              <div onClick={(e) => e.stopPropagation()} className="pt-0.5">
                <input type="checkbox" checked={sel.has(t.id)} onChange={() => toggleSel(t.id)} className="h-3.5 w-3.5 accent-accent" aria-label={`选择 ${t.company}`} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{t.company}</div>
                <div className="truncate text-[11px] text-muted">{t.role || "—"} · {t.channel || "未填渠道"} · {d10(t.applied_at)}</div>
              </div>
              <span className={`seal-stamp shrink-0 whitespace-nowrap ${resmeta(t.result).cls}`}>{resmeta(t.result).label}</span>
            </div>
            {t.rounds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pl-5" onClick={(e) => e.stopPropagation()}>
                {t.rounds.map((r, idx) => (
                  <button
                    key={`${r.name}-${idx}`}
                    type="button"
                    onClick={() => { setDraft({ ...t, applied_at: d10(t.applied_at) }); setFocusRound(idx); }}
                    className={`inline-flex items-center gap-1 rounded-full bg-bg px-2 py-0.5 font-mono text-[10.5px] ${rmeta(r.status).cls}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${rmeta(r.status).dot}`} />
                    {r.name} {md(r.date) || "未定"}
                  </button>
                ))}
              </div>
            )}
            {t.note && <p className="line-clamp-2 pl-5 text-[11px] text-muted">{t.note}</p>}
            <div className="flex items-center justify-between border-t border-line/40 pt-2 pl-5" onClick={(e) => e.stopPropagation()}>
              <button type="button" onClick={() => { setDraft({ ...t, applied_at: d10(t.applied_at) }); setFocusRound(-1); }} className="text-[11px] font-medium text-accent">编辑与复盘 ›</button>
              <button type="button" onClick={() => removeTracks([t.id])} className="rounded-full px-2 py-0.5 text-[11px] text-seal hover:bg-seal/10">删除</button>
            </div>
          </div>
        ))}
      </div>

      {/* 桌面端对比表格 */}
      <div className="card hidden overflow-hidden md:block">
        <div className="border-b border-line/40 px-3 py-1.5 text-[11px] text-muted xl:hidden">← 左右滑动表格，查看全部轮次与备注 →</div>
        <div className="max-h-[62vh] overflow-auto">
          <table className="w-full min-w-[880px] border-collapse text-left text-xs">
            <thead className="glass-sticky sticky top-0 z-10">
              <tr className="border-b border-line/60 text-[11px] text-muted">
                <th className="w-8 px-2.5 py-2.5">
                  <input type="checkbox" checked={allChecked} onChange={() => setSel(allChecked ? new Set() : new Set(filtered.map((r) => r.id)))}
                    className="h-3.5 w-3.5 accent-accent" aria-label="全选记录" />
                </th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">公司 / 岗位</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">渠道</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">投递</th>
                {cols.map((c) => <th key={c} className="whitespace-nowrap px-2.5 py-2.5 font-medium">{c}</th>)}
                <th className="whitespace-nowrap px-2.5 py-2.5 font-medium">结果</th>
                <th className="px-2.5 py-2.5 font-medium">备注</th>
                <th className="w-12 px-2.5 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id} onClick={() => { setDraft({ ...t, applied_at: d10(t.applied_at) }); setFocusRound(-1); }}
                  className="cursor-pointer border-b border-line/40 transition last:border-0 hover:bg-bg/70">
                  <td className="px-2.5 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={sel.has(t.id)} onChange={() => toggleSel(t.id)} className="h-3.5 w-3.5 accent-accent" aria-label={`选择 ${t.company}`} />
                  </td>
                  <td className="min-w-[136px] px-2.5 py-2.5">
                    <div className="text-[13px] font-semibold">{t.company}</div>
                    <div className="text-muted">{t.role || "—"}</div>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2.5 text-muted">{t.channel || "—"}</td>
                  <td className="whitespace-nowrap px-2.5 py-2.5 font-mono text-muted">{d10(t.applied_at)}</td>
                  {cols.map((c) => {
                    const matched = t.rounds.map((x, idx) => ({ r: x, idx })).filter((x) => x.r.name === c);
                    const first = matched[0];
                    return (
                      <td key={c} className="whitespace-nowrap px-2.5 py-2.5">
                        {first ? (
                          <button onClick={(e) => { e.stopPropagation(); setDraft({ ...t, applied_at: d10(t.applied_at) }); setFocusRound(first.idx); }}
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-bg px-2 py-1 font-mono text-[11px] ${rmeta(first.r.status).cls} transition hover:ring-1 hover:ring-accent/40`}
                            title={matched.length > 1 ? `同名共 ${matched.length} 次（点击查看）` : first.r.note || rmeta(first.r.status).label}>
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${rmeta(first.r.status).dot}`} />
                            {md(first.r.date) || "未定"}
                            {matched.length > 1 && <span className="text-[9.5px] opacity-75">×{matched.length}</span>}
                          </button>
                        ) : <span className="text-line">—</span>}
                      </td>
                    );
                  })}
                  <td className="whitespace-nowrap px-2.5 py-2.5">
                    <span className={`seal-stamp whitespace-nowrap ${resmeta(t.result).cls}`}>{resmeta(t.result).label}</span>
                  </td>
                  <td className="max-w-44 px-2.5 py-2.5 text-muted"><span className="line-clamp-2">{t.note || "—"}</span></td>
                  <td className="whitespace-nowrap px-2.5 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => removeTracks([t.id])} className="rounded-full px-2 py-1 text-[11px] text-seal opacity-70 transition hover:bg-seal/10 hover:opacity-100">删除</button>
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
        <TrackDrawer
          draft={draft}
          saving={saving}
          focusRound={focusRound}
          onChange={setDraft}
          onClose={() => setDraft(null)}
          onSave={saveDraft}
          onRemove={(tid) => removeTracks([tid])}
          onBrief={openBrief}
          onDebrief={(company, note) => {
            const params = new URLSearchParams();
            if (note) params.set("q", note);
            if (company) params.set("company", company);
            navigate(`/p/${id}/debrief${params.toString() ? `?${params}` : ""}`);
          }}
        />
      )}
    </div>
  );
}
