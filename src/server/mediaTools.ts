import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { DatabaseSync } from 'node:sqlite';
import type { RecordingEffectSegment } from '../shared/contracts';
import { deleteFtsEntry } from './db';
import { getDataDirectories, resolveSafeDataPath } from './storage';

const execFileAsync = promisify(execFile);

export interface MediaEncoderProbe {
  ffmpegAvailable: boolean;
  ffmpegPath: string;
  encoders: string[];
  hardwareEncoders: string[];
}

let cachedProbe: { value: MediaEncoderProbe; cachedAt: number } | null = null;
let inflightProbe: Promise<MediaEncoderProbe> | null = null;
const PROBE_CACHE_TTL_MS = 5 * 60_000;

export async function probeMediaEncoders(forceRefresh = false): Promise<MediaEncoderProbe> {
  if (!forceRefresh && cachedProbe && Date.now() - cachedProbe.cachedAt < PROBE_CACHE_TTL_MS) {
    return cachedProbe.value;
  }
  if (!forceRefresh && inflightProbe) {
    return inflightProbe;
  }

  inflightProbe = (async (): Promise<MediaEncoderProbe> => {
    const candidates = ['/usr/bin/ffmpeg', 'ffmpeg'];
    for (const bin of candidates) {
      try {
        const { stdout } = await execFileAsync(bin, ['-hide_banner', '-encoders'], { timeout: 4000 });
        const lines = stdout.split(/\r?\n/);
        const found: string[] = [];
        const hw: string[] = [];
        for (const line of lines) {
          if (/\b(libx264|libx265|libvpx|libvpx-vp9|libaom-av1|libsvtav1|libwebp|libopus|h264_vaapi|hevc_vaapi|h264_nvenc|h264_qsv)\b/.test(line)) {
            const parts = line.trim().split(/\s+/);
            if (parts[1]) {
              found.push(parts[1]);
              if (parts[1].includes('vaapi') || parts[1].includes('nvenc') || parts[1].includes('qsv')) {
                hw.push(parts[1]);
              }
            }
          }
        }
        const value: MediaEncoderProbe = { ffmpegAvailable: true, ffmpegPath: bin, encoders: found, hardwareEncoders: hw };
        cachedProbe = { value, cachedAt: Date.now() };
        return value;
      } catch {
        // Try next candidate
      }
    }
    const unavailable: MediaEncoderProbe = { ffmpegAvailable: false, ffmpegPath: 'unavailable', encoders: [], hardwareEncoders: [] };
    cachedProbe = { value: unavailable, cachedAt: Date.now() };
    return unavailable;
  })();

  try {
    return await inflightProbe;
  } finally {
    inflightProbe = null;
  }
}

