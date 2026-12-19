import type { AnnotationObject, ExportConfig, PrivacyMask, Rect } from '../shared/contracts';
import { applyPrivacyMasksBatch, getContrastTextColor, isLightColor, parseHexColor } from '../shared/pixelFilters';
import { exportCanvasToPdfBlob } from './pdfExporter';

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for processing'));
    img.src = src;
  });
}

export function renderWorkspaceBackdropCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#eef2f7');
  bg.addColorStop(1, '#e2e8f0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, 32);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Activities', 16, 20);
  ctx.fillText('Dec 18  05:20', width / 2 - 42, 20);
  ctx.fillStyle = '#60a5fa';
  ctx.fillText('OmniCapture', width - 110, 20);

  const winX = Math.round(width * 0.08);
  const winY = 64;
  const winW = Math.round(width * 0.56);
  const winH = Math.round(height * 0.74);

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(winX, winY, winW, winH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(winX + 1, winY + 1, winW - 2, 42);
  ctx.fillStyle = '#0f172a';
  ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Service Credentials & Gateway Logs', winX + 20, winY + 26);

  const rows = [
    { label: 'Environment', value: 'production-eu-west-1', sensitive: false },
    { label: 'Webhook Secret', value: 'whsec_demo_placeholder_redaction_test', sensitive: true },
    { label: 'Bearer API Key', value: 'tok_demo_placeholder_redact_me_0000', sensitive: true },
    { label: 'Database Path', value: '/var/lib/omnicapture/omnicapture.db', sensitive: false },
    { label: 'Session Protocol', value: 'Ubuntu 24.04 · Wayland / PipeWire', sensitive: false },
  ];

  rows.forEach((row, idx) => {
    const ry = winY + 68 + idx * 54;
    ctx.fillStyle = row.sensitive ? '#fef3c7' : '#f8fafc';
    ctx.strokeStyle = row.sensitive ? '#f59e0b' : '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(winX + 20, ry, winW - 40, 42, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '500 12px "DM Sans", sans-serif';
    ctx.fillText(row.label, winX + 34, ry + 25);

    ctx.fillStyle = row.sensitive ? '#92400e' : '#0f172a';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillText(row.value, winX + 180, ry + 25);
  });

  const termX = winX + winW + 24;
  const termY = 96;
  const termW = Math.max(240, width - termX - 48);
  const termH = Math.round(height * 0.62);

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(termX, termY, termW, termH, 10);
  ctx.fill();

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(termX, termY, termW, 34);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 12px "JetBrains Mono", monospace';
  ctx.fillText('bash — diagnostics', termX + 16, termY + 21);

  const termLines = [
    '$ omnicapture --check-portals',
    '✓ org.freedesktop.portal.Screenshot',
    '✓ org.freedesktop.portal.ScreenCast',
    '✓ SQLite WAL + FTS5 ready',
    '✓ API_TOKEN=tok_demo_88219a0c',
    'Ready for region selection...',
  ];
  termLines.forEach((line, i) => {
    ctx.fillStyle = line.startsWith('✓') ? '#4ade80' : '#e2e8f0';
    ctx.font = '400 12px "JetBrains Mono", monospace';
    ctx.fillText(line, termX + 16, termY + 62 + i * 24);
  });

  return canvas;
}

