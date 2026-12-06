import { useEffect, useRef } from "react";
import { useUiStore } from "../store/ui";
import { useFocusTrap } from "./useFocusTrap";

const TONE: Record<string, string> = {
  info: "text-info",
  ok: "text-held",
  warn: "text-warn",
};

export default function Overlays() {
  const { toasts, confirm, dismiss, answer } = useUiStore();
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, !!confirm, () => answer(false));

  useEffect(() => {
    if (!confirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      const active = document.activeElement;
      // 聚焦在弹窗内按钮（如 danger 模式下聚焦「取消」）时保留浏览器原生按钮触发行为，避免误确认销毁操作
      if (active instanceof HTMLButtonElement && dialogRef.current?.contains(active)) return;
      e.preventDefault();
      answer(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, answer]);

  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="false"
        className="no-print pointer-events-none fixed inset-x-0 bottom-5 z-[70] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div key={t.id}
            className="toast-in pointer-events-auto flex max-w-[min(92vw,30rem)] items-center gap-3 rounded-2xl bg-ink/92 px-4 py-2.5 text-sm text-white shadow-lg backdrop-blur-xl">
            <span className={`shrink-0 text-[13px] ${TONE[t.tone]}`} aria-hidden>
              {t.tone === "ok" ? "✓" : t.tone === "warn" ? "!" : "•"}
            </span>
            <span className="min-w-0 flex-1 line-clamp-2 break-words leading-snug">{t.msg}</span>
            {t.undo && (
              <button onClick={() => {
                dismiss(t.id);
                Promise.resolve(t.undo?.()).catch(() => {});
              }}
                className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-white/25">
                撤销
              </button>
            )}
            <button onClick={() => dismiss(t.id)} aria-label="关闭提示"
              className="shrink-0 text-white/45 transition hover:text-white">✕</button>
          </div>
        ))}
      </div>

      {confirm && (
        <div className="no-print fixed inset-0 z-[80] flex items-center justify-center p-4">
          <div className="fade-in absolute inset-0 bg-ink/25 backdrop-blur-[2px]" onClick={() => answer(false)} />
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={confirm.title} tabIndex={-1}
            className="sheet-in card relative w-full max-w-sm p-6 outline-none">
            <h3 className="text-[17px] font-semibold tracking-tight">{confirm.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">{confirm.body}</p>
            <div className="mt-5 flex gap-2">
              <button autoFocus={!!confirm.danger} onClick={() => answer(false)} className="btn-ghost flex-1">取消</button>
              <button autoFocus={!confirm.danger} onClick={() => answer(true)}
                className={`btn-primary flex-1 ${confirm.danger ? "bg-seal hover:bg-seal/90" : ""}`}>
                {confirm.confirmLabel || "确认"}
              </button>
            </div>
            <p className="mt-3 text-center text-[11px] text-muted/80">
              {confirm.danger ? "危险操作默认聚焦取消 · Tab 切换 · Esc 取消" : "Enter 确认 · Esc 取消"}
            </p>
          </div>
        </div>
      )}
    </>
  );
}