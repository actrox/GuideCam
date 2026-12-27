export type Facing = "environment" | "user";

export interface CameraError {
  code:
    | "permission"
    | "not-found"
    | "busy"
    | "insecure"
    | "unsupported"
    | "unknown";
  title: string;
  detail: string;
}

export function classifyCameraError(error: unknown): CameraError {
  const name = error instanceof DOMException ? error.name : error instanceof Error ? error.name : "";
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return {
      code: "insecure",
      title: "需要安全环境（HTTPS）",
      detail: "浏览器只在 HTTPS 或 localhost 下允许打开相机。请用 HTTPS 地址访问，或在本机 localhost 测试。",
    };
  }
  if (name === "NotAllowedError" || name === "SecurityError") {
    return {
      code: "permission",
      title: "相机权限被拒绝",
      detail: "请在浏览器地址栏/系统设置中允许本页使用相机，然后重试。GuideCam 不会上传画面。",
    };
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return {
      code: "not-found",
      title: "没有找到相机",
      detail: "这台设备没有可用的摄像头，或摄像头已被系统禁用。仍可以先浏览攻略库。",
    };
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return {
      code: "busy",
      title: "相机被占用",
      detail: "另一个应用正在使用相机，请关闭它后重试。",
    };
  }
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
    return {
      code: "unsupported",
      title: "相机不支持所需分辨率",
      detail: "已尝试兼容设置；请重试或更换浏览器。",
    };
  }
  return {
    code: "unknown",
    title: "相机无法启动",
    detail: "请重试；如果仍然失败，请检查浏览器权限或系统相机设置。",
  };
}

export async function openCameraStream(facing: Facing): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new DOMException("getUserMedia unavailable", "NotSupportedError");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
      // Retry with the loosest possible constraints.
      return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
    throw error;
  }
}

export function stopStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}

export function supportsCamera(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}
