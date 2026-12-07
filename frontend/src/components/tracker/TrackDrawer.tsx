import { useEffect, useRef } from "react";
import { CHANNELS, RESULTS, ROUND_PRESETS, RSTATUS, d10, type Round, type Track } from "../../lib/tracker";
import { ask } from "../../store/ui";
import { useFocusTrap } from "../useFocusTrap";

interface Props {
  draft: Track;
  saving: boolean;
  focusRound: number;
  onChange: (t: Track) => void;
  onClose: () => void;
  onSave: () => void;
  onRemove: (id: string) => void;
  onBrief: (t: Track, r: Round) => void;
  onDebrief: (company: string, note: string) => void;
}

export default function TrackDrawer({ draft, saving, focusRound, onChange, onClose, onSave, onRemove, onBrief, onDebrief }: Props) {
  const drawerRef = useRef<HTMLElement>(null);
  useFocusTrap(drawerRef, true, onClose);
  useEffect(() => {
    if (focusRound < 0) return;
    drawerRef.current?.querySelector<HTMLElement>(`[data-round="${focusRound}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusRound]);

  const setRound = (i: number, patch: Partial<Round>) =>
    onChange({ ...draft, rounds: draft.rounds.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const addRound = () => {
    const used = new Set(draft.rounds.map((r) => r.name));
    const name = ROUND_PRESETS.find((p) => !used.has(p)) || `第${draft.rounds.length + 1}轮`;
    onChange({ ...draft, rounds: [...draft.rounds, { name, date: new Date().toISOString().slice(0, 10), status: "scheduled", note: "" }] });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-ink/25 backdrop-blur-sm" onClick={onClose} />
      <aside ref={drawerRef} role="dialog" aria-modal="true" aria-label={draft.id ? `编辑 ${draft.company}` : "新增面试记录"} tabIndex={-1}
        className="rise relative flex h-full w-full max-w-[440px] flex-col overflow-y-auto border-l border-white/80 bg-white/92 shadow-2xl backdrop-blur-2xl outline-none">
        <div className="glass-sticky sticky top-0 z-10 flex items-center justify-between border-b border-line/50 px-5 py-3">
          <h3 className="text-sm font-semibold">{draft.id ? `编辑 · ${draft.company}` : "新增面试记录"}</h3>
          <button onClick={onClose} aria-label="关闭抽屉" className="rounded-full px-2 py-1 text-muted transition hover:bg-bg">×</button>
        </div>
        <div className="space-y-3 px-5 py-4">
          <label className="block"><span className="label">公司 *</span>
            <input className="input mt-1" value={draft.company} onChange={(e) => onChange({ ...draft, company: e.target.value })} placeholder="如：月之暗面" /></label>
          <label className="block"><span className="label">岗位</span>
            <input className="input mt-1" value={draft.role} onChange={(e) => onChange({ ...draft, role: e.target.value })} placeholder="如：AI 应用开发实习生" /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="label">渠道</span>
              <select className="input mt-1" value={draft.channel} onChange={(e) => onChange({ ...draft, channel: e.target.value })}>
                {[...new Set([...CHANNELS, draft.channel])].filter(Boolean).map((c) => <option key={c}>{c}</option>)}
              </select></label>
            <label className="block"><span className="label">投递日期</span>
              <input type="date" className="input mt-1" value={d10(draft.applied_at)} onChange={(e) => onChange({ ...draft, applied_at: e.target.value })} /></label>
          </div>
          <div><span className="label">结果</span>
            <div className="seg mt-1 w-full">
              {RESULTS.map((r) => (
                <button key={r.id} onClick={() => onChange({ ...draft, result: r.id })}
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
                <div key={i} data-round={i} className={`rounded-xl border p-2.5 ${focusRound === i ? "border-accent ring-2 ring-accent/20" : "border-line/50 bg-bg/50"}`}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select className="input min-w-[8.5rem] flex-1 px-2 py-1 text-xs" value={r.name} onChange={(e) => setRound(i, { name: e.target.value })}>
                      {[...new Set([...ROUND_PRESETS, r.name])].map((p) => <option key={p}>{p}</option>)}
                    </select>
                    <input type="date" className="input w-32 shrink-0 px-2 py-1 text-xs sm:w-36" value={r.date} onChange={(e) => setRound(i, { date: e.target.value })} />
                    <button onClick={() => onChange({ ...draft, rounds: draft.rounds.filter((_, j) => j !== i) })}
                      aria-label={`删除${r.name}`}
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
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <button onClick={() => onBrief(draft, r)}
                      className="text-[11px] font-medium text-info hover:underline">面试速览卡 ↗</button>
                    <button onClick={() => onDebrief(draft.company.trim(), r.note.trim())}
                      className="text-[11px] font-medium text-accent hover:underline">被问倒了？去复盘 →</button>
                  </div>
                </div>
              ))}
              {draft.rounds.length === 0 && <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-[11px] text-muted">还没约面？先记投递，之后逐轮补。</p>}
            </div>
          </div>
          <label className="block"><span className="label">备注</span>
            <textarea rows={3} className="input mt-1 resize-none" value={draft.note} onChange={(e) => onChange({ ...draft, note: e.target.value })}
              placeholder="整体感受 / 待复盘问题 / offer 细节…" /></label>
        </div>
        <div className="glass-sticky sticky bottom-0 mt-auto flex items-center gap-2 border-t border-line/50 px-5 py-3">
          <button onClick={onSave} disabled={saving || !draft.company.trim()} className="btn-primary flex-1 text-xs">{saving ? "保存中…" : "保存"}</button>
          {draft.id && (
            <button
              type="button"
              onClick={async () => {
                const ok = await ask({
                  title: `删除「${draft.company}」的面试记录？`,
                  body: "删除后可在 7 秒内通过底部提示撤销恢复。",
                  confirmLabel: "确认删除",
                  danger: true,
                });
                if (ok) onRemove(draft.id);
              }}
              className="btn-danger text-xs"
            >
              删除
            </button>
          )}
          <button onClick={onClose} className="btn-ghost text-xs">取消</button>
        </div>
      </aside>
    </div>
  );
}