function sha256File(absPath: string): string {
  const buf = fs.readFileSync(absPath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function unlinkSafe(absPath: string): boolean {
  try {
    if (fs.existsSync(absPath)) {
      fs.unlinkSync(absPath);
      return true;
    }
  } catch {
    // ignore unlink race
  }
  return false;
}

export function unlinkSafeDataPath(dataDir: string, relativePath: string | null | undefined): boolean {
  if (!relativePath) return false;
  try {
    return unlinkSafe(resolveSafeDataPath(dataDir, relativePath));
  } catch {
    return false;
  }
}

async function probeHasAudioStream(inputPath: string): Promise<boolean> {
  const candidates = ['/usr/bin/ffprobe', 'ffprobe'];
  for (const bin of candidates) {
    try {
      const { stdout } = await execFileAsync(
        bin,
        ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', inputPath],
        { timeout: 4000 },
      );
      return stdout.trim().length > 0;
    } catch {
      // Try next candidate
    }
  }
  return false;
}

export interface ImageOptimizeResult {
  optimized: boolean;
  absPath: string;
  mimeType: string;
  originalSizeBytes: number;
  sizeBytes: number;
  checksum: string;
  savedBytes: number;
}

/**
 * Losslessly shrinks PNG captures using FFmpeg: compares Lossless WebP (exact pixels,
 * typically 25-45% smaller than PNG on UI/text) vs level-9 mixed-filter PNG, and keeps
 * strictly the smallest valid file.
 */
export async function optimizeImageAsset(
  absPath: string,
  currentMimeType: string,
  options: { allowWebpConversion?: boolean } = {},
): Promise<ImageOptimizeResult> {
  const origStat = fs.statSync(absPath);
  const origSize = origStat.size;
  const fallback: ImageOptimizeResult = {
    optimized: false,
    absPath,
    mimeType: currentMimeType,
    originalSizeBytes: origSize,
    sizeBytes: origSize,
    checksum: sha256File(absPath),
    savedBytes: 0,
  };

  if (currentMimeType !== 'image/png' || origSize < 512) {
    return fallback;
  }

  const probe = await probeMediaEncoders();
  if (!probe.ffmpegAvailable) return fallback;
  const bin = probe.ffmpegPath;

  const stamp = crypto.randomBytes(4).toString('hex');
  const tmpPng = `${absPath}.${stamp}.opt.png.tmp`;
  const targetWebp = absPath.replace(/\.png$/i, '.webp');
  const tmpWebp = `${targetWebp}.${stamp}.opt.webp.tmp`;

  let bestKind: 'none' | 'png' | 'webp' = 'none';
  let bestSize = origSize;

  try {
    // Attempt 1: Optimal lossless PNG (-compression_level 9 -pred mixed)
    try {
      await execFileAsync(
        bin,
        ['-y', '-hide_banner', '-loglevel', 'error', '-i', absPath, '-c:v', 'png', '-compression_level', '9', '-pred', 'mixed', '-f', 'image2', tmpPng],
        { timeout: 12000 },
      );
      if (fs.existsSync(tmpPng)) {
        const s = fs.statSync(tmpPng).size;
        if (s > 0 && s < bestSize) {
          bestKind = 'png';
          bestSize = s;
        }
      }
    } catch {
      // ignore PNG candidate failure
    }

    // Attempt 2: Lossless WebP (100% pixel-exact, superior compression on flat UI & crisp text)
    if (options.allowWebpConversion && probe.encoders.includes('libwebp') && targetWebp !== absPath) {
      try {
        await execFileAsync(
          bin,
          ['-y', '-hide_banner', '-loglevel', 'error', '-i', absPath, '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', '-q:v', '100', '-f', 'webp', tmpWebp],
          { timeout: 12000 },
        );
        if (fs.existsSync(tmpWebp)) {
          const s = fs.statSync(tmpWebp).size;
          if (s > 0 && s < bestSize) {
            bestKind = 'webp';
            bestSize = s;
          }
        }
      } catch {
        // ignore WebP candidate failure
      }
    }

    if (bestKind === 'webp' && fs.existsSync(tmpWebp)) {
      fs.renameSync(tmpWebp, targetWebp);
      unlinkSafe(tmpPng);
      unlinkSafe(absPath);
      return {
        optimized: true,
        absPath: targetWebp,
        mimeType: 'image/webp',
        originalSizeBytes: origSize,
        sizeBytes: bestSize,
        checksum: sha256File(targetWebp),
        savedBytes: origSize - bestSize,
      };
    }

    if (bestKind === 'png' && fs.existsSync(tmpPng)) {
      fs.renameSync(tmpPng, absPath);
      unlinkSafe(tmpWebp);
      return {
        optimized: true,
        absPath,
        mimeType: 'image/png',
        originalSizeBytes: origSize,
        sizeBytes: bestSize,
        checksum: sha256File(absPath),
        savedBytes: origSize - bestSize,
      };
    }

    return fallback;
  } finally {
    unlinkSafe(tmpPng);
    unlinkSafe(tmpWebp);
  }
}

export interface RecordingOptimizeResult {
  optimized: boolean;
  originalSizeBytes: number;
  sizeBytes: number;
  savedBytes: number;
}

/**
 * Smartly re-encodes WebM screen recordings with VP9 CRF 30 + Opus 64kbps speech audio.
 * Strictly replaces the input file only when the optimized file is valid and >= 8% smaller.
 */
export async function optimizeRecordingAsset(absPath: string): Promise<RecordingOptimizeResult> {
  const origSize = fs.statSync(absPath).size;
  const fallback: RecordingOptimizeResult = {
    optimized: false,
    originalSizeBytes: origSize,
    sizeBytes: origSize,
    savedBytes: 0,
  };
  if (!absPath.toLowerCase().endsWith('.webm') || origSize < 4096) return fallback;

  const probe = await probeMediaEncoders();
  if (!probe.ffmpegAvailable || !probe.encoders.includes('libvpx-vp9')) return fallback;

  const hasAudio = await probeHasAudioStream(absPath);
  const stamp = crypto.randomBytes(4).toString('hex');
  const tmpOut = `${absPath}.${stamp}.opt.webm.tmp`;

  const args = [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', absPath,
    '-vsync', 'vfr',
    '-c:v', 'libvpx-vp9',
    '-crf', '22',
    '-b:v', '0',
    '-cpu-used', '4',
    '-row-mt', '1',
    '-deadline', 'good',
    '-g', '240',
    '-pix_fmt', 'yuv420p',
    ...(hasAudio ? ['-c:a', 'libopus', '-b:a', '96k'] : ['-an']),
    '-f', 'webm',
    tmpOut,
  ];

  try {
    await execFileAsync(probe.ffmpegPath, args, { timeout: 90000 });
    if (!fs.existsSync(tmpOut)) return fallback;
    const newSize = fs.statSync(tmpOut).size;
    if (newSize > 0 && newSize < origSize * 0.92) {
      fs.renameSync(tmpOut, absPath);
      return {
        optimized: true,
        originalSizeBytes: origSize,
        sizeBytes: newSize,
        savedBytes: origSize - newSize,
      };
    }
    return fallback;
  } catch {
    return fallback;
  } finally {
    unlinkSafe(tmpOut);
  }
}

export function buildAtempoFilterChain(speed: number): string {
  let rem = Math.max(0.25, Math.min(4, Number.isFinite(speed) ? speed : 1));
  const stages: string[] = [];
  while (rem > 2.0 + 1e-6) {
    stages.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5 - 1e-6) {
    stages.push('atempo=0.5');
    rem /= 0.5;
  }
  stages.push(`atempo=${Number(rem.toFixed(4))}`);
  return stages.join(',');
}

/**
 * Parses FFmpeg `silencedetect` stderr lines and returns kept non-silent intervals
 * with gentle breathing padding so spoken words are never clipped.
 */
export function parseSilenceDetectIntervals(
  stderr: string,
  durationMs: number,
  minGapMs = 600,
  paddingMs = 120,
): Array<{ startMs: number; endMs: number }> {
  const silences: Array<{ startMs: number; endMs: number }> = [];
  let openStart: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const sm = line.match(/silence_start:\s*([0-9.]+)/);
    if (sm) {
      openStart = Math.round(Number(sm[1]) * 1000);
      continue;
    }
    const em = line.match(/silence_end:\s*([0-9.]+)/);
    if (em && openStart !== null) {
      const endMs = Math.round(Number(em[1]) * 1000);
      if (endMs - openStart >= minGapMs) {
        silences.push({ startMs: openStart, endMs });
      }
      openStart = null;
    }
  }
  if (openStart !== null && durationMs - openStart >= minGapMs) {
    silences.push({ startMs: openStart, endMs: durationMs });
  }
  if (silences.length === 0) return [{ startMs: 0, endMs: durationMs }];

  const kept: Array<{ startMs: number; endMs: number }> = [];
  let cursor = 0;
  for (const s of silences) {
    const cutStart = Math.min(durationMs, s.startMs + paddingMs);
    const cutEnd = Math.max(0, s.endMs - paddingMs);
    if (cutStart - cursor >= 120) {
      kept.push({ startMs: cursor, endMs: cutStart });
    }
    cursor = Math.max(cursor, cutEnd);
  }
  if (durationMs - cursor >= 120) {
    kept.push({ startMs: cursor, endMs: durationMs });
  }
  return kept.length > 0 ? kept : [{ startMs: 0, endMs: durationMs }];
}

export function intersectSegments(
  base: Array<{ startMs: number; endMs: number }>,
  filter: Array<{ startMs: number; endMs: number }>,
): Array<{ startMs: number; endMs: number }> {
  const out: Array<{ startMs: number; endMs: number }> = [];
  for (const a of base) {
    for (const b of filter) {
      const startMs = Math.max(a.startMs, b.startMs);
      const endMs = Math.min(a.endMs, b.endMs);
      if (endMs - startMs >= 120) out.push({ startMs, endMs });
    }
  }
  return out;
}

export async function detectKeptSpeechSegments(
  inputPath: string,
  durationMs: number,
  noiseDb = -35,
  minSilenceSec = 0.7,
): Promise<Array<{ startMs: number; endMs: number }> | null> {
  const probe = await probeMediaEncoders();
  const bin = probe.ffmpegAvailable ? probe.ffmpegPath : '/usr/bin/ffmpeg';
  try {
    const { stderr } = await execFileAsync(
      bin,
      [
        '-hide_banner', '-nostats', '-i', inputPath,
        '-af', `silencedetect=noise=${noiseDb}dB:d=${minSilenceSec}`,
        '-vn', '-f', 'null', '-',
      ],
      { timeout: 30000, maxBuffer: 8 * 1024 * 1024 },
    );
    const kept = parseSilenceDetectIntervals(stderr || '', durationMs, Math.round(minSilenceSec * 1000), 120);
    return kept;
  } catch {
    return null;
  }
}

export function remapEffectsToKeptSegments(
  effects: RecordingEffectSegment[],
  keptSegments: Array<{ startMs: number; endMs: number }>,
): RecordingEffectSegment[] {
  if (!effects.length || !keptSegments.length) return [];
  const out: RecordingEffectSegment[] = [];
  let cursorMs = 0;
  for (const seg of keptSegments) {
    const segDur = seg.endMs - seg.startMs;
    if (segDur < 100) continue;
    for (const fx of effects) {
      const ovStart = Math.max(seg.startMs, fx.startMs);
      const ovEnd = Math.min(seg.endMs, fx.endMs);
      if (ovEnd - ovStart >= 150) {
        out.push({
          ...fx,
          id: `${fx.id}-${cursorMs}`,
          startMs: Math.round(cursorMs + (ovStart - seg.startMs)),
          endMs: Math.round(cursorMs + (ovEnd - seg.startMs)),
        });
      }
    }
    cursorMs += segDur;
  }
  return out;
}

/**
 * Builds fast, CPU-friendly FFmpeg filter expressions for post-recording
 * Zoom (smooth ramp via zoompan d=1) and Spotlight (dimmed outer frame + amber border).
 */
export function buildEffectsVideoFilters(
  effects: RecordingEffectSegment[],
  outWidth: number,
  outHeight: number,
  fps = 30,
): string[] {
  const valid = effects.filter((e) => e.endMs - e.startMs >= 150);
  if (valid.length === 0) return [];
  const filters: string[] = [];

  const zooms = valid.filter((e) => e.kind === 'zoom');
  if (zooms.length > 0) {
    // Build smooth trapezoid ramp for each zoom segment using on/fps (exact frame time after fps=30)
    const tExpr = `(on/${fps})`;
    let zExpr = '1';
    let cxExpr = '0.5';
    let cyExpr = '0.5';
    for (const z of zooms) {
      const s = (z.startMs / 1000).toFixed(3);
      const e = (z.endMs / 1000).toFixed(3);
      const dur = Math.max(0.3, (z.endMs - z.startMs) / 1000);
      const ramp = Math.min(0.32, dur * 0.25).toFixed(3);
      const delta = (Math.max(1.15, Math.min(2.6, z.scale)) - 1).toFixed(3);
      const activeCond = `between(${tExpr},${s},${e})`;
      const rIn = `clip((${tExpr}-${s})/${ramp},0,1)`;
      const rOut = `clip((${e}-${tExpr})/${ramp},0,1)`;
      const segZ = `1+${delta}*min(${rIn},${rOut})`;
      zExpr = `if(${activeCond},${segZ},${zExpr})`;
      cxExpr = `if(${activeCond},${z.nx.toFixed(4)},${cxExpr})`;
      cyExpr = `if(${activeCond},${z.ny.toFixed(4)},${cyExpr})`;
    }
    // Single outer zoompan pass with d=1 preserves exact frame count and audio sync
    const xExpr = `max(0,min(iw-iw/zoom,(${cxExpr})*iw-iw/zoom/2))`;
    const yExpr = `max(0,min(ih-ih/zoom,(${cyExpr})*ih-ih/zoom/2))`;
    filters.push(
      `zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=1:s=${outWidth}x${outHeight}:fps=${fps}`,
    );
  }

  const spotlights = valid.filter((e) => e.kind === 'spotlight');
  for (const sp of spotlights) {
    const s = (sp.startMs / 1000).toFixed(3);
    const e = (sp.endMs / 1000).toFixed(3);
    const en = `between(t,${s},${e})`;
    const halfW = Math.round(Math.max(60, Math.min(outWidth * 0.45, Math.min(outWidth, outHeight) * sp.radius * 1.45)));
    const halfH = Math.round(Math.max(48, Math.min(outHeight * 0.42, Math.min(outWidth, outHeight) * sp.radius * 1.05)));
    const cx = Math.round(Math.max(halfW, Math.min(outWidth - halfW, sp.nx * outWidth)));
    const cy = Math.round(Math.max(halfH, Math.min(outHeight - halfH, sp.ny * outHeight)));
    const x0 = Math.max(0, cx - halfW);
    const y0 = Math.max(0, cy - halfH);
    const x1 = Math.min(outWidth, cx + halfW);
    const y1 = Math.min(outHeight, cy + halfH);

    // 4 fast dimmed rects strictly outside the spotlight box + clean warm border
    if (y0 > 0) filters.push(`drawbox=x=0:y=0:w=${outWidth}:h=${y0}:color=black@0.54:t=fill:enable='${en}'`);
    if (y1 < outHeight) filters.push(`drawbox=x=0:y=${y1}:w=${outWidth}:h=${outHeight - y1}:color=black@0.54:t=fill:enable='${en}'`);
    if (x0 > 0) filters.push(`drawbox=x=0:y=${y0}:w=${x0}:h=${y1 - y0}:color=black@0.54:t=fill:enable='${en}'`);
    if (x1 < outWidth) filters.push(`drawbox=x=${x1}:y=${y0}:w=${outWidth - x1}:h=${y1 - y0}:color=black@0.54:t=fill:enable='${en}'`);
    filters.push(`drawbox=x=${x0}:y=${y0}:w=${x1 - x0}:h=${y1 - y0}:color=#fbbf24@0.85:t=3:enable='${en}'`);
  }

  return filters;
}

async function probeVideoDimensions(absPath: string): Promise<{ width: number; height: number }> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', absPath],
      { timeout: 5000 },
    );
    const [w, h] = stdout.trim().split('x').map(Number);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: w - (w % 2), height: h - (h % 2) };
    }
  } catch {
    // fallback
  }
  return { width: 1280, height: 720 };
}

