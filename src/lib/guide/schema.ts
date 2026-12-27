import { z } from "zod";
import type {
  Anchor,
  AnchorsDoc,
  Annotation,
  GuideManifest,
  GuideScene,
  SignatureStatus,
} from "./types";

const coord = z.number().finite();
const point = z.tuple([coord, coord]);
const color = z.string().min(1).max(64);
const opacity = z.number().min(0).max(1).optional();

export const authorSchema = z.object({
  name: z.string().min(1).max(120),
  contact: z.string().max(200).optional(),
});

export const signatureSchema = z.object({
  algorithm: z.string().min(1).max(80),
  keyId: z.string().max(120).optional(),
  publicKey: z.string().min(1).max(4096),
  value: z.string().min(1).max(4096),
});

/** Set while verifying signature status separately. */
export const manifestSchema = z.object({
  format: z.literal("guide"),
  schemaVersion: z.literal(1),
  id: z.string().min(1).max(120),
  title: z.string().min(1).max(200),
  description: z.string().max(4000).optional(),
  author: authorSchema,
  license: z.string().max(120),
  createdAt: z.string().min(1).max(80),
  preview: z.string().max(260).optional(),
  files: z.record(z.string(), z.string()).optional(),
  signature: signatureSchema.optional(),
});

export const gpsSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusM: z.number().positive().max(100000),
});

export const poiSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  description: z.string().max(4000).optional(),
  gps: gpsSchema.optional(),
  anchorIds: z.array(z.string().min(1).max(120)).max(20),
  order: z.number().finite(),
});

const frameSchema = z.object({
  origin: z.literal("top-left"),
  unit: z.literal("normalized"),
});

export const imageAnchorSchema = z.object({
  id: z.string().min(1).max(120),
  poiId: z.string().min(1).max(120),
  type: z.literal("image"),
  referenceMedia: z.string().min(1).max(260),
  referenceWidth: z.number().int().positive().max(20000),
  referenceHeight: z.number().int().positive().max(20000),
  hint: z.string().max(300).optional(),
  frame: frameSchema.optional(),
});

export const qrAnchorSchema = z.object({
  id: z.string().min(1).max(120),
  poiId: z.string().min(1).max(120),
  type: z.literal("qr"),
  qrPayload: z.string().min(1).max(300),
  qrImage: z.string().max(260).optional(),
  qrWidthPx: z.number().int().positive().max(4096).optional(),
  hint: z.string().max(300).optional(),
  frame: frameSchema.optional(),
});

export const anchorSchema = z.discriminatedUnion("type", [imageAnchorSchema, qrAnchorSchema]);

export const anchorsDocSchema = z.object({
  schemaVersion: z.literal(1),
  anchors: z.array(anchorSchema).max(500),
});

const annotationBase = {
  id: z.string().min(1).max(120),
  anchorId: z.string().min(1).max(120),
  space: z.literal("planar").optional(),
  opacity,
};

export const strokeAnnotationSchema = z.object({
  ...annotationBase,
  kind: z.literal("stroke"),
  space: z.literal("planar"),
  points: z.array(point).min(2).max(5000),
  color,
  width: z.number().positive().max(5),
});

export const arrowAnnotationSchema = z.object({
  ...annotationBase,
  kind: z.literal("arrow"),
  from: point,
  to: point,
  color,
  width: z.number().positive().max(5),
});

export const textAnnotationSchema = z.object({
  ...annotationBase,
  kind: z.literal("text"),
  position: point,
  text: z.string().min(1).max(2000),
  fontSize: z.number().positive().max(5),
  color,
  rotation: z.number().finite().optional(),
  background: z.string().max(64).optional(),
});

export const photoAnnotationSchema = z.object({
  ...annotationBase,
  kind: z.literal("photo"),
  media: z.string().min(1).max(260),
  position: point,
  width: z.number().positive().max(10),
  height: z.number().positive().max(10),
  rotation: z.number().finite().optional(),
});

export const annotationSchema = z.discriminatedUnion("kind", [
  strokeAnnotationSchema,
  arrowAnnotationSchema,
  textAnnotationSchema,
  photoAnnotationSchema,
]);

/** Scene document as read from disk: annotations are validated one by one so unknown kinds can be skipped. */
export const sceneDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  guideId: z.string().min(1).max(120),
  pois: z.array(poiSchema).max(2000),
  annotations: z.array(z.unknown()),
});

export const KNOWN_ANNOTATION_KINDS: ReadonlySet<string> = new Set([
  "stroke",
  "arrow",
  "text",
  "photo",
]);

export interface SceneParseResult {
  scene: GuideScene;
  warnings: string[];
}

