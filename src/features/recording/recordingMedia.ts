import type { RecordingMode, RecordingQuality, RecordingChapter } from '../../shared/contracts';
import type { PreferredRecorderCodec } from '../../shared/mediaOptimization';
import { stepAutoZoomCamera, type CameraZoomState } from './recordingEffects';

export interface RecordingRegionCrop {
  x: number;
  y: number;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
}

export interface RecordingUploadPayload {
  title: string;
  mode: RecordingMode;
  quality: RecordingQuality;
  width: number;
  height: number;
  durationMs: number;
  hasMicAudio: boolean;
  hasSystemAudio: boolean;
  hasWebcam: boolean;
  chapters?: RecordingChapter[];
  deferOptimize?: boolean;
}

const CODEC_PREF_KEY = 'omnicapture.recorder.codec';
const HIDE_BAR_PREF_KEY = 'omnicapture.recorder.hideBarWhileRecording';
const CLICK_RIPPLES_PREF_KEY = 'omnicapture.recorder.clickRipples';
const KEYSTROKES_PREF_KEY = 'omnicapture.recorder.keystrokes';
const ZOOM_DURATION_PREF_KEY = 'omnicapture.recorder.zoomDurationSec';
const DELAY_PREF_KEY = 'omnicapture.recorder.delaySec';

export type ZoomDurationOption = 0 | 3 | 5;

export function loadRecorderCodecPreference(): PreferredRecorderCodec {
  try {
    const val = window.localStorage.getItem(CODEC_PREF_KEY);
    if (val === 'vp9' || val === 'vp8' || val === 'av1' || val === 'auto') return val;
  } catch {
    // ignore storage restriction
  }
  // VP9 gives the best balance of crispness and low real-time CPU load on Linux desktops
  return 'vp9';
}

export function saveRecorderCodecPreference(pref: PreferredRecorderCodec): void {
  try {
    window.localStorage.setItem(CODEC_PREF_KEY, pref);
  } catch {
    // ignore storage restriction
  }
}

