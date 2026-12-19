import type { AnnotationObject, Point, PrivacyMask, PrivacyToolType, Rect } from '../../shared/contracts';
import { constrainMaskToSelection, normalizeDragRect } from '../../shared/domainLogic';

export type OverlayDrawTool = 'arrow' | 'line' | 'rect' | 'ellipse' | 'pen' | 'highlighter' | 'text' | 'step';
export type OverlayTool = 'select' | OverlayDrawTool | PrivacyToolType;

export const OVERLAY_COLOR_SWATCHES = [
  '#EF4444',
  '#F59E0B',
  '#10B981',
  '#2563EB',
  '#8B5CF6',
  '#EC4899',
  '#FFFFFF',
  '#09090B',
] as const;

export function isPrivacyTool(tool: OverlayTool): tool is PrivacyToolType {
  return tool === 'blur' || tool === 'pixelate' || tool === 'redact';
}

export function isDrawTool(tool: OverlayTool): tool is OverlayDrawTool {
  return tool !== 'select' && !isPrivacyTool(tool);
}

export function clampPointToRect(pt: Point, rect: Rect): Point {
  return {
    x: Math.round(Math.max(rect.x, Math.min(rect.x + rect.width, pt.x))),
    y: Math.round(Math.max(rect.y, Math.min(rect.y + rect.height, pt.y))),
  };
}

export function createOverlayAnnotation(
  tool: Exclude<OverlayDrawTool, 'text' | 'step'>,
  start: Point,
  color: string,
  strokeWidth: number,
): AnnotationObject {
  const id = `ovann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (tool === 'pen' || tool === 'highlighter') {
    return {
      id,
      type: tool,
      x: start.x,
      y: start.y,
      width: 0,
      height: 0,
      points: [start],
      color,
      strokeWidth,
      opacity: tool === 'highlighter' ? 0.42 : 1,
      fontSize: 16,
      blurRadius: 14,
      pixelSize: 16,
      cornerRadius: 8,
    };
  }
  return {
    id,
    type: tool,
    x: start.x,
    y: start.y,
    width: 0,
    height: 0,
    x2: start.x,
    y2: start.y,
    color,
    strokeWidth,
    opacity: 1,
    fontSize: 16,
    blurRadius: 14,
    pixelSize: 16,
    cornerRadius: 8,
  };
}

export function updateOverlayAnnotationDrag(
  draft: AnnotationObject,
  start: Point,
  current: Point,
  selection: Rect,
): AnnotationObject {
  const clamped = clampPointToRect(current, selection);
  if (draft.type === 'arrow' || draft.type === 'line') {
    return {
      ...draft,
      x2: clamped.x,
      y2: clamped.y,
      width: clamped.x - draft.x,
      height: clamped.y - draft.y,
    };
  }
  if (draft.type === 'pen' || draft.type === 'highlighter') {
    const pts = draft.points ?? [{ x: draft.x, y: draft.y }];
    const last = pts[pts.length - 1];
    if (last && Math.hypot(clamped.x - last.x, clamped.y - last.y) < 2) {
      return draft;
    }
    const nextPts = [...pts, clamped];
    return { ...draft, points: nextPts };
  }
  const r = normalizeDragRect(start, clamped, {
    width: selection.x + selection.width,
    height: selection.y + selection.height,
  });
  return { ...draft, x: Math.max(selection.x, r.x), y: Math.max(selection.y, r.y), width: r.width, height: r.height };
}

export function hitTestOverlayAnnotation(pt: Point, ann: AnnotationObject): boolean {
  if (ann.type === 'step') {
    return Math.hypot(pt.x - ann.x, pt.y - ann.y) <= 18;
  }
  if (ann.type === 'text') {
    const approxW = Math.max(64, (ann.text?.length ?? 5) * (ann.fontSize ?? 16) * 0.62 + 24);
    const approxH = (ann.fontSize ?? 16) + 18;
    return pt.x >= ann.x && pt.x <= ann.x + approxW && pt.y >= ann.y && pt.y <= ann.y + approxH;
  }
  if ((ann.type === 'pen' || ann.type === 'highlighter') && ann.points?.length) {
    return ann.points.some((p) => Math.hypot(pt.x - p.x, pt.y - p.y) <= 12);
  }
  if (ann.type === 'arrow' || ann.type === 'line') {
    const x2 = ann.x2 ?? ann.x + ann.width;
    const y2 = ann.y2 ?? ann.y + ann.height;
    const minX = Math.min(ann.x, x2) - 8;
    const maxX = Math.max(ann.x, x2) + 8;
    const minY = Math.min(ann.y, y2) - 8;
    const maxY = Math.max(ann.y, y2) + 8;
    return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
  }
  const rx = ann.width < 0 ? ann.x + ann.width : ann.x;
  const ry = ann.height < 0 ? ann.y + ann.height : ann.y;
  return pt.x >= rx - 6 && pt.x <= rx + Math.abs(ann.width) + 6 && pt.y >= ry - 6 && pt.y <= ry + Math.abs(ann.height) + 6;
}

export function translateOverlayAnnotation(ann: AnnotationObject, dx: number, dy: number): AnnotationObject {
  return {
    ...ann,
    x: Math.round(ann.x + dx),
    y: Math.round(ann.y + dy),
    x2: ann.x2 !== undefined ? Math.round(ann.x2 + dx) : undefined,
    y2: ann.y2 !== undefined ? Math.round(ann.y2 + dy) : undefined,
    points: ann.points?.map((p) => ({ x: Math.round(p.x + dx), y: Math.round(p.y + dy) })),
  };
}

export function translateMaskOnSelectionMove(mask: PrivacyMask, dx: number, dy: number, selection: Rect): PrivacyMask {
  return constrainMaskToSelection(
    {
      ...mask,
      rect: { ...mask.rect, x: mask.rect.x + dx, y: mask.rect.y + dy },
      points: mask.points?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    },
    selection,
  );
}

export function toLocalAnnotations(annotations: AnnotationObject[], selection: Rect): AnnotationObject[] {
  return annotations.map((ann) => ({
    ...ann,
    x: Math.round(ann.x - selection.x),
    y: Math.round(ann.y - selection.y),
    x2: ann.x2 !== undefined ? Math.round(ann.x2 - selection.x) : undefined,
    y2: ann.y2 !== undefined ? Math.round(ann.y2 - selection.y) : undefined,
    points: ann.points?.map((p) => ({ x: Math.round(p.x - selection.x), y: Math.round(p.y - selection.y) })),
  }));
}

export function updateBrushMaskDrag(
  draftMask: PrivacyMask,
  pt: Point,
  brushSize: number,
  selection: Rect,
): PrivacyMask {
  const nextPts = [...(draftMask.points ?? []), pt];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of nextPts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = brushSize / 2;
  return constrainMaskToSelection(
    {
      ...draftMask,
      rect: { x: minX - pad, y: minY - pad, width: maxX - minX + brushSize, height: maxY - minY + brushSize },
      points: nextPts,
    },
    selection,
  );
}
