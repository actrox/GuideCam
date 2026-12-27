import { afterEach, describe, expect, it } from "vitest";
import {
  GuideExistsError,
  clearAllData,
  db,
  deleteGuide,
  getGuideMedia,
  getMediaBlob,
  getPreviewBlob,
  importPackageToDb,
  listGuides,
  saveGuide,
} from "../../src/lib/guide/storage";
import type { GuidePackage, GuideRecord } from "../../src/lib/guide/types";

function makePackage(id = "guide_store"): GuidePackage {
  return {
    manifest: {
      format: "guide",
      schemaVersion: 1,
      id,
      title: "存储测试",
      author: { name: "test" },
      license: "CC0",
      createdAt: "2026-12-25T00:00:00.000Z",
      preview: "media/ref.png",
    },
    scene: {
      schemaVersion: 1,
      guideId: id,
      pois: [{ id: "poi", name: "P", anchorIds: ["anchor"], order: 1 }],
      annotations: [],
    },
    anchors: {
      schemaVersion: 1,
      anchors: [
        {
          id: "anchor",
          poiId: "poi",
          type: "image",
          referenceMedia: "media/ref.png",
          referenceWidth: 100,
          referenceHeight: 100,
        },
      ],
    },
    media: { "media/ref.png": new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }) },
    sourceName: "test.guide",
    signatureStatus: "none",
    warnings: [],
  };
}

afterEach(async () => {
  await clearAllData();
});

describe("IndexedDB storage", () => {
  it("imports a guide, stores media and reads it back", async () => {
    const pkg = makePackage();
    const record = await importPackageToDb(pkg);
    expect(record.id).toBe("guide_store");
    expect(record.fileCount).toBe(4);
    expect(record.mediaBytes).toBe(3);
    expect(record.updatedAt).toBeTruthy();
    const guides = await listGuides();
    expect(guides.map((g) => g.id)).toEqual(["guide_store"]);
    const blob = await getMediaBlob("guide_store", "media/ref.png");
    expect(blob?.size).toBe(3);
    const media = await getGuideMedia("guide_store");
    expect(Object.keys(media)).toEqual(["media/ref.png"]);
    const preview = await getPreviewBlob("guide_store");
    expect(preview?.size).toBe(3);
  });

  it("requires explicit overwrite for an existing guide id", async () => {
    await importPackageToDb(makePackage());
    await expect(importPackageToDb(makePackage())).rejects.toBeInstanceOf(GuideExistsError);
    const changed = makePackage();
    changed.manifest.title = "覆盖后";
    const overwritten = await importPackageToDb(changed, { overwrite: true });
    expect(overwritten.manifest.title).toBe("覆盖后");
    expect(await listGuides()).toHaveLength(1);
  });

  it("updates media bookkeeping and deletes guides transactionally", async () => {
    const pkg = makePackage();
    const record = await importPackageToDb(pkg);
    const extra = new Blob([new Uint8Array(10)], { type: "image/png" });
    const saved = await saveGuide(record, { "media/extra.png": extra });
    expect(saved.mediaBytes).toBe(13);
    expect(saved.fileCount).toBe(5);
    await deleteGuide("guide_store");
    expect((await listGuides()).length).toBe(0);
    expect(await db.media.where("guideId").equals("guide_store").count()).toBe(0);
  });

  it("keeps guide records usable for export", async () => {
    const record: GuideRecord = await importPackageToDb(makePackage());
    expect(record.scene.guideId).toBe(record.manifest.id);
    expect(record.anchors.anchors[0].id).toBe("anchor");
    expect(record.sourceName).toBe("test.guide");
    expect(record.signatureStatus).toBe("none");
  });
});
