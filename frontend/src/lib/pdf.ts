import type { PaperChoice } from "./paper";

const PX_PER_MM = 96 / 25.4;
const MARGIN_MM = 12;
const SCALE = 3;

export interface PdfOutput {
  blob: Blob;
  pages: number;
  previews: string[];
}

const raf = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

async function waitImages(root: HTMLElement) {
  const imgs = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    imgs.map((img) =>
      img.complete && img.naturalWidth > 0
        ? Promise.resolve()
        : img.decode().catch(() => undefined),
    ),
  );
}

export async function renderResumePdf(source: HTMLElement, paper: PaperChoice): Promise<PdfOutput> {
  const wMm = paper.wMm;
  const hMm = paper.hMm;
  const contentW = (wMm - MARGIN_MM * 2) * PX_PER_MM;
  const pageH = (hMm - MARGIN_MM * 2) * PX_PER_MM;

  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas-pro"),
    import("jspdf"),
  ]);

  const stage = document.createElement("div");
  stage.setAttribute("aria-hidden", "true");
  Object.assign(stage.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${contentW}px`,
    zIndex: "-1",
    pointerEvents: "none",
    background: "#ffffff",
  });

  const clone = source.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".no-print").forEach((n) => n.remove());
  Object.assign(clone.style, {
    width: `${contentW}px`,
    maxWidth: "none",
    margin: "0",
    padding: "0",
    border: "0",
    borderRadius: "0",
    boxShadow: "none",
    background: "#ffffff",
    fontSize: "12px",
  });
  stage.appendChild(clone);
  document.body.appendChild(stage);

  try {
    await document.fonts.ready;
    await waitImages(clone);
    await raf();

    const totalH = clone.scrollHeight;
    if (totalH < 2) throw new Error("纸面内容为空");

    const baseTop = clone.getBoundingClientRect().top;
    const blocks: { top: number; bottom: number }[] = [];
    clone.querySelectorAll<HTMLElement>("[data-pdf-keep], .print-entry").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > 1) {
        blocks.push({ top: Math.round(r.top - baseTop), bottom: Math.round(r.bottom - baseTop) });
      }
    });
    const lines: number[] = [];
    clone.querySelectorAll<HTMLElement>("li").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height > 1) lines.push(Math.round(r.bottom - baseTop));
    });
    const safeLines = [...new Set(lines)].filter((y) => y > 0 && y < totalH).sort((a, b) => a - b);

    const cuts: [number, number][] = [];
    let start = 0;
    while (start < totalH - 1 && cuts.length < 50) {
      const limit = start + pageH;
      if (limit >= totalH) {
        cuts.push([start, totalH]);
        break;
      }
      const fitBlocks = blocks.filter((b) => b.bottom > start + 24 && b.bottom <= limit);
      let cut = 0;
      if (fitBlocks.length > 0) {
        cut = Math.max(...fitBlocks.map((b) => b.bottom));
      } else {
        const next = blocks.filter((b) => b.top > start + 1).sort((a, b) => a.top - b.top)[0];
        if (next && next.bottom > limit && next.top > start + 48 && next.bottom - next.top <= pageH - 1) {
          cut = next.top;
        } else {
          const fitLines = safeLines.filter((y) => y > start + 24 && y <= limit);
          cut = fitLines.length > 0 ? fitLines[fitLines.length - 1] : Math.floor(limit);
        }
      }
      cuts.push([start, cut]);
      start = cut;
    }
    if (cuts.length === 0) cuts.push([0, totalH]);

    const canvas = await html2canvas(clone, {
      scale: SCALE,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    });
    const ratio = canvas.width / contentW;

    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: [wMm, hMm] });
    const mmPerPx = 1 / PX_PER_MM;
    const previews: string[] = [];

    cuts.forEach(([a, b], i) => {
      const sy = Math.max(0, Math.round(a * ratio));
      const sh = Math.min(canvas.height - sy, Math.round((b - a) * ratio));
      if (sh <= 0) return;
      const slice = document.createElement("canvas");
      slice.width = canvas.width;
      slice.height = sh;
      const ctx = slice.getContext("2d");
      if (!ctx) throw new Error("无法创建画布");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);
      const dataUrl = slice.toDataURL("image/jpeg", 0.92);
      previews.push(dataUrl);
      if (i > 0) doc.addPage();
      doc.addImage(
        dataUrl,
        "JPEG",
        MARGIN_MM,
        MARGIN_MM,
        (wMm - MARGIN_MM * 2),
        (sh / ratio) * mmPerPx,
        undefined,
        "FAST",
      );
    });

    return { blob: doc.output("blob"), pages: doc.getNumberOfPages(), previews };
  } finally {
    stage.remove();
  }
}
