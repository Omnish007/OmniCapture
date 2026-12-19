import React, { useEffect, useRef } from 'react';
import {
  ArrowUpRight,
  Check,
  Circle,
  Copy,
  Edit3,
  Eraser,
  EyeOff,
  FolderDown,
  Grid3x3,
  Highlighter,
  ListOrdered,
  Minus,
  MousePointer,
  Paintbrush,
  Pencil,
  Pin,
  Redo2,
  Save,
  ScanText,
  ShieldAlert,
  Square,
  Type,
  Undo2,
} from 'lucide-react';
import type { AppSettings, MaskShape, PrivacyMask } from '../../shared/contracts';
import {
  isDrawTool,
  isPrivacyTool,
  OVERLAY_COLOR_SWATCHES,
  type OverlayTool,
} from './overlayHelpers';

interface OverlayToolbarProps {
  pos: { x: number; y: number; placement?: 'bottom' | 'top' | 'right' | 'left' | 'inside-bottom' };
  viewport?: { width: number; height: number };
  onSizeChange?: (size: { width: number; height: number }) => void;
  activeTool: OverlayTool;
  setActiveTool: (t: OverlayTool) => void;
  drawColor: string;
  setDrawColor: (c: string) => void;
  strokeWidth: number;
  setStrokeWidth: (v: number) => void;
  fontSize: number;
  setFontSize: (v: number) => void;
  maskShape: MaskShape;
  setMaskShape: (s: MaskShape) => void;
  blurRadius: number;
  setBlurRadius: (v: number) => void;
  blurFeather: number;
  setBlurFeather: (v: number) => void;
  pixelSize: number;
  setPixelSize: (v: number) => void;
  maskOpacity: number;
  setMaskOpacity: (v: number) => void;
  brushSize: number;
  setBrushSize: (v: number) => void;
  redactColor: string;
  setRedactColor: (v: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  hasSelectedItem: boolean;
  selectedMask: PrivacyMask | null;
  isCommitting: boolean;
  settings: AppSettings;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onCommitAction: (action: 'save' | 'save_file' | 'copy' | 'edit' | 'pin' | 'ocr') => void;
}

const DRAW_TOOL_ITEMS: Array<{
  id: OverlayTool;
  label: string;
  aria: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'arrow', label: 'Arrow', aria: 'Arrow tool', shortcut: 'A', icon: ArrowUpRight },
  { id: 'line', label: 'Line', aria: 'Line tool', shortcut: 'L', icon: Minus },
  { id: 'rect', label: 'Rectangle', aria: 'Rectangle tool', shortcut: 'R', icon: Square },
  { id: 'ellipse', label: 'Ellipse', aria: 'Ellipse tool', shortcut: 'O', icon: Circle },
  { id: 'pen', label: 'Pen', aria: 'Pen tool', shortcut: 'P', icon: Pencil },
  { id: 'highlighter', label: 'Highlighter', aria: 'Highlighter tool', shortcut: 'H', icon: Highlighter },
  { id: 'text', label: 'Text', aria: 'Text tool', shortcut: 'T', icon: Type },
  { id: 'step', label: 'Step', aria: 'Step badge tool', shortcut: 'N', icon: ListOrdered },
];

