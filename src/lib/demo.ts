import { newAnnotationId, newGuideId, newImageAnchorId, newPoiId, newQrAnchorId } from "./guide/ids";
import { makeQrPayload } from "./guide/schema";
import { saveGuide } from "./guide/storage";
import type {
  Anchor,
  AnchorsDoc,
  Annotation,
  GuideManifest,
  GuidePoi,
  GuideRecord,
  GuideScene,
} from "./guide/types";
import { makeCoverBlob, makeDemoReferenceBlob, makeDemoStickerBlob } from "./image";
import { makeQrBlob } from "./qr";

export async function createDemoGuide(): Promise<GuideRecord> {
  const guideId = newGuideId();
  const now = new Date().toISOString();

  const streetPoiId = newPoiId();
  const bridgePoiId = newPoiId();
  const streetImageId = newImageAnchorId();
  const streetQrId = newQrAnchorId();
  const bridgeImageId = newImageAnchorId();

  const streetRef = await makeDemoReferenceBlob("street");
  const bridgeRef = await makeDemoReferenceBlob("bridge");
  const sticker = await makeDemoStickerBlob();
  const cover = await makeCoverBlob("老城区半日漫步", "两个入口 · 三个拍照点");
  const streetQrPayload = makeQrPayload(guideId, streetQrId);
  const streetQr = await makeQrBlob(streetQrPayload, 768);

  const shared = {
    color: "#ffbf5b",
    width: 0.011,
  };

  const annotations: Annotation[] = [
    {
      id: newAnnotationId(),
      anchorId: streetImageId,
      kind: "stroke",
      space: "planar",
      points: [
        [0.39, 0.38],
        [0.37, 0.44],
        [0.4, 0.5],
        [0.47, 0.53],
        [0.55, 0.52],
        [0.61, 0.47],
        [0.62, 0.4],
      ],
      color: "#ffd27f",
      width: 0.013,
      opacity: 0.95,
    },
    {
      id: newAnnotationId(),
      anchorId: streetImageId,
      kind: "arrow",
      space: "planar",
      from: [0.62, 0.3],
      to: [0.45, 0.42],
      ...shared,
      color: "#ff8a5c",
    },
    {
      id: newAnnotationId(),
      anchorId: streetImageId,
      kind: "text",
      space: "planar",
      position: [0.5, 0.24],
      text: "在这里拍一张",
      fontSize: 0.073,
      color: "#fff8ec",
      rotation: -2,
      background: "rgba(38,22,12,0.72)",
    },
    {
      id: newAnnotationId(),
      anchorId: streetImageId,
      kind: "photo",
      space: "planar",
      position: [0.82, 0.3],
      media: "media/sticker-camera.png",
      width: 0.19,
      height: 0.19,
      rotation: 6,
      opacity: 1,
    },
    {
      id: newAnnotationId(),
      anchorId: streetQrId,
      kind: "text",
      space: "planar",
      position: [0.5, 0.92],
      text: "从这里开始 →",
      fontSize: 0.09,
      color: "#fff8ec",
      background: "rgba(38,22,12,0.78)",
    },
    {
      id: newAnnotationId(),
      anchorId: bridgeImageId,
      kind: "stroke",
      space: "planar",
      points: [
        [0.45, 0.44],
        [0.5, 0.38],
        [0.56, 0.44],
        [0.5, 0.5],
        [0.45, 0.44],
      ],
      color: "#ffd27f",
      width: 0.012,
      opacity: 0.95,
    },
    {
      id: newAnnotationId(),
      anchorId: bridgeImageId,
      kind: "arrow",
      space: "planar",
      from: [0.74, 0.32],
      to: [0.58, 0.51],
      color: "#ffe1a8",
      width: 0.012,
    },
    {
      id: newAnnotationId(),
      anchorId: bridgeImageId,
      kind: "text",
      space: "planar",
      position: [0.5, 0.8],
      text: "等灯亮起来再拍",
      fontSize: 0.068,
      color: "#fff8ec",
      rotation: 0,
      background: "rgba(16,24,34,0.75)",
    },
  ];

  const pois: GuidePoi[] = [
    {
      id: streetPoiId,
      name: "老街入口",
      description: "从牌楼下开始，抬头看灯笼。",
      gps: { lat: 31.2304, lng: 121.4737, radiusM: 60 },
      anchorIds: [streetImageId, streetQrId],
      order: 1,
    },
    {
      id: bridgePoiId,
      name: "河畔石桥",
      description: "桥洞正对月亮的位置最好看。",
      gps: { lat: 31.2321, lng: 121.4761, radiusM: 60 },
      anchorIds: [bridgeImageId],
      order: 2,
    },
  ];

  const anchors: Anchor[] = [
    {
      id: streetImageId,
      poiId: streetPoiId,
      type: "image",
      referenceMedia: "media/ref-street.png",
      referenceWidth: 1600,
      referenceHeight: 1200,
      hint: "对齐入口的牌楼和灯笼",
      frame: { origin: "top-left", unit: "normalized" },
    },
    {
      id: streetQrId,
      poiId: streetPoiId,
      type: "qr",
      qrPayload: streetQrPayload,
      qrImage: `anchors/qr/${streetQrId}.png`,
      qrWidthPx: 768,
      hint: "扫描入口旁的二维码",
      frame: { origin: "top-left", unit: "normalized" },
    },
    {
      id: bridgeImageId,
      poiId: bridgePoiId,
      type: "image",
      referenceMedia: "media/ref-bridge.png",
      referenceWidth: 1600,
      referenceHeight: 1200,
      hint: "对齐石桥和桥洞",
      frame: { origin: "top-left", unit: "normalized" },
    },
  ];

  const media: Record<string, Blob> = {
    "media/ref-street.png": streetRef,
    "media/ref-bridge.png": bridgeRef,
    "media/sticker-camera.png": sticker,
    [`anchors/qr/${streetQrId}.png`]: streetQr,
    "preview.jpg": cover,
  };

  const manifest: GuideManifest = {
    format: "guide",
    schemaVersion: 1,
    id: guideId,
    title: "老城区半日漫步",
    description: "示例攻略：两个入口、三个拍照点。导入这个包就能体验对齐、叠加与合影。",
    author: { name: "GuideCam 示例" },
    license: "CC BY-NC 4.0",
    createdAt: now,
    preview: "preview.jpg",
  };
  const scene: GuideScene = {
    schemaVersion: 1,
    guideId,
    pois,
    annotations,
  };
  const anchorsDoc: AnchorsDoc = { schemaVersion: 1, anchors };

  const record: GuideRecord = {
    id: guideId,
    manifest,
    scene,
    anchors: anchorsDoc,
    sourceName: "示例",
    importedAt: now,
    updatedAt: now,
    mediaBytes: 0,
    fileCount: 0,
    signatureStatus: "none",
  };
  return saveGuide(record, media, { replaceMedia: true });
}
