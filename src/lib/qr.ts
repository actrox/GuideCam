import jsQR from "jsqr";
import QRCode from "qrcode";
import { makeQrPayload, parseQrPayload } from "./guide/schema";
import type { Anchor, QrAnchor } from "./guide/types";

export { makeQrPayload, parseQrPayload };

export type QrMatch =
  | { ok: true; anchor: QrAnchor }
  | { ok: false; reason: "malformed" | "wrong-guide" | "unknown-anchor"; message: string };

/** Match a scanned payload against the currently open guide. Never opens URLs or makes requests. */
export function matchQr(
  payload: string,
  guideId: string,
  anchors: Anchor[],
): QrMatch {
  const parsed = parseQrPayload(payload);
  if (!parsed) {
    return {
      ok: false,
      reason: "malformed",
      message: "这不是 GuideCam 的攻略二维码。",
    };
  }
  if (parsed.guideId !== guideId) {
    return {
      ok: false,
      reason: "wrong-guide",
      message: "这不是当前攻略的二维码。",
    };
  }
  const anchor = anchors.find(
    (item): item is QrAnchor =>
      item.type === "qr" &&
      item.id === parsed.anchorId &&
      item.poiId !== "" &&
      parseQrPayload(item.qrPayload)?.anchorId === item.id,
  );
  if (!anchor) {
    return {
      ok: false,
      reason: "unknown-anchor",
      message: "二维码对应的锚点不存在于当前攻略。",
    };
  }
  return { ok: true, anchor };
}

export async function makeQrBlob(payload: string, size = 768): Promise<Blob> {
  const dataUrl = await QRCode.toDataURL(payload, {
    width: size,
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: "#11110fff", light: "#ffffffff" },
  });
  return dataUrlToBlob(dataUrl);
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) throw new Error("无效的 data URL");
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const mime = /data:([^;]+)/.exec(header)?.[1] ?? "application/octet-stream";
  if (header.includes(";base64")) {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(body)], { type: mime });
}

export interface QrDetection {
  data: string;
  /** Corners in the coordinate space of the scanned canvas. */
  topLeft: { x: number; y: number };
  topRight: { x: number; y: number };
  bottomLeft: { x: number; y: number };
  bottomRight: { x: number; y: number };
}

export function decodeQrFromImageData(image: ImageData): QrDetection | null {
  const result = jsQR(image.data, image.width, image.height, {
    inversionAttempts: "attemptBoth",
  });
  if (!result) return null;
  const loc = result.location;
  return {
    data: result.data,
    topLeft: loc.topLeftCorner,
    topRight: loc.topRightCorner,
    bottomLeft: loc.bottomLeftCorner,
    bottomRight: loc.bottomRightCorner,
  };
}

export interface QrBox {
  /** All in view (CSS pixel) coordinates. */
  cx: number;
  cy: number;
  width: number;
  height: number;
  rotation: number;
}

export function detectionToBox(
  detection: QrDetection,
  scanWidth: number,
  scanHeight: number,
  viewWidth: number,
  viewHeight: number,
): QrBox {
  const sx = viewWidth / scanWidth;
  const sy = viewHeight / scanHeight;
  const { topLeft, topRight, bottomLeft, bottomRight } = detection;
  const cx = ((topLeft.x + topRight.x + bottomLeft.x + bottomRight.x) / 4) * sx;
  const cy = ((topLeft.y + topRight.y + bottomLeft.y + bottomRight.y) / 4) * sy;
  const topW = Math.hypot(topRight.x - topLeft.x, topRight.y - topLeft.y) * sx;
  const bottomW = Math.hypot(bottomRight.x - bottomLeft.x, bottomRight.y - bottomLeft.y) * sx;
  const leftH = Math.hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y) * sy;
  const rightH = Math.hypot(bottomRight.x - topRight.x, bottomRight.y - topRight.y) * sy;
  const rotation = (Math.atan2(topRight.y - topLeft.y, topRight.x - topLeft.x) * 180) / Math.PI;
  return {
    cx,
    cy,
    width: (topW + bottomW) / 2,
    height: (leftH + rightH) / 2,
    rotation,
  };
}

/**
 * Draw the same cover-cropped view that the user sees into a small canvas, then decode it.
 * This keeps QR coordinates consistent with overlay coordinates in both portrait and landscape.
 */
export function captureFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  viewWidth: number,
  viewHeight: number,
  mirror = false,
  scanW = 640,
): ImageData | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || !viewWidth || !viewHeight) return null;
  const scanH = Math.max(1, Math.round((scanW * viewHeight) / viewWidth));
  if (canvas.width !== scanW || canvas.height !== scanH) {
    canvas.width = scanW;
    canvas.height = scanH;
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  // cover crop of the video frame
  const targetAspect = scanW / scanH;
  const sourceAspect = vw / vh;
  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;
  if (sourceAspect > targetAspect) {
    sw = vh * targetAspect;
    sx = (vw - sw) / 2;
  } else {
    sh = vw / targetAspect;
    sy = (vh - sh) / 2;
  }
  if (mirror) {
    ctx.save();
    ctx.translate(scanW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, scanW, scanH);
    ctx.restore();
  } else {
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, scanW, scanH);
  }
  return ctx.getImageData(0, 0, scanW, scanH);
}

export function scanVideoForQr(video: HTMLVideoElement, canvas: HTMLCanvasElement,
  width: number, height: number, mirror = false): QrDetection | null {
  const image = captureFrame(video, canvas, width, height, mirror);
  if (!image) return null;
  const detection = decodeQrFromImageData(image);
  if (detection) {
    // Map detection coordinates into scan-canvas coordinates (drawImage already did).
    return detection;
  }
  return null;
}
