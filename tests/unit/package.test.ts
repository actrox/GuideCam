import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  GuideImportError,
  exportGuide,
  importGuide,
  isSafePath,
  manifestSignatureMessage,
  sha256Hex,
  verifyManifestSignature,
} from "../../src/lib/guide/package";
import type { Anchor, AnchorsDoc, GuideManifest, GuideScene } from "../../src/lib/guide/types";

// 1x1 transparent PNG.
const PNG_BYTES = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (char) => char.charCodeAt(0),
);

function baseGuide() {
  const manifest: GuideManifest = {
    format: "guide",
    schemaVersion: 1,
    id: "guide_test",
    title: "测试攻略",
    description: "unit test",
    author: { name: "测试作者" },
    license: "CC0",
    createdAt: "2026-12-25T00:00:00.000Z",
    preview: "media/ref.png",
  };
  const anchors: AnchorsDoc = {
    schemaVersion: 1,
    anchors: [
      {
        id: "anchor_img_1",
        poiId: "poi_1",
        type: "image",
        referenceMedia: "media/ref.png",
        referenceWidth: 800,
        referenceHeight: 600,
      },
    ],
  };
  const scene: GuideScene = {
    schemaVersion: 1,
    guideId: manifest.id,
    pois: [
      {
        id: "poi_1",
        name: "入口",
        gps: { lat: 31.2304, lng: 121.4737, radiusM: 60 },
        anchorIds: ["anchor_img_1"],
        order: 1,
      },
    ],
    annotations: [
      {
        id: "ann_1",
        anchorId: "anchor_img_1",
        kind: "stroke",
        space: "planar",
        points: [
          [0.1, 0.1],
          [0.2, 0.2],
        ],
        color: "#ffbf5b",
        width: 0.01,
      },
    ],
  };
  return { manifest, anchors, scene };
}

async function buildZip(opts: {
  manifest?: GuideManifest;
  anchors?: AnchorsDoc;
  scene?: GuideScene;
  extra?: Record<string, string | Uint8Array>;
} = {}): Promise<Uint8Array> {
  const base = baseGuide();
  const manifest = opts.manifest ?? base.manifest;
  const anchors = opts.anchors ?? base.anchors;
  const scene = opts.scene ?? base.scene;
  const zip = new JSZip();
  zip.file("manifest.json", JSON.stringify(manifest));
  zip.file("scene.json", JSON.stringify(scene));
  zip.file("anchors/anchors.json", JSON.stringify(anchors));
  zip.file("media/ref.png", PNG_BYTES);
  for (const [path, value] of Object.entries(opts.extra ?? {})) {
    zip.file(path, value);
  }
  return zip.generateAsync({ type: "uint8array" });
}


