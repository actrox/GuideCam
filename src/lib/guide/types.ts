export const GUIDE_FORMAT = "guide" as const;
export const GUIDE_SCHEMA_VERSION = 1 as const;

export interface GuideAuthor {
  name: string;
  contact?: string;
}

export interface GuideSignature {
  algorithm: string;
  keyId?: string;
  publicKey: string;
  value: string;
}

export interface GuideManifest {
  format: typeof GUIDE_FORMAT;
  schemaVersion: 1;
  id: string;
  title: string;
  description?: string;
  author: GuideAuthor;
  license: string;
  createdAt: string;
  preview?: string;
  files?: Record<string, string>;
  signature?: GuideSignature;
}

export interface GuideGps {
  lat: number;
  lng: number;
  radiusM: number;
}

export interface GuidePoi {
  id: string;
  name: string;
  description?: string;
  gps?: GuideGps;
  anchorIds: string[];
  order: number;
}

export interface AnchorFrame {
  origin: "top-left";
  unit: "normalized";
}

export interface ImageAnchor {
  id: string;
  poiId: string;
  type: "image";
  referenceMedia: string;
  referenceWidth: number;
  referenceHeight: number;
  hint?: string;
  frame?: AnchorFrame;
}

export interface QrAnchor {
  id: string;
  poiId: string;
  type: "qr";
  qrPayload: string;
  qrImage?: string;
  qrWidthPx?: number;
  hint?: string;
  frame?: AnchorFrame;
}

export type Anchor = ImageAnchor | QrAnchor;

export interface AnnotationBase {
  id: string;
  anchorId: string;
  space?: "planar";
  opacity?: number;
}

export interface StrokeAnnotation extends AnnotationBase {
  kind: "stroke";
  space: "planar";
  points: [number, number][];
  color: string;
  width: number;
}

export interface ArrowAnnotation extends AnnotationBase {
  kind: "arrow";
  space?: "planar";
  from: [number, number];
  to: [number, number];
  color: string;
  width: number;
}

export interface TextAnnotation extends AnnotationBase {
  kind: "text";
  space?: "planar";
  position: [number, number];
  text: string;
  fontSize: number;
  color: string;
  rotation?: number;
  background?: string;
}

export interface PhotoAnnotation extends AnnotationBase {
  kind: "photo";
  space?: "planar";
  media: string;
  position: [number, number];
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
}

export type Annotation =
  | StrokeAnnotation
  | ArrowAnnotation
  | TextAnnotation
  | PhotoAnnotation;

export type AnnotationKind = Annotation["kind"];

export interface GuideScene {
  schemaVersion: 1;
  guideId: string;
  pois: GuidePoi[];
  annotations: Annotation[];
}

export interface AnchorsDoc {
  schemaVersion: 1;
  anchors: Anchor[];
}

export type SignatureStatus = "none" | "valid" | "invalid";

export interface GuideRecord {
  id: string;
  manifest: GuideManifest;
  scene: GuideScene;
  anchors: AnchorsDoc;
  sourceName: string;
  importedAt: string;
  updatedAt: string;
  mediaBytes: number;
  fileCount: number;
  signatureStatus: SignatureStatus;
}

export interface GuidePackage {
  manifest: GuideManifest;
  scene: GuideScene;
  anchors: AnchorsDoc;
  /** All package files except the three JSON documents; keys are safe relative paths. */
  media: Record<string, Blob>;
  sourceName: string;
  signatureStatus: SignatureStatus;
  warnings: string[];
}

export interface ReferenceSpec {
  width: number;
  height: number;
  media: string;
}

export const ANNOTATION_KIND_LABEL: Record<AnnotationKind, string> = {
  stroke: "笔迹",
  arrow: "箭头",
  text: "文字",
  photo: "照片贴纸",
};
