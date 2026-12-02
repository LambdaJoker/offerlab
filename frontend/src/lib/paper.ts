export type PaperSize = "a4" | "letter" | "a5";

export interface PaperPreset {
  id: PaperSize;
  label: string;
  mm: string;
  page: string;
  width: number;
}

export const PAPERS: PaperPreset[] = [
  { id: "a4", label: "A4", mm: "210 × 297 mm", page: "A4", width: 794 },
  { id: "letter", label: "Letter", mm: "216 × 279 mm", page: "Letter", width: 816 },
  { id: "a5", label: "A5", mm: "148 × 210 mm", page: "A5", width: 559 },
];

export const paperPreset = (id: PaperSize): PaperPreset => PAPERS.find((p) => p.id === id) ?? PAPERS[0];

const KEY = "ol.paper";

export function loadPaper(): PaperSize {
  const saved = localStorage.getItem(KEY);
  return PAPERS.some((p) => p.id === saved) ? (saved as PaperSize) : "a4";
}

export function savePaper(id: PaperSize) {
  localStorage.setItem(KEY, id);
}