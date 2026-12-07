import { useEffect, useRef, useState } from "react";
import { useResumeStore } from "../../store/resume";
import { toast } from "../../store/ui";
import { LEVELS, newBullet, nextId } from "../../lib/types";
import { fileToPhoto } from "../../lib/photo";
import type { CustomItem, Resume, SkillItem, XMeta } from "../../lib/types";
import type { TemplateId } from "../../lib/resumeTemplate";

const serifFont = 'Georgia, "Songti SC", "SimSun", "Noto Serif SC", serif';
const warm = "#8a5f3a";
const techColor = "#0d7a6b";
const freshColor = "#2f7d5d";

const inp = "input";
const lab = "label";
const emptyMeta: XMeta = { schemaVersion: "1.0", profileId: "", updatedAt: "", hidden: [] };

// 用户常只填 randomglow.top / github.com/xxx，补协议才能点开
function withScheme(v: string): string {
  const t = v.trim();
  if (!t) return "";
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

function DefenseChip({ d }: { d?: { interrogated?: number; held?: number; broken?: number } }) {
  if (!d) return null;
  if ((d.broken ?? 0) > 0) {
    return (
      <span
        className="no-print ml-1.5 inline-flex shrink-0 items-center rounded-full bg-seal/10 px-1.5 py-0.5 text-[10px] font-semibold text-seal"
        title={`曾在拷打中被击穿 ${d.broken} 次，建议点开补强量化证据或适度降级`}
      >
        击穿 {d.broken}
      </span>
    );
  }
  if ((d.held ?? 0) > 0) {
    return (
      <span
        className="no-print ml-1.5 inline-flex shrink-0 items-center rounded-full bg-held/10 px-1.5 py-0.5 text-[10px] font-medium text-held"
        title={`曾在拷打中守住 ${d.held} 次`}
      >
        守住
      </span>
    );
  }
  return null;
}

function bulletsFromText(item: CustomItem, text: string) {
  const lines = text.split("\n").map((t) => t.trim()).filter(Boolean);
  const out = item.bullets.slice(0, lines.length).map((b, i) => ({ ...b, text: lines[i] }));
  for (let i = item.bullets.length; i < lines.length; i++) out.push({ ...newBullet(item.id, out), text: lines[i] });
  return out;
}

type BlockActions = {
  canUp?: boolean;
  canDown?: boolean;
  onUp?: () => void;
  onDown?: () => void;
  onDelete?: () => void;
  delLabel?: string;
};

function Block({
  id, editing, onEdit, onDone, actions, mobileHint = true, children, editor,
}: {
  id: string; editing: boolean; onEdit: (id: string) => void; onDone: () => void;
  actions?: BlockActions; mobileHint?: boolean; children: React.ReactNode; editor: React.ReactNode;
}) {
  const act = actions;
  return (
    <div
      data-editing={editing || undefined}
      onClick={editing ? undefined : () => onEdit(id)}
      className={`group relative rounded-lg transition ${
        editing ? "bg-accent/5 p-2 ring-2 ring-accent" : "cursor-pointer hover:bg-bg/60 hover:ring-1 hover:ring-accent/40"
      }`}
    >
      {!editing && (
        <>
          {mobileHint && (
            <span className="no-print absolute right-0 top-0.5 z-10 rounded-md border border-line bg-surface/90 p-0.5 shadow-sm sm:hidden">
              <button type="button" aria-label="编辑" onClick={(e) => { e.stopPropagation(); onEdit(id); }}
                className="relative block rounded px-1 py-0.5 text-[10px] leading-none text-accent after:absolute after:-inset-2 after:content-['']">✎</button>
            </span>
          )}
          <span onClick={(e) => e.stopPropagation()}
            className="no-print absolute -right-1 -top-3 z-10 hidden items-center gap-0.5 rounded-lg border border-line bg-surface p-0.5 shadow-sm sm:flex sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
            <button type="button" title="编辑" aria-label="编辑" onClick={() => onEdit(id)}
              className="rounded px-1.5 py-0.5 text-[10px] leading-none text-muted hover:bg-bg hover:text-accent">✎</button>
            {act?.onUp && (
              <button type="button" title="上移" aria-label="上移" disabled={!act.canUp} onClick={act.onUp}
                className="rounded px-1.5 py-0.5 text-[11px] leading-none text-muted hover:bg-bg hover:text-accent disabled:opacity-25">↑</button>
            )}
            {act?.onDown && (
              <button type="button" title="下移" aria-label="下移" disabled={!act.canDown} onClick={act.onDown}
                className="rounded px-1.5 py-0.5 text-[11px] leading-none text-muted hover:bg-bg hover:text-accent disabled:opacity-25">↓</button>
            )}
            {act?.onDelete && (
              <button type="button" title={`删除${act.delLabel ?? ""}`} aria-label={`删除${act.delLabel ?? ""}`} onClick={act.onDelete}
                className="rounded px-1.5 py-0.5 text-[10px] leading-none text-muted hover:bg-seal/10 hover:text-seal">✕</button>
            )}
          </span>
        </>
      )}
      {editing ? (
        <div onClick={(e) => e.stopPropagation()}>
          {editor}
          <div className="no-print mt-2 flex flex-wrap items-center gap-1.5 border-t border-dashed border-line/70 pt-2">
            <button onClick={onDone} className="rounded-full bg-accent px-3 py-0.5 text-[11px] font-medium text-white">完成</button>
            {act?.onUp && (
              <button type="button" disabled={!act.canUp} onClick={act.onUp}
                className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] text-muted transition hover:border-accent hover:text-accent disabled:opacity-30">↑ 上移</button>
            )}
            {act?.onDown && (
              <button type="button" disabled={!act.canDown} onClick={act.onDown}
                className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] text-muted transition hover:border-accent hover:text-accent disabled:opacity-30">↓ 下移</button>
            )}
            {act?.onDelete && (
              <button type="button" onClick={act.onDelete}
                className="ml-auto rounded-full border border-seal/30 px-2.5 py-0.5 text-[11px] text-seal transition hover:bg-seal/5">删除{act.delLabel ?? ""}</button>
            )}
          </div>
        </div>
      ) : (
        children
      )}
    </div>
  );
}