export async function transcodeToMp4(
  inputPath: string,
  outputPath: string,
  trimStartSec?: number,
  trimEndSec?: number,
  keptSegments?: Array<{ startMs: number; endMs: number }>,
  codec: 'h264' | 'hevc' = 'h264',
  options?: { speed?: number; skipSilence?: boolean; durationMs?: number; effects?: RecordingEffectSegment[] },
): Promise<{ ok: true; sizeBytes: number; silenceTrimmedSegments?: number; effectsApplied?: number } | { ok: false; error: string }> {
  const probe = await probeMediaEncoders();
  const bin = probe.ffmpegAvailable ? probe.ffmpegPath : '/usr/bin/ffmpeg';
  const hasAudio = await probeHasAudioStream(inputPath);
  const speed = Math.max(0.5, Math.min(4, Number.isFinite(options?.speed) ? Number(options?.speed) : 1));
  const hasSpeedChange = Math.abs(speed - 1) > 0.01;
  const ptsFactor = (1 / speed).toFixed(5);
  const audioTempoFilter = buildAtempoFilterChain(speed);
  const rawEffects = (options?.effects ?? []).filter((e) => e.endMs - e.startMs >= 150);
  const dims = rawEffects.length > 0 ? await probeVideoDimensions(inputPath) : { width: 1280, height: 720 };

  const useHevc = codec === 'hevc' && probe.encoders.includes('libx265');
  const videoArgs = useHevc
    ? ['-c:v', 'libx265', '-preset', 'medium', '-crf', '20', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-g', '120', '-movflags', '+faststart']
    : ['-c:v', 'libx264', '-preset', 'fast', '-tune', 'stillimage', '-crf', '18', '-pix_fmt', 'yuv420p', '-g', '120', '-movflags', '+faststart'];
  const audioArgs = hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an'];

  let effectiveSegments = (keptSegments ?? []).filter((s) => s.endMs - s.startMs >= 100);
  let silenceTrimmedSegments = 0;

  if (options?.skipSilence && hasAudio && options.durationMs && options.durationMs > 1000) {
    const speech = await detectKeptSpeechSegments(inputPath, options.durationMs);
    if (speech && speech.length > 0) {
      const baseRange =
        effectiveSegments.length > 0
          ? effectiveSegments
          : [
              {
                startMs: Math.round((trimStartSec ?? 0) * 1000),
                endMs:
                  typeof trimEndSec === 'number' && trimEndSec > (trimStartSec ?? 0)
                    ? Math.round(trimEndSec * 1000)
                    : options.durationMs,
              },
            ];
      const intersected = intersectSegments(baseRange, speech);
      if (intersected.length > 0) {
        silenceTrimmedSegments = Math.max(0, intersected.length - 1);
        effectiveSegments = intersected;
      }
    }
  }

  const validSegments = effectiveSegments;
  if (validSegments.length > 1) {
    const filterParts: string[] = [];
    const concatInputs: string[] = [];

    validSegments.forEach((seg, idx) => {
      const s = (seg.startMs / 1000).toFixed(3);
      const e = (seg.endMs / 1000).toFixed(3);
      filterParts.push(`[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS[v${idx}]`);
      if (hasAudio) {
        filterParts.push(`[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS[a${idx}]`);
        concatInputs.push(`[v${idx}][a${idx}]`);
      } else {
        concatInputs.push(`[v${idx}]`);
      }
    });

    const mappedEffects = remapEffectsToKeptSegments(rawEffects, validSegments);
    const fxChain = buildEffectsVideoFilters(mappedEffects, dims.width, dims.height, 30);
    const fxPart = fxChain.length > 0 ? `,${fxChain.join(',')}` : '';
    const vSpeed = hasSpeedChange ? `,setpts=${ptsFactor}*PTS` : '';
    const concatFilter = hasAudio
      ? `${concatInputs.join('')}concat=n=${validSegments.length}:v=1:a=1[cv][ca];[cv]fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2${fxPart}${vSpeed}[outv];[ca]${hasSpeedChange ? audioTempoFilter : 'anull'}[outa]`
      : `${concatInputs.join('')}concat=n=${validSegments.length}:v=1:a=0[cv];[cv]fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2${fxPart}${vSpeed}[outv]`;
    filterParts.push(concatFilter);

    const cutArgs = [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', inputPath,
      '-filter_complex', filterParts.join(';'),
      '-map', '[outv]',
      ...(hasAudio ? ['-map', '[outa]', ...audioArgs] : ['-an']),
      ...videoArgs,
      outputPath,
    ];

    try {
      await execFileAsync(bin, cutArgs, { timeout: 90000 });
      const stat = fs.statSync(outputPath);
      return { ok: true, sizeBytes: stat.size, silenceTrimmedSegments, effectsApplied: mappedEffects.length };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'FFmpeg multi-cut transcode failed' };
    }
  }

  const effectiveStart = validSegments.length === 1 ? validSegments[0].startMs / 1000 : trimStartSec;
  const effectiveEnd = validSegments.length === 1 ? validSegments[0].endMs / 1000 : trimEndSec;

  const baseRange =
    typeof effectiveStart === 'number' || typeof effectiveEnd === 'number'
      ? [{
          startMs: Math.round((effectiveStart ?? 0) * 1000),
          endMs: Math.round((effectiveEnd ?? ((options?.durationMs ?? 0) / 1000 || 3600)) * 1000),
        }]
      : [];
  const mappedEffects = baseRange.length > 0 ? remapEffectsToKeptSegments(rawEffects, baseRange) : rawEffects;
  const fxChain = buildEffectsVideoFilters(mappedEffects, dims.width, dims.height, 30);

  const baseArgs: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];
  if (typeof effectiveStart === 'number' && effectiveStart > 0) {
    baseArgs.push('-ss', String(effectiveStart));
  }
  baseArgs.push('-i', inputPath);
  if (typeof effectiveEnd === 'number' && effectiveEnd > (effectiveStart ?? 0)) {
    baseArgs.push('-to', String(effectiveEnd - (effectiveStart ?? 0)));
  }

  const vfParts = [
    'fps=30',
    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    ...fxChain,
    ...(hasSpeedChange ? [`setpts=${ptsFactor}*PTS`] : []),
  ];
  const afArgs = hasAudio && hasSpeedChange ? ['-af', audioTempoFilter] : [];
  // Kooha pipeline.rs parity: libx264/libx265 require even dimensions (prevents odd-region transcode crashes).
  const softwareArgs = [...baseArgs, '-vf', vfParts.join(','), ...afArgs, ...videoArgs, ...audioArgs, outputPath];

  try {
    await execFileAsync(bin, softwareArgs, { timeout: 90000 });
    const stat = fs.statSync(outputPath);
    return { ok: true, sizeBytes: stat.size, silenceTrimmedSegments, effectsApplied: mappedEffects.length };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'FFmpeg transcode failed' };
  }
}

