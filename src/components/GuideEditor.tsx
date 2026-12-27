import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { getGuideRecord, saveGuide } from "../lib/guide/storage";
import { mediaName, newAnnotationId } from "../lib/guide/ids";
import {
  ANNOTATION_KIND_LABEL,
  type Anchor,
  type Annotation,
  type GuideRecord,
  type TextAnnotation,
  type PhotoAnnotation,
  type StrokeAnnotation,
  type ArrowAnnotation,
} from "../lib/guide/types";
import {
  fitTransform,
  mapPoint,
  unmapPoint,
  drawAnnotations,
  drawReferenceImage,
  referenceSpec,
  type AlignTransform,
  type ViewSize,
} from "../lib/overlay";
import { compressImageBlob, fileExtensionForMime, imageSize } from "../lib/image";
import { useGuideMedia } from "../lib/useGuideMedia";
import { useToast } from "./Toast";
import { useConfirm } from "./ConfirmProvider";
import { Sheet } from "./Sheet";
import { Icon, type IconName } from "./Icon";

interface Props {
  guideId: string;
  anchorId: string;
  onBack: () => void;
}

type Tool = "select" | "stroke" | "arrow" | "text" | "photo";

const PALETTE = ["#ffbf5b", "#ff6b57", "#fff8ec", "#ffe2b4", "#73e6a5", "#6fb6ff", "#17120f"];
const TOOLS: { id: Tool; label: string; icon: IconName }[] = [
  { id: "select", label: "选择", icon: "move" },
  { id: "stroke", label: "笔迹", icon: "pen" },
  { id: "arrow", label: "箭头", icon: "arrow" },
  { id: "text", label: "文字", icon: "text" },
  { id: "photo", label: "照片", icon: "image" },
];

function cloneAnnotation<T extends Annotation>(annotation: T): T {
  return JSON.parse(JSON.stringify(annotation)) as T;
}

function translateAnnotation(annotation: Annotation, du: number, dv: number): Annotation {
  switch (annotation.kind) {
    case "stroke":
      return {
        ...annotation,
        points: annotation.points.map(([u, v]) => [u + du, v + dv] as [number, number]),
      };
    case "arrow":
      return {
        ...annotation,
        from: [annotation.from[0] + du, annotation.from[1] + dv],
        to: [annotation.to[0] + du, annotation.to[1] + dv],
      };
    case "text":
      return {
        ...annotation,
        position: [annotation.position[0] + du, annotation.position[1] + dv],
      };
    case "photo":
      return {
        ...annotation,
        position: [annotation.position[0] + du, annotation.position[1] + dv],
      };
  }
}

function textBounds(ann: TextAnnotation, refW: number, refH: number) {
  const lines = ann.text.split(/\r?\n/);
  const longest = Math.max(1, ...lines.map((line) => Array.from(line).length));
  const fontPx = ann.fontSize * refH;
  const widthPx = longest * fontPx * 0.64 + fontPx * 0.8;
  const heightPx = lines.length * fontPx * 1.25 + fontPx * 0.45;
  const cx = ann.position[0] * refW;
  const cy = ann.position[1] * refH;
  return { x0: cx - widthPx / 2, y0: cy - heightPx / 2, x1: cx + widthPx / 2, y1: cy + heightPx / 2 };
}

function annotationScreenCorners(
  ann: Annotation,
  refW: number,
  refH: number,
): [number, number][] {
  if (ann.kind === "photo") {
    const cx = ann.position[0] * refW;
    const cy = ann.position[1] * refH;
    const w = (ann.width * refW) / 2;
    const h = (ann.height * refH) / 2;
    const angle = ((ann.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return [
      [-w, -h],
      [w, -h],
      [w, h],
      [-w, h],
    ].map(([dx, dy]) => [(cx + dx * cos - dy * sin) / refW, (cy + dx * sin + dy * cos) / refH]);
  }
  if (ann.kind === "text") {
    const b = textBounds(ann, refW, refH);
    return [
      [b.x0 / refW, b.y0 / refH],
      [b.x1 / refW, b.y0 / refH],
      [b.x1 / refW, b.y1 / refH],
      [b.x0 / refW, b.y1 / refH],
    ];
  }
  const points =
    ann.kind === "stroke"
      ? ann.points
      : [ann.from, ann.to];
  const pad = ann.kind === "arrow" ? 0.024 : 0.02;
  const us = points.map((p) => p[0]);
  const vs = points.map((p) => p[1]);
  const u0 = Math.min(...us) - pad;
  const u1 = Math.max(...us) + pad;
  const v0 = Math.min(...vs) - pad;
  const v1 = Math.max(...vs) + pad;
  return [
    [u0, v0],
    [u1, v0],
    [u1, v1],
    [u0, v1],
  ];
}

function hitAnnotation(
  annotation: Annotation,
  u: number,
  v: number,
  refW: number,
  refH: number,
): boolean {
  if (annotation.kind === "photo") {
    const dx = (u - annotation.position[0]) * refW;
    const dy = (v - annotation.position[1]) * refH;
    const angle = -((annotation.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    return Math.abs(lx) <= (annotation.width * refW) / 2 && Math.abs(ly) <= (annotation.height * refH) / 2;
  }
  const corners = annotationScreenCorners(annotation, refW, refH);
  const us = corners.map((p) => p[0]);
  const vs = corners.map((p) => p[1]);
  return u >= Math.min(...us) && u <= Math.max(...us) && v >= Math.min(...vs) && v <= Math.max(...vs);
}

interface TextDraft {
  editingId?: string;
  position?: [number, number];
  text: string;
  color: string;
  fontSize: number;
  background: boolean;
  rotation: number;
}

function TextDialog({
  draft,
  onSubmit,
  onClose,
}: {
  draft: TextDraft;
  onSubmit: (draft: TextDraft) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState({ ...draft });
  const toast = useToast();
  return (
    <Sheet
      title={draft.editingId ? "编辑文字" : "添加文字"}
      subtitle="文字按参照图坐标保存；字号会随参照图高度缩放。"
      variant="center"
      onClose={onClose}
      testId="text-dialog"
      footer={
        <div className="button-row">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="text-submit"
            onClick={() => {
              if (!value.text.trim()) {
                toast("先写点文字。", "warning");
                return;
              }
              onSubmit({ ...value, text: value.text.trim() });
            }}
          >
            {draft.editingId ? "保存文字" : "放到图上"}
          </button>
        </div>
      }
    >
      <div className="form-grid">
        <label className="field">
          <span>文字（支持换行）</span>
          <textarea
            rows={3}
            value={value.text}
            maxLength={260}
            autoFocus
            data-testid="text-input"
            placeholder="在这里拍一张"
            onChange={(event) => setValue({ ...value, text: event.target.value })}
          />
        </label>
        <div className="swatch-block">
          <span>颜色</span>
          <div className="swatches">
            {PALETTE.map((color) => (
              <button
                key={color}
                type="button"
                className={`swatch ${value.color === color ? "active" : ""}`}
                style={{ background: color }}
                aria-label={`颜色 ${color}`}
                onClick={() => setValue({ ...value, color })}
              />
            ))}
          </div>
        </div>
        <label className="field">
          <span>字号 · {(value.fontSize * 100).toFixed(1)}%</span>
          <input
            type="range"
            min={0.03}
            max={0.16}
            step={0.005}
            value={value.fontSize}
            onChange={(event) => setValue({ ...value, fontSize: Number(event.target.value) })}
          />
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={value.background}
            onChange={(event) => setValue({ ...value, background: event.target.checked })}
          />
          <span>加半透明深色底，提升可读性</span>
        </label>
      </div>
    </Sheet>
  );
}

export function GuideEditor({ guideId, anchorId, onBack }: Props) {
  const guide = useLiveQuery(() => getGuideRecord(guideId), [guideId]);
  const media = useGuideMedia(guideId);
  const toast = useToast();
  const confirm = useConfirm();

  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [undoStack, setUndoStack] = useState<Annotation[][]>([]);
  const [redoStack, setRedoStack] = useState<Annotation[][]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<ViewSize>({ width: 1, height: 1 });
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [activeColor, setActiveColor] = useState(PALETTE[0]);
  const [activeWidth, setActiveWidth] = useState(0.012);
  const [activeFontSize, setActiveFontSize] = useState(0.065);
  const initializedRef = useRef<string | null>(null);
  const annotationsRef = useRef<Annotation[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{
    id: string;
    startU: number;
    startV: number;
    original: Annotation;
    snapshot: Annotation[];
    moved: boolean;
  } | null>(null);
  const draftRef = useRef<Annotation | null>(null);
  const pointerIdRef = useRef<number | null>(null);

  const anchor: Anchor | undefined = useMemo(
    () => guide?.anchors.anchors.find((a) => a.id === anchorId),
    [guide, anchorId],
  );
  const poi = useMemo(
    () => guide?.scene.pois.find((p) => p.id === anchor?.poiId),
    [guide, anchor],
  );
  const ref = anchor ? referenceSpec(anchor) : null;
  const refW = ref?.width ?? 1;
  const refH = ref?.height ?? 1;
  const transform: AlignTransform | null = useMemo(
    () => (ref ? fitTransform(ref.width, ref.height, view, 0.9) : null),
    [ref?.width, ref?.height, view.width, view.height],
  );

  const applyAnnotations = useCallback((next: Annotation[]) => {
    annotationsRef.current = next;
    setAnnotations(next);
  }, []);

  useEffect(() => {
    if (!guide) return;
    const found = guide.anchors.anchors.find((a) => a.id === anchorId);
    if (!found) {
      toast("找不到这个锚点。", "error");
      onBack();
      return;
    }
    const key = `${guideId}:${anchorId}`;
    if (initializedRef.current === key) return;
    initializedRef.current = key;
    const initial = guide.scene.annotations
      .filter((ann) => ann.anchorId === anchorId)
      .map(cloneAnnotation);
    applyAnnotations(initial);
    setSelectedId(null);
    setUndoStack([]);
    setRedoStack([]);
    setDirty(false);
  }, [guide, guideId, anchorId, applyAnnotations, onBack, toast]);

  useEffect(() => {
    annotationsRef.current = annotations;
  }, [annotations]);

  // Observe the stage so the editor canvas always matches the CSS layout.
  useEffect(() => {
    if (!guide) return;
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const rect = stage.getBoundingClientRect();
      setView({
        width: Math.max(1, Math.floor(rect.width)),
        height: Math.max(1, Math.floor(rect.height)),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [guide]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const selected = annotations.find((ann) => ann.id === selectedId) ?? null;

  // Redraw the reference image, annotations and selection outline.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !guide || !transform || !ref) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(view.width * dpr));
    canvas.height = Math.max(1, Math.round(view.height * dpr));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);

    const background = media.images[ref.media];
    if (background) {
      drawReferenceImage(ctx, background, transform, ref.width, ref.height, view, 1);
    } else {
      // Transparent placeholder grid while media loads (or if the image is missing).
      ctx.save();
      ctx.fillStyle = "#15110e";
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.strokeStyle = "rgba(255,220,170,0.14)";
      ctx.lineWidth = 1;
      for (let x = 0; x < view.width; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, view.height);
        ctx.stroke();
      }
      for (let y = 0; y < view.height; y += 28) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(view.width, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    const all = draft ? [...annotations, draft] : annotations;
    drawAnnotations(ctx, {
      annotations: all,
      anchors: guide.anchors.anchors,
      transform,
      view,
      images: media.images,
      opacity: 1,
    });

    const selectedAnn = selectedId ? annotations.find((ann) => ann.id === selectedId) : null;
    if (selectedAnn) {
      const corners = annotationScreenCorners(selectedAnn, ref.width, ref.height).map(([u, v]) =>
        mapPoint(transform, u, v, ref.width, ref.height, view),
      );
      ctx.save();
      ctx.strokeStyle = "#ffb057";
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      corners.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }, [annotations, draft, selectedId, view, media.images, guide, transform, ref]);

  const commit = useCallback(
    (next: Annotation[]) => {
      const snapshot = annotationsRef.current;
      setUndoStack((stack) => [...stack.slice(-39), snapshot]);
      setRedoStack([]);
      applyAnnotations(next);
      setDirty(true);
    },
    [applyAnnotations],
  );

  const undo = useCallback(() => {
    if (!undoStack.length) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((stack) => [...stack, annotationsRef.current]);
    setUndoStack(undoStack.slice(0, -1));
    applyAnnotations(previous);
    setSelectedId(null);
    setDirty(true);
  }, [applyAnnotations, undoStack]);

  const redo = useCallback(() => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((stack) => [...stack, annotationsRef.current]);
    setRedoStack(redoStack.slice(0, -1));
    applyAnnotations(next);
    setSelectedId(null);
    setDirty(true);
  }, [applyAnnotations, redoStack]);

  const pointerToNormalized = useCallback(
    (event: ReactPointerEvent<HTMLCanvasElement>): { u: number; v: number } | null => {
      if (!transform || !ref) return null;
      const rect = event.currentTarget.getBoundingClientRect();
      return unmapPoint(
        transform,
        event.clientX - rect.left,
        event.clientY - rect.top,
        ref.width,
        ref.height,
        view,
      );
    },
    [transform, ref, view],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!transform || !ref || textDraft) return;
    const point = pointerToNormalized(event);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerIdRef.current = event.pointerId;
    if (tool === "select") {
      const hit = [...annotations].reverse().find((ann) =>
        hitAnnotation(ann, point.u, point.v, ref.width, ref.height),
      );
      setSelectedId(hit?.id ?? null);
      if (hit) {
        dragRef.current = {
          id: hit.id,
          startU: point.u,
          startV: point.v,
          original: cloneAnnotation(hit),
          snapshot: annotationsRef.current.map(cloneAnnotation),
          moved: false,
        };
      }
      return;
    }
    if (tool === "text") {
      setTextDraft({
        position: [point.u, point.v],
        text: "",
        color: activeColor,
        fontSize: activeFontSize,
        background: true,
        rotation: 0,
      });
      return;
    }
    if (tool === "stroke") {
      const annotation: StrokeAnnotation = {
        id: newAnnotationId(),
        anchorId,
        kind: "stroke",
        space: "planar",
        points: [
          [point.u, point.v],
          [point.u, point.v],
        ],
        color: activeColor,
        width: activeWidth,
        opacity: 1,
      };
      draftRef.current = annotation;
      setDraft(annotation);
      return;
    }
    if (tool === "arrow") {
      const annotation: ArrowAnnotation = {
        id: newAnnotationId(),
        anchorId,
        kind: "arrow",
        space: "planar",
        from: [point.u, point.v],
        to: [point.u, point.v],
        color: activeColor,
        width: activeWidth,
      };
      draftRef.current = annotation;
      setDraft(annotation);
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!transform || !ref) return;
    const point = pointerToNormalized(event);
    if (!point) return;

    if (draftRef.current) {
      const current = draftRef.current;
      if (current.kind === "stroke") {
        const last = current.points[current.points.length - 1];
        if (Math.hypot(point.u - last[0], point.v - last[1]) > 0.0025) {
          const next: StrokeAnnotation = {
            ...current,
            points: [...current.points, [point.u, point.v]],
          };
          draftRef.current = next;
          setDraft(next);
        }
      } else if (current.kind === "arrow") {
        const next: ArrowAnnotation = {
          ...current,
          to: [point.u, point.v],
        };
        draftRef.current = next;
        setDraft(next);
      }
      return;
    }

    const drag = dragRef.current;
    if (!drag) return;
    const du = point.u - drag.startU;
    const dv = point.v - drag.startV;
    if (!drag.moved && Math.hypot(du, dv) < 0.002) return;
    drag.moved = true;
    const next = annotationsRef.current.map((ann) =>
      ann.id === drag.id ? translateAnnotation(drag.original, du, dv) : ann,
    );
    applyAnnotations(next);
  };

  const finishPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    try {
      if (pointerIdRef.current !== null) {
        event.currentTarget.releasePointerCapture(pointerIdRef.current);
      }
    } catch {
      // ignore
    }
    pointerIdRef.current = null;

    if (draftRef.current) {
      const current = draftRef.current;
      let valid = false;
      if (current.kind === "stroke") {
        const [first] = current.points;
        valid = current.points.some(
          ([u, v]) => Math.hypot(u - first[0], v - first[1]) > 0.006,
        );
      } else if (current.kind === "arrow") {
        valid = Math.hypot(current.to[0] - current.from[0], current.to[1] - current.from[1]) > 0.01;
      }
      draftRef.current = null;
      setDraft(null);
      if (valid) {
        const snapshot = annotationsRef.current;
        setUndoStack((stack) => [...stack.slice(-39), snapshot]);
        setRedoStack([]);
        applyAnnotations([...snapshot, current]);
        setSelectedId(current.id);
        setDirty(true);
      }
    }

    const drag = dragRef.current;
    if (drag) {
      dragRef.current = null;
      if (drag.moved) {
        setUndoStack((stack) => [...stack.slice(-39), drag.snapshot]);
        setRedoStack([]);
        setDirty(true);
      }
    }
  };

  const mutateSelected = (updater: (annotation: Annotation) => Annotation) => {
    if (!selectedId) return;
    commit(annotationsRef.current.map((ann) => (ann.id === selectedId ? updater(ann) : ann)));
  };

  const openTextEditor = (annotation: TextAnnotation) => {
    setTextDraft({
      editingId: annotation.id,
      text: annotation.text,
      color: annotation.color,
      fontSize: annotation.fontSize,
      background: Boolean(annotation.background),
      rotation: annotation.rotation ?? 0,
    });
  };

  const applyTextDraft = (next: TextDraft) => {
    if (next.editingId) {
      commit(
        annotationsRef.current.map((ann) =>
          ann.id === next.editingId && ann.kind === "text"
            ? {
                ...ann,
                text: next.text,
                color: next.color,
                fontSize: next.fontSize,
                background: next.background ? "rgba(38,22,12,0.72)" : undefined,
              }
            : ann,
        ),
      );
      setTextDraft(null);
      return;
    }
    const position = next.position ?? [0.5, 0.5];
    const annotation: TextAnnotation = {
      id: newAnnotationId(),
      anchorId,
      kind: "text",
      space: "planar",
      position,
      text: next.text,
      fontSize: next.fontSize,
      color: next.color,
      rotation: next.rotation,
      background: next.background ? "rgba(38,22,12,0.72)" : undefined,
    };
    commit([...annotationsRef.current, annotation]);
    setSelectedId(annotation.id);
    setTool("select");
    setTextDraft(null);
  };

  const handlePhotoFile = async (file: File) => {
    setSaving(true);
    try {
      const blob = await compressImageBlob(file, { maxEdge: 1280, quality: 0.86 });
      const { width, height } = await imageSize(blob);
      const path = mediaName("sticker", fileExtensionForMime(blob.type));
      const record = await getGuideRecord(guideId);
      if (!record) throw new Error("攻略不存在。");
      await saveGuide(record, { [path]: blob });
      const widthFraction = 0.32;
      const heightFraction = (widthFraction * refW) / (Math.max(1, width / height) * refH);
      const annotation: PhotoAnnotation = {
        id: newAnnotationId(),
        anchorId,
        kind: "photo",
        space: "planar",
        media: path,
        position: [0.5, 0.5],
        width: widthFraction,
        height: heightFraction,
        rotation: 0,
        opacity: 1,
      };
      commit([...annotationsRef.current, annotation]);
      setSelectedId(annotation.id);
      setTool("select");
      toast("照片贴纸已添加，拖动或调整右侧属性。", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "照片添加失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    commit(annotationsRef.current.filter((ann) => ann.id !== selectedId));
    setSelectedId(null);
  };

  const moveLayer = (direction: -1 | 1) => {
    if (!selectedId) return;
    const list = annotationsRef.current;
    const index = list.findIndex((ann) => ann.id === selectedId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    commit(next);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const record = await getGuideRecord(guideId);
      if (!record) throw new Error("攻略不存在。");
      const others = record.scene.annotations.filter((ann) => ann.anchorId !== anchorId);
      record.scene.annotations = [...others, ...annotationsRef.current];
      await saveGuide(record, undefined);
      setDirty(false);
      toast(`已保存 ${annotationsRef.current.length} 个 2D 元素。`, "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "保存失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleBack = async () => {
    if (!dirty) {
      onBack();
      return;
    }
    const ok = await confirm({
      title: "放弃未保存的修改？",
      message: "你在这个锚点上画的笔迹、箭头、文字或照片还没有保存。",
      confirmLabel: "放弃修改",
      danger: true,
    });
    if (ok) onBack();
  };

  if (guide === undefined) {
    return <div className="page-loading">正在读取攻略…</div>;
  }
  if (!guide || !anchor || !ref || !transform) {
    return null;
  }

  const allColors = selected && selected.kind !== "photo" ? selected.color : activeColor;
  const strokeWidth =
    selected?.kind === "stroke" || selected?.kind === "arrow" ? selected.width : activeWidth;
  const fontSize = selected?.kind === "text" ? selected.fontSize : activeFontSize;

  return (
    <div className="editor-screen" data-testid="guide-editor">
      <header className="editor-header">
        <button type="button" className="icon-button" aria-label="返回攻略" onClick={() => void handleBack()} data-testid="editor-back">
          <Icon name="arrowLeft" size={22} />
        </button>
        <div className="editor-title">
          <p className="eyebrow">2D 编辑器 · 归一化坐标</p>
          <h1>{poi?.name ?? "未命名"} · {anchor.type === "qr" ? "二维码内容" : "参照图内容"}</h1>
        </div>
        <div className="editor-header-actions">
          <button type="button" className="icon-button" aria-label="撤销" disabled={!undoStack.length} onClick={undo} data-testid="editor-undo">
            <Icon name="undo" size={19} />
          </button>
          <button type="button" className="icon-button" aria-label="重做" disabled={!redoStack.length} onClick={redo} data-testid="editor-redo">
            <Icon name="redo" size={19} />
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => void handleSave()} data-testid="editor-save">
            <Icon name="check" size={16} />
            {saving ? "保存中…" : "保存"}
          </button>
        </div>
      </header>

      <div className="editor-stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          className="editor-canvas"
          data-testid="editor-canvas"
          aria-label="2D 内容编辑画布"
          style={{ width: view.width, height: view.height }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={finishPointer}
        />
        {!media.images[ref.media] && (
          <div className="editor-loading-media">
            {media.loading ? "正在加载参照图…" : "参照图缺失；仍可在空白画布上绘制。"}
          </div>
        )}
        <div className="editor-hint">
          {anchor.hint || "拖动对象 / 选择工具后在图上绘制；坐标随参照图缩放。"}
        </div>
      </div>

      {selected ? (
        <section className="editor-props" data-testid="selected-panel">
          <div className="props-head">
            <strong>选中：{ANNOTATION_KIND_LABEL[selected.kind]}</strong>
            <div className="props-actions">
              {selected.kind === "text" && (
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => openTextEditor(selected)}>
                  改文字
                </button>
              )}
              <button type="button" className="icon-button" aria-label="上移一层" onClick={() => moveLayer(1)}>
                <Icon name="up" size={15} />
              </button>
              <button type="button" className="icon-button" aria-label="下移一层" onClick={() => moveLayer(-1)}>
                <Icon name="down" size={15} />
              </button>
              <button type="button" className="icon-button danger" aria-label="删除选中元素" onClick={deleteSelected} data-testid="editor-delete">
                <Icon name="trash" size={16} />
              </button>
            </div>
          </div>
          <div className="props-grid">
            {selected.kind !== "photo" && (
              <div className="swatch-block">
                <span>颜色</span>
                <div className="swatches">
                  {PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`swatch ${allColors === color ? "active" : ""}`}
                      style={{ background: color }}
                      aria-label={`颜色 ${color}`}
                      onClick={() =>
                        mutateSelected((ann) =>
                          ann.kind === "photo" ? ann : { ...ann, color },
                        )
                      }
                    />
                  ))}
                </div>
              </div>
            )}
            {(selected.kind === "stroke" || selected.kind === "arrow") && (
              <label className="prop-slider">
                <span>线宽 {(strokeWidth * 100).toFixed(1)}%</span>
                <input
                  type="range"
                  min={0.004}
                  max={0.04}
                  step={0.001}
                  value={strokeWidth}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    mutateSelected((ann) =>
                      ann.kind === "stroke" || ann.kind === "arrow" ? { ...ann, width: value } : ann,
                    );
                  }}
                />
              </label>
            )}
            {selected.kind === "text" && (
              <label className="prop-slider">
                <span>字号 {(selected.fontSize * 100).toFixed(1)}%</span>
                <input
                  type="range"
                  min={0.03}
                  max={0.16}
                  step={0.005}
                  value={selected.fontSize}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    mutateSelected((ann) => (ann.kind === "text" ? { ...ann, fontSize: value } : ann));
                  }}
                />
              </label>
            )}
            {selected.kind === "photo" && (
              <label className="prop-slider">
                <span>宽度 {(selected.width * 100).toFixed(0)}%</span>
                <input
                  type="range"
                  min={0.08}
                  max={0.85}
                  step={0.01}
                  value={selected.width}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    mutateSelected((ann) => {
                      if (ann.kind !== "photo") return ann;
                      const ratio = ann.width / Math.max(0.001, ann.height);
                      return { ...ann, width: value, height: value / ratio };
                    });
                  }}
                />
              </label>
            )}
            {(selected.kind === "text" || selected.kind === "photo") && (
              <label className="prop-slider">
                <span>旋转 {Math.round(selected.rotation ?? 0)}°</span>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={selected.rotation ?? 0}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    mutateSelected((ann) =>
                      ann.kind === "text" || ann.kind === "photo" ? { ...ann, rotation: value } : ann,
                    );
                  }}
                />
              </label>
            )}
            <label className="prop-slider">
              <span>不透明度 {Math.round((selected.opacity ?? 1) * 100)}%</span>
              <input
                type="range"
                min={0.15}
                max={1}
                step={0.02}
                value={selected.opacity ?? 1}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  mutateSelected((ann) => ({ ...ann, opacity: value }));
                }}
              />
            </label>
          </div>
        </section>
      ) : (
        <section className="editor-props editor-props-light">
          <div className="props-grid">
            {tool !== "photo" && (
              <div className="swatch-block">
                <span>新元素颜色</span>
                <div className="swatches">
                  {PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`swatch ${activeColor === color ? "active" : ""}`}
                      style={{ background: color }}
                      aria-label={`颜色 ${color}`}
                      onClick={() => setActiveColor(color)}
                    />
                  ))}
                </div>
              </div>
            )}
            {(tool === "stroke" || tool === "arrow") && (
              <label className="prop-slider">
                <span>线宽 {(activeWidth * 100).toFixed(1)}%</span>
                <input
                  type="range"
                  min={0.004}
                  max={0.04}
                  step={0.001}
                  value={activeWidth}
                  onChange={(event) => setActiveWidth(Number(event.target.value))}
                />
              </label>
            )}
            {tool === "text" && (
              <label className="prop-slider">
                <span>字号 {(activeFontSize * 100).toFixed(1)}%</span>
                <input
                  type="range"
                  min={0.03}
                  max={0.16}
                  step={0.005}
                  value={activeFontSize}
                  onChange={(event) => setActiveFontSize(Number(event.target.value))}
                />
              </label>
            )}
            <p className="props-tip">
              {tool === "select" && "点选图上的元素后拖动；点击空白处取消选择。"}
              {tool === "stroke" && "在参照图上按住拖动，画一条自由笔迹。"}
              {tool === "arrow" && "从起点拖到终点，画一个箭头。"}
              {tool === "text" && "点击图上任意位置，然后输入文字。"}
              {tool === "photo" && "从相机或相册选择一张照片作为贴纸。"}
            </p>
          </div>
        </section>
      )}

      <nav className="editor-dock" aria-label="绘制工具">
        {TOOLS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`dock-tool ${tool === item.id ? "active" : ""}`}
            data-testid={`tool-${item.id}`}
            onClick={() => {
              setTool(item.id);
              setSelectedId(null);
              if (item.id === "photo") photoInput.current?.click();
            }}
          >
            <Icon name={item.icon} size={20} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        className="visually-hidden"
        data-testid="photo-file-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handlePhotoFile(file);
          event.target.value = "";
        }}
      />

      {textDraft && (
        <TextDialog draft={textDraft} onSubmit={applyTextDraft} onClose={() => setTextDraft(null)} />
      )}
    </div>
  );
}
