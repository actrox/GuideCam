import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { deletePhoto, listPhotos, type PhotoRecord } from "../lib/guide/storage";
import { saveBlobToDevice, shareBlobToDevice } from "../lib/deviceFiles";
import { useToast } from "./Toast";
import { useConfirm } from "./ConfirmProvider";
import { Sheet } from "./Sheet";
import { Icon } from "./Icon";

function PhotoThumb({ photo }: { photo: PhotoRecord }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(photo.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [photo.blob]);
  if (!url) return <div className="photo-thumb placeholder" />;
  return <img className="photo-thumb" src={url} alt="已保存的合影" loading="lazy" />;
}

export function PhotosSheet({ onClose }: { onClose: () => void }) {
  const photos = useLiveQuery(() => listPhotos(), []) ?? [];
  const toast = useToast();
  const confirm = useConfirm();

  const handleShare = async (photo: PhotoRecord) => {
    const name = `guidecam-${photo.id}.jpg`;
    const shared = await shareBlobToDevice(photo.blob, name, {
      title: "GuideCam 合影",
      text: "GuideCam 合影",
    });
    if (shared) return;
    await saveBlobToDevice(photo.blob, name);
    toast("当前环境不支持照片分享，已改为保存。", "warning");
  };

  return (
    <Sheet
      title="我的照片"
      subtitle="存在这台设备上的合影；导出/分享由你触发，不会上传。"
      size="tall"
      onClose={onClose}
      testId="photos-sheet"
    >
      {photos.length === 0 ? (
        <div className="photos-empty">
          <Icon name="gallery" size={30} />
          <p>还没有保存的合影。</p>
          <span>拍完照后点“存入照片”，或者到设置里打开“拍完自动存入照片”。</span>
        </div>
      ) : (
        <div className="photo-grid">
          {photos.map((photo) => (
            <article className="photo-card" key={photo.id}>
              <PhotoThumb photo={photo} />
              <div className="photo-card-meta">
                <span>{new Date(photo.createdAt).toLocaleString("zh-CN", { hour12: false })}</span>
                <div className="photo-card-actions">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="下载照片"
                    onClick={() =>
                      void saveBlobToDevice(photo.blob, `guidecam-${photo.id}.jpg`).then(
                        (saved) =>
                          toast(
                            saved === "native"
                              ? "已保存到 Documents/GuideCam。"
                              : "已开始下载照片。",
                            "success",
                          ),
                        (error: unknown) =>
                          toast(error instanceof Error ? error.message : "保存失败", "error"),
                      )
                    }
                  >
                    <Icon name="download" size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="分享照片"
                    onClick={() => void handleShare(photo)}
                  >
                    <Icon name="share" size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-button danger"
                    aria-label="删除照片"
                    onClick={async () => {
                      const ok = await confirm({
                        title: "删除这张照片？",
                        message: "照片会从本机的“我的照片”里删除；如果已下载到相册或文件，则不受影响。",
                        confirmLabel: "删除",
                        danger: true,
                      });
                      if (ok) await deletePhoto(photo.id);
                    }}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </Sheet>
  );
}
