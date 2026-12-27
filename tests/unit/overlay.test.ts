import { describe, expect, it } from "vitest";
import {
  fitTransform,
  mapPoint,
  referenceSpec,
  unmapPoint,
  type AlignTransform,
} from "../../src/lib/overlay";
import type { Anchor } from "../../src/lib/guide/types";

const view = { width: 1000, height: 1000 };
const refW = 1600;
const refH = 1200;

describe("2D similarity transform", () => {
  it("maps the centre and corners with translation/rotation/scale", () => {
    const t: AlignTransform = { cx: 0.5, cy: 0.5, scale: 0.0005, rotation: 0 };
    expect(mapPoint(t, 0.5, 0.5, refW, refH, view)).toEqual({ x: 500, y: 500 });
    const topLeft = mapPoint(t, 0, 0, refW, refH, view);
    expect(topLeft.x).toBeCloseTo(100, 6);
    expect(topLeft.y).toBeCloseTo(200, 6);
    const bottomRight = mapPoint(t, 1, 1, refW, refH, view);
    expect(bottomRight.x).toBeCloseTo(900, 6);
    expect(bottomRight.y).toBeCloseTo(800, 6);
  });

  it("rotates clockwise in canvas coordinates", () => {
    const t: AlignTransform = { cx: 0.5, cy: 0.5, scale: 0.001, rotation: 90 };
    const right = mapPoint(t, 1, 0.5, 1000, 1000, view);
    expect(right.x).toBeCloseTo(500, 6);
    expect(right.y).toBeCloseTo(1000, 6);
  });

  it("round-trips arbitrary view points", () => {
    const t: AlignTransform = { cx: 0.42, cy: 0.61, scale: 0.0007, rotation: 33 };
    for (const [u, v] of [
      [0.1, 0.2],
      [0.5, 0.5],
      [0.91, 0.77],
    ]) {
      const p = mapPoint(t, u, v, refW, refH, view);
      const back = unmapPoint(t, p.x, p.y, refW, refH, view);
      expect(back.u).toBeCloseTo(u, 8);
      expect(back.v).toBeCloseTo(v, 8);
    }
  });

  it("fits a reference image inside the view", () => {
    const t = fitTransform(refW, refH, view, 0.82);
    const topLeft = mapPoint(t, 0, 0, refW, refH, view);
    const bottomRight = mapPoint(t, 1, 1, refW, refH, view);
    expect(topLeft.x).toBeGreaterThanOrEqual(0);
    expect(topLeft.y).toBeGreaterThanOrEqual(0);
    expect(bottomRight.x).toBeLessThanOrEqual(1000);
    expect(bottomRight.y).toBeLessThanOrEqual(1000);
    expect(Math.abs(bottomRight.y - topLeft.y) / 1000).toBeCloseTo(0.615, 2);
  });

  it("returns a square virtual reference for QR anchors", () => {
    const anchor: Anchor = {
      id: "a",
      poiId: "p",
      type: "qr",
      qrPayload: "guide:g:anchor:a",
      qrImage: "anchors/qr/a.png",
    };
    expect(referenceSpec(anchor)).toEqual({ width: 512, height: 512, media: "anchors/qr/a.png" });
  });
});
