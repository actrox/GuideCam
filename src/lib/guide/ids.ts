let counter = 0;

function rand(): string {
  if (typeof crypto !== "undefined" && "getRandomValues" in crypto) {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 6);
  }
  return Math.random().toString(36).slice(2, 8);
}

function stamp(): string {
  return Date.now().toString(36);
}

function next(prefix: string): string {
  counter = (counter + 1) % 46656;
  return `${prefix}_${stamp()}${counter.toString(36)}${rand()}`;
}

export function newGuideId(): string {
  return next("guide");
}
export function newPoiId(): string {
  return next("poi");
}
export function newImageAnchorId(): string {
  return next("anchor_img");
}
export function newQrAnchorId(): string {
  return next("anchor_qr");
}
export function newAnnotationId(): string {
  return next("ann");
}
export function mediaName(prefix: string, ext: string): string {
  const cleanExt = ext.replace(/^\./, "").toLowerCase();
  return `media/${prefix}-${stamp()}${rand()}.${cleanExt}`;
}
