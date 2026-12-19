import React from 'react';
import {
  ArrowLeftRight,
  ArrowUpRight,
  Circle,
  Crop,
  EyeOff,
  Grid3x3,
  Hash,
  Highlighter,
  MessageSquare,
  Minus,
  MousePointer,
  Pen,
  Pipette,
  RectangleHorizontal,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Type,
} from 'lucide-react';
import type { AnnotationType } from '../../shared/contracts';

export type EditorTool = 'select' | 'crop' | 'eyedropper' | AnnotationType;

interface ToolDef {
  id: EditorTool;
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
}

const TOOL_GROUPS: ToolDef[][] = [
  [
    { id: 'select', label: 'Select', shortcut: 'V', icon: <MousePointer className="h-4 w-4" /> },
    { id: 'crop', label: 'Crop', shortcut: 'C', icon: <Crop className="h-4 w-4" /> },
    { id: 'eyedropper', label: 'Eyedropper', shortcut: 'I', icon: <Pipette className="h-4 w-4" /> },
  ],
  [
    { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: <ArrowUpRight className="h-4 w-4" /> },
    { id: 'double_arrow', label: '2-Way', icon: <ArrowLeftRight className="h-4 w-4" /> },
    { id: 'line', label: 'Line', shortcut: 'L', icon: <Minus className="h-4 w-4" /> },
    { id: 'rect', label: 'Rect', shortcut: 'R', icon: <Square className="h-4 w-4" /> },
    { id: 'rounded_rect', label: 'Round', icon: <RectangleHorizontal className="h-4 w-4" /> },
    { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: <Circle className="h-4 w-4" /> },
  ],
  [
    { id: 'pen', label: 'Pen', shortcut: 'P', icon: <Pen className="h-4 w-4" /> },
    { id: 'highlighter', label: 'Mark', shortcut: 'H', icon: <Highlighter className="h-4 w-4" /> },
    { id: 'text', label: 'Text', shortcut: 'T', icon: <Type className="h-4 w-4" /> },
    { id: 'callout', label: 'Callout', icon: <MessageSquare className="h-4 w-4" /> },
    { id: 'step', label: 'Step', shortcut: 'N', icon: <Hash className="h-4 w-4" /> },
  ],
  [
    { id: 'spotlight', label: 'Spot', icon: <Sparkles className="h-4 w-4" /> },
    { id: 'magnifier', label: 'Loupe', icon: <Search className="h-4 w-4" /> },
    { id: 'blur', label: 'Blur', shortcut: 'B', icon: <EyeOff className="h-4 w-4" /> },
    { id: 'pixelate', label: 'Pixel', icon: <Grid3x3 className="h-4 w-4" /> },
    { id: 'redact', label: 'Redact', icon: <ShieldAlert className="h-4 w-4" /> },
  ],
];

const TOOL_META: Record<EditorTool, { name: string; hint: string }> = {
  select: { name: 'Select & Move', hint: 'Click any item to select or drag.' },
  crop: { name: 'Crop Canvas', hint: 'Drag over the area you want to keep.' },
  eyedropper: { name: 'Eyedropper', hint: 'Click any pixel on the canvas to sample its exact color.' },
  arrow: { name: 'Arrow', hint: 'Drag to draw a directional arrow.' },
  double_arrow: { name: 'Double Arrow', hint: 'Drag to measure or link two spots.' },
  line: { name: 'Line', hint: 'Drag to draw a straight divider.' },
  rect: { name: 'Rectangle', hint: 'Drag to outline a UI section.' },
  rounded_rect: { name: 'Rounded Frame', hint: 'Drag to draw a soft rounded box.' },
  ellipse: { name: 'Ellipse', hint: 'Drag to circle an area.' },
  pen: { name: 'Freehand Pen', hint: 'Draw freely across the image.' },
  highlighter: { name: 'Highlighter', hint: 'Drag to softly emphasize text.' },
  text: { name: 'Text Label', hint: 'Click anywhere on the image to type.' },
  callout: { name: 'Callout Bubble', hint: 'Click to place a speech note.' },
  step: { name: 'Step Counter', hint: 'Click to stamp 1, 2, 3 markers.' },
  spotlight: { name: 'Spotlight', hint: 'Drag around the region to keep bright.' },
  magnifier: { name: 'Magnifier Loupe', hint: 'Drag to place a 2× zoom lens.' },
  blur: { name: 'Blur Region', hint: 'Drag over sensitive details to soften.' },
  pixelate: { name: 'Pixelate Region', hint: 'Drag to mosaic private text or faces.' },
  redact: { name: 'Solid Redact', hint: 'Drag to permanently mask secrets.' },
};

