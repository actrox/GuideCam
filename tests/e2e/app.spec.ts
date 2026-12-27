import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import QRCode from "qrcode";
import { expect, test, type Page } from "@playwright/test";

const referencePng = readFileSync(path.resolve(process.cwd(), "tests/e2e/fixtures/reference.png"));

async function useDemo(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("library")).toBeVisible();
  await page.getByRole("button", { name: "试试示例攻略" }).click();
  await expect(page.getByTestId("guide-card")).toHaveCount(1);
}

async function openDemoCamera(page: Page) {
  await page.getByTestId("guide-card").first().getByRole("button", { name: /用相机看/ }).click();
  await expect(page.getByTestId("camera-screen")).toBeVisible();
  await page.getByTestId("open-camera").click();
  await page.waitForFunction(() => {
    const video = document.querySelector('[data-testid="camera-video"]') as HTMLVideoElement | null;
    return Boolean(video && video.readyState >= 2 && video.videoWidth > 0);
  });
  await expect(page.getByTestId("camera-gate")).toHaveCount(0);
}

async function overlayPaintedPixels(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector(
      '[data-testid="overlay-canvas"]',
    ) as HTMLCanvasElement | null;
    if (!canvas) return 0;
    const ctx = canvas.getContext("2d");
    if (!ctx) return 0;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) count += 1;
    }
    return count;
  });
}


async function buildQrGuide() {
  const guideId = "guide_qr_test";
  const anchorId = "anchor_qr_scan";
  const payload = `guide:${guideId}:anchor:${anchorId}`;
  const qrDataUrl = await QRCode.toDataURL(payload, { width: 512, margin: 0 });
  const qrBytes = Buffer.from(qrDataUrl.split(",")[1], "base64");
  const manifest = {
    format: "guide",
    schemaVersion: 1,
    id: guideId,
    title: "二维码对齐测试",
    author: { name: "测试" },
    license: "CC0",
    createdAt: "2026-12-25T00:00:00.000Z",
  };
  const anchors = {
    schemaVersion: 1,
    anchors: [
      {
        id: anchorId,
        poiId: "poi_qr",
        type: "qr",
        qrPayload: payload,
        qrImage: `anchors/qr/${anchorId}.png`,
        qrWidthPx: 512,
        hint: "扫描测试二维码",
      },
    ],
  };
  const scene = {
    schemaVersion: 1,
    guideId,
    pois: [{ id: "poi_qr", name: "扫码点", anchorIds: [anchorId], order: 1 }],
    annotations: [
      {
        id: "ann_qr_text",
        anchorId,
        kind: "text",
        space: "planar",
        position: [0.5, 0.9],
        text: "扫码成功",
        fontSize: 0.13,
        color: "#fff8ec",
        background: "rgba(38,22,12,0.72)",
      },
    ],
  };
  const zip = new JSZip();
  zip.file("manifest.json", JSON.stringify(manifest));
  zip.file("scene.json", JSON.stringify(scene));
  zip.file("anchors/anchors.json", JSON.stringify(anchors));
  zip.file(`anchors/qr/${anchorId}.png`, qrBytes);
  return { bytes: await zip.generateAsync({ type: "uint8array" }), payload, qrBytes };
}

async function buildExternalGuide(): Promise<Uint8Array> {
  const manifest = {
    format: "guide",
    schemaVersion: 1,
    id: "guide_import_test",
    title: "导入测试攻略",
    description: "从外部 .guide 导入的测试包",
    author: { name: "外部作者" },
    license: "CC0",
    createdAt: "2026-12-25T00:00:00.000Z",
    preview: "media/ref.png",
  };
  const anchors = {
    schemaVersion: 1,
    anchors: [
      {
        id: "anchor_img_import",
        poiId: "poi_import",
        type: "image",
        referenceMedia: "media/ref.png",
        referenceWidth: 900,
        referenceHeight: 650,
        hint: "对齐测试图",
      },
    ],
  };
  const scene = {
    schemaVersion: 1,
    guideId: manifest.id,
    pois: [
      {
        id: "poi_import",
        name: "导入点",
        anchorIds: ["anchor_img_import"],
        order: 1,
      },
    ],
    annotations: [
      {
        id: "ann_import_1",
        anchorId: "anchor_img_import",
        kind: "text",
        space: "planar",
        position: [0.5, 0.35],
        text: "从这里开始",
        fontSize: 0.08,
        color: "#fff8ec",
        background: "rgba(38,22,12,0.72)",
      },
    ],
  };
  const zip = new JSZip();
  zip.file("manifest.json", JSON.stringify(manifest));
  zip.file("scene.json", JSON.stringify(scene));
  zip.file("anchors/anchors.json", JSON.stringify(anchors));
  zip.file("media/ref.png", referencePng);
  return zip.generateAsync({ type: "uint8array" });
}

