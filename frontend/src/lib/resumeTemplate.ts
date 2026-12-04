export type TemplateId = "classic" | "ats" | "business" | "academic" | "editorial";

export type ResumeTemplate = {
  id: TemplateId;
  name: string;
  short: string;
  tagline: string;
  desc: string;
  tags: string[];
};

export const TEMPLATES: ResumeTemplate[] = [
  {
    id: "classic",
    name: "经典档案",
    short: "经典",
    tagline: "编号章节 · 信息卡 · 照片位",
    desc: "默认样式。左侧编号章节配合右侧联系方式卡，信息密度适中，适合大多数校招与社招。",
    tags: ["通用", "含照片", "分区编号"],
  },
  {
    id: "ats",
    name: "极简单栏",
    short: "极简",
    tagline: "黑白 · 无装饰 · 机器可读",
    desc: "纯黑白单栏，联系方式单行展示，无照片、无编号、无底色。对 ATS 简历解析最友好，适合海投与大型企业校招。",
    tags: ["ATS 友好", "黑白", "无照片"],
  },
  {
    id: "business",
    name: "商务稳重",
    short: "商务",
    tagline: "强调色标题栏 · 右对齐联系方式",
    desc: "标题带强调色竖条，联系方式右对齐成列，整体更正式。适合金融、咨询、国企等偏稳重的岗位。",
    tags: ["正式", "含照片", "强调色"],
  },
  {
    id: "academic",
    name: "学术严谨",
    short: "学术",
    tagline: "居中姓名 · 双线分隔 · 衬线标题",
    desc: "姓名与联系方式居中，双线分隔，衬线标题。适合科研、教职、读研申请等学术场景。",
    tags: ["科研", "无照片", "衬线"],
  },
  {
    id: "editorial",
    name: "编辑质感",
    short: "编辑",
    tagline: "衬线大字 · 暖色点缀 · 方形照片",
    desc: "衬线大标题配暖棕色点缀与细分隔线，带一点杂志感。适合设计、内容、品牌、市场等创意岗位。",
    tags: ["创意", "含照片", "暖色"],
  },
];

export const DEFAULT_TEMPLATE: TemplateId = "classic";

const KEY = "offerlab-resume-template-v1";

export function isTemplateId(v: string): v is TemplateId {
  return TEMPLATES.some((t) => t.id === v);
}

export function loadTemplate(profileId: string): TemplateId {
  try {
    const raw = localStorage.getItem(`${KEY}:${profileId}`);
    return raw && isTemplateId(raw) ? raw : DEFAULT_TEMPLATE;
  } catch {
    return DEFAULT_TEMPLATE;
  }
}

export function saveTemplate(profileId: string, id: TemplateId) {
  try {
    localStorage.setItem(`${KEY}:${profileId}`, id);
  } catch {
    // 本地存储不可用时仅本次生效
  }
}
