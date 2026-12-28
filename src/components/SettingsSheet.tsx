import { useEffect, useState } from "react";
import type { Settings } from "../lib/settings";
import {
  clearAllData,
  requestPersistentStorage,
  storageUsage,
} from "../lib/guide/storage";
import { saveActiveGuide } from "../lib/settings";
import { formatBytes } from "../lib/guideActions";
import { useToast } from "./Toast";
import { useConfirm } from "./ConfirmProvider";
import { Sheet } from "./Sheet";
import { Icon } from "./Icon";

interface Props {
  settings: Settings;
  onChange: (next: Settings) => void;
  onCleared: () => void;
  onClose: () => void;
}

export function SettingsSheet({ settings, onChange, onCleared, onClose }: Props) {
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const toast = useToast();
  const confirm = useConfirm();

  useEffect(() => {
    void storageUsage().then(setUsage);
    if (navigator.storage?.persisted) {
      navigator.storage
        .persisted()
        .then(setPersisted)
        .catch(() => setPersisted(null));
    }
  }, []);

  return (
    <Sheet
      title="设置"
      subtitle="没有账号、没有遥测、没有服务器；所有数据留在这台设备。"
      size="tall"
      onClose={onClose}
      testId="settings-sheet"
    >
      <div className="settings-list">
        <section className="settings-section">
          <h3>相机与对齐</h3>
          <label className="settings-row">
            <span>
              <strong>连续识别二维码</strong>
              <small>对齐后继续跟踪 QR；更准确，但会略耗电。</small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={settings.liveQr}
              data-testid="setting-live-qr"
              onChange={(event) => onChange({ ...settings, liveQr: event.target.checked })}
            />
          </label>
          <label className="settings-row">
            <span>
              <strong>前置镜头镜像</strong>
              <small>自拍预览和成片保持一致（镜像显示）。</small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={settings.mirrorSelfie}
              data-testid="setting-mirror"
              onChange={(event) => onChange({ ...settings, mirrorSelfie: event.target.checked })}
            />
          </label>
          <label className="settings-row column">
            <span>
              <strong>叠加不透明度 {Math.round(settings.overlayOpacity * 100)}%</strong>
              <small>只影响预览和合影里的叠加层，不改变保存的内容。</small>
            </span>
            <input
              type="range"
              min={0.15}
              max={1}
              step={0.05}
              value={settings.overlayOpacity}
              onChange={(event) =>
                onChange({ ...settings, overlayOpacity: Number(event.target.value) })
              }
              data-testid="setting-overlay-opacity"
            />
          </label>
        </section>

        <section className="settings-section">
          <h3>照片</h3>
          <label className="settings-row">
            <span>
              <strong>拍完自动存入“我的照片”</strong>
              <small>只存在浏览器本地；不会上传或自动同步到相册。</small>
            </span>
            <input
              type="checkbox"
              className="switch"
              checked={settings.saveToGallery}
              data-testid="setting-auto-save"
              onChange={(event) => onChange({ ...settings, saveToGallery: event.target.checked })}
            />
          </label>
        </section>

        <section className="settings-section">
          <h3>本机存储</h3>
          <div className="storage-card">
            <div>
              <strong>已用空间</strong>
              <span>{usage ? `${formatBytes(usage.usage)} / ${formatBytes(usage.quota)}` : "无法读取"}</span>
            </div>
            <div className="storage-bar" aria-hidden="true">
              <span
                style={{
                  width: usage && usage.quota > 0 ? `${Math.min(100, (usage.usage / usage.quota) * 100)}%` : "0%",
                }}
              />
            </div>
            <p>
              攻略包、媒体和合影都保存在 IndexedDB。清理浏览器站点数据会删除它们；请把 .guide 导出到文件作为备份。
            </p>
            {persisted !== null && (
              <p className="persist-state">
                <Icon name={persisted ? "check" : "warning"} size={14} />
                {persisted ? "浏览器已允许持久保存" : "浏览器可能自动清理本机数据"}
              </p>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                const ok = await requestPersistentStorage();
                setPersisted(ok);
                toast(ok ? "已请求持久保存。" : "浏览器没有授予持久保存；建议定期导出备份。", ok ? "success" : "warning");
              }}
            >
              <Icon name="lock" size={15} />
              请求持久保存
            </button>
          </div>
        </section>

        <section className="settings-section">
          <h3>隐私与边界</h3>
          <ul className="settings-notes">
            <li>不联网调用接口；攻略、媒体、定位、照片只存本机。</li>
            <li>相机画面只在本地合成照片，不录像、不上传。</li>
            <li>二维码只解析本地 payload，不打开 URL。</li>
            <li>这是 2D 相似变换叠加，不是 AR 空间锁定；移动后需要重新对齐。</li>
            <li>导出前请检查人脸、车牌、门牌、联系方式等隐私信息。</li>
          </ul>
        </section>

        <section className="settings-section danger-zone">
          <h3>清除本机数据</h3>
          <p>删除所有攻略、媒体与“我的照片”。此操作不可撤销；建议先导出 .guide。</p>
          <button
            type="button"
            className="btn btn-danger-ghost"
            onClick={async () => {
              const ok = await confirm({
                title: "清除全部本机数据？",
                message: "所有攻略、媒体和照片都会从这台设备删除，且无法恢复。",
                confirmLabel: "全部清除",
                danger: true,
              });
              if (!ok) return;
              await clearAllData();
              saveActiveGuide(null);
              toast("本机数据已清除。", "success");
              onCleared();
              onClose();
            }}
          >
            <Icon name="trash" size={16} />
            清除全部
          </button>
        </section>

        <p className="settings-version">GuideCam 0.2.0 · 本地优先的相机攻略</p>
      </div>
    </Sheet>
  );
}

