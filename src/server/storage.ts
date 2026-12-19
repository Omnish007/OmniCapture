import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';

export interface DataDirectories {
  root: string;
  captures: string;
  recordings: string;
  thumbnails: string;
  backups: string;
}

export function getDataDirectories(rootDir = path.resolve(process.cwd(), 'data')): DataDirectories {
  const dirs: DataDirectories = {
    root: rootDir,
    captures: path.join(rootDir, 'captures'),
    recordings: path.join(rootDir, 'recordings'),
    thumbnails: path.join(rootDir, 'thumbnails'),
    backups: path.join(rootDir, 'backups'),
  };
  for (const dir of Object.values(dirs)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dirs;
}

export function resolveSafeDataPath(rootDir: string, relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(rootDir, clean);
  const normalizedRoot = path.resolve(rootDir);
  if (!resolved.startsWith(normalizedRoot + path.sep) && resolved !== normalizedRoot) {
    throw new Error('Path traversal rejected');
  }
  return resolved;
}

export function atomicWriteFile(targetPath: string, data: Buffer | string): { sizeBytes: number; checksum: string } {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, targetPath);
  const checksum = crypto.createHash('sha256').update(buf).digest('hex');
  return { sizeBytes: buf.byteLength, checksum };
}

export function parseBase64DataUrl(dataUrl: string): { mimeType: string; buffer: Buffer } | null {
  if (!dataUrl.startsWith('data:')) return null;
  const marker = ';base64,';
  const idx = dataUrl.indexOf(marker);
  if (idx <= 5) return null;
  const header = dataUrl.slice(5, idx);
  const mimeType = header.split(';')[0]?.trim() || 'application/octet-stream';
  const payload = dataUrl.slice(idx + marker.length);
  if (!payload) return null;
  return { mimeType, buffer: Buffer.from(payload, 'base64') };
}

export function saveDataUrlAsset(
  rootDir: string,
  subDir: 'captures' | 'recordings' | 'thumbnails',
  filename: string,
  dataUrl: string,
): { relativePath: string; mimeType: string; sizeBytes: number; checksum: string } {
  const parsed = parseBase64DataUrl(dataUrl);
  if (!parsed) {
    throw new Error('Invalid base64 data URL payload');
  }
  const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, '_');
  const relativePath = path.posix.join(subDir, safeName);
  const absPath = resolveSafeDataPath(rootDir, relativePath);
  const { sizeBytes, checksum } = atomicWriteFile(absPath, parsed.buffer);
  return { relativePath, mimeType: parsed.mimeType, sizeBytes, checksum };
}

export function prepareAtomicDataFile(
  rootDir: string,
  subDir: 'captures' | 'recordings' | 'thumbnails',
  filename: string,
): { relativePath: string; absPath: string; tmpPath: string } {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, '_');
  const relativePath = path.posix.join(subDir, safeName);
  const absPath = resolveSafeDataPath(rootDir, relativePath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  return { relativePath, absPath, tmpPath };
}

export function saveBinaryBufferAsset(
  rootDir: string,
  subDir: 'captures' | 'recordings' | 'thumbnails',
  filename: string,
  buffer: Buffer,
): { relativePath: string; sizeBytes: number; checksum: string } {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, '_');
  const relativePath = path.posix.join(subDir, safeName);
  const absPath = resolveSafeDataPath(rootDir, relativePath);
  const { sizeBytes, checksum } = atomicWriteFile(absPath, buffer);
  return { relativePath, sizeBytes, checksum };
}

// CRC32 table for valid PNG chunk generation
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Generates a valid RGBA PNG buffer in pure Node.js so seeded desktop sample
 * captures exist as real PNG files on disk with zero external network fetches.
 */
export function generateSampleDesktopPng(
  width: number,
  height: number,
  palette: { bg: [number, number, number]; card: [number, number, number]; accent: [number, number, number]; bar: [number, number, number] },
): Buffer {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);

  const setPixel = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = y * stride + 1 + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
    raw[idx + 3] = a;
  };

  const fillRect = (rx: number, ry: number, rw: number, rh: number, r: number, g: number, b: number) => {
    const xEnd = Math.min(width, rx + rw);
    const yEnd = Math.min(height, ry + rh);
    for (let y = Math.max(0, ry); y < yEnd; y++) {
      for (let x = Math.max(0, rx); x < xEnd; x++) {
        setPixel(x, y, r, g, b, 255);
      }
    }
  };

  // Canvas background
  fillRect(0, 0, width, height, palette.bg[0], palette.bg[1], palette.bg[2]);
  // Top window chrome bar
  fillRect(0, 0, width, 44, palette.bar[0], palette.bar[1], palette.bar[2]);
  // Window control dots
  fillRect(20, 16, 12, 12, 239, 68, 68);
  fillRect(40, 16, 12, 12, 245, 158, 11);
  fillRect(60, 16, 12, 12, 34, 197, 94);

  // Left sidebar panel
  fillRect(24, 68, Math.round(width * 0.24), height - 92, palette.card[0], palette.card[1], palette.card[2]);
  // Main content panel
  const mainX = Math.round(width * 0.24) + 44;
  const mainW = width - mainX - 24;
  fillRect(mainX, 68, mainW, Math.round(height * 0.34), palette.card[0], palette.card[1], palette.card[2]);
  // Accent banner bar inside main panel
  fillRect(mainX + 24, 96, Math.round(mainW * 0.48), 18, palette.accent[0], palette.accent[1], palette.accent[2]);
  // Simulated text rows
  for (let row = 0; row < 4; row++) {
    const ry = 134 + row * 22;
    const rw = Math.round(mainW * (0.72 - row * 0.1));
    fillRect(mainX + 24, ry, rw, 10, 148, 163, 184);
  }
  // Lower grid cards
  const lowerY = 68 + Math.round(height * 0.34) + 20;
  const lowerH = height - lowerY - 24;
  const colW = Math.floor((mainW - 20) / 2);
  fillRect(mainX, lowerY, colW, lowerH, palette.card[0], palette.card[1], palette.card[2]);
  fillRect(mainX + colW + 20, lowerY, colW, lowerH, palette.card[0], palette.card[1], palette.card[2]);
  // Simulated credential/secret highlight box in lower right for redaction testing
  fillRect(mainX + colW + 40, lowerY + 28, Math.max(80, colW - 40), 28, 254, 243, 199);
  fillRect(mainX + colW + 48, lowerY + 37, Math.max(40, colW - 76), 10, 180, 83, 9);

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}
