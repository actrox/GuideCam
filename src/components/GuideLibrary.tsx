import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  GuideExistsError,
  deleteGuide,
  getGuideRecord,
  getPreviewBlob,
  importPackageToDb,
  listGuides,
  saveGuide,
} from "../lib/guide/storage";
import { importGuide } from "../lib/guide/package";
import { newGuideId } from "../lib/guide/ids";
import type { GuideManifest, GuideRecord } from "../lib/guide/types";
import { createDemoGuide } from "../lib/demo";
import { downloadRecord, formatBytes, formatDate, shareRecord } from "../lib/guideActions";
import { makeCoverBlob } from "../lib/image";
import { loadActiveGuide, saveActiveGuide } from "../lib/settings";
import { useToast } from "./Toast";
import { useConfirm } from "./ConfirmProvider";
import { Sheet } from "./Sheet";
import { Icon } from "./Icon";

interface Props {
  onOpen: (guideId: string) => void;
  onEdit: (guideId: string) => void;
  onSettings: () => void;
}

interface NewGuideForm {
  title: string;
  description: string;
  author: string;
  license: string;
}

const EMPTY_FORM: NewGuideForm = {
  title: "",
  description: "",
  author: "",
  license: "CC BY-NC 4.0",
};

function GuidePreview({ guideId, version, title }: { guideId: string; version: string; title: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    getPreviewBlob(guideId)
      .then((blob) => {
        if (!blob || cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [guideId, version]);
  if (!url) {
    return (
      <div className="guide-card-placeholder" aria-label={`${title} 暂无封面`}>
        <Icon name="camera" size={30} />
      </div>
    );
  }
  return <img className="guide-card-cover" src={url} alt={`${title} 封面`} loading="lazy" />;
}

function GuideCard({
  guide,
  onOpen,
  onEdit,
  onExport,
  onShare,
  onDelete,
  busy,
}: {
  guide: GuideRecord;
  onOpen: () => void;
  onEdit: () => void;
  onExport: () => void;
  onShare: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const poiCount = guide.scene.pois.length;
  const signatureLabel =
    guide.signatureStatus === "valid"
      ? "签名有效"
      : guide.signatureStatus === "invalid"
        ? "签名无效"
        : "未签名";
  return (
    <article className="guide-card" data-testid="guide-card">
      <button type="button" className="guide-card-visual" onClick={onOpen} aria-label={`打开 ${guide.manifest.title}`}>
        <GuidePreview guideId={guide.id} version={guide.updatedAt} title={guide.manifest.title} />
        <span className="guide-card-badge">{poiCount} 个攻略点</span>
      </button>
      <div className="guide-card-body">
        <div className="guide-card-topline">
          <span className="guide-card-author">
            {guide.manifest.author.name || "匿名作者"}
          </span>
          <span className={`signature-chip ${guide.signatureStatus}`}>{signatureLabel}</span>
        </div>
        <h3 className="guide-card-title">{guide.manifest.title}</h3>
        <p className="guide-card-desc">
          {guide.manifest.description || "还没有描述。打开编辑器补充这个攻略的用途。"}
        </p>
        <div className="guide-card-meta">
          <span>{formatBytes(guide.mediaBytes)}</span>
          <span>·</span>
          <span>{formatDate(guide.updatedAt)}</span>
          <span>·</span>
          <span>{guide.manifest.license || "未填写许可"}</span>
        </div>
        <div className="guide-card-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpen} disabled={busy}>
            <Icon name="camera" size={16} />
            用相机看
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit} disabled={busy}>
            <Icon name="edit" size={15} />
            编辑
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={`导出 ${guide.manifest.title}`}
            title="导出 .guide"
            onClick={onExport}
            disabled={busy}
          >
            <Icon name="download" size={18} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={`分享 ${guide.manifest.title}`}
            title="分享 .guide"
            onClick={onShare}
            disabled={busy}
          >
            <Icon name="share" size={18} />
          </button>
          <button
            type="button"
            className="icon-button danger"
            aria-label={`删除 ${guide.manifest.title}`}
            title="删除攻略"
            onClick={onDelete}
            disabled={busy}
          >
            <Icon name="trash" size={18} />
          </button>
        </div>
      </div>
    </article>
  );
}

export function GuideLibrary({ onOpen, onEdit, onSettings }: Props) {
  const guides = useLiveQuery(() => listGuides(), []) ?? [];
  const [busy, setBusy] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState<NewGuideForm>(EMPTY_FORM);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const confirm = useConfirm();

  const importFile = useCallback(
    async (file: File) => {
      if (busy) return;
      setBusy(true);
      try {
        const pkg = await importGuide(await file.arrayBuffer(), { sourceName: file.name });
        const existing = await getGuideRecord(pkg.manifest.id);
        let overwrite = false;
        if (existing) {
          overwrite = await confirm({
            title: "覆盖同名攻略？",
            message: `本地已经有《${existing.manifest.title}》（id: ${pkg.manifest.id}）。继续导入会替换本地版本和它的媒体。`,
            confirmLabel: "覆盖导入",
            danger: true,
          });
          if (!overwrite) return;
        }
        await importPackageToDb(pkg, { overwrite });
        if (pkg.signatureStatus === "invalid") {
          toast("签名校验失败，攻略包可能被改过；已按你的选择导入。", "warning");
        } else if (pkg.warnings.length > 0) {
          toast(`已导入《${pkg.manifest.title}》，有 ${pkg.warnings.length} 条提示。`, "warning");
        } else {
          toast(`已导入《${pkg.manifest.title}》`, "success");
        }
      } catch (error) {
        toast(error instanceof Error ? error.message : "导入失败", "error");
      } finally {
        setBusy(false);
        if (fileInput.current) fileInput.current.value = "";
      }
    },
    [busy, confirm, toast],
  );

  const handleDemo = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const record = await createDemoGuide();
      toast(`已创建示例攻略《${record.manifest.title}》`, "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "示例攻略创建失败", "error");
    } finally {
      setBusy(false);
    }
  }, [busy, toast]);

  const handleNew = useCallback(async () => {
    const title = form.title.trim();
    if (!title) {
      toast("请先填写攻略标题。", "warning");
      return;
    }
    setBusy(true);
    try {
      const id = newGuideId();
      const now = new Date().toISOString();
      const cover = await makeCoverBlob(title, form.description.trim());
      const manifest: GuideManifest = {
        format: "guide",
        schemaVersion: 1,
        id,
        title,
        description: form.description.trim() || undefined,
        author: { name: form.author.trim() || "匿名作者" },
        license: form.license.trim() || "未填写",
        createdAt: now,
        preview: "preview.jpg",
      };
      const record: GuideRecord = {
        id,
        manifest,
        scene: { schemaVersion: 1, guideId: id, pois: [], annotations: [] },
        anchors: { schemaVersion: 1, anchors: [] },
        sourceName: "新建",
        importedAt: now,
        updatedAt: now,
        mediaBytes: 0,
        fileCount: 0,
        signatureStatus: "none",
      };
      await saveGuide(record, { "preview.jpg": cover }, { replaceMedia: true });
      setShowNew(false);
      setForm(EMPTY_FORM);
      toast("攻略已创建，接下来添加第一个攻略点。", "success");
      onEdit(id);
    } catch (error) {
      toast(error instanceof Error ? error.message : "创建失败", "error");
    } finally {
      setBusy(false);
    }
  }, [form, onEdit, toast]);

  const handleDelete = useCallback(
    async (guide: GuideRecord) => {
      const ok = await confirm({
        title: "删除这个攻略？",
        message: `《${guide.manifest.title}》以及它的照片、笔迹和贴纸会从本机删除。如果还没备份，请先导出 .guide。`,
        confirmLabel: "删除",
        danger: true,
      });
      if (!ok) return;
      await deleteGuide(guide.id);
      if (loadActiveGuide()?.guideId === guide.id) saveActiveGuide(null);
      toast("攻略已删除。");
    },
    [confirm, toast],
  );

  const handleExport = useCallback(
    async (guide: GuideRecord) => {
      const ok = await confirm({
        title: "导出前检查隐私",
        message:
          "导出的 .guide 会包含攻略里的照片、笔迹、文字和可选 GPS 位置。请确认没有需要模糊的人脸、车牌、门牌或私密信息，并对内容的使用负责。",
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
    },
    [confirm, toast],
  );

  const handleShare = useCallback(
    async (guide: GuideRecord) => {
      const ok = await confirm({
        title: "分享前检查隐私",
        message:
          "将通过系统分享面板发送 .guide 文件。包里有照片、笔迹和可选 GPS 位置；GuideCam 不会上传或托管任何内容。",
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
    },
    [confirm, toast],
  );

  const hasGuides = guides.length > 0;

  return (
    <div
      className={`library-screen ${dragOver ? "drag-over" : ""}`}
      data-testid="library"
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        const file = event.dataTransfer.files?.[0];
        if (file) void importFile(file);
      }}
    >
      <header className="library-header">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="camera" size={22} />
          </span>
          <div>
            <h1 className="brand-name">GuideCam</h1>
            <p className="brand-sub">打开相机就是攻略</p>
          </div>
        </div>
        <div className="library-header-actions">
          <button type="button" className="icon-button" aria-label="设置" onClick={onSettings}>
            <Icon name="settings" size={21} />
          </button>
        </div>
      </header>

      {!hasGuides ? (
        <section className="library-empty" data-testid="library-empty">
          <div className="empty-visual" aria-hidden="true">
            <div className="empty-frame">
              <div className="empty-frame-grid" />
              <div className="empty-focus" />
              <div className="empty-arrow" />
              <div className="empty-label">在这里拍一张</div>
            </div>
          </div>
          <p className="eyebrow">本地 · 离线 · 无账号</p>
          <h2>把一条路线，做成能带走的相机攻略</h2>
          <p className="empty-copy">
            导入朋友发来的 <code>.guide</code>，走到现场，扫二维码或手动对齐参照图；
            作者留下的箭头、文字、笔迹和照片就会叠在取景画面上。拍张合影，走人。
          </p>
          <div className="empty-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => fileInput.current?.click()}
              disabled={busy}
              data-testid="import-guide"
            >
              <Icon name="download" size={17} />
              导入 .guide
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setShowNew(true)} disabled={busy}>
              <Icon name="plus" size={17} />
              新建攻略
            </button>
            <button type="button" className="btn btn-text" onClick={handleDemo} disabled={busy}>
              试试示例攻略
            </button>
          </div>
          <ol className="empty-steps">
            <li>
              <span>1</span>
              导入或新建攻略
            </li>
            <li>
              <span>2</span>
              对准现场，完成对齐
            </li>
            <li>
              <span>3</span>
              叠加内容，拍一张合影
            </li>
          </ol>
          <p className="empty-footnote">
            不联网、不上传、不采集遥测；攻略文件由你自己保存和转交。
          </p>
        </section>
      ) : (
        <main className="library-main">
          <div className="library-toolbar">
            <div>
              <p className="eyebrow">本机攻略库</p>
              <h2 className="library-title">{guides.length} 份攻略</h2>
            </div>
            <div className="library-toolbar-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => fileInput.current?.click()}
                disabled={busy}
                data-testid="import-guide"
              >
                <Icon name="download" size={16} />
                导入
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowNew(true)}
                disabled={busy}
              >
                <Icon name="plus" size={16} />
                新建
              </button>
            </div>
          </div>
          <div className="guide-grid" data-testid="guide-grid">
            {guides.map((guide) => (
              <GuideCard
                key={guide.id}
                guide={guide}
                busy={busy}
                onOpen={() => onOpen(guide.id)}
                onEdit={() => onEdit(guide.id)}
                onExport={() => void handleExport(guide)}
                onShare={() => void handleShare(guide)}
                onDelete={() => void handleDelete(guide)}
              />
            ))}
          </div>
          <p className="library-footer-note">
            <Icon name="lock" size={14} />
            攻略、照片与位置只存在这台设备。要备份或分享，请导出 .guide 文件。
          </p>
        </main>
      )}

      <input
        ref={fileInput}
        type="file"
        accept=".guide,application/zip,application/octet-stream"
        className="visually-hidden"
        data-testid="guide-file-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importFile(file);
        }}
      />

      {dragOver && (
        <div className="drop-hint">
          <Icon name="download" size={26} />
          松开以导入 .guide
        </div>
      )}

      {showNew && (
        <Sheet
          title="新建攻略"
          subtitle="先写基本信息，下一步添加攻略点和参照图。"
          onClose={() => setShowNew(false)}
          testId="new-guide-sheet"
          footer={
            <div className="button-row">
              <button type="button" className="btn btn-ghost" onClick={() => setShowNew(false)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleNew()}
                disabled={busy}
                data-testid="create-guide-submit"
              >
                创建并继续
              </button>
            </div>
          }
        >
          <div className="form-grid">
            <label className="field">
              <span>标题</span>
              <input
                type="text"
                value={form.title}
                maxLength={80}
                placeholder="例如：老城区半日漫步"
                autoFocus
                data-testid="new-guide-title"
                onChange={(event) => setForm({ ...form, title: event.target.value })}
              />
            </label>
            <label className="field">
              <span>描述（可选）</span>
              <textarea
                rows={3}
                value={form.description}
                maxLength={600}
                placeholder="这条路线适合什么时候、怎么走？"
                onChange={(event) => setForm({ ...form, description: event.target.value })}
              />
            </label>
            <div className="field-row">
              <label className="field">
                <span>作者</span>
                <input
                  type="text"
                  value={form.author}
                  maxLength={60}
                  placeholder="匿名作者"
                  onChange={(event) => setForm({ ...form, author: event.target.value })}
                />
              </label>
              <label className="field">
                <span>许可</span>
                <input
                  type="text"
                  value={form.license}
                  maxLength={60}
                  placeholder="CC BY-NC 4.0"
                  onChange={(event) => setForm({ ...form, license: event.target.value })}
                />
              </label>
            </div>
          </div>
          <p className="hint-text">
            这些字段会写进 .guide 的 manifest；没有服务器验证身份，作者与许可由你自行填写。
          </p>
        </Sheet>
      )}
    </div>
  );
}
