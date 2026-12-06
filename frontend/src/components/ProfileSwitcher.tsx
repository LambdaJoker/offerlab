import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useProfileStore } from "../store/profile";

export default function ProfileSwitcher({ pid, module }: { pid: string; module: string }) {
  const profiles = useProfileStore((s) => s.profiles);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const current = profiles.find((p) => p.id === pid);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      boxRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const go = (id: string) => { setOpen(false); navigate(`/p/${id}/${module || "resume"}`); };

  const onNavKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = () =>
      Array.from(boxRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []).filter((el) => el.getClientRects().length > 0);
    if (!open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => items()[0]?.focus());
      }
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const list = items();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "Home" ? 0
      : e.key === "End" ? list.length - 1
      : e.key === "ArrowDown" ? (i < 0 ? 0 : (i + 1) % list.length)
      : (i < 0 ? list.length - 1 : (i - 1 + list.length) % list.length);
    list[next].focus();
  };

  return (
    <div className="relative shrink-0" ref={boxRef} onKeyDown={onNavKey}>
      <button onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}
        className={`flex max-w-[7.25rem] items-center gap-1.5 rounded-full border px-2 py-1 text-[12px] transition sm:max-w-52 sm:px-2.5 sm:py-1.5 sm:text-[13px] ${open ? "border-accent bg-accent/5 text-accent" : "border-line/70 bg-surface text-ink hover:bg-bg"}`}>
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[9px] font-bold text-accent" aria-hidden>
          {(current?.name || "档").slice(0, 1)}
        </span>
        <span className="truncate font-medium">{current?.name || "选择档案"}</span>
        <span className={`shrink-0 text-[9px] text-muted transition ${open ? "rotate-180" : ""}`} aria-hidden>▼</span>
      </button>

      {open && (
        <div role="menu" className="pop-in card absolute right-0 top-full z-50 mt-2 w-72 overflow-hidden p-1.5">
          <div className="label px-2.5 pb-1.5 pt-2">切换求职档案</div>
          <div className="max-h-72 overflow-auto">
            {profiles.map((p) => (
              <button key={p.id} role="menuitem" onClick={() => go(p.id)}
                className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-bg ${p.id === pid ? "bg-accent/5" : ""}`}>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[13px] font-medium ${p.id === pid ? "text-accent" : ""}`}>{p.name}</span>
                  <span className="block truncate text-[11px] text-muted">{p.target_role || "未填目标岗位"}</span>
                </span>
                {p.id === pid && <span className="shrink-0 text-xs text-accent" aria-hidden>✓</span>}
              </button>
            ))}
            {profiles.length === 0 && <p className="px-2.5 py-3 text-xs text-muted">还没有档案，先去档案馆新建一份。</p>}
          </div>
          <div className="mt-1 flex gap-1 border-t border-line/50 pt-1.5">
            <button role="menuitem" onClick={() => { setOpen(false); navigate("/hall"); }}
              className="flex-1 rounded-xl px-2.5 py-2 text-left text-[13px] text-muted transition hover:bg-bg hover:text-ink">
              档案馆 · 全部档案
            </button>
            <button role="menuitem" onClick={() => { setOpen(false); navigate("/hall#new"); }}
              className="rounded-xl px-2.5 py-2 text-[13px] font-medium text-accent transition hover:bg-accent/10">
              ＋ 新建
            </button>
          </div>
        </div>
      )}
    </div>
  );
}