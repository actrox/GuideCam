import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Anchor, GuidePoi, GuideRecord } from "../lib/guide/types";
import {
  clampTransform,
  drawAnnotations,
  drawReferenceImage,
  initialAlignTransform,
  referenceSpec,
  type AlignTransform,
  type ViewSize,
} from "../lib/overlay";
import {
  classifyCameraError,
  openCameraStream,
  stopStream,
  type CameraError,
  type Facing,
} from "../lib/camera";
import { formatDistance, nearbyPois, sortPoisByDistance, type LatLng } from "../lib/geo";
import {
  captureFrame,
  detectionToBox,
  matchQr,
  scanVideoForQr,
} from "../lib/qr";
import { findOffset, smoothAngle } from "../lib/tracking";
import { compositeCapture } from "../lib/capture";
import { useGuideMedia } from "../lib/useGuideMedia";
import { saveActiveGuide, type Settings } from "../lib/settings";
import { PoisSheet } from "./PoisSheet";
import { CapturePreview } from "./CapturePreview";
import { PhotosSheet } from "./PhotosSheet";
import { useToast } from "./Toast";
import { Icon } from "./Icon";

interface AlignedState {
  anchorId: string;
  transform: AlignTransform;
  method: "manual" | "qr";
  at: number;
  viewAtAlign: ViewSize;
}

interface Props {
  guide: GuideRecord;
  settings: Settings;
  onExit: () => void;
  onEdit: (guideId: string, anchorId?: string) => void;
  onSettings: () => void;
}

function initialPoiId(guide: GuideRecord): string | undefined {
  const active = loadActivePoi(guide.id);
  if (active && guide.scene.pois.some((p) => p.id === active)) return active;
  return [...guide.scene.pois].sort((a, b) => a.order - b.order)[0]?.id;
}

function loadActivePoi(guideId: string): string | undefined {
  try {
    const raw = localStorage.getItem("guidecam.active.v1");
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { guideId?: string; poiId?: string };
    return parsed.guideId === guideId ? parsed.poiId : undefined;
  } catch {
    return undefined;
  }
}

function firstAnchorId(guide: GuideRecord, poi: GuidePoi | undefined): string | undefined {
  if (!poi) return undefined;
  const anchors = poi.anchorIds
    .map((id) => guide.anchors.anchors.find((a) => a.id === id))
    .filter((a): a is Anchor => Boolean(a));
  return (anchors.find((a) => a.type === "image") ?? anchors[0])?.id;
}