export function loadHideRecorderBarPreference(): boolean {
  try {
    return window.localStorage.getItem(HIDE_BAR_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveHideRecorderBarPreference(hidden: boolean): void {
  try {
    window.localStorage.setItem(HIDE_BAR_PREF_KEY, hidden ? 'true' : 'false');
  } catch {
    // ignore storage restriction
  }
}

export function loadClickRipplesPreference(): boolean {
  try {
    const val = window.localStorage.getItem(CLICK_RIPPLES_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function saveClickRipplesPreference(enabled: boolean): void {
  try {
    window.localStorage.setItem(CLICK_RIPPLES_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export function loadKeystrokesPreference(): boolean {
  try {
    const val = window.localStorage.getItem(KEYSTROKES_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function saveKeystrokesPreference(enabled: boolean): void {
  try {
    window.localStorage.setItem(KEYSTROKES_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

export function loadZoomDurationPreference(): ZoomDurationOption {
  try {
    const val = Number(window.localStorage.getItem(ZOOM_DURATION_PREF_KEY));
    if (val === 3 || val === 5 || val === 0) return val;
  } catch {
    // ignore
  }
  return 0;
}

export function saveZoomDurationPreference(sec: ZoomDurationOption): void {
  try {
    window.localStorage.setItem(ZOOM_DURATION_PREF_KEY, String(sec));
  } catch {
    // ignore
  }
}

export type RecorderDelayOption = 0 | 3 | 5 | 10;

export function loadRecorderDelayPreference(fallback = 0): RecorderDelayOption {
  try {
    const raw = window.localStorage.getItem(DELAY_PREF_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (n === 0 || n === 3 || n === 5 || n === 10) return n;
    }
  } catch {
    // ignore
  }
  if (fallback >= 10) return 10;
  if (fallback >= 5) return 5;
  if (fallback >= 3) return 3;
  return 0;
}

export function saveRecorderDelayPreference(sec: RecorderDelayOption): void {
  try {
    window.localStorage.setItem(DELAY_PREF_KEY, String(sec));
  } catch {
    // ignore
  }
}

/**
 * Safely mixes display audio and microphone audio into a single MediaStreamTrack
 * with real mic gain control so Chromium/Electron MediaRecorder never drops tracks.
 */
export function buildRecordingAudioMix(params: {
  displayAudioTracks: MediaStreamTrack[];
  micStream: MediaStream | null;
  micGain?: number;
}): {
  audioTracks: MediaStreamTrack[];
  cleanup: () => void;
  analyser: AnalyserNode | null;
  setMicMuted: (muted: boolean) => void;
} {
  const { displayAudioTracks, micStream, micGain = 1 } = params;
  const micTracks = micStream?.getAudioTracks() ?? [];
  const totalTracks = displayAudioTracks.length + micTracks.length;
  const setTrackMuted = (muted: boolean) => {
    micTracks.forEach((t) => {
      t.enabled = !muted;
    });
  };
  if (totalTracks === 0) {
    return { audioTracks: [], cleanup: () => {}, analyser: null, setMicMuted: setTrackMuted };
  }

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return {
      audioTracks: [...displayAudioTracks, ...micTracks],
      cleanup: () => {},
      analyser: null,
      setMicMuted: setTrackMuted,
    };
  }

  try {
    const ctx = new AudioCtx();
    const dest = ctx.createMediaStreamDestination();
    let analyser: AnalyserNode | null = null;
    let micGainNode: GainNode | null = null;
    const baseGain = Math.max(0, Math.min(3, micGain));

    if (displayAudioTracks.length > 0) {
      const dispSource = ctx.createMediaStreamSource(new MediaStream(displayAudioTracks));
      dispSource.connect(dest);
    }

    if (micTracks.length > 0) {
      const micSource = ctx.createMediaStreamSource(new MediaStream(micTracks));
      micGainNode = ctx.createGain();
      micGainNode.gain.value = baseGain;
      analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      micSource.connect(micGainNode);
      micGainNode.connect(analyser);
      micGainNode.connect(dest);
    }

    return {
      audioTracks: dest.stream.getAudioTracks(),
      analyser,
      setMicMuted: (muted: boolean) => {
        setTrackMuted(muted);
        if (micGainNode) {
          micGainNode.gain.value = muted ? 0 : baseGain;
        }
      },
      cleanup: () => {
        void ctx.close().catch(() => {});
      },
    };
  } catch {
    return {
      audioTracks: [...displayAudioTracks, ...micTracks],
      cleanup: () => {},
      analyser: null,
      setMicMuted: setTrackMuted,
    };
  }
}

/**
 * Kazam/Kooha-style live region crop: samples only the chosen desktop rectangle
 * from the active display stream onto an even-dimension offscreen canvas.
 */
export function createCroppedVideoStream(params: {
  sourceVideo: HTMLVideoElement;
  crop: RecordingRegionCrop;
  fps: number;
}): { stream: MediaStream; width: number; height: number; stop: () => void } | null {
  const { sourceVideo, crop, fps } = params;
  const vw = sourceVideo.videoWidth || crop.displayWidth || 1280;
  const vh = sourceVideo.videoHeight || crop.displayHeight || 720;
  const scaleX = vw / Math.max(1, crop.displayWidth || vw);
  const scaleY = vh / Math.max(1, crop.displayHeight || vh);

  const sx = Math.max(0, Math.min(vw - 16, Math.round(crop.x * scaleX)));
  const sy = Math.max(0, Math.min(vh - 16, Math.round(crop.y * scaleY)));
  const rawW = Math.min(vw - sx, Math.round(crop.width * scaleX));
  const rawH = Math.min(vh - sy, Math.round(crop.height * scaleY));
  // Even dimensions prevent libx264/libx265 transcode errors
  const outW = Math.max(16, rawW - (rawW % 2));
  const outH = Math.max(16, rawH - (rawH % 2));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || !('captureStream' in canvas)) return null;

  const targetFps = Math.max(15, Math.min(60, fps || 30));
  const intervalMs = Math.max(16, Math.round(1000 / targetFps));
  let stopped = false;

  const draw = () => {
    if (stopped) return;
    if (sourceVideo.readyState >= 2) {
      ctx.drawImage(sourceVideo, sx, sy, outW, outH, 0, 0, outW, outH);
    }
  };
  draw();
  const timer = window.setInterval(draw, intervalMs);
  const stream = canvas.captureStream(targetFps);

  return {
    stream,
    width: outW,
    height: outH,
    stop: () => {
      stopped = true;
      window.clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}

export function createLiveZoomCompositorStream(params: {
  sourceVideo: HTMLVideoElement;
  crop?: RecordingRegionCrop | null;
  fps: number;
  getZoom: () => { active: boolean; level: number; nx: number; ny: number };
}): { stream: MediaStream; width: number; height: number; stop: () => void } | null {
  const { sourceVideo, crop, fps, getZoom } = params;
  const vw = sourceVideo.videoWidth || crop?.displayWidth || 1280;
  const vh = sourceVideo.videoHeight || crop?.displayHeight || 720;

  let sx = 0;
  let sy = 0;
  let rawW = vw;
  let rawH = vh;
  if (crop) {
    const scaleX = vw / Math.max(1, crop.displayWidth || vw);
    const scaleY = vh / Math.max(1, crop.displayHeight || vh);
    sx = Math.max(0, Math.min(vw - 16, Math.round(crop.x * scaleX)));
    sy = Math.max(0, Math.min(vh - 16, Math.round(crop.y * scaleY)));
    rawW = Math.min(vw - sx, Math.round(crop.width * scaleX));
    rawH = Math.min(vh - sy, Math.round(crop.height * scaleY));
  }

  // Even dimensions prevent libx264/libx265 transcode errors
  const outW = Math.max(16, rawW - (rawW % 2));
  const outH = Math.max(16, rawH - (rawH % 2));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || !('captureStream' in canvas)) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const targetFps = Math.max(15, Math.min(60, fps || 30));
  const intervalMs = Math.max(16, Math.round(1000 / targetFps));
  let cam: CameraZoomState = { scale: 1, centerX: outW / 2, centerY: outH / 2 };
  let stopped = false;

  const draw = () => {
    if (stopped || sourceVideo.readyState < 2) return;
    const z = getZoom();
    cam = stepAutoZoomCamera(
      cam,
      z.active,
      z.level,
      { x: z.nx * outW, y: z.ny * outH },
      outW,
      outH,
      0.16,
    );

    if (cam.scale <= 1.005) {
      ctx.drawImage(sourceVideo, sx, sy, outW, outH, 0, 0, outW, outH);
      return;
    }

    const srcCropW = outW / cam.scale;
    const srcCropH = outH / cam.scale;
    const clampedCx = Math.max(srcCropW / 2, Math.min(outW - srcCropW / 2, cam.centerX));
    const clampedCy = Math.max(srcCropH / 2, Math.min(outH - srcCropH / 2, cam.centerY));
    ctx.drawImage(
      sourceVideo,
      sx + (clampedCx - srcCropW / 2),
      sy + (clampedCy - srcCropH / 2),
      srcCropW,
      srcCropH,
      0,
      0,
      outW,
      outH,
    );
  };

  draw();
  const timer = window.setInterval(draw, intervalMs);
  const stream = canvas.captureStream(targetFps);

  return {
    stream,
    width: outW,
    height: outH,
    stop: () => {
      stopped = true;
      window.clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}

export function playCountdownPip(isFinal = false): void {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = isFinal ? 880 : 520;
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (isFinal ? 0.16 : 0.09));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (isFinal ? 0.17 : 0.1));
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // ignore audio policy block
  }
}
