export type LiveDrawTool = 'off' | 'spotlight' | 'pen' | 'arrow';

export interface LiveStrokePoint {
  x: number;
  y: number;
}

export interface LiveDrawStroke {
  id: string;
  kind: 'pen' | 'arrow';
  color: string;
  points: LiveStrokePoint[];
  createdAt: number;
  fadeMs: number;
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

export function pruneFadedStrokes(strokes: LiveDrawStroke[], now: number): LiveDrawStroke[] {
  return strokes.filter((s) => now - s.createdAt < s.fadeMs);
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
    if (age >= stroke.fadeMs || stroke.points.length < 2) continue;
    const fadeStart = stroke.fadeMs * 0.6;
    const alpha = age <= fadeStart ? 1 : Math.max(0, 1 - (age - fadeStart) / (stroke.fadeMs - fadeStart));

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;

    if (stroke.kind === 'pen') {
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
    } else {
      const start = stroke.points[0];
      const end = stroke.points[stroke.points.length - 1];
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const headLen = 16;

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
