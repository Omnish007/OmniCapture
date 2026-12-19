import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';

const execFileAsync = promisify(execFile);

export interface OcrResult {
  text: string;
  confidence: number;
  wordsCount: number;
  durationMs: number;
  engine: 'tesseract-5-best-int';
  invertedDarkBg: boolean;
}

let workerPromise: Promise<Worker> | null = null;
let workerQueue: Promise<unknown> = Promise.resolve();

function getFfmpegBin(): string {
  return fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : 'ffmpeg';
}

function getFfprobeBin(): string {
  return fs.existsSync('/usr/bin/ffprobe') ? '/usr/bin/ffprobe' : 'ffprobe';
}

function resolveAppBaseDir(): string {
  if (typeof __dirname !== 'undefined') return __dirname;
  try {
    return path.dirname(new URL(import.meta.url).pathname);
  } catch {
    return process.cwd();
  }
}

function resolveOcrLangPath(): string {
  const baseDir = resolveAppBaseDir();
  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  const candidates = [
    process.env.OMNICAPTURE_TESSDATA_DIR,
    path.resolve(process.cwd(), 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    path.resolve(baseDir, '..', '..', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    path.resolve(baseDir, '..', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    ...(typeof resourcesPath === 'string'
      ? [
          path.join(resourcesPath, 'app.asar.unpacked', 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
          path.join(resourcesPath, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
        ]
      : []),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0] ?? path.resolve(process.cwd(), 'node_modules/@tesseract.js-data/eng/4.0.0_best_int');
}

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    const langPath = resolveOcrLangPath();
    const dataRoot = process.env.OMNICAPTURE_DATA_DIR ?? path.resolve(process.cwd(), 'data');
    const cachePath = path.join(dataRoot, 'ocr-cache');
    fs.mkdirSync(cachePath, { recursive: true });
    workerPromise = createWorker('eng', OEM.LSTM_ONLY, {
      langPath,
      cachePath,
      gzip: true,
      logger: () => {
        // Silent in production
      },
    }).then(async (worker) => {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: '1',
      });
      return worker;
    });
  }
  return workerPromise;
}

async function probeImageMeta(filePath: string): Promise<{ width: number; height: number; meanLuma: number }> {
  let width = 1280;
  let height = 720;
  try {
    const { stdout } = await execFileAsync(
      getFfprobeBin(),
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', filePath],
      { timeout: 4000 },
    );
    const parsed = JSON.parse(stdout) as { streams?: Array<{ width?: number; height?: number }> };
    if (parsed.streams?.[0]?.width) width = parsed.streams[0].width;
    if (parsed.streams?.[0]?.height) height = parsed.streams[0].height;
  } catch {
    // Keep sensible defaults
  }

  let meanLuma = 200;
  try {
    const { stdout } = await execFileAsync(
      getFfmpegBin(),
      [
        '-hide_banner',
        '-i',
        filePath,
        '-vf',
        'scale=120:-1,format=gray,metadata=print:key=lavfi.signalstats.YAVG',
        '-f',
        'null',
        '-',
      ],
      { timeout: 4000 },
    );
    const match = /lavfi\.signalstats\.YAVG=([0-9.]+)/.exec(stdout);
    if (match) meanLuma = Number(match[1]);
  } catch {
    // Fallback: estimate dark/light from pixel stats via signalstats stderr
    try {
      const result = await execFileAsync(
        getFfmpegBin(),
        ['-hide_banner', '-i', filePath, '-vf', 'scale=64:-1,format=gray,signalstats,metadata=print', '-f', 'null', '-'],
        { timeout: 4000 },
      );
      const combined = `${result.stdout}\n${result.stderr}`;
      const match = /lavfi\.signalstats\.YAVG=([0-9.]+)/.exec(combined);
      if (match) meanLuma = Number(match[1]);
    } catch {
      meanLuma = 200;
    }
  }
  return { width, height, meanLuma };
}

async function preprocessImageForOcr(inputPath: string): Promise<{ outputPath: string; invertedDarkBg: boolean }> {
  const { width, meanLuma } = await probeImageMeta(inputPath);
  const invertedDarkBg = meanLuma < 112;
  const scaleFactor = width < 900 ? 3 : width < 1500 ? 2 : 1;

  const filters: string[] = [];
  if (scaleFactor > 1) {
    filters.push(`scale=iw*${scaleFactor}:ih*${scaleFactor}:flags=lanczos`);
  }
  filters.push('format=gray');
  if (invertedDarkBg) {
    filters.push('negate');
  }
  filters.push('eq=contrast=1.32:brightness=0.03');

  const tmpOut = path.join(os.tmpdir(), `omnicap_ocr_${crypto.randomUUID().slice(0, 8)}.png`);
  try {
    await execFileAsync(
      getFfmpegBin(),
      ['-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath, '-vf', filters.join(','), '-frames:v', '1', tmpOut],
      { timeout: 10000 },
    );
    return { outputPath: tmpOut, invertedDarkBg };
  } catch {
    return { outputPath: inputPath, invertedDarkBg: false };
  }
}

export async function extractTextFromFile(inputPath: string): Promise<OcrResult> {
  const startedAt = Date.now();
  const { outputPath, invertedDarkBg } = await preprocessImageForOcr(inputPath);

  const runTask = async (): Promise<OcrResult> => {
    try {
      const worker = await getOcrWorker();
      const { data } = await worker.recognize(outputPath);
      const text = (data.text || '')
        .split(/\r?\n/)
        .map((line) => line.replace(/\s+$/g, ''))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      const wordsCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
      return {
        text,
        confidence: Math.max(0, Math.min(100, Math.round(data.confidence || 0))),
        wordsCount,
        durationMs: Date.now() - startedAt,
        engine: 'tesseract-5-best-int',
        invertedDarkBg,
      };
    } finally {
      if (outputPath !== inputPath && fs.existsSync(outputPath)) {
        try {
          fs.unlinkSync(outputPath);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  };

  // Serialize recognize calls through a single reusable LSTM worker
  const resultPromise = workerQueue.then(runTask, runTask);
  workerQueue = resultPromise.catch(() => undefined);
  return resultPromise;
}

export async function extractTextFromDataUrl(dataUrl: string): Promise<OcrResult> {
  const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid image data URL for OCR extraction.');
  }
  const ext = match[1].includes('jpeg') ? 'jpg' : match[1].includes('webp') ? 'webp' : 'png';
  const tmpInput = path.join(os.tmpdir(), `omnicap_src_${crypto.randomUUID().slice(0, 8)}.${ext}`);
  fs.writeFileSync(tmpInput, Buffer.from(match[2], 'base64'));
  try {
    return await extractTextFromFile(tmpInput);
  } finally {
    if (fs.existsSync(tmpInput)) {
      try {
        fs.unlinkSync(tmpInput);
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

export async function terminateOcrWorker(): Promise<void> {
  if (workerPromise) {
    try {
      const worker = await workerPromise;
      await worker.terminate();
    } catch {
      // ignore
    }
    workerPromise = null;
  }
}