export interface StorageOptimizeSummary {
  savedBytes: number;
  optimizedCaptures: number;
  optimizedRecordings: number;
  deduplicatedOriginals: number;
}

export async function optimizeExistingLibraryStorage(
  db: DatabaseSync,
  dataDir: string,
): Promise<StorageOptimizeSummary> {
  let savedBytes = 0;
  let optimizedCaptures = 0;
  let optimizedRecordings = 0;
  let deduplicatedOriginals = 0;
  const now = new Date().toISOString();

  // 1. Deduplicate identical original_file_path copies and losslessly optimize PNG captures
  const captures = db
    .prepare('SELECT id, file_path, original_file_path, mime_type FROM captures WHERE is_trashed = 0')
    .all() as Array<{ id: string; file_path: string; original_file_path: string | null; mime_type: string }>;

  for (const cap of captures) {
    let currentPath = cap.file_path;
    let currentOrig = cap.original_file_path;
    let currentMime = cap.mime_type;

    if (currentOrig && currentOrig !== currentPath) {
      try {
        const absMain = resolveSafeDataPath(dataDir, currentPath);
        const absOrig = resolveSafeDataPath(dataDir, currentOrig);
        if (fs.existsSync(absMain) && fs.existsSync(absOrig)) {
          const sMain = fs.statSync(absMain).size;
          const sOrig = fs.statSync(absOrig).size;
          if (sMain === sOrig && sha256File(absMain) === sha256File(absOrig)) {
            db.prepare('UPDATE captures SET original_file_path = ?, updated_at = ? WHERE id = ?').run(currentPath, now, cap.id);
            if (unlinkSafe(absOrig)) {
              savedBytes += sOrig;
              deduplicatedOriginals++;
            }
            currentOrig = currentPath;
          }
        }
      } catch {
        // skip safely
      }
    }

    if (currentMime === 'image/png') {
      try {
        const absMain = resolveSafeDataPath(dataDir, currentPath);
        if (fs.existsSync(absMain)) {
          const res = await optimizeImageAsset(absMain, currentMime, { allowWebpConversion: true });
          if (res.optimized) {
            const newRel = path.posix.join('captures', path.basename(res.absPath));
            const newOrig = currentOrig === currentPath ? newRel : currentOrig;
            db.prepare(
              'UPDATE captures SET file_path = ?, original_file_path = ?, file_size_bytes = ?, mime_type = ?, checksum = ?, updated_at = ? WHERE id = ?',
            ).run(newRel, newOrig, res.sizeBytes, res.mimeType, res.checksum, now, cap.id);
            savedBytes += res.savedBytes;
            optimizedCaptures++;
          }
        }
      } catch {
        // skip safely
      }
    }
  }

  // 2. Smartly optimize WebM recordings with VP9 CRF 30 + Opus 64kbps
  const recordings = db
    .prepare("SELECT id, file_path FROM recordings WHERE is_trashed = 0 AND file_path LIKE '%.webm'")
    .all() as Array<{ id: string; file_path: string }>;

  for (const rec of recordings) {
    try {
      const abs = resolveSafeDataPath(dataDir, rec.file_path);
      if (fs.existsSync(abs)) {
        const res = await optimizeRecordingAsset(abs);
        if (res.optimized) {
          db.prepare('UPDATE recordings SET file_size_bytes = ?, updated_at = ? WHERE id = ?').run(res.sizeBytes, now, rec.id);
          savedBytes += res.savedBytes;
          optimizedRecordings++;
        }
      }
    } catch {
      // skip safely
    }
  }

  return { savedBytes, optimizedCaptures, optimizedRecordings, deduplicatedOriginals };
}

