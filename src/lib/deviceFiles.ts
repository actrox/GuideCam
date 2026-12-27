import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { blobToDataUrl, downloadBlob } from "./image";

function dataUrlPayload(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

function safeName(fileName: string): string {
  return fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
}

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Save a blob. In the browser this triggers a normal file download; in the
 * Capacitor Android shell it writes to Documents/GuideCam so blob downloads do
 * not depend on WebView download support.
 */
export async function saveBlobToDevice(
  blob: Blob,
  fileName: string,
): Promise<"native" | "download"> {
  if (!isNativeApp()) {
    downloadBlob(blob, fileName);
    return "download";
  }
  const data = dataUrlPayload(await blobToDataUrl(blob));
  await Filesystem.writeFile({
    path: `GuideCam/${safeName(fileName)}`,
    data,
    directory: Directory.Documents,
    recursive: true,
  });
  return "native";
}

/**
 * Share a blob through the system share sheet. Returns false when sharing is
 * unavailable, so callers can fall back to saving.
 */
export async function shareBlobToDevice(
  blob: Blob,
  fileName: string,
  options: { title?: string; text?: string } = {},
): Promise<boolean> {
  const name = safeName(fileName);
  if (isNativeApp()) {
    const data = dataUrlPayload(await blobToDataUrl(blob));
    const written = await Filesystem.writeFile({
      path: `GuideCam/${name}`,
      data,
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({
      title: options.title,
      text: options.text,
      dialogTitle: options.title,
      files: [written.uri],
    });
    return true;
  }

  const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
  };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: options.title, text: options.text });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return true;
      return false;
    }
  }
  return false;
}
