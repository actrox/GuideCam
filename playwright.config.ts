import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.GUIDECAM_E2E_PORT || 4175);
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    browserName: "firefox",
    viewport: { width: 1440, height: 960 },
    locale: "zh-CN",
    serviceWorkers: "block",
    acceptDownloads: true,
    permissions: ["geolocation"],
    geolocation: { latitude: 31.2304, longitude: 121.4737 },
    launchOptions: {
      firefoxUserPrefs: {
        "security.sandbox.content.level": 0,
        "gfx.webrender.software": true,
        "dom.ipc.processCount": 1,
        "media.navigator.streams.fake": true,
        "media.navigator.permission.disabled": true,
        "media.autoplay.default": 0,
      },
    },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npm run build && python3 -m http.server ${PORT} --bind 127.0.0.1 --directory dist`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
