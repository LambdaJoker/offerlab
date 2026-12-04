export interface XDefense {
  interrogated: number;
  held: number;
  broken: number;
}
export interface Bullet {
  id: string;
  text: string;
  "x-defense": XDefense;
}
export interface Basics {
  name: string;
  label: string;
  email: string;
  phone: string;
  gender: string;
  age: string;
  summary: string;
  photo: string;
  website: string;
  github: string;
}
export interface EducationItem {
  id: string;
  school: string;
  degree: string;
  major: string;
  start: string;
  end: string;
  gpa: string;
  courses: string[];
  honors: string[];
}
export interface SkillItem {
  id: string;
  name: string;
  claimedLevel: string;
  verifiedLevel: string;
  lastVerifiedAt: string;
  detail?: string;
  "x-evidence": string[];
}
export interface ExperienceItem {
  id: string;
  org: string;
  role: string;
  start: string;
  end: string;
  summary: string;
  bullets: Bullet[];
}
export interface ProjectItem {
  id: string;
  name: string;
  stack: string[];
  link: string;
  bullets: Bullet[];
}
export interface XMeta {
  schemaVersion: string;
  profileId: string;
  updatedAt: string;
  hidden: string[];
}
export interface CustomItem {
  id: string;
  heading: string;
  sub: string;
  meta: string;
  bullets: Bullet[];
}
export interface CustomSection {
  id: string;
  title: string;
  items: CustomItem[];
}
export interface Resume {
  basics: Basics;
  education: EducationItem[];
  skills: SkillItem[];
  experience: ExperienceItem[];
  projects: ProjectItem[];
  sections: CustomSection[];
  "x-meta": XMeta;
}
export interface ResumeVersion {
  id: string;
  version: number;
  created_at: string;
}
export interface FieldError {
  loc: (string | number)[];
  msg: string;
}

export const LEVELS = ["了解", "熟悉", "精通"] as const;

export const BUILTIN_SECTIONS = [
  { key: "education", label: "教育经历", desc: "学校、学历、GPA、课程与荣誉" },
  { key: "skills", label: "技能清单", desc: "技能标签与自评等级" },
  { key: "projects", label: "项目经历", desc: "项目、技术栈与量化成果" },
  { key: "experience", label: "工作经历", desc: "公司、职位与职责成果" },
] as const;
export type BuiltinSectionKey = (typeof BUILTIN_SECTIONS)[number]["key"];

export const SECTION_PRESETS = ["荣誉奖项", "证书资质", "校园经历", "自我评价", "作品集", "自定义"] as const;
export type SectionPreset = (typeof SECTION_PRESETS)[number];

export function newBullet(parentId: string, existing: Bullet[]): Bullet {
  let n = existing.length + 1;
  while (existing.some((b) => b.id === `${parentId}-b${n}`)) n++;
  return { id: `${parentId}-b${n}`, text: "", "x-defense": { interrogated: 0, held: 0, broken: 0 } };
}

export function nextId(prefix: string, existing: string[]): string {
  let n = existing.length + 1;
  while (existing.includes(`${prefix}-${String(n).padStart(2, "0")}`)) n++;
  return `${prefix}-${String(n).padStart(2, "0")}`;
}

export interface OverviewProfile {
  id: string;
  name: string;
  target_role: string;
  created_at: string;
  demo: boolean;
  resume: { version: number; skills: number; updated_at: string; bullets: number; interrogated: number; held: number; broken: number };
  grill: { sessions: number; latest_id: string; latest_at: string; turns: number; suspicion: number; held: number; broken: number; doubt: number; unasked: number; first_broken: number; recovered: number };
  gaps: { open: number; done: number; hours: number; courses: number };
  skills: { total: number; verified: number; downgraded: number };
  radar: { jds: number; applications: number; stages: Record<string, number> };
  interview: { sessions: number; overall: number | null };
  tracks: { companies: number; rounds: number; ongoing: number; offers: number };
  debrief: { open: number; total: number };
  next: { module: string; label: string; why: string };
}

export interface Overview {
  profiles: OverviewProfile[];
  library: { resources: number; bili_zh: number; bili_hours: number; questions: number; projects: number };
}