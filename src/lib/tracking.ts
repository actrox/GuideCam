/** 对齐时保留一帧低分辨率图像，以固定基准搜索，避免每帧误差相加。
 * 仅估计小幅平移。低纹理、重复图案和明显旋转时宁可停止显示。
 */
type Frame = Pick<ImageData, "width" | "height" | "data">;
export function findOffset(reference: Frame, current: Frame) {
  const { width: w, height: h } = reference;
  if (w !== current.width || h !== current.height || Math.min(w, h) < 32) return null;
  const rx = Math.floor(w / 5), ry = Math.floor(h / 5);
  // 绿通道近似亮度，稀疏采样降低移动设备功耗。
  const points: number[] = [];
  for (let y = ry; y < h - ry; y += 4)
    for (let x = rx; x < w - rx; x += 4) points.push(4 * (y * w + x) + 1);
  let best = Infinity, runner = Infinity, dx = 0, dy = 0;
  for (let y = -ry; y <= ry; y++) {
    for (let x = -rx; x <= rx; x++) {
      const delta = (y * w + x) * 4;
      let diff = 0;
      for (const i of points) diff += Math.abs(reference.data[i] - current.data[i + delta]);
      const score = diff / points.length;
      if (score < best) {
        runner = best;
        best = score;
        dx = x; dy = y;
      } else runner = Math.min(runner, score);
    }
  }
  if (best > 23 || runner - best < 1.2) return null;
  return { x: dx / w, y: dy / h };
}

/** 角度需走最短弧，防止从 179° 转到 -179° 时画面翻转。 */
export function smoothAngle(from: number, to: number) {
  return from + (((to - from) % 360 + 540) % 360 - 180) * 0.6;
}
