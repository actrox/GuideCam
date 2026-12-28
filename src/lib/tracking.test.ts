import { expect, it } from "vitest";
import { findOffset, smoothAngle } from "./tracking";
it("匹配平移，低纹理拒绝，越过角度边界不翻转", () => {
  const frame = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
  expect(findOffset(frame, frame)).toBeNull();
  for (let i = 0; i < frame.data.length; i++) frame.data[i] = 128 + 120 * Math.sin(i * i);
  const next = { ...frame, data: frame.data.slice() };
  next.data.set(frame.data.subarray(0, -12), 12);
  expect(findOffset(frame, next)).toEqual({ x: 3 / 64, y: 0 });
  expect(smoothAngle(179, -179)).toBeCloseTo(180.2);
});