export interface StorageAuditReport {
  freeBytes: number;
  orphanFiles: string[];
  missingFiles: string[];
  tempFiles: string[];
  trashedCaptures: number;
  trashedRecordings: number;
}

export function auditStorage(db: DatabaseSync, dataDir: string): StorageAuditReport {
  const dirs = getDataDirectories(dataDir);
  let freeBytes = 0;
  try {
    const stats = fs.statfsSync(dataDir);
    freeBytes = Number(stats.bavail) * Number(stats.bsize);
  } catch {
    freeBytes = 0;
  }

  const capRows = db.prepare('SELECT file_path, original_file_path, is_trashed FROM captures').all() as Array<{
    file_path: string;
    original_file_path: string | null;
    is_trashed: number;
  }>;
  const recRows = db.prepare('SELECT id, file_path, is_trashed FROM recordings').all() as Array<{
    id: string;
    file_path: string;
    is_trashed: number;
  }>;

  const referenced = new Set<string>();
  const missingFiles: string[] = [];

  for (const r of capRows) {
    referenced.add(r.file_path);
    if (r.original_file_path) referenced.add(r.original_file_path);
    try {
      if (!fs.existsSync(resolveSafeDataPath(dataDir, r.file_path))) missingFiles.push(r.file_path);
    } catch {
      missingFiles.push(r.file_path);
    }
  }
  for (const r of recRows) {
    referenced.add(r.file_path);
    referenced.add(path.posix.join('recordings', `${r.id}_export.mp4`));
    try {
      if (!fs.existsSync(resolveSafeDataPath(dataDir, r.file_path))) missingFiles.push(r.file_path);
    } catch {
      missingFiles.push(r.file_path);
    }
  }

  const orphanFiles: string[] = [];
  const tempFiles: string[] = [];
  for (const sub of ['captures', 'recordings'] as const) {
    const dir = dirs[sub];
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      const rel = path.posix.join(sub, file);
      if (file.endsWith('.tmp')) {
        tempFiles.push(rel);
      } else if (!referenced.has(rel)) {
        orphanFiles.push(rel);
      }
    }
  }

  return {
    freeBytes,
    orphanFiles,
    missingFiles,
    tempFiles,
    trashedCaptures: capRows.filter((c) => c.is_trashed === 1).length,
    trashedRecordings: recRows.filter((r) => r.is_trashed === 1).length,
  };
}

