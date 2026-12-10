/** 浏览器端零后端依赖提取简历附件（PDF 按行坐标提取 + 扫描件转图 / Word .docx 原生解压 / Markdown / TXT / JSON / 图片缩放） */

export interface ExtractedAttachment {
  kind: "json" | "text" | "vision";
  text: string;
  images: string[];
  rawJson?: Record<string, unknown>;
  fileLabel: string;
}

const MAX_IMAGE_EDGE = 1600;

async function imageBlobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("浏览器不支持 Canvas 图像处理"));
        return;
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("图片读取失败，请确认图片未损坏"));
    };
    img.src = url;
  });
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("当前浏览器不支持原生解压 .docx，请另存为 PDF 或复制文本粘贴");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  void writer.write(compressed as unknown as BufferSource);
  void writer.close();
  const res = new Response(ds.readable);
  return new Uint8Array(await res.arrayBuffer());
}

/** 原生解析 ZIP Central Directory 读取 word/document.xml，避免引入重型第三方 docx 库 */
export async function extractDocxArrayBuffer(buf: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("不是有效的 .docx 文档（若是旧版 .doc 请另存为 .docx 或 PDF）");
  const cdCount = view.getUint16(eocd + 10, true);
  let cdPos = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder("utf-8");

  for (let idx = 0; idx < cdCount && cdPos + 46 <= bytes.length; idx++) {
    if (view.getUint32(cdPos, true) !== 0x02014b50) break;
    const method = view.getUint16(cdPos + 10, true);
    const compSize = view.getUint32(cdPos + 20, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localOff = view.getUint32(cdPos + 42, true);
    const name = dec.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    if (name !== "word/document.xml") continue;
    if (view.getUint32(localOff, true) !== 0x04034b50) break;
    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);
    const xmlBytes = method === 0 ? slice : method === 8 ? await inflateRaw(slice) : null;
    if (!xmlBytes) throw new Error("不支持的 .docx 压缩编码，请导出为 PDF 后重试");

    const xmlText = dec.decode(xmlBytes);
    const doc = new DOMParser().parseFromString(xmlText, "application/xml");
    const paragraphs: string[] = [];
    const pNodes = doc.getElementsByTagNameNS("*", "p");
    for (let p = 0; p < pNodes.length; p++) {
      const tNodes = pNodes[p].getElementsByTagNameNS("*", "t");
      let line = "";
      for (let t = 0; t < tNodes.length; t++) line += tNodes[t].textContent || "";
      if (line.trim()) paragraphs.push(line.trim());
    }
    return paragraphs.join("\n");
  }
  throw new Error("未在 .docx 中找到正文内容（word/document.xml）");
}

async function extractPdfFile(file: File): Promise<{ text: string; images: string[] }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;
  const pageCount = Math.min(pdf.numPages, 8);
  const allLines: string[] = [];

  for (let p = 1; p <= pageCount; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const rows: { y: number; items: { x: number; str: string }[] }[] = [];
    for (const raw of tc.items) {
      if (!("str" in raw) || !raw.str.trim()) continue;
      const tr = raw.transform as number[];
      const x = tr?.[4] ?? 0;
      const y = tr?.[5] ?? 0;
      let bucket = rows.find((r) => Math.abs(r.y - y) <= 4);
      if (!bucket) {
        bucket = { y, items: [] };
        rows.push(bucket);
      }
      bucket.items.push({ x, str: raw.str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      const line = r.items.map((i) => i.str.trim()).join(" ").replace(/\s+/g, " ").trim();
      if (line) allLines.push(line);
    }
  }

  const text = allLines.join("\n").trim();
  if (text.replace(/\s+/g, "").length >= 40) {
    return { text, images: [] };
  }

  // 文字极少：视为扫描版/图片型 PDF，把前 2 页渲染为清晰 JPEG 交由多模态视觉模型识别
  const images: string[] = [];
  const renderPages = Math.min(pdf.numPages, 2);
  for (let p = 1; p <= renderPages; p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    images.push(canvas.toDataURL("image/jpeg", 0.84));
  }
  return { text: "", images };
}

export async function extractResumeAttachment(file: File): Promise<ExtractedAttachment> {
  const name = file.name || "resume";
  const low = name.toLowerCase();
  const type = (file.type || "").toLowerCase();

  if (low.endsWith(".json") || type === "application/json") {
    const raw = await file.text();
    let obj: unknown;
    try {
      obj = JSON.parse(raw);
    } catch {
      throw new Error("JSON 文件格式不合法，请检查括号与引号");
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      throw new Error("JSON 根节点必须是简历对象");
    }
    return { kind: "json", text: raw, images: [], rawJson: obj as Record<string, unknown>, fileLabel: `JSON · ${name}` };
  }

  if (low.endsWith(".md") || low.endsWith(".markdown") || low.endsWith(".txt") || type.startsWith("text/")) {
    const text = (await file.text()).trim();
    if (!text) throw new Error("文本文件内容为空");
    return { kind: "text", text, images: [], fileLabel: `文本 · ${name}` };
  }

  if (low.endsWith(".docx") || type.includes("wordprocessingml.document")) {
    const text = (await extractDocxArrayBuffer(await file.arrayBuffer())).trim();
    if (!text) throw new Error("未在 Word 文档中读取到文字内容");
    return { kind: "text", text, images: [], fileLabel: `Word · ${name}` };
  }

  if (low.endsWith(".pdf") || type === "application/pdf") {
    const { text, images } = await extractPdfFile(file);
    if (text) {
      return { kind: "text", text, images: [], fileLabel: `PDF 文本 · ${name}` };
    }
    if (images.length) {
      return { kind: "vision", text: "", images, fileLabel: `扫描版 PDF（${images.length} 页图像）· ${name}` };
    }
    throw new Error("PDF 内容为空或无法解析");
  }

  if (type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(low)) {
    const dataUrl = await imageBlobToDataUrl(file);
    return { kind: "vision", text: "", images: [dataUrl], fileLabel: `图片简历 · ${name}` };
  }

  throw new Error("暂不支持该文件后缀，请上传 PDF、.docx、.md、.txt、.json 或 PNG/JPG 简历图片");
}
