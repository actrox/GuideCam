// Generate GuideCam launcher icons, adaptive foregrounds and splash screens.
// Run after `npx cap add android` and before building the APK.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const res = join(root, "android", "app", "src", "main", "res");
const FONT_REGULAR = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc";
const FONT_BOLD = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc";
const font = {
  loadSystemFonts: true,
  defaultFontFamily: "Noto Sans CJK SC",
  fontFiles: [FONT_REGULAR, FONT_BOLD],
};

function render(svg, width, outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: width }, font });
  writeFileSync(outPath, resvg.render().asPng());
}

const iconSvg = readFileSync(join(root, "public", "icons", "icon.svg"), "utf8");
const iconInner = iconSvg
  .replace(/^[\s\S]*?<svg[^>]*>/, "")
  .replace(/<\/svg>\s*$/, "");

const roundIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <clipPath id="round"><circle cx="256" cy="256" r="256"/></clipPath>
  </defs>
  <g clip-path="url(#round)">${iconInner.replace(/rx="112"/g, "")}</g>
</svg>`;

const foregroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">
  <g transform="translate(54 54)">
    <circle r="27" fill="#17110c" stroke="#ffb057" stroke-width="4"/>
    <path d="M0 -20a20 20 0 0 1 17 30L0 -10z" fill="#ffd79d"/>
    <path d="M17 10a20 20 0 0 1-34 0L0 -10z" fill="#ffb057"/>
    <path d="M-17 10a20 20 0 0 1 0-30L0 -10z" fill="rgba(255,214,157,0.55)"/>
    <circle r="9" fill="#17110c"/>
    <circle r="4" fill="#ffe2b4"/>
    <path d="M-24 24 L-4 6" stroke="#ffb057" stroke-width="5" stroke-linecap="round"/>
    <path d="M-4 6 L-4 16 M-4 6 L-14 6" stroke="#ffb057" stroke-width="5" stroke-linecap="round"/>
  </g>
</svg>`;

function splashSvg(width, height) {
  const min = Math.min(width, height);
  const logo = Math.round(min * 0.24);
  const x = Math.round((width - logo) / 2);
  const y = Math.round(height * 0.38 - logo * 0.35);
  const titleSize = Math.round(min * 0.09);
  const subSize = Math.round(min * 0.026);
  const titleY = Math.min(height - min * 0.18, y + logo + titleSize * 1.5);
  const subY = titleY + subSize * 1.9;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <radialGradient id="g1" cx="80%" cy="10%" r="80%">
        <stop offset="0" stop-color="#ff9b4a" stop-opacity="0.26"/>
        <stop offset="0.6" stop-color="#3a2414" stop-opacity="0.08"/>
        <stop offset="1" stop-color="#0c0b0a" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="g2" cx="10%" cy="100%" r="80%">
        <stop offset="0" stop-color="#ff6b57" stop-opacity="0.14"/>
        <stop offset="1" stop-color="#0c0b0a" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="#0c0b0a"/>
    <rect width="${width}" height="${height}" fill="url(#g1)"/>
    <rect width="${width}" height="${height}" fill="url(#g2)"/>
    <circle cx="${x + logo / 2}" cy="${y + logo / 2}" r="${logo * 0.68}" fill="none" stroke="#ffbf5b" stroke-opacity="0.45" stroke-width="${Math.max(1.5, min * 0.004)}"/>
    <circle cx="${x + logo / 2}" cy="${y + logo / 2}" r="${logo * 0.38}" fill="#17110c" stroke="#ffb057" stroke-width="${Math.max(2, min * 0.01)}"/>
    <circle cx="${x + logo / 2}" cy="${y + logo / 2}" r="${logo * 0.12}" fill="#ffe2b4"/>
    <path d="M ${x + logo * 0.12} ${y + logo * 0.82} l ${logo * 0.28} ${-logo * 0.28}" stroke="#ffb057" stroke-width="${Math.max(2, min * 0.01)}" stroke-linecap="round"/>
    <text x="${width / 2}" y="${titleY}" text-anchor="middle" font-family="Noto Sans CJK SC, sans-serif" font-weight="800" font-size="${titleSize}" fill="#fff8ee">GuideCam</text>
    <text x="${width / 2}" y="${subY}" text-anchor="middle" font-family="Noto Sans CJK SC, sans-serif" font-weight="600" font-size="${subSize}" letter-spacing="${subSize * 0.06}" fill="#ffbf5b">取景攻略 · 本地优先</text>
  </svg>`;
}

const launcherSizes = {
  mdpi: { launcher: 48, foreground: 108 },
  hdpi: { launcher: 72, foreground: 162 },
  xhdpi: { launcher: 96, foreground: 216 },
  xxhdpi: { launcher: 144, foreground: 324 },
  xxxhdpi: { launcher: 192, foreground: 432 },
};

for (const [density, sizes] of Object.entries(launcherSizes)) {
  render(iconSvg, sizes.launcher, join(res, `mipmap-${density}`, "ic_launcher.png"));
  render(roundIconSvg, sizes.launcher, join(res, `mipmap-${density}`, "ic_launcher_round.png"));
  render(foregroundSvg, sizes.foreground, join(res, `mipmap-${density}`, "ic_launcher_foreground.png"));
}

const splashes = [
  ["drawable/splash.png", 480, 320],
  ["drawable-land-mdpi/splash.png", 480, 320],
  ["drawable-land-hdpi/splash.png", 800, 480],
  ["drawable-land-xhdpi/splash.png", 1280, 720],
  ["drawable-land-xxhdpi/splash.png", 1600, 960],
  ["drawable-land-xxxhdpi/splash.png", 1920, 1280],
  ["drawable-port-mdpi/splash.png", 320, 480],
  ["drawable-port-hdpi/splash.png", 480, 800],
  ["drawable-port-xhdpi/splash.png", 720, 1280],
  ["drawable-port-xxhdpi/splash.png", 960, 1600],
  ["drawable-port-xxxhdpi/splash.png", 1280, 1920],
];
for (const [file, width, height] of splashes) {
  render(splashSvg(width, height), width, join(res, file));
}

writeFileSync(
  join(res, "values", "ic_launcher_background.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0C0B0A</color>\n</resources>\n`,
);
console.log("Generated GuideCam Android icons, foregrounds and splash screens.");