export function drawAnnotationObject(
  ctx: CanvasRenderingContext2D,
  obj: AnnotationObject,
  baseCanvas?: HTMLCanvasElement,
): void {
  ctx.save();
  ctx.globalAlpha = obj.opacity ?? 1;
  ctx.strokeStyle = obj.color;
  ctx.fillStyle = obj.fillColor ?? obj.color;
  ctx.lineWidth = obj.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (obj.type) {
    case 'rect':
      ctx.strokeRect(obj.x, obj.y, obj.width, obj.height);
      break;
    case 'rounded_rect':
      ctx.beginPath();
      ctx.roundRect(obj.x, obj.y, obj.width, obj.height, obj.cornerRadius ?? 10);
      ctx.stroke();
      break;
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse(
        obj.x + obj.width / 2,
        obj.y + obj.height / 2,
        Math.abs(obj.width / 2),
        Math.abs(obj.height / 2),
        0, 0, Math.PI * 2,
      );
      ctx.stroke();
      break;
    case 'line':
    case 'arrow':
    case 'double_arrow': {
      const x1 = obj.x;
      const y1 = obj.y;
      const x2 = obj.x2 ?? obj.x + obj.width;
      const y2 = obj.y2 ?? obj.y + obj.height;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      const drawHead = (fx: number, fy: number, tx: number, ty: number) => {
        const angle = Math.atan2(ty - fy, tx - fx);
        const headLen = Math.max(10, obj.strokeWidth * 3.8);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - headLen * Math.cos(angle - Math.PI / 6), ty - headLen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - headLen * Math.cos(angle + Math.PI / 6), ty - headLen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      };
      if (obj.type === 'arrow' || obj.type === 'double_arrow') drawHead(x1, y1, x2, y2);
      if (obj.type === 'double_arrow') drawHead(x2, y2, x1, y1);
      break;
    }
    case 'pen':
    case 'highlighter': {
      const pts = obj.points ?? [];
      if (pts.length > 0) {
        if (obj.type === 'highlighter') {
          ctx.globalAlpha = 0.36;
          ctx.lineWidth = Math.max(14, obj.strokeWidth * 4);
        }
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      break;
    }
    case 'text':
    case 'callout': {
      const text = obj.text || (obj.type === 'callout' ? 'Callout note' : 'Label');
      const fontSize = obj.fontSize || 16;
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
      const metrics = ctx.measureText(text);
      const padX = 12;
      const padY = 7;
      const boxW = metrics.width + padX * 2;
      const boxH = fontSize + padY * 2;
      const bgColor = obj.fillColor ?? obj.color ?? 'rgba(15, 23, 42, 0.9)';
      ctx.fillStyle = bgColor;
      ctx.beginPath();
      ctx.roundRect(obj.x, obj.y, boxW, boxH, 8);
      ctx.fill();
      if (obj.type === 'callout') {
        ctx.beginPath();
        ctx.moveTo(obj.x + 14, obj.y + boxH);
        ctx.lineTo(obj.x + 6, obj.y + boxH + 12);
        ctx.lineTo(obj.x + 26, obj.y + boxH);
        ctx.closePath();
        ctx.fill();
      }
      // Auto-select readable foreground contrast for light swatches (e.g. white, bright yellow)
      const useDarkText = isLightColor(bgColor);
      if (useDarkText) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = getContrastTextColor(bgColor);
      ctx.fillText(text, obj.x + padX, obj.y + fontSize + padY - 3);
      break;
    }
    case 'step': {
      const r = 15;
      const badgeColor = obj.color || '#2563EB';
      ctx.fillStyle = badgeColor;
      ctx.beginPath();
      ctx.arc(obj.x, obj.y, r, 0, Math.PI * 2);
      ctx.fill();
      if (isLightColor(badgeColor)) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.18)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = getContrastTextColor(badgeColor);
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(obj.stepNumber ?? 1), obj.x, obj.y + 1);
      break;
    }
    case 'spotlight': {
      const w = ctx.canvas.width;
      const h = ctx.canvas.height;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.rect(obj.x, obj.y, obj.width, obj.height);
      ctx.fill('evenodd');
      ctx.strokeStyle = obj.color || '#f59e0b';
      ctx.lineWidth = 2;
      ctx.strokeRect(obj.x, obj.y, obj.width, obj.height);
      break;
    }
    case 'magnifier': {
      if (baseCanvas && Math.abs(obj.width) > 12) {
        const radius = Math.max(24, Math.min(140, Math.round(Math.max(Math.abs(obj.width), Math.abs(obj.height)) / 2)));
        const cx = obj.x + obj.width / 2;
        const cy = obj.y + obj.height / 2;
        const zoom = obj.zoomFactor ?? 2;
        const srcSize = (radius * 2) / zoom;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(baseCanvas, cx - srcSize / 2, cy - srcSize / 2, srcSize, srcSize, cx - radius, cy - radius, radius * 2, radius * 2);
        ctx.restore();
        ctx.strokeStyle = obj.color || '#2563EB';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

export function composeCroppedCaptureCanvas(
  sourceCanvas: HTMLCanvasElement,
  cropRect: Rect,
  masks: PrivacyMask[],
  annotations: AnnotationObject[] = [],
  exportConfig?: Partial<ExportConfig>,
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const w = Math.max(1, Math.round(cropRect.width));
  const h = Math.max(1, Math.round(cropRect.height));
  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const wctx = work.getContext('2d', { willReadFrequently: masks.length > 0 || annotations.some((a) => a.type === 'blur' || a.type === 'pixelate' || a.type === 'redact') });
  if (!wctx) {
    return { canvas: sourceCanvas, width: w, height: h };
  }

  wctx.drawImage(sourceCanvas, cropRect.x, cropRect.y, w, h, 0, 0, w, h);

  const allMasks: PrivacyMask[] = [...masks];
  for (const a of annotations) {
    if (a.type === 'blur' || a.type === 'pixelate' || a.type === 'redact') {
      allMasks.push({
        id: a.id,
        type: a.type,
        shape: 'rect',
        rect: {
          x: a.width < 0 ? a.x + a.width : a.x,
          y: a.height < 0 ? a.y + a.height : a.y,
          width: Math.abs(a.width),
          height: Math.abs(a.height),
        },
        brushSize: 24,
        blurRadius: a.blurRadius ?? 14,
        pixelSize: a.pixelSize ?? 16,
        feather: 0,
        fillColor: a.fillColor ?? '#09090B',
        opacity: a.type === 'redact' ? 1 : (a.opacity ?? 1),
      });
    }
  }

  if (allMasks.length > 0) {
    const imgData = wctx.getImageData(0, 0, w, h);
    applyPrivacyMasksBatch(imgData.data, w, h, allMasks, { x: cropRect.x, y: cropRect.y });
    wctx.putImageData(imgData, 0, 0);
  }

  const needsSnapshot = annotations.some((a) => a.type === 'magnifier');
  let baseSnapshot: HTMLCanvasElement | undefined;
  if (needsSnapshot) {
    baseSnapshot = document.createElement('canvas');
    baseSnapshot.width = w;
    baseSnapshot.height = h;
    baseSnapshot.getContext('2d')?.drawImage(work, 0, 0);
  }

  for (const ann of annotations) {
    if (ann.type === 'blur' || ann.type === 'pixelate' || ann.type === 'redact') continue;
    drawAnnotationObject(wctx, ann, baseSnapshot);
  }

  if (exportConfig?.watermarkText?.trim()) {
    wctx.save();
    wctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    wctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
    wctx.textAlign = 'right';
    wctx.fillText(exportConfig.watermarkText.trim(), w - 16, h - 14);
    wctx.restore();
  }

  const scale = exportConfig?.scaleMultiplier ?? 1;
  const padding = exportConfig?.padding ?? 0;
  const radius = (exportConfig?.roundedCorners ?? 0) * scale;

  // Fast path: skip allocating a second canvas when no framing, scaling, or rounding is requested
  if (scale === 1 && padding === 0 && radius === 0) {
    return { canvas: work, width: w, height: h };
  }

  const outW = Math.round((w + padding * 2) * scale);
  const outH = Math.round((h + padding * 2) * scale);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) return { canvas: work, width: w, height: h };

  if (padding > 0) {
    octx.fillStyle = exportConfig?.background && exportConfig.background !== 'transparent' ? exportConfig.background : '#e2e8f0';
    octx.fillRect(0, 0, out.width, out.height);
    if (exportConfig?.shadow) {
      octx.shadowColor = 'rgba(15, 23, 42, 0.22)';
      octx.shadowBlur = 24 * scale;
      octx.shadowOffsetY = 10 * scale;
    }
  }

  const padScaled = padding * scale;
  const drawW = w * scale;
  const drawH = h * scale;
  if (radius > 0) {
    octx.save();
    octx.beginPath();
    octx.roundRect(padScaled, padScaled, drawW, drawH, radius);
    octx.clip();
    octx.drawImage(work, padScaled, padScaled, drawW, drawH);
    octx.restore();
  } else {
    octx.drawImage(work, padScaled, padScaled, drawW, drawH);
  }

  return { canvas: out, width: out.width, height: out.height };
}

export function composeCroppedCapture(
  sourceCanvas: HTMLCanvasElement,
  cropRect: Rect,
  masks: PrivacyMask[],
  annotations: AnnotationObject[] = [],
  exportConfig?: Partial<ExportConfig>,
): { dataUrl: string; width: number; height: number; pdfBlob?: Blob } {
  const { canvas, width, height } = composeCroppedCaptureCanvas(sourceCanvas, cropRect, masks, annotations, exportConfig);
  const format = exportConfig?.format ?? 'png';
  const quality = exportConfig?.quality ?? 0.94;
  const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const pdfBlob = format === 'pdf' ? exportCanvasToPdfBlob(canvas, quality) : undefined;
  return {
    dataUrl: mime === 'image/png' ? canvas.toDataURL(mime) : canvas.toDataURL(mime, quality),
    width,
    height,
    pdfBlob,
  };
}

export function transformImageToCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  opts: { rotateDeg?: number; flipH?: boolean; flipV?: boolean; cropRect?: Rect | null },
): HTMLCanvasElement {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const crop = opts.cropRect ?? { x: 0, y: 0, width: srcW, height: srcH };
  const cw = Math.max(1, Math.round(crop.width));
  const ch = Math.max(1, Math.round(crop.height));
  const swap = (opts.rotateDeg ?? 0) % 180 !== 0;

  const out = document.createElement('canvas');
  out.width = swap ? ch : cw;
  out.height = swap ? cw : ch;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  ctx.save();
  ctx.translate(out.width / 2, out.height / 2);
  if (opts.rotateDeg) ctx.rotate((opts.rotateDeg * Math.PI) / 180);
  ctx.scale(opts.flipH ? -1 : 1, opts.flipV ? -1 : 1);
  ctx.drawImage(source, crop.x, crop.y, cw, ch, -cw / 2, -ch / 2, cw, ch);
  ctx.restore();
  return out;
}

export function sampleCanvasPixelColor(canvas: HTMLCanvasElement, x: number, y: number): { hex: string; rgb: string } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { hex: '#0F172A', rgb: 'rgb(15, 23, 42)' };
  const px = Math.max(0, Math.min(canvas.width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(canvas.height - 1, Math.round(y)));
  const d = ctx.getImageData(px, py, 1, 1).data;
  const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  return { hex, rgb: `rgb(${d[0]}, ${d[1]}, ${d[2]})` };
}

export async function verifyFlattenedRedactionDataUrl(
  dataUrl: string,
  localRect: Rect,
  expectedHex = '#09090B',
): Promise<boolean> {
  const img = await loadImageElement(dataUrl);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(img, 0, 0);
  const [er, eg, eb] = parseHexColor(expectedHex);
  const rx = Math.max(0, Math.round(localRect.x));
  const ry = Math.max(0, Math.round(localRect.y));
  const rw = Math.min(c.width - rx, Math.round(localRect.width));
  const rh = Math.min(c.height - ry, Math.round(localRect.height));
  if (rw <= 0 || rh <= 0) return false;
  const px = ctx.getImageData(rx, ry, rw, rh).data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i] !== er || px[i + 1] !== eg || px[i + 2] !== eb || px[i + 3] !== 255) return false;
  }
  return true;
}
