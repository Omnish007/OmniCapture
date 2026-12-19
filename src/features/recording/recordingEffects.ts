export type LiveDrawTool = 'off' | 'spotlight' | 'pen' | 'highlighter' | 'arrow' | 'rect' | 'ellipse' | 'line';

export interface LiveStrokePoint {
  x: number;
  y: number;
}

export interface LiveDrawStroke {
  id: string;
  kind: 'pen' | 'highlighter' | 'arrow' | 'rect' | 'ellipse' | 'line';
  color: string;
  points: LiveStrokePoint[];
  createdAt: number;
  fadeMs: number;
  width?: number;
  persistent?: boolean;
}

export interface CameraZoomState {
  scale: number;
  centerX: number;
  centerY: number;
}

export function stepAutoZoomCamera(
  current: CameraZoomState,
  active: boolean,
  targetScale: number,
  cursor: LiveStrokePoint,
  canvasWidth: number,
  canvasHeight: number,
  damping = 0.16,
): CameraZoomState {
  const goalScale = active ? Math.max(1.15, Math.min(2.6, targetScale)) : 1;
  const goalX = active ? Math.max(0, Math.min(canvasWidth, cursor.x)) : canvasWidth / 2;
  const goalY = active ? Math.max(0, Math.min(canvasHeight, cursor.y)) : canvasHeight / 2;

  const nextScale = current.scale + (goalScale - current.scale) * damping;
  const nextX = current.centerX + (goalX - current.centerX) * damping;
  const nextY = current.centerY + (goalY - current.centerY) * damping;

  return {
    scale: Math.abs(nextScale - 1) < 0.004 && !active ? 1 : nextScale,
    centerX: nextX,
    centerY: nextY,
  };
}

/**
 * Computes the exact inner zoomed crop rectangle in viewport coordinates.
 * Used by the live zoom viewfinder overlay so borders/badges stay strictly
 * OUTSIDE the recorded crop area (zero UI chrome leaks into the video).
 */
export function computeZoomViewfinderRect(
  scale: number,
  nx: number,
  ny: number,
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } {
  const safeScale = Math.max(1, Math.min(3, scale || 1));
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const cropW = safeW / safeScale;
  const cropH = safeH / safeScale;
  const clampedCx = Math.max(cropW / 2, Math.min(safeW - cropW / 2, Math.max(0, Math.min(1, nx)) * safeW));
  const clampedCy = Math.max(cropH / 2, Math.min(safeH - cropH / 2, Math.max(0, Math.min(1, ny)) * safeH));
  return {
    x: clampedCx - cropW / 2,
    y: clampedCy - cropH / 2,
    width: cropW,
    height: cropH,
  };
}

export function pruneFadedStrokes(strokes: LiveDrawStroke[], now: number): LiveDrawStroke[] {
  return strokes.filter((s) => s.persistent || now - s.createdAt < s.fadeMs);
}

export function clampToolbarPosition(
  pos: { x: number; y: number },
  barSize: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 12,
): { x: number; y: number } {
  const maxX = Math.max(margin, viewport.width - barSize.width - margin);
  const maxY = Math.max(margin, viewport.height - barSize.height - margin);
  return {
    x: Math.round(Math.max(margin, Math.min(maxX, pos.x))),
    y: Math.round(Math.max(margin, Math.min(maxY, pos.y))),
  };
}

export function drawLiveEffectsLayer(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  spotlightActive: boolean;
  cursor: LiveStrokePoint;
  strokes: LiveDrawStroke[];
  now: number;
}): void {
  const { ctx, width, height, spotlightActive, cursor, strokes, now } = params;

  if (spotlightActive) {
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.56)';
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.arc(cursor.x, cursor.y, 118, 0, Math.PI * 2, true);
    ctx.fill('evenodd');

    ctx.strokeStyle = 'rgba(96, 165, 250, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, 118, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const stroke of strokes) {
    const age = now - stroke.createdAt;
    if (!stroke.persistent && age >= stroke.fadeMs) continue;
    if (stroke.points.length < 2) continue;
    const fadeStart = stroke.fadeMs * 0.6;
    const fadeAlpha =
      stroke.persistent || age <= fadeStart
        ? 1
        : Math.max(0, 1 - (age - fadeStart) / (stroke.fadeMs - fadeStart));
    const isHighlighter = stroke.kind === 'highlighter';
    const baseWidth = stroke.width ?? 4;

    ctx.save();
    ctx.globalAlpha = isHighlighter ? fadeAlpha * 0.4 : fadeAlpha;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = isHighlighter ? baseWidth * 3.8 : baseWidth;

    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];

    if (stroke.kind === 'pen' || stroke.kind === 'highlighter') {
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
    } else if (stroke.kind === 'line') {
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    } else if (stroke.kind === 'rect') {
      const rx = Math.min(start.x, end.x);
      const ry = Math.min(start.y, end.y);
      const rw = Math.abs(end.x - start.x);
      const rh = Math.abs(end.y - start.y);
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, 6);
      ctx.stroke();
    } else if (stroke.kind === 'ellipse') {
      const cx = (start.x + end.x) / 2;
      const cy = (start.y + end.y) / 2;
      const rx = Math.max(1, Math.abs(end.x - start.x) / 2);
      const ry = Math.max(1, Math.abs(end.y - start.y) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const headLen = Math.max(14, baseWidth * 3.6);

      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(end.x - headLen * Math.cos(angle - Math.PI / 6), end.y - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(end.x - headLen * Math.cos(angle + Math.PI / 6), end.y - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}
