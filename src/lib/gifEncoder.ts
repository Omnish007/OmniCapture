export interface GifFrameInput {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  delayCs: number; // 1/100th second
}

function buildWebSafePalette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        pal[idx++] = r * 51;
        pal[idx++] = g * 51;
        pal[idx++] = b * 51;
      }
    }
  }
  return pal;
}

function quantizeRgbaToPaletteIndices(data: Uint8ClampedArray, pixelCount: number): Uint8Array {
  const out = new Uint8Array(pixelCount);
  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    const r = Math.min(5, Math.round(data[p] / 51));
    const g = Math.min(5, Math.round(data[p + 1] / 51));
    const b = Math.min(5, Math.round(data[p + 2] / 51));
    out[i] = r * 36 + g * 6 + b;
  }
  return out;
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  const bytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const writeBits = (code: number, size: number) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  let dict = new Map<number, number>();
  const resetDict = () => {
    dict = new Map<number, number>();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  writeBits(clearCode, codeSize);
  resetDict();

  if (indices.length === 0) {
    writeBits(eoiCode, codeSize);
    if (bitCount > 0) bytes.push(bitBuf & 0xff);
    return new Uint8Array(bytes);
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const existing = dict.get(key);
    if (existing !== undefined) {
      prefix = existing;
    } else {
      writeBits(prefix, codeSize);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        writeBits(clearCode, codeSize);
        resetDict();
      }
      prefix = k;
    }
  }
  writeBits(prefix, codeSize);
  writeBits(eoiCode, codeSize);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);

  // Split into GIF sub-blocks (max 255 bytes each)
  const subBlocks: number[] = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const slice = bytes.slice(i, i + 255);
    subBlocks.push(slice.length, ...slice);
  }
  subBlocks.push(0); // block terminator
  return new Uint8Array(subBlocks);
}

export function encodeFramesToGif(frames: GifFrameInput[]): Blob {
  if (frames.length === 0) {
    throw new Error('At least one frame is required to encode GIF.');
  }
  const { width, height } = frames[0];
  const palette = buildWebSafePalette();
  const out: number[] = [];

  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  };
  const pushU16 = (v: number) => {
    out.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header & Logical Screen Descriptor
  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  out.push(0xf7, 0x00, 0x00); // Global Color Table flag=1, 8-bit color, size=256 (7 => 2^(7+1))
  for (let i = 0; i < palette.length; i++) out.push(palette[i]);

  // Netscape 2.0 infinite loop extension
  out.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  out.push(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const frame of frames) {
    // Graphic Control Extension
    out.push(0x21, 0xf9, 0x04, 0x00);
    pushU16(Math.max(2, frame.delayCs));
    out.push(0x00, 0x00);

    // Image Descriptor
    out.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    out.push(0x00);

    const indexed = quantizeRgbaToPaletteIndices(frame.data, width * height);
    const lzw = lzwEncode(indexed, 8);
    for (let i = 0; i < lzw.length; i++) out.push(lzw[i]);
  }

  out.push(0x3b); // GIF Trailer
  return new Blob([new Uint8Array(out)], { type: 'image/gif' });
}

export async function exportVideoToGifBlob(
  videoUrl: string,
  options: { fps: number; maxDurationSec: number; trimStartSec?: number; trimEndSec?: number; targetWidth?: number },
): Promise<Blob> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.src = videoUrl;

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('Could not load recording for GIF export.'));
  });

  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 3;
  const start = Math.max(0, options.trimStartSec ?? 0);
  const rawEnd = options.trimEndSec && options.trimEndSec > start ? Math.min(duration, options.trimEndSec) : duration;
  const end = Math.min(rawEnd, start + options.maxDurationSec);

  const w = Math.min(options.targetWidth ?? 480, video.videoWidth || 480);
  const h = Math.max(1, Math.round((w * (video.videoHeight || 270)) / Math.max(1, video.videoWidth || 480)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const stepSec = 1 / Math.max(4, Math.min(18, options.fps));
  const delayCs = Math.round(stepSec * 100);
  const frames: GifFrameInput[] = [];

  for (let t = start; t <= end; t += stepSec) {
    video.currentTime = t;
    await new Promise<void>((res) => {
      const done = () => res();
      video.onseeked = done;
      window.setTimeout(done, 120);
    });
    ctx.drawImage(video, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    frames.push({ data: new Uint8ClampedArray(imgData.data), width: w, height: h, delayCs });
    if (frames.length >= 120) break;
  }

  return encodeFramesToGif(frames);
}
