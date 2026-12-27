import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  deleteGuide,
  deleteMediaBlob,
  getGuideMedia,
  getGuideRecord,
  getMediaBlob,
  saveGuide,
} from "../lib/guide/storage";
import {
  newImageAnchorId,
  newPoiId,
  newQrAnchorId,
  mediaName,
} from "../lib/guide/ids";
import { makeQrPayload } from "../lib/guide/schema";
import { safeFileStem } from "../lib/guide/package";
import type {
  Anchor,
  GuidePoi,
  GuideRecord,
  ImageAnchor,
  QrAnchor,
} from "../lib/guide/types";
import { compressImageBlob, fileExtensionForMime, imageSize } from "../lib/image";
import { makeQrBlob } from "../lib/qr";
import { downloadRecord, formatBytes, formatDate, shareRecord } from "../lib/guideActions";
import { saveBlobToDevice } from "../lib/deviceFiles";
import { loadActiveGuide, saveActiveGuide } from "../lib/settings";
import { useGuideMedia } from "../lib/useGuideMedia";
import { useToast } from "./Toast";
import { useConfirm } from "./ConfirmProvider";
import { Sheet } from "./Sheet";
import { Icon } from "./Icon";

interface Props {
  guideId: string;
  onBack: () => void;
  onOpenCamera: (guideId: string) => void;
  onEditAnchor: (guideId: string, anchorId: string) => void;
}

async function currentGuide(guideId: string): Promise<GuideRecord> {
  const record = await getGuideRecord(guideId);
  if (!record) throw new Error("攻略不存在，可能已经被删除。");
  return record;
}

/** Remove media files no longer referenced by anchors, annotations or the cover. */
async function pruneMedia(record: GuideRecord): Promise<void> {
  const referenced = new Set<string>();
  if (record.manifest.preview) referenced.add(record.manifest.preview);
  for (const anchor of record.anchors.anchors) {
    if (anchor.type === "image") referenced.add(anchor.referenceMedia);
    else if (anchor.qrImage) referenced.add(anchor.qrImage);
  }
  for (const ann of record.scene.annotations) {
    if (ann.kind === "photo") referenced.add(ann.media);
  }
  const media = await getGuideMedia(record.id);
  for (const path of Object.keys(media)) {
    if (!referenced.has(path)) await deleteMediaBlob(record.id, path);
  }
  const updated = await getGuideRecord(record.id);
  if (updated) await saveGuide(updated, undefined);
}

function AnchorThumb({
  anchor,
  url,
}: {
  anchor: Anchor;
  url: string | undefined;
}) {
  return (
    <div className="anchor-thumb">
      {url ? (
        <img src={url} alt="" />
      ) : (
        <span className="anchor-thumb-fallback">
          <Icon name={anchor.type === "qr" ? "qr" : "image"} size={22} />
        </span>
      )}
    </div>
  );
}

interface PoiFormValues {
  name: string;
  description: string;
  gps: { lat: number; lng: number; radiusM: number } | null;
}

