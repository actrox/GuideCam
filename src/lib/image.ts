export interface CompressOptions {
  /** Longest edge of the output in pixels. */
  maxEdge?: number;
  /** Force an output MIME type; otherwise keep PNG/WebP, and JPEG everything else. */
  mime?: string;
  quality?: number;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片无法解码"));
    img.src = url;
  });
}

export async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(url);
    return img;
  } finally {
    // The image retains its decoded data after loading; revoke shortly after.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

async function sourceOf(blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      return { source: bitmap, width: bitmap.width, height: bitmap.height };
    } catch {
      // fall through to <img>
    }
  }
  const img = await blobToImage(blob);
  return { source: img, width: img.naturalWidth, height: img.naturalHeight };
}

export async function imageSize(blob: Blob): Promise<{ width: number; height: number }> {
  const { source, width, height } = await sourceOf(blob);
  if ("close" in source && typeof source.close === "function") source.close();
  return { width, height };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("图片编码失败"))),
      type,
      quality,
    );
  });
}

/**
 * Re-encode an image through canvas. This strips EXIF/GPS and limits the longest edge.
 * PNG/WebP sources keep their format (transparency is preserved); other sources become JPEG.
 */
export async function compressImageBlob(blob: Blob, options: CompressOptions = {}): Promise<Blob> {
  const { maxEdge = 2048, quality = 0.86 } = options;
  const { source, width, height } = await sourceOf(blob);
  const ratio = Math.min(1, maxEdge / Math.max(width, height));
  const outW = Math.max(1, Math.round(width * ratio));
  const outH = Math.max(1, Math.round(height * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, outW, outH);
  if ("close" in source && typeof source.close === "function") source.close();
  const mime =
    options.mime ??
    (blob.type === "image/png" ? "image/png" : blob.type === "image/webp" ? "image/webp" : "image/jpeg");
  return canvasToBlob(canvas, mime, quality);
}

export function fileExtensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

export async function makeCoverBlob(title: string, subtitle = ""): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 760;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布");
  const grad = ctx.createLinearGradient(0, 0, 1200, 760);
  grad.addColorStop(0, "#181310");
  grad.addColorStop(0.52, "#2b1d13");
  grad.addColorStop(1, "#0d0c0b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 760);

  // warm bokeh / light leaks
  for (const [x, y, r, color] of [
    [980, 190, 260, "rgba(255,163,72,0.22)"],
    [180, 640, 300, "rgba(255,107,87,0.16)"],
    [700, 80, 180, "rgba(255,224,178,0.10)"],
  ] as [number, number, number, string][]) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1200, 760);
  }

  // aperture mark
  ctx.save();
  ctx.translate(1010, 560);
  ctx.strokeStyle = "rgba(255,210,150,0.5)";
  ctx.lineWidth = 3;
  for (let i = 0; i < 7; i += 1) {
    ctx.beginPath();
    ctx.arc(0, 0, 52 + i * 5, -1.1 + i * 0.16, 0.2 + i * 0.16);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#ffe2b9";
  ctx.font = '700 30px "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
  ctx.fillText("GUIDECAM · 取景攻略", 84, 100);

  ctx.fillStyle = "#fff8ee";
  ctx.font = '800 78px "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
  const titleLines = wrapCanvasText(ctx, title, 930, 2);
  let y = 320 - (titleLines.length - 1) * 46;
  for (const line of titleLines) {
    ctx.fillText(line, 84, y);
    y += 96;
  }

  if (subtitle) {
    ctx.fillStyle = "rgba(255,243,228,0.66)";
    ctx.font = '400 34px "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
    ctx.fillText(subtitle.slice(0, 38), 88, 610);
  }

  // corner arrow motif
  ctx.strokeStyle = "rgba(255,191,91,0.75)";
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(880, 650);
  ctx.lineTo(1020, 522);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(1020, 522);
  ctx.lineTo(1010, 606);
  ctx.moveTo(1020, 522);
  ctx.lineTo(940, 528);
  ctx.stroke();

  return canvasToBlob(canvas, "image/jpeg", 0.88);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  let current = "";
  for (const char of Array.from(text)) {
    if (ctx.measureText(current + char).width > maxWidth && current) {
      lines.push(current);
      current = char;
    } else {
      current += char;
    }
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    cut[maxLines - 1] = `${cut[maxLines - 1].slice(0, -1)}…`;
    return cut;
  }
  return lines;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsDataURL(blob);
  });
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/* ------------------------------------------------------------------ */
/* Demo artwork: drawn locally so the app ships without binary assets. */
/* ------------------------------------------------------------------ */

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale = 1,
): void {
  const g = ctx.createRadialGradient(x, y, 2, x, y, 90 * scale);
  g.addColorStop(0, "rgba(255,170,90,0.55)");
  g.addColorStop(1, "rgba(255,120,60,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, 90 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c93f2b";
  roundRect(ctx, x - 30 * scale, y - 40 * scale, 60 * scale, 80 * scale, 28 * scale);
  ctx.fill();
  ctx.fillStyle = "#f4b45a";
  ctx.fillRect(x - 18 * scale, y - 48 * scale, 36 * scale, 10 * scale);
  ctx.fillRect(x - 18 * scale, y + 38 * scale, 36 * scale, 10 * scale);
  ctx.strokeStyle = "rgba(80,20,10,0.35)";
  ctx.lineWidth = 2;
  for (let i = -1; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.arc(x + i * 16 * scale, y, 14 * scale, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.stroke();
  }
}

/** 1600x1200 "old street entrance" reference image. */
export function drawDemoStreet(canvas: HTMLCanvasElement): void {
  canvas.width = 1600;
  canvas.height = 1200;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const sky = ctx.createLinearGradient(0, 0, 0, 760);
  sky.addColorStop(0, "#2a3550");
  sky.addColorStop(0.45, "#7b5a55");
  sky.addColorStop(1, "#e7a065");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1600, 1200);

  // distant rooftops
  ctx.fillStyle = "rgba(48,36,44,0.75)";
  for (let i = 0; i < 9; i += 1) {
    const w = 140 + ((i * 73) % 90);
    const h = 120 + ((i * 41) % 100);
    ctx.fillRect(i * 190 - 40, 680 - h, w, h);
    ctx.beginPath();
    ctx.moveTo(i * 190 - 60, 680 - h);
    ctx.lineTo(i * 190 + w / 2 - 40, 680 - h - 55);
    ctx.lineTo(i * 190 + w + 20, 680 - h);
    ctx.closePath();
    ctx.fill();
  }

  // main wall
  const wall = ctx.createLinearGradient(0, 350, 0, 1200);
  wall.addColorStop(0, "#c9a887");
  wall.addColorStop(1, "#8d6c50");
  ctx.fillStyle = wall;
  ctx.fillRect(0, 520, 1600, 680);

  // tiled roof
  ctx.fillStyle = "#3a2a2b";
  ctx.beginPath();
  ctx.moveTo(-40, 540);
  ctx.lineTo(220, 400);
  ctx.lineTo(1380, 400);
  ctx.lineTo(1640, 540);
  ctx.lineTo(1480, 570);
  ctx.lineTo(120, 570);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(255,220,180,0.16)";
  ctx.lineWidth = 3;
  for (let x = 180; x < 1420; x += 66) {
    ctx.beginPath();
    ctx.moveTo(x, 420);
    ctx.lineTo(x - 30, 550);
    ctx.stroke();
  }

  // two gate arches
  for (const cx of [430, 1170]) {
    ctx.fillStyle = "#1b1617";
    ctx.beginPath();
    ctx.moveTo(cx - 155, 1010);
    ctx.lineTo(cx - 155, 780);
    ctx.arc(cx, 780, 155, Math.PI, 0);
    ctx.lineTo(cx + 155, 1010);
    ctx.closePath();
    ctx.fill();
    // warm glow inside
    const g = ctx.createLinearGradient(0, 700, 0, 1010);
    g.addColorStop(0, "rgba(255,180,110,0.34)");
    g.addColorStop(1, "rgba(255,120,60,0.02)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - 120, 1010);
    ctx.lineTo(cx - 120, 790);
    ctx.arc(cx, 780, 120, Math.PI, 0);
    ctx.lineTo(cx + 120, 1010);
    ctx.closePath();
    ctx.fill();
  }

  // central sign board
  ctx.fillStyle = "#2f1d17";
  roundRect(ctx, 590, 500, 420, 230, 22);
  ctx.fill();
  ctx.strokeStyle = "#e0ad6b";
  ctx.lineWidth = 9;
  roundRect(ctx, 604, 514, 392, 202, 16);
  ctx.stroke();
  ctx.fillStyle = "#ffdc9e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '800 100px "PingFang SC", "Noto Sans SC", "Microsoft YaHei", serif';
  ctx.fillText("老 街", 800, 615);

  // hanging lanterns
  drawLantern(ctx, 330, 610, 1.15);
  drawLantern(ctx, 1270, 610, 1.15);
  drawLantern(ctx, 800, 800, 0.9);

  // cobblestone street
  const street = ctx.createLinearGradient(0, 990, 0, 1200);
  street.addColorStop(0, "#6c5d55");
  street.addColorStop(1, "#3f3835");
  ctx.fillStyle = street;
  ctx.beginPath();
  ctx.moveTo(540, 990);
  ctx.lineTo(1060, 990);
  ctx.lineTo(1600, 1200);
  ctx.lineTo(0, 1200);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(255,230,200,0.14)";
  ctx.lineWidth = 3;
  for (let i = 0; i < 7; i += 1) {
    const y = 1020 + i * 28;
    ctx.beginPath();
    ctx.moveTo(500 - i * 70, y);
    ctx.lineTo(1100 + i * 70, y);
    ctx.stroke();
  }

  // potted plants at both sides
  for (const [x, flip] of [
    [110, 1],
    [1490, -1],
  ] as [number, number][]) {
    ctx.fillStyle = "#7d4b32";
    roundRect(ctx, x - 50, 1010, 100, 100, 14);
    ctx.fill();
    for (let i = 0; i < 7; i += 1) {
      ctx.fillStyle = i % 2 ? "#4f7a4c" : "#6d9a5a";
      ctx.beginPath();
      ctx.ellipse(x + (i - 3) * 24 * flip, 960 - (i % 3) * 26, 34, 58, (i - 3) * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // small photo-spot star on the sign
  ctx.fillStyle = "#ffd166";
  ctx.strokeStyle = "#2b1a12";
  ctx.lineWidth = 5;
  drawStar(ctx, 800, 800, 38, 17, 5);
  ctx.fill();
  ctx.stroke();

  // frame vignette
  const vignette = ctx.createRadialGradient(800, 680, 420, 800, 680, 1040);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(15,8,4,0.5)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, 1600, 1200);
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  points: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / points - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** 1600x1200 "riverside stone bridge" reference image. */
export function drawDemoBridge(canvas: HTMLCanvasElement): void {
  canvas.width = 1600;
  canvas.height = 1200;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const sky = ctx.createLinearGradient(0, 0, 0, 700);
  sky.addColorStop(0, "#1e2b40");
  sky.addColorStop(0.5, "#6d6a7f");
  sky.addColorStop(1, "#d99c7b");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1600, 1200);

  // moon
  const moonGlow = ctx.createRadialGradient(1240, 230, 10, 1240, 230, 180);
  moonGlow.addColorStop(0, "rgba(255,240,200,0.55)");
  moonGlow.addColorStop(1, "rgba(255,240,200,0)");
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(1240, 230, 180, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff0cc";
  ctx.beginPath();
  ctx.arc(1240, 230, 62, 0, Math.PI * 2);
  ctx.fill();

  // distant hills
  ctx.fillStyle = "rgba(36,48,60,0.8)";
  ctx.beginPath();
  ctx.moveTo(0, 620);
  ctx.quadraticCurveTo(260, 420, 540, 600);
  ctx.quadraticCurveTo(800, 440, 1080, 610);
  ctx.quadraticCurveTo(1360, 470, 1600, 620);
  ctx.lineTo(1600, 760);
  ctx.lineTo(0, 760);
  ctx.closePath();
  ctx.fill();

  // pagoda silhouette
  ctx.fillStyle = "#2a2328";
  for (let i = 0; i < 5; i += 1) {
    const w = 150 - i * 22;
    const y = 650 - i * 70;
    ctx.fillRect(1210 - w / 2, y - 60, w, 60);
    ctx.beginPath();
    ctx.moveTo(1210 - w / 2 - 30, y - 60);
    ctx.lineTo(1210, y - 92);
    ctx.lineTo(1210 + w / 2 + 30, y - 60);
    ctx.closePath();
    ctx.fill();
  }

  // river
  const river = ctx.createLinearGradient(0, 700, 0, 1200);
  river.addColorStop(0, "#7f8aa0");
  river.addColorStop(0.35, "#586c82");
  river.addColorStop(1, "#2c3b4c");
  ctx.fillStyle = river;
  ctx.fillRect(0, 700, 1600, 500);
  ctx.strokeStyle = "rgba(255,220,170,0.22)";
  ctx.lineWidth = 4;
  for (let i = 0; i < 12; i += 1) {
    const y = 780 + i * 32;
    ctx.beginPath();
    ctx.moveTo(80 + (i % 3) * 60, y);
    ctx.bezierCurveTo(360, y - 14, 420, y + 14, 700 + (i % 4) * 90, y);
    ctx.stroke();
  }
  // moon reflection
  ctx.fillStyle = "rgba(255,238,190,0.22)";
  for (let i = 0; i < 7; i += 1) {
    ctx.beginPath();
    ctx.ellipse(1240, 790 + i * 42, 46 - i * 4, 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // stone bridge
  ctx.fillStyle = "#9b8f80";
  ctx.beginPath();
  ctx.moveTo(250, 850);
  ctx.quadraticCurveTo(800, 420, 1350, 850);
  ctx.lineTo(1350, 910);
  ctx.lineTo(250, 910);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(50,40,35,0.4)";
  ctx.lineWidth = 4;
  for (let i = 0; i < 9; i += 1) {
    const x = 330 + i * 120;
    const y = 850 - Math.sin(((i + 0.5) / 9) * Math.PI) * 228;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, 910);
    ctx.stroke();
  }
  // arch opening
  ctx.fillStyle = "#33414e";
  ctx.beginPath();
  ctx.moveTo(620, 910);
  ctx.quadraticCurveTo(800, 600, 980, 910);
  ctx.closePath();
  ctx.fill();
  // bridge railing
  ctx.strokeStyle = "#d9cbb7";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(250, 836);
  ctx.quadraticCurveTo(800, 400, 1350, 836);
  ctx.stroke();
  for (let i = 0; i < 13; i += 1) {
    const x = 280 + i * 86;
    const y = 840 - Math.sin(((i + 0.5) / 13) * Math.PI) * 212;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + 54);
    ctx.stroke();
  }

  // willow tree left
  ctx.strokeStyle = "#3b2b23";
  ctx.lineWidth = 26;
  ctx.beginPath();
  ctx.moveTo(210, 980);
  ctx.quadraticCurveTo(160, 650, 260, 520);
  ctx.stroke();
  ctx.strokeStyle = "rgba(91,130,92,0.85)";
  ctx.lineWidth = 6;
  for (let i = 0; i < 26; i += 1) {
    const x = 60 + i * 22;
    ctx.beginPath();
    ctx.moveTo(260, 520 + (i % 5) * 12);
    ctx.quadraticCurveTo(x, 640, x - 10 + (i % 3) * 14, 800 + (i % 4) * 40);
    ctx.stroke();
  }

  // sign
  ctx.fillStyle = "#f1e4ce";
  roundRect(ctx, 640, 930, 320, 110, 14);
  ctx.fill();
  ctx.strokeStyle = "#7b4a2e";
  ctx.lineWidth = 8;
  roundRect(ctx, 652, 942, 296, 86, 8);
  ctx.stroke();
  ctx.fillStyle = "#4b2d1c";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '800 64px "PingFang SC", "Noto Sans SC", "Microsoft YaHei", serif';
  ctx.fillText("河 畔 石 桥", 800, 986);

  // photo spot star
  ctx.fillStyle = "#ffd166";
  ctx.strokeStyle = "#2b1a12";
  ctx.lineWidth = 5;
  drawStar(ctx, 800, 700, 36, 16, 5);
  ctx.fill();
  ctx.stroke();

  const vignette = ctx.createRadialGradient(800, 680, 440, 800, 680, 1040);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(6,10,16,0.52)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, 1600, 1200);
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return canvasToBlob(canvas, "image/png", 1).catch(() => canvasToBlob(canvas, "image/jpeg", 0.92));
}

export async function makeDemoReferenceBlob(kind: "street" | "bridge"): Promise<Blob> {
  const canvas = document.createElement("canvas");
  if (kind === "street") drawDemoStreet(canvas);
  else drawDemoBridge(canvas);
  return canvasToPngBlob(canvas);
}

export async function makeDemoStickerBlob(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布");
  ctx.clearRect(0, 0, 512, 512);
  // white polaroid frame
  ctx.fillStyle = "#fffaf2";
  roundRect(ctx, 42, 30, 428, 452, 26);
  ctx.fill();
  ctx.fillStyle = "#ffcf7a";
  roundRect(ctx, 70, 58, 372, 330, 14);
  ctx.fill();
  // camera glyph
  ctx.fillStyle = "#2b1d13";
  roundRect(ctx, 146, 164, 220, 140, 26);
  ctx.fill();
  ctx.fillStyle = "#ffcf7a";
  ctx.beginPath();
  ctx.arc(256, 234, 50, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2b1d13";
  ctx.beginPath();
  ctx.arc(256, 234, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fffaf2";
  ctx.beginPath();
  ctx.arc(276, 214, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2b1d13";
  roundRect(ctx, 146, 148, 62, 26, 10);
  ctx.fill();
  ctx.fillStyle = "#6d4426";
  ctx.font = '800 40px "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("合影打卡", 256, 436);
  return canvasToPngBlob(canvas);
}
