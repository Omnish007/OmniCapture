import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Circle,
  Crosshair,
  Eraser,
  Focus,
  GripVertical,
  Highlighter,
  Lock,
  Minus,
  MoveUpRight,
  Pencil,
  Pin,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import {
  clampToolbarPosition,
  computeZoomViewfinderRect,
  drawLiveEffectsLayer,
  pruneFadedStrokes,
  type LiveDrawStroke,
} from './recordingEffects';
import { splitKeyBadgeParts } from './keystrokeFormatter';

export type EffectsOverlayMode =
  | 'off'
  | 'pen'
  | 'highlighter'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'spotlight'
  | 'zoom-target';

type DrawingToolKind = 'pen' | 'highlighter' | 'arrow' | 'rect' | 'ellipse' | 'line';

const isDrawingTool = (m: EffectsOverlayMode): m is DrawingToolKind =>
  m === 'pen' || m === 'highlighter' || m === 'arrow' || m === 'rect' || m === 'ellipse' || m === 'line';

interface ZoomOverlayViewState {
  active: boolean;
  scale: number;
  nx: number;
  ny: number;
  expiresAtMs?: number | null;
}

interface ClickRipple {
  id: number;
  x: number;
  y: number;
  color: string;
  createdAt: number;
  durationMs: number;
}

interface KeyBadge {
  id: number;
  label: string;
  count: number;
  createdAt: number;
}

const RIPPLE_DURATION_MS = 620;
const KEY_BADGE_DURATION_MS = 1650;

const DRAW_COLORS = [
  { id: 'blue', hex: '#3b82f6', label: 'Blue' },
  { id: 'amber', hex: '#f59e0b', label: 'Amber' },
  { id: 'rose', hex: '#f43f5e', label: 'Rose' },
  { id: 'emerald', hex: '#10b981', label: 'Emerald' },
  { id: 'white', hex: '#f8fafc', label: 'White' },
] as const;

const STROKE_WIDTHS = [
  { id: 'sm', px: 3, dot: 5, label: 'Thin stroke' },
  { id: 'md', px: 5, dot: 8, label: 'Medium stroke' },
  { id: 'lg', px: 9, dot: 12, label: 'Thick stroke' },
] as const;

