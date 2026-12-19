import type { AnnotationObject, Point, PrivacyMask, Rect } from '../../shared/contracts';
import { getSelectionHandles } from '../../shared/domainLogic';
import { applyPrivacyMasksBatch } from '../../shared/pixelFilters';
import { drawAnnotationObject } from '../../lib/imageProcessor';

export function composeOverlaySourceCanvas(params: {
  src: HTMLCanvasElement;
  comp: HTMLCanvasElement;
  viewport: { width: number; height: number };
  selection: Rect | null;
  extraRegions: Rect[];
  masks: PrivacyMask[];
  annotations: AnnotationObject[];
}): void {
  const { src, comp, viewport, selection, extraRegions, masks, annotations } = params;
  const natW = src.width || viewport.width;
  const natH = src.height || viewport.height;
  if (comp.width !== natW || comp.height !== natH) {
    comp.width = natW;
    comp.height = natH;
  }
  const cctx = comp.getContext('2d', { willReadFrequently: masks.length > 0 });
  if (!cctx) return;

  // Keep composed buffer at FULL native physical resolution (1:1 copy — zero downscale blur!)
  cctx.setTransform(1, 0, 0, 1, 0, 0);
  cctx.drawImage(src, 0, 0);

  const sx = viewport.width > 0 ? natW / viewport.width : 1;
  const sy = viewport.height > 0 ? natH / viewport.height : 1;
  const activeRects = [...extraRegions, ...(selection && selection.width > 0 && selection.height > 0 ? [selection] : [])];

  if (activeRects.length > 0 && masks.length > 0) {
    const avg = (sx + sy) / 2;
    const scaledMasks: PrivacyMask[] = masks.map((m) => ({
      ...m,
      rect: {
        x: Math.round(m.rect.x * sx),
        y: Math.round(m.rect.y * sy),
        width: Math.max(1, Math.round(m.rect.width * sx)),
        height: Math.max(1, Math.round(m.rect.height * sy)),
      },
      points: m.points?.map((p) => ({ x: Math.round(p.x * sx), y: Math.round(p.y * sy) })),
      brushSize: Math.max(4, Math.round(m.brushSize * avg)),
      blurRadius: Math.max(2, Math.round(m.blurRadius * avg)),
      pixelSize: Math.max(4, Math.round(m.pixelSize * avg)),
      feather: Math.round(m.feather * avg),
    }));

    for (const region of activeRects) {
      const rx = Math.max(0, Math.round(region.x * sx));
      const ry = Math.max(0, Math.round(region.y * sy));
      const rw = Math.min(natW - rx, Math.round(region.width * sx));
      const rh = Math.min(natH - ry, Math.round(region.height * sy));
      if (rw > 0 && rh > 0) {
        const imgData = cctx.getImageData(rx, ry, rw, rh);
        applyPrivacyMasksBatch(imgData.data, rw, rh, scaledMasks, { x: rx, y: ry });
        cctx.putImageData(imgData, rx, ry);
      }
    }
  }

  if (activeRects.length > 0 && annotations.length > 0) {
    cctx.save();
    cctx.setTransform(sx, 0, 0, sy, 0, 0);
    cctx.beginPath();
    for (const r of activeRects) cctx.rect(r.x, r.y, r.width, r.height);
    cctx.clip();
    for (const ann of annotations) drawAnnotationObject(cctx, ann, comp);
    cctx.restore();
  }
}

export function renderOverlayDisplayFrame(params: {
  canvas: HTMLCanvasElement;
  comp: HTMLCanvasElement;
  viewport: { width: number; height: number };
  selection: Rect | null;
  extraRegions: Rect[];
  masks: PrivacyMask[];
  selectedMaskId: string | null;
  draftMaskId: string | null;
  pointerPos: Point;
  scrimOpacity: number;
}): void {
  const {
    canvas, comp, viewport, selection, extraRegions,
    masks, selectedMaskId, draftMaskId, pointerPos, scrimOpacity,
  } = params;

  const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(3, window.devicePixelRatio || 1)) : 1;
  const backingW = Math.round(viewport.width * dpr);
  const backingH = Math.round(viewport.height * dpr);
  if (canvas.width !== backingW || canvas.height !== backingH) {
    canvas.width = backingW;
    canvas.height = backingH;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Single 1:1 HiDPI draw from native-resolution comp -> physical display canvas
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = comp.width !== backingW || comp.height !== backingH;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(comp, 0, 0, viewport.width, viewport.height);
  const activeRects = [...extraRegions, ...(selection && selection.width > 0 && selection.height > 0 ? [selection] : [])];

  ctx.save();
  ctx.fillStyle = `rgba(15, 23, 42, ${scrimOpacity})`;
  if (activeRects.length > 0) {
    ctx.beginPath();
    ctx.rect(0, 0, viewport.width, viewport.height);
    for (const r of activeRects) ctx.rect(r.x, r.y, r.width, r.height);
    ctx.fill('evenodd');
  } else {
    ctx.fillRect(0, 0, viewport.width, viewport.height);
  }
  ctx.restore();

  for (const r of activeRects) {
    ctx.save();
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, Math.max(0, r.width - 1), Math.max(0, r.height - 1));
    ctx.restore();
  }

  if (selection && selection.width > 1 && selection.height > 1) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.5;
    for (const h of getSelectionHandles(selection)) {
      ctx.fillRect(h.x - 4, h.y - 4, 8, 8);
      ctx.strokeRect(h.x - 4, h.y - 4, 8, 8);
    }

    const label = `${selection.width} × ${selection.height}`;
    ctx.font = '600 11px "JetBrains Mono", monospace';
    const lw = ctx.measureText(label).width + 16;
    const badgeX = Math.max(8, Math.min(viewport.width - lw - 8, selection.x));
    const badgeY = selection.y >= 34 ? selection.y - 28 : selection.y + 8;
    ctx.shadowColor = 'rgba(15, 23, 42, 0.2)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, lw, 22, 7);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.fillText(label, badgeX + 8, badgeY + 14.5);

    for (const m of masks) {
      if (m.id === selectedMaskId || m.id === draftMaskId) {
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = m.type === 'redact' ? '#f59e0b' : '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(m.rect.x, m.rect.y, m.rect.width, m.rect.height);
      }
    }
    ctx.restore();
  } else {
    ctx.save();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pointerPos.x, 0);
    ctx.lineTo(pointerPos.x, viewport.height);
    ctx.moveTo(0, pointerPos.y);
    ctx.lineTo(viewport.width, pointerPos.y);
    ctx.stroke();
    ctx.restore();
  }
}
