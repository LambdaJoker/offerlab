// 简历 schema 校验/规范化/版本（移植自 schemas/resume.py 与 api/profiles.py 的版本逻辑）。
import { all, commit, insert, newId, nowIso, type Row } from "./store";

export interface FieldError { loc: (string | number)[]; msg: string }

const LEVELS = ["了解", "熟悉", "精通"];

export function emptyResume(name: string, profileId: string): Row {
  return {
    basics: { name, label: "", email: "", phone: "", gender: "", age: "", summary: "", photo: "", website: "", github: "" },
    education: [], skills: [], experience: [], projects: [], sections: [],
    "x-meta": { schemaVersion: "1.0", profileId, updatedAt: "", hidden: [] },
  };
}

export function normalizeResume(input: Row): Row {
  const b = input.basics || {};
  const data: Row = {
    basics: { name: b.name ?? "", label: b.label ?? "", email: b.email ?? "", phone: b.phone ?? "", gender: b.gender ?? "", age: b.age ?? "", summary: b.summary ?? "", photo: b.photo ?? "", website: b.website ?? "", github: b.github ?? "" },
    education: (input.education || []).map((e: Row) => ({
      id: e.id ?? "", school: e.school ?? "", degree: e.degree ?? "", major: e.major ?? "",
      start: e.start ?? "", end: e.end ?? "", gpa: e.gpa ?? "",
      courses: e.courses ?? [], honors: e.honors ?? [],
    })),
    skills: (input.skills || []).map((s: Row) => ({
      id: s.id ?? "", name: s.name ?? "", claimedLevel: s.claimedLevel ?? "了解",
      verifiedLevel: s.verifiedLevel ?? "", lastVerifiedAt: s.lastVerifiedAt ?? "",
      detail: s.detail ?? "",
      "x-evidence": s["x-evidence"] ?? [],
    })),
    experience: (input.experience || []).map((e: Row) => ({
      id: e.id ?? "", org: e.org ?? "", role: e.role ?? "", start: e.start ?? "", end: e.end ?? "",
      summary: e.summary ?? "",
      bullets: (e.bullets || []).map((x: Row) => ({
        id: x.id ?? "", text: x.text ?? "",
        "x-defense": x["x-defense"] ?? { interrogated: 0, held: 0, broken: 0 },
      })),
    })),
    projects: (input.projects || []).map((p: Row) => ({
      id: p.id ?? "", name: p.name ?? "", stack: p.stack ?? [], link: p.link ?? "",
      bullets: (p.bullets || []).map((x: Row) => ({
        id: x.id ?? "", text: x.text ?? "",
        "x-defense": x["x-defense"] ?? { interrogated: 0, held: 0, broken: 0 },
      })),
    })),
    sections: (input.sections || []).map((s: Row) => ({
      id: s.id ?? "", title: s.title ?? "",
      items: (s.items || []).map((it: Row) => ({
        id: it.id ?? "", heading: it.heading ?? "", sub: it.sub ?? "", meta: it.meta ?? "",
        bullets: (it.bullets || []).map((x: Row) => ({
          id: x.id ?? "", text: x.text ?? "",
          "x-defense": x["x-defense"] ?? { interrogated: 0, held: 0, broken: 0 },
        })),
      })),
    })),
    "x-meta": {
      schemaVersion: input["x-meta"]?.schemaVersion ?? "1.0",
      profileId: input["x-meta"]?.profileId ?? "",
      updatedAt: input["x-meta"]?.updatedAt ?? "",
      hidden: input["x-meta"]?.hidden ?? [],
    },
  };
  return data;
}

