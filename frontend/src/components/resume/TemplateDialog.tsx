import { useRef, useState } from "react";
import { useFocusTrap } from "../useFocusTrap";
import { TEMPLATES } from "../../lib/resumeTemplate";
import type { ResumeTemplate, TemplateId } from "../../lib/resumeTemplate";

function Line({ w, tone = "bg-ink/12", h = "h-[3px]" }: { w: string; tone?: string; h?: string }) {
  return <div className={`${h} ${w} rounded-full ${tone}`} />;
}

function MiniPreview({ id }: { id: TemplateId }) {
  const frame = "flex h-[152px] w-full flex-col overflow-hidden rounded-lg border border-line/60 bg-white p-3";
  if (id === "ats") {
    return (
      <div className={frame}>
        <div className="h-[9px] w-1/2 rounded-sm bg-[#111]" />
        <div className="mt-1.5 flex gap-1.5">
          {["w-8", "w-10", "w-6"].map((w) => <span key={w} className={`${w} h-[3px] rounded-full bg-[#111]/45`} />)}
        </div>
        <div className="mt-2 h-[2px] w-full bg-[#111]" />
        {[0, 1].map((i) => (
          <div key={i} className="mt-2.5">
            <div className="h-[5px] w-14 bg-[#111]/85" />
            <div className="mt-1.5 space-y-1">
              <div className="h-[3px] w-full rounded-full bg-[#111]/15" />
              <div className="h-[3px] w-11/12 rounded-full bg-[#111]/15" />
              <div className="h-[3px] w-4/5 rounded-full bg-[#111]/15" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (id === "compact") {
    return (
      <div className={frame}>
        <div className="flex items-start justify-between">
          <div className="flex-1">
            <div className="h-[7px] w-1/2 rounded-sm bg-ink/85" />
            <div className="mt-1 h-[3px] w-2/3 rounded-full bg-ink/20" />
            <div className="mt-1 h-[2px] w-5/6 rounded-full bg-ink/12" />
          </div>
          <div className="h-9 w-6 rounded border border-line/60 bg-bg" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="mt-2">
            <div className="h-[3px] w-9 rounded-full bg-ink/80" />
            <div className="mt-1 h-px w-full bg-ink/20" />
            <div className="mt-1 space-y-[3px]">
              <Line w="w-full" h="h-[2px]" /><Line w="w-10/12" h="h-[2px]" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (id === "tech") {
    return (
      <div className={frame}>
        <div className="h-[8px] w-1/2 rounded-sm bg-ink/85" />
        <div className="mt-1 flex items-center gap-1">
          <span className="text-[5px] font-bold leading-none" style={{ color: "#0d7a6b" }}>//</span>
          <span className="h-[3px] w-1/3 rounded-full bg-ink/25" />
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="mt-2">
            <div className="flex items-center gap-1">
              <span className="font-mono text-[4px] leading-none" style={{ color: "#0d7a6b" }}>0{i + 1} /</span>
              <span className="h-[4px] w-10 rounded-full bg-ink/75" />
            </div>
            <div className="mt-1 border-t border-dashed border-ink/30" />
            <div className="mt-1 space-y-[3px]">
              <div className="h-[2px] w-full rounded-full bg-ink/15" />
              <div className="h-[2px] w-9/12 rounded-full bg-ink/15" />
            </div>
          </div>
        ))}
        <div className="mt-2 flex gap-1">
          <span className="h-[5px] w-6 rounded-sm border border-ink/15 bg-bg" />
          <span className="h-[5px] w-5 rounded-sm border border-ink/15 bg-bg" />
          <span className="h-[5px] w-7 rounded-sm border border-ink/15 bg-bg" />
        </div>
      </div>
    );
  }
  if (id === "business") {
    return (
      <div className={frame}>
        <div className="flex items-center gap-1.5">
          <span className="h-[3px] w-6 bg-accent" />
          <span className="h-[2px] w-8 rounded-full bg-ink/20" />
        </div>
        <div className="mt-2 flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="h-[8px] w-2/3 rounded-sm bg-ink/85" />
            <div className="mt-1 h-[5px] w-1/3 rounded-full bg-accent/25" />
          </div>
          <div className="w-1/3 space-y-1 border-l border-line/70 pl-1.5">
            <Line w="w-full" /><Line w="w-4/5" /><Line w="w-3/5" />
          </div>
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="mt-2.5">
            <div className="flex items-center gap-1.5">
              <span className="h-[7px] w-[2.5px] bg-accent" />
              <span className="h-[4px] w-12 rounded-full bg-ink/80" />
            </div>
            <div className="mt-1.5 space-y-1 pl-2.5">
              <Line w="w-full" /><Line w="w-10/12" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (id === "academic") {
    return (
      <div className={frame}>
        <div className="mx-auto h-[8px] w-1/2 rounded-sm bg-ink/85" />
        <div className="mx-auto mt-1 h-[3px] w-1/3 rounded-full bg-ink/25" />
        <div className="mx-auto mt-1.5 flex gap-1.5">
          <span className="h-[3px] w-6 rounded-full bg-ink/20" />
          <span className="h-[3px] w-5 rounded-full bg-ink/20" />
          <span className="h-[3px] w-7 rounded-full bg-ink/20" />
        </div>
        <div className="mt-2 h-[5px] w-full border-y-2 border-double border-ink/35" />
        {[0, 1].map((i) => (
          <div key={i} className="mt-2.5">
            <div className="h-[4px] w-12 rounded-full bg-ink/75" />
            <div className="mt-1 h-px w-full bg-ink/25" />
            <div className="mt-1.5 space-y-1">
              <Line w="w-full" /><Line w="w-9/12" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (id === "fresh") {
    return (
      <div className={frame}>
        <div className="flex items-start justify-between">
          <div>
            <div className="h-[8px] w-2/3 rounded-sm bg-ink/85" />
            <div className="mt-1 h-[5px] w-1/3 rounded-full" style={{ background: "rgba(47,125,93,0.22)" }} />
            <div className="mt-1 h-[2px] w-1/2 rounded-full bg-ink/15" />
          </div>
          <div className="h-7 w-7 rounded-full border border-line/60 bg-bg" />
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="mt-2.5">
            <div className="flex items-center gap-1">
              <span className="h-[5px] w-[5px] rounded-full" style={{ background: "#2f7d5d" }} />
              <span className="h-[4px] w-10 rounded-full bg-ink/75" />
            </div>
            <div className="mt-1.5 space-y-[3px]">
              <div className="h-[2px] w-full rounded-full bg-ink/15" />
              <div className="h-[2px] w-10/12 rounded-full bg-ink/15" />
            </div>
          </div>
        ))}
        <div className="mt-2 flex gap-1">
          <span className="h-[6px] w-6 rounded-full" style={{ background: "rgba(47,125,93,0.18)" }} />
          <span className="h-[6px] w-5 rounded-full" style={{ background: "rgba(47,125,93,0.18)" }} />
          <span className="h-[6px] w-7 rounded-full" style={{ background: "rgba(47,125,93,0.18)" }} />
        </div>
      </div>
    );
  }
  if (id === "editorial") {
    return (
      <div className={frame}>
        <span className="h-[2px] w-5" style={{ background: "#9a6b43" }} />
        <div className="mt-1.5 h-[10px] w-3/5 rounded-sm" style={{ background: "rgba(154,107,67,0.85)" }} />
        <div className="mt-1 h-[3px] w-1/4 rounded-full bg-ink/30" />
        <div className="mt-2 flex items-start gap-2">
          <div className="flex-1 space-y-1 pt-0.5">
            <Line w="w-full" /><Line w="w-5/6" />
          </div>
          <div className="h-8 w-6 rounded-sm border border-line/70 bg-bg" />
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="mt-2.5">
            <div className="flex items-center gap-1.5">
              <span className="h-[3px] w-2" style={{ background: "#9a6b43" }} />
              <span className="h-[4px] w-12 rounded-full bg-ink/75" />
              <span className="h-px flex-1 bg-ink/15" />
            </div>
            <div className="mt-1.5 space-y-1">
              <Line w="w-full" /><Line w="w-10/12" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (id === "timeline") {
    return (
      <div className={frame}>
        <div className="h-[7px] w-1/2 rounded-sm bg-ink/85" />
        <div className="mt-1 h-[3px] w-1/3 rounded-full bg-ink/20" />
        <div className="mt-3 border-l border-accent/35 pl-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`relative ${i ? "mt-2.5" : ""}`}>
              <span className="absolute -left-[15px] top-0.5 h-2 w-2 rounded-full bg-accent" />
              <div className="h-[3px] w-10 rounded-full bg-ink/70" />
              <div className="mt-1 space-y-[3px]">
                <div className="h-[2px] w-full rounded-full bg-ink/12" />
                <div className="h-[2px] w-9/12 rounded-full bg-ink/12" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (id === "bold") {
    return (
      <div className={frame}>
        <div className="h-[10px] w-3/5 rounded-sm bg-ink/90" />
        <div className="mt-1.5 flex items-center gap-1">
          <span className="h-[6px] w-10 bg-ink" />
          <span className="h-[2px] w-8 rounded-full bg-ink/20" />
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="mt-2">
            <div className="flex items-center justify-between bg-ink px-1 py-0.5">
              <span className="h-[3px] w-8 rounded-full bg-white/80" />
              <span className="h-[2px] w-2 rounded-full bg-white/40" />
            </div>
            <div className="mt-1 space-y-[3px]">
              <div className="h-[2px] w-full rounded-full bg-ink/15" />
              <div className="h-[2px] w-10/12 rounded-full bg-ink/15" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={frame}>
      <div className="h-[2px] w-8 rounded-full bg-ink/25" />
      <div className="mt-1.5 h-[8px] w-2/3 rounded-sm bg-ink/85" />
      <div className="mt-1 h-[6px] w-1/4 rounded-full bg-accent/25" />
      <div className="mt-2 flex items-start justify-between gap-2">
        <div className="flex-1 space-y-1 pt-0.5">
          <Line w="w-full" /><Line w="w-5/6" />
        </div>
        <div className="w-1/3 rounded border border-line/70 p-1">
          <Line w="w-full" h="h-[2px]" /><div className="mt-1"><Line w="w-4/5" h="h-[2px]" /></div>
          <div className="mt-1 flex justify-end">
            <span className="h-4 w-3 rounded-sm bg-bg ring-1 ring-line/60" />
          </div>
        </div>
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="mt-2.5">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[5px] leading-none text-muted">0{i + 1}</span>
            <span className="h-[4px] w-12 rounded-full bg-ink/75" />
          </div>
          <div className="mt-1.5 space-y-1">
            <Line w="w-full" /><Line w="w-10/12" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function TemplateDialog({
  current, onApply, onClose,
}: {
  current: TemplateId; onApply: (id: TemplateId) => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState<TemplateId>(current);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true, onClose);

  const card = (t: ResumeTemplate) => {
    const active = picked === t.id;
    return (
      <button key={t.id} onClick={() => setPicked(t.id)}
        className={`group flex flex-col rounded-2xl border p-2.5 text-left transition ${
          active ? "border-accent bg-accent/[0.04] shadow-[inset_0_0_0_1px_rgba(0,113,227,0.35)]" : "border-line/70 bg-surface hover:border-accent/40 hover:bg-bg/60"
        }`}>
        <div className="relative">
          <MiniPreview id={t.id} />
          {active && (
            <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] font-bold text-white" aria-hidden>✓</span>
          )}
        </div>
        <div className="mt-2 flex items-baseline gap-1.5">
          <span className="text-[13px] font-semibold tracking-tight">{t.name}</span>
          {t.id === current && <span className="rounded-full bg-bg px-1.5 py-0.5 text-[9px] text-muted ring-1 ring-line/60">当前</span>}
        </div>
        <div className="mt-0.5 text-[10.5px] leading-snug text-muted">{t.tagline}</div>
      </button>
    );
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="选择简历模板" tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className="card rise flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden p-0 outline-none">
        <div className="flex items-start justify-between gap-3 border-b border-line/60 px-5 py-3.5">
          <div>
            <h3 className="text-base font-semibold tracking-tight">简历模板</h3>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">只改变排版与视觉，不改动任何简历内容；PDF 导出同样生效。</p>
          </div>
          <button onClick={onClose} className="shrink-0 text-muted hover:text-ink">✕</button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {TEMPLATES.map(card)}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            投递大厂或使用简历筛选系统时，优先选「极简单栏」；经历多、想压页数可选「紧凑一页」，创意类岗位可尝试「编辑质感」。模板按档案分别记忆，不会影响其他档案。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line/60 px-5 py-3">
          <span className="text-[11px] text-muted">当前选择：{TEMPLATES.find((t) => t.id === picked)?.name}</span>
          <div className="ml-auto flex gap-2">
            <button onClick={onClose} className="btn-ghost">取消</button>
            <button onClick={() => onApply(picked)} className="btn-primary">应用模板</button>
          </div>
        </div>
      </div>
    </div>
  );
}
