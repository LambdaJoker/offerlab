import type { Resume } from "./types";

export interface DiffRow { kind: "add" | "del" | "mod"; text: string; from?: string; to?: string }
export interface DiffGroup { title: string; rows: DiffRow[] }

const B_FIELDS: [keyof Resume["basics"], string][] = [
  ["name", "姓名"], ["label", "求职方向"], ["email", "邮箱"], ["phone", "电话"],
  ["website", "网站"], ["github", "GitHub"], ["gender", "性别"], ["age", "年龄"], ["summary", "个人简介"],
];

function counts(xs: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) || 0) + 1);
  return m;
}

function addedTexts(prev: string[], next: string[]): string[] {
  const m = counts(prev);
  const out: string[] = [];
  for (const x of next) {
    const n = m.get(x) || 0;
    if (n > 0) m.set(x, n - 1);
    else out.push(x);
  }
  return out;
}

const clip = (s: string, n = 60) => (s.length > n ? s.slice(0, n) + "…" : s);

function bulletDiff(prev: string[], next: string[]): DiffRow[] {
  return [
    ...addedTexts(prev, next).map((t) => ({ kind: "add" as const, text: `新增要点「${clip(t)}」` })),
    ...addedTexts(next, prev).map((t) => ({ kind: "del" as const, text: `删除要点「${clip(t)}」` })),
  ];
}

