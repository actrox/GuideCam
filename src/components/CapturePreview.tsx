import { useEffect, useRef, useState } from "react";
import type { GuideRecord } from "../lib/guide/types";
import { safeFileStem } from "../lib/guide/package";
import { addPhoto } from "../lib/guide/storage";
import { imageSize } from "../lib/image";
import { saveBlobToDevice, shareBlobToDevice } from "../lib/deviceFiles";
import { idForPhoto } from "../lib/photoId";
import { useToast } from "./Toast";
import { Sheet } from "./Sheet";
import { Icon } from "./Icon";

interface Props {
  blob: Blob;
  url: string;
  guide: GuideRecord;
  poiId?: string;
  poiName?: string;
  autoSave: boolean;
  onClose: () => void;
}

function nameFor(guide: GuideRecord, poiName?: string): string {
  return `${safeFileStem(guide.manifest.title)}${poiName ? `-${safeFileStem(poiName)}` : ""}.jpg`;
}

export function CapturePreview({ blob, url, guide, poiId, poiName, autoSave, onClose }: Props) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const savedOnce = useRef(false);
  const toast = useToast();
  const fileName = nameFor(guide, poiName);

  useEffect(() => {
    if (!autoSave || savedOnce.current) return;
    savedOnce.current = true;
    (async () => {
      try {
        const { width, height } = await imageSize(blob);
        await addPhoto({
          id: idForPhoto(),
          guideId: guide.id,
          poiId,
          blob,
          createdAt: new Date().toISOString(),
          width,
          height,
        });
        setSaved(true);
        toast("合影已存入“我的照片”。", "success");
      } catch {
        // Auto-save is best effort; the preview is still usable.
        savedOnce.current = false;
      }
    })();
  }, [autoSave, blob, guide.id, poiId, toast]);

  const saveToGallery = async () => {
    if (saved) {
      toast("这张照片已经在“我的照片”里了。");
      return;
    }
    setBusy(true);
    try {
      const { width, height } = await imageSize(blob);
      await addPhoto({
        id: idForPhoto(),
        guideId: guide.id,
        poiId,
        blob,
        createdAt: new Date().toISOString(),
        width,
        height,
      });
      setSaved(true);
      toast("已存入“我的照片”。", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "保存失败", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    const shared = await shareBlobToDevice(blob, fileName, {
      title: `${guide.manifest.title} 合影`,
      text: "GuideCam 合影",
    });
    if (shared) return;
    await saveBlobToDevice(blob, fileName);
    toast("当前环境不支持照片分享，已改为保存。", "warning");
  };

  return (
    <Sheet
      title="合影预览"
      subtitle={`${guide.manifest.title}${poiName ? ` · ${poiName}` : ""}`}
      size="full"
      onClose={onClose}
      testId="capture-preview"
      footer={
        <div className="capture-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} data-testid="capture-retake">
            <Icon name="camera" size={17} />
            重拍
          </button>
          <button
            type="button"
            className={`btn btn-ghost ${saved ? "is-saved" : ""}`}
            disabled={busy}
            onClick={() => void saveToGallery()}
            data-testid="capture-save-gallery"
          >
            <Icon name={saved ? "check" : "library"} size={17} />
            {saved ? "已在照片里" : "存入照片"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void handleShare()}
            data-testid="capture-share"
          >
            <Icon name="share" size={17} />
            分享
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              try {
                const saved = await saveBlobToDevice(blob, fileName);
                toast(
                  saved === "native"
                    ? `已保存到 Documents/GuideCam/${fileName}。`
                    : "已开始下载；如果系统相册没有显示，请到下载目录查看。",
                  "success",
                );
              } catch (error) {
                toast(error instanceof Error ? error.message : "保存失败", "error");
              }
            }}
            data-testid="capture-download"
          >
            <Icon name="download" size={17} />
            保存图片
          </button>
        </div>
      }
    >
      <div className="capture-preview-body">
        <img src={url} alt="合影预览" className="capture-preview-image" />
        <p className="capture-preview-note">
          成片只包含相机画面与 2D 叠加，不包含顶部/底部控件。图片不会自动上传。
        </p>
      </div>
    </Sheet>
  );
}
