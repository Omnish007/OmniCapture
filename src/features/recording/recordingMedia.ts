import type { RecordingMode, RecordingQuality, RecordingChapter } from '../../shared/contracts';
import type { PreferredRecorderCodec } from '../../shared/mediaOptimization';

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

/**
 * Safely mixes display audio and microphone audio into a single MediaStreamTrack
 * with real mic gain control so Chromium/Electron MediaRecorder never drops tracks.
 */
export function buildRecordingAudioMix(params: {
  displayAudioTracks: MediaStreamTrack[];
  micStream: MediaStream | null;
  micGain?: number;
}): { audioTracks: MediaStreamTrack[]; cleanup: () => void; analyser: AnalyserNode | null } {
  const { displayAudioTracks, micStream, micGain = 1 } = params;
  const micTracks = micStream?.getAudioTracks() ?? [];
  const totalTracks = displayAudioTracks.length + micTracks.length;
  if (totalTracks === 0) {
    return { audioTracks: [], cleanup: () => {}, analyser: null };
  }

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return {
      audioTracks: [...displayAudioTracks, ...micTracks],
      cleanup: () => {},
      analyser: null,
    };
  }

  try {
    const ctx = new AudioCtx();
    const dest = ctx.createMediaStreamDestination();
    let analyser: AnalyserNode | null = null;

    if (displayAudioTracks.length > 0) {
      const dispSource = ctx.createMediaStreamSource(new MediaStream(displayAudioTracks));
      dispSource.connect(dest);
    }

    if (micTracks.length > 0) {
      const micSource = ctx.createMediaStreamSource(new MediaStream(micTracks));
      const gainNode = ctx.createGain();
      gainNode.gain.value = Math.max(0, Math.min(3, micGain));
      analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      micSource.connect(gainNode);
      gainNode.connect(analyser);
      gainNode.connect(dest);
    }

    return {
      audioTracks: dest.stream.getAudioTracks(),
      analyser,
      cleanup: () => {
        void ctx.close().catch(() => {});
      },
    };
  } catch {
    return {
      audioTracks: [...displayAudioTracks, ...micTracks],
      cleanup: () => {},
      analyser: null,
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