export function diffResume(prev: Resume, next: Resume): DiffGroup[] {
  const groups: DiffGroup[] = [];

  const basics: DiffRow[] = [];
  for (const [key, label] of B_FIELDS) {
    const a = String(prev.basics?.[key] ?? "").trim();
    const b = String(next.basics?.[key] ?? "").trim();
    if (a === b) continue;
    if (!a) basics.push({ kind: "add", text: `补充${label}`, to: clip(b) });
    else if (!b) basics.push({ kind: "del", text: `删除${label}`, from: clip(a) });
    else basics.push({ kind: "mod", text: label, from: clip(a), to: clip(b) });
  }
  if (basics.length) groups.push({ title: "基本信息", rows: basics });

  const skills: DiffRow[] = [];
  const prevSkills = new Map((prev.skills ?? []).map((s) => [s.name, s]));
  const nextSkills = new Map((next.skills ?? []).map((s) => [s.name, s]));
  for (const [name, s] of nextSkills) {
    const o = prevSkills.get(name);
    if (!o) { skills.push({ kind: "add", text: `新增技能「${name}」· ${s.claimedLevel}` }); continue; }
    if (o.claimedLevel !== s.claimedLevel) skills.push({ kind: "mod", text: `「${name}」自评`, from: o.claimedLevel, to: s.claimedLevel });
    if (o.verifiedLevel !== s.verifiedLevel) skills.push({ kind: "mod", text: `「${name}」实测`, from: o.verifiedLevel || "未测", to: s.verifiedLevel || "未测" });
    if ((o.detail || "") !== (s.detail || "")) {
      skills.push(!o.detail ? { kind: "add", text: `「${name}」补充说明`, to: clip(s.detail || "") }
        : !s.detail ? { kind: "del", text: `「${name}」删除说明`, from: clip(o.detail) }
          : { kind: "mod", text: `「${name}」说明`, from: clip(o.detail), to: clip(s.detail) });
    }
  }
  for (const name of prevSkills.keys()) if (!nextSkills.has(name)) skills.push({ kind: "del", text: `删除技能「${name}」` });
  if (skills.length) groups.push({ title: "技能清单", rows: skills });

  const edu: DiffRow[] = [];
  const eduKey = (e: Resume["education"][number]) => `${e.school}·${e.major}`;
  const prevEdu = new Map((prev.education ?? []).map((e) => [eduKey(e), e]));
  const nextEdu = new Map((next.education ?? []).map((e) => [eduKey(e), e]));
  for (const [k, e] of nextEdu) {
    const o = prevEdu.get(k);
    const name = k || e.school || "教育经历";
    if (!o) { edu.push({ kind: "add", text: `新增教育经历「${name}」` }); continue; }
    if (o.degree !== e.degree) edu.push({ kind: "mod", text: `「${name}」学历`, from: o.degree, to: e.degree });
    if (o.gpa !== e.gpa) edu.push({ kind: "mod", text: `「${name}」GPA`, from: o.gpa || "—", to: e.gpa || "—" });
    const oc = o.courses ?? [], ec = e.courses ?? [];
    const oh = o.honors ?? [], eh = e.honors ?? [];
    const cAdd = addedTexts(oc, ec).length;
    const cDel = addedTexts(ec, oc).length;
    if (cAdd || cDel) edu.push({ kind: "mod", text: `「${name}」课程`, from: `${oc.length} 门`, to: `${ec.length} 门` });
    const hAdd = addedTexts(oh, eh).length;
    const hDel = addedTexts(eh, oh).length;
    if (hAdd || hDel) edu.push({ kind: "mod", text: `「${name}」荣誉`, from: `${oh.length} 项`, to: `${eh.length} 项` });
  }
  for (const [k, e] of prevEdu) if (!nextEdu.has(k)) edu.push({ kind: "del", text: `删除教育经历「${k || e.school}」` });
  if (edu.length) groups.push({ title: "教育经历", rows: edu });

  const exp: DiffRow[] = [];
  const expKey = (e: Resume["experience"][number]) => `${e.org}·${e.role}`;
  const prevExp = new Map((prev.experience ?? []).map((e) => [expKey(e), e]));
  const nextExp = new Map((next.experience ?? []).map((e) => [expKey(e), e]));
  for (const [k, e] of nextExp) {
    const o = prevExp.get(k);
    const name = k || e.org || "工作经历";
    if (!o) { exp.push({ kind: "add", text: `新增经历「${name}」` }); continue; }
    if (o.summary !== e.summary) exp.push({ kind: "mod", text: `「${name}」概述`, from: clip(o.summary || "—"), to: clip(e.summary || "—") });
    exp.push(...bulletDiff((o.bullets ?? []).map((b) => b.text), (e.bullets ?? []).map((b) => b.text)).map((r) => ({ ...r, text: `「${name}」${r.text}` })));
  }
  for (const [k, e] of prevExp) if (!nextExp.has(k)) exp.push({ kind: "del", text: `删除经历「${k || e.org}」` });
  if (exp.length) groups.push({ title: "工作经历", rows: exp });

  const proj: DiffRow[] = [];
  const prevProj = new Map((prev.projects ?? []).map((p) => [p.name, p]));
  const nextProj = new Map((next.projects ?? []).map((p) => [p.name, p]));
  for (const [k, p] of nextProj) {
    const o = prevProj.get(k);
    const name = k || "项目";
    if (!o) { proj.push({ kind: "add", text: `新增项目「${name}」` }); continue; }
    const os = (o.stack ?? []).join(" / "), ps = (p.stack ?? []).join(" / ");
    if (os !== ps) proj.push({ kind: "mod", text: `「${name}」技术栈`, from: os || "—", to: ps || "—" });
    proj.push(...bulletDiff((o.bullets ?? []).map((b) => b.text), (p.bullets ?? []).map((b) => b.text)).map((r) => ({ ...r, text: `「${name}」${r.text}` })));
  }
  for (const k of prevProj.keys()) if (!nextProj.has(k)) proj.push({ kind: "del", text: `删除项目「${k || "未命名"}」` });
  if (proj.length) groups.push({ title: "项目经历", rows: proj });

  const sec: DiffRow[] = [];
  const prevSec = new Map((prev.sections ?? []).map((s) => [s.title, s]));
  const nextSec = new Map((next.sections ?? []).map((s) => [s.title, s]));
  for (const [k, s] of nextSec) {
    const o = prevSec.get(k);
    if (!o) { sec.push({ kind: "add", text: `新增模块「${k}」（${(s.items ?? []).length} 条）` }); continue; }
    const oi = o.items ?? [], si = s.items ?? [];
    const iAdd = addedTexts(oi.map((i) => i.heading), si.map((i) => i.heading)).length;
    const iDel = addedTexts(si.map((i) => i.heading), oi.map((i) => i.heading)).length;
    if (iAdd || iDel) sec.push({ kind: "mod", text: `「${k}」条目`, from: `${oi.length} 条`, to: `${si.length} 条` });
  }
  for (const k of prevSec.keys()) if (!nextSec.has(k)) sec.push({ kind: "del", text: `删除模块「${k}」` });
  if (sec.length) groups.push({ title: "自定义模块", rows: sec });

  return groups;
}
