import { drawAnnotations, type AlignTransform, type ViewSize } from "./overlay";
import type { Anchor, Annotation } from "./guide/types";

export interface CompositeCaptureOptions {
  video: HTMLVideoElement;
  /** Preview view size (CSS pixels), used to match the preview aspect ratio. */
  view: ViewSize;
  annotations: Annotation[];
  anchors: Anchor[];
  transform: AlignTransform | null;
  images: Record<string, HTMLImageElement>;
  opacity?: number;
  mirror?: boolean;
  quality?: number;
}

/**
 * Compose the current video frame and the aligned 2D overlay into a JPEG.
 * Uses the same cover mapping and the same `drawAnnotations` routine as the preview.
 */
export async function compositeCapture(options: CompositeCaptureOptions): Promise<Blob> {
  const {
    video,
    view,
    annotations,
    anchors,
    transform,
    images,
    opacity = 1,
    mirror = false,
    quality = 0.9,
  } = options;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) throw new Error("相机画面还没有准备好。");
  if (view.width < 2 || view.height < 2) throw new Error("取景区域还没有准备好。");

  const aspect = view.width / view.height;
  const longEdge = 1920;
  let outW: number;
  let outH: number;
  if (aspect >= 1) {
    outW = longEdge;
    outH = Math.round(longEdge / aspect);
  } else {
    outH = longEdge;
    outW = Math.round(longEdge * aspect);
  }

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建成片画布。");
  ctx.fillStyle = "#0c0b0a";
  ctx.fillRect(0, 0, outW, outH);

  // Cover crop, identical to `object-fit: cover`.
  const sourceAspect = vw / vh;
  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;
  if (sourceAspect > aspect) {
    sw = vh * aspect;
    sx = (vw - sw) / 2;
  } else {
    sh = vw / aspect;
    sy = (vh - sh) / 2;
  }
  ctx.save();
  if (mirror) {
    ctx.translate(outW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, outW, outH);
  ctx.restore();

  if (transform && annotations.length > 0) {
    drawAnnotations(ctx, {
      annotations,
      anchors,
      transform,
      view: { width: outW, height: outH },
      images,
      opacity,
    });
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("合影生成失败。"))),
      "image/jpeg",
      quality,
    );
  });
}
