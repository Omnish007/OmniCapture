import jsQR from 'jsqr';
import { loadImageElement } from './imageProcessor';

export interface ImageInspectionReport {
  width: number;
  height: number;
  qrPayload: string | null;
  dominantColors: string[];
  extractedTextHint: string;
}

export async function inspectImageLocally(src: string, existingTitle = '', sourceApp = ''): Promise<ImageInspectionReport> {
  const img = await loadImageElement(src);
  const w = img.naturalWidth || 1;
  const h = img.naturalHeight || 1;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { width: w, height: h, qrPayload: null, dominantColors: [], extractedTextHint: `${existingTitle} ${sourceApp}`.trim() };
  }
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, w, h);

  // 1. Offline QR decoding via jsQR
  let qrPayload: string | null = null;
  try {
    const code = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
    if (code?.data) qrPayload = code.data;
  } catch {
    qrPayload = null;
  }

  // 2. Dominant color histogram (sampled stride for speed)
  const counts = new Map<string, number>();
  const data = imageData.data;
  const stride = Math.max(4, Math.floor((w * h) / 2500)) * 4;
  for (let i = 0; i < data.length; i += stride) {
    if (data[i + 3] < 128) continue;
    const r = Math.min(255, Math.round(data[i] / 32) * 32);
    const g = Math.min(255, Math.round(data[i + 1] / 32) * 32);
    const b = Math.min(255, Math.round(data[i + 2] / 32) * 32);
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  const dominantColors = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([hex]) => hex);

  const hintParts = [existingTitle, sourceApp, `${w}x${h}`];
  if (qrPayload) hintParts.push(`QR:${qrPayload}`);

  return {
    width: w,
    height: h,
    qrPayload,
    dominantColors,
    extractedTextHint: hintParts.filter(Boolean).join(' · '),
  };
}
