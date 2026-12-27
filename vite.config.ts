import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GuideCam is a static PWA: no server routes, no external requests.
// `base: "./"` keeps the build relocatable (GitHub Pages sub-path, Capacitor, file hosting).
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: false,
  },
  server: { host: "127.0.0.1", port: 5175 },
  preview: { host: "127.0.0.1", port: 4175 },
});
