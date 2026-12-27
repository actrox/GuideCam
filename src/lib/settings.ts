export interface Settings {
  liveQr: boolean;
  mirrorSelfie: boolean;
  overlayOpacity: number;
  saveToGallery: boolean;
}

export interface ActiveGuide {
  guideId: string;
  poiId?: string;
}

const SETTINGS_KEY = "guidecam.settings.v1";
const ACTIVE_KEY = "guidecam.active.v1";

export const DEFAULT_SETTINGS: Settings = {
  liveQr: true,
  mirrorSelfie: true,
  overlayOpacity: 1,
  saveToGallery: false,
};

function storageAvailable(): boolean {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
}

export function loadSettings(): Settings {
  if (!storageAvailable()) return { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      liveQr: typeof parsed.liveQr === "boolean" ? parsed.liveQr : DEFAULT_SETTINGS.liveQr,
      mirrorSelfie:
        typeof parsed.mirrorSelfie === "boolean"
          ? parsed.mirrorSelfie
          : DEFAULT_SETTINGS.mirrorSelfie,
      overlayOpacity:
        typeof parsed.overlayOpacity === "number"
          ? Math.max(0.15, Math.min(1, parsed.overlayOpacity))
          : DEFAULT_SETTINGS.overlayOpacity,
      saveToGallery:
        typeof parsed.saveToGallery === "boolean"
          ? parsed.saveToGallery
          : DEFAULT_SETTINGS.saveToGallery,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  if (!storageAvailable()) return;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be full or blocked; settings silently fall back to defaults.
  }
}

export function loadActiveGuide(): ActiveGuide | null {
  if (!storageAvailable()) return null;
  try {
    const raw = localStorage.getItem(ACTIVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveGuide>;
    if (typeof parsed.guideId !== "string" || !parsed.guideId) return null;
    return {
      guideId: parsed.guideId,
      poiId: typeof parsed.poiId === "string" ? parsed.poiId : undefined,
    };
  } catch {
    return null;
  }
}

export function saveActiveGuide(active: ActiveGuide | null): void {
  if (!storageAvailable()) return;
  try {
    if (active) localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    // ignore
  }
}