test.describe("GuideCam library", () => {
  test("empty state, demo guide and no external requests", async ({ page }) => {
    const external: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (/^https?:\/\//.test(url) && !url.startsWith("http://127.0.0.1")) external.push(url);
    });

    await page.goto("/");
    await expect(page.getByTestId("library-empty")).toBeVisible();

    await page.getByRole("button", { name: "试试示例攻略" }).click();
    await expect(page.getByTestId("guide-card")).toHaveCount(1);
    await expect(page.getByTestId("guide-card")).toContainText("老城区半日漫步");
    await expect(page.getByTestId("guide-card")).toContainText("2 个攻略点");
    expect(external).toEqual([]);
  });
});

test.describe("GuideCam camera", () => {
  test("opens camera, aligns a reference, captures and exports a photo", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await useDemo(page);
    await openDemoCamera(page);

    await expect(page.getByTestId("unaligned-chip")).toContainText("未对齐");
    await page.getByTestId("align-button").click();
    await expect(page.getByTestId("manual-align")).toBeVisible();
    await page.getByTestId("manual-done").click();
    await expect(page.getByTestId("aligned-chip")).toContainText("参照图已对齐");
    await expect.poll(() => overlayPaintedPixels(page)).toBeGreaterThan(150);

    await page.getByTestId("shutter").click();
    await expect(page.getByTestId("capture-preview")).toBeVisible();
    await expect(page.getByTestId("capture-preview").locator("img")).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("capture-download").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.jpg$/);
    const saved = await download.path();
    expect(saved).toBeTruthy();
    const size = readFileSync(saved!).length;
    expect(size).toBeGreaterThan(5000);
    await page.getByTestId("capture-retake").click();
    await expect(page.getByTestId("capture-preview")).toHaveCount(0);

    // POI sheet: switch to the QR alignment screen, then the QR anchor's manual fallback.
    await page.getByTestId("poi-button").click();
    await expect(page.getByTestId("pois-sheet")).toBeVisible();
    await expect(page.getByTestId("poi-sheet-card")).toHaveCount(2);
    const streetRow = page.getByTestId("poi-sheet-card").filter({ hasText: "老街入口" });
    await streetRow.getByRole("button", { name: /扫描二维码/ }).click();
    await expect(page.getByTestId("qr-align")).toBeVisible();
    await expect(page.getByTestId("qr-align")).toContainText("本地识别");
    await page.getByTestId("qr-to-manual").click();
    await expect(page.getByTestId("manual-align")).toBeVisible();
    await page.getByRole("button", { name: "取消对齐" }).click();
    await expect(page.getByTestId("aligned-chip")).toContainText("参照图已对齐");

    // Switching lenses clears a stale alignment.
    await page.getByTestId("switch-camera").click();
    await expect(page.getByTestId("unaligned-chip")).toBeVisible();
  });
});


test.describe("GuideCam QR alignment", () => {
  test("decodes a local QR anchor from the camera and shows its overlay", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { bytes, qrBytes } = await buildQrGuide();

    await page.addInitScript(
      ({ qrBase64 }) => {
        let streamPromise: Promise<MediaStream> | null = null;
        Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
          configurable: true,
          value: () => {
            if (!streamPromise) {
              streamPromise = (async () => {
                const img = new Image();
                img.src = `data:image/png;base64,${qrBase64}`;
                await img.decode();
                const canvas = document.createElement("canvas");
                canvas.width = 480;
                canvas.height = 960;
                const ctx = canvas.getContext("2d")!;
                const draw = () => {
                  ctx.fillStyle = "#f2ecdf";
                  ctx.fillRect(0, 0, 480, 960);
                  ctx.fillStyle = "#2b1d13";
                  ctx.font = "600 26px sans-serif";
                  ctx.fillText("GuideCam 现场码", 148, 250);
                  ctx.drawImage(img, 140, 300, 200, 200);
                };
                draw();
                const stream = canvas.captureStream(8);
                window.setInterval(draw, 120);
                return stream;
              })();
            }
            return streamPromise;
          },
        });
      },
      { qrBase64: qrBytes.toString("base64") },
    );

    await page.goto("/");
    await expect(page.getByTestId("library")).toBeVisible();
    await page.getByTestId("guide-file-input").setInputFiles({
      name: "qr-test.guide",
      mimeType: "application/zip",
      buffer: Buffer.from(bytes),
    });
    await expect(page.getByTestId("guide-card")).toContainText("二维码对齐测试");
    await page
      .getByTestId("guide-card")
      .filter({ hasText: "二维码对齐测试" })
      .getByRole("button", { name: /用相机看/ })
      .click();
    await page.getByTestId("open-camera").click();
    await page.waitForFunction(() => {
      const video = document.querySelector('[data-testid="camera-video"]') as HTMLVideoElement | null;
      return Boolean(video && video.readyState >= 2 && video.videoWidth > 0);
    });
    await expect(page.getByTestId("align-button")).toContainText("扫描二维码");
    await page.getByTestId("align-button").click();
    await expect(page.getByTestId("qr-align")).toBeVisible();
    // The scanner throttles to ~150ms; allow several frames for jsQR to decode.
    await expect(page.getByTestId("aligned-chip")).toContainText("二维码", { timeout: 25_000 });
    await expect.poll(() => overlayPaintedPixels(page)).toBeGreaterThan(80);
  });
});

