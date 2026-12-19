export type DisplayCaptureFailureReason = 'unsupported' | 'cancelled' | 'blocked' | 'policy' | 'timeout' | 'error';

export interface DisplayCaptureSnapshotResult {
  canvas: HTMLCanvasElement | null;
  reason?: DisplayCaptureFailureReason;
  detail?: string;
}

export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function checkDisplayCapturePolicy(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & {
    permissionsPolicy?: { allowsFeature?: (name: string) => boolean };
    featurePolicy?: { allowsFeature?: (name: string) => boolean };
  };
  const checker = doc.permissionsPolicy?.allowsFeature || doc.featurePolicy?.allowsFeature;
  if (typeof checker === 'function') {
    try {
      return checker.call(doc.permissionsPolicy || doc.featurePolicy, 'display-capture');
    } catch {
      return true;
    }
  }
  return true;
}

/**
 * Waits until a video element has real decoded dimensions before frame extraction
 * so Chromium/Wayland streams do not yield a 0x0 or blank initial frame.
 */
export async function waitForVideoFrame(video: HTMLVideoElement, timeoutMs = 4000): Promise<boolean> {
  if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
    return true;
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let rvfcId: number | null = null;
    const videoWithRvfc = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('playing', onReady);
      if (rvfcId !== null && typeof videoWithRvfc.cancelVideoFrameCallback === 'function') {
        videoWithRvfc.cancelVideoFrameCallback(rvfcId);
      }
      resolve(ok);
    };
    const onReady = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        finish(true);
      }
    };
    const timer = window.setTimeout(() => finish(video.videoWidth > 0 && video.videoHeight > 0), timeoutMs);
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('playing', onReady);
    if (typeof videoWithRvfc.requestVideoFrameCallback === 'function') {
      rvfcId = videoWithRvfc.requestVideoFrameCallback(() => onReady());
    }
  });
}

export function classifyDisplayError(err: unknown): { reason: DisplayCaptureFailureReason; detail: string } {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name || '') : '';
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  const lower = msg.toLowerCase();
  if (lower.includes('permissions policy') || lower.includes('disallowed by')) {
    return { reason: 'policy', detail: msg };
  }
  if (name === 'NotSupportedError') {
    return { reason: 'unsupported', detail: msg || 'Display capture is not supported by this runtime.' };
  }
  if (name === 'TimeoutError') {
    return { reason: 'timeout', detail: msg || 'Timed out waiting for the screen stream.' };
  }
  if (name === 'AbortError') {
    return { reason: 'cancelled', detail: msg };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return { reason: 'blocked', detail: msg || 'Unable to read frames from the selected display source.' };
  }
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    if (lower.includes('permission denied') && !isEmbeddedIframe()) {
      return { reason: 'cancelled', detail: msg };
    }
    return { reason: isEmbeddedIframe() ? 'policy' : 'blocked', detail: msg };
  }
  return { reason: 'error', detail: msg || name || 'Unexpected screen capture error.' };
}

export async function requestDisplayStream(options?: {
  frameRate?: number;
  audio?: boolean;
}): Promise<{ stream: MediaStream | null; reason?: DisplayCaptureFailureReason; detail?: string }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    return { stream: null, reason: 'unsupported' };
  }
  if (!checkDisplayCapturePolicy()) {
    return {
      stream: null,
      reason: 'policy',
      detail: 'The display-capture feature is disallowed by the outer browser permissions policy.',
    };
  }
  const wantAudio = Boolean(options?.audio);
  const videoConstraint: boolean | MediaTrackConstraints = options?.frameRate
    ? { frameRate: { ideal: options.frameRate, max: options.frameRate } }
    : true;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: videoConstraint,
      audio: wantAudio,
    });
    return { stream };
  } catch (err) {
    // Retry with minimal { video: true } (and without audio when Linux/Electron rejects loopback audio)
    const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name || '') : '';
    if (name === 'OverconstrainedError' || name === 'TypeError') {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: wantAudio });
        return { stream };
      } catch (err2) {
        const name2 = err2 && typeof err2 === 'object' && 'name' in err2 ? String((err2 as { name?: unknown }).name || '') : '';
        if (wantAudio && (name2 === 'NotSupportedError' || name2 === 'OverconstrainedError' || name2 === 'TypeError')) {
          try {
            const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
            return { stream };
          } catch (err3) {
            const c = classifyDisplayError(err3);
            return { stream: null, reason: c.reason, detail: c.detail };
          }
        }
        const c = classifyDisplayError(err2);
        return { stream: null, reason: c.reason, detail: c.detail };
      }
    }
    if (wantAudio && name === 'NotSupportedError') {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        return { stream };
      } catch (err2) {
        const c = classifyDisplayError(err2);
        return { stream: null, reason: c.reason, detail: c.detail };
      }
    }
    const c = classifyDisplayError(err);
    return { stream: null, reason: c.reason, detail: c.detail };
  }
}

export async function captureDisplaySnapshot(options?: {
  targetWidth?: number;
  targetHeight?: number;
}): Promise<DisplayCaptureSnapshotResult> {
  const res = await requestDisplayStream({ audio: false });
  if (!res.stream) {
    return { canvas: null, reason: res.reason, detail: res.detail };
  }

  const stream = res.stream;
  const video = document.createElement('video');
  // Keep video briefly attached & hidden in DOM so Chromium decodes the real frame reliably
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.top = '-9999px';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  video.style.pointerEvents = 'none';
  document.body.appendChild(video);

  try {
    const track = stream.getVideoTracks()[0];
    if (!track) return { canvas: null, reason: 'cancelled' };

    video.srcObject = stream;
    await video.play();
    const ready = await waitForVideoFrame(video);
    if (!ready) return { canvas: null, reason: 'timeout', detail: 'Timed out waiting for first screen frame.' };

    // Preserve native display stream resolution so HiDPI captures never lose sharpness
    const srcW = video.videoWidth || options?.targetWidth || 1440;
    const srcH = video.videoHeight || options?.targetHeight || 900;
    const canvas = document.createElement('canvas');
    canvas.width = srcW;
    canvas.height = srcH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { canvas: null, reason: 'unsupported' };
    ctx.drawImage(video, 0, 0, srcW, srcH);

    return { canvas };
  } catch (err) {
    const c = classifyDisplayError(err);
    return { canvas: null, reason: c.reason, detail: c.detail };
  } finally {
    video.srcObject = null;
    video.remove();
    stream.getTracks().forEach((t) => t.stop());
  }
}

export function formatDisplayCaptureFallbackMessage(reason?: DisplayCaptureFailureReason, detail?: string): string {
  const suffix = detail ? ` (${detail})` : '';
  if (reason === 'unsupported') {
    return `Real screen capture is not supported in this runtime${suffix}; using preview canvas.`;
  }
  if (reason === 'policy') {
    return 'Screen sharing is blocked inside this embedded preview iframe — open the app in a new browser tab to capture your real screen.';
  }
  if (reason === 'blocked') {
    return `Screen sharing permission was denied or unreadable by the OS portal${suffix}.`;
  }
  if (reason === 'timeout') {
    return `Timed out waiting for the first screen frame from the display portal${suffix}; using preview canvas.`;
  }
  if (reason === 'error') {
    return `Screen capture failed${suffix}; using preview canvas.`;
  }
  return 'Screen picker cancelled — showing preview canvas.';
}
