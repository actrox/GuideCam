import type {
  Anchor,
  Annotation,
  ArrowAnnotation,
  PhotoAnnotation,
  ReferenceSpec,
  StrokeAnnotation,
  TextAnnotation,
} from "./guide/types";

/**
 * Similarity transform from anchor-plane reference pixels to the camera view.
 *
 *   displayedReferenceWidth = referenceWidth * scale * viewWidth
 *
 * cx/cy are normalized view coordinates (0..1) of the reference image centre,
 * rotation is clockwise-positive degrees, matching Canvas 2D.
 */
export interface AlignTransform {
  cx: number;
  cy: number;
  scale: number;
  rotation: number;
}

export interface ViewSize {
  width: number;
  height: number;
}

export function referenceSpec(anchor: Anchor): ReferenceSpec {
  if (anchor.type === "image") {
    return {
      width: anchor.referenceWidth,
      height: anchor.referenceHeight,
      media: anchor.referenceMedia,
    };
  }
  const size = anchor.qrWidthPx ?? 512;
  return {
    width: size,
    height: size,
    media: anchor.qrImage ?? "",
  };
}

export function fitTransform(refW: number, refH: number, view: ViewSize, fraction = 0.82): AlignTransform {
  const fitScale = Math.min((view.width * fraction) / refW, (view.height * fraction) / refH);
  return {
    cx: 0.5,
    cy: 0.5,
    scale: fitScale / view.width,
    rotation: 0,
  };
}

const DEG = Math.PI / 180;

/** Map normalized anchor coordinates to view CSS pixels. */
export function mapPoint(
  t: AlignTransform,
  u: number,
  v: number,
  refW: number,
  refH: number,
  view: ViewSize,
): { x: number; y: number } {
  const d = t.scale * view.width;
  const px = (u - 0.5) * refW;
  const py = (v - 0.5) * refH;
  const cos = Math.cos(t.rotation * DEG);
  const sin = Math.sin(t.rotation * DEG);
  return {
    x: t.cx * view.width + (px * cos - py * sin) * d,
    y: t.cy * view.height + (px * sin + py * cos) * d,
  };
}

/** Inverse of mapPoint: view CSS pixels to normalized anchor coordinates. */
export function unmapPoint(
  t: AlignTransform,
  x: number,
  y: number,
  refW: number,
  refH: number,
  view: ViewSize,
): { u: number; v: number } {
  const d = t.scale * view.width;
  const dx = x - t.cx * view.width;
  const dy = y - t.cy * view.height;
  const cos = Math.cos(-t.rotation * DEG);
  const sin = Math.sin(-t.rotation * DEG);
  const px = (dx * cos - dy * sin) / d;
  const py = (dx * sin + dy * cos) / d;
  return { u: px / refW + 0.5, v: py / refH + 0.5 };
}

export function mapAnchorLocal(
  t: AlignTransform,
  px: number,
  py: number,
  refW: number,
  refH: number,
  view: ViewSize,
): { x: number; y: number } {
  return mapPoint(t, px / refW, py / refH, refW, refH, view);
}

export function applyTransform(
  ctx: CanvasRenderingContext2D,
  t: AlignTransform,
  refW: number,
  refH: number,
  view: ViewSize,
): void {
  const d = t.scale * view.width;
  ctx.translate(t.cx * view.width, t.cy * view.height);
  ctx.rotate(t.rotation * DEG);
  ctx.scale(d, d);
  ctx.translate(-refW / 2, -refH / 2);
}

export interface DrawOverlayOptions {
  annotations: Annotation[];
  anchors: Anchor[];
  transform: AlignTransform;
  view: ViewSize;
  images: Record<string, HTMLImageElement>;
  /** Multiplies every annotation's own opacity. */
  opacity?: number;
}

export function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  options: DrawOverlayOptions,
): void {
  const { annotations, anchors, transform, view, images, opacity = 1 } = options;
  const anchorMap = new Map(anchors.map((a) => [a.id, a]));
  for (const ann of annotations) {
    const anchor = anchorMap.get(ann.anchorId);
    if (!anchor) continue;
    const ref = referenceSpec(anchor);
    if (!ref.width || !ref.height) continue;
    const alpha = Math.max(0, Math.min(1, opacity * (ann.opacity ?? 1)));
    if (alpha <= 0) continue;
    ctx.save();
    applyTransform(ctx, transform, ref.width, ref.height, view);
    ctx.globalAlpha = alpha;
    drawAnnotation(ctx, ann, ref, images);
    ctx.restore();
  }
}

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: Annotation,
  ref: ReferenceSpec,
  images: Record<string, HTMLImageElement>,
): void {
  switch (ann.kind) {
    case "stroke":
      drawStroke(ctx, ann, ref);
      break;
    case "arrow":
      drawArrow(ctx, ann, ref);
      break;
    case "text":
      drawText(ctx, ann, ref);
      break;
    case "photo":
      drawPhoto(ctx, ann, ref, images);
      break;
  }
}

function drawStroke(ctx: CanvasRenderingContext2D, ann: StrokeAnnotation, ref: ReferenceSpec): void {
  if (ann.points.length < 2) return;
  ctx.beginPath();
  const [first, ...rest] = ann.points;
  ctx.moveTo(first[0] * ref.width, first[1] * ref.height);
  for (const [u, v] of rest) ctx.lineTo(u * ref.width, v * ref.height);
  ctx.strokeStyle = ann.color;
  ctx.lineWidth = Math.max(0.5, ann.width * ref.height);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
}

