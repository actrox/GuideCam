import Dexie, { type Table } from "dexie";
import type { GuidePackage, GuideRecord } from "./types";

export interface MediaRecord {
  key: string;
  guideId: string;
  path: string;
  blob: Blob;
  size: number;
  mime: string;
}

export interface PhotoRecord {
  id: string;
  guideId?: string;
  poiId?: string;
  blob: Blob;
  createdAt: string;
  width: number;
  height: number;
}

class GuideCamDB extends Dexie {
  guides!: Table<GuideRecord, string>;
  media!: Table<MediaRecord, string>;
  photos!: Table<PhotoRecord, string>;

  constructor() {
    super("guidecam");
    this.version(1).stores({
      guides: "id, updatedAt, createdAt",
      media: "key, guideId, path",
      photos: "id, createdAt, guideId, poiId",
    });
  }
}

export const db = new GuideCamDB();

export class GuideExistsError extends Error {
  constructor(public guideId: string) {
    super("本地已经存在同一 id 的攻略。");
    this.name = "GuideExistsError";
  }
}

function mediaKey(guideId: string, path: string): string {
  return `${guideId}\u0000${path}`;
}

export async function listGuides(): Promise<GuideRecord[]> {
  return db.guides.orderBy("updatedAt").reverse().toArray();
}

export async function getGuideRecord(id: string): Promise<GuideRecord | undefined> {
  return db.guides.get(id);
}

export async function getGuideMedia(guideId: string): Promise<Record<string, Blob>> {
  const rows = await db.media.where("guideId").equals(guideId).toArray();
  const out: Record<string, Blob> = {};
  for (const row of rows) out[row.path] = row.blob;
  return out;
}

export async function getMediaBlob(guideId: string, path: string): Promise<Blob | undefined> {
  const row = await db.media.get(mediaKey(guideId, path));
  return row?.blob;
}

export async function getPreviewBlob(guideId: string): Promise<Blob | undefined> {
  const record = await db.guides.get(guideId);
  if (!record) return undefined;
  const previewPath = record.manifest.preview;
  if (previewPath) {
    const blob = await getMediaBlob(guideId, previewPath);
    if (blob) return blob;
  }
  // Fallback: first reference image in the package.
  for (const anchor of record.anchors.anchors) {
    if (anchor.type === "image") {
      const blob = await getMediaBlob(guideId, anchor.referenceMedia);
      if (blob) return blob;
    }
  }
  return undefined;
}

/**
 * Insert or update a guide and optionally its media. Media that is no longer in
 * the DB after this call is removed when `replaceMedia` is true.
 */
export async function saveGuide(
  record: GuideRecord,
  media: Record<string, Blob> | undefined,
  options: { replaceMedia?: boolean } = {},
): Promise<GuideRecord> {
  return db.transaction("rw", db.guides, db.media, async () => {
    if (media) {
      const existingKeys = new Set(
        (await db.media.where("guideId").equals(record.id).toArray()).map((row) => row.key),
      );
      if (options.replaceMedia) {
        await db.media.where("guideId").equals(record.id).delete();
      }
      for (const [path, blob] of Object.entries(media)) {
        const key = mediaKey(record.id, path);
        existingKeys.add(key);
        await db.media.put({
          key,
          guideId: record.id,
          path,
          blob,
          size: blob.size,
          mime: blob.type || "application/octet-stream",
        });
      }
      if (!options.replaceMedia) {
        // Keep existing media; nothing to delete.
      }
    }
    const rows = await db.media.where("guideId").equals(record.id).toArray();
    const mediaBytes = rows.reduce((sum, row) => sum + row.size, 0);
    const updated: GuideRecord = {
      ...record,
      mediaBytes,
      fileCount: rows.length + 3,
      updatedAt: new Date().toISOString(),
    };
    await db.guides.put(updated);
    return updated;
  });
}

export async function importPackageToDb(
  pkg: GuidePackage,
  options: { overwrite?: boolean } = {},
): Promise<GuideRecord> {
  const existing = await db.guides.get(pkg.manifest.id);
  if (existing && !options.overwrite) throw new GuideExistsError(pkg.manifest.id);
  const now = new Date().toISOString();
  const record: GuideRecord = {
    id: pkg.manifest.id,
    manifest: pkg.manifest,
    scene: pkg.scene,
    anchors: pkg.anchors,
    sourceName: pkg.sourceName,
    importedAt: now,
    updatedAt: now,
    mediaBytes: 0,
    fileCount: 0,
    signatureStatus: pkg.signatureStatus,
  };
  return saveGuide(record, pkg.media, { replaceMedia: true });
}

export async function deleteGuide(id: string): Promise<void> {
  await db.transaction("rw", db.guides, db.media, async () => {
    await db.media.where("guideId").equals(id).delete();
    await db.guides.delete(id);
  });
}

export async function deleteMediaBlob(guideId: string, path: string): Promise<void> {
  await db.media.delete(mediaKey(guideId, path));
}

export async function addPhoto(photo: PhotoRecord): Promise<void> {
  await db.photos.put(photo);
}

export async function listPhotos(): Promise<PhotoRecord[]> {
  return db.photos.orderBy("createdAt").reverse().toArray();
}

export async function deletePhoto(id: string): Promise<void> {
  await db.photos.delete(id);
}

export async function clearAllData(): Promise<void> {
  await db.transaction("rw", db.guides, db.media, db.photos, async () => {
    await db.guides.clear();
    await db.media.clear();
    await db.photos.clear();
  });
}

export async function storageUsage(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) return null;
  try {
    const estimate = await navigator.storage.estimate();
    return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 };
  } catch {
    return null;
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
