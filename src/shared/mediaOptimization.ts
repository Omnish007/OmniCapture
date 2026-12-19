import type { RecordingQuality } from './contracts';

export type VideoCodecFamily = 'av1' | 'vp9' | 'vp8' | 'h264' | 'unknown';

const VIDEO_MIME_CANDIDATES = [
  'video/webm;codecs=av1,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm',
] as const;

const AUDIO_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
] as const;

export function detectVideoCodec(mimeType: string): VideoCodecFamily {
  const lower = mimeType.toLowerCase();
  if (lower.includes('av1') || lower.includes('av01')) return 'av1';
  if (lower.includes('vp9')) return 'vp9';
  if (lower.includes('vp8')) return 'vp8';
  if (lower.includes('h264') || lower.includes('avc1')) return 'h264';
  return 'unknown';
}

export type PreferredRecorderCodec = 'auto' | 'vp9' | 'vp8' | 'av1';

const VIDEO_CANDIDATES_BY_PREF: Record<PreferredRecorderCodec, readonly string[]> = {
  auto: VIDEO_MIME_CANDIDATES,
  vp9: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=av1,opus', 'video/webm'],
  vp8: ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm;codecs=vp9,opus', 'video/webm'],
  av1: ['video/webm;codecs=av1,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
};

export function pickBestRecorderMimeType(
  isAudio: boolean,
  isSupported: (mime: string) => boolean,
  preferredCodec: PreferredRecorderCodec = 'auto',
): { mimeType: string; codec: VideoCodecFamily } {
  const candidates = isAudio ? AUDIO_MIME_CANDIDATES : (VIDEO_CANDIDATES_BY_PREF[preferredCodec] ?? VIDEO_MIME_CANDIDATES);
  for (const candidate of candidates) {
    if (isSupported(candidate)) {
      return {
        mimeType: candidate,
        codec: isAudio ? 'unknown' : detectVideoCodec(candidate),
      };
    }
  }
  return { mimeType: '', codec: 'unknown' };
}

// Standard crisp desktop UI/text screen-recording targets (OBS / Kooha / Loom parity)
const VP9_1080P30_BPS: Record<RecordingQuality, number> = {
  draft: 1_800_000,
  balanced: 4_500_000,
  high: 8_000_000,
};

const CODEC_EFFICIENCY: Record<VideoCodecFamily, number> = {
  av1: 0.72,
  vp9: 1.0,
  h264: 1.25,
  vp8: 1.45,
  unknown: 1.0,
};

export function computeSmartVideoBitrate(params: {
  codec: VideoCodecFamily;
  width: number;
  height: number;
  fps: number;
  quality: RecordingQuality;
}): number {
  const base = VP9_1080P30_BPS[params.quality];
  const codecMult = CODEC_EFFICIENCY[params.codec] ?? 1.0;

  const pixels = Math.max(320 * 180, params.width * params.height);
  const refPixels = 1920 * 1080;
  const areaScale = Math.min(2.6, Math.max(0.45, Math.pow(pixels / refPixels, 0.7)));

  const safeFps = Math.max(10, Math.min(60, params.fps || 30));
  const fpsScale = Math.min(1.6, Math.max(0.75, Math.pow(safeFps / 30, 0.6)));

  const raw = base * codecMult * areaScale * fpsScale;
  const clamped = Math.min(16_000_000, Math.max(600_000, raw));
  return Math.round(clamped / 10_000) * 10_000;
}

export function computeSmartAudioBitrate(isAudioOnly: boolean): number {
  return isAudioOnly ? 128_000 : 96_000;
}

export function estimateBytesPerMinute(videoBps: number, audioBps: number): number {
  return Math.round(((Math.max(0, videoBps) + Math.max(0, audioBps)) * 60) / 8);
}

export function computeSavedPercent(originalBytes: number, optimizedBytes: number): number {
  if (originalBytes <= 0 || optimizedBytes >= originalBytes) return 0;
  return Math.round(((originalBytes - optimizedBytes) / originalBytes) * 100);
}