export function validateResume(data: Row): FieldError[] {
  const errs: FieldError[] = [];
  const min1 = (v: unknown, loc: (string | number)[]) => {
    if (typeof v !== "string" || v.length < 1) errs.push({ loc, msg: "String should have at least 1 character" });
  };
  min1(data.basics?.name, ["basics", "name"]);
  const seen = new Set<string>();
  const uniq = (id: string, loc: (string | number)[]) => {
    if (seen.has(id)) errs.push({ loc, msg: `条目 ID 重复: ${id}，每个可拷打条目必须带唯一稳定 ID` });
    seen.add(id);
  };
  (data.education || []).forEach((e: Row, i: number) => { min1(e.id, ["education", i, "id"]); uniq(e.id, ["education", i, "id"]); });
  (data.skills || []).forEach((s: Row, i: number) => {
    min1(s.id, ["skills", i, "id"]); uniq(s.id, ["skills", i, "id"]);
    min1(s.name, ["skills", i, "name"]);
  });
  (["experience", "projects"] as const).forEach((section) => {
    (data[section] || []).forEach((e: Row, i: number) => {
      min1(e.id, [section, i, "id"]); uniq(e.id, [section, i, "id"]);
      (e.bullets || []).forEach((b: Row, j: number) => {
        min1(b.id, [section, i, "bullets", j, "id"]); uniq(b.id, [section, i, "bullets", j, "id"]);
        min1(b.text, [section, i, "bullets", j, "text"]);
      });
    });
  });
  (data.sections || []).forEach((s: Row, i: number) => {
    min1(s.id, ["sections", i, "id"]); uniq(s.id, ["sections", i, "id"]);
    (s.items || []).forEach((it: Row, j: number) => {
      min1(it.id, ["sections", i, "items", j, "id"]); uniq(it.id, ["sections", i, "items", j, "id"]);
      (it.bullets || []).forEach((b: Row, k: number) => {
        min1(b.id, ["sections", i, "items", j, "bullets", k, "id"]); uniq(b.id, ["sections", i, "items", j, "bullets", k, "id"]);
      });
    });
  });
  return errs;
}

export function interrogatableItems(data: Row): { id: string; kind: string; context: string; text: string }[] {
  const out: { id: string; kind: string; context: string; text: string }[] = [];
  for (const e of data.experience || []) {
    for (const b of e.bullets || []) out.push({ id: b.id, kind: "experience", context: `${e.org} · ${e.role}`, text: b.text });
  }
  for (const p of data.projects || []) {
    for (const b of p.bullets || []) out.push({ id: b.id, kind: "project", context: `${p.name}（${(p.stack || []).join("/")}）`, text: b.text });
  }
  for (const s of data.skills || []) out.push({ id: s.id, kind: "skill", context: `技能自评：${s.claimedLevel}`, text: s.detail || s.name });
  return out;
}

export function latestResume(pid: string): Row | undefined {
  return all("resumes").filter((r) => r.profile_id === pid).sort((a, b) => b.version - a.version)[0];
}

export function hydrateResumeSkills(pid: string, data: Row): Row {
  const skills = data?.skills;
  if (!Array.isArray(skills) || !skills.length) return data;
  const rows = all("skill_graph").filter((k) => k.profile_id === pid && k.verified);
  if (!rows.length) return data;
  const byId = new Map(rows.map((r) => [r.skill_id, r]));
  let changed = false;
  const nextSkills = skills.map((s: Row) => {
    const sg = byId.get(s.id);
    if (sg && !s.verifiedLevel) {
      changed = true;
      return { ...s, verifiedLevel: sg.verified, lastVerifiedAt: s.lastVerifiedAt || String(sg.updated_at || "").slice(0, 10) };
    }
    return s;
  });
  return changed ? { ...data, skills: nextSkills } : data;
}

export function syncSkillGraph(pid: string, data: Row): void {
  for (const s of data.skills || []) {
    const row = all("skill_graph").find((k) => k.profile_id === pid && k.skill_id === s.id);
    if (!row) {
      insert("skill_graph", { id: newId("sg"), profile_id: pid, skill_id: s.id, claimed: s.claimedLevel, verified: s.verifiedLevel, updated_at: nowIso() });
    } else {
      row.claimed = s.claimedLevel;
      if (s.verifiedLevel) row.verified = s.verifiedLevel;
      row.updated_at = nowIso();
    }
  }
  commit();
}

export function saveResumeVersion(pid: string, data: Row): Row {
  const nextData = hydrateResumeSkills(pid, data);
  const maxVer = all("resumes").filter((r) => r.profile_id === pid).reduce((m, r) => Math.max(m, r.version), 0);
  const row = insert("resumes", { id: newId("rs"), profile_id: pid, json: nextData, version: maxVer + 1, created_at: nowIso() });
  syncSkillGraph(pid, nextData);
  return row;
}

export { LEVELS };