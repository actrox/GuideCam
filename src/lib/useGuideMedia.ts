import { useEffect, useMemo, useState } from "react";
import { getGuideMedia } from "./guide/storage";
import { extensionOf } from "./guide/package";

export interface GuideMediaState {
  urls: Record<string, string>;
  images: Record<string, HTMLImageElement>;
  totalBytes: number;
  loading: boolean;
}

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);

/** Load every media blob of one guide once, creating object URLs and decoded images for overlay drawing. */
export function useGuideMedia(guideId: string | null): GuideMediaState {
  const [state, setState] = useState<GuideMediaState>({
    urls: {},
    images: {},
    totalBytes: 0,
    loading: false,
  });

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];
    setState({ urls: {}, images: {}, totalBytes: 0, loading: Boolean(guideId) });
    if (!guideId) return;

    (async () => {
      try {
        const blobs = await getGuideMedia(guideId);
        if (cancelled) return;
        const urls: Record<string, string> = {};
        const images: Record<string, HTMLImageElement> = {};
        let totalBytes = 0;
        const imageLoads: Promise<void>[] = [];
        for (const [path, blob] of Object.entries(blobs)) {
          totalBytes += blob.size;
          const url = URL.createObjectURL(blob);
          createdUrls.push(url);
          urls[path] = url;
          if (IMAGE_EXTENSIONS.has(extensionOf(path))) {
            imageLoads.push(
              new Promise<void>((resolve) => {
                const img = new Image();
                img.onload = () => {
                  images[path] = img;
                  resolve();
                };
                img.onerror = () => resolve();
                img.src = url;
              }),
            );
          }
        }
        await Promise.all(imageLoads);
        if (cancelled) return;
        setState({ urls, images, totalBytes, loading: false });
      } catch {
        if (!cancelled) setState({ urls: {}, images: {}, totalBytes: 0, loading: false });
      }
    })();

    return () => {
      cancelled = true;
      // Object URLs created above are revoked once the guide changes or the app unmounts.
      for (const url of createdUrls) URL.revokeObjectURL(url);
    };
  }, [guideId]);

  return state;
}

/** Small helper for standalone previews (library cards). */
export function useObjectUrl(blob: Blob | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

export function useObjectUrls(blobs: Record<string, Blob>): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const entries = Object.entries(blobs);
    if (!entries.length) {
      setUrls({});
      return;
    }
    const next: Record<string, string> = {};
    for (const [key, blob] of entries) next[key] = URL.createObjectURL(blob);
    setUrls(next);
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url);
    };
  }, [blobs]);
  return urls;
}

export function useMemoMedia() {
  return useMemo;
}
