import type { AnnotationObject, Point, Rect } from '../../shared/contracts';
import { applyPrivacyMasksBatch } from '../../shared/pixelFilters';
import { drawAnnotationObject } from '../../lib/imageProcessor';

export function isPrivacyType(type: AnnotationObject['type']): type is 'blur' | 'pixelate' | 'redact' {
  return type === 'blur' || type === 'pixelate' || type === 'redact';
}

export function translateAnnotation(ann: AnnotationObject, dx: number, dy: number): AnnotationObject {
  return {
    ...ann,
    x: ann.x + dx,
    y: ann.y + dy,
    x2: ann.x2 !== undefined ? ann.x2 + dx : undefined,
    y2: ann.y2 !== undefined ? ann.y2 + dy : undefined,
    points: ann.points?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
  };
}

export function hitTestAnnotation(pt: Point, a: AnnotationObject): boolean {
  if (a.type === 'step') {
    return Math.hypot(pt.x - a.x, pt.y - a.y) <= 20;
  }
  if ((a.type === 'arrow' || a.type === 'double_arrow' || a.type === 'line') && a.x2 !== undefined && a.y2 !== undefined) {
    const minX = Math.min(a.x, a.x2) - 10;
    const maxX = Math.max(a.x, a.x2) + 10;
    const minY = Math.min(a.y, a.y2) - 10;
    const maxY = Math.max(a.y, a.y2) + 10;
    return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
  }
  if (a.points && a.points.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of a.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return pt.x >= minX - 10 && pt.x <= maxX + 10 && pt.y >= minY - 10 && pt.y <= maxY + 10;
  }
  const ax = a.width < 0 ? a.x + a.width : a.x;
  const ay = a.height < 0 ? a.y + a.height : a.y;
  const aw = Math.max(24, Math.abs(a.width || 120));
  const ah = Math.max(24, Math.abs(a.height || 32));
  return pt.x >= ax && pt.x <= ax + aw && pt.y >= ay && pt.y <= ay + ah;
}

export interface PrivacyCacheEntry {
  key: string;
  canvas: HTMLCanvasElement;
}

export function renderEditorFrame({
  canvas,
  base,
  cacheRef,
  combined,
  selectedId,
  blurRadius,
  pixelSize,
  redactFillColor,
  cropRect,
  renderTick,
}: {
  canvas: HTMLCanvasElement;
  base: HTMLCanvasElement;
  cacheRef: { current: PrivacyCacheEntry | null };
  combined: AnnotationObject[];
  selectedId: string | null;
  blurRadius: number;
  pixelSize: number;
  redactFillColor: string;
  cropRect: Rect | null;
  renderTick: number;
}): void {
  if (canvas.width !== base.width) canvas.width = base.width;
  if (canvas.height !== base.height) canvas.height = base.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const privacyAnns = combined.filter((a) => isPrivacyType(a.type));
  let filteredBase: HTMLCanvasElement = base;

  if (privacyAnns.length > 0) {
    const cacheKey = `${renderTick}:${blurRadius}:${pixelSize}:${redactFillColor}:${privacyAnns
      .map((a) => `${a.id}:${a.type}:${a.x}:${a.y}:${a.width}:${a.height}:${a.blurRadius ?? ''}:${a.pixelSize ?? ''}:${a.fillColor ?? ''}`)
      .join('|')}`;
    if (cacheRef.current?.key === cacheKey) {
      filteredBase = cacheRef.current.canvas;
    } else {
      // Reuse a single offscreen canvas and only read/write the union bbox of privacy masks (10-30x faster drag)
      const off = cacheRef.current?.canvas ?? document.createElement('canvas');
      if (off.width !== base.width) off.width = base.width;
      if (off.height !== base.height) off.height = base.height;
      const octx = off.getContext('2d', { willReadFrequently: true });
      if (octx) {
        octx.drawImage(base, 0, 0);
        const normalizedMasks = privacyAnns.map((a) => ({
          id: a.id,
          type: a.type as 'blur' | 'pixelate' | 'redact',
          shape: 'rect' as const,
          rect: {
            x: a.width < 0 ? a.x + a.width : a.x,
            y: a.height < 0 ? a.y + a.height : a.y,
            width: Math.abs(a.width),
            height: Math.abs(a.height),
          },
          brushSize: 24,
          blurRadius: a.blurRadius ?? blurRadius,
          pixelSize: a.pixelSize ?? pixelSize,
          feather: 0,
          fillColor: a.fillColor ?? redactFillColor,
          opacity: a.type === 'redact' ? 1 : (a.opacity ?? 1),
        }));
        const pad = Math.max(24, blurRadius * 2);
        let minX = off.width, minY = off.height, maxX = 0, maxY = 0;
        for (const m of normalizedMasks) {
          minX = Math.min(minX, Math.floor(m.rect.x - pad));
          minY = Math.min(minY, Math.floor(m.rect.y - pad));
          maxX = Math.max(maxX, Math.ceil(m.rect.x + m.rect.width + pad));
          maxY = Math.max(maxY, Math.ceil(m.rect.y + m.rect.height + pad));
        }
        const rx = Math.max(0, minX);
        const ry = Math.max(0, minY);
        const rw = Math.min(off.width, maxX) - rx;
        const rh = Math.min(off.height, maxY) - ry;
        if (rw > 0 && rh > 0) {
          const imgData = octx.getImageData(rx, ry, rw, rh);
          applyPrivacyMasksBatch(imgData.data, rw, rh, normalizedMasks, { x: rx, y: ry });
          octx.putImageData(imgData, rx, ry);
        }
        cacheRef.current = { key: cacheKey, canvas: off };
        filteredBase = off;
      }
    }
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(filteredBase, 0, 0);

  const magnifierSource = combined.some((a) => a.type === 'magnifier') ? filteredBase : undefined;

  for (const ann of combined) {
    if (isPrivacyType(ann.type)) {
      if (ann.id === selectedId) {
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 2;
        ctx.strokeRect(ann.x, ann.y, ann.width, ann.height);
        ctx.restore();
      }
      continue;
    }
    drawAnnotationObject(ctx, ann, magnifierSource);
    if (ann.id === selectedId) {
      ctx.save();
      ctx.strokeStyle = '#3b82f6';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.5;
      if (ann.type === 'step') {
        ctx.beginPath();
        ctx.arc(ann.x, ann.y, 19, 0, Math.PI * 2);
        ctx.stroke();
      } else if ((ann.type === 'arrow' || ann.type === 'double_arrow' || ann.type === 'line') && ann.x2 !== undefined && ann.y2 !== undefined) {
        ctx.strokeRect(Math.min(ann.x, ann.x2) - 6, Math.min(ann.y, ann.y2) - 6, Math.abs(ann.x2 - ann.x) + 12, Math.abs(ann.y2 - ann.y) + 12);
      } else {
        ctx.strokeRect(ann.x - 4, ann.y - 4, (ann.width || 110) + 8, (ann.height || 30) + 8);
      }
      ctx.restore();
    }
  }

  if (cropRect && cropRect.width > 4 && cropRect.height > 4) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.5)';
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.rect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 2;
    ctx.strokeRect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);
    ctx.restore();
  }
}
