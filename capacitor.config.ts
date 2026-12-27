import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.guidecam.app",
  appName: "GuideCam",
  webDir: "dist",
  backgroundColor: "#0c0b0a",
  android: {
    backgroundColor: "#0c0b0a",
    allowMixedContent: false,
  },
  server: {
    androidScheme: "https",
  },
};

export default config;