export function cleanupStorage(
  db: DatabaseSync,
  dataDir: string,
  options: { purgeTrash?: boolean; removeOrphans?: boolean },
): { removedFiles: number; purgedRows: number } {
  const audit = auditStorage(db, dataDir);
  let removedFiles = 0;
  let purgedRows = 0;

  for (const tmp of audit.tempFiles) {
    if (unlinkSafeDataPath(dataDir, tmp)) removedFiles++;
  }

  if (options.removeOrphans) {
    for (const orph of audit.orphanFiles) {
      if (unlinkSafeDataPath(dataDir, orph)) removedFiles++;
    }
  }

  if (options.purgeTrash) {
    const trashedCaps = db
      .prepare('SELECT id, file_path, original_file_path FROM captures WHERE is_trashed = 1')
      .all() as Array<{ id: string; file_path: string; original_file_path: string | null }>;
    for (const c of trashedCaps) {
      if (unlinkSafeDataPath(dataDir, c.file_path)) removedFiles++;
      if (c.original_file_path && c.original_file_path !== c.file_path) {
        if (unlinkSafeDataPath(dataDir, c.original_file_path)) removedFiles++;
      }
      db.prepare('DELETE FROM captures WHERE id = ?').run(c.id);
      deleteFtsEntry(db, c.id, 'capture');
      purgedRows++;
    }

    const trashedRecs = db
      .prepare('SELECT id, file_path FROM recordings WHERE is_trashed = 1')
      .all() as Array<{ id: string; file_path: string }>;
    for (const r of trashedRecs) {
      if (unlinkSafeDataPath(dataDir, r.file_path)) removedFiles++;
      if (unlinkSafeDataPath(dataDir, path.posix.join('recordings', `${r.id}_export.mp4`))) removedFiles++;
      db.prepare('DELETE FROM recordings WHERE id = ?').run(r.id);
      deleteFtsEntry(db, r.id, 'recording');
      purgedRows++;
    }
  }

  return { removedFiles, purgedRows };
}