test.describe("GuideCam import/export", () => {
  test("imports a .guide package, aligns it, exports it and re-imports it", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("library")).toBeVisible();

    const guideBytes = await buildExternalGuide();
    await page.getByTestId("guide-file-input").setInputFiles({
      name: "import-test.guide",
      mimeType: "application/zip",
      buffer: Buffer.from(guideBytes),
    });
    await expect(page.getByTestId("guide-card")).toContainText("导入测试攻略");

    await page
      .getByTestId("guide-card")
      .filter({ hasText: "导入测试攻略" })
      .getByRole("button", { name: /用相机看/ })
      .click();
    await page.getByTestId("open-camera").click();
    await page.waitForFunction(() => {
      const video = document.querySelector('[data-testid="camera-video"]') as HTMLVideoElement | null;
      return Boolean(video && video.readyState >= 2 && video.videoWidth > 0);
    });
    await page.getByTestId("align-button").click();
    await expect(page.getByTestId("manual-align")).toBeVisible();
    await page.getByTestId("manual-done").click();
    await expect(page.getByTestId("aligned-chip")).toContainText("参照图已对齐");
    await expect.poll(() => overlayPaintedPixels(page)).toBeGreaterThan(150);

    await page.getByTestId("library-button").click();
    await expect(page.getByTestId("library")).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "导出 导入测试攻略" })
      .click();
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "已检查，导出" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("导入测试攻略.guide");
    const exportedPath = await download.path();
    const exported = readFileSync(exportedPath!);
    const zip = await JSZip.loadAsync(exported);
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
    const scene = JSON.parse(await zip.file("scene.json")!.async("string"));
    expect(manifest.title).toBe("导入测试攻略");
    expect(manifest.signature).toBeUndefined();
    expect(manifest.files["scene.json"]).toMatch(/^sha256:/);
    expect(scene.annotations).toHaveLength(1);
    expect(scene.annotations[0].text).toBe("从这里开始");
    await expect(zip.file("anchors/anchors.json")).not.toBeNull();
    await expect(zip.file("media/ref.png")).not.toBeNull();

    // Re-import the exported package; the user confirms overwriting the local copy.
    await page.getByTestId("guide-file-input").setInputFiles({
      name: "import-test.guide",
      mimeType: "application/zip",
      buffer: exported,
    });
    await expect(page.getByTestId("confirm-dialog")).toBeVisible();
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "覆盖导入" }).click();
    await expect(page.getByTestId("guide-card")).toHaveCount(1);
    await expect(page.getByTestId("guide-card")).toContainText("导入测试攻略");
  });
});

