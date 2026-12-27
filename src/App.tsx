import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { getGuideRecord, listGuides } from "./lib/guide/storage";
import {
  loadActiveGuide,
  loadSettings,
  saveActiveGuide,
  saveSettings,
  type Settings,
} from "./lib/settings";
import { GuideLibrary } from "./components/GuideLibrary";
import { CameraView } from "./components/CameraView";
import { GuideDetail } from "./components/GuideDetail";
import { GuideEditor } from "./components/GuideEditor";
import { SettingsSheet } from "./components/SettingsSheet";

type Screen =
  | { name: "library" }
  | { name: "camera"; guideId: string }
  | { name: "detail"; guideId: string }
  | { name: "editor"; guideId: string; anchorId: string };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "library" });
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [showSettings, setShowSettings] = useState(false);
  const guides = useLiveQuery(() => listGuides(), []);
  const restoredRef = useRef(false);

  const guideId = screen.name === "library" ? undefined : screen.guideId;
  const guide = useLiveQuery(
    () => (guideId ? getGuideRecord(guideId) : undefined),
    [guideId],
  );

  // Reopen the last used guide directly in the camera, per the camera-first design.
  useEffect(() => {
    if (restoredRef.current || guides === undefined) return;
    if (guides.length === 0) {
      restoredRef.current = true;
      return;
    }
    restoredRef.current = true;
    const active = loadActiveGuide();
    if (active && guides.some((item) => item.id === active.guideId)) {
      setScreen({ name: "camera", guideId: active.guideId });
    }
  }, [guides]);

  useEffect(() => {
    if (guideId && guide === null) {
      setScreen({ name: "library" });
    }
  }, [guideId, guide]);

  const openSettings = useCallback(() => setShowSettings(true), []);
  const updateSettings = useCallback((next: Settings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const openGuide = useCallback((id: string) => {
    saveActiveGuide({ guideId: id });
    setScreen({ name: "camera", guideId: id });
  }, []);

  const openDetail = useCallback((id: string) => {
    setScreen({ name: "detail", guideId: id });
  }, []);

  if (guides === undefined) {
    return (
      <div className="app-boot" data-testid="app-boot">
        <span className="spinner" />
        <p>正在打开攻略库…</p>
      </div>
    );
  }

  const needsGuide = screen.name !== "library";
  if (needsGuide && guide === undefined) {
    return (
      <div className="app-boot" data-testid="app-boot">
        <span className="spinner" />
        <p>正在读取攻略…</p>
      </div>
    );
  }

  return (
    <div className={`app app-${screen.name}`}>
      {screen.name === "library" && (
        <GuideLibrary onOpen={openGuide} onEdit={openDetail} onSettings={openSettings} />
      )}

      {screen.name === "camera" && guide && (
        <CameraView
          key={guide.id}
          guide={guide}
          settings={settings}
          onExit={() => setScreen({ name: "library" })}
          onEdit={(targetGuideId, anchorId) => {
            if (anchorId) {
              setScreen({ name: "editor", guideId: targetGuideId, anchorId });
            } else {
              setScreen({ name: "detail", guideId: targetGuideId });
            }
          }}
          onSettings={openSettings}
        />
      )}

      {screen.name === "detail" && guide && (
        <GuideDetail
          guideId={screen.guideId}
          onBack={() => setScreen({ name: "library" })}
          onOpenCamera={openGuide}
          onEditAnchor={(targetGuideId, anchorId) =>
            setScreen({ name: "editor", guideId: targetGuideId, anchorId })
          }
        />
      )}

      {screen.name === "editor" && guide && (
        <GuideEditor
          guideId={screen.guideId}
          anchorId={screen.anchorId}
          onBack={() => setScreen({ name: "detail", guideId: screen.guideId })}
        />
      )}

      {showSettings && (
        <SettingsSheet
          settings={settings}
          onChange={updateSettings}
          onCleared={() => {
            restoredRef.current = true;
            setScreen({ name: "library" });
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