function patchZipEntryName(bytes: Uint8Array, from: string, to: string): Uint8Array {
  expect(from.length).toBe(to.length);
  const decoder = new TextDecoder("latin1");
  const encoder = new TextEncoder();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("EOCD not found");
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  let p = cdOffset;
  while (p < cdOffset + cdSize) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const name = decoder.decode(bytes.slice(p + 46, p + 46 + nameLen));
    if (name === from) {
      bytes.set(encoder.encode(to), p + 46);
      const localOffset = view.getUint32(p + 42, true);
      if (decoder.decode(bytes.slice(localOffset, localOffset + 4)) === "PK\u0003\u0004") {
        const localNameLen = view.getUint16(localOffset + 26, true);
        const localName = decoder.decode(
          bytes.slice(localOffset + 30, localOffset + 30 + localNameLen),
        );
        if (localName === from) bytes.set(encoder.encode(to), localOffset + 30);
      }
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return bytes;
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

describe(".guide package import", () => {
  it("imports a valid package and returns typed documents + media", async () => {
    const pkg = await importGuide(await buildZip(), { sourceName: "test.guide" });
    expect(pkg.manifest.id).toBe("guide_test");
    expect(pkg.scene.pois).toHaveLength(1);
    expect(pkg.anchors.anchors).toHaveLength(1);
    expect(pkg.media["media/ref.png"]).toBeInstanceOf(Blob);
    expect(pkg.signatureStatus).toBe("none");
    expect(pkg.sourceName).toBe("test.guide");
  });

  it("rejects a corrupt zip", async () => {
    await expect(importGuide(new TextEncoder().encode("not a zip"))).rejects.toThrow(GuideImportError);
  });

  it("rejects missing required documents", async () => {
    const zip = new JSZip();
    zip.file("manifest.json", "{}");
    const bytes = await zip.generateAsync({ type: "uint8array" });
    await expect(importGuide(bytes)).rejects.toThrow(/缺少必需文件/);
  });

  it("rejects disallowed file types such as SVG/HTML/JS", async () => {
    const zip = await buildZip({ extra: { "media/x.svg": "<svg></svg>" } });
    await expect(importGuide(zip)).rejects.toThrow(/不支持的文件类型/);
    expect(isSafePath("media/ref.png")).toBe(true);
    expect(isSafePath("../evil.png")).toBe(false);
    expect(isSafePath("/abs.png")).toBe(false);
    expect(isSafePath("a/./b.png")).toBe(false);
    expect(isSafePath("a\\b.png")).toBe(false);
  });

  it("rejects unsafe paths embedded in the ZIP central directory", async () => {
    const original = await buildZip();
    // Replace the same-length safe path in the local header and central directory
    // without touching JSON payloads or compressed data.
    const patchedBytes = patchZipEntryName(original.slice(), "media/ref.png", "../xx/ref.png");
    const result = await importGuide(patchedBytes).then(
      () => ({ rejected: false }),
      (error: unknown) => ({ rejected: true, message: String(error) }),
    );
    expect(result.rejected).toBe(true);
    if ("message" in result) {
      expect(result.message).not.toMatch(/不是有效的 ZIP/);
      expect(result.message).toMatch(/路径|参照图不存在|锚点|哈希|缺少/);
    }
  });

  it("rejects a missing referenced media file", async () => {
    const base = baseGuide();
    const anchors: AnchorsDoc = {
      schemaVersion: 1,
      anchors: [{ ...(base.anchors.anchors[0] as Extract<Anchor, { type: "image" }>), referenceMedia: "media/missing.png" }],
    };
    await expect(importGuide(await buildZip({ anchors }))).rejects.toThrow(/参照图不存在/);
  });

  it("skips unknown annotation kinds instead of crashing", async () => {
    const base = baseGuide();
    const scene: GuideScene = {
      ...base.scene,
      annotations: [
        ...base.scene.annotations,
        {
          id: "ann_future",
          anchorId: "anchor_img_1",
          kind: "sticker3d",
        } as unknown as GuideScene["annotations"][number],
      ],
    };
    const pkg = await importGuide(await buildZip({ scene }));
    expect(pkg.scene.annotations).toHaveLength(1);
    expect(pkg.warnings.join("\n")).toMatch(/未知类型/);
  });

  it("rejects a scene whose guideId disagrees with the manifest", async () => {
    const base = baseGuide();
    const scene: GuideScene = { ...base.scene, guideId: "other" };
    await expect(importGuide(await buildZip({ scene }))).rejects.toThrow(/guideId/);
  });

  it("rejects a QR anchor with another guide's payload", async () => {
    const base = baseGuide();
    const anchors: AnchorsDoc = {
      schemaVersion: 1,
      anchors: [
        ...base.anchors.anchors,
        {
          id: "anchor_qr_1",
          poiId: "poi_1",
          type: "qr",
          qrPayload: "guide:another:anchor:anchor_qr_1",
          qrImage: "media/ref.png",
        },
      ],
    };
    const scene: GuideScene = {
      ...base.scene,
      pois: [{ ...base.scene.pois[0], anchorIds: ["anchor_img_1", "anchor_qr_1"] }],
    };
    await expect(importGuide(await buildZip({ anchors, scene }))).rejects.toThrow(/二维码内容/);
  });

  it("verifies file hashes when manifest.files is present", async () => {
    const base = baseGuide();
    const sceneBytes = new TextEncoder().encode(JSON.stringify(base.scene));
    const anchorsBytes = new TextEncoder().encode(JSON.stringify(base.anchors));
    const manifest: GuideManifest = {
      ...base.manifest,
      files: {
        "scene.json": `sha256:${await sha256Hex(sceneBytes)}`,
        "anchors/anchors.json": `sha256:${await sha256Hex(anchorsBytes)}`,
        "media/ref.png": `sha256:${await sha256Hex(PNG_BYTES)}`,
      },
    };
    const ok = await importGuide(await buildZip({ manifest }));
    expect(ok.signatureStatus).toBe("none");

    const badManifest: GuideManifest = {
      ...manifest,
      files: { ...manifest.files, "media/ref.png": `sha256:${"0".repeat(64)}` },
    };
    await expect(importGuide(await buildZip({ manifest: badManifest }))).rejects.toThrow(/哈希不匹配/);
  });
});

describe("signatures and export", () => {
  it("verifies an ECDSA P-256 signature and flags tampering", async () => {
    const base = baseGuide();
    const files = {
      "scene.json": `sha256:${await sha256Hex(new TextEncoder().encode(JSON.stringify(base.scene)))}`,
      "anchors/anchors.json": `sha256:${await sha256Hex(new TextEncoder().encode(JSON.stringify(base.anchors)))}`,
      "media/ref.png": `sha256:${await sha256Hex(PNG_BYTES)}`,
    };
    const unsigned: Omit<GuideManifest, "signature"> = { ...base.manifest, files };
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const publicKey = new Uint8Array(await crypto.subtle.exportKey("spki", keyPair.publicKey));
    const signature = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        keyPair.privateKey,
        new TextEncoder().encode(manifestSignatureMessage(unsigned)),
      ),
    );
    const manifest: GuideManifest = {
      ...unsigned,
      signature: {
        algorithm: "ECDSA-P256-SHA256",
        keyId: "test",
        publicKey: toBase64(publicKey),
        value: toBase64(signature),
      },
    };
    const pkg = await importGuide(await buildZip({ manifest }));
    expect(pkg.signatureStatus).toBe("valid");
    expect(await verifyManifestSignature(manifest)).toBe("valid");

    const tampered: GuideManifest = { ...manifest, title: "被改过的标题" };
    expect(await verifyManifestSignature(tampered)).toBe("invalid");
    const tamperedPkg = await importGuide(await buildZip({ manifest: tampered }));
    expect(tamperedPkg.signatureStatus).toBe("invalid");
  });

  it("exports a repacked guide, recomputes hashes and drops stale signatures", async () => {
    const base = baseGuide();
    const pkg = await importGuide(await buildZip());
    const exported = await exportGuide(
      { manifest: pkg.manifest, scene: pkg.scene, anchors: pkg.anchors },
      pkg.media,
    );
    expect(exported.fileName).toBe("测试攻略.guide");
    expect(exported.manifest.signature).toBeUndefined();
    expect(exported.manifest.files?.["scene.json"]).toMatch(/^sha256:[0-9a-f]{64}$/);
    const roundTrip = await importGuide(await exported.blob.arrayBuffer(), {
      sourceName: exported.fileName,
    });
    expect(roundTrip.manifest.title).toBe("测试攻略");
    expect(roundTrip.scene.annotations).toHaveLength(1);
    expect(roundTrip.media["media/ref.png"]).toBeInstanceOf(Blob);
  });

  it("keeps non-whitelisted export media out", async () => {
    const pkg = await importGuide(await buildZip());
    await expect(
      exportGuide({ manifest: pkg.manifest, scene: pkg.scene, anchors: pkg.anchors }, {
        ...pkg.media,
        "media/evil.svg": new Blob(["<svg/>"], { type: "image/svg+xml" }),
      }),
    ).rejects.toThrow(/不支持的文件类型/);
  });
});
