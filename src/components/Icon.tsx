import type { SVGProps } from "react";

export type IconName =
  | "camera"
  | "library"
  | "align"
  | "shutter"
  | "switch"
  | "gallery"
  | "settings"
  | "plus"
  | "edit"
  | "trash"
  | "download"
  | "share"
  | "close"
  | "location"
  | "scan"
  | "chevronRight"
  | "arrowLeft"
  | "undo"
  | "redo"
  | "pen"
  | "arrow"
  | "text"
  | "image"
  | "eye"
  | "eyeOff"
  | "check"
  | "warning"
  | "qr"
  | "layers"
  | "move"
  | "up"
  | "down"
  | "refresh"
  | "lock";

const PATHS: Record<IconName, string> = {
  camera:
    "M4 8h3l1.5-2h7L17 8h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Zm8 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  library: "M4 4h6v7H4V4Zm10 0h6v4h-6V4ZM4 15h6v5H4v-5Zm10 2h6v3h-6v-3Z",
  align: "M12 3v4m0 10v4M3 12h4m10 0h4M6.5 6.5l2.8 2.8m5.4 5.4 2.8 2.8m0-11-2.8 2.8m-5.4 5.4-2.8 2.8",
  shutter: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z",
  switch: "M4 8h13l-3-3m6 11H7l3 3",
  gallery: "M4 5h16v14H4V5Zm2 10 4-4 3 3 2-2 3 3M8 9h.01",
  settings:
    "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-2.8.1-1.4-.1-1.4 2-1.5-1.9-3.3-2.4 1a7 7 0 0 0-2.4-1.4L14.4 2h-4.8l-.3 2.7a7 7 0 0 0-2.4 1.4l-2.4-1L2.6 8.4l2 1.5a7.3 7.3 0 0 0 0 2.8l-2 1.5 1.9 3.3 2.4-1a7 7 0 0 0 2.4 1.4l.3 2.7h4.8l.3-2.7a7 7 0 0 0 2.4-1.4l2.4 1 1.9-3.3-2-1.5Z",
  plus: "M12 5v14M5 12h14",
  edit: "M4 20h4L19 9l-4-4L4 16v4Zm10-14 4 4",
  trash: "M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6m4-6v6",
  download: "M12 3v12m0 0 4-4m-4 4-4-4M4 21h16",
  share: "M12 16V4m0 0 4 4m-4-4L8 8M5 14v6h14v-6",
  close: "M6 6l12 12M18 6 6 18",
  location: "M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  scan: "M4 8V4h4M20 8V4h-4M4 16v4h4m12-4v4h-4M7 12h10",
  chevronRight: "M9 5l7 7-7 7",
  arrowLeft: "M20 12H4m0 0 6-6m-6 6 6 6",
  undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-2",
  redo: "m15 14 5-5-5-5m5 5H10a6 6 0 0 0 0 12h2",
  pen: "M3 21l4-1L19 8l-3-3L4 17l-1 4ZM14 7l3 3",
  arrow: "M5 19 19 5m0 0h-9m9 0v9",
  text: "M5 6h14M12 6v14M8 20h8",
  image: "M4 5h16v14H4V5Zm2 10 4-4 3 3 2-2 3 3M8 9h.01",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  eyeOff: "M3 3l18 18M10.6 5.2A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 4M6.2 6.4C3.5 8.2 2 12 2 12s4 7 10 7c1.7 0 3.2-.5 4.6-1.2",
  check: "M4 12.5l5 5L20 6.5",
  warning: "M12 3 2 21h20L12 3Zm0 6v7m0 3h.01",
  qr: "M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 1h2v2h-2v-2Zm4-1h2v2h-2v-2Zm0 4h2v2h-2v-2Zm-5 1h2v2h-2v-2Z",
  layers: "M12 3 2 8l10 5 10-5-10-5Zm-10 9 10 5 10-5M2 17l10 5 10-5",
  move: "M12 2v20m0 0-4-4m4 4 4-4M2 12h20m0 0-4-4m4 4-4 4M2 12l4-4m-4 4 4 4",
  up: "M12 19V5m0 0-6 6m6-6 6 6",
  down: "M12 5v14m0 0 6-6m-6 6-6-6",
  refresh: "M20 11A8 8 0 1 0 18 17M20 4v7h-7",
  lock: "M6 10h12v10H6V10Zm3 0V7a3 3 0 0 1 6 0v3",
};

export function Icon({
  name,
  size = 22,
  ...props
}: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
