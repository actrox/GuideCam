import { exportGuide, type ExportResult } from "./guide/package";
import { getGuideMedia } from "./guide/storage";
import type { GuideRecord } from "./guide/types";
import { saveBlobToDevice, shareBlobToDevice } from "./deviceFiles";

export async function exportRecordBlob(
  record: GuideRecord,
  fileName?: string,
): Promise<ExportResult> {
  const media = await getGuideMedia(record.id);
  return exportGuide(record, media, { fileName });
}

export async function downloadRecord(
  record: GuideRecord,
): Promise<ExportResult & { saved: "native" | "download" }> {
  const result = await exportRecordBlob(record);
  const saved = await saveBlobToDevice(result.blob, result.fileName);
  return { ...result, saved };
}

export async function shareRecord(record: GuideRecord): Promise<"shared" | "downloaded"> {
  const result = await exportRecordBlob(record);
  const shared = await shareBlobToDevice(result.blob, result.fileName, {
    title: record.manifest.title,
    text: "GuideCam 离线攻略包（.guide）",
  });
  if (shared) return "shared";
  await saveBlobToDevice(result.blob, result.fileName);
  return "downloaded";
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}