test.describe("GuideCam authoring", () => {
  test("creates a guide, adds a POI and reference, draws 2D content and exports", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 920 });
    await page.goto("/");
    await expect(page.getByTestId("library")).toBeVisible();
    await page.getByRole("button", { name: "新建攻略" }).click();
    await expect(page.getByTestId("new-guide-sheet")).toBeVisible();
    await page.getByTestId("new-guide-title").fill("我的测试路线");
    await page.getByRole("button", { name: "创建并继续" }).click();
    await expect(page.getByTestId("guide-detail")).toBeVisible();
    await expect(page.getByTestId("guide-detail")).toContainText("我的测试路线");

    await page.getByTestId("add-poi").click();
    await expect(page.getByTestId("poi-form")).toBeVisible();
    await page.getByTestId("poi-name").fill("入口");
    await page.getByTestId("poi-description").fill("从这里开始");
    await page.getByTestId("poi-submit").click();
    await expect(page.getByTestId("poi-card")).toHaveCount(1);
    await expect(page.getByTestId("poi-card")).toContainText("入口");

    await page.getByTestId("add-qr").click();
    await expect(page.getByTestId("anchor-row")).toHaveCount(1);
    await expect(page.getByTestId("anchor-row")).toContainText("二维码锚点");
    await expect(page.getByTestId("anchor-row")).toContainText("guide:");

    await page.getByTestId("add-reference").click();
    await page.getByTestId("reference-file-input").setInputFiles({
      name: "reference.png",
      mimeType: "image/png",
      buffer: referencePng,
    });
    await expect(page.getByTestId("anchor-row")).toHaveCount(2);
    const referenceRow = page.getByTestId("anchor-row").filter({ hasText: "参照图锚点" });
    await expect(referenceRow).toContainText("参照图锚点");

    await referenceRow.getByTestId("edit-anchor").click();
    await expect(page.getByTestId("guide-editor")).toBeVisible();
    await expect(page.locator(".editor-loading-media")).toHaveCount(0);
    const canvas = page.getByTestId("editor-canvas");
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    const { x, y, width, height } = box!;

    await page.getByTestId("tool-stroke").click();
    await page.mouse.move(x + width * 0.25, y + height * 0.4);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.4, y + height * 0.5, { steps: 8 });
    await page.mouse.move(x + width * 0.58, y + height * 0.42, { steps: 8 });
    await page.mouse.up();

    await page.getByTestId("tool-text").click();
    await page.mouse.click(x + width * 0.55, y + height * 0.25);
    await expect(page.getByTestId("text-dialog")).toBeVisible();
    await page.getByTestId("text-input").fill("在这里拍一张");
    await page.getByTestId("text-submit").click();
    await expect(page.getByTestId("text-dialog")).toHaveCount(0);
    await expect(page.getByTestId("editor-undo")).toBeEnabled();

    await page.getByTestId("editor-save").click();
    await expect(page.getByText("已保存 2 个 2D 元素。")).toBeVisible();
    await page.getByTestId("editor-back").click();
    await expect(page.getByTestId("guide-detail")).toBeVisible();
    await expect(referenceRow).toContainText("2 个 2D 元素");

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出 .guide" }).click();
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "已检查，导出" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("我的测试路线.guide");
    const exportedPath = await download.path();
    const zip = await JSZip.loadAsync(readFileSync(exportedPath!));
    const scene = JSON.parse(await zip.file("scene.json")!.async("string"));
    const anchors = JSON.parse(await zip.file("anchors/anchors.json")!.async("string"));
    expect(scene.annotations).toHaveLength(2);
    expect(scene.annotations.map((ann: { kind: string }) => ann.kind).sort()).toEqual([
      "stroke",
      "text",
    ]);
    const imageAnchor = anchors.anchors.find((anchor: { type: string }) => anchor.type === "image");
    const qrAnchor = anchors.anchors.find((anchor: { type: string }) => anchor.type === "qr");
    expect(imageAnchor).toBeTruthy();
    expect(imageAnchor.referenceWidth).toBe(900);
    expect(imageAnchor.referenceHeight).toBe(650);
    expect(qrAnchor?.qrPayload).toMatch(/^guide:/);
  });

  test("saves a printable QR PNG from a guide", async ({ page }) => {
    await useDemo(page);
    await page.getByTestId("guide-card").first().getByRole("button", { name: "编辑" }).click();
    await expect(page.getByTestId("guide-detail")).toBeVisible();
    const qrRow = page.getByTestId("anchor-row").filter({ hasText: "二维码锚点" });
    await expect(qrRow).toHaveCount(1);
    const downloadPromise = page.waitForEvent("download");
    await qrRow.getByTestId("save-qr").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/-qr\.png$/);
    const bytes = readFileSync(await download.path());
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });
});

test.describe("GuideCam offline PWA", () => {
  test.use({ serviceWorkers: "allow" });

  test("reloads from the service worker cache after the network goes away", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("library")).toBeVisible();
    await page.getByRole("button", { name: "试试示例攻略" }).click();
    await expect(page.getByTestId("guide-card")).toHaveCount(1);

    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, {
      timeout: 30_000,
    });

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId("library")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("guide-card")).toContainText("老城区半日漫步");

    // IndexedDB and the local editor still work with no network.
    await page
      .getByTestId("guide-card")
      .first()
      .getByRole("button", { name: "编辑" })
      .click();
    await expect(page.getByTestId("guide-detail")).toBeVisible();
    await page.getByTestId("edit-anchor").first().click();
    await expect(page.getByTestId("guide-editor")).toBeVisible();
    await expect(page.locator(".editor-loading-media")).toHaveCount(0);

    await context.setOffline(false);
  });
});