export const OverlayToolbar = React.memo(function OverlayToolbar(props: OverlayToolbarProps) {
  const {
    pos, viewport, onSizeChange, activeTool, setActiveTool,
    drawColor, setDrawColor, strokeWidth, setStrokeWidth, fontSize, setFontSize,
    maskShape, setMaskShape, blurRadius, setBlurRadius, blurFeather, setBlurFeather,
    pixelSize, setPixelSize, maskOpacity, setMaskOpacity,
    brushSize, setBrushSize, redactColor, setRedactColor,
    canUndo, canRedo, hasSelectedItem, isCommitting, settings,
    onUndo, onRedo, onDeleteSelected, onCommitAction,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !onSizeChange || typeof ResizeObserver === 'undefined') return;
    const report = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        onSizeChange({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    report();
    const obs = new ResizeObserver(report);
    obs.observe(el);
    return () => obs.disconnect();
  }, [onSizeChange, activeTool, maskShape, viewport?.width, viewport?.height]);

  const showSettingsDrawer = activeTool !== 'select';
  const expandUpward = pos.placement === 'top' || pos.placement === 'inside-bottom';
  const vh = viewport?.height ?? (typeof window !== 'undefined' ? window.innerHeight : 900);
  const measuredH = containerRef.current?.offsetHeight || 56;
  // Anchor bottom-edge / top-of-selection toolbars with CSS `bottom` so frame-0 & drawers never clip offscreen
  const positionStyle: React.CSSProperties =
    pos.placement === 'inside-bottom'
      ? { left: '50%', bottom: 20, transform: 'translateX(-50%)' }
      : pos.placement === 'top'
        ? {
            left: pos.x,
            bottom: Math.max(16, Math.min(Math.max(16, vh - measuredH - 16), vh - pos.y - measuredH)),
          }
        : { left: pos.x, top: Math.max(12, Math.min(Math.max(12, vh - measuredH - 16), pos.y)) };

  const iconBtnBase =
    'inline-flex h-8 w-8 items-center justify-center rounded-[9px] transition-all duration-150';
  const inactiveBtn =
    'text-slate-600 dark:text-zinc-300 hover:bg-slate-900/[0.06] dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white';
  const activeBlueBtn =
    'bg-blue-600 text-white shadow-[0_2px_8px_rgba(37,99,235,0.38)]';
  const actionBtn =
    'inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-900/[0.06] dark:hover:bg-white/10 whitespace-nowrap transition-colors disabled:opacity-40';

  return (
    <div
      ref={containerRef}
      style={positionStyle}
      data-testid="overlay-contextual-toolbar"
      data-placement={pos.placement || 'bottom'}
      className={`fixed z-50 flex items-center gap-2 max-w-[calc(100vw-24px)] ${
        expandUpward ? 'flex-col-reverse' : 'flex-col overlay-toolbar-enter'
      }`}
    >
      {/* Primary sculpted obsidian/porcelain glass studio action dock */}
      <div className="flex flex-wrap items-center gap-1 rounded-[18px] bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 px-2.5 py-1.5 ring-1 ring-slate-900/12 dark:ring-white/[0.12] shadow-[0_22px_52px_-12px_rgba(15,23,42,0.42),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_22px_52px_-12px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl">
        {/* Selection / Move */}
        <button
          type="button"
          onClick={() => setActiveTool('select')}
          aria-label="Select tool"
          title="Move / Resize Selection (V)"
          className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-medium transition-all whitespace-nowrap ${
            activeTool === 'select' ? activeBlueBtn : inactiveBtn
          }`}
        >
          <MousePointer className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Move</span>
        </button>

        <div className="mx-1 h-5 w-px bg-slate-900/10 dark:bg-white/14" />

        {/* Draw & Annotate tools */}
        <div className="flex items-center gap-0.5 rounded-[10px] bg-slate-100/80 dark:bg-white/[0.06] p-0.5">
          {DRAW_TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTool(item.id)}
                aria-label={item.aria}
                title={`${item.label} (${item.shortcut})`}
                className={`${iconBtnBase} h-7 w-7 ${active ? activeBlueBtn : inactiveBtn}`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}
        </div>

        <div className="mx-1 h-5 w-px bg-slate-900/10 dark:bg-white/14" />

        {/* Privacy redaction controls */}
        <div className="flex items-center gap-0.5">
          {settings.editor.overlayPrivacyToolsVisible.blur && (
            <button
              type="button"
              onClick={() => setActiveTool('blur')}
              title="Live Blur (B) — visual softening only"
              aria-label="Blur tool"
              className={`inline-flex h-8 items-center gap-1 rounded-[9px] px-2.5 text-[12px] font-medium transition-all whitespace-nowrap ${
                activeTool === 'blur' ? activeBlueBtn : inactiveBtn
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Blur</span>
            </button>
          )}
          {settings.editor.overlayPrivacyToolsVisible.pixelate && (
            <button
              type="button"
              onClick={() => setActiveTool('pixelate')}
              title="Live Pixelate (Shift+B)"
              aria-label="Pixelate tool"
              className={`inline-flex h-8 items-center gap-1 rounded-[9px] px-2.5 text-[12px] font-medium transition-all whitespace-nowrap ${
                activeTool === 'pixelate' ? activeBlueBtn : inactiveBtn
              }`}
            >
              <Grid3x3 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Pixel</span>
            </button>
          )}
          {settings.editor.overlayPrivacyToolsVisible.redact && (
            <button
              type="button"
              onClick={() => setActiveTool('redact')}
              title="Solid Redact (Shift+R) — irreversible 100% opaque fill for secrets"
              aria-label="Solid Redact tool"
              className={`inline-flex h-8 items-center gap-1 rounded-[9px] px-2.5 text-[12px] font-medium transition-all whitespace-nowrap ${
                activeTool === 'redact'
                  ? 'bg-amber-500 text-zinc-950 shadow-[0_2px_8px_rgba(245,158,11,0.38)]'
                  : inactiveBtn
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Redact</span>
            </button>
          )}
        </div>

        <div className="mx-1 h-5 w-px bg-slate-900/10 dark:bg-white/14" />

        {/* Undo / Redo / Delete */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo privacy mask"
            title="Undo (Ctrl+Z)"
            className={`${iconBtnBase} text-slate-600 dark:text-zinc-300 hover:bg-slate-900/[0.06] dark:hover:bg-white/10 disabled:opacity-30`}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo privacy mask"
            title="Redo (Ctrl+Shift+Z)"
            className={`${iconBtnBase} text-slate-600 dark:text-zinc-300 hover:bg-slate-900/[0.06] dark:hover:bg-white/10 disabled:opacity-30`}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          {hasSelectedItem && (
            <button
              type="button"
              onClick={onDeleteSelected}
              aria-label="Delete selected mask"
              title="Delete selected item (Del)"
              className={`${iconBtnBase} text-red-600 dark:text-red-400 hover:bg-red-500/12`}
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="mx-1 h-5 w-px bg-slate-900/10 dark:bg-white/14" />

        {/* Export / Quick Actions */}
        <div className="flex items-center gap-0.5">
          <button type="button" disabled={isCommitting} onClick={() => onCommitAction('copy')} aria-label="Copy composed screenshot" title="Copy to Clipboard (Ctrl+C)" className={actionBtn}>
            <Copy className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Copy</span>
          </button>
          <button type="button" disabled={isCommitting} onClick={() => onCommitAction('edit')} aria-label="Open in Annotation Editor" title="Open in Full Annotation Studio" className={actionBtn}>
            <Edit3 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Edit</span>
          </button>
          <button type="button" disabled={isCommitting} onClick={() => onCommitAction('pin')} aria-label="Pin floating screenshot" title="Pin Floating Reference" className={actionBtn}>
            <Pin className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Pin</span>
          </button>
          <button type="button" disabled={isCommitting} onClick={() => onCommitAction('ocr')} aria-label="Save and run OCR & QR inspection" title="Save & Run OCR / QR Inspect" className={actionBtn}>
            <ScanText className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">OCR</span>
          </button>
          {Boolean(window.omniDesktop?.saveCaptureFile) && (
            <button
              type="button"
              disabled={isCommitting}
              onClick={() => onCommitAction('save_file')}
              aria-label="Save screenshot file to Pictures"
              title="Save PNG/JPG to ~/Pictures/OmniCapture (Ctrl+S)"
              className={actionBtn}
            >
              <FolderDown className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">File</span>
            </button>
          )}
          <button
            type="button"
            disabled={isCommitting}
            onClick={() => onCommitAction('save')}
            aria-label="Save screenshot to library"
            title="Save to Library (Enter)"
            className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-blue-600 px-3 text-[12px] font-semibold text-white shadow-[0_2px_10px_rgba(37,99,235,0.4)] hover:bg-blue-700 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {isCommitting ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            Save
          </button>
        </div>
      </div>

      {/* Separate animated contextual tool settings drawer */}
      {showSettingsDrawer && isDrawTool(activeTool) && (
        <div
          data-testid="overlay-tool-options"
          className="overlay-drop-enter flex flex-wrap items-center justify-between gap-4 rounded-[16px] bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 px-3.5 py-2 text-[12px] text-slate-700 dark:text-zinc-200 ring-1 ring-slate-900/12 dark:ring-white/[0.12] shadow-[0_18px_40px_-10px_rgba(15,23,42,0.34),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_18px_40px_-10px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-slate-500 dark:text-zinc-400">
              Color
            </span>
            <div className="flex items-center gap-1.5">
              {OVERLAY_COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  onClick={() => setDrawColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-[18px] w-[18px] rounded-full border transition-transform ${
                    drawColor === c
                      ? 'scale-115 border-white ring-2 ring-blue-500 shadow-sm'
                      : 'border-slate-900/15 dark:border-white/25 hover:scale-105'
                  }`}
                />
              ))}
            </div>
            {activeTool === 'text' ? (
              <label className="ml-2 inline-flex items-center gap-2 text-slate-600 dark:text-zinc-300">
                <span className="text-[11px] font-medium">Size</span>
                <input type="range" min={12} max={36} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-20 accent-blue-600" />
                <span className="font-mono text-[11px] tabular-nums w-8 text-slate-800 dark:text-zinc-100">{fontSize}px</span>
              </label>
            ) : activeTool !== 'step' ? (
              <label className="ml-2 inline-flex items-center gap-2 text-slate-600 dark:text-zinc-300">
                <span className="text-[11px] font-medium">Stroke</span>
                <input type="range" min={1} max={14} value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} className="w-20 accent-blue-600" />
                <span className="font-mono text-[11px] tabular-nums w-7 text-slate-800 dark:text-zinc-100">{strokeWidth}px</span>
              </label>
            ) : null}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-zinc-400">
            {activeTool === 'text'
              ? 'Click inside selection to add text'
              : activeTool === 'step'
                ? 'Click to place numbered step'
                : 'Drag inside selection to draw'}
          </span>
        </div>
      )}

      {showSettingsDrawer && isPrivacyTool(activeTool) && (
        <div
          data-testid="overlay-tool-options"
          className="overlay-drop-enter flex flex-wrap items-center justify-between gap-4 rounded-[16px] bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 px-3.5 py-2 text-[12px] text-slate-700 dark:text-zinc-200 ring-1 ring-slate-900/12 dark:ring-white/[0.12] shadow-[0_18px_40px_-10px_rgba(15,23,42,0.34),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_18px_40px_-10px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-0.5 rounded-[10px] bg-slate-900/[0.06] dark:bg-black/35 p-0.5 ring-1 ring-inset ring-slate-900/[0.05] dark:ring-white/[0.06]">
              <button
                type="button"
                onClick={() => setMaskShape('rect')}
                className={`inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1 text-[11px] font-medium transition-all ${
                  maskShape === 'rect'
                    ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-zinc-300'
                }`}
              >
                <Square className="h-3 w-3" />
                Rect
              </button>
              <button
                type="button"
                onClick={() => setMaskShape('brush')}
                className={`inline-flex items-center gap-1 rounded-[6px] px-2.5 py-1 text-[11px] font-medium transition-all ${
                  maskShape === 'brush'
                    ? 'bg-white dark:bg-zinc-800 text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'text-slate-600 dark:text-zinc-300'
                }`}
              >
                <Paintbrush className="h-3 w-3" />
                Brush
              </button>
            </div>

            {activeTool === 'blur' && (
              <>
                <label className="inline-flex items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 dark:text-zinc-400">Radius</span>
                  <input type="range" min={4} max={32} value={blurRadius} onChange={(e) => setBlurRadius(Number(e.target.value))} className="w-16 accent-blue-600" />
                  <span className="font-mono tabular-nums w-7">{blurRadius}px</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 dark:text-zinc-400">Feather</span>
                  <input type="range" min={0} max={12} value={blurFeather} onChange={(e) => setBlurFeather(Number(e.target.value))} className="w-14 accent-blue-600" />
                  <span className="font-mono tabular-nums w-6">{blurFeather}px</span>
                </label>
              </>
            )}

            {activeTool === 'pixelate' && (
              <label className="inline-flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 dark:text-zinc-400">Block</span>
                <input type="range" min={6} max={40} value={pixelSize} onChange={(e) => setPixelSize(Number(e.target.value))} className="w-16 accent-blue-600" />
                <span className="font-mono tabular-nums w-7">{pixelSize}px</span>
              </label>
            )}

            {(activeTool === 'blur' || activeTool === 'pixelate') && (
              <label className="inline-flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 dark:text-zinc-400">Strength</span>
                <input type="range" min={0.25} max={1} step={0.05} value={maskOpacity} onChange={(e) => setMaskOpacity(Number(e.target.value))} className="w-14 accent-blue-600" />
                <span className="font-mono tabular-nums w-8">{Math.round(maskOpacity * 100)}%</span>
              </label>
            )}

            {maskShape === 'brush' && (
              <label className="inline-flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 dark:text-zinc-400">Brush</span>
                <input type="range" min={10} max={64} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="w-14 accent-blue-600" />
                <span className="font-mono tabular-nums w-7">{brushSize}px</span>
              </label>
            )}

            {activeTool === 'redact' && (
              <label className="inline-flex items-center gap-2 text-[11px]">
                <span className="text-slate-500 dark:text-zinc-400">Fill</span>
                <input type="color" value={redactColor} onChange={(e) => setRedactColor(e.target.value)} className="h-5 w-6 cursor-pointer rounded border border-slate-300 dark:border-white/25 bg-transparent p-0" />
                <span className="font-medium text-amber-700 dark:text-amber-300">100% opaque</span>
              </label>
            )}
          </div>

          <span className="text-[11px] text-slate-500 dark:text-zinc-400">
            {activeTool === 'redact'
              ? 'Irreversibly overwrites pixels on export.'
              : 'Visual softening — use Redact for secrets.'}
          </span>
        </div>
      )}
    </div>
  );
});