function SectionHead({ t, n, title, count, onAdd }: { t: TemplateId; n: string; title: string; count?: number; onAdd?: () => void }) {
  const plusCls = t === "bold"
    ? "border-white/40 text-white/80 hover:border-white hover:bg-white/15"
    : t === "ats"
      ? "border-ink/25 text-ink/60 hover:border-ink hover:bg-ink/5 hover:text-ink"
      : "border-line text-muted hover:border-accent hover:bg-accent/5 hover:text-accent";
  const plus = onAdd ? (
    <button type="button" onClick={(e) => { e.stopPropagation(); onAdd(); }} title={`添加${title}`} aria-label={`添加${title}`}
      className={`no-print relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-dashed text-[11px] font-medium leading-none transition after:absolute after:-inset-1.5 after:content-[''] ${plusCls}`}>＋</button>
  ) : null;
  if (t === "ats") {
    return (
      <h3 className="mt-6 mb-2 flex items-baseline gap-2 border-b-2 border-ink/80 pb-1 text-[13px] font-bold tracking-wide">
        {title}
        <span className="ml-auto">{plus}</span>
      </h3>
    );
  }
  if (t === "compact") {
    return (
      <h3 className="mt-5 mb-2 flex items-baseline gap-2 border-b border-ink/50 pb-1 text-[12.5px] font-bold tracking-wide">
        {title}
        <span className="ml-auto flex items-center gap-1.5">
          {count != null && <span className="text-[10px] font-normal text-muted">{count} 项</span>}
          {plus}
        </span>
      </h3>
    );
  }
  if (t === "tech") {
    return (
      <h3 className="mt-6 mb-2 flex items-baseline gap-2 border-b border-dashed border-ink/30 pb-1">
        <span className="font-mono text-[10px] font-semibold" style={{ color: techColor }}>{n} /</span>
        <span className="text-[13px] font-semibold tracking-tight">{title}</span>
        <span className="ml-auto flex items-center gap-1.5">
          {count != null && <span className="font-mono text-[10px] text-muted">[{count}]</span>}
          {plus}
        </span>
      </h3>
    );
  }
  if (t === "business") {
    return (
      <h3 className="mt-6 mb-2.5 flex items-baseline gap-2 border-l-[3px] border-accent pl-2 text-[13.5px] font-semibold tracking-tight">
        {title}
        <span className="ml-auto flex items-center gap-1.5">
          {count != null && <span className="text-[10px] font-normal text-muted">{count} 项</span>}
          {plus}
        </span>
      </h3>
    );
  }
  if (t === "academic") {
    return (
      <h3 className="mt-6 mb-2 flex items-baseline gap-2 border-b border-ink/25 pb-1 text-[13px] font-semibold tracking-[0.12em]" style={{ fontFamily: serifFont }}>
        {title}
        <span className="ml-auto">{plus}</span>
      </h3>
    );
  }
  if (t === "fresh") {
    return (
      <h3 className="mt-6 mb-2.5 flex items-center gap-2">
        <span className="h-2 w-2 rounded-full" style={{ background: freshColor }} aria-hidden />
        <span className="text-[13.5px] font-semibold tracking-tight">{title}</span>
        <span className="ml-auto flex items-center gap-1.5">
          {count != null && <span className="rounded-full bg-bg px-2 py-0.5 text-[10px] text-muted ring-1 ring-line/50">{count} 项</span>}
          {plus}
        </span>
      </h3>
    );
  }
  if (t === "editorial") {
    return (
      <h3 className="mt-7 mb-2.5 flex items-baseline gap-2.5">
        <span className="font-mono text-[10px] tracking-wider" style={{ color: warm }}>{n}</span>
        <span className="text-[13px] font-semibold tracking-wide text-ink" style={{ fontFamily: serifFont }}>{title}</span>
        <span className="h-px flex-1 bg-ink/15" />
        {count != null && <span className="text-[10px] text-muted">{count}</span>}
        {plus}
      </h3>
    );
  }
  if (t === "timeline") {
    return (
      <h3 className="mt-7 mb-3 flex items-center gap-2">
        <span className="h-2 w-2 rounded-full border-2 border-accent bg-surface" aria-hidden />
        <span className="text-[12px] font-semibold tracking-[0.16em] text-ink">{title}</span>
        <span className="h-px flex-1 bg-line" />
        {count != null && <span className="font-mono text-[10px] text-muted">{count}</span>}
        {plus}
      </h3>
    );
  }
  if (t === "bold") {
    return (
      <h3 className="mt-6 mb-3 flex items-center justify-between gap-3 bg-ink px-2.5 py-1">
        <span className="text-[12px] font-bold tracking-[0.06em] text-white">{title}</span>
        <span className="flex items-center gap-2 font-mono text-[10px] font-normal text-white/60">
          {n}{count != null ? ` · ${count}` : ""}
          {plus}
        </span>
      </h3>
    );
  }
  return (
    <h3 className="mt-7 mb-3 flex items-baseline gap-2 border-b border-line/60 pb-1.5 text-sm font-semibold tracking-tight">
      <span className="font-mono text-[10px] font-normal text-muted">{n}</span>
      {title}
      <span className="ml-auto flex items-center gap-1.5">
        {count != null && <span className="text-[10px] font-normal text-muted">{count} 项</span>}
        {plus}
      </span>
    </h3>
  );
}

