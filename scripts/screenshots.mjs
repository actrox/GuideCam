// Generate README screenshots from the built app with a demo camera image.
// Usage: npm run build && node scripts/screenshots.mjs
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { firefox } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.GUIDECAM_SHOTS_PORT || 4185);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = join(ROOT, "shots");
mkdirSync(SHOTS, { recursive: true });

if (!existsSync(join(ROOT, "dist", "index.html"))) {
  console.error("dist/ not found — run `npm run build` first.");
  process.exit(1);
}

const server = spawn(
  "python3",
  ["-m", "http.server", String(PORT), "--bind", "127.0.0.1", "--directory", join(ROOT, "dist")],
  { stdio: "ignore" },
);

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(BASE);
      if (response.ok) return;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("preview server did not start");
}

const browser = await firefox.launch({
  firefoxUserPrefs: {
    "security.sandbox.content.level": 0,
    "gfx.webrender.software": true,
    "dom.ipc.processCount": 1,
    "media.navigator.streams.fake": true,
    "media.navigator.permission.disabled": true,
    "media.autoplay.default": 0,
    "media.videocontrols.picture-in-picture.enabled": false,
    "media.videocontrols.picture-in-picture.video-toggle.enabled": false,
  },
});

async function dismissToasts(page) {
  await page.evaluate(() => {
    document.querySelectorAll(".toast-close").forEach((button) => button.click());
  });
  await page.waitForTimeout(250);
}

async function calm(page) {
  await page.mouse.move(20, 20);
  await page.waitForTimeout(650);
}

async function makeContext(viewport, imageUrl) {
  const context = await browser.newContext({
    viewport,
    locale: "zh-CN",
    permissions: ["geolocation"],
    geolocation: { latitude: 31.2304, longitude: 121.4737 },
    serviceWorkers: "block",
  });
  if (imageUrl) {
    await context.addInitScript((source) => {
      let streamPromise = null;
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: () => {
          if (!streamPromise) {
            streamPromise = (async () => {
              const img = new Image();
              img.src = source;
              await img.decode();
              const canvas = document.createElement("canvas");
              canvas.width = 1600;
              canvas.height = 1200;
              const ctx = canvas.getContext("2d");
              const draw = () => ctx.drawImage(img, 0, 0, 1600, 1200);
              draw();
              const stream = canvas.captureStream(8);
              window.setInterval(draw, 200);
              return stream;
            })();
          }
          return streamPromise;
        },
      });
    }, imageUrl);
  }
  return context;
}

async function openDemoCamera(page) {
  await page.goto(BASE);
  await page.getByRole("button", { name: "试试示例攻略" }).click();
  await page.getByTestId("guide-card").first().waitFor();
  await page.getByTestId("guide-card").first().getByRole("button", { name: /用相机看/ }).click();
  await page.getByTestId("open-camera").click();
  await page.waitForFunction(() => {
    const video = document.querySelector('[data-testid="camera-video"]');
    return Boolean(video && video.readyState >= 2 && video.videoWidth > 0);
  });
  await dismissToasts(page);
}

try {
  await waitForServer();

  // 1. Extract the demo reference image so the fake camera can display the same scene.
  const extractContext = await makeContext({ width: 1000, height: 800 });
  const extractPage = await extractContext.newPage();
  await extractPage.goto(BASE);
  await extractPage.getByRole("button", { name: "试试示例攻略" }).click();
  await extractPage.getByTestId("guide-card").first().waitFor();
  const referenceBase64 = await extractPage.evaluate(async () => {
    const openDb = () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("guidecam");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const get = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await openDb();
    const tx = db.transaction(["guides", "media"], "readonly");
    const [guides, media] = await Promise.all([
      get(tx.objectStore("guides").getAll()),
      get(tx.objectStore("media").getAll()),
    ]);
    const guide = guides[0];
    const row = media.find((item) => item.guideId === guide.id && item.path === "media/ref-street.png");
    if (!row) throw new Error("demo reference not found");
    const bytes = new Uint8Array(await row.blob.arrayBuffer());
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  });
  await extractContext.close();
  const imageUrl = `data:image/png;base64,${referenceBase64}`;

  // 2. Desktop camera: align, capture, inspect.
  const context = await makeContext({ width: 1280, height: 800 }, imageUrl);
  const page = await context.newPage();
  await openDemoCamera(page);
  await page.getByTestId("align-button").click();
  await page.getByTestId("manual-align").waitFor();
  // Zoom the reference toward cover so it matches the fake camera scene.
  for (let i = 0; i < 6; i += 1) {
    await page.getByRole("button", { name: "放大" }).click();
  }
  await calm(page);
  await page.screenshot({ path: join(SHOTS, "feature-align.png") });
  await page.getByTestId("manual-done").click();
  await page.getByTestId("aligned-chip").waitFor();
  await dismissToasts(page);
  await calm(page);
  await page.screenshot({ path: join(SHOTS, "feature-camera.png") });

  await page.getByTestId("shutter").click();
  await page.getByTestId("capture-preview").waitFor();
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SHOTS, "feature-capture.png") });
  await page.getByTestId("capture-retake").click();

  // 3. Guide detail and editor.
  await page.getByTestId("library-button").click();
  await page.getByTestId("guide-card").first().getByRole("button", { name: "编辑" }).click();
  await page.getByTestId("guide-detail").waitFor();
  await dismissToasts(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, "feature-detail.png") });

  await page.getByTestId("edit-anchor").first().click();
  await page.getByTestId("guide-editor").waitFor();
  await page.waitForFunction(() => !document.querySelector(".editor-loading-media"));
  const box = await page.getByTestId("editor-canvas").boundingBox();
  if (box) {
    const scale = Math.min((box.width * 0.9) / 1600, (box.height * 0.9) / 1200);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2 + (0.24 - 0.5) * 1200 * scale;
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
  }
  await page.screenshot({ path: join(SHOTS, "feature-editor.png") });
  await page.getByTestId("editor-back").click();
  await page.getByTestId("guide-detail").waitFor();
  await page.getByRole("button", { name: "返回攻略库" }).click();
  await page.getByTestId("library").waitFor();

  // 4. Library with a few distinguishable guides.
  for (const [title, description] of [
    ["校园小店巡礼", "三个入口，五家只有熟人知道的小店。"],
    ["河畔夜拍点", "等灯亮起来，再按下快门。"],
  ]) {
    await page.getByRole("button", { name: /新建/ }).click();
    await page.getByTestId("new-guide-title").fill(title);
    const sheet = page.getByTestId("new-guide-sheet");
    await sheet.locator("textarea").fill(description);
    await page.getByRole("button", { name: "创建并继续" }).click();
    await page.getByTestId("guide-detail").waitFor();
    await page.getByRole("button", { name: "返回攻略库" }).click();
    await page.getByTestId("library").waitFor();
    await dismissToasts(page);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SHOTS, "feature-library.png") });

  // 5. Mobile camera layout with the same demo camera scene and shared local data.
  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.goto(BASE);
  await mobile.getByTestId("open-camera").click();
  await mobile.waitForFunction(() => {
    const video = document.querySelector('[data-testid="camera-video"]');
    return Boolean(video && video.readyState >= 2 && video.videoWidth > 0);
  });
  await dismissToasts(mobile);
  await mobile.mouse.move(20, 20);
  await mobile.waitForTimeout(700);
  await mobile.screenshot({ path: join(SHOTS, "feature-camera-mobile.png") });

  await context.close();
  console.log("Screenshots written to shots/.");
} finally {
  await browser.close();
  server.kill();
}
