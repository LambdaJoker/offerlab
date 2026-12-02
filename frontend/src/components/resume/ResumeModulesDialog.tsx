import { useEffect } from "react";
import { ask } from "../../store/ui";
import { useResumeStore } from "../../store/resume";
import { BUILTIN_SECTIONS, SECTION_PRESETS, nextId } from "../../lib/types";
import type { Resume, XMeta } from "../../lib/types";

const emptyMeta: XMeta = { schemaVersion: "1.0", profileId: "", updatedAt: "", hidden: [] };

export default function ResumeModulesDialog({ onClose }: { onClose: () => void }) {
  const draft = useResumeStore((s) => s.draft);
  const setDraft = useResumeStore((s) => s.setDraft);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!draft) return null;
  const meta = draft["x-meta"] ?? emptyMeta;
  const hidden = meta.hidden ?? [];
  const sections = draft.sections ?? [];

  const setMeta = (patch: Partial<XMeta>) =>
    setDraft((r: Resume) => ({ ...r, "x-meta": { ...(r["x-meta"] ?? emptyMeta), ...patch } }));

  const toggleBuiltin = (key: string) => {
    const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
    setMeta({ hidden: next });
  };

  const addSection = (title: string) => {
    const id = nextId("sec", sections.map((s) => s.id));
    setDraft((r: Resume) => ({
      ...r,
      sections: [...(r.sections ?? []), { id, title, items: [] }],
    }));
  };

  const renameSection = (id: string, title: string) =>
    setDraft((r: Resume) => ({
      ...r,
      sections: (r.sections ?? []).map((s) => (s.id === id ? { ...s, title } : s)),
    }));

  const removeSection = async (id: string, title: string, count: number) => {
    const ok = await ask({
      title: "删除模块",
      body: `确定删除「${title || "未命名模块"}」及其 ${count} 个条目？保存后才会生效。`,
      confirmLabel: "删除",
      danger: true,
    });
    if (!ok) return;
    setDraft((r: Resume) => ({ ...r, sections: (r.sections ?? []).filter((s) => s.id !== id) }));
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="简历模块管理" onClick={(e) => e.stopPropagation()}
        className="card rise flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-line/60 px-5 py-3.5">
          <div>
            <h3 className="text-base font-semibold tracking-tight">简历模块</h3>
            <p className="text-[11px] text-muted">显示 / 隐藏内置模块，或添加自定义模块（如荣誉、证书、作品集）</p>
          </div>
          <button onClick={onClose} className="text-muted hover:text-ink">✕</button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-auto px-5 py-4">
          <section>
            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">内置模块</h4>
            <ul className="space-y-1.5">
              {BUILTIN_SECTIONS.map((b) => {
                const off = hidden.includes(b.key);
                return (
                  <li key={b.key} className="flex items-center gap-3 rounded-xl border border-line/50 bg-bg px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{b.label}</div>
                      <div className="text-[11px] text-muted">{b.desc}</div>
                    </div>
                    <button onClick={() => toggleBuiltin(b.key)}
                      aria-pressed={!off}
                      className={`ml-auto shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                        off ? "border-line bg-surface text-muted hover:border-accent/40" : "border-accent/30 bg-accent/10 text-accent"
                      }`}>
                      {off ? "已隐藏" : "显示中"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section>
            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">自定义模块</h4>
            {sections.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line px-3 py-3 text-xs text-muted">
                还没有自定义模块，从下方预设里加一个。
              </p>
            ) : (
              <ul className="space-y-1.5">
                {sections.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 rounded-xl border border-line/50 bg-bg px-3 py-2">
                    <input value={s.title} onChange={(e) => renameSection(s.id, e.target.value)}
                      placeholder="模块名称" aria-label="模块名称"
                      className="w-full min-w-0 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm font-medium outline-none transition hover:border-line focus:border-accent focus:bg-surface" />
                    <span className="shrink-0 text-[11px] text-muted">{s.items.length} 条目</span>
                    <button onClick={() => removeSection(s.id, s.title, s.items.length)}
                      className="shrink-0 text-xs text-seal hover:underline">删除</button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">添加模块</h4>
            <div className="flex flex-wrap gap-1.5">
              {SECTION_PRESETS.map((p) => (
                <button key={p} onClick={() => addSection(p === "自定义" ? "自定义模块" : p)}
                  className="rounded-full border border-dashed border-line px-3 py-1 text-xs font-medium text-accent transition hover:border-accent hover:bg-accent/5">
                  + {p}
                </button>
              ))}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between border-t border-line/60 px-5 py-3 text-[11px] text-muted">
          <span>修改随「保存」生效，可随时撤销（版本回滚）</span>
          <button onClick={onClose} className="btn-primary">完成</button>
        </div>
      </div>
    </div>
  );
}
