import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { DatabaseSync } from 'node:sqlite';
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

export async function transcodeToMp4(
  inputPath: string,
  outputPath: string,
  trimStartSec?: number,
  trimEndSec?: number,
  keptSegments?: Array<{ startMs: number; endMs: number }>,
  codec: 'h264' | 'hevc' = 'h264',
): Promise<{ ok: true; sizeBytes: number } | { ok: false; error: string }> {
  const probe = await probeMediaEncoders();
  const bin = probe.ffmpegAvailable ? probe.ffmpegPath : '/usr/bin/ffmpeg';
  const hasAudio = await probeHasAudioStream(inputPath);

  const useHevc = codec === 'hevc' && probe.encoders.includes('libx265');
  const videoArgs = useHevc
    ? ['-c:v', 'libx265', '-preset', 'medium', '-crf', '20', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p', '-g', '120', '-movflags', '+faststart']
    : ['-c:v', 'libx264', '-preset', 'fast', '-tune', 'stillimage', '-crf', '18', '-pix_fmt', 'yuv420p', '-g', '120', '-movflags', '+faststart'];
  const audioArgs = hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an'];

  const validSegments = (keptSegments ?? []).filter((s) => s.endMs - s.startMs >= 100);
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

    const concatFilter = hasAudio
      ? `${concatInputs.join('')}concat=n=${validSegments.length}:v=1:a=1[cv][outa];[cv]fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2[outv]`
      : `${concatInputs.join('')}concat=n=${validSegments.length}:v=1:a=0[cv];[cv]fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2[outv]`;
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
      await execFileAsync(bin, cutArgs, { timeout: 60000 });
      const stat = fs.statSync(outputPath);
      return { ok: true, sizeBytes: stat.size };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'FFmpeg multi-cut transcode failed' };
    }
  }

  const effectiveStart = validSegments.length === 1 ? validSegments[0].startMs / 1000 : trimStartSec;
  const effectiveEnd = validSegments.length === 1 ? validSegments[0].endMs / 1000 : trimEndSec;

  const baseArgs: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];
  if (typeof effectiveStart === 'number' && effectiveStart > 0) {
    baseArgs.push('-ss', String(effectiveStart));
  }
  baseArgs.push('-i', inputPath);
  if (typeof effectiveEnd === 'number' && effectiveEnd > (effectiveStart ?? 0)) {
    baseArgs.push('-to', String(effectiveEnd - (effectiveStart ?? 0)));
  }

  // Kooha pipeline.rs parity: libx264/libx265 require even dimensions (prevents odd-region transcode crashes).
  const softwareArgs = [...baseArgs, '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', ...videoArgs, ...audioArgs, outputPath];

  try {
    await execFileAsync(bin, softwareArgs, { timeout: 45000 });
    const stat = fs.statSync(outputPath);
    return { ok: true, sizeBytes: stat.size };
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
