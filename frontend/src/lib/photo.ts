const PHOTO_W = 300;
const PHOTO_H = 420; // 一寸照 25 × 35 mm，比例 5:7

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("图片解码失败，请换一张 JPG / PNG"));
    };
    img.src = url;
  });
}

/** 居中裁切为 5:7 一寸照，压缩成 data URL。 */
export async function fileToPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("请选择图片文件");
  const img = await loadImage(file);
  const ratio = PHOTO_W / PHOTO_H;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (sw / sh > ratio) sw = Math.round(sh * ratio);
  else sh = Math.round(sw / ratio);
  const sx = Math.round((img.naturalWidth - sw) / 2);
  const sy = Math.round((img.naturalHeight - sh) / 2);

  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_W;
  canvas.height = PHOTO_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法处理图片");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PHOTO_W, PHOTO_H);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, PHOTO_W, PHOTO_H);
  return canvas.toDataURL("image/jpeg", 0.86);
}
