import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FlipHorizontal,
  FlipVertical,
  Redo2,
  RotateCw,
  Save,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AnnotationObject, AppSettings, CaptureItem, Point, Rect } from '../../shared/contracts';
import {
  annotationsContainPrivacyMask,
  createHistoryStack,
  pushHistoryState,
  redoHistoryState,
  sampleRgbaBufferHex,
  undoHistoryState,
} from '../../shared/domainLogic';
import { composeCroppedCapture, composeCroppedCaptureCanvas, loadImageElement, transformImageToCanvas } from '../../lib/imageProcessor';
import { copyCanvasToClipboard } from '../../lib/clipboardUtils';
import { Button } from '../../components/ui/Primitives';
import { EditorFloatingDock, EditorInspectorPanel, type EditorTool } from './EditorToolRail';
import {
  hitTestAnnotation,
  renderEditorFrame,
  translateAnnotation,
  type PrivacyCacheEntry,
} from './editorHelpers';

export function AnnotationEditorModal({
  capture,
  settings,
  onClose,
  onSaveExport,
  onNotify,
}: {
  capture: CaptureItem;
  settings: AppSettings;
  onClose: () => void;
  onSaveExport: (
    captureId: string,
    payload: { title: string; exportedDataUrl: string; annotations: AnnotationObject[]; hasRedactions: boolean; width: number; height: number },
  ) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const privacyCacheRef = useRef<PrivacyCacheEntry | null>(null);
  const moveRafRef = useRef<number | null>(null);
  const latestPtRef = useRef<Point | null>(null);
  const movingAnnRef = useRef<{ id: string; startPt: Point; originAnn: AnnotationObject } | null>(null);
  const prevToolRef = useRef<EditorTool>('arrow');
  const sampledPixelsRef = useRef<{ data: Uint8ClampedArray; width: number; height: number } | null>(null);
  const dropperBadgeRef = useRef<HTMLDivElement | null>(null);
  const dropperSwatchRef = useRef<HTMLSpanElement | null>(null);
  const dropperHexRef = useRef<HTMLSpanElement | null>(null);

  const initialAnnotations = (() => {
    try { return JSON.parse(capture.annotationsJson || '[]') as AnnotationObject[]; } catch { return []; }
  })();

  const [title, setTitle] = useState(capture.title);
  const [activeTool, setActiveTool] = useState<EditorTool>(settings.editor.defaultTool as EditorTool);
  const [color, setColor] = useState(settings.editor.defaultColor);
  const [strokeWidth, setStrokeWidth] = useState(settings.editor.defaultStrokeWidth);
  const [fontSize, setFontSize] = useState(settings.editor.defaultFontSize || 16);
  const [blurRadius, setBlurRadius] = useState(settings.editor.blurRadius);
  const [pixelSize, setPixelSize] = useState(settings.editor.pixelSize);
  const [padding, setPadding] = useState(0);
  const [roundedCorners, setRoundedCorners] = useState(0);
  const [watermarkText, setWatermarkText] = useState('');
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp' | 'pdf'>(settings.capture.outputFormat);
  const [scaleMultiplier, setScaleMultiplier] = useState<1 | 2>(1);
  const [zoom, setZoom] = useState(1);

  const [history, setHistory] = useState(() => createHistoryStack<AnnotationObject[]>(initialAnnotations, settings.editor.undoHistoryDepth));
  const [draft, setDraft] = useState<AnnotationObject | null>(null);
  const [movingPreview, setMovingPreview] = useState<AnnotationObject | null>(null);
  const [cropRect, setCropRect] = useState<Rect | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragOrigin, setDragOrigin] = useState<Point | null>(null);
  const [textDraft, setTextDraft] = useState<{ x: number; y: number; screenX: number; screenY: number; value: string; kind: 'text' | 'callout' } | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [canvasDims, setCanvasDims] = useState({ width: capture.width, height: capture.height });
  const [renderTick, setRenderTick] = useState(0);
  const [isSaving, setIsSaving] = useState(false);

  const annotations = history.present;
  const hasRedactions = annotationsContainPrivacyMask(annotations);

  useEffect(() => {
    let active = true;
    const srcPath = `/api/assets/${capture.originalFilePath || capture.filePath}?t=${encodeURIComponent(capture.updatedAt)}`;
    loadImageElement(srcPath)
      .then((img) => {
        if (!active) return;
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d')?.drawImage(img, 0, 0);
        baseCanvasRef.current = c;
        setCanvasDims({ width: c.width, height: c.height });
        privacyCacheRef.current = null;
        setImageReady(true);
      })
      .catch(() => onNotify('Could not load source image into editor.'));
    return () => {
      active = false;
      if (moveRafRef.current) cancelAnimationFrame(moveRafRef.current);
    };
  }, [capture.filePath, capture.originalFilePath, capture.updatedAt, onNotify]);

  useEffect(() => {
    if (!imageReady || !canvasRef.current || !baseCanvasRef.current) return;
    const effective = movingPreview
      ? annotations.map((a) => (a.id === movingPreview.id ? movingPreview : a))
      : annotations;
    const combined = draft ? [...effective, draft] : effective;
    renderEditorFrame({
      canvas: canvasRef.current,
      base: baseCanvasRef.current,
      cacheRef: privacyCacheRef,
      combined,
      selectedId,
      blurRadius,
      pixelSize,
      redactFillColor: settings.editor.redactFillColor,
      cropRect,
      renderTick,
    });
    if (activeTool === 'eyedropper') {
      const ctx = canvasRef.current.getContext('2d', { willReadFrequently: true });
      if (ctx && canvasRef.current.width > 0 && canvasRef.current.height > 0) {
        try {
          const snap = ctx.getImageData(0, 0, canvasRef.current.width, canvasRef.current.height);
          sampledPixelsRef.current = { data: snap.data, width: canvasRef.current.width, height: canvasRef.current.height };
        } catch {
          sampledPixelsRef.current = null;
        }
      }
    }
  }, [imageReady, activeTool, annotations, draft, movingPreview, selectedId, blurRadius, pixelSize, settings.editor.redactFillColor, cropRect, renderTick]);

  const selectTool = useCallback((next: EditorTool) => {
    setActiveTool((curr) => {
      if (next === 'eyedropper' && curr !== 'eyedropper') {
        prevToolRef.current = curr;
      }
      return next;
    });
    if (next !== 'eyedropper' && dropperBadgeRef.current) {
      dropperBadgeRef.current.style.opacity = '0';
    }
  }, []);

  const commitAnnotations = useCallback((next: AnnotationObject[]) => {
    setHistory((prev) => pushHistoryState(prev, next));
  }, []);

  const buildComposedExport = useCallback(() => {
    const base = baseCanvasRef.current;
    if (!base) return null;
    return composeCroppedCapture(
      base,
      { x: 0, y: 0, width: base.width, height: base.height },
      [],
      annotations,
      { format: exportFormat, quality: settings.capture.quality, padding, roundedCorners, shadow: padding > 0, watermarkText, scaleMultiplier },
    );
  }, [annotations, exportFormat, padding, roundedCorners, scaleMultiplier, settings.capture.quality, watermarkText]);

  const handleSave = useCallback(async () => {
    const composed = buildComposedExport();
    if (!composed) return;
    setIsSaving(true);
    try {
      await onSaveExport(capture.id, {
        title: title.trim() || capture.title,
        exportedDataUrl: composed.dataUrl,
        annotations,
        hasRedactions: hasRedactions || capture.hasRedactions,
        width: composed.width,
        height: composed.height,
      });
      onNotify('Saved flattened export & non-destructive annotation project.');
      onClose();
    } finally {
      setIsSaving(false);
    }
  }, [annotations, buildComposedExport, capture.hasRedactions, capture.id, capture.title, hasRedactions, onClose, onNotify, onSaveExport, title]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.key === 'Escape') {
        if (textDraft) setTextDraft(null);
        else if (cropRect) setCropRect(null);
        else onClose();
        return;
      }
      if (inInput) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void handleSave(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); setHistory((h) => undoHistoryState(h)); }
      else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); setHistory((h) => redoHistoryState(h)); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        commitAnnotations(annotations.filter((a) => a.id !== selectedId));
        setSelectedId(null);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const keyMap: Record<string, EditorTool> = { v: 'select', c: 'crop', i: 'eyedropper', a: 'arrow', l: 'line', r: 'rect', o: 'ellipse', p: 'pen', h: 'highlighter', t: 'text', n: 'step', b: 'blur' };
        const mapped = keyMap[e.key.toLowerCase()];
        if (mapped) { e.preventDefault(); selectTool(mapped); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [textDraft, cropRect, onClose, handleSave, selectedId, annotations, commitAnnotations, selectTool]);

  const applyBaseTransform = (opts: { rotateDeg?: number; flipH?: boolean; flipV?: boolean; crop?: Rect | null }) => {
    const base = baseCanvasRef.current;
    if (!base) return;
    const next = transformImageToCanvas(base, { rotateDeg: opts.rotateDeg, flipH: opts.flipH, flipV: opts.flipV, cropRect: opts.crop });
    baseCanvasRef.current = next;
    setCanvasDims({ width: next.width, height: next.height });
    privacyCacheRef.current = null;
    setCropRect(null);
    setRenderTick((t) => t + 1);
  };

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) * e.currentTarget.width) / rect.width),
      y: Math.round(((e.clientY - rect.top) * e.currentTarget.height) / rect.height),
    };
  };

  const readCanvasPixelHex = (pt: Point): string => {
    const buf = sampledPixelsRef.current;
    if (buf) return sampleRgbaBufferHex(buf.data, buf.width, buf.height, pt.x, pt.y).hex;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return color;
    const px = ctx.getImageData(Math.max(0, pt.x), Math.max(0, pt.y), 1, 1).data;
    return `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasPoint(e);
    if (activeTool === 'eyedropper') {
      const hex = readCanvasPixelHex(pt);
      setColor(hex);
      if (dropperBadgeRef.current) dropperBadgeRef.current.style.opacity = '0';
      try { void navigator.clipboard?.writeText(hex)?.catch(() => {}); } catch { /* Headless fallback */ }
      onNotify(`Sampled color ${hex} (copied to clipboard).`);
      setActiveTool(prevToolRef.current || 'arrow');
      return;
    }
    if (activeTool === 'text' || activeTool === 'callout') {
      setTextDraft({ x: pt.x, y: pt.y, screenX: e.clientX, screenY: e.clientY, value: '', kind: activeTool });
      return;
    }
    if (activeTool === 'step') {
      const nextStep = annotations.filter((a) => a.type === 'step').length + 1;
      const stepObj: AnnotationObject = {
        id: `ann-${Date.now()}`, type: 'step', x: pt.x, y: pt.y, width: 30, height: 30,
        color, strokeWidth, opacity: 1, fontSize, stepNumber: nextStep,
        blurRadius, pixelSize, cornerRadius: 8,
      };
      commitAnnotations([...annotations, stepObj]);
      setSelectedId(stepObj.id);
      return;
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (activeTool === 'select') {
      const hit = [...annotations].reverse().find((a) => hitTestAnnotation(pt, a));
      setSelectedId(hit ? hit.id : null);
      if (hit) {
        movingAnnRef.current = { id: hit.id, startPt: pt, originAnn: hit };
        setMovingPreview(hit);
      }
      return;
    }
    setDragOrigin(pt);
    if (activeTool === 'crop') { setCropRect({ x: pt.x, y: pt.y, width: 0, height: 0 }); return; }
    setDraft({
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      type: activeTool, x: pt.x, y: pt.y, x2: pt.x, y2: pt.y, width: 0, height: 0,
      points: activeTool === 'pen' || activeTool === 'highlighter' ? [pt] : undefined,
      color, fillColor: activeTool === 'redact' ? settings.editor.redactFillColor : undefined,
      strokeWidth, opacity: 1, fontSize, blurRadius, pixelSize, cornerRadius: 10, zoomFactor: 2,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTool === 'eyedropper') {
      const pt = toCanvasPoint(e);
      const hex = readCanvasPixelHex(pt);
      if (dropperBadgeRef.current) {
        dropperBadgeRef.current.style.opacity = '1';
        dropperBadgeRef.current.style.transform = `translate3d(${e.clientX + 16}px, ${e.clientY + 16}px, 0)`;
      }
      if (dropperSwatchRef.current) dropperSwatchRef.current.style.backgroundColor = hex;
      if (dropperHexRef.current) dropperHexRef.current.textContent = hex;
      return;
    }
    if (!dragOrigin && !movingAnnRef.current) return;
    latestPtRef.current = toCanvasPoint(e);
    if (moveRafRef.current !== null) return;
    moveRafRef.current = requestAnimationFrame(() => {
      moveRafRef.current = null;
      const pt = latestPtRef.current;
      if (!pt) return;
      if (movingAnnRef.current) {
        const { startPt, originAnn } = movingAnnRef.current;
        setMovingPreview(translateAnnotation(originAnn, pt.x - startPt.x, pt.y - startPt.y));
        return;
      }
      if (!dragOrigin) return;
      if (activeTool === 'crop') {
        setCropRect({ x: Math.min(dragOrigin.x, pt.x), y: Math.min(dragOrigin.y, pt.y), width: Math.abs(pt.x - dragOrigin.x), height: Math.abs(pt.y - dragOrigin.y) });
        return;
      }
      setDraft((prev) => {
        if (!prev) return null;
        if (prev.type === 'pen' || prev.type === 'highlighter') return { ...prev, points: [...(prev.points ?? []), pt] };
        if (prev.type === 'arrow' || prev.type === 'double_arrow' || prev.type === 'line') {
          return { ...prev, x2: pt.x, y2: pt.y, width: pt.x - dragOrigin.x, height: pt.y - dragOrigin.y };
        }
        return { ...prev, x: Math.min(dragOrigin.x, pt.x), y: Math.min(dragOrigin.y, pt.y), width: Math.abs(pt.x - dragOrigin.x), height: Math.abs(pt.y - dragOrigin.y) };
      });
    });
  };

  const handlePointerUp = () => {
    if (moveRafRef.current !== null) { cancelAnimationFrame(moveRafRef.current); moveRafRef.current = null; }
    if (movingAnnRef.current && movingPreview) {
      const { originAnn, id } = movingAnnRef.current;
      if (movingPreview.x !== originAnn.x || movingPreview.y !== originAnn.y) {
        commitAnnotations(annotations.map((a) => (a.id === id ? movingPreview : a)));
      }
      movingAnnRef.current = null;
      setMovingPreview(null);
      return;
    }
    if (!dragOrigin) return;
    setDragOrigin(null);
    if (activeTool === 'crop' || !draft) return;
    if ((draft.points && draft.points.length > 1) || Math.abs(draft.width) >= 4 || Math.abs(draft.height) >= 4) {
      commitAnnotations([...annotations, draft]);
      setSelectedId(draft.id);
    }
    setDraft(null);
  };

  const handleDownload = () => {
    const composed = buildComposedExport();
    if (!composed) return;
    const safeName = title.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'OmniCapture';
    const a = document.createElement('a');
    if (exportFormat === 'pdf' && composed.pdfBlob) {
      const url = URL.createObjectURL(composed.pdfBlob);
      a.href = url; a.download = `${safeName}.pdf`; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify('Exported flattened PDF document.');
      return;
    }
    a.href = composed.dataUrl; a.download = `${safeName}.${exportFormat}`; a.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[var(--color-bg-canvas)]" role="dialog" aria-modal="true" aria-label="Annotation Studio" data-testid="annotation-editor-modal">
      {/* Top Studio Chrome */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Annotation Editor"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius-md)] px-2.5 text-[13px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Back</span>
          </button>
          <span className="h-5 w-px bg-[var(--color-border-subtle)] shrink-0" />
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Capture title"
            className="h-8 w-44 sm:w-64 lg:w-72 truncate rounded-[var(--radius-md)] border border-transparent bg-transparent px-2 text-[13.5px] font-semibold text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]/70 focus:border-[var(--color-border-default)] focus:bg-[var(--color-bg-canvas)] focus:outline-none transition-colors"
          />
          <span className="hidden xl:inline font-mono text-[11.5px] tabular-nums text-[var(--color-text-muted)] shrink-0">
            {canvasDims.width} × {canvasDims.height}
          </span>
        </div>

        {/* Center Quick Canvas Controls */}
        <div className="hidden lg:flex items-center gap-0.5 rounded-[10px] bg-[var(--color-bg-subtle)]/75 p-1 ring-1 ring-[var(--color-border-subtle)]">
          <button type="button" onClick={() => setHistory((h) => undoHistoryState(h))} disabled={history.past.length === 0} title="Undo (Ctrl+Z)" aria-label="Undo annotation" className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)] disabled:opacity-35"><Undo2 className="h-3.5 w-3.5" /></button>
          <button type="button" onClick={() => setHistory((h) => redoHistoryState(h))} disabled={history.future.length === 0} title="Redo (Ctrl+Shift+Z)" aria-label="Redo annotation" className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)] disabled:opacity-35"><Redo2 className="h-3.5 w-3.5" /></button>
          <span className="mx-0.5 h-4 w-px bg-[var(--color-border-default)]" />
          <button type="button" onClick={() => applyBaseTransform({ rotateDeg: 90 })} title="Rotate 90° clockwise" aria-label="Rotate 90°" className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)]"><RotateCw className="h-3.5 w-3.5" /></button>
          <button type="button" onClick={() => applyBaseTransform({ flipH: true })} title="Flip horizontally" aria-label="Flip horizontally" className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)]"><FlipHorizontal className="h-3.5 w-3.5" /></button>
          <button type="button" onClick={() => applyBaseTransform({ flipV: true })} title="Flip vertically" aria-label="Flip vertically" className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)]"><FlipVertical className="h-3.5 w-3.5" /></button>
          {selectedId && (
            <>
              <span className="mx-0.5 h-4 w-px bg-[var(--color-border-default)]" />
              <button
                type="button"
                onClick={() => { commitAnnotations(annotations.filter((a) => a.id !== selectedId)); setSelectedId(null); }}
                title="Delete selected (Del)"
                aria-label="Delete selected annotation"
                className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--color-error-text)] hover:bg-[var(--color-error-subtle)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Right Primary Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {cropRect && cropRect.width >= 12 && (
            <Button variant="primary" size="sm" onClick={() => applyBaseTransform({ crop: cropRect })}>
              <Check className="h-3.5 w-3.5" />
              Apply Crop ({cropRect.width}×{cropRect.height})
            </Button>
          )}
          <Button
            variant="secondary" size="sm" className="whitespace-nowrap"
            onClick={async () => {
              const base = baseCanvasRef.current;
              if (!base) return;
              const { canvas } = composeCroppedCaptureCanvas(
                base,
                { x: 0, y: 0, width: base.width, height: base.height },
                [],
                annotations,
                { format: exportFormat, quality: settings.capture.quality, padding, roundedCorners, shadow: padding > 0, watermarkText, scaleMultiplier },
              );
              const ok = await copyCanvasToClipboard(canvas);
              onNotify(ok ? 'Copied flattened annotated image to clipboard.' : 'Composed image ready; clipboard API restricted in current browser context.');
            }}
          ><Copy className="h-3.5 w-3.5" />Copy</Button>
          <Button variant="secondary" size="sm" className="whitespace-nowrap" onClick={handleDownload}><Download className="h-3.5 w-3.5" />{exportFormat.toUpperCase()}</Button>
          <Button variant="primary" size="sm" className="whitespace-nowrap" disabled={isSaving} onClick={() => void handleSave()}><Save className="h-3.5 w-3.5" />{isSaving ? 'Saving…' : 'Save Export'}</Button>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <div className="flex flex-1 min-h-0">
        {/* Centered Stage + Floating Tool Dock */}
        <div className="relative flex flex-1 flex-col min-w-0">
          <div
            style={{ backgroundImage: 'radial-gradient(circle, var(--color-border-default) 1px, transparent 1px)', backgroundSize: '20px 20px' }}
            className="flex-1 overflow-auto bg-[var(--color-bg-subtle)]/55 px-6 pt-8 pb-24"
          >
            <div className="mx-auto flex min-h-full items-center justify-center">
              <div
                style={{ transform: `scale(${zoom})`, transformOrigin: 'center center', padding: `${padding}px`, borderRadius: `${roundedCorners}px` }}
                className={`relative transition-transform ${padding > 0 ? 'bg-gradient-to-br from-slate-200 via-indigo-100 to-sky-100 dark:from-zinc-800 dark:via-slate-900 dark:to-indigo-950 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.35)]' : ''}`}
              >
                <canvas
                  ref={canvasRef}
                  data-testid="annotation-editor-canvas"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={() => { if (dropperBadgeRef.current) dropperBadgeRef.current.style.opacity = '0'; }}
                  style={{ borderRadius: roundedCorners > 0 ? `${Math.max(4, Math.round(roundedCorners * 0.65))}px` : '6px' }}
                  className={`block max-w-full ring-1 ring-slate-900/10 dark:ring-white/15 bg-white shadow-[0_18px_46px_-18px_rgba(15,23,42,0.28)] ${activeTool === 'select' ? 'cursor-move' : 'cursor-crosshair'}`}
                />
              </div>
            </div>
          </div>

          {/* Floating Bottom Tool Dock */}
          <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center px-4">
            <div className="pointer-events-auto max-w-full">
              <EditorFloatingDock activeTool={activeTool} setActiveTool={selectTool} />
            </div>
          </div>

          {/* Floating Bottom-Right Zoom Controls */}
          <div className="absolute bottom-5 right-5 z-20 hidden sm:flex items-center gap-0.5 rounded-[14px] bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 px-1.5 py-1 text-[12px] ring-1 ring-slate-900/12 dark:ring-white/[0.12] shadow-[0_14px_32px_-10px_rgba(15,23,42,0.26),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_14px_32px_-10px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))} aria-label="Zoom out" className="rounded-[7px] p-1.5 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"><ZoomOut className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => setZoom(1)} title="Reset zoom to 100%" className="w-12 rounded-[6px] py-1 text-center font-mono tabular-nums text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]">{Math.round(zoom * 100)}%</button>
            <button type="button" onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))} aria-label="Zoom in" className="rounded-[7px] p-1.5 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"><ZoomIn className="h-3.5 w-3.5" /></button>
          </div>

          {/* Inline Text / Callout Popover */}
          {textDraft && (
            <form
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              style={{
                left: Math.max(
                  12,
                  Math.min(
                    window.innerWidth >= 768 ? window.innerWidth - 256 - 410 : window.innerWidth - 380,
                    textDraft.screenX,
                  ),
                ),
                top: Math.max(64, Math.min(window.innerHeight - 110, textDraft.screenY)),
              }}
              onSubmit={(e) => {
                e.preventDefault();
                const label = textDraft.value.trim();
                if (label) {
                  const estW = Math.max(48, Math.round(label.length * fontSize * 0.62 + 24));
                  const estH = fontSize + 14;
                  commitAnnotations([...annotations, {
                    id: `ann-${Date.now()}`, type: textDraft.kind, x: textDraft.x, y: textDraft.y, width: estW, height: estH,
                    color, fillColor: color, strokeWidth, opacity: 1, text: label, fontSize,
                    blurRadius, pixelSize, cornerRadius: 8,
                  }]);
                }
                setTextDraft(null);
              }}
              className="modal-enter fixed z-50 flex items-center gap-2 rounded-[14px] bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 p-2 ring-1 ring-slate-900/12 dark:ring-white/[0.14] shadow-[0_18px_42px_-10px_rgba(15,23,42,0.34),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_18px_42px_-10px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl"
            >
              <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-[var(--color-border-default)]" style={{ backgroundColor: color }} aria-hidden="true" />
              <input
                type="text"
                autoFocus
                placeholder={textDraft.kind === 'callout' ? 'Callout bubble text…' : 'Type label text…'}
                value={textDraft.value}
                onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
                className="w-56 rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] px-2.5 py-1.5 text-[13px] outline-none focus:border-[var(--color-primary)]"
              />
              <Button type="submit" variant="primary" size="sm">Add</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setTextDraft(null)}>Cancel</Button>
            </form>
          )}
        </div>

        {/* Right Contextual Studio Inspector */}
        <EditorInspectorPanel
          activeTool={activeTool}
          setActiveTool={selectTool}
          color={color}
          setColor={setColor}
          strokeWidth={strokeWidth}
          setStrokeWidth={setStrokeWidth}
          fontSize={fontSize}
          setFontSize={setFontSize}
          blurRadius={blurRadius}
          setBlurRadius={setBlurRadius}
          pixelSize={pixelSize}
          setPixelSize={setPixelSize}
          padding={padding}
          setPadding={setPadding}
          roundedCorners={roundedCorners}
          setRoundedCorners={setRoundedCorners}
          watermarkText={watermarkText}
          setWatermarkText={setWatermarkText}
          exportFormat={exportFormat}
          setExportFormat={setExportFormat}
          scaleMultiplier={scaleMultiplier}
          setScaleMultiplier={setScaleMultiplier}
          annotationCount={annotations.length}
          hasRedactions={hasRedactions}
        />
      </div>

      {/* Zero-lag Eyedropper cursor badge */}
      <div
        ref={dropperBadgeRef}
        aria-hidden="true"
        style={{ opacity: 0, transform: 'translate3d(-999px, -999px, 0)' }}
        className="pointer-events-none fixed left-0 top-0 z-[60] flex items-center gap-2 rounded-[12px] bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 px-2.5 py-1.5 ring-1 ring-slate-900/12 dark:ring-white/[0.14] shadow-[0_14px_30px_-8px_rgba(15,23,42,0.34),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_14px_30px_-8px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-xl transition-opacity duration-75"
      >
        <span ref={dropperSwatchRef} className="h-4 w-4 rounded-full border border-[var(--color-border-strong)]" />
        <span ref={dropperHexRef} className="font-mono text-[11.5px] font-semibold text-[var(--color-text-primary)]">#2563EB</span>
      </div>
    </div>
  );
}