export function CameraView({ guide, settings, onExit, onEdit, onSettings }: Props) {
  const media = useGuideMedia(guide.id);
  const toast = useToast();

  const initialPoi = initialPoiId(guide);
  const [currentPoiId, setCurrentPoiId] = useState<string | undefined>(initialPoi);
  const [currentAnchorId, setCurrentAnchorId] = useState<string | undefined>(() => {
    const poi = guide.scene.pois.find((p) => p.id === initialPoi);
    return firstAnchorId(guide, poi);
  });
  const [aligned, setAligned] = useState<AlignedState | null>(null);
  const [hideOverlay, setHideOverlay] = useState(false);
  const [alignMode, setAlignMode] = useState<{ anchorId: string; mode: "manual" | "qr" } | null>(
    null,
  );
  const previousAlignedRef = useRef<AlignedState | null>(null);
  const [manualTransform, setManualTransform] = useState<AlignTransform | null>(null);
  const manualTransformRef = useRef<AlignTransform | null>(null);
  const [manualOpacity, setManualOpacity] = useState(0.56);
  const [qrStatus, setQrStatus] = useState<"idle" | "scanning" | "found" | "lost">("idle");
  const [follow, setFollow] = useState(false);
  const [lost, setLost] = useState(false);
  const trackingLost = aligned?.method === "manual"
    ? follow && lost
    : settings.liveQr && qrStatus === "lost";
  const [showPois, setShowPois] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [cameraState, setCameraState] = useState<"idle" | "starting" | "active" | "error">("idle");
  const [cameraError, setCameraError] = useState<CameraError | null>(null);
  const [facing, setFacing] = useState<Facing>("environment");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<ViewSize>({ width: 1, height: 1 });
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(null);
  const [position, setPosition] = useState<LatLng | null>(null);
  const [accuracy, setAccuracy] = useState<number>(0);
  const [geoError, setGeoError] = useState<string | null>(null);
  const watchRef = useRef<number | null>(null);
  const [capturing, setCapturing] = useState(false);

  const currentPoi = guide.scene.pois.find((p) => p.id === currentPoiId) ?? guide.scene.pois[0];
  const currentAnchors = currentPoi
    ? currentPoi.anchorIds
        .map((id) => guide.anchors.anchors.find((a) => a.id === id))
        .filter((a): a is Anchor => Boolean(a))
    : [];
  const currentAnchor =
    currentAnchors.find((a) => a.id === currentAnchorId) ?? currentAnchors[0];
  const alignedAnchor = aligned
    ? guide.anchors.anchors.find((a) => a.id === aligned.anchorId)
    : undefined;
  const alignAnchor = alignMode
    ? guide.anchors.anchors.find((a) => a.id === alignMode.anchorId)
    : undefined;
  const nearby = useMemo(
    () => nearbyPois(guide.scene.pois, position),
    [guide.scene.pois, position],
  );
  const nearest = nearby[0];
  const poiList = useMemo(() => sortPoisByDistance(guide.scene.pois, position), [guide.scene.pois, position]);
  const hasGps = guide.scene.pois.some((p) => p.gps);

  // Keep the chosen POI in localStorage so reopening the app returns to the same spot.
  useEffect(() => {
    if (!currentPoiId) return;
    saveActiveGuide({ guideId: guide.id, poiId: currentPoiId });
  }, [guide.id, currentPoiId]);

  // Measure the camera viewport. Overlay transforms are stored relative to this size.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      setView({
        width: Math.max(1, Math.floor(rect.width)),
        height: Math.max(1, Math.floor(rect.height)),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const startCamera = useCallback(async (nextFacing: Facing) => {
    setCameraError(null);
    setCameraState("starting");
    stopStream(streamRef.current);
    streamRef.current = null;
    setStream(null);
    try {
      const next = await openCameraStream(nextFacing);
      streamRef.current = next;
      setStream(next);
      setFacing(nextFacing);
      setCameraState("active");
    } catch (error) {
      setCameraError(classifyCameraError(error));
      setCameraState("error");
    }
  }, []);

  // Release camera resources when the app is hidden and reacquire when it returns.
  const wasActiveRef = useRef(false);
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        if (streamRef.current) {
          wasActiveRef.current = true;
          stopStream(streamRef.current);
          streamRef.current = null;
          setStream(null);
          setCameraState("idle");
        }
      } else if (wasActiveRef.current) {
        wasActiveRef.current = false;
        void startCamera(facing);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [facing, startCamera]);

  useEffect(() => {
    return () => {
      stopStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (stream) {
      video.srcObject = stream;
      void video.play().catch(() => undefined);
    } else {
      video.srcObject = null;
    }
  }, [stream]);

  // --- Geolocation: arrival / discovery only, never used as an alignment anchor. ---
  const clearWatch = useCallback(() => {
    if (watchRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
  }, []);

  const requestGeo = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoError("unsupported");
      return;
    }
    clearWatch();
    setGeoError(null);
    watchRef.current = navigator.geolocation.watchPosition(
      (next) => {
        setPosition({ lat: next.coords.latitude, lng: next.coords.longitude });
        setAccuracy(next.coords.accuracy);
        setGeoError(null);
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) setGeoError("denied");
        else setGeoError("unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
    );
  }, [clearWatch]);

  useEffect(() => {
    if (cameraState === "active") requestGeo();
    return clearWatch;
  }, [cameraState, requestGeo, clearWatch]);

  // --- Overlay drawing (aligned annotations, or the translucent reference while aligning). ---
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || view.width < 2 || view.height < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(view.width * dpr);
    canvas.height = Math.round(view.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);

    if (alignMode?.mode === "manual" && manualTransform && alignAnchor) {
      const ref = referenceSpec(alignAnchor);
      const image = media.images[ref.media];
      if (image) {
        drawReferenceImage(
          ctx,
          image,
          manualTransform,
          ref.width,
          ref.height,
          view,
          manualOpacity,
        );
      }
    } else if (aligned && !hideOverlay && !trackingLost) {
      const anchor = guide.anchors.anchors.find((a) => a.id === aligned.anchorId);
      if (anchor) {
        const annotations = guide.scene.annotations.filter(
          (ann) => ann.anchorId === aligned.anchorId,
        );
        if (annotations.length > 0) {
          drawAnnotations(ctx, {
            annotations,
            anchors: guide.anchors.anchors,
            transform: aligned.transform,
            view,
            images: media.images,
            opacity: settings.overlayOpacity,
          });
        }
      }
    }
  }, [
    aligned,
    alignMode,
    manualTransform,
    manualOpacity,
    hideOverlay,
    trackingLost,
    view,
    media.images,
    guide,
    settings.overlayOpacity,
    alignAnchor,
  ]);

  // --- QR scanning: 150ms throttle, local decode, strict guide/anchor matching. ---
  const alignedRef = useRef<AlignedState | null>(null);
  useEffect(() => {
    alignedRef.current = aligned;
  }, [aligned]);
  // 只在用户显式启动时取基准帧。匹配失败后保留该帧，回到原视角自动恢复。
  useEffect(() => {
    setLost(false);
    if (!follow || aligned?.method !== "manual" || alignMode || cameraState !== "active") return;
    const base = alignedRef.current;
    if (!base) return;
    const canvas = document.createElement("canvas");
    let reference: ImageData | null = null;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || document.hidden) return;
      const width = Math.max(32, Math.round(112 * Math.min(1, view.width / view.height)));
      const frame = captureFrame(video, canvas, view.width, view.height,
        facing === "user" && settings.mirrorSelfie, width);
      if (!frame) return;
      reference ??= frame;
      const offset = findOffset(reference, frame);
      setLost(!offset);
      if (!offset) return;
      setAligned(prev => prev?.at !== base.at ? prev : {
        ...base, transform: { ...base.transform,
          cx: base.transform.cx + offset.x, cy: base.transform.cy + offset.y },
      });
    }, 150);
    return () => window.clearInterval(timer);
  }, [follow, aligned?.method, aligned?.at, alignMode, cameraState, facing,
      settings.mirrorSelfie, view.width, view.height]);

  const lastFoundRef = useRef(0);
  const lastRejectRef = useRef<{ payload: string; at: number }>({ payload: "", at: 0 });

  useEffect(() => {
    if (!stream || cameraState !== "active") return;
    const scanForAlignment = alignMode?.mode === "qr";
    const liveTracking =
      Boolean(aligned && aligned.method === "qr") && settings.liveQr && !alignMode;
    if (!scanForAlignment && !liveTracking) {
      setQrStatus("idle");
      return;
    }
    setQrStatus(scanForAlignment ? "scanning" : "found");
    lastFoundRef.current = Date.now();
    let cancelled = false;
    let timer = 0;
    const scanCanvas = document.createElement("canvas");
    const mirror = facing === "user" && settings.mirrorSelfie;

    const tick = () => {
      if (cancelled) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        const detection = scanVideoForQr(video, scanCanvas, view.width, view.height, mirror);
        if (detection) {
          const match = matchQr(detection.data, guide.id, guide.anchors.anchors);
          if (match.ok) {
            const box = detectionToBox(
              detection,
              scanCanvas.width,
              scanCanvas.height,
              view.width,
              view.height,
            );
            const ref = referenceSpec(match.anchor);
            const transform: AlignTransform = {
              cx: box.cx / view.width,
              cy: box.cy / view.height,
              scale: box.width / (Math.max(1, ref.width) * view.width),
              rotation: box.rotation,
            };
            const activeAlignment = alignedRef.current;
            if (scanForAlignment) {
              setCurrentPoiId(match.anchor.poiId);
              setCurrentAnchorId(match.anchor.id);
              setAligned({
                anchorId: match.anchor.id,
                transform,
                method: "qr",
                at: Date.now(),
                viewAtAlign: { ...view },
              });
              previousAlignedRef.current = null;
              setAlignMode(null);
              setHideOverlay(false);
              setQrStatus("found");
              lastFoundRef.current = Date.now();
              toast(`已对齐：${match.anchor.hint || "二维码锚点"}`, "success");
            } else if (activeAlignment && activeAlignment.anchorId === match.anchor.id) {
              lastFoundRef.current = Date.now();
              setQrStatus("found");
              const previous = activeAlignment.transform;
              const changed =
                Math.abs(previous.cx - transform.cx) > 0.002 ||
                Math.abs(previous.cy - transform.cy) > 0.002 ||
                Math.abs(previous.scale - transform.scale) / Math.max(1e-6, previous.scale) > 0.01 ||
                Math.abs(previous.rotation - transform.rotation) > 0.6;
              if (changed) {
                setAligned((current) =>
                  current ? { ...current, transform: {
                    ...transform, rotation: smoothAngle(previous.rotation, transform.rotation),
                  }, at: Date.now() } : current,
                );
              }
            }
          } else {
            const now = Date.now();
            if (
              now - lastRejectRef.current.at > 3000 ||
              lastRejectRef.current.payload !== detection.data
            ) {
              lastRejectRef.current = { payload: detection.data, at: now };
              toast(match.message, "warning");
            }
          }
        }
        // 画面出现其他二维码时，同样要判定原锚点是否已丢失。
        if (liveTracking && Date.now() - lastFoundRef.current > 1100) {
          setQrStatus((current) => (current === "lost" ? current : "lost"));
        }
      }
      timer = window.setTimeout(tick, 170);
    };
    timer = window.setTimeout(tick, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    stream,
    cameraState,
    alignMode,
    aligned?.anchorId,
    aligned?.method,
    settings.liveQr,
    settings.mirrorSelfie,
    facing,
    view,
    guide,
    toast,
  ]);

  // --- Alignment actions ---
  const startAlign = useCallback(
    (anchorId?: string, mode?: "manual" | "qr") => {
      const anchor = anchorId
        ? guide.anchors.anchors.find((a) => a.id === anchorId)
        : currentAnchor;
      if (!anchor) {
        toast("这个攻略点还没有锚点。先去编辑器添加参照图或二维码。", "warning");
        return;
      }
      previousAlignedRef.current = aligned;
      setAligned(null);
      setHideOverlay(false);
      setShowPois(false);
      if (anchor.poiId !== currentPoiId) {
        setCurrentPoiId(anchor.poiId);
      }
      setCurrentAnchorId(anchor.id);
      const chosen = mode ?? (anchor.type === "qr" ? "qr" : "manual");
      if (chosen === "manual") {
        setManualTransform(initialAlignTransform(anchor, view));
        setManualOpacity(0.56);
      }
      setQrStatus(chosen === "qr" ? "scanning" : "idle");
      setAlignMode({ anchorId: anchor.id, mode: chosen });
    },
    [aligned, currentAnchor, currentPoiId, guide, toast, view],
  );

  const cancelAlign = useCallback(() => {
    setAlignMode(null);
    setQrStatus("idle");
    setAligned(previousAlignedRef.current);
    previousAlignedRef.current = null;
  }, []);

  const finishManualAlign = useCallback(() => {
    if (!alignMode || !manualTransform) return;
    const anchor = guide.anchors.anchors.find((a) => a.id === alignMode.anchorId);
    setAligned({
      anchorId: alignMode.anchorId,
      transform: manualTransform,
      method: "manual",
      at: Date.now(),
      viewAtAlign: { ...view },
    });
    previousAlignedRef.current = null;
    setAlignMode(null);
    setQrStatus("idle");
    setHideOverlay(false);
    toast(`已对齐${anchor?.hint ? `：${anchor.hint}` : ""}`, "success");
  }, [alignMode, guide, manualTransform, toast, view]);

  useEffect(() => {
    manualTransformRef.current = manualTransform;
  }, [manualTransform]);

  const switchToManual = useCallback(() => {
    if (!alignMode) return;
    const anchor = guide.anchors.anchors.find((a) => a.id === alignMode.anchorId);
    if (!anchor) return;
    setAlignMode({ anchorId: anchor.id, mode: "manual" });
    setManualTransform(initialAlignTransform(anchor, view));
    setManualOpacity(0.56);
    setQrStatus("idle");
  }, [alignMode, guide, view]);

  // Pointer gestures for manual alignment: drag to move, two fingers to scale/rotate.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    distance: number;
    angle: number;
    mid: { x: number; y: number };
    transform: AlignTransform;
  } | null>(null);
  const lastSingleRef = useRef<{ x: number; y: number } | null>(null);

  const layerPoint = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const adjustPointerTransform = (update: (current: AlignTransform) => AlignTransform) => {
    const current = manualTransformRef.current;
    if (!current) return;
    const next = clampTransform(update(current));
    manualTransformRef.current = next;
    setManualTransform(next);
  };

  const onManualPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!manualTransformRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = layerPoint(event);
    pointersRef.current.set(event.pointerId, point);
    const entries = [...pointersRef.current.values()];
    if (entries.length === 1) {
      lastSingleRef.current = point;
      gestureRef.current = null;
    } else if (entries.length === 2) {
      const [a, b] = entries;
      gestureRef.current = {
        distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        transform: manualTransformRef.current,
      };
      lastSingleRef.current = null;
    }
  };

  const onManualPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    const point = layerPoint(event);
    pointersRef.current.set(event.pointerId, point);
    const entries = [...pointersRef.current.values()];
    if (entries.length === 1 && lastSingleRef.current) {
      const previous = lastSingleRef.current;
      lastSingleRef.current = point;
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      adjustPointerTransform((current) => ({
        ...current,
        cx: current.cx + dx / view.width,
        cy: current.cy + dy / view.height,
      }));
      return;
    }
    if (entries.length >= 2 && gestureRef.current) {
      const [a, b] = entries;
      const base = gestureRef.current;
      const distance = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      adjustPointerTransform(() => ({
        cx: base.transform.cx + (mid.x - base.mid.x) / view.width,
        cy: base.transform.cy + (mid.y - base.mid.y) / view.height,
        scale: base.transform.scale * (distance / base.distance),
        rotation: base.transform.rotation + (angle - base.angle),
      }));
    }
  };

  const onManualPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    const entries = [...pointersRef.current.values()];
    gestureRef.current = null;
    if (entries.length === 1) {
      lastSingleRef.current = entries[0];
    } else if (entries.length === 0) {
      lastSingleRef.current = null;
    }
  };

  const nudgeManual = (kind: "rotate" | "scale", direction: -1 | 1) => {
    adjustPointerTransform((current) => ({
      ...current,
      rotation: current.rotation + (kind === "rotate" ? direction * 5 : 0),
      scale: kind === "scale" ? current.scale * (direction > 0 ? 1.06 : 0.94) : current.scale,
    }));
  };

  const resetManual = () => {
    if (!alignAnchor) return;
    setManualTransform(initialAlignTransform(alignAnchor, view));
    setManualOpacity(0.56);
  };

  // --- POI / anchor selection ---
  const selectPoi = useCallback(
    (poi: GuidePoi) => {
      setShowPois(false);
      if (poi.id === currentPoiId) return;
      setCurrentPoiId(poi.id);
      setCurrentAnchorId(firstAnchorId(guide, poi));
      setAligned(null);
      setAlignMode(null);
      setQrStatus("idle");
      setHideOverlay(false);
      previousAlignedRef.current = null;
    },
    [currentPoiId, guide],
  );

  const switchFacing = async () => {
    if (cameraState !== "active") return;
    const next: Facing = facing === "environment" ? "user" : "environment";
    setAligned(null);
    setAlignMode(null);
    setQrStatus("idle");
    setHideOverlay(false);
    previousAlignedRef.current = null;
    await startCamera(next);
    toast("镜头已切换，请重新对齐。", "info");
  };

  // --- Capture ---
  const capturePhoto = async () => {
    if (cameraState !== "active" || capturing) return;
    const video = videoRef.current;
    if (!video || video.readyState < 2) {
      toast("相机画面还没有准备好，稍等一下再拍。", "warning");
      return;
    }
    if (trackingLost && !hideOverlay) {
      toast("跟踪已中断，请重新对齐或隐藏叠加再拍照。", "warning");
      return;
    }
    setCapturing(true);
    try {
      const anchor = aligned
        ? guide.anchors.anchors.find((a) => a.id === aligned.anchorId)
        : undefined;
      const annotations =
        aligned && anchor && !hideOverlay && !trackingLost
          ? guide.scene.annotations.filter((ann) => ann.anchorId === aligned.anchorId)
          : [];
      const blob = await compositeCapture({
        video,
        view,
        annotations,
        anchors: guide.anchors.anchors,
        transform: aligned && !hideOverlay && !trackingLost ? aligned.transform : null,
        images: media.images,
        opacity: settings.overlayOpacity,
        mirror: facing === "user" && settings.mirrorSelfie,
      });
      const url = URL.createObjectURL(blob);
      setPreview((current) => {
        if (current) URL.revokeObjectURL(current.url);
        return { blob, url };
      });
    } catch (error) {
      toast(error instanceof Error ? error.message : "合影生成失败", "error");
    } finally {
      setCapturing(false);
    }
  };

  // --- Derived display state ---
  const alignedSizeChanged =
    aligned &&
    (Math.abs(aligned.viewAtAlign.width - view.width) > Math.max(4, view.width * 0.06) ||
      Math.abs(aligned.viewAtAlign.height - view.height) > Math.max(4, view.height * 0.06));
  const qrLive = aligned?.method === "qr" && settings.liveQr;
  const gpsLabel = !hasGps
    ? null
    : position
      ? nearest
        ? `附近：${nearest.poi.name} · 约 ${formatDistance(nearest.distanceM)}（±${Math.max(1, Math.round(accuracy))}m）`
        : "附近 0 个攻略点"
      : geoError === "denied"
        ? "未定位（位置权限未开）"
        : geoError === "unsupported"
          ? "未定位（不支持定位）"
          : "正在定位…";
  const poiName = currentPoi?.name ?? "未选择攻略点";

  const alignActionLabel = currentAnchor
    ? currentAnchor.type === "qr"
      ? "扫描二维码"
      : "对齐参照图"
    : "添加锚点";

  return (
    <div className="camera-screen" data-testid="camera-screen">
      <div className="camera-viewport" ref={containerRef}>
        <video
          ref={videoRef}
          className={`camera-video ${facing === "user" && settings.mirrorSelfie ? "mirrored" : ""}`}
          data-testid="camera-video"
          playsInline
          muted
          autoPlay
        />
        <canvas
          ref={overlayCanvasRef}
          className="camera-overlay"
          data-testid="overlay-canvas"
          aria-hidden="true"
        />

        {!alignMode && (
          <>
            <header className="camera-top">
              <button
                type="button"
                className="glass-button"
                aria-label="返回攻略库"
                onClick={onExit}
                data-testid="library-button"
              >
                <Icon name="library" size={20} />
              </button>
              <div className="camera-title">
                <span className="camera-guide-name">{guide.manifest.title}</span>
                <strong>{poiName}</strong>
              </div>
              <div className="camera-top-actions">
                <button
                  type="button"
                  className="glass-button"
                  aria-label="我的照片"
                  onClick={() => setShowPhotos(true)}
                  data-testid="photos-button"
                >
                  <Icon name="gallery" size={19} />
                </button>
                <button
                  type="button"
                  className="glass-button"
                  aria-label="设置"
                  onClick={onSettings}
                  data-testid="settings-button"
                >
                  <Icon name="settings" size={19} />
                </button>
              </div>
            </header>

            <div className="camera-chips">
              {gpsLabel && (
                <button
                  type="button"
                  className={`status-chip gps-chip ${position ? "ok" : ""}`}
                  onClick={requestGeo}
                  title="位置只用于“附近”提示；点击重新定位"
                  data-testid="gps-chip"
                >
                  <Icon name="location" size={14} />
                  {gpsLabel}
                </button>
              )}
              {aligned?.method === "manual" && !alignMode && (
                <button type="button" className="status-chip" style={{ pointerEvents: "auto" }}
                  aria-pressed={follow} onClick={() => setFollow(!follow)}>
                  {follow ? "停止跟踪" : "平移跟踪 · 试用"}
                </button>
              )}
              {aligned ? (
                <span className={`status-chip aligned-chip ${hideOverlay ? "muted" : "ok"}`} data-testid="aligned-chip">
                  <Icon name={trackingLost ? "eyeOff" : "check"} size={14} />
                  {hideOverlay
                    ? "叠加已隐藏"
                    : aligned.method === "qr"
                      ? qrLive && qrStatus === "lost"
                        ? "跟踪中断 · 请重新对准二维码"
                        : qrLive
                          ? "二维码跟踪中"
                          : "二维码已对齐"
                      : follow ? lost ? "跟踪中断 · 请回到原视角" : "平移跟踪中" : "参照图已对齐"}
                </span>
              ) : (
                <span className="status-chip unaligned-chip" data-testid="unaligned-chip">
                  <Icon name="align" size={14} />
                  未对齐 · 不显示攻略内容
                </span>
              )}
            </div>

            {aligned && alignedSizeChanged && (
              <div className="orientation-hint" data-testid="orientation-hint">
                画面尺寸变化，叠加可能需要重新对齐。
              </div>
            )}

            {cameraState === "idle" && (
              <div className="camera-gate" data-testid="camera-gate">
                <span className="camera-gate-icon">
                  <Icon name="camera" size={34} />
                </span>
                <h2>打开相机，开始看攻略</h2>
                <p>
                  相机画面只在这台设备上处理。GuideCam 不上传、不录像，也不需要账号。
                  浏览器会先询问相机权限。
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void startCamera(facing)}
                  data-testid="open-camera"
                >
                  <Icon name="camera" size={18} />
                  打开相机
                </button>
                <small>需要 HTTPS 或 localhost；拒绝权限后仍可以浏览和管理攻略。</small>
              </div>
            )}
            {cameraState === "starting" && (
              <div className="camera-gate compact" data-testid="camera-starting">
                <span className="spinner" />
                <p>正在打开相机…</p>
              </div>
            )}
            {cameraState === "error" && cameraError && (
              <div className="camera-gate" data-testid="camera-error" role="alert">
                <span className="camera-gate-icon warn">
                  <Icon name="warning" size={34} />
                </span>
                <h2>{cameraError.title}</h2>
                <p>{cameraError.detail}</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void startCamera(facing)}
                  data-testid="camera-retry"
                >
                  <Icon name="refresh" size={17} />
                  重试
                </button>
                <small>仍然不行？可以返回攻略库，或换一个支持相机的浏览器。</small>
              </div>
            )}

            {cameraState === "active" && (
              <>
                <div className={`align-banner ${aligned ? "aligned" : ""}`} data-testid="align-banner">
                  {!currentAnchor ? (
                    <>
                      <span>这个攻略点还没有锚点</span>
                      <button
                        type="button"
                        className="banner-button"
                        onClick={() => onEdit(guide.id)}
                      >
                        去添加参照图
                      </button>
                    </>
                  ) : aligned ? (
                    <>
                      <span className="align-banner-text">
                        已对齐
                        <small>
                          {alignedAnchor?.hint ||
                            (aligned.method === "qr" ? "二维码锚点" : "参照图锚点")}
                        </small>
                      </span>
                      <div className="align-banner-actions">
                        <button
                          type="button"
                          className="banner-icon"
                          aria-label={hideOverlay ? "显示叠加" : "隐藏叠加"}
                          title={hideOverlay ? "显示叠加" : "隐藏叠加"}
                          onClick={() => setHideOverlay((value) => !value)}
                          data-testid="overlay-toggle"
                        >
                          <Icon name={hideOverlay ? "eyeOff" : "eye"} size={17} />
                        </button>
                        <button
                          type="button"
                          className="banner-button primary"
                          onClick={() => startAlign(aligned.anchorId, aligned.method)}
                          data-testid="realign-button"
                        >
                          <Icon name="refresh" size={14} />
                          重新对齐
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="align-banner-text">
                        未对齐
                        <small>{currentAnchor.hint || "对准现场后开始"}</small>
                      </span>
                      <button
                        type="button"
                        className="banner-button primary"
                        onClick={() => startAlign(currentAnchor.id)}
                        data-testid="align-button"
                      >
                        <Icon name={currentAnchor.type === "qr" ? "qr" : "align"} size={15} />
                        {alignActionLabel}
                      </button>
                    </>
                  )}
                </div>

                <div className="camera-bottom">
                  <button
                    type="button"
                    className="camera-bottom-button"
                    onClick={() => setShowPois(true)}
                    data-testid="poi-button"
                  >
                    <Icon name="location" size={22} />
                    <span>攻略点{poiList.length > 0 ? ` ${poiList.length}` : ""}</span>
                  </button>
                  <button
                    type="button"
                    className="shutter"
                    aria-label="拍照"
                    onClick={() => void capturePhoto()}
                    disabled={capturing}
                    data-testid="shutter"
                  >
                    <span className="shutter-ring">
                      <span className="shutter-core" />
                    </span>
                  </button>
                  <button
                    type="button"
                    className="camera-bottom-button"
                    onClick={() => void switchFacing()}
                    data-testid="switch-camera"
                  >
                    <Icon name="switch" size={22} />
                    <span>切换镜头</span>
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {alignMode?.mode === "manual" && alignAnchor && (
          <div className="align-screen manual" data-testid="manual-align">
            <div className="align-topbar">
              <button type="button" className="glass-button" aria-label="取消对齐" onClick={cancelAlign}>
                <Icon name="close" size={20} />
              </button>
              <div className="align-topbar-title">
                <span>对齐参照图</span>
                <strong>{alignAnchor.hint || "拖动、缩放、旋转参照图"}</strong>
              </div>
              <button
                type="button"
                className="banner-button primary"
                onClick={finishManualAlign}
                disabled={!manualTransform}
                data-testid="manual-done"
              >
                <Icon name="check" size={15} />
                完成
              </button>
            </div>
            <div
              className="align-gesture-layer"
              data-testid="manual-gesture"
              onPointerDown={onManualPointerDown}
              onPointerMove={onManualPointerMove}
              onPointerUp={onManualPointerUp}
              onPointerCancel={onManualPointerUp}
            />
            <div className="align-controls">
              <label className="align-opacity">
                <span>参照图透明度 {Math.round(manualOpacity * 100)}%</span>
                <input
                  type="range"
                  min={0.15}
                  max={0.9}
                  step={0.01}
                  value={manualOpacity}
                  onChange={(event) => setManualOpacity(Number(event.target.value))}
                  data-testid="align-opacity"
                />
              </label>
              <div className="align-nudges">
                <button type="button" className="align-nudge" onClick={() => nudgeManual("rotate", -1)} aria-label="逆时针旋转 5 度">
                  ⟲
                </button>
                <button type="button" className="align-nudge" onClick={() => nudgeManual("scale", -1)} aria-label="缩小">
                  −
                </button>
                <button type="button" className="align-nudge" onClick={resetManual} aria-label="复位参照图">
                  <Icon name="refresh" size={17} />
                </button>
                <button type="button" className="align-nudge" onClick={() => nudgeManual("scale", 1)} aria-label="放大">
                  +
                </button>
                <button type="button" className="align-nudge" onClick={() => nudgeManual("rotate", 1)} aria-label="顺时针旋转 5 度">
                  ⟳
                </button>
              </div>
              <p className="align-tip">
                单指拖动 · 双指缩放/旋转；移动后叠加不会自动跟随，感觉飘了就重新对齐。
                {alignAnchor.type === "qr" && (
                  <button type="button" className="inline-link" onClick={() => startAlign(alignAnchor.id, "qr")}>
                    改用扫码
                  </button>
                )}
              </p>
            </div>
          </div>
        )}

        {alignMode?.mode === "qr" && alignAnchor && (
          <div className="align-screen qr-align" data-testid="qr-align">
            <div className="align-topbar">
              <button type="button" className="glass-button" aria-label="取消对齐" onClick={cancelAlign}>
                <Icon name="close" size={20} />
              </button>
              <div className="align-topbar-title">
                <span>扫描二维码</span>
                <strong>{alignAnchor.hint || "把二维码放进取景框"}</strong>
              </div>
              <div className="qr-mode-badge">本地识别</div>
            </div>
            <div className="qr-frame" aria-hidden="true">
              <span className="qr-corner tl" />
              <span className="qr-corner tr" />
              <span className="qr-corner bl" />
              <span className="qr-corner br" />
              <span className="qr-scanline" />
            </div>
            <div className="qr-help">
              <p>
                把现场二维码放进取景框，保持清晰；二维码只在本机解析，不打开链接、不联网。
              </p>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={switchToManual}
                data-testid="qr-to-manual"
              >
                <Icon name="align" size={15} />
                改用手动对齐
              </button>
            </div>
          </div>
        )}
      </div>

      {showPois && (
        <PoisSheet
          guide={guide}
          position={position}
          currentPoiId={currentPoiId}
          onSelectPoi={selectPoi}
          onAlign={(anchor) => startAlign(anchor.id)}
          onEdit={() => {
            setShowPois(false);
            onEdit(guide.id);
          }}
          onClose={() => setShowPois(false)}
        />
      )}
      {showPhotos && <PhotosSheet onClose={() => setShowPhotos(false)} />}
      {preview && (
        <CapturePreview
          blob={preview.blob}
          url={preview.url}
          guide={guide}
          poiId={alignedAnchor?.poiId ?? currentPoi?.id}
          poiName={currentPoi?.name}
          autoSave={settings.saveToGallery}
          onClose={() => {
            setPreview((current) => {
              if (current) URL.revokeObjectURL(current.url);
              return null;
            });
          }}
        />
      )}
    </div>
  );
}
