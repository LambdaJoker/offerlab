export interface PaperPreset {
  id: string;
  label: string;
  wMm: number;
  hMm: number;
}

export interface PaperChoice {
  id: string;
  wMm: number;
  hMm: number;
}

export const PAPERS: PaperPreset[] = [
  { id: "a4", label: "A4", wMm: 210, hMm: 297 },
  { id: "letter", label: "Letter", wMm: 215.9, hMm: 279.4 },
  { id: "a5", label: "A5", wMm: 148, hMm: 210 },
];

export const CUSTOM_PAPER = "custom";
export const PAPER_LIMITS = { w: [100, 500], h: [120, 600] } as const;

export const fmtMm = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));

export const paperWidth = (p: PaperChoice) => Math.round((p.wMm * 96) / 25.4);

export const paperLabel = (p: PaperChoice) => {
  const preset = PAPERS.find((x) => x.id === p.id);
  const name = preset ? preset.label : "自定义";
  return `${name} · ${fmtMm(p.wMm)} × ${fmtMm(p.hMm)} mm`;
};

export const paperFileTag = (p: PaperChoice) => `${fmtMm(p.wMm)}x${fmtMm(p.hMm)}mm`;

export function clampPaper(wMm: number, hMm: number): { wMm: number; hMm: number } {
  const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(v)));
  return { wMm: clamp(wMm, PAPER_LIMITS.w), hMm: clamp(hMm, PAPER_LIMITS.h) };
}

const KEY = "ol.paper.v2";
const LEGACY_KEY = "ol.paper";

function valid(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

export function loadPaper(): PaperChoice {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PaperChoice>;
      if (valid(parsed.wMm) && valid(parsed.hMm)) {
        const { wMm, hMm } = clampPaper(parsed.wMm, parsed.hMm);
        return { id: typeof parsed.id === "string" ? parsed.id : CUSTOM_PAPER, wMm, hMm };
      }
    }
  } catch { /* 回退到默认 */ }
  const legacy = PAPERS.find((p) => p.id === localStorage.getItem(LEGACY_KEY)) ?? PAPERS[0];
  return { id: legacy.id, wMm: legacy.wMm, hMm: legacy.hMm };
}

export function savePaper(p: PaperChoice) {
  localStorage.setItem(KEY, JSON.stringify(p));
}