export function parseScene(raw: unknown): SceneParseResult {
  const doc = sceneDocumentSchema.parse(raw);
  const warnings: string[] = [];
  const annotations: Annotation[] = [];
  doc.annotations.forEach((item, index) => {
    const kind =
      item && typeof item === "object" && "kind" in item
        ? String((item as { kind: unknown }).kind)
        : "unknown";
    if (!KNOWN_ANNOTATION_KINDS.has(kind)) {
      warnings.push(`跳过未知类型的注释 #${index + 1}（${kind}），当前版本只支持 2D 注释。`);
      return;
    }
    const parsed = annotationSchema.safeParse(item);
    if (!parsed.success) {
      throw new Error(`注释 #${index + 1}（${kind}）格式不正确：${parsed.error.issues[0]?.message ?? "未知错误"}`);
    }
    annotations.push(parsed.data as Annotation);
  });
  return {
    scene: {
      schemaVersion: doc.schemaVersion,
      guideId: doc.guideId,
      pois: doc.pois,
      annotations,
    },
    warnings,
  };
}

export function parseManifest(raw: unknown): GuideManifest {
  return manifestSchema.parse(raw) as GuideManifest;
}

export function parseAnchorsDoc(raw: unknown): AnchorsDoc {
  return anchorsDocSchema.parse(raw) as AnchorsDoc;
}

export function normalizeSignatureStatus(manifest: GuideManifest): SignatureStatus {
  return manifest.signature ? "none" : "none";
}

/** Validate the loose v1 documents and cross-references without touching media bytes. */
export function validateStructure(
  manifest: GuideManifest,
  scene: GuideScene,
  anchorsDoc: AnchorsDoc,
  mediaPaths: Iterable<string>,
): string[] {
  const warnings: string[] = [];
  if (scene.guideId !== manifest.id) {
    throw new Error("scene.json 的 guideId 与 manifest.json 不一致。");
  }
  const media = new Set(mediaPaths);

  const poiIds = new Set<string>();
  for (const poi of scene.pois) {
    if (poiIds.has(poi.id)) throw new Error(`POI id 重复：${poi.id}`);
    poiIds.add(poi.id);
  }
  const anchorIds = new Set<string>();
  for (const anchor of anchorsDoc.anchors) {
    if (anchorIds.has(anchor.id)) throw new Error(`锚点 id 重复：${anchor.id}`);
    anchorIds.add(anchor.id);
    if (!poiIds.has(anchor.poiId)) {
      throw new Error(`锚点 ${anchor.id} 指向不存在的 POI ${anchor.poiId}。`);
    }
  }
  for (const poi of scene.pois) {
    for (const id of poi.anchorIds) {
      const anchor = anchorsDoc.anchors.find((a) => a.id === id);
      if (!anchor) throw new Error(`POI ${poi.id} 引用了不存在的锚点 ${id}。`);
      if (anchor.poiId !== poi.id) {
        throw new Error(`锚点 ${id} 不属于 POI ${poi.id}。`);
      }
    }
  }
  const anchorSet = new Set(anchorsDoc.anchors.map((a) => a.id));
  for (const anchor of anchorsDoc.anchors) {
    if (anchor.type === "image") {
      if (!media.has(anchor.referenceMedia)) {
        throw new Error(`锚点 ${anchor.id} 的参照图不存在：${anchor.referenceMedia}`);
      }
    } else {
      if (anchor.qrImage && !media.has(anchor.qrImage)) {
        throw new Error(`锚点 ${anchor.id} 的二维码图片不存在：${anchor.qrImage}`);
      }
      const parsed = parseQrPayload(anchor.qrPayload);
      if (!parsed) {
        throw new Error(`锚点 ${anchor.id} 的二维码内容不是合法的 GuideCam payload。`);
      }
      if (parsed.guideId !== manifest.id || parsed.anchorId !== anchor.id) {
        throw new Error(`锚点 ${anchor.id} 的二维码内容与当前攻略/锚点不匹配。`);
      }
    }
  }
  for (const ann of scene.annotations) {
    if (!anchorSet.has(ann.anchorId)) {
      throw new Error(`注释 ${ann.id} 引用了不存在的锚点 ${ann.anchorId}。`);
    }
    if (ann.kind === "photo" && !media.has(ann.media)) {
      throw new Error(`照片贴纸 ${ann.id} 的媒体不存在：${ann.media}`);
    }
  }
  if (manifest.preview && !media.has(manifest.preview)) {
    warnings.push("封面图缺失，将使用占位封面。");
  }
  return warnings;
}

/** QR payload helpers live here to avoid a dependency cycle between schema and qr. */
export function makeQrPayload(guideId: string, anchorId: string): string {
  return `guide:${guideId}:anchor:${anchorId}`;
}

export function parseQrPayload(
  payload: string,
): { guideId: string; anchorId: string } | null {
  const value = payload.trim();
  const match = /^guide:([A-Za-z0-9_\-.]+):anchor:([A-Za-z0-9_\-.]+)$/.exec(value);
  if (!match) return null;
  return { guideId: match[1], anchorId: match[2] };
}

export type { Anchor, Annotation };
