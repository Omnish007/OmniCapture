import type { RecordingMode, RecordingQuality } from '../../shared/contracts';
import {
  drawLiveEffectsLayer,
  type CameraZoomState,
  type LiveDrawStroke,
  type LiveStrokePoint,
} from './recordingEffects';
import { KEYSTROKE_FADE_MS, type KeystrokeOverlayState } from './keystrokeFormatter';

export function renderRecordingStageFrame(params: {
  canvas: HTMLCanvasElement;
  tick: number;
  mode: RecordingMode;
  quality: RecordingQuality;
  status: string;
  frameRate: number;
  clickHighlights: boolean;
  showKeystrokes: boolean;
  lastKeyBadge: string | null;
  keystrokeState?: KeystrokeOverlayState | null;
  showWebcam: boolean;
  webcamCorner: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';
  webcamShape: 'circle' | 'rounded';
  mirrorWebcam: boolean;
  zoomState?: CameraZoomState;
  spotlightActive?: boolean;
  cursor?: LiveStrokePoint;
  drawStrokes?: LiveDrawStroke[];
  now?: number;
  sourceVideo?: HTMLVideoElement | null;
  autoZoomKey?: string;
  liveDrawKey?: string;
  spotlightKey?: string;
}): void {
  const {
    canvas, tick, mode, quality, status, frameRate,
    clickHighlights, showKeystrokes, lastKeyBadge, keystrokeState,
    showWebcam, webcamCorner, webcamShape, mirrorWebcam,
    zoomState, spotlightActive = false, cursor, drawStrokes = [], now = performance.now(),
    sourceVideo,
    autoZoomKey = 'Ctrl+Alt+Z',
    liveDrawKey = 'Ctrl+Alt+Y',
    spotlightKey = 'Ctrl+Alt+S',
  } = params;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const isRec = status === 'recording';

  ctx.save();

  // Soft studio desktop wallpaper gradient (warm deep slate -> subtle indigo -> cool dusk)
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.45, '#172554');
  bg.addColorStop(1, '#1e1b4b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient studio highlights (gives Screen Studio depth without clutter)
  const glowA = ctx.createRadialGradient(W * 0.22, H * 0.18, 20, W * 0.22, H * 0.18, 360);
  glowA.addColorStop(0, 'rgba(59, 130, 246, 0.24)');
  glowA.addColorStop(1, 'rgba(59, 130, 246, 0)');
  ctx.fillStyle = glowA;
  ctx.fillRect(0, 0, W, H);

  const glowB = ctx.createRadialGradient(W * 0.82, H * 0.78, 20, W * 0.82, H * 0.78, 340);
  glowB.addColorStop(0, 'rgba(20, 184, 166, 0.16)');
  glowB.addColorStop(1, 'rgba(20, 184, 166, 0)');
  ctx.fillStyle = glowB;
  ctx.fillRect(0, 0, W, H);

  // Subtle dot grid texture for crisp stage framing
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
  for (let gx = 28; gx < W; gx += 32) {
    for (let gy = 28; gy < H; gy += 32) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  // Smooth hotkey-triggered Auto-Zoom camera transform
  if (zoomState && zoomState.scale > 1.005) {
    const viewW = W / zoomState.scale;
    const viewH = H / zoomState.scale;
    const clampedX = Math.max(viewW / 2, Math.min(W - viewW / 2, zoomState.centerX));
    const clampedY = Math.max(viewH / 2, Math.min(H - viewH / 2, zoomState.centerY));
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoomState.scale, zoomState.scale);
    ctx.translate(-clampedX, -clampedY);
  }

  if (mode === 'audio_only') {
    // Dedicated studio audio waveform stage
    const cardX = 140;
    const cardY = 120;
    const cardW = W - 280;
    const cardH = H - 240;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 20);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Voice & System Audio Studio', W / 2, cardY + 62);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '400 13px "DM Sans", sans-serif';
    ctx.fillText(isRec ? 'Capturing clean stereo audio stream locally' : 'Press Start Recording to begin audio capture', W / 2, cardY + 86);

    const bars = 44;
    const barGap = 5;
    const barW = 7;
    const totalW = bars * barW + (bars - 1) * barGap;
    const startX = (W - totalW) / 2;
    const midY = cardY + cardH * 0.62;
    for (let i = 0; i < bars; i++) {
      const env = Math.sin((i / (bars - 1)) * Math.PI);
      const wave = isRec
        ? 0.25 + Math.abs(Math.sin(tick * 0.14 + i * 0.42)) * 0.75
        : 0.18 + Math.abs(Math.sin(i * 0.45)) * 0.32;
      const bh = Math.max(8, Math.round(92 * env * wave));
      ctx.fillStyle = isRec ? '#38bdf8' : 'rgba(96, 165, 250, 0.65)';
      ctx.beginPath();
      ctx.roundRect(startX + i * (barW + barGap), midY - bh / 2, barW, bh, 4);
      ctx.fill();
    }
    ctx.textAlign = 'left';
  } else if (sourceVideo && sourceVideo.readyState >= 2 && sourceVideo.videoWidth > 0 && sourceVideo.videoHeight > 0) {
    // Draw REAL live display capture stream fitted crisply inside stage
    const vw = sourceVideo.videoWidth;
    const vh = sourceVideo.videoHeight;
    const scale = Math.min(W / vw, H / vh);
    const dw = Math.round(vw * scale);
    const dh = Math.round(vh * scale);
    const dx = Math.round((W - dw) / 2);
    const dy = Math.round((H - dh) / 2);
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceVideo, dx, dy, dw, dh);
  } else {
    // Realistic framed studio desktop app window with soft drop shadow
    const winX = 76;
    const winY = 54;
    const winW = W - 152;
    const winH = H - 108;

    ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 20;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 16);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Clip inner window chrome cleanly
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 16);
    ctx.clip();

    // Window title bar
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(winX, winY, winW, 44);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(winX, winY + 44, winW, 1);

    // Subtle traffic light window controls
    const dots = ['#fb7185', '#fbbf24', '#34d399'];
    dots.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(winX + 24 + i * 18, winY + 22, 5.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // Centered subtle URL / app title bar
    ctx.fillStyle = '#eef2f6';
    ctx.beginPath();
    ctx.roundRect(winX + winW / 2 - 140, winY + 11, 280, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#64748b';
    ctx.font = '500 11px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      mode === 'region' ? 'Selected Region Preview' : mode === 'window' ? 'Active Window Preview' : 'Desktop Stage Preview',
      winX + winW / 2,
      winY + 26,
    );
    ctx.textAlign = 'left';

    // Clean window body: subtle left rail + main canvas content
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(winX, winY + 45, 168, winH - 45);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(winX + 168, winY + 45, 1, winH - 45);

    // Sidebar skeleton rows
    for (let i = 0; i < 6; i++) {
      const ry = winY + 72 + i * 32;
      if (i === 1) {
        ctx.fillStyle = '#eff6ff';
        ctx.beginPath();
        ctx.roundRect(winX + 14, ry - 8, 140, 26, 7);
        ctx.fill();
        ctx.fillStyle = '#2563eb';
      } else {
        ctx.fillStyle = '#cbd5e1';
      }
      ctx.beginPath();
      ctx.roundRect(winX + 26, ry + 1, i === 1 ? 82 : 68 + (i % 3) * 14, 8, 4);
      ctx.fill();
    }

    // Main content area: crisp hero header + two balanced content cards + live progress strip
    const contentX = winX + 200;
    const contentW = winW - 232;

    ctx.fillStyle = '#0f172a';
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Product Walkthrough Canvas', contentX, winY + 92);
    ctx.fillStyle = '#64748b';
    ctx.font = '400 12px "DM Sans", sans-serif';
    ctx.fillText(
      isRec ? 'Recording smooth frames with cursor zoom and live ink.' : `${autoZoomKey || 'Zoom'} · ${liveDrawKey || 'Draw'} · ${spotlightKey || 'Spotlight'} — or Start Recording below.`,
      contentX,
      winY + 114,
    );

    // Subtle animated progress accent bar
    const progress = isRec ? ((tick % 160) / 160) : 0.42;
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.roundRect(contentX, winY + 134, contentW, 6, 3);
    ctx.fill();
    ctx.fillStyle = isRec ? '#ef4444' : '#2563eb';
    ctx.beginPath();
    ctx.roundRect(contentX, winY + 134, Math.max(48, Math.round(contentW * progress)), 6, 3);
    ctx.fill();

    // Two realistic content cards
    const cardW = (contentW - 18) / 2;
    const cardY = winY + 162;
    const cardH = 118;

    [0, 1].forEach((idx) => {
      const cx = contentX + idx * (cardW + 18);
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cx, cardY, cardW, cardH, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = idx === 0 ? '#dbeafe' : '#ccfbf1';
      ctx.beginPath();
      ctx.roundRect(cx + 16, cardY + 16, 30, 30, 8);
      ctx.fill();
      ctx.fillStyle = idx === 0 ? '#2563eb' : '#0f766e';
      ctx.beginPath();
      ctx.arc(cx + 31, cardY + 31, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(idx === 0 ? 'Smart Auto-Zoom' : 'Live Annotations', cx + 16, cardY + 68);
      ctx.fillStyle = '#64748b';
      ctx.font = '400 11px "DM Sans", sans-serif';
      ctx.fillText(
        idx === 0 ? 'Follows cursor smoothly when toggled.' : 'Spotlight or sketch without lagging.',
        cx + 16,
        cardY + 88,
      );
    });

    // Bottom dark terminal/code strip for realistic developer demo context
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(contentX, cardY + cardH + 20, contentW, 74, 10);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.font = '500 11.5px "JetBrains Mono", monospace';
    ctx.fillText('$ omnicapture record --quality ' + quality + ' --fps ' + frameRate, contentX + 18, cardY + cardH + 49);
    ctx.fillStyle = '#4ade80';
    ctx.fillText(isRec ? `● Capturing live frame #${tick}` : '✓ Ready — local WebM & multi-cut MP4 export', contentX + 18, cardY + cardH + 71);

    // Region dashed selection frame overlay when mode is 'region'
    if (mode === 'region') {
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(contentX - 8, winY + 64, contentW + 16, winH - 94);
      ctx.setLineDash([]);
    }

    ctx.restore();

    // Subtle crisp outer window rim
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 16);
    ctx.stroke();

    // Cursor highlight ring
    if (clickHighlights) {
      const cx = cursor
        ? cursor.x
        : isRec
          ? 380 + Math.round(Math.sin(tick * 0.08) * 140 + 140)
          : 500;
      const cy = cursor ? cursor.y : 275;
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, isRec ? 12 + (tick % 14) : 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  ctx.restore();

  // Live drawing strokes & spotlight rendered cleanly in screen space
  if (spotlightActive || drawStrokes.length > 0) {
    drawLiveEffectsLayer({
      ctx,
      width: W,
      height: H,
      spotlightActive,
      cursor: cursor ?? { x: W / 2, y: H / 2 },
      strokes: drawStrokes,
      now,
    });
  }

  // Subtle corner recording specs badge (quiet, crisp)
  ctx.save();
  ctx.fillStyle = isRec ? 'rgba(220, 38, 38, 0.92)' : 'rgba(15, 23, 42, 0.74)';
  ctx.strokeStyle = isRec ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1;
  const tagText = isRec ? `REC · ${frameRate} FPS` : `${quality.toUpperCase()} · ${frameRate} FPS`;
  ctx.font = '600 10.5px "JetBrains Mono", monospace';
  const tw = ctx.measureText(tagText).width + 20;
  ctx.beginPath();
  ctx.roundRect(18, 16, tw, 24, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(tagText, 28, 31.5);
  ctx.restore();

  if (zoomState && zoomState.scale > 1.04) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.65)';
    ctx.beginPath();
    ctx.roundRect(W - 118, 16, 100, 24, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '600 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`ZOOM ${zoomState.scale.toFixed(2)}×`, W - 68, 31.5);
    ctx.restore();
  }

  const activeKs = keystrokeState && keystrokeState.mode !== 'idle' && (Date.now() - keystrokeState.updatedAt <= KEYSTROKE_FADE_MS)
    ? keystrokeState
    : null;
  if (showKeystrokes && (activeKs || lastKeyBadge)) {
    const fadeAlpha = activeKs
      ? Math.max(0.25, Math.min(1, (KEYSTROKE_FADE_MS - (Date.now() - activeKs.updatedAt)) / 280))
      : 1;
    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    const cy = H - 46;

    if (activeKs?.mode === 'text' && activeKs.text) {
      const display = activeKs.text;
      const tw = ctx.measureText(display).width;
      const pillW = Math.max(64, Math.min(W - 80, tw + 34));
      const pillH = 38;
      ctx.fillStyle = 'rgba(12, 16, 24, 0.9)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(W / 2 - pillW / 2, cy - pillH / 2, pillW, pillH, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText(display, W / 2, cy + 0.5);
    } else {
      const parts = activeKs?.parts?.length
        ? activeKs.parts
        : (lastKeyBadge ? lastKeyBadge.split('+').filter(Boolean) : []);
      const count = activeKs?.count ?? 1;
      const capPadX = 10;
      const capH = 26;
      const plusW = 14;
      const gapX = 4;
      const capWidths = parts.map((p) => Math.max(28, Math.ceil(ctx.measureText(p).width) + capPadX * 2));
      const countLabel = count > 1 ? `×${count}` : '';
      const countW = countLabel ? Math.ceil(ctx.measureText(countLabel).width) + 12 : 0;
      const contentW =
        capWidths.reduce((a, b) => a + b, 0) +
        Math.max(0, parts.length - 1) * (plusW + gapX * 2) +
        (countW ? countW + 8 : 0);
      const pillW = contentW + 24;
      const pillH = 40;
      const startX = W / 2 - pillW / 2;

      ctx.fillStyle = 'rgba(12, 16, 24, 0.9)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(startX, cy - pillH / 2, pillW, pillH, 12);
      ctx.fill();
      ctx.stroke();

      let x = startX + 12;
      ctx.textAlign = 'center';
      for (let i = 0; i < parts.length; i++) {
        if (i > 0) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '500 11px "Inter", sans-serif';
          ctx.fillText('+', x + plusW / 2, cy + 0.5);
          x += plusW + gapX;
          ctx.font = '600 13px "JetBrains Mono", monospace';
        }
        const w = capWidths[i];
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.beginPath();
        ctx.roundRect(x, cy - capH / 2, w, capH, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(parts[i], x + w / 2, cy + 0.5);
        x += w + (i < parts.length - 1 ? gapX : 0);
      }
      if (countLabel) {
        x += 8;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
        ctx.beginPath();
        ctx.roundRect(x, cy - 11, countW, 22, 6);
        ctx.fill();
        ctx.fillStyle = '#7dd3fc';
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillText(countLabel, x + countW / 2, cy + 0.5);
      }
    }
    ctx.restore();
  }

  if (showWebcam || mode === 'camera' || mode === 'screen_camera') {
    const bx = webcamCorner.includes('left') ? 96 : W - 96;
    const by = webcamCorner.includes('top') ? 96 : H - 96;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
    ctx.shadowBlur = 18;
    const camGrad = ctx.createLinearGradient(bx - 42, by - 42, bx + 42, by + 42);
    camGrad.addColorStop(0, '#334155');
    camGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = camGrad;
    ctx.beginPath();
    if (webcamShape === 'circle') ctx.arc(bx, by, 42, 0, Math.PI * 2);
    else ctx.roundRect(bx - 42, by - 42, 84, 84, 16);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Minimal speaker silhouette inside webcam bubble
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(bx, by - 10, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bx, by + 22, 20, Math.PI, 0);
    ctx.fill();
    ctx.restore();
  }
}
