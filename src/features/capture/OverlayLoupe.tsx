import React, { useEffect, useRef, useState } from 'react';
import { Check, Droplet, Layers, Maximize2, SlidersHorizontal, Terminal, X } from 'lucide-react';
import type { AspectPreset, Point, Rect } from '../../shared/contracts';

const ASPECT_OPTIONS: Array<{ value: AspectPreset; label: string }> = [
  { value: 'free', label: 'Free' },
  { value: '16:9', label: '16:9' },
  { value: '4:3', label: '4:3' },
  { value: '1:1', label: '1:1' },
  { value: '800x600', label: '800×600' },
];

export function OverlayHelperBar({
  countdown,
  selection,
  pointerPos,
  sampledHex,
  showCoordinates,
  aspectPreset,
  setAspectPreset,
  multiRegionEnabled,
  setMultiRegionEnabled,
  extraRegionsCount,
  isSelecting = false,
  onSnapWindow,
  onSnapTerminal,
  onCancel,
}: {
  countdown: number;
  selection: Rect | null;
  pointerPos: Point;
  sampledHex: string;
  showCoordinates: boolean;
  aspectPreset: AspectPreset;
  setAspectPreset: (p: AspectPreset) => void;
  multiRegionEnabled: boolean;
  setMultiRegionEnabled: (v: boolean) => void;
  extraRegionsCount: number;
  isSelecting?: boolean;
  onSnapWindow: () => void;
  onSnapTerminal: () => void;
  onCancel: () => void;
}) {
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const cancelCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleEnter = () => {
    cancelCloseTimer();
    setOpen(true);
  };

  const handleLeave = () => {
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 180);
  };

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (open && containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      cancelCloseTimer();
    };
  }, [open]);

  useEffect(() => {
    if (isSelecting) setOpen(false);
  }, [isSelecting]);

  const hasActivePreSetting = aspectPreset !== 'free' || multiRegionEnabled;

  return (
    <div
      ref={containerRef}
      data-testid="overlay-helper-bar"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      className={`fixed left-1/2 top-3 z-50 -translate-x-1/2 flex flex-col items-center transition-opacity duration-150 ${
        isSelecting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Minimal top dot trigger (expands smoothly on hover or click) */}
      <button
        type="button"
        data-testid="overlay-top-dot"
        aria-label="Capture settings menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onFocus={handleEnter}
        className={`group flex items-center gap-2 rounded-full border px-3 transition-[background-color,border-color,color] duration-120 shadow-[0_6px_18px_-4px_rgba(15,23,42,0.28)] ${
          countdown > 0
            ? 'h-8 border-blue-400/60 bg-blue-600 text-white'
            : open
              ? 'h-8 border-slate-900/12 dark:border-white/18 bg-white/[0.97] dark:bg-zinc-900/[0.97] text-slate-900 dark:text-zinc-100'
              : 'h-7 border-slate-900/12 dark:border-white/18 bg-white/[0.94] dark:bg-zinc-900/[0.92] hover:bg-white dark:hover:bg-zinc-900 text-slate-700 dark:text-zinc-200'
        }`}
      >
        {countdown > 0 ? (
          <span className="font-[var(--font-display)] text-[12px] font-semibold tabular-nums whitespace-nowrap">
            Capturing in {countdown}s
          </span>
        ) : (
          <>
            <span className="relative flex h-2.5 w-2.5 items-center justify-center">
              <span
                className={`absolute inset-0 rounded-full transition-transform duration-150 ${
                  hasActivePreSetting
                    ? 'bg-blue-500/35 scale-150'
                    : 'bg-blue-500/25 group-hover:scale-150'
                }`}
              />
              <span
                className={`relative h-2 w-2 rounded-full transition-colors ${
                  open || hasActivePreSetting ? 'bg-blue-600 dark:bg-blue-400' : 'bg-slate-700 dark:bg-zinc-100'
                }`}
              />
            </span>
            {open && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[-0.01em] whitespace-nowrap">
                <SlidersHorizontal className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                Capture Options
              </span>
            )}
          </>
        )}
      </button>

      {/* Animated hover-dropped settings list */}
      {open && countdown === 0 && (
        <div
          data-testid="overlay-top-settings-drawer"
          role="menu"
          aria-label="Pre-selection capture settings"
          className="overlay-drop-enter mt-2 w-[312px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[16px] border border-slate-900/12 dark:border-white/15 bg-white/[0.98] dark:bg-zinc-900/[0.98] text-slate-800 dark:text-zinc-100 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.34)]"
        >
          {/* Aspect Ratio */}
          <div className="p-3 space-y-2">
            <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-zinc-400">
              Aspect Ratio
            </p>
            <div className="grid grid-cols-5 gap-1 rounded-[10px] bg-slate-100/90 dark:bg-white/8 p-1">
              {ASPECT_OPTIONS.map((opt) => {
                const active = aspectPreset === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => setAspectPreset(opt.value)}
                    className={`rounded-[7px] py-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-[0_1px_3px_rgba(15,23,42,0.12)]'
                        : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-px bg-slate-900/7 dark:bg-white/10" />

          {/* Quick Targets */}
          <div className="p-1.5 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => { onSnapWindow(); setOpen(false); }}
              className="flex w-full items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-[12px] font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100/90 dark:hover:bg-white/10 transition-colors"
            >
              <span className="inline-flex items-center gap-2.5">
                <Maximize2 className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-400" />
                Snap Active Window
              </span>
              <span className="text-[11px] text-slate-400 dark:text-zinc-500">Auto</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => { onSnapTerminal(); setOpen(false); }}
              className="flex w-full items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-[12px] font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100/90 dark:hover:bg-white/10 transition-colors"
            >
              <span className="inline-flex items-center gap-2.5">
                <Terminal className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-400" />
                Snap Terminal Pane
              </span>
              <span className="text-[11px] text-slate-400 dark:text-zinc-500">Auto</span>
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={multiRegionEnabled}
              aria-label="Toggle multi-region composition"
              onClick={() => setMultiRegionEnabled(!multiRegionEnabled)}
              className={`flex w-full items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-[12px] font-medium transition-colors ${
                multiRegionEnabled
                  ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300'
                  : 'text-slate-700 dark:text-zinc-200 hover:bg-slate-100/90 dark:hover:bg-white/10'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Layers className="h-3.5 w-3.5" />
                Multi-Region Stitch
                {extraRegionsCount > 0 && (
                  <span className="rounded bg-blue-600/15 px-1.5 py-0.5 font-mono text-[10px] text-blue-700 dark:text-blue-300">
                    +{extraRegionsCount}
                  </span>
                )}
              </span>
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-full border transition-colors ${
                  multiRegionEnabled
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-300 dark:border-white/20'
                }`}
              >
                {multiRegionEnabled && <Check className="h-2.5 w-2.5" />}
              </span>
            </button>
          </div>

          <div className="h-px bg-slate-900/7 dark:bg-white/10" />

          {/* Live Telemetry & Cancel Footer */}
          <div className="flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-white/[0.03] px-3 py-2 text-[11px]">
            <div className="flex items-center gap-2.5 font-mono tabular-nums text-slate-600 dark:text-zinc-300">
              {showCoordinates && (
                <span>
                  {selection && selection.width > 0
                    ? `${selection.width}×${selection.height}`
                    : `${Math.round(pointerPos.x)}, ${Math.round(pointerPos.y)}`}
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <Droplet className="h-3 w-3 text-blue-500" />
                <span
                  className="inline-block h-2.5 w-2.5 rounded-[3px] border border-slate-900/15 dark:border-white/25"
                  style={{ backgroundColor: sampledHex }}
                />
                {sampledHex}
              </span>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel capture"
              className="inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-zinc-300 hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 transition-colors"
            >
              <X className="h-3 w-3" />
              Esc
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface LoupeImperativeHandles {
  root: HTMLDivElement | null;
  canvas: HTMLCanvasElement | null;
  coord: HTMLSpanElement | null;
  swatch: HTMLSpanElement | null;
  hex: HTMLSpanElement | null;
}

export function drawLoupeFrame(
  handles: LoupeImperativeHandles,
  sourceCanvas: HTMLCanvasElement | null,
  pointerPos: Point,
  viewport: { width: number; height: number },
  sampledHex: string,
): void {
  const { root, canvas: lc, coord, swatch, hex } = handles;
  if (root) {
    const rawX = pointerPos.x + 148 > viewport.width ? pointerPos.x - 132 : pointerPos.x + 24;
    const rawY = pointerPos.y + 148 > viewport.height ? pointerPos.y - 132 : pointerPos.y + 24;
    const x = Math.max(8, Math.min(Math.max(8, viewport.width - 124), rawX));
    const y = Math.max(8, Math.min(Math.max(8, viewport.height - 144), rawY));
    root.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }
  if (coord) coord.textContent = `${Math.round(pointerPos.x)},${Math.round(pointerPos.y)}`;
  if (swatch) swatch.style.backgroundColor = sampledHex;
  if (hex) hex.textContent = sampledHex;
  if (!lc || !sourceCanvas) return;
  const ctx = lc.getContext('2d');
  if (!ctx) return;
  const sampleSize = 18;
  const scaleX = viewport.width > 0 ? sourceCanvas.width / viewport.width : 1;
  const scaleY = viewport.height > 0 ? sourceCanvas.height / viewport.height : 1;
  const srcPx = pointerPos.x * scaleX;
  const srcPy = pointerPos.y * scaleY;
  const srcSampleW = Math.max(1, Math.round(sampleSize * scaleX));
  const srcSampleH = Math.max(1, Math.round(sampleSize * scaleY));
  const sx = Math.max(0, Math.min(sourceCanvas.width - srcSampleW, Math.round(srcPx - srcSampleW / 2)));
  const sy = Math.max(0, Math.min(sourceCanvas.height - srcSampleH, Math.round(srcPy - srcSampleH / 2)));
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, lc.width, lc.height);
  ctx.drawImage(sourceCanvas, sx, sy, srcSampleW, srcSampleH, 0, 0, lc.width, lc.height);
  const mid = Math.floor(lc.width / 2);
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.95)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(mid - 3, mid - 3, 6, 6);
}

export function OverlayMagnifierLoupe({
  handlesRef,
  sourceCanvas,
  initialPos,
  viewport,
  initialHex,
}: {
  handlesRef: React.MutableRefObject<LoupeImperativeHandles>;
  sourceCanvas: HTMLCanvasElement | null;
  initialPos: Point;
  viewport: { width: number; height: number };
  initialHex: string;
}) {
  useEffect(() => {
    drawLoupeFrame(handlesRef.current, sourceCanvas, initialPos, viewport, initialHex);
    // Sync initial frame on mount / source change only; pointer moves update imperatively.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceCanvas, viewport.width, viewport.height]);

  const x = initialPos.x + 148 > viewport.width ? initialPos.x - 132 : initialPos.x + 24;
  const y = initialPos.y + 148 > viewport.height ? initialPos.y - 132 : initialPos.y + 24;

  return (
    <div
      ref={(el) => { handlesRef.current.root = el; }}
      style={{ transform: `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)` }}
      className="pointer-events-none fixed left-0 top-0 z-40 will-change-transform overflow-hidden rounded-[14px] bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 ring-1 ring-slate-900/12 dark:ring-white/[0.14] shadow-[0_18px_38px_-10px_rgba(15,23,42,0.38),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_18px_38px_-10px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl"
    >
      <canvas ref={(el) => { handlesRef.current.canvas = el; }} width={116} height={116} className="block" />
      <div className="flex items-center justify-between gap-2 border-t border-slate-900/[0.08] dark:border-white/[0.09] px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-slate-700 dark:text-zinc-200">
        <span ref={(el) => { handlesRef.current.coord = el; }}>{Math.round(initialPos.x)},{Math.round(initialPos.y)}</span>
        <span className="inline-flex items-center gap-1">
          <span
            ref={(el) => { handlesRef.current.swatch = el; }}
            className="h-2 w-2 rounded-[2px] border border-black/15"
            style={{ backgroundColor: initialHex }}
          />
          <span ref={(el) => { handlesRef.current.hex = el; }}>{initialHex}</span>
        </span>
      </div>
    </div>
  );
}