export default function ResumeDocument({ width = 794, template = "classic" }: { width?: number; template?: TemplateId }) {
  const draft = useResumeStore((s) => s.draft);
  const setDraft = useResumeStore((s) => s.setDraft);
  const [editing, setEditing] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const close = () => setEditing(null);
    const open = (e: Event) => {
      const targetId = (e as CustomEvent<string>).detail;
      if (typeof targetId === "string" && targetId) startEdit(targetId);
    };
    window.addEventListener("resume-close-edit", close);
    window.addEventListener("resume-edit-item", open);
    return () => {
      window.removeEventListener("resume-close-edit", close);
      window.removeEventListener("resume-edit-item", open);
    };
  }, []);
  if (!draft) return null;
  const set = (fn: (r: Resume) => Resume) => setDraft(fn);
  const done = () => setEditing(null);
  const startEdit = (id: string) => {
    setEditing(id);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelector<HTMLElement>("[data-editing]")?.scrollIntoView({ block: "center", behavior: "smooth" });
    }));
  };

  const moveArr = <T,>(arr: T[], i: number, dir: -1 | 1): T[] => {
    const to = i + dir;
    if (to < 0 || to >= arr.length) return arr;
    const next = [...arr];
    next[i] = arr[to];
    next[to] = arr[i];
    return next;
  };

  const addEducation = () => {
    const id = nextId("ed", draft.education.map((x) => x.id));
    set((r) => ({ ...r, education: [...r.education, { id, school: "新学校", degree: "", major: "", start: "", end: "", gpa: "", courses: [], honors: [] }] }));
    startEdit(id);
  };
  const delEducation = (i: number) => {
    const item = draft.education[i];
    if (!item) return;
    if (editing === item.id) setEditing(null);
    set((r) => ({ ...r, education: r.education.filter((_, j) => j !== i) }));
    toast(`已删除「${item.school || "教育经历"}」`, { undo: () => set((r) => {
      const arr = [...r.education];
      arr.splice(Math.min(i, arr.length), 0, item);
      return { ...r, education: arr };
    }) });
  };
  const moveEducation = (i: number, dir: -1 | 1) =>
    set((r) => ({ ...r, education: moveArr(r.education, i, dir) }));

  const addSkill = () => {
    const id = nextId("sk", draft.skills.map((x) => x.id));
    set((r) => ({ ...r, skills: [...r.skills, { id, name: "新技能", claimedLevel: "了解", verifiedLevel: "", lastVerifiedAt: "", detail: "", "x-evidence": [] }] }));
    startEdit(id);
  };
  const delSkill = (i: number) => {
    const item = draft.skills[i];
    if (!item) return;
    if (editing === item.id) setEditing(null);
    set((r) => ({ ...r, skills: r.skills.filter((_, j) => j !== i) }));
    toast(`已删除技能「${item.name || "未命名"}」`, { undo: () => set((r) => {
      const arr = [...r.skills];
      arr.splice(Math.min(i, arr.length), 0, item);
      return { ...r, skills: arr };
    }) });
  };
  const moveSkill = (i: number, dir: -1 | 1) =>
    set((r) => ({ ...r, skills: moveArr(r.skills, i, dir) }));

  const addProject = () => {
    const id = nextId("pr", draft.projects.map((x) => x.id));
    set((r) => ({ ...r, projects: [...r.projects, { id, name: "新项目", stack: [], link: "", bullets: [] }] }));
    startEdit(id);
  };
  const delProject = (i: number) => {
    const item = draft.projects[i];
    if (!item) return;
    if (editing === item.id) setEditing(null);
    set((r) => ({ ...r, projects: r.projects.filter((_, j) => j !== i) }));
    toast(`已删除项目「${item.name || "未命名"}」`, { undo: () => set((r) => {
      const arr = [...r.projects];
      arr.splice(Math.min(i, arr.length), 0, item);
      return { ...r, projects: arr };
    }) });
  };
  const moveProject = (i: number, dir: -1 | 1) =>
    set((r) => ({ ...r, projects: moveArr(r.projects, i, dir) }));
  const addProjectBullet = (i: number) => {
    const p = draft.projects[i];
    if (!p) return;
    const bl = { ...newBullet(p.id, p.bullets), text: "请补充项目职责与量化指标（如提升 X%）" };
    set((r) => ({ ...r, projects: r.projects.map((x, j) => (j === i ? { ...x, bullets: [...x.bullets, bl] } : x)) }));
    startEdit(bl.id);
  };
  const delProjectBullet = (pi: number, bi: number) => {
    const p = draft.projects[pi];
    const bl = p?.bullets[bi];
    if (!p || !bl) return;
    if (editing === bl.id) setEditing(null);
    set((r) => ({ ...r, projects: r.projects.map((x, j) => (j === pi ? { ...x, bullets: x.bullets.filter((_, m) => m !== bi) } : x)) }));
    toast(`已删除「${bl.text.slice(0, 20) || "描述"}」`, { undo: () => set((r) => ({ ...r, projects: r.projects.map((x, j) => {
      if (j !== pi) return x;
      const arr = [...x.bullets];
      arr.splice(Math.min(bi, arr.length), 0, bl);
      return { ...x, bullets: arr };
    }) })) });
  };
  const moveProjectBullet = (pi: number, bi: number, dir: -1 | 1) =>
    set((r) => ({ ...r, projects: r.projects.map((x, j) => (j === pi ? { ...x, bullets: moveArr(x.bullets, bi, dir) } : x)) }));

  const addExperience = () => {
    const id = nextId("ex", draft.experience.map((x) => x.id));
    set((r) => ({ ...r, experience: [...r.experience, { id, org: "新公司", role: "", start: "", end: "", summary: "", bullets: [] }] }));
    startEdit(id);
  };
  const delExperience = (i: number) => {
    const item = draft.experience[i];
    if (!item) return;
    if (editing === item.id) setEditing(null);
    set((r) => ({ ...r, experience: r.experience.filter((_, j) => j !== i) }));
    toast(`已删除经历「${item.org || "未命名"}」`, { undo: () => set((r) => {
      const arr = [...r.experience];
      arr.splice(Math.min(i, arr.length), 0, item);
      return { ...r, experience: arr };
    }) });
  };
  const moveExperience = (i: number, dir: -1 | 1) =>
    set((r) => ({ ...r, experience: moveArr(r.experience, i, dir) }));
  const addExperienceBullet = (i: number) => {
    const e = draft.experience[i];
    if (!e) return;
    const bl = { ...newBullet(e.id, e.bullets), text: "请补充岗位职责与量化成果（如优化 QPS / 延迟）" };
    set((r) => ({ ...r, experience: r.experience.map((x, j) => (j === i ? { ...x, bullets: [...x.bullets, bl] } : x)) }));
    startEdit(bl.id);
  };
  const delExperienceBullet = (ei: number, bi: number) => {
    const e = draft.experience[ei];
    const bl = e?.bullets[bi];
    if (!e || !bl) return;
    if (editing === bl.id) setEditing(null);
    set((r) => ({ ...r, experience: r.experience.map((x, j) => (j === ei ? { ...x, bullets: x.bullets.filter((_, m) => m !== bi) } : x)) }));
    toast(`已删除「${bl.text.slice(0, 20) || "描述"}」`, { undo: () => set((r) => ({ ...r, experience: r.experience.map((x, j) => {
      if (j !== ei) return x;
      const arr = [...x.bullets];
      arr.splice(Math.min(bi, arr.length), 0, bl);
      return { ...x, bullets: arr };
    }) })) });
  };
  const moveExperienceBullet = (ei: number, bi: number, dir: -1 | 1) =>
    set((r) => ({ ...r, experience: r.experience.map((x, j) => (j === ei ? { ...x, bullets: moveArr(x.bullets, bi, dir) } : x)) }));
  const b = draft.basics;
  const photo = b.photo ?? "";
  const meta = draft["x-meta"] ?? emptyMeta;
  const hidden = new Set(meta.hidden ?? []);
  const customSections = draft.sections ?? [];
  const show = (key: string) => !hidden.has(key);

  let counter = 0;
  const num = () => String(++counter).padStart(2, "0");
  const nEdu = show("education") ? num() : "";
  const nSkills = show("skills") ? num() : "";
  const nProjects = show("projects") ? num() : "";
  const nExp = show("experience") ? num() : "";
  const customNums = customSections.map(() => num());

  const ageText = b.age ? (/岁$/.test(b.age) ? b.age : `${b.age} 岁`) : "—";
  const bulletCls = template === "ats" ? "text-ink/70" : template === "bold" ? "text-ink" : template === "editorial" || template === "tech" || template === "fresh" ? "" : "text-accent";
  const bulletStyle = template === "editorial" ? { color: warm } : template === "tech" ? { color: techColor } : template === "fresh" ? { color: freshColor } : undefined;
  const bulletGlyph = template === "ats" ? "•" : template === "editorial" ? "—" : template === "tech" ? "›" : template === "fresh" ? "•" : template === "timeline" ? "•" : template === "bold" ? "▪" : "▸";
  const bodyLeading = template === "compact" ? "leading-[1.62]" : "leading-[1.75]";
  const entryCls = (base: string) => template === "timeline"
    ? `${base} relative pl-5 before:absolute before:left-0 before:top-[7px] before:z-10 before:h-2 before:w-2 before:rounded-full before:bg-accent before:ring-2 before:ring-surface after:absolute after:bottom-0 after:left-[3.5px] after:top-[15px] after:w-px after:bg-accent/30`
    : base;

  // 填了描述按「类别：描述」整行排版，没填的仍用标签
  const detailedSkills = draft.skills.filter((s) => (s.detail ?? "").trim());
  const tagSkills = draft.skills.filter((s) => !(s.detail ?? "").trim());

  const skillBlock = (s: SkillItem, i: number) => (
    <Block key={s.id} id={s.id} editing={editing === s.id} onEdit={setEditing} onDone={done} mobileHint={false}
      actions={{ canUp: i > 0, canDown: i < draft.skills.length - 1, onUp: () => moveSkill(i, -1), onDown: () => moveSkill(i, 1), onDelete: () => delSkill(i), delLabel: "技能" }}
      editor={
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <input className={`${inp} flex-1`} value={s.name} placeholder="技能 / 类别" onChange={(e) => set((r) => ({ ...r, skills: r.skills.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))} />
            <select className="rounded-lg border border-line bg-bg px-2 py-1.5 text-sm outline-none focus:border-accent" value={s.claimedLevel} onChange={(e) => set((r) => ({ ...r, skills: r.skills.map((x, j) => (j === i ? { ...x, claimedLevel: e.target.value } : x)) }))}>
              {LEVELS.map((l) => <option key={l}>{l}</option>)}
            </select>
          </div>
          <textarea rows={2} className={`${inp} w-full`} value={s.detail ?? ""} placeholder="可选描述，如「熟悉 Milvus、BM25 混合检索与 Reranker 精排」。填写后整行显示为「类别：描述」" onChange={(e) => set((r) => ({ ...r, skills: r.skills.map((x, j) => (j === i ? { ...x, detail: e.target.value } : x)) }))} />
        </div>
      }>
      {s.detail?.trim() ? (
        <p className="text-[12.5px] leading-relaxed">
          <span className="font-semibold">{s.name}</span>
          <span className="text-muted">：</span>
          <span className="text-ink/85">{s.detail}</span>
        </p>
      ) : template === "ats" ? (
        <span className="text-[12.5px] leading-relaxed">
          {s.name}{tagSkills.indexOf(s) < tagSkills.length - 1 ? "、" : ""}
        </span>
      ) : template === "tech" ? (
        <span className="inline-flex items-center rounded border border-ink/15 bg-bg px-2 py-0.5 font-mono text-[10.5px]" style={{ color: techColor }}>{s.name}</span>
      ) : template === "fresh" ? (
        <span className="inline-flex items-center rounded-full px-3 py-1 text-[12px]" style={{ background: `${freshColor}14`, color: freshColor }}>{s.name}</span>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line/50 bg-bg px-3 py-1">
          <span className="font-medium">{s.name}</span>
        </span>
      )}
    </Block>
  );

  const pickPhoto = async (f?: File) => {
    if (!f) return;
    setPhotoBusy(true);
    try {
      const data = await fileToPhoto(f);
      set((r) => ({ ...r, basics: { ...r.basics, photo: data } }));
    } catch (e) {
      toast(e instanceof Error ? e.message : "照片处理失败", { tone: "warn" });
    } finally {
      setPhotoBusy(false);
    }
  };

  const linksRow = (extra = "") =>
    b.website || b.github ? (
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${extra}`}>
        {b.website && (
          <a href={withScheme(b.website)} target="_blank" rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted transition hover:text-accent">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="shrink-0">
              <circle cx="12" cy="12" r="9" />
              <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
            </svg>
            <span className="break-all font-mono">{b.website}</span>
          </a>
        )}
        {b.github && (
          <a href={withScheme(b.github)} target="_blank" rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted transition hover:text-accent">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
              <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
            </svg>
            <span className="break-all font-mono">{b.github}</span>
          </a>
        )}
      </div>
    ) : null;

  const photoSlot = (shape: "portrait" | "square" | "small" | "circle" = "portrait") => {
    const sizeCls = shape === "square" ? "h-[110px] w-[92px]" : shape === "small" ? "h-[92px] w-[66px]" : shape === "circle" ? "h-24 w-24" : "h-[118px] w-[84px]";
    const radiusCls = shape === "square" ? "rounded-sm" : shape === "circle" ? "rounded-full" : shape === "small" ? "rounded-md" : "rounded-lg";
    const tiny = shape === "small" || shape === "circle";
    return (
    <div className={`group/photo relative shrink-0 ${sizeCls}`} onClick={(e) => e.stopPropagation()}>
      <input ref={fileRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void pickPhoto(f); }} />
      {photo ? (
        <>
          <img src={photo} alt="一寸照片" className={`h-full w-full border border-line/60 bg-bg object-cover ${radiusCls}`} />
          <div className="no-print absolute inset-x-1 bottom-1 flex justify-center gap-1 rounded-full bg-surface/95 px-1 py-0.5 text-[9px] font-medium opacity-100 shadow-sm ring-1 ring-line/60 transition sm:opacity-0 sm:group-hover/photo:opacity-100">
            <button onClick={() => fileRef.current?.click()} className="rounded px-1.5 py-0.5 text-accent hover:bg-accent/10">更换</button>
            <button onClick={() => set((r) => ({ ...r, basics: { ...r.basics, photo: "" } }))} className="rounded px-1.5 py-0.5 text-seal hover:bg-seal/10">删除</button>
          </div>
        </>
      ) : (
        <button type="button" onClick={() => fileRef.current?.click()} disabled={photoBusy}
          className={`no-print flex h-full w-full flex-col items-center justify-center border border-dashed border-line bg-bg/50 text-muted transition hover:border-accent hover:text-accent disabled:opacity-60 ${radiusCls}`}>
          <svg width={tiny ? 16 : 20} height={tiny ? 16 : 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <circle cx="12" cy="8.5" r="3.2" />
            <path d="M5.5 19c1.4-3.3 3.7-5 6.5-5s5.1 1.7 6.5 5" strokeLinecap="round" />
          </svg>
          <span className="mt-1 text-[10px]">{photoBusy ? "处理中…" : tiny ? "照片" : "上传照片"}</span>
          {!tiny && <span className="text-[9px] text-muted/70">一寸 · 5:7</span>}
        </button>
      )}
    </div>
    );
  };

  const updateItem = (sid: string, iid: string, patch: Partial<CustomItem>) =>    set((r) => ({
      ...r,
      sections: (r.sections ?? []).map((s) =>
        s.id === sid ? { ...s, items: s.items.map((it) => (it.id === iid ? { ...it, ...patch } : it)) } : s,
      ),
    }));

  const addItem = (sid: string) => {
    const sec = (draft.sections ?? []).find((s) => s.id === sid);
    if (!sec) return;
    const item: CustomItem = { id: nextId(`${sid}-i`, sec.items.map((x) => x.id)), heading: "新条目", sub: "", meta: "", bullets: [] };
    set((r) => ({
      ...r,
      sections: (r.sections ?? []).map((s) => (s.id === sid ? { ...s, items: [...s.items, item] } : s)),
    }));
    startEdit(item.id);
  };

  const removeItem = (sid: string, iid: string) => {
    const sec = (draft.sections ?? []).find((s) => s.id === sid);
    const idx = sec ? sec.items.findIndex((x) => x.id === iid) : -1;
    if (!sec || idx < 0) return;
    const item = sec.items[idx];
    if (editing === iid) setEditing(null);
    set((r) => ({
      ...r,
      sections: (r.sections ?? []).map((s) => (s.id === sid ? { ...s, items: s.items.filter((x) => x.id !== iid) } : s)),
    }));
    toast(`已删除「${item.heading || "条目"}」`, { undo: () => set((r) => ({ ...r, sections: (r.sections ?? []).map((s) => {
      if (s.id !== sid) return s;
      const arr = [...s.items];
      arr.splice(Math.min(idx, arr.length), 0, item);
      return { ...s, items: arr };
    }) })) });
  };

  const moveItem = (sid: string, iid: string, dir: -1 | 1) =>
    set((r) => ({
      ...r,
      sections: (r.sections ?? []).map((s) => {
        if (s.id !== sid) return s;
        const i = s.items.findIndex((x) => x.id === iid);
        return i < 0 ? s : { ...s, items: moveArr(s.items, i, dir) };
      }),
    }));

  return (
    <div className={`print-area mx-auto rounded-2xl border border-white bg-white px-4 py-6 text-[13px] text-ink sm:px-10 sm:py-9 ${bodyLeading} shadow-[0_12px_15px_-8px_rgba(15,35,70,0.12)]`} style={{ maxWidth: width }}>
      {/* 基本信息 */}
      <Block id="basics" editing={editing === "basics"} onEdit={setEditing} onDone={done}
        editor={
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block"><span className={lab}>姓名</span><input className={inp} value={b.name} onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, name: e.target.value } }))} /></label>
            <label className="block"><span className={lab}>求职方向</span><input className={inp} value={b.label} onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, label: e.target.value } }))} /></label>
            <label className="block"><span className={lab}>邮箱</span><input className={inp} value={b.email} onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, email: e.target.value } }))} /></label>
            <label className="block"><span className={lab}>电话</span><input className={inp} value={b.phone} onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, phone: e.target.value } }))} /></label>
            <label className="block"><span className={lab}>性别</span><input className={inp} value={b.gender} placeholder="如 男 / 女" onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, gender: e.target.value } }))} /></label>
            <label className="block"><span className={lab}>年龄</span><input className={inp} value={b.age} placeholder="如 22" onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, age: e.target.value } }))} /></label>
            <label className="block"><span className={lab}>个人网站（可选）</span><input className={inp} value={b.website ?? ""} placeholder="如 randomglow.top" onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, website: e.target.value } }))} /></label>
            <label className="block"><span className={lab}>GitHub（可选）</span><input className={inp} value={b.github ?? ""} placeholder="如 github.com/xxx" onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, github: e.target.value } }))} /></label>
            <label className="block sm:col-span-2">
              <span className={lab}>个人简介（可选）</span>
              <textarea rows={3} className={`${inp} w-full`} value={b.summary ?? ""} placeholder="一两句话介绍背景与求职方向，会显示在简历头部" onChange={(e) => set((r) => ({ ...r, basics: { ...r.basics, summary: e.target.value } }))} />
            </label>
          </div>
        }>
        {template === "ats" ? (
          <div className="border-b-2 border-ink/80 pb-4">
            <h2 className="text-[30px] font-bold leading-tight tracking-tight">{b.name || "（未命名）"}</h2>
            <p className="mt-1 text-[13px] font-medium text-ink/75">{b.label || "待填写求职方向"}</p>
            <p className="mt-2 text-[11.5px] leading-relaxed text-ink/70">
              {[b.email, b.phone, b.gender && `性别：${b.gender}`, b.age && `年龄：${ageText}`].filter(Boolean).join("　|　")}
            </p>
            {linksRow("mt-1")}
            {b.summary && <p className="mt-3 text-[12px] leading-relaxed text-ink/80">{b.summary}</p>}
          </div>
        ) : template === "compact" ? (
          <div className="border-b border-line pb-3">
            <div className="flex items-start justify-between gap-6">
              <div className="min-w-0">
                <h2 className="text-[26px] font-semibold leading-tight tracking-tight">{b.name || "（未命名）"}</h2>
                <div className="mt-0.5 text-[12.5px] text-ink/75">{b.label || "待填写求职方向"}</div>
                <p className="mt-1 text-[11px] text-muted">
                  {[b.email, b.phone, b.gender && `性别 ${b.gender}`, b.age && `年龄 ${ageText}`].filter(Boolean).join("　·　")}
                </p>
                {linksRow("mt-1")}
              </div>
              {photoSlot("small")}
            </div>
            {b.summary && <p className="mt-2 text-[11.5px] leading-[1.6] text-ink/75">{b.summary}</p>}
          </div>
        ) : template === "tech" ? (
          <div className="border-b border-dashed border-ink/30 pb-3">
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
              <div className="min-w-0">
                <h2 className="text-[30px] font-bold leading-tight tracking-tight">{b.name || "（未命名）"}</h2>
                <div className="mt-1 font-mono text-[11.5px]">
                  <span className="font-semibold" style={{ color: techColor }}>// </span>
                  <span className="text-ink/80">{b.label || "待填写求职方向"}</span>
                </div>
                <p className="mt-2 font-mono text-[10.5px] text-muted">
                  {[b.email, b.phone, b.gender && `性别 ${b.gender}`, b.age && `年龄 ${ageText}`].filter(Boolean).join("  |  ")}
                </p>
                {linksRow("mt-1")}
              </div>
              {photoSlot()}
            </div>
            {b.summary && <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink/75">{b.summary}</p>}
          </div>
        ) : template === "business" ? (
          <div className="border-b border-line pb-5">
            <div className="mb-3 flex items-center gap-2 text-[10px] font-semibold tracking-[0.22em] text-muted">
              <span className="h-[3px] w-8 bg-accent" aria-hidden />
              RESUME · 求职简历
            </div>
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
              <div className="min-w-0">
                <h2 className="text-[31px] font-semibold leading-tight tracking-tight">{b.name || "（未命名）"}</h2>
                <div className="mt-1.5 flex items-center gap-2 text-[13px] text-ink/80">
                  <span className="h-px w-5 bg-accent" aria-hidden />
                  {b.label || "待填写求职方向"}
                </div>
                {linksRow("mt-2")}
              </div>
              <div className="flex items-start gap-4">
                <div className="space-y-1 border-l-2 border-line/60 pl-3 text-[11.5px] leading-relaxed text-ink/80">
                  <div><span className="mr-1 text-muted">邮箱</span>{b.email || "—"}</div>
                  <div><span className="mr-1 text-muted">电话</span>{b.phone || "—"}</div>
                  <div><span className="mr-1 text-muted">性别</span>{b.gender || "—"}</div>
                  <div><span className="mr-1 text-muted">年龄</span>{ageText}</div>
                </div>
                {photoSlot()}
              </div>
            </div>
            {b.summary && (
              <p className="mt-4 border-l-2 border-accent/40 pl-3 text-[12px] leading-relaxed text-ink/75">{b.summary}</p>
            )}
          </div>
        ) : template === "academic" ? (
          <div className="border-b-[3px] border-double border-ink/40 pb-5 text-center">
            <h2 className="text-[30px] leading-tight tracking-[0.18em]" style={{ fontFamily: serifFont }}>{b.name || "（未命名）"}</h2>
            <p className="mt-1.5 text-[12.5px] tracking-[0.06em] text-ink/75">{b.label || "待填写求职方向"}</p>
            <p className="mt-2 text-[11px] text-muted">
              {[b.email, b.phone, b.gender && `性别 ${b.gender}`, b.age && `年龄 ${ageText}`].filter(Boolean).join("　·　")}
            </p>
            {linksRow("mt-1.5 justify-center")}
            {b.summary && (
              <p className="mx-auto mt-3 max-w-[88%] text-[12px] leading-relaxed text-ink/75">{b.summary}</p>
            )}
          </div>
        ) : template === "fresh" ? (
          <div className="border-b border-line pb-4">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
              <div className="min-w-0">
                <h2 className="text-[30px] font-semibold leading-tight tracking-tight">{b.name || "（未命名）"}</h2>
                <div className="mt-2 inline-flex items-center rounded-full bg-bg px-3 py-1 text-[12px] font-medium ring-1 ring-line/60" style={{ color: freshColor }}>
                  {b.label || "待填写求职方向"}
                </div>
                <p className="mt-2 text-[11px] text-muted">
                  {[b.email, b.phone, b.gender && `性别 ${b.gender}`, b.age && `年龄 ${ageText}`].filter(Boolean).join("　·　")}
                </p>
                {linksRow("mt-1")}
              </div>
              {photoSlot("circle")}
            </div>
            {b.summary && (
              <p className="mt-3 pl-3 text-[12px] leading-relaxed text-ink/75" style={{ borderLeft: `2px solid ${freshColor}66` }}>{b.summary}</p>
            )}
          </div>
        ) : template === "editorial" ? (
          <div className="border-b border-ink/15 pb-5">
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
              <div className="min-w-0">
                <div className="h-[3px] w-7" style={{ background: warm }} aria-hidden />
                <h2 className="mt-2 text-[36px] leading-none tracking-[0.02em]" style={{ fontFamily: serifFont }}>{b.name || "（未命名）"}</h2>
                <div className="mt-2 text-[12.5px] tracking-[0.16em]" style={{ color: warm }}>{b.label || "待填写求职方向"}</div>
                <p className="mt-2 text-[11px] text-muted">
                  {[b.email, b.phone, b.gender && `性别 ${b.gender}`, b.age && `年龄 ${ageText}`].filter(Boolean).join("　·　")}
                </p>
                {linksRow("mt-1")}
              </div>
              {photoSlot("square")}
            </div>
            {b.summary && (
              <p className="mt-4 pl-3 text-[12px] leading-relaxed text-ink/75" style={{ borderLeft: `2px solid ${warm}66` }}>{b.summary}</p>
            )}
          </div>
        ) : template === "timeline" ? (
          <div className="border-b border-line pb-4">
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
              <div className="min-w-0">
                <h2 className="text-[30px] font-semibold leading-tight tracking-tight">{b.name || "（未命名）"}</h2>
                <div className="mt-1 text-[12.5px] text-ink/75">{b.label || "待填写求职方向"}</div>
                <p className="mt-1.5 text-[11px] text-muted">
                  {[b.email, b.phone, b.gender && `性别 ${b.gender}`, b.age && `年龄 ${ageText}`].filter(Boolean).join("　·　")}
                </p>
                {linksRow("mt-1")}
              </div>
              {photoSlot()}
            </div>
            {b.summary && <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink/75">{b.summary}</p>}
          </div>
        ) : template === "bold" ? (
          <div className="border-b-4 border-ink pb-4">
            <h2 className="text-[38px] font-extrabold leading-[1.05] tracking-[-0.02em]">{b.name || "（未命名）"}</h2>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="bg-ink px-2.5 py-0.5 text-[12px] font-semibold text-white">{b.label || "待填写求职方向"}</span>
              <span className="text-[11px] text-muted">{[b.email, b.phone].filter(Boolean).join("　")}</span>
              <span className="text-[11px] text-muted">{[b.gender, b.age && ageText].filter(Boolean).join("　·　")}</span>
            </div>
            {linksRow("mt-2")}
            {b.summary && <p className="mt-3 text-[12px] leading-relaxed text-ink/80">{b.summary}</p>}
          </div>
        ) : (
          <div className="border-b border-line pb-5">
            <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-[0.24em] text-muted">求职档案 · Dossier</div>
                <h2 className="mt-2 text-[32px] font-semibold leading-[1.12] tracking-tight sm:text-[34px]">{b.name || "（未命名）"}</h2>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center rounded-full bg-accent/10 px-3 py-1 text-[13px] font-medium text-accent">
                    {b.label || "待填写求职方向"}
                  </span>
                </div>
                {linksRow("mt-2")}
              </div>
              <div className="flex w-full flex-wrap items-start justify-between gap-3 sm:w-auto sm:flex-nowrap sm:justify-end sm:gap-4">
                <div className="min-w-0 flex-1 rounded-xl border border-line/50 bg-bg/60 px-3.5 py-2.5 sm:w-auto sm:min-w-[220px] sm:max-w-[300px] sm:px-4 sm:py-3">
                  <div className="flex items-baseline gap-2">
                    <span className="w-8 shrink-0 text-[10px] font-medium text-muted">邮箱</span>
                    <span className="break-all font-mono text-[12px] text-ink/85">{b.email || "—"}</span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="w-8 shrink-0 text-[10px] font-medium text-muted">电话</span>
                    <span className="font-mono text-[12px] text-ink/85">{b.phone || "—"}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line/50 pt-2">
                    <div className="flex items-baseline gap-2">
                      <span className="w-8 shrink-0 text-[10px] font-medium text-muted">性别</span>
                      <span className="text-[12.5px] text-ink/85">{b.gender || "—"}</span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="w-8 shrink-0 text-[10px] font-medium text-muted">年龄</span>
                      <span className="text-[12.5px] text-ink/85">{ageText}</span>
                    </div>
                  </div>
                </div>
                {photoSlot()}
              </div>
            </div>
            {b.summary && (
              <p className="mt-4 border-l-2 border-accent/40 pl-3 text-[12px] leading-relaxed text-ink/75">{b.summary}</p>
            )}
          </div>
        )}
      </Block>

      {/* 教育 */}
      {show("education") && (
        <>
          <SectionHead t={template} n={nEdu} title="教育经历" count={draft.education.length} onAdd={addEducation} />
          {draft.education.map((e, i) => (
            <div key={e.id} data-pdf-keep className={entryCls("")}>
            <Block id={e.id} editing={editing === e.id} onEdit={setEditing} onDone={done}
              actions={{ canUp: i > 0, canDown: i < draft.education.length - 1, onUp: () => moveEducation(i, -1), onDown: () => moveEducation(i, 1), onDelete: () => delEducation(i), delLabel: "教育" }}
              editor={
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <input className={inp} value={e.school} placeholder="学校" onChange={(ev) => set((r) => ({ ...r, education: r.education.map((x, j) => (j === i ? { ...x, school: ev.target.value } : x)) }))} />
                  <input className={inp} value={e.degree} placeholder="学历" onChange={(ev) => set((r) => ({ ...r, education: r.education.map((x, j) => (j === i ? { ...x, degree: ev.target.value } : x)) }))} />
                  <input className={inp} value={e.major} placeholder="专业" onChange={(ev) => set((r) => ({ ...r, education: r.education.map((x, j) => (j === i ? { ...x, major: ev.target.value } : x)) }))} />
                  <div className="flex gap-1.5">
                    <input className={inp} value={e.start} placeholder="起" onChange={(ev) => set((r) => ({ ...r, education: r.education.map((x, j) => (j === i ? { ...x, start: ev.target.value } : x)) }))} />
                    <input className={inp} value={e.end} placeholder="止" onChange={(ev) => set((r) => ({ ...r, education: r.education.map((x, j) => (j === i ? { ...x, end: ev.target.value } : x)) }))} />
                  </div>
                  <input className={inp} value={e.gpa} placeholder="GPA / 排名（可选）" onChange={(ev) => set((r) => ({ ...r, education: r.education.map((x, j) => (j === i ? { ...x, gpa: ev.target.value } : x)) }))} />
                  <input className={inp} value={e.courses.join(", ")} placeholder="主修课程, 逗号分隔" onChange={(ev) => set((r) => ({ ...r, education: r.education.map((x, j) => (j === i ? { ...x, courses: ev.target.value.split(/[,，]/).map((t) => t.trim()).filter(Boolean) } : x)) }))} />
                  <input className={`${inp} sm:col-span-2`} value={e.honors.join(", ")} placeholder="荣誉奖项, 逗号分隔" onChange={(ev) => set((r) => ({ ...r, education: r.education.map((x, j) => (j === i ? { ...x, honors: ev.target.value.split(/[,，]/).map((t) => t.trim()).filter(Boolean) } : x)) }))} />
                </div>
              }>
              <div className="mb-1 flex items-baseline justify-between gap-2 pr-7 sm:pr-0">
                <div className="min-w-0 flex-1">
                  <span className="font-medium">{e.school}</span>
                  {(e.degree || e.major) && <span className="ml-2 text-muted">{[e.degree, e.major].filter(Boolean).join(" · ")}</span>}
                </div>
                {(e.start || e.end) && <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-muted">{[e.start, e.end].filter(Boolean).join(" ~ ")}</span>}
              </div>
              {(e.gpa || e.courses.length > 0 || e.honors.length > 0) && (
                <div className="space-y-0.5 pl-1 text-[11px] leading-relaxed text-muted">
                  {e.gpa && <div>GPA / 排名：{e.gpa}</div>}
                  {e.courses.length > 0 && <div>主修课程：{e.courses.join(" / ")}</div>}
                  {e.honors.length > 0 && <div>荣誉奖项：{e.honors.join("；")}</div>}
                </div>
              )}
            </Block>
            </div>
          ))}
          <button onClick={addEducation} className="no-print inline-flex items-center gap-1 rounded-full border border-dashed border-line px-3 py-1 text-xs font-medium text-accent transition hover:border-accent hover:bg-accent/5">＋ 教育</button>
        </>
      )}

      {/* 技能 */}
      {show("skills") && (
        <>
          <SectionHead t={template} n={nSkills} title="技能清单" count={draft.skills.length} onAdd={addSkill} />
          {detailedSkills.length > 0 && (
            <div className="space-y-1">
              {detailedSkills.map((s) => (
                <div key={s.id} data-pdf-keep>{skillBlock(s, draft.skills.indexOf(s))}</div>
              ))}
            </div>
          )}
          <div className={`flex flex-wrap ${template === "ats" ? "gap-x-0 gap-y-1" : "gap-2"} ${detailedSkills.length > 0 ? "mt-2" : ""}`} data-pdf-keep>
            {tagSkills.map((s) => skillBlock(s, draft.skills.indexOf(s)))}
            <button onClick={addSkill} className="no-print inline-flex items-center gap-1 rounded-full border border-dashed border-line px-3 py-1 text-xs font-medium text-accent transition hover:border-accent hover:bg-accent/5">＋ 技能</button>
          </div>
        </>
      )}

      {/* 项目 */}
      {show("projects") && (
        <>
          <SectionHead t={template} n={nProjects} title="项目经历" count={draft.projects.length} onAdd={addProject} />
          {draft.projects.map((p, i) => (
            <div key={p.id} className={entryCls("print-entry mb-3")}>
              <Block id={p.id} editing={editing === p.id} onEdit={setEditing} onDone={done}
                actions={{ canUp: i > 0, canDown: i < draft.projects.length - 1, onUp: () => moveProject(i, -1), onDown: () => moveProject(i, 1), onDelete: () => delProject(i), delLabel: "项目" }}
                editor={
                  <div className="space-y-1.5">
                    <input className={inp} value={p.name} onChange={(e) => set((r) => ({ ...r, projects: r.projects.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))} />
                    <input className={inp} value={p.stack.join(", ")} placeholder="技术栈, 逗号分隔" onChange={(e) => set((r) => ({ ...r, projects: r.projects.map((x, j) => (j === i ? { ...x, stack: e.target.value.split(/[,，]/).map((t) => t.trim()).filter(Boolean) } : x)) }))} />
                    <input className={inp} value={p.link} placeholder="项目链接（可选）" onChange={(e) => set((r) => ({ ...r, projects: r.projects.map((x, j) => (j === i ? { ...x, link: e.target.value } : x)) }))} />
                  </div>
                }>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 pr-7 sm:pr-0">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-semibold">{p.name}</span>
                    {p.link && <a href={withScheme(p.link)} target="_blank" rel="noreferrer" className="text-[10px] text-accent hover:underline">链接 ↗</a>}
                  </div>
                  {p.stack.length > 0 && (
                    <span className="flex flex-wrap gap-1 sm:ml-auto">
                      {p.stack.map((t) => <span key={t} className="rounded-full bg-bg px-2 py-0.5 font-mono text-[10px] text-muted">{t}</span>)}
                    </span>
                  )}
                </div>
              </Block>
              <ul className="mt-1.5 space-y-1.5 pl-1">
                {p.bullets.map((bl, j) => (
                  <li key={bl.id}>
                    <Block id={bl.id} editing={editing === bl.id} onEdit={setEditing} onDone={done}
                      actions={{ canUp: j > 0, canDown: j < p.bullets.length - 1, onUp: () => moveProjectBullet(i, j, -1), onDown: () => moveProjectBullet(i, j, 1), onDelete: () => delProjectBullet(i, j), delLabel: "描述" }}
                      mobileHint={false}
                      editor={
                        <textarea rows={2} className={`${inp} w-full`} value={bl.text} onChange={(e) => set((r) => ({ ...r, projects: r.projects.map((x, k) => (k === i ? { ...x, bullets: x.bullets.map((y, m) => (m === j ? { ...y, text: e.target.value } : y)) } : x)) }))} />
                      }>
                      <span className="flex items-start gap-2">
                        <span className={bulletCls} style={bulletStyle}>{bulletGlyph}</span>
                        <span className="min-w-0 flex-1">{bl.text}<DefenseChip d={bl["x-defense"]} /></span>
                      </span>
                    </Block>
                  </li>
                ))}
                <li className="no-print"><button onClick={() => addProjectBullet(i)} className="inline-flex items-center gap-1 text-xs text-accent hover:underline">＋ 添加描述</button></li>
              </ul>
            </div>
          ))}
          <button onClick={addProject} className="no-print inline-flex items-center gap-1 rounded-full border border-dashed border-line px-3 py-1 text-xs font-medium text-accent transition hover:border-accent hover:bg-accent/5">＋ 项目</button>
        </>
      )}

      {/* 工作经历 */}
      {show("experience") && (
        <>
          <SectionHead t={template} n={nExp} title="工作经历" count={draft.experience.length} onAdd={addExperience} />
          {draft.experience.map((e, i) => (
            <div key={e.id} className={entryCls("print-entry mb-3")}>
              <Block id={e.id} editing={editing === e.id} onEdit={setEditing} onDone={done}
                actions={{ canUp: i > 0, canDown: i < draft.experience.length - 1, onUp: () => moveExperience(i, -1), onDown: () => moveExperience(i, 1), onDelete: () => delExperience(i), delLabel: "经历" }}
                editor={
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <input className={inp} value={e.org} placeholder="公司" onChange={(ev) => set((r) => ({ ...r, experience: r.experience.map((x, j) => (j === i ? { ...x, org: ev.target.value } : x)) }))} />
                    <input className={inp} value={e.role} placeholder="职位" onChange={(ev) => set((r) => ({ ...r, experience: r.experience.map((x, j) => (j === i ? { ...x, role: ev.target.value } : x)) }))} />
                    <input className={inp} value={e.start} placeholder="起" onChange={(ev) => set((r) => ({ ...r, experience: r.experience.map((x, j) => (j === i ? { ...x, start: ev.target.value } : x)) }))} />
                    <input className={inp} value={e.end} placeholder="止" onChange={(ev) => set((r) => ({ ...r, experience: r.experience.map((x, j) => (j === i ? { ...x, end: ev.target.value } : x)) }))} />
                    <input className={`${inp} sm:col-span-2`} value={e.summary} placeholder="一句话业务 / 团队背景（可选）" onChange={(ev) => set((r) => ({ ...r, experience: r.experience.map((x, j) => (j === i ? { ...x, summary: ev.target.value } : x)) }))} />
                  </div>
                }>
                <div className="flex items-baseline justify-between gap-2 pr-7 sm:pr-0">
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold">{e.org}</span>
                    {e.role && <span className="ml-2 text-muted">{e.role}</span>}
                  </div>
                  {(e.start || e.end) && <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-muted">{[e.start, e.end].filter(Boolean).join(" ~ ")}</span>}
                </div>
                {e.summary && <p className="mt-0.5 pl-1 text-[11px] leading-relaxed text-muted">{e.summary}</p>}
              </Block>
              <ul className="mt-1.5 space-y-1.5 pl-1">
                {e.bullets.map((bl, j) => (
                  <li key={bl.id}>
                    <Block id={bl.id} editing={editing === bl.id} onEdit={setEditing} onDone={done}
                      actions={{ canUp: j > 0, canDown: j < e.bullets.length - 1, onUp: () => moveExperienceBullet(i, j, -1), onDown: () => moveExperienceBullet(i, j, 1), onDelete: () => delExperienceBullet(i, j), delLabel: "描述" }}
                      mobileHint={false}
                      editor={
                        <textarea rows={2} className={`${inp} w-full`} value={bl.text} onChange={(ev) => set((r) => ({ ...r, experience: r.experience.map((x, k) => (k === i ? { ...x, bullets: x.bullets.map((y, m) => (m === j ? { ...y, text: ev.target.value } : y)) } : x)) }))} />
                      }>
                      <span className="flex items-start gap-2">
                        <span className={bulletCls} style={bulletStyle}>{bulletGlyph}</span>
                        <span className="min-w-0 flex-1">{bl.text}<DefenseChip d={bl["x-defense"]} /></span>
                      </span>
                    </Block>
                  </li>
                ))}
                <li className="no-print"><button onClick={() => addExperienceBullet(i)} className="inline-flex items-center gap-1 text-xs text-accent hover:underline">＋ 添加描述</button></li>
              </ul>
            </div>
          ))}
          <button onClick={addExperience} className="no-print inline-flex items-center gap-1 rounded-full border border-dashed border-line px-3 py-1 text-xs font-medium text-accent transition hover:border-accent hover:bg-accent/5">＋ 经历</button>
        </>
      )}

      {/* 自定义模块 */}
      {customSections.map((s, si) => (
        <div key={s.id}>
          <SectionHead t={template} n={customNums[si]} title={s.title || "未命名模块"} count={s.items.length} onAdd={() => addItem(s.id)} />
          {s.items.length === 0 && (
            <p className="no-print mb-2 text-[11px] text-muted">还没有条目：点标题右侧「＋」或下方「＋ 条目」添加，或回「模块」里重命名 / 删除本模块。</p>
          )}
          {s.items.map((it, ii) => {
            const bullets = it.bullets.filter((x) => x.text.trim());
            return (
              <div key={it.id} className={entryCls("print-entry mb-2.5")} data-pdf-keep>
                <Block id={it.id} editing={editing === it.id} onEdit={setEditing} onDone={done}
                  actions={{ canUp: ii > 0, canDown: ii < s.items.length - 1, onUp: () => moveItem(s.id, it.id, -1), onDown: () => moveItem(s.id, it.id, 1), onDelete: () => removeItem(s.id, it.id), delLabel: "条目" }}
                  editor={
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <input className={inp} value={it.heading} placeholder="标题，如 一等奖学金" onChange={(ev) => updateItem(s.id, it.id, { heading: ev.target.value })} />
                        <input className={inp} value={it.sub} placeholder="副标题（可选）" onChange={(ev) => updateItem(s.id, it.id, { sub: ev.target.value })} />
                        <input className={`${inp} sm:col-span-2`} value={it.meta} placeholder="时间 / 说明（可选），如 2023.09" onChange={(ev) => updateItem(s.id, it.id, { meta: ev.target.value })} />
                      </div>
                      <textarea rows={3} className={inp} value={it.bullets.map((x) => x.text).join("\n")}
                        placeholder="一行一条描述，回车换行即新增"
                        onChange={(ev) => updateItem(s.id, it.id, { bullets: bulletsFromText(it, ev.target.value) })} />
                    </div>
                  }>
                  <div className="flex items-baseline justify-between gap-2 pr-7 sm:pr-0">
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold">{it.heading || "（未命名条目）"}</span>
                      {it.sub && <span className="ml-2 text-muted">{it.sub}</span>}
                    </div>
                    {it.meta && <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-muted">{it.meta}</span>}
                  </div>
                  {bullets.length > 0 && (
                    <ul className="mt-1 space-y-1 pl-1">
                      {bullets.map((bl) => (
                        <li key={bl.id} className="flex gap-2"><span className={bulletCls} style={bulletStyle}>{bulletGlyph}</span><span>{bl.text}</span></li>
                      ))}
                    </ul>
                  )}
                </Block>
              </div>
            );
          })}
          <button onClick={() => addItem(s.id)} className="no-print mb-1 inline-flex items-center gap-1 rounded-full border border-dashed border-line px-3 py-1 text-xs font-medium text-accent transition hover:border-accent hover:bg-accent/5">＋ 条目</button>
        </div>
      ))}
    </div>
  );
}