function drawArrow(ctx: CanvasRenderingContext2D, ann: ArrowAnnotation, ref: ReferenceSpec): void {
  const ax = ann.from[0] * ref.width;
  const ay = ann.from[1] * ref.height;
  const bx = ann.to[0] * ref.width;
  const by = ann.to[1] * ref.height;
  const lineWidth = Math.max(0.5, ann.width * ref.height);
  ctx.strokeStyle = ann.color;
  ctx.fillStyle = ann.color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();

  const angle = Math.atan2(by - ay, bx - ax);
  const length = Math.hypot(bx - ax, by - ay);
  const headLength = Math.min(length * 0.4, Math.max(lineWidth * 4.5, ref.height * 0.028));
  const headAngle = 0.45;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(
    bx - headLength * Math.cos(angle - headAngle),
    by - headLength * Math.sin(angle - headAngle),
  );
  ctx.lineTo(
    bx - headLength * Math.cos(angle + headAngle),
    by - headLength * Math.sin(angle + headAngle),
  );
  ctx.closePath();
  ctx.fill();
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  const paragraphs = text.split(/\r?\n/);
  for (const paragraph of paragraphs) {
    if (!paragraph) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const char of Array.from(paragraph)) {
      const candidate = current + char;
      if (current && ctx.measureText(candidate).width > maxWidth) {
        // Prefer breaking on a space when we can.
        const lastSpace = current.lastIndexOf(" ");
        if (lastSpace > 0 && /[A-Za-z0-9]/.test(char)) {
          lines.push(current.slice(0, lastSpace));
          current = current.slice(lastSpace + 1) + char;
        } else {
          lines.push(current);
          current = char;
        }
      } else {
        current = candidate;
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawText(ctx: CanvasRenderingContext2D, ann: TextAnnotation, ref: ReferenceSpec): void {
  const fontSize = Math.max(4, ann.fontSize * ref.height);
  const lineHeight = fontSize * 1.25;
  ctx.font = `700 ${fontSize}px "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = wrapText(ctx, ann.text, ref.width * 0.7);
  const x = ann.position[0] * ref.width;
  const y = ann.position[1] * ref.height;
  const rotation = (ann.rotation ?? 0) * DEG;
  ctx.translate(x, y);
  ctx.rotate(rotation);
  if (ann.background) {
    let maxW = 0;
    for (const line of lines) maxW = Math.max(maxW, ctx.measureText(line).width);
    ctx.fillStyle = ann.background;
    const padX = fontSize * 0.4;
    const padY = fontSize * 0.25;
    roundRect(
      ctx,
      -maxW / 2 - padX,
      (-lines.length * lineHeight) / 2 - padY,
      maxW + padX * 2,
      lines.length * lineHeight + padY * 2,
      fontSize * 0.25,
    );
    ctx.fill();
  }
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(0,0,0,0.55)";
  ctx.lineWidth = Math.max(1, fontSize * 0.08);
  ctx.fillStyle = ann.color;
  let cursorY = (-(lines.length - 1) * lineHeight) / 2;
  for (const line of lines) {
    ctx.strokeText(line, 0, cursorY);
    ctx.fillText(line, 0, cursorY);
    cursorY += lineHeight;
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawPhoto(
  ctx: CanvasRenderingContext2D,
  ann: PhotoAnnotation,
  ref: ReferenceSpec,
  images: Record<string, HTMLImageElement>,
): void {
  const image = images[ann.media];
  const w = ann.width * ref.width;
  const h = ann.height * ref.height;
  ctx.translate(ann.position[0] * ref.width, ann.position[1] * ref.height);
  ctx.rotate((ann.rotation ?? 0) * DEG);
  if (image) {
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(-w / 2, -h / 2, w, h);
  }
}

export function drawReferenceImage(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | ImageBitmap,
  transform: AlignTransform,
  refW: number,
  refH: number,
  view: ViewSize,
  opacity = 1,
): void {
  ctx.save();
  ctx.globalAlpha = opacity;
  applyTransform(ctx, transform, refW, refH, view);
  // A white backing keeps the reference visible over bright/dark camera frames.
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(0, 0, refW, refH);
  ctx.drawImage(image, 0, 0, refW, refH);
  ctx.restore();
}

/** Transform used to preview/manual-align a reference image. */
export function initialAlignTransform(anchor: Anchor, view: ViewSize): AlignTransform {
  const ref = referenceSpec(anchor);
  return fitTransform(ref.width, ref.height, view, 0.84);
}

export function clampTransform(t: AlignTransform): AlignTransform {
  return {
    cx: Math.min(2, Math.max(-1, t.cx)),
    cy: Math.min(2, Math.max(-1, t.cy)),
    scale: Math.min(50, Math.max(1e-6, t.scale)),
    rotation: ((t.rotation % 360) + 360) % 360,
  };
}

/** Stable key of everything that affects an overlay redraw. */
export function overlayKey(
  annotations: Annotation[],
  transform: AlignTransform | null,
  view: ViewSize,
  images: Record<string, HTMLImageElement>,
): string {
  return JSON.stringify([
    annotations,
    transform,
    Math.round(view.width),
    Math.round(view.height),
    Object.keys(images).length,
  ]);
}
