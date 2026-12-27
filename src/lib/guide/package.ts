import JSZip from "jszip";
import {
  anchorsDocSchema,
  parseAnchorsDoc,
  parseManifest,
  parseScene,
  validateStructure,
} from "./schema";
import type {
  AnchorsDoc,
  GuideManifest,
  GuidePackage,
  GuideRecord,
  GuideScene,
  SignatureStatus,
} from "./types";

export const MAX_PACKAGE_BYTES = 100 * 1024 * 1024;
export const MAX_PACKAGE_FILES = 400;
const MAX_SINGLE_IMAGE_BYTES = 20 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set(["json", "jpg", "jpeg", "png", "webp"]);
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
const REQUIRED_DOCS = ["manifest.json", "scene.json", "anchors/anchors.json"] as const;

export class GuideImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GuideImportError";
  }
}

export function extensionOf(path: string): string {
  const name = path.split("/").pop() ?? "";
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : "";
}

/** Reject absolute paths, traversal, backslashes, drive letters and control characters. */
export function isSafePath(path: string): boolean {
  if (!path || path.length > 260) return false;
  if (path.startsWith("/") || path.includes("\\")) return false;
  if (/[\u0000-\u001f\u007f]/.test(path)) return false;
  if (/^[A-Za-z]:/.test(path)) return false;
  const segments = path.split("/");
  return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

function mimeFor(path: string): string {
  const ext = extensionOf(path);
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "application/json";
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    throw new Error("哈希值不是十六进制。");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function sha256Hex(data: Blob | ArrayBuffer | Uint8Array): Promise<string> {
  const buffer =
    data instanceof Blob
      ? await data.arrayBuffer()
      : data instanceof Uint8Array
        ? (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer)
        : data;
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return bytesToHex(new Uint8Array(digest));
}

/** Canonical message covered by the optional author signature. */
export function manifestSignatureMessage(manifest: Omit<GuideManifest, "signature">): string {
  const { format, schemaVersion, id, title, description, author, license, createdAt, preview } =
    manifest;
  const files: Record<string, string> = {};
  for (const key of Object.keys(manifest.files ?? {}).sort()) {
    files[key] = manifest.files![key];
  }
  return JSON.stringify({
    format,
    schemaVersion,
    id,
    title,
    description: description ?? null,
    author,
    license,
    createdAt,
    preview: preview ?? null,
    files,
  });
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value.replace(/\s+/g, ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export async function verifyManifestSignature(manifest: GuideManifest): Promise<SignatureStatus> {
  const sig = manifest.signature;
  if (!sig) return "none";
  if (sig.algorithm !== "ECDSA-P256-SHA256") return "invalid";
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      base64ToBytes(sig.publicKey) as unknown as BufferSource,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const { signature: _drop, ...unsigned } = manifest;
    const message = new TextEncoder().encode(
      manifestSignatureMessage(unsigned as Omit<GuideManifest, "signature">),
    );
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      base64ToBytes(sig.value) as unknown as BufferSource,
      message as unknown as BufferSource,
    );
    return ok ? "valid" : "invalid";
  } catch {
    return "invalid";
  }
}

function checkImageMagic(path: string, bytes: Uint8Array): void {
  const ext = extensionOf(path);
  if (!IMAGE_EXTENSIONS.has(ext)) return;
  if (bytes.length < 12) throw new GuideImportError(`图片文件过小或损坏：${path}`);
  if (bytes.length > MAX_SINGLE_IMAGE_BYTES) {
    throw new GuideImportError(`图片文件过大（>20MB）：${path}`);
  }
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;
  const isWebp =
    String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === "RIFF" &&
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP";
  const ok = ext === "jpg" || ext === "jpeg" ? isJpeg : ext === "png" ? isPng : isWebp;
  if (!ok) {
    throw new GuideImportError(`图片内容与扩展名不符：${path}`);
  }
}

async function decodeImageCheck(path: string, blob: Blob): Promise<void> {
  if (typeof createImageBitmap !== "function") return;
  try {
    const bitmap = await createImageBitmap(blob);
    if (bitmap.width > 8192 || bitmap.height > 8192) {
      bitmap.close?.();
      throw new GuideImportError(`图片尺寸超出上限（8192px）：${path}`);
    }
    bitmap.close?.();
  } catch (error) {
    if (error instanceof GuideImportError) throw error;
    throw new GuideImportError(`图片无法解码：${path}`);
  }
}

export interface ImportOptions {
  sourceName?: string;
  /** Skip strict image decoding in non-browser tests. */
  skipImageDecode?: boolean;
}

export async function importGuide(
  input: ArrayBuffer | Uint8Array | Blob,
  options: ImportOptions = {},
): Promise<GuidePackage> {
  const buffer =
    input instanceof Blob
      ? await input.arrayBuffer()
      : input instanceof Uint8Array
        ? (input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer)
        : input;
  if (buffer.byteLength > MAX_PACKAGE_BYTES) {
    throw new GuideImportError("攻略包超过 100MB 上限。");
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new GuideImportError("无法读取 .guide 文件：它不是有效的 ZIP 压缩包。");
  }

  const entries = Object.values(zip.files);
  if (entries.length > MAX_PACKAGE_FILES) {
    throw new GuideImportError(`攻略包内文件过多（>${MAX_PACKAGE_FILES}）。`);
  }

  const files = new Map<string, Uint8Array>();
  let totalBytes = 0;
  for (const entry of entries) {
    if (entry.dir) continue;
    const path = entry.name;
    if (!isSafePath(path)) {
      throw new GuideImportError(`拒绝不安全的路径：${path}`);
    }
    const ext = extensionOf(path);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new GuideImportError(`不支持的文件类型：${path}（只允许 JSON / JPEG / PNG / WebP）`);
    }
    const bytes = await entry.async("uint8array");
    totalBytes += bytes.length;
    if (totalBytes > MAX_PACKAGE_BYTES) {
      throw new GuideImportError("解压后的攻略包超过 100MB 上限。");
    }
    files.set(path, bytes);
  }

  for (const required of REQUIRED_DOCS) {
    if (!files.has(required)) {
      throw new GuideImportError(`攻略包缺少必需文件：${required}`);
    }
  }

  const decodeJson = (path: string): unknown => {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(files.get(path)!);
      return JSON.parse(text);
    } catch {
      throw new GuideImportError(`JSON 无法解析：${path}`);
    }
  };

  let manifest: GuideManifest;
  let anchorsDoc: AnchorsDoc;
  let scene: GuideScene;
  let warnings: string[] = [];
  try {
    manifest = parseManifest(decodeJson("manifest.json"));
    anchorsDoc = parseAnchorsDoc(decodeJson("anchors/anchors.json"));
    const parsed = parseScene(decodeJson("scene.json"));
    scene = parsed.scene;
    warnings = parsed.warnings;
  } catch (error) {
    if (error instanceof GuideImportError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new GuideImportError(`攻略包结构校验失败：${message}`);
  }

  if (!anchorSchemaIsConsistent(anchorsDoc)) {
    throw new GuideImportError("anchors.json 结构异常。");
  }

  // Media blobs. Required JSON documents are handled separately; other files (including map JSON) stay in `media`.
  const media: Record<string, Blob> = {};
  for (const [path, bytes] of files) {
    if ((REQUIRED_DOCS as readonly string[]).includes(path)) continue;
    const blob = new Blob([bytes as unknown as BlobPart], { type: mimeFor(path) });
    media[path] = blob;
    if (IMAGE_EXTENSIONS.has(extensionOf(path))) {
      checkImageMagic(path, bytes);
    }
  }

  const structureWarnings = validateStructure(manifest, scene, anchorsDoc, Object.keys(media));
  warnings.push(...structureWarnings);

  // Integrity hashes, when present.
  if (manifest.files) {
    for (const [path, expected] of Object.entries(manifest.files)) {
      if (!isSafePath(path)) throw new GuideImportError(`manifest 中的路径不安全：${path}`);
      const bytes = files.get(path);
      if (!bytes) throw new GuideImportError(`manifest 中列出的文件不存在：${path}`);
      if (!expected.startsWith("sha256:")) {
        throw new GuideImportError(`不支持的哈希格式：${path}`);
      }
      const actual = await sha256Hex(bytes);
      if (actual !== expected.slice("sha256:".length).toLowerCase()) {
        throw new GuideImportError(`文件哈希不匹配，攻略包可能被修改：${path}`);
      }
    }
    for (const path of files.keys()) {
      if (path !== "manifest.json" && !(path in manifest.files)) {
        warnings.push(`文件未在 manifest.files 中声明：${path}`);
      }
    }
  }

  if (!options.skipImageDecode) {
    for (const [path, blob] of Object.entries(media)) {
      if (IMAGE_EXTENSIONS.has(extensionOf(path))) await decodeImageCheck(path, blob);
    }
  }

  const signatureStatus = await verifyManifestSignature(manifest);

  return {
    manifest,
    scene,
    anchors: anchorsDoc,
    media,
    sourceName: options.sourceName ?? "",
    signatureStatus,
    warnings,
  };
}

function anchorSchemaIsConsistent(doc: AnchorsDoc): boolean {
  // A defensive second pass: ids must be non-empty and unique (schema already enforces shape).
  const ids = new Set<string>();
  for (const anchor of doc.anchors) {
    if (!anchor.id || ids.has(anchor.id)) return false;
    ids.add(anchor.id);
  }
  return true;
}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  manifest: GuideManifest;
}

export function safeFileStem(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
    .trim()
    .replace(/\s+/g, " ");
  return cleaned.slice(0, 60) || "guidecam";
}

export async function exportGuide(
  record: Pick<GuideRecord, "manifest" | "scene" | "anchors">,
  media: Record<string, Blob>,
  options: { fileName?: string } = {},
): Promise<ExportResult> {
  const zip = new JSZip();
  const manifest: GuideManifest = JSON.parse(JSON.stringify(record.manifest)) as GuideManifest;
  manifest.format = "guide";
  manifest.schemaVersion = 1;
  // Content is being repacked/possibly edited: never keep a stale signature.
  delete manifest.signature;

  if (manifest.preview && !(manifest.preview in media)) {
    delete manifest.preview;
  }

  const files: Record<string, string> = {};
  const sceneBytes = new TextEncoder().encode(JSON.stringify(record.scene, null, 2));
  const anchorsBytes = new TextEncoder().encode(JSON.stringify(record.anchors, null, 2));
  files["scene.json"] = `sha256:${await sha256Hex(sceneBytes)}`;
  files["anchors/anchors.json"] = `sha256:${await sha256Hex(anchorsBytes)}`;
  zip.file("scene.json", sceneBytes);
  zip.file("anchors/anchors.json", anchorsBytes);

  let total = sceneBytes.length + anchorsBytes.length;
  for (const path of Object.keys(media).sort()) {
    if (!isSafePath(path)) throw new GuideImportError(`导出路径不安全：${path}`);
    const ext = extensionOf(path);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new GuideImportError(`导出包含不支持的文件类型：${path}`);
    }
    if ((REQUIRED_DOCS as readonly string[]).includes(path)) continue;
    const blob = media[path];
    const bytes = new Uint8Array(await blob.arrayBuffer());
    total += bytes.length;
    if (total > MAX_PACKAGE_BYTES) {
      throw new GuideImportError("导出包超过 100MB 上限，请压缩或删除部分图片。");
    }
    files[path] = `sha256:${await sha256Hex(bytes)}`;
    zip.file(path, bytes);
  }

  manifest.files = files;
  const manifestText = JSON.stringify(manifest, null, 2);
  total += manifestText.length;
  if (total > MAX_PACKAGE_BYTES) {
    throw new GuideImportError("导出包超过 100MB 上限，请压缩或删除部分图片。");
  }
  zip.file("manifest.json", manifestText);

  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    mimeType: "application/zip",
  });
  return {
    blob,
    fileName: `${safeFileStem(options.fileName ?? manifest.title)}.guide`,
    manifest,
  };
}

/** Convenience for tests and the importer: all bytes as a map. */
export async function readGuideMedia(
  pkg: GuidePackage,
): Promise<Record<string, Blob>> {
  return { ...pkg.media };
}