export function StandaloneEffectsOverlay() {
  const [mode, setMode] = useState<EffectsOverlayMode>('off');
  const [interactive, setInteractive] = useState(false);
  const [isWayland, setIsWayland] = useState(false);
  const [color, setColor] = useState<string>(DRAW_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(STROKE_WIDTHS[1].px);
  const [holdInk, setHoldInk] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [toolbarPos, setToolbarPos] = useState<{ x: number; y: number } | null>(null);
  const [ripplesEnabled, setRipplesEnabled] = useState(true);
  const [keysEnabled, setKeysEnabled] = useState(true);
  const [keyBadges, setKeyBadges] = useState<KeyBadge[]>([]);
  const [zoomOverlay, setZoomOverlay] = useState<ZoomOverlayViewState>({
    active: false,
    scale: 1.65,
    nx: 0.5,
    ny: 0.5,
    expiresAtMs: null,
  });
  const [countdownNow, setCountdownNow] = useState(() => Date.now());

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ offsetX: number; offsetY: number } | null>(null);
  const strokesRef = useRef<LiveDrawStroke[]>([]);
  const activeStrokeRef = useRef<LiveDrawStroke | null>(null);
  const ripplesRef = useRef<ClickRipple[]>([]);
  const ripplesEnabledRef = useRef(true);
  const keysEnabledRef = useRef(true);
  const toolbarHoveredRef = useRef(false);
  const zoomOverlayRef = useRef<ZoomOverlayViewState>(zoomOverlay);
  ripplesEnabledRef.current = ripplesEnabled;
  keysEnabledRef.current = keysEnabled;
  zoomOverlayRef.current = zoomOverlay;
  const cursorRef = useRef<{ x: number; y: number }>({
    x: typeof window !== 'undefined' ? window.innerWidth / 2 : 640,
    y: typeof window !== 'undefined' ? window.innerHeight / 2 : 360,
  });
  const modeRef = useRef<EffectsOverlayMode>('off');
  const rafRef = useRef<number | null>(null);
  modeRef.current = mode;

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    const prevOverflow = document.body.style.overflow;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';

    void window.omniDesktop?.getEffectsState?.().then((st) => {
      if (!st) return;
      setMode(st.mode);
      setInteractive(st.interactive);
      setIsWayland(st.isWayland);
      if (typeof st.ripplesEnabled === 'boolean') setRipplesEnabled(st.ripplesEnabled);
      if (typeof st.keysEnabled === 'boolean') setKeysEnabled(st.keysEnabled);
      if (st.zoomOverlay) {
        setZoomOverlay(st.zoomOverlay);
        zoomOverlayRef.current = st.zoomOverlay;
      }
    });

    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const ctx = canvas.getContext('2d');
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }, []);

  useEffect(() => {
    syncCanvasSize();
    window.addEventListener('resize', syncCanvasSize);
    return () => window.removeEventListener('resize', syncCanvasSize);
  }, [syncCanvasSize]);

  // Animation loop: only schedules frames when spotlight, zoom-target, or live strokes exist
  const scheduleFrame = useCallback(() => {
    if (rafRef.current !== null) return;
    const tick = () => {
      rafRef.current = null;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      const now = Date.now();

      ctx.clearRect(0, 0, w, h);
      strokesRef.current = pruneFadedStrokes(strokesRef.current, now);
      ripplesRef.current = ripplesRef.current.filter((r) => now - r.createdAt < r.durationMs);

      const renderStrokes = activeStrokeRef.current
        ? [...strokesRef.current, activeStrokeRef.current]
        : strokesRef.current;

      const m = modeRef.current;
      drawLiveEffectsLayer({
        ctx,
        width: w,
        height: h,
        spotlightActive: m === 'spotlight',
        cursor: cursorRef.current,
        strokes: renderStrokes,
        now,
      });

      // Screen Studio-style expanding click ripples
      for (const r of ripplesRef.current) {
        const progress = Math.max(0, Math.min(1, (now - r.createdAt) / r.durationMs));
        const eased = 1 - Math.pow(1 - progress, 3);
        const radius = 10 + eased * 34;
        const alpha = (1 - progress) * 0.9;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 3 * (1 - progress * 0.45);
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = alpha * 0.25;
        ctx.fillStyle = r.color;
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Live Zoom Viewfinder: draw tint, brackets, and label strictly OUTSIDE the cropped area
      // so the user sees exactly where zoom is aimed while ZERO overlay chrome leaks into the video.
      const z = zoomOverlayRef.current;
      if (z.active && z.scale > 1.01) {
        const box = computeZoomViewfinderRect(z.scale, z.nx, z.ny, w, h);
        const pad = 3;
        const bx = box.x - pad;
        const by = box.y - pad;
        const bw = box.width + pad * 2;
        const bh = box.height + pad * 2;

        ctx.save();
        ctx.fillStyle = 'rgba(2, 6, 23, 0.24)';
        // Outer dimmer strictly outside the crop box
        if (box.y > 0) ctx.fillRect(0, 0, w, box.y);
        if (box.y + box.height < h) ctx.fillRect(0, box.y + box.height, w, h - (box.y + box.height));
        if (box.x > 0) ctx.fillRect(0, box.y, box.x, box.height);
        if (box.x + box.width < w) ctx.fillRect(box.x + box.width, box.y, w - (box.x + box.width), box.height);

        // Soft border outside crop
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, by, bw, bh);

        // Bold corner brackets outside crop
        const len = Math.min(28, bw * 0.14, bh * 0.14);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bx, by + len); ctx.lineTo(bx, by); ctx.lineTo(bx + len, by);
        ctx.moveTo(bx + bw - len, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + len);
        ctx.moveTo(bx, by + bh - len); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + len, by + bh);
        ctx.moveTo(bx + bw - len, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - len);
        ctx.stroke();
        ctx.restore();
      }

      if (m === 'zoom-target') {
        const { x, y } = cursorRef.current;
        ctx.save();
        ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.95)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - 36, y);
        ctx.lineTo(x - 10, y);
        ctx.moveTo(x + 10, y);
        ctx.lineTo(x + 36, y);
        ctx.moveTo(x, y - 36);
        ctx.lineTo(x, y - 10);
        ctx.moveTo(x, y + 10);
        ctx.lineTo(x, y + 36);
        ctx.stroke();
        ctx.restore();
      }

      if (
        strokesRef.current.some((s) => !s.persistent) ||
        ripplesRef.current.length > 0 ||
        activeStrokeRef.current ||
        m === 'spotlight' ||
        m === 'zoom-target'
      ) {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };
    rafRef.current = window.requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    scheduleFrame();
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [mode, zoomOverlay, scheduleFrame]);

  useEffect(() => {
    if (!zoomOverlay.active || !zoomOverlay.expiresAtMs) return;
    setCountdownNow(Date.now());
    const id = window.setInterval(() => setCountdownNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [zoomOverlay.active, zoomOverlay.expiresAtMs]);

  const pushRipple = useCallback((x: number, y: number, button = 1) => {
    if (!ripplesEnabledRef.current) return;
    const rippleColor = button === 3 ? '#f59e0b' : button === 2 ? '#10b981' : '#3b82f6';
    ripplesRef.current.push({
      id: Date.now() + Math.random(),
      x,
      y,
      color: rippleColor,
      createdAt: Date.now(),
      durationMs: RIPPLE_DURATION_MS,
    });
    if (ripplesRef.current.length > 8) ripplesRef.current.shift();
    scheduleFrame();
  }, [scheduleFrame]);

  const pushKeyBadge = useCallback((label: string) => {
    const trimmed = label.trim();
    if (!keysEnabledRef.current || !trimmed) return;
    const id = Date.now() + Math.random();
    const now = Date.now();
    setKeyBadges((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.label === trimmed && now - last.createdAt <= KEY_BADGE_DURATION_MS) {
        return [...prev.slice(0, -1), { id, label: trimmed, count: last.count + 1, createdAt: now }];
      }
      return [...prev.slice(-2), { id, label: trimmed, count: 1, createdAt: now }];
    });
    window.setTimeout(() => {
      setKeyBadges((prev) => prev.filter((k) => k.id !== id));
    }, KEY_BADGE_DURATION_MS);
  }, []);

  useEffect(() => {
    if (!window.omniDesktop?.onDesktopCommand) return;
    return window.omniDesktop.onDesktopCommand((cmd) => {
      if (cmd.id === 'effects-mode' && cmd.mode) {
        const nextMode = cmd.mode as EffectsOverlayMode;
        setMode(nextMode);
        if (typeof cmd.interactive === 'boolean') setInteractive(cmd.interactive);
        if (nextMode === 'off') {
          activeStrokeRef.current = null;
        }
        scheduleFrame();
      } else if (cmd.id === 'effects-clear') {
        strokesRef.current = [];
        activeStrokeRef.current = null;
        ripplesRef.current = [];
        scheduleFrame();
      } else if (cmd.id === 'effects-prefs') {
        if (typeof cmd.ripplesEnabled === 'boolean') setRipplesEnabled(cmd.ripplesEnabled);
        if (typeof cmd.keysEnabled === 'boolean') {
          setKeysEnabled(cmd.keysEnabled);
          if (!cmd.keysEnabled) setKeyBadges([]);
        }
      } else if (cmd.id === 'effects-click' && typeof cmd.nx === 'number' && typeof cmd.ny === 'number') {
        pushRipple(
          cmd.nx * (window.innerWidth || 1280),
          cmd.ny * (window.innerHeight || 720),
          typeof cmd.button === 'number' ? cmd.button : 1,
        );
      } else if (cmd.id === 'effects-key' && typeof cmd.label === 'string') {
        pushKeyBadge(cmd.label);
      } else if (cmd.id === 'zoom-overlay') {
        const nextZoom: ZoomOverlayViewState = {
          active: Boolean(cmd.active),
          scale: typeof cmd.scale === 'number' ? cmd.scale : 1.65,
          nx: typeof cmd.nx === 'number' ? cmd.nx : 0.5,
          ny: typeof cmd.ny === 'number' ? cmd.ny : 0.5,
          expiresAtMs: typeof cmd.expiresAtMs === 'number' ? cmd.expiresAtMs : null,
        };
        setZoomOverlay(nextZoom);
        zoomOverlayRef.current = nextZoom;
        scheduleFrame();
      } else if (cmd.id === 'effects-cursor' && typeof cmd.nx === 'number' && typeof cmd.ny === 'number') {
        cursorRef.current = {
          x: cmd.nx * (window.innerWidth || 1280),
          y: cmd.ny * (window.innerHeight || 720),
        };
        scheduleFrame();
      }
    });
  }, [scheduleFrame, pushRipple, pushKeyBadge]);

  const setOverlayMode = useCallback((next: EffectsOverlayMode) => {
    setMode(next);
    void window.omniDesktop?.setEffectsMode?.(next);
    scheduleFrame();
  }, [scheduleFrame]);

  const clearStrokes = useCallback(() => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    void window.omniDesktop?.clearEffects?.();
    scheduleFrame();
  }, [scheduleFrame]);

  const undoLastStroke = useCallback(() => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    setStrokeCount(strokesRef.current.length);
    scheduleFrame();
  }, [scheduleFrame]);

  useEffect(() => {
    const onResize = () => {
      const bar = toolbarRef.current;
      if (!bar) return;
      setToolbarPos((prev) => {
        if (!prev) return prev;
        return clampToolbarPosition(
          prev,
          { width: bar.offsetWidth, height: bar.offsetHeight },
          { width: window.innerWidth || 1280, height: window.innerHeight || 720 },
          12,
        );
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        pushKeyBadge('Esc');
        setOverlayMode('off');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && mode !== 'off') {
        e.preventDefault();
        undoLastStroke();
      } else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && mode !== 'off') {
        e.preventDefault();
        pushKeyBadge('C');
        clearStrokes();
      } else if (e.key === '1' && mode !== 'off') {
        setOverlayMode('pen');
      } else if (e.key === '2' && mode !== 'off') {
        setOverlayMode('highlighter');
      } else if (e.key === '3' && mode !== 'off') {
        setOverlayMode('arrow');
      } else if (e.key === '4' && mode !== 'off') {
        setOverlayMode('rect');
      } else if (e.key === '5' && mode !== 'off') {
        setOverlayMode('ellipse');
      } else if (e.key === '6' && mode !== 'off') {
        setOverlayMode('line');
      } else if (e.key === '7' && mode !== 'off' && !isWayland) {
        setOverlayMode('spotlight');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, isWayland, setOverlayMode, clearStrokes, undoLastStroke, pushKeyBadge]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    const x = e.clientX;
    const y = e.clientY;
    cursorRef.current = { x, y };
    pushRipple(x, y, e.button === 2 ? 3 : e.button === 1 ? 2 : 1);

    if (mode === 'zoom-target') {
      const w = Math.max(1, window.innerWidth || 1280);
      const h = Math.max(1, window.innerHeight || 720);
      void window.omniDesktop?.submitZoomTarget?.({
        nx: Math.max(0, Math.min(1, x / w)),
        ny: Math.max(0, Math.min(1, y / h)),
      });
      return;
    }

    if (mode === 'spotlight') {
      // Lock spotlight in place and hand clicks back to the app underneath
      void window.omniDesktop?.setEffectsInteractive?.(false);
      setInteractive(false);
      scheduleFrame();
      return;
    }

    if (isDrawingTool(mode)) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      activeStrokeRef.current = {
        id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: mode,
        color,
        width: strokeWidth,
        persistent: holdInk,
        points: [{ x, y }],
        createdAt: Date.now(),
        fadeMs: 4200,
      };
      scheduleFrame();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Freeze spotlight cursor while interacting with the toolbar so clicking Lock never pulls it to the bottom
    if (toolbarHoveredRef.current && mode === 'spotlight') return;
    cursorRef.current = { x: e.clientX, y: e.clientY };
    const active = activeStrokeRef.current;
    if (active) {
      if (active.kind === 'pen' || active.kind === 'highlighter') {
        active.points.push({ x: e.clientX, y: e.clientY });
      } else {
        active.points = [active.points[0], { x: e.clientX, y: e.clientY }];
      }
    }
    if (mode === 'spotlight' || mode === 'zoom-target' || active) {
      scheduleFrame();
    }
  };

  const handlePointerUp = () => {
    if (!activeStrokeRef.current) return;
    if (activeStrokeRef.current.points.length >= 2) {
      strokesRef.current.push({ ...activeStrokeRef.current, createdAt: Date.now() });
      setStrokeCount(strokesRef.current.length);
    }
    activeStrokeRef.current = null;
    scheduleFrame();
  };

  const startToolbarDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const bar = toolbarRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    dragStateRef.current = {
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const moveToolbarDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    const bar = toolbarRef.current;
    if (!drag || !bar) return;
    const next = clampToolbarPosition(
      { x: e.clientX - drag.offsetX, y: e.clientY - drag.offsetY },
      { width: bar.offsetWidth, height: bar.offsetHeight },
      { width: window.innerWidth || 1280, height: window.innerHeight || 720 },
      12,
    );
    setToolbarPos(next);
  };

  const endToolbarDrag = () => {
    dragStateRef.current = null;
  };

  const cursorClass =
    !interactive
      ? 'pointer-events-none'
      : mode === 'zoom-target'
        ? 'cursor-crosshair'
        : mode === 'spotlight'
          ? 'cursor-pointer'
          : 'cursor-crosshair';

  const showPill = mode !== 'off' && interactive;
  const showSpotlightLockedHint = mode === 'spotlight' && !interactive;
  const zoomRemainingSec =
    zoomOverlay.active && zoomOverlay.expiresAtMs
      ? Math.max(1, Math.ceil((zoomOverlay.expiresAtMs - countdownNow) / 1000))
      : null;
  const zoomBadgeStyle = (() => {
    if (!zoomOverlay.active || zoomOverlay.scale <= 1.01) return null;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const box = computeZoomViewfinderRect(zoomOverlay.scale, zoomOverlay.nx, zoomOverlay.ny, vw, vh);
    const placeAbove = box.y >= 34;
    return {
      left: Math.max(10, Math.min(vw - 180, box.x)),
      top: placeAbove ? box.y - 30 : Math.min(vh - 30, box.y + box.height + 8),
    };
  })();

  return (
    <div className="fixed inset-0 h-screen w-screen overflow-hidden bg-transparent select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className={`block h-full w-full ${cursorClass}`}
      />

      {/* Zoom indicator pill placed strictly OUTSIDE the cropped area */}
      {zoomOverlay.active && zoomBadgeStyle && (
        <div
          aria-hidden="true"
          data-testid="zoom-viewfinder-badge"
          style={zoomBadgeStyle}
          className="pointer-events-none fixed flex items-center gap-1.5 rounded-full bg-zinc-950/90 px-2.5 py-1 font-mono text-[11px] font-semibold text-sky-300 shadow-lg ring-1 ring-sky-400/45 backdrop-blur-md"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse" />
          <span>ZOOM {zoomOverlay.scale.toFixed(1)}×</span>
          <span className="text-zinc-400">·</span>
          <span className="text-zinc-100">{zoomRemainingSec !== null ? `${zoomRemainingSec}s` : 'Hold'}</span>
        </div>
      )}

      {/* Non-blocking hint when spotlight is locked so user always knows how to unlock or turn off */}
      {showSpotlightLockedHint && (
        <div
          aria-hidden="true"
          data-testid="spotlight-locked-hint"
          className="pointer-events-none fixed bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-zinc-950/82 px-3 py-1 text-[11px] font-medium text-amber-200 shadow-lg ring-1 ring-amber-400/35 backdrop-blur-md"
        >
          <Lock className="h-3 w-3 shrink-0" />
          <span>Spotlight locked · Ctrl+Alt+S off · click Move in bar to unlock</span>
        </div>
      )}

      {/* Screen Studio-style keystroke pills (rendered non-interactively above desktop) */}
      {keysEnabled && keyBadges.length > 0 && (
        <div
          aria-hidden="true"
          data-testid="keystroke-overlay-pills"
          className="pointer-events-none fixed bottom-12 left-1/2 flex -translate-x-1/2 items-center gap-2"
        >
          {keyBadges.map((badge) => (
            <div
              key={badge.id}
              className="flex items-center gap-1 rounded-[12px] bg-zinc-950/88 px-3.5 py-2 text-[14px] font-semibold tracking-[0.02em] text-white shadow-[0_14px_34px_-8px_rgba(0,0,0,0.62)] ring-1 ring-white/20 backdrop-blur-xl"
            >
              {splitKeyBadgeParts(badge.label).map((part, idx) => (
                <React.Fragment key={`${badge.id}-${idx}`}>
                  {idx > 0 && <span className="px-0.5 text-[11px] font-normal text-zinc-400">+</span>}
                  <kbd className="rounded-[6px] bg-white/12 px-2 py-0.5 font-mono text-[13px] font-semibold text-white ring-1 ring-white/15">
                    {part}
                  </kbd>
                </React.Fragment>
              ))}
              {badge.count > 1 && (
                <span className="ml-1.5 rounded-[6px] bg-sky-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-300 ring-1 ring-sky-400/30">
                  ×{badge.count}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {showPill && (
        <div
          ref={toolbarRef}
          role="toolbar"
          aria-label="Live recording effects"
          data-testid="effects-overlay-toolbar"
          onPointerEnter={() => { toolbarHoveredRef.current = true; }}
          onPointerLeave={() => { toolbarHoveredRef.current = false; }}
          onPointerMove={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={toolbarPos ? { left: `${toolbarPos.x}px`, top: `${toolbarPos.y}px`, transform: 'none' } : undefined}
          className={`fixed z-30 flex max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-1.5 rounded-full bg-gradient-to-b from-[#1f2430]/96 to-[#11141b]/96 px-2.5 py-1.5 text-zinc-100 ring-1 ring-white/[0.12] shadow-[0_22px_52px_-12px_rgba(0,0,0,0.75),0_6px_16px_-4px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl ${
            toolbarPos ? '' : 'left-1/2 top-4 -translate-x-1/2'
          }`}
        >
          {mode === 'zoom-target' ? (
            <>
              <span className="inline-flex items-center gap-2 pl-2 pr-1 text-[12px] font-medium text-sky-300">
                <Crosshair className="h-3.5 w-3.5" />
                Click focus point to zoom
              </span>
              <span className="h-4 w-px bg-white/[0.1]" />
              <button
                type="button"
                onClick={() => setOverlayMode('off')}
                title="Cancel (Esc)"
                aria-label="Cancel zoom target"
                className="inline-flex h-7.5 items-center gap-1 rounded-full bg-white/[0.08] px-3 text-[11.5px] font-medium text-zinc-200 ring-1 ring-white/[0.08] transition-colors hover:bg-white/[0.14] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                Esc
              </button>
            </>
          ) : mode === 'spotlight' && isWayland ? (
            <>
              <span className="inline-flex items-center gap-2 pl-2 pr-1 text-[12px] font-medium text-amber-300">
                <Focus className="h-3.5 w-3.5" />
                Click anywhere to aim spotlight
              </span>
              <span className="h-4 w-px bg-white/[0.1]" />
              <button
                type="button"
                onClick={() => {
                  toolbarHoveredRef.current = false;
                  void window.omniDesktop?.setEffectsInteractive?.(false);
                  setInteractive(false);
                }}
                title="Lock spotlight at its current spot & pass clicks through"
                className="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-amber-400/20 px-3 text-[11.5px] font-medium text-amber-200 ring-1 ring-amber-300/35 transition-colors hover:bg-amber-400/30"
              >
                <Lock className="h-3 w-3" />
                Lock here
              </button>
              <button
                type="button"
                onClick={() => {
                  toolbarHoveredRef.current = false;
                  setOverlayMode('off');
                }}
                title="Turn off spotlight (Esc)"
                aria-label="Turn off spotlight"
                className="inline-flex h-7.5 items-center rounded-full bg-gradient-to-b from-white to-zinc-200 px-3 text-[11.5px] font-semibold text-zinc-950 shadow-[0_2px_8px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.9)] transition-all hover:brightness-105 active:scale-[0.97]"
              >
                Off
              </button>
            </>
          ) : (
            <>
              {/* Subtle tactile drag grip */}
              <button
                type="button"
                title="Drag toolbar"
                aria-label="Drag drawing toolbar"
                onPointerDown={startToolbarDrag}
                onPointerMove={moveToolbarDrag}
                onPointerUp={endToolbarDrag}
                className="flex h-7.5 w-5.5 cursor-grab items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/[0.07] hover:text-zinc-200 active:cursor-grabbing"
              >
                <GripVertical className="h-3.5 w-3.5" />
              </button>

              {/* Recessed segmented drawing tools trough */}
              <div className="flex items-center gap-0.5 rounded-full bg-black/35 p-[3px] ring-1 ring-inset ring-white/[0.06]">
                {([
                  { id: 'pen', label: 'Pen (1)', icon: Pencil },
                  { id: 'highlighter', label: 'Highlighter (2)', icon: Highlighter },
                  { id: 'arrow', label: 'Arrow (3)', icon: MoveUpRight },
                  { id: 'rect', label: 'Rectangle (4)', icon: Square },
                  { id: 'ellipse', label: 'Circle (5)', icon: Circle },
                  { id: 'line', label: 'Line (6)', icon: Minus },
                ] as const).map(({ id, label, icon: Icon }) => {
                  const active = mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setOverlayMode(id)}
                      title={label}
                      aria-label={label}
                      aria-pressed={active}
                      style={
                        active
                          ? {
                              backgroundColor: `${color}2e`,
                              boxShadow: `inset 0 1px 0 rgba(255,255,255,0.22), 0 0 0 1px ${color}80, 0 2px 10px -2px ${color}66`,
                            }
                          : undefined
                      }
                      className={`flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'text-white'
                          : 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
                      }`}
                    >
                      <Icon className="h-[14px] w-[14px]" />
                    </button>
                  );
                })}

                {!isWayland && (
                  <button
                    type="button"
                    onClick={() => setOverlayMode('spotlight')}
                    title="Spotlight (7)"
                    aria-label="Spotlight tool"
                    aria-pressed={mode === 'spotlight'}
                    className={`flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
                      mode === 'spotlight'
                        ? 'bg-amber-400/25 text-amber-200 ring-1 ring-amber-300/60'
                        : 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
                    }`}
                  >
                    <Focus className="h-[14px] w-[14px]" />
                  </button>
                )}
              </div>

              {isDrawingTool(mode) && (
                <>
                  <span className="mx-0.5 h-4 w-px bg-white/[0.09]" />

                  {/* Spaced concentric jewelry-like color swatches — zero ring collision */}
                  <div className="flex items-center gap-0.5 px-0.5">
                    {DRAW_COLORS.map((c) => {
                      const active = color === c.hex;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setColor(c.hex)}
                          title={c.label}
                          aria-label={`${c.label} ink`}
                          aria-pressed={active}
                          className={`flex h-6.5 w-6.5 items-center justify-center rounded-full transition-all duration-150 ${
                            active
                              ? 'ring-[1.5px] ring-white/85 bg-white/[0.08]'
                              : 'hover:bg-white/[0.06]'
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full shadow-[inset_0_1px_1px_rgba(255,255,255,0.35),0_1px_2px_rgba(0,0,0,0.45)]"
                            style={{ backgroundColor: c.hex }}
                          />
                        </button>
                      );
                    })}
                  </div>

                  <span className="mx-0.5 h-4 w-px bg-white/[0.09]" />

                  {/* Recessed 3-stop stroke weight selector */}
                  <div className="flex items-center gap-0.5 rounded-full bg-black/35 p-[3px] ring-1 ring-inset ring-white/[0.06]">
                    {STROKE_WIDTHS.map((w) => {
                      const active = strokeWidth === w.px;
                      const dotPx = w.id === 'sm' ? 4 : w.id === 'md' ? 6.5 : 9.5;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => setStrokeWidth(w.px)}
                          title={w.label}
                          aria-label={w.label}
                          aria-pressed={active}
                          className={`flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 ${
                            active
                              ? 'bg-white/[0.16] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                              : 'text-zinc-500 hover:bg-white/[0.07] hover:text-zinc-200'
                          }`}
                        >
                          <span
                            className="rounded-full bg-current"
                            style={{ width: `${dotPx}px`, height: `${dotPx}px` }}
                          />
                        </button>
                      );
                    })}
                  </div>

                  <span className="mx-0.5 h-4 w-px bg-white/[0.09]" />

                  {/* Calm utility cluster */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setHoldInk((v) => !v)}
                      aria-pressed={holdInk}
                      title={holdInk ? 'Keep ink on screen (ON) — click for auto-fade' : 'Auto-fade ink (ON) — click to keep on screen'}
                      aria-label={holdInk ? 'Disable keep ink on screen' : 'Keep ink on screen'}
                      className={`inline-flex h-7.5 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition-all duration-150 ${
                        holdInk
                          ? 'bg-amber-400/18 text-amber-200 ring-1 ring-amber-300/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                          : 'bg-white/[0.06] text-zinc-300 ring-1 ring-white/[0.06] hover:bg-white/[0.11] hover:text-white'
                      }`}
                    >
                      <Pin className={`h-3 w-3 ${holdInk ? 'fill-current' : ''}`} />
                      <span className="hidden sm:inline">{holdInk ? 'Hold' : 'Fade'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={strokeCount === 0}
                      onClick={undoLastStroke}
                      title="Undo last stroke (Ctrl+Z)"
                      aria-label="Undo last stroke"
                      className="flex h-7.5 w-7.5 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-white/[0.09] hover:text-white disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <Undo2 className="h-[14px] w-[14px]" />
                    </button>
                    <button
                      type="button"
                      disabled={strokeCount === 0}
                      onClick={clearStrokes}
                      title="Clear all strokes (C)"
                      aria-label="Clear strokes"
                      className="flex h-7.5 w-7.5 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-rose-500/18 hover:text-rose-200 disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <Eraser className="h-[14px] w-[14px]" />
                    </button>
                  </div>
                </>
              )}

              {/* Tactile pearl-white exit pill */}
              <button
                type="button"
                onClick={() => setOverlayMode('off')}
                title="Return to desktop (Esc)"
                aria-label="Done drawing"
                className="ml-1 inline-flex h-7.5 items-center rounded-full bg-gradient-to-b from-white to-zinc-200 px-3.5 text-[12px] font-semibold tracking-[-0.01em] text-zinc-950 shadow-[0_2px_10px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.95)] transition-all duration-150 hover:brightness-105 active:scale-[0.97]"
              >
                Done
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