/**
 * Muxes a real Linux system-audio monitor track (Ogg/Opus) into an existing WebM recording.
 * If the recording already contains a mic audio track, mixes both cleanly with FFmpeg `amix`.
 */
export async function muxAudioIntoVideo(
  videoPath: string,
  systemAudioPath: string,
  outputPath: string,
): Promise<{ ok: true; sizeBytes: number } | { ok: false; error: string }> {
  const probe = await probeMediaEncoders();
  const bin = probe.ffmpegAvailable ? probe.ffmpegPath : '/usr/bin/ffmpeg';
  const hasExistingAudio = await probeHasAudioStream(videoPath);

  const baseMuxArgs = hasExistingAudio
    ? [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', videoPath,
        '-i', systemAudioPath,
        '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=first:dropout_transition=2[outa]',
        '-map', '0:v:0',
        '-map', '[outa]',
        '-c:v', 'copy',
        '-c:a', 'libopus',
        '-b:a', '96k',
        outputPath,
      ]
    : [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', videoPath,
        '-i', systemAudioPath,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', 'copy',
        outputPath,
      ];

  try {
    await execFileAsync(bin, baseMuxArgs, { timeout: 60000 });
    const stat = fs.statSync(outputPath);
    return { ok: true, sizeBytes: stat.size };
  } catch (err) {
    if (!hasExistingAudio) {
      // Fallback: re-encode audio to libopus when source audio codec differs from container expectations
      try {
        await execFileAsync(
          bin,
          [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', videoPath,
            '-i', systemAudioPath,
            '-map', '0:v:0',
            '-map', '1:a:0',
            '-c:v', 'copy',
            '-c:a', 'libopus',
            '-b:a', '96k',
            outputPath,
          ],
          { timeout: 60000 },
        );
        const stat = fs.statSync(outputPath);
        return { ok: true, sizeBytes: stat.size };
      } catch (retryErr) {
        return { ok: false, error: retryErr instanceof Error ? retryErr.message : 'FFmpeg system-audio mux failed' };
      }
    }
    return { ok: false, error: err instanceof Error ? err.message : 'FFmpeg system-audio mux failed' };
  }
}