const SWATCHES = ['#2563EB', '#DC2626', '#16A34A', '#D97706', '#7C3AED', '#0F172A', '#FFFFFF'];

export function EditorFloatingDock({
  activeTool,
  setActiveTool,
}: {
  activeTool: EditorTool;
  setActiveTool: (t: EditorTool) => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="Annotation tools"
      className="flex max-w-full items-center gap-1 overflow-x-auto rounded-[18px] bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 p-1.5 ring-1 ring-slate-900/12 dark:ring-white/[0.12] shadow-[0_20px_48px_-12px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_20px_48px_-12px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl"
    >
      {TOOL_GROUPS.map((group, gIdx) => (
        <React.Fragment key={gIdx}>
          {gIdx > 0 && <span className="mx-0.5 h-6 w-px shrink-0 bg-[var(--color-border-subtle)]" />}
          <div className="flex items-center gap-0.5">
            {group.map((tool) => {
              const active = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveTool(tool.id)}
                  aria-label={`${tool.label} tool`}
                  aria-pressed={active}
                  title={tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-[background-color,color,transform,box-shadow] duration-120 active:scale-[0.95] ${
                    active
                      ? 'bg-[var(--color-primary)] text-white shadow-[0_3px_10px_-2px_rgba(37,99,235,0.45)]'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {tool.icon}
                </button>
              );
            })}
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

export function EditorInspectorPanel({
  activeTool,
  setActiveTool,
  color,
  setColor,
  strokeWidth,
  setStrokeWidth,
  fontSize,
  setFontSize,
  blurRadius,
  setBlurRadius,
  pixelSize,
  setPixelSize,
  padding,
  setPadding,
  roundedCorners,
  setRoundedCorners,
  watermarkText,
  setWatermarkText,
  exportFormat,
  setExportFormat,
  scaleMultiplier,
  setScaleMultiplier,
  annotationCount,
  hasRedactions,
}: {
  activeTool: EditorTool;
  setActiveTool: (t: EditorTool) => void;
  color: string;
  setColor: (c: string) => void;
  strokeWidth: number;
  setStrokeWidth: (v: number) => void;
  fontSize: number;
  setFontSize: (v: number) => void;
  blurRadius: number;
  setBlurRadius: (v: number) => void;
  pixelSize: number;
  setPixelSize: (v: number) => void;
  padding: number;
  setPadding: (v: number) => void;
  roundedCorners: number;
  setRoundedCorners: (v: number) => void;
  watermarkText: string;
  setWatermarkText: (v: string) => void;
  exportFormat: 'png' | 'jpeg' | 'webp' | 'pdf';
  setExportFormat: (f: 'png' | 'jpeg' | 'webp' | 'pdf') => void;
  scaleMultiplier: 1 | 2;
  setScaleMultiplier: (s: 1 | 2) => void;
  annotationCount: number;
  hasRedactions: boolean;
}) {
  const meta = TOOL_META[activeTool];
  const isTextTool = activeTool === 'text' || activeTool === 'callout' || activeTool === 'step';
  const isPrivacy = activeTool === 'blur' || activeTool === 'pixelate' || activeTool === 'redact';

  return (
    <aside className="hidden md:flex w-64 shrink-0 flex-col justify-between overflow-y-auto border-l border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
      <div className="space-y-5">
        {/* Active Tool Header */}
        <section className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-[var(--font-display)] text-[14px] font-semibold text-[var(--color-text-primary)]">
              {meta.name}
            </h2>
            {annotationCount > 0 && (
              <span className="font-mono text-[11px] tabular-nums text-[var(--color-text-muted)]">
                {annotationCount} {annotationCount === 1 ? 'item' : 'items'}
              </span>
            )}
          </div>
          <p className="text-[12px] leading-relaxed text-[var(--color-text-muted)]">{meta.hint}</p>
        </section>

        {/* Style Controls */}
        {activeTool !== 'crop' && (
          <section className="space-y-4 border-t border-[var(--color-border-subtle)] pt-4">
            {!isPrivacy && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--color-text-muted)]">
                    Color
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTool('eyedropper')}
                    aria-label="Pick color from canvas"
                    aria-pressed={activeTool === 'eyedropper'}
                    title="Eyedropper Color Picker (I)"
                    className={`inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 font-mono text-[10.5px] font-medium transition-colors ${
                      activeTool === 'eyedropper'
                        ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]'
                        : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    <Pipette className="h-3 w-3" />
                    {color.toUpperCase()}
                  </button>
                </div>
                <div className="grid grid-cols-8 items-center gap-1.5">
                  {SWATCHES.map((sw) => {
                    const active = color.toUpperCase() === sw;
                    return (
                      <button
                        key={sw}
                        type="button"
                        aria-label={`Color ${sw}`}
                        onClick={() => setColor(sw)}
                        style={{ backgroundColor: sw }}
                        className={`h-[22px] w-[22px] rounded-full border transition-transform ${
                          active
                            ? 'scale-110 ring-2 ring-[var(--color-primary)] ring-offset-2 ring-offset-[var(--color-bg-surface)] border-transparent'
                            : 'border-[var(--color-border-strong)] hover:scale-105'
                        }`}
                      />
                    );
                  })}
                  {(() => {
                    const isCustom = !SWATCHES.includes(color.toUpperCase());
                    return (
                      <label
                        title="Custom color"
                        style={{
                          background:
                            'conic-gradient(from 0deg, #ef4444, #f59e0b, #22c55e, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
                        }}
                        className={`relative flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-full transition-transform ${
                          isCustom
                            ? 'scale-110 ring-2 ring-[var(--color-primary)] ring-offset-2 ring-offset-[var(--color-bg-surface)]'
                            : 'hover:scale-105'
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full border border-white/90 shadow-xs"
                          style={{ backgroundColor: isCustom ? color : 'var(--color-bg-surface)' }}
                        />
                        <input
                          type="color"
                          value={color}
                          aria-label="Custom annotation color"
                          onChange={(e) => setColor(e.target.value)}
                          className="sr-only"
                        />
                      </label>
                    );
                  })()}
                </div>
              </div>
            )}

            {isTextTool && (
              <label className="block space-y-1.5 text-[12.5px]">
                <span className="flex justify-between text-[var(--color-text-secondary)]">
                  <span>Text Size</span>
                  <span className="font-mono tabular-nums text-[var(--color-text-primary)]">{fontSize}px</span>
                </span>
                <input
                  type="range"
                  min={12}
                  max={40}
                  step={1}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  className="w-full accent-[var(--color-primary)]"
                />
              </label>
            )}

            {!isPrivacy && !isTextTool && (
              <label className="block space-y-1.5 text-[12.5px]">
                <span className="flex justify-between text-[var(--color-text-secondary)]">
                  <span>Stroke Width</span>
                  <span className="font-mono tabular-nums text-[var(--color-text-primary)]">{strokeWidth}px</span>
                </span>
                <input
                  type="range"
                  min={1}
                  max={16}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="w-full accent-[var(--color-primary)]"
                />
              </label>
            )}

            {(activeTool === 'blur' || activeTool === 'select') && (
              <label className="block space-y-1.5 text-[12.5px]">
                <span className="flex justify-between text-[var(--color-text-secondary)]">
                  <span>Blur Strength</span>
                  <span className="font-mono tabular-nums text-[var(--color-text-primary)]">{blurRadius}px</span>
                </span>
                <input
                  type="range"
                  min={4}
                  max={32}
                  value={blurRadius}
                  onChange={(e) => setBlurRadius(Number(e.target.value))}
                  className="w-full accent-[var(--color-primary)]"
                />
              </label>
            )}

            {(activeTool === 'pixelate' || activeTool === 'select') && (
              <label className="block space-y-1.5 text-[12.5px]">
                <span className="flex justify-between text-[var(--color-text-secondary)]">
                  <span>Pixel Block</span>
                  <span className="font-mono tabular-nums text-[var(--color-text-primary)]">{pixelSize}px</span>
                </span>
                <input
                  type="range"
                  min={6}
                  max={40}
                  value={pixelSize}
                  onChange={(e) => setPixelSize(Number(e.target.value))}
                  className="w-full accent-[var(--color-primary)]"
                />
              </label>
            )}
          </section>
        )}

        {/* Canvas Frame & Watermark */}
        <section className="space-y-3.5 border-t border-[var(--color-border-subtle)] pt-4">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--color-text-muted)]">
            Canvas &amp; Frame
          </p>
          <label className="block space-y-1.5 text-[12.5px]">
            <span className="flex justify-between text-[var(--color-text-secondary)]">
              <span>Padding</span>
              <span className="font-mono tabular-nums text-[var(--color-text-primary)]">{padding}px</span>
            </span>
            <input
              type="range"
              min={0}
              max={64}
              step={8}
              value={padding}
              onChange={(e) => setPadding(Number(e.target.value))}
              className="w-full accent-[var(--color-primary)]"
            />
          </label>
          <label className="block space-y-1.5 text-[12.5px]">
            <span className="flex justify-between text-[var(--color-text-secondary)]">
              <span>Corners</span>
              <span className="font-mono tabular-nums text-[var(--color-text-primary)]">{roundedCorners}px</span>
            </span>
            <input
              type="range"
              min={0}
              max={24}
              step={4}
              value={roundedCorners}
              onChange={(e) => setRoundedCorners(Number(e.target.value))}
              className="w-full accent-[var(--color-primary)]"
            />
          </label>
          <label className="block space-y-1.5 text-[12.5px]">
            <span className="text-[var(--color-text-secondary)]">Watermark</span>
            <input
              type="text"
              value={watermarkText}
              onChange={(e) => setWatermarkText(e.target.value)}
              placeholder="Optional corner mark…"
              className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] px-3 text-[12.5px] text-[var(--color-text-primary)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </label>
        </section>

        {/* Export Controls */}
        <section className="space-y-3 border-t border-[var(--color-border-subtle)] pt-4">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--color-text-muted)]">
            Export
          </p>
          <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
            <label className="block space-y-1">
              <span className="text-[var(--color-text-secondary)]">Format</span>
              <select
                aria-label="Export format"
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as 'png' | 'jpeg' | 'webp' | 'pdf')}
                className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] px-2.5 text-[12.5px]"
              >
                <option value="png">PNG</option>
                <option value="jpeg">JPEG</option>
                <option value="webp">WebP</option>
                <option value="pdf">PDF</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--color-text-secondary)]">Scale</span>
              <select
                aria-label="Export scale"
                value={scaleMultiplier}
                onChange={(e) => setScaleMultiplier(Number(e.target.value) as 1 | 2)}
                className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] px-2.5 font-mono text-[12.5px]"
              >
                <option value={1}>1×</option>
                <option value={2}>2×</option>
              </select>
            </label>
          </div>
          {hasRedactions && (
            <p className="rounded-[var(--radius-md)] bg-[var(--color-warning-subtle)] px-3 py-2 text-[11.5px] leading-snug text-[var(--color-warning-text)]">
              Redactions are permanently flattened when saved or exported.
            </p>
          )}
        </section>
      </div>

      <p className="mt-5 border-t border-[var(--color-border-subtle)] pt-3 text-[11px] leading-relaxed text-[var(--color-text-muted)]">
        <span className="font-mono">Ctrl+Z</span> Undo · <span className="font-mono">Ctrl+S</span> Save · <span className="font-mono">Del</span> Remove
      </p>
    </aside>
  );
}