function PoiForm({
  initial,
  submitLabel,
  onSubmit,
  onClose,
}: {
  initial: PoiFormValues;
  submitLabel: string;
  onSubmit: (values: PoiFormValues) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState<PoiFormValues>(initial);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const locate = () => {
    if (!navigator.geolocation) {
      toast("这台设备或浏览器不支持定位。可以跳过位置，只用二维码或参照图。", "warning");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setValues((current) => ({
          ...current,
          gps: current.gps
            ? { ...current.gps, lat: position.coords.latitude, lng: position.coords.longitude }
            : {
                lat: position.coords.latitude,
                lng: position.coords.longitude,
                radiusM: 60,
              },
        }));
        setLocating(false);
        toast("已读取当前位置；只会保存在本机的攻略文件里。", "success");
      },
      () => {
        setLocating(false);
        toast("没有拿到位置；不影响继续编辑。", "warning");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  return (
    <Sheet
      title={submitLabel === "添加攻略点" ? "添加攻略点" : "编辑攻略点"}
      subtitle="名称会显示在相机顶部和列表中；GPS 只用于“附近”提示，不参与叠加。"
      onClose={onClose}
      testId="poi-form"
      footer={
        <div className="button-row">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || !values.name.trim()}
            data-testid="poi-submit"
            onClick={async () => {
              setSaving(true);
              try {
                await onSubmit({
                  name: values.name.trim(),
                  description: values.description.trim(),
                  gps: values.gps,
                });
              } finally {
                setSaving(false);
              }
            }}
          >
            {submitLabel}
          </button>
        </div>
      }
    >
      <div className="form-grid">
        <label className="field">
          <span>名称</span>
          <input
            type="text"
            value={values.name}
            maxLength={80}
            placeholder="例如：老街入口"
            autoFocus
            data-testid="poi-name"
            onChange={(event) => setValues({ ...values, name: event.target.value })}
          />
        </label>
        <label className="field">
          <span>说明（可选）</span>
          <textarea
            rows={3}
            value={values.description}
            maxLength={500}
            placeholder="到了现场先看什么、往哪走？"
            data-testid="poi-description"
            onChange={(event) => setValues({ ...values, description: event.target.value })}
          />
        </label>
        <div className="gps-box">
          <div className="gps-box-head">
            <div>
              <strong>GPS 位置</strong>
              <p>{values.gps ? "只用于“附近”发现，不会作为对齐锚点。" : "可选。没有位置也能用二维码或参照图。"}</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={locate} disabled={locating}>
              <Icon name="location" size={15} />
              {locating ? "定位中…" : values.gps ? "重新定位" : "读取当前位置"}
            </button>
          </div>
          {values.gps && (
            <div className="gps-values">
              <span>纬度 {values.gps.lat.toFixed(5)}</span>
              <span>经度 {values.gps.lng.toFixed(5)}</span>
              <label>
                附近半径
                <input
                  type="number"
                  min={10}
                  max={1000}
                  value={values.gps.radiusM}
                  onChange={(event) =>
                    setValues({
                      ...values,
                      gps: {
                        ...values.gps!,
                        radiusM: Math.max(10, Math.min(1000, Number(event.target.value) || 60)),
                      },
                    })
                  }
                />
                m
              </label>
              <button
                type="button"
                className="btn btn-text btn-sm"
                onClick={() => setValues({ ...values, gps: null })}
              >
                清除位置
              </button>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}

function InfoForm({ record, onSaved }: { record: GuideRecord; onSaved: () => void }) {
  const [title, setTitle] = useState(record.manifest.title);
  const [description, setDescription] = useState(record.manifest.description ?? "");
  const [author, setAuthor] = useState(record.manifest.author.name);
  const [license, setLicense] = useState(record.manifest.license);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  return (
    <section className="detail-section" data-testid="info-section">
      <div className="section-heading">
        <div>
          <p className="eyebrow">攻略信息</p>
          <h2>标题与作者</h2>
        </div>
        <span className="muted-meta">创建于 {formatDate(record.manifest.createdAt)}</span>
      </div>
      <div className="form-grid">
        <label className="field">
          <span>标题</span>
          <input type="text" value={title} maxLength={80} data-testid="info-title" onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="field">
          <span>描述</span>
          <textarea
            rows={2}
            value={description}
            maxLength={600}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span>作者</span>
            <input type="text" value={author} maxLength={60} onChange={(event) => setAuthor(event.target.value)} />
          </label>
          <label className="field">
            <span>许可</span>
            <input type="text" value={license} maxLength={60} onChange={(event) => setLicense(event.target.value)} />
          </label>
        </div>
        <div className="info-form-actions">
          <span className="hint-text">修改后会更新本地攻略；导出时会重新计算哈希并移除旧签名。</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={saving || !title.trim()}
            data-testid="save-info"
            onClick={async () => {
              setSaving(true);
              try {
                const recordNow = await currentGuide(record.id);
                recordNow.manifest.title = title.trim();
                recordNow.manifest.description = description.trim() || undefined;
                recordNow.manifest.author = {
                  ...recordNow.manifest.author,
                  name: author.trim() || "匿名作者",
                };
                recordNow.manifest.license = license.trim() || "未填写";
                await saveGuide(recordNow, undefined);
                toast("攻略信息已保存。", "success");
                onSaved();
              } catch (error) {
                toast(error instanceof Error ? error.message : "保存失败", "error");
              } finally {
                setSaving(false);
              }
            }}
          >
            保存信息
          </button>
        </div>
      </div>
    </section>
  );
}

export function GuideDetail({ guideId, onBack, onOpenCamera, onEditAnchor }: Props) {
  const guide = useLiveQuery(() => getGuideRecord(guideId), [guideId]);
  const media = useGuideMedia(guideId);
  const fileInput = useRef<HTMLInputElement>(null);
  const [pendingPoiId, setPendingPoiId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [poiForm, setPoiForm] = useState<
    | { mode: "add" }
    | { mode: "edit"; poi: GuidePoi }
    | null
  >(null);
  const toast = useToast();
  const confirm = useConfirm();

  useEffect(() => {
    if (guide === undefined) return;
    if (!guide) onBack();
  }, [guide, onBack]);

  const handleReferenceFile = useCallback(
    async (file: File) => {
      const poiId = pendingPoiId;
      setPendingPoiId(null);
      if (!poiId) return;
      setBusy(true);
      try {
        const compressed = await compressImageBlob(file, { maxEdge: 2048, quality: 0.86 });
        const { width, height } = await imageSize(compressed);
        const path = mediaName("ref", fileExtensionForMime(compressed.type));
        const anchorId = newImageAnchorId();
        const record = await currentGuide(guideId);
        const anchor: ImageAnchor = {
          id: anchorId,
          poiId,
          type: "image",
          referenceMedia: path,
          referenceWidth: width,
          referenceHeight: height,
          hint: "对齐这张参照图",
          frame: { origin: "top-left", unit: "normalized" },
        };
        record.anchors.anchors.push(anchor);
        const poi = record.scene.pois.find((p) => p.id === poiId);
        if (poi) poi.anchorIds.push(anchorId);
        await saveGuide(record, { [path]: compressed });
        toast("参照图已添加，点“编辑 2D”开始画内容。", "success");
      } catch (error) {
        toast(error instanceof Error ? error.message : "参照图添加失败", "error");
      } finally {
        setBusy(false);
      }
    },
    [guideId, pendingPoiId, toast],
  );

  const addQrAnchor = useCallback(
    async (poi: GuidePoi) => {
      if (poi.anchorIds.some((id) => guide?.anchors.anchors.find((a) => a.id === id)?.type === "qr")) {
        toast("这个攻略点已经有一个二维码锚点了。", "warning");
        return;
      }
      setBusy(true);
      try {
        const record = await currentGuide(guideId);
        const id = newQrAnchorId();
        const payload = makeQrPayload(guideId, id);
        const blob = await makeQrBlob(payload, 768);
        const path = `anchors/qr/${id}.png`;
        const anchor: QrAnchor = {
          id,
          poiId: poi.id,
          type: "qr",
          qrPayload: payload,
          qrImage: path,
          qrWidthPx: 768,
          hint: "扫描现场的二维码",
          frame: { origin: "top-left", unit: "normalized" },
        };
        record.anchors.anchors.push(anchor);
        const target = record.scene.pois.find((p) => p.id === poi.id);
        if (target) target.anchorIds.push(id);
        await saveGuide(record, { [path]: blob });
        toast("二维码已生成，可以导出 PNG 打印后放在现场。", "success");
      } catch (error) {
        toast(error instanceof Error ? error.message : "二维码生成失败", "error");
      } finally {
        setBusy(false);
      }
    },
    [guide, guideId, toast],
  );

  const saveQrImage = useCallback(
    async (anchor: QrAnchor, poiName: string) => {
      if (!anchor.qrImage) {
        toast("这个二维码锚点没有保存图片，可以删除后重新生成。", "warning");
        return;
      }
      try {
        const blob = await getMediaBlob(guideId, anchor.qrImage);
        if (!blob) throw new Error("二维码图片不存在，请重新生成。");
        const fileName = `${safeFileStem(guide?.manifest.title ?? "guidecam")}-${safeFileStem(poiName)}-qr.png`;
        const saved = await saveBlobToDevice(blob, fileName);
        toast(
          saved === "native"
            ? `二维码已保存到 Documents/GuideCam/${fileName}`
            : `已导出 ${fileName}`,
          "success",
        );
      } catch (error) {
        toast(error instanceof Error ? error.message : "二维码保存失败", "error");
      }
    },
    [guide?.manifest.title, guideId, toast],
  );

  const savePoi = useCallback(
    async (values: PoiFormValues) => {
      setBusy(true);
      try {
        const record = await currentGuide(guideId);
        if (poiForm?.mode === "edit") {
          const poi = record.scene.pois.find((p) => p.id === poiForm.poi.id);
          if (poi) {
            poi.name = values.name;
            poi.description = values.description || undefined;
            poi.gps = values.gps ?? undefined;
          }
        } else {
          const poi: GuidePoi = {
            id: newPoiId(),
            name: values.name,
            description: values.description || undefined,
            gps: values.gps ?? undefined,
            anchorIds: [],
            order: record.scene.pois.length + 1,
          };
          record.scene.pois.push(poi);
        }
        await saveGuide(record, undefined);
        setPoiForm(null);
        toast(poiForm?.mode === "edit" ? "攻略点已更新。" : "攻略点已添加，接着加参照图或二维码。", "success");
      } catch (error) {
        toast(error instanceof Error ? error.message : "保存失败", "error");
      } finally {
        setBusy(false);
      }
    },
    [guideId, poiForm, toast],
  );

  const deletePoi = useCallback(
    async (poi: GuidePoi) => {
      const ok = await confirm({
        title: `删除“${poi.name}”？`,
        message: "这个攻略点的参照图、二维码和所有 2D 内容都会删除。该操作不可撤销。",
        confirmLabel: "删除攻略点",
        danger: true,
      });
      if (!ok) return;
      try {
        const record = await currentGuide(guideId);
        const anchorIds = new Set(poi.anchorIds);
        record.anchors.anchors = record.anchors.anchors.filter((a) => !anchorIds.has(a.id));
        record.scene.annotations = record.scene.annotations.filter((a) => !anchorIds.has(a.anchorId));
        record.scene.pois = record.scene.pois.filter((p) => p.id !== poi.id);
        record.scene.pois.forEach((p, index) => {
          p.order = index + 1;
        });
        await saveGuide(record, undefined);
        await pruneMedia(record);
        toast("攻略点已删除。");
      } catch (error) {
        toast(error instanceof Error ? error.message : "删除失败", "error");
      }
    },
    [confirm, guideId, toast],
  );

  const deleteAnchor = useCallback(
    async (anchor: Anchor) => {
      const ok = await confirm({
        title: "删除这个锚点？",
        message:
          anchor.type === "image"
            ? "参照图和这个锚点上的笔迹、箭头、文字、贴纸都会删除。"
            : "二维码以及这个二维码锚点上的所有内容都会删除。",
        confirmLabel: "删除锚点",
        danger: true,
      });
      if (!ok) return;
      try {
        const record = await currentGuide(guideId);
        record.anchors.anchors = record.anchors.anchors.filter((a) => a.id !== anchor.id);
        record.scene.annotations = record.scene.annotations.filter((a) => a.anchorId !== anchor.id);
        for (const poi of record.scene.pois) {
          poi.anchorIds = poi.anchorIds.filter((id) => id !== anchor.id);
        }
        await saveGuide(record, undefined);
        await pruneMedia(record);
        toast("锚点已删除。");
      } catch (error) {
        toast(error instanceof Error ? error.message : "删除失败", "error");
      }
    },
    [confirm, guideId, toast],
  );

  const movePoi = useCallback(
    async (poi: GuidePoi, direction: -1 | 1) => {
      try {
        const record = await currentGuide(guideId);
        const sorted = [...record.scene.pois].sort((a, b) => a.order - b.order);
        const index = sorted.findIndex((p) => p.id === poi.id);
        const target = index + direction;
        if (target < 0 || target >= sorted.length) return;
        [sorted[index], sorted[target]] = [sorted[target], sorted[index]];
        sorted.forEach((p, i) => {
          p.order = i + 1;
        });
        record.scene.pois = sorted;
        await saveGuide(record, undefined);
      } catch (error) {
        toast(error instanceof Error ? error.message : "排序失败", "error");
      }
    },
    [guideId, toast],
  );

  const handleExport = useCallback(async () => {
    if (!guide) return;
    const ok = await confirm({
      title: "导出前检查隐私",
      message:
        "导出包会包含参照图、贴纸、笔迹、文字和 GPS 位置。请确认没有需要模糊的人脸、车牌、门牌或私密信息。",
      confirmLabel: "已检查，导出",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await downloadRecord(guide);
      toast(
        result.saved === "native"
          ? `已保存到 Documents/GuideCam/${result.fileName}`
          : `已导出 ${result.fileName}`,
        "success",
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : "导出失败", "error");
    } finally {
      setBusy(false);
    }
  }, [confirm, guide, toast]);

  const handleShare = useCallback(async () => {
    if (!guide) return;
    const ok = await confirm({
      title: "分享前检查隐私",
      message: "通过系统分享面板发送 .guide 文件；GuideCam 不会上传或托管任何内容。",
      confirmLabel: "分享 .guide",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const result = await shareRecord(guide);
      toast(result === "shared" ? "已打开系统分享。" : "当前浏览器不支持文件分享，已改为下载。", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "分享失败", "error");
    } finally {
      setBusy(false);
    }
  }, [confirm, guide, toast]);

  const handleDelete = useCallback(async () => {
    if (!guide) return;
    const ok = await confirm({
      title: "删除整份攻略？",
      message: `《${guide.manifest.title}》以及全部媒体会从本机删除。建议先导出备份。`,
      confirmLabel: "删除攻略",
      danger: true,
    });
    if (!ok) return;
    await deleteGuide(guideId);
    if (loadActiveGuide()?.guideId === guideId) saveActiveGuide(null);
    toast("攻略已删除。");
    onBack();
  }, [confirm, guide, guideId, onBack, toast]);

  if (guide === undefined) {
    return (
      <div className="page-loading" data-testid="detail-loading">
        正在读取攻略…
      </div>
    );
  }
  if (!guide) return null;

  const sortedPois = [...guide.scene.pois].sort((a, b) => a.order - b.order);

  return (
    <div className="detail-screen" data-testid="guide-detail">
      <header className="detail-header">
        <button type="button" className="icon-button" aria-label="返回攻略库" onClick={onBack}>
          <Icon name="arrowLeft" size={22} />
        </button>
        <div className="detail-header-title">
          <p className="eyebrow">编辑攻略</p>
          <h1>{guide.manifest.title}</h1>
        </div>
        <div className="detail-header-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenCamera(guide.id)}>
            <Icon name="camera" size={16} />
            用相机看
          </button>
        </div>
      </header>

      <main className="detail-main">
        <InfoForm key={guide.id} record={guide} onSaved={() => undefined} />

        <section className="detail-section">
          <div className="section-heading">
            <div>
              <p className="eyebrow">攻略点</p>
              <h2>{sortedPois.length} 个现场点</h2>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setPoiForm({ mode: "add" })}
              disabled={busy}
              data-testid="add-poi"
            >
              <Icon name="plus" size={16} />
              添加攻略点
            </button>
          </div>

          {sortedPois.length === 0 ? (
            <div className="detail-empty">
              <span className="detail-empty-icon">
                <Icon name="location" size={26} />
              </span>
              <h3>还没有攻略点</h3>
              <p>
                每个攻略点对应现场的一处参照图（或二维码）。添加后，在参照图上画箭头、文字和贴纸。
              </p>
              <button type="button" className="btn btn-primary" onClick={() => setPoiForm({ mode: "add" })}>
                添加第一个攻略点
              </button>
            </div>
          ) : (
            <div className="poi-list">
              {sortedPois.map((poi, poiIndex) => {
                const anchors = poi.anchorIds
                  .map((id) => guide.anchors.anchors.find((a) => a.id === id))
                  .filter((a): a is Anchor => Boolean(a));
                const hasQr = anchors.some((a) => a.type === "qr");
                return (
                  <article className="poi-card" key={poi.id} data-testid="poi-card">
                    <div className="poi-card-head">
                      <span className="poi-index">{poiIndex + 1}</span>
                      <div className="poi-title-block">
                        <h3>{poi.name}</h3>
                        {poi.description && <p>{poi.description}</p>}
                        <div className="poi-meta">
                          {poi.gps ? (
                            <span>
                              <Icon name="location" size={13} />
                              {poi.gps.lat.toFixed(4)}, {poi.gps.lng.toFixed(4)} · 附近 {poi.gps.radiusM}m
                            </span>
                          ) : (
                            <span>未设置 GPS（不影响叠加）</span>
                          )}
                        </div>
                      </div>
                      <div className="poi-card-actions">
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`上移 ${poi.name}`}
                          disabled={poiIndex === 0}
                          onClick={() => void movePoi(poi, -1)}
                        >
                          <Icon name="up" size={17} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`下移 ${poi.name}`}
                          disabled={poiIndex === sortedPois.length - 1}
                          onClick={() => void movePoi(poi, 1)}
                        >
                          <Icon name="down" size={17} />
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`编辑 ${poi.name}`}
                          onClick={() => setPoiForm({ mode: "edit", poi })}
                        >
                          <Icon name="edit" size={17} />
                        </button>
                        <button
                          type="button"
                          className="icon-button danger"
                          aria-label={`删除 ${poi.name}`}
                          onClick={() => void deletePoi(poi)}
                        >
                          <Icon name="trash" size={17} />
                        </button>
                      </div>
                    </div>

                    <div className="anchor-list">
                      {anchors.map((anchor) => {
                        const annotationsOnAnchor = guide.scene.annotations.filter(
                          (ann) => ann.anchorId === anchor.id,
                        ).length;
                        const mediaPath =
                          anchor.type === "image" ? anchor.referenceMedia : anchor.qrImage;
                        return (
                          <div className="anchor-row" key={anchor.id} data-testid="anchor-row">
                            <AnchorThumb anchor={anchor} url={mediaPath ? media.urls[mediaPath] : undefined} />
                            <div className="anchor-info">
                              <strong>
                                {anchor.type === "qr" ? "二维码锚点" : "参照图锚点"}
                                <span className="anchor-count">
                                  {annotationsOnAnchor} 个 2D 元素
                                </span>
                              </strong>
                              <p>{anchor.hint || (anchor.type === "qr" ? "扫描现场的二维码" : "对齐参照图")}</p>
                              {anchor.type === "qr" && (
                                <code className="anchor-payload">{anchor.qrPayload}</code>
                              )}
                            </div>
                            <div className="anchor-actions">
                              {anchor.type === "qr" && (
                                <button
                                  type="button"
                                  className="icon-button"
                                  aria-label={`保存二维码 ${poi.name}`}
                                  title="保存可打印的二维码 PNG"
                                  onClick={() => void saveQrImage(anchor, poi.name)}
                                  data-testid="save-qr"
                                >
                                  <Icon name="download" size={16} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => onEditAnchor(guide.id, anchor.id)}
                                data-testid="edit-anchor"
                              >
                                <Icon name="pen" size={15} />
                                编辑 2D
                              </button>
                              <button
                                type="button"
                                className="icon-button danger"
                                aria-label="删除锚点"
                                onClick={() => void deleteAnchor(anchor)}
                              >
                                <Icon name="trash" size={16} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      {anchors.length === 0 && (
                        <p className="anchor-empty">还没有锚点。至少添加一张参照图，游客才能对齐。</p>
                      )}
                    </div>

                    <div className="poi-add-anchors">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        data-testid="add-reference"
                        onClick={() => {
                          setPendingPoiId(poi.id);
                          fileInput.current?.click();
                        }}
                      >
                        <Icon name="image" size={15} />
                        添加参照图
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy || hasQr}
                        data-testid="add-qr"
                        onClick={() => void addQrAnchor(poi)}
                      >
                        <Icon name="qr" size={15} />
                        {hasQr ? "已有二维码" : "生成二维码"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="detail-section detail-export">
          <div className="section-heading">
            <div>
              <p className="eyebrow">打包与转交</p>
              <h2>导出 .guide</h2>
            </div>
            <span className="muted-meta">{formatBytes(guide.mediaBytes)}</span>
          </div>
          <p className="detail-note">
            攻略是文件，不是平台内容。把 .guide 发给朋友，对方导入后就能离线查看。导出会重新计算文件哈希；修改过的攻略不会保留旧签名。
          </p>
          <div className="detail-export-actions">
            <button type="button" className="btn btn-primary" onClick={() => void handleExport()} disabled={busy}>
              <Icon name="download" size={17} />
              导出 .guide
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void handleShare()} disabled={busy}>
              <Icon name="share" size={17} />
              分享 .guide
            </button>
            <button type="button" className="btn btn-danger-ghost" onClick={() => void handleDelete()} disabled={busy}>
              <Icon name="trash" size={17} />
              删除攻略
            </button>
          </div>
        </section>
      </main>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="visually-hidden"
        data-testid="reference-file-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handleReferenceFile(file);
          event.target.value = "";
        }}
      />

      {poiForm && (
        <PoiForm
          key={poiForm.mode === "edit" ? poiForm.poi.id : "new"}
          initial={
            poiForm.mode === "edit"
              ? {
                  name: poiForm.poi.name,
                  description: poiForm.poi.description ?? "",
                  gps: poiForm.poi.gps ?? null,
                }
              : { name: "", description: "", gps: null }
          }
          submitLabel={poiForm.mode === "edit" ? "保存攻略点" : "添加攻略点"}
          onClose={() => setPoiForm(null)}
          onSubmit={savePoi}
        />
      )}
    </div>
  );
}
