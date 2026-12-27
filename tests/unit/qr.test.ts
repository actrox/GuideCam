import { describe, expect, it } from "vitest";
import {
  detectionToBox,
  makeQrPayload,
  matchQr,
  parseQrPayload,
  type QrDetection,
} from "../../src/lib/qr";
import type { Anchor, QrAnchor } from "../../src/lib/guide/types";

const guideId = "guide_test_1";
const qrId = "anchor_qr_1";
const payload = makeQrPayload(guideId, qrId);

const anchors: Anchor[] = [
  {
    id: qrId,
    poiId: "poi_1",
    type: "qr",
    qrPayload: payload,
    qrImage: "anchors/qr/anchor_qr_1.png",
  },
  {
    id: "anchor_img_1",
    poiId: "poi_1",
    type: "image",
    referenceMedia: "media/ref.png",
    referenceWidth: 800,
    referenceHeight: 600,
  },
];

describe("QR payloads", () => {
  it("builds and parses the local-only payload", () => {
    expect(payload).toBe("guide:guide_test_1:anchor:anchor_qr_1");
    expect(parseQrPayload(payload)).toEqual({ guideId, anchorId: qrId });
  });

  it("rejects URLs and unrelated strings", () => {
    expect(parseQrPayload("https://example.com/guide")).toBeNull();
    expect(parseQrPayload("guide:only")).toBeNull();
    expect(parseQrPayload("")).toBeNull();
  });

  it("matches only anchors of the current guide", () => {
    const ok = matchQr(payload, guideId, anchors);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.anchor.id).toBe(qrId);

    const wrongGuide = matchQr(payload, "guide_other", anchors);
    expect(wrongGuide).toMatchObject({ ok: false, reason: "wrong-guide" });

    const unknownAnchor = matchQr("guide:guide_test_1:anchor:missing", guideId, anchors);
    expect(unknownAnchor).toMatchObject({ ok: false, reason: "unknown-anchor" });

    const malformed = matchQr("hello", guideId, anchors);
    expect(malformed).toMatchObject({ ok: false, reason: "malformed" });
  });

  it("does not match an anchor whose stored payload disagrees with its id", () => {
    const qrAnchor = anchors[0] as QrAnchor;
    const bogus: Anchor[] = [
      { ...qrAnchor, id: "anchor_qr_1", qrPayload: makeQrPayload(guideId, "other") },
    ];
    expect(matchQr(payload, guideId, bogus)).toMatchObject({ ok: false, reason: "unknown-anchor" });
  });

  it("converts detected corners to centre, size and clockwise rotation", () => {
    const detection: QrDetection = {
      data: payload,
      topLeft: { x: 100, y: 100 },
      topRight: { x: 300, y: 100 },
      bottomLeft: { x: 100, y: 300 },
      bottomRight: { x: 300, y: 300 },
    };
    const box = detectionToBox(detection, 400, 400, 800, 800);
    expect(box).toMatchObject({ cx: 400, cy: 400, width: 400, height: 400, rotation: 0 });
  });
});
