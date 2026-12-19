import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnnotationObject, AppSettings, AspectPreset, CaptureMode, MaskShape, Point, PrivacyMask, Rect } from '../../shared/contracts';
import {
  applyAspectRatioDrag, clampSelectionRect, computeOverlayToolbarPosition, constrainMaskToSelection,
  createHistoryStack, getSelectionHandles, hitTestSelectionHandle, moveSelectionRect, normalizeDragRect,
  pushHistoryState, redoHistoryState, resizeSelectionByHandle, sampleRgbaBufferHex, undoHistoryState,
  type SelectionHandle,
} from '../../shared/domainLogic';
import { renderWorkspaceBackdropCanvas } from '../../lib/imageProcessor';
import { drawLoupeFrame, OverlayHelperBar, OverlayMagnifierLoupe, type LoupeImperativeHandles } from './OverlayLoupe';
import { OverlayToolbar } from './OverlayToolbar';
import { OverlayTextPopover } from './OverlayTextPopover';
import { composeOverlaySourceCanvas, renderOverlayDisplayFrame } from './overlayCanvasRenderer';
import { exportOverlayCapture } from './overlayCommit';
import { useOverlayHotkeys } from './useOverlayHotkeys';
import {
  clampPointToRect, createOverlayAnnotation, hitTestOverlayAnnotation, isDrawTool, isPrivacyTool,
  translateMaskOnSelectionMove, translateOverlayAnnotation, updateBrushMaskDrag, updateOverlayAnnotationDrag,
  type OverlayTool,
} from './overlayHelpers';

export interface OverlayCommitPayload {
  action: 'save' | 'save_file' | 'copy' | 'edit' | 'pin' | 'ocr';
  mode: CaptureMode;
  dataUrl: string;
  originalDataUrl?: string;
  width: number;
  height: number;
  selectionRect: Rect;
  hasRedactions: boolean;
  masks: PrivacyMask[];
  annotations: AnnotationObject[];
}

interface OverlaySceneState {
  masks: PrivacyMask[];
  annotations: AnnotationObject[];
}

type DragInteraction =
  | { kind: 'new-selection'; start: Point }
  | { kind: 'move-selection'; start: Point; initialSelection: Rect; initialScene: OverlaySceneState }
  | { kind: 'resize-selection'; handle: SelectionHandle; start: Point; initialSelection: Rect }
  | { kind: 'move-mask'; id: string; dx: number; dy: number }
  | { kind: 'move-ann'; id: string; lastPt: Point }
  | { kind: 'draw-mask'; start: Point }
  | { kind: 'draw-ann'; start: Point };

export function RegionCaptureOverlay({
  mode, settings, externalSourceCanvas, pickRegionOnly = false, onCancel, onCommit,
}: {
  mode: CaptureMode;
  settings: AppSettings;
  externalSourceCanvas?: HTMLCanvasElement | null;
  pickRegionOnly?: boolean;
  onCancel: () => void;
  onCommit: (payload: OverlayCommitPayload) => Promise<void>;
}) {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const composedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourcePixelsRef = useRef<{ data: Uint8ClampedArray; width: number; height: number } | null>(null);
  const lastCleanCompRef = useRef<{ src: HTMLCanvasElement; w: number; h: number } | null>(null);
  const pointerRafRef = useRef<number | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const latestDragPtRef = useRef<Point | null>(null);
  const pointerPosRef = useRef<Point>({ x: 720, y: 450 });
  const sampledHexRef = useRef<string>('#2563EB');
  const lastCursorRef = useRef<string>('crosshair');
  const moveAnnLastPtRef = useRef<Point | null>(null);
  const loupeHandlesRef = useRef<LoupeImperativeHandles>({ root: null, canvas: null, coord: null, swatch: null, hex: null });

  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));
  const [toolbarSize, setToolbarSize] = useState<{ width: number; height: number }>({ width: 920, height: 56 });
  const [countdown, setCountdown] = useState<number>(mode === 'delayed' ? Math.max(1, settings.capture.delaySeconds || 3) : 0);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>(settings.capture.aspectPreset);
  const [multiRegionEnabled, setMultiRegionEnabled] = useState(false);
  const [extraRegions, setExtraRegions] = useState<Rect[]>([]);

  const [selection, setSelection] = useState<Rect | null>(() => {
    if (mode === 'fullscreen' || mode === 'monitor') return { x: 0, y: 0, width: viewport.width, height: viewport.height };
    if (mode === 'window') return { x: Math.round(viewport.width * 0.08), y: 64, width: Math.round(viewport.width * 0.56), height: Math.round(viewport.height * 0.74) };
    if (mode === 'last_region' && settings.capture.lastRegion) return clampSelectionRect(settings.capture.lastRegion, viewport);
    return null;
  });

  const [activeTool, setActiveTool] = useState<OverlayTool>('select');
  const [drawColor, setDrawColor] = useState<string>(settings.editor.defaultColor || '#2563EB');
  const [strokeWidth, setStrokeWidth] = useState<number>(settings.editor.defaultStrokeWidth || 3);
  const [fontSize, setFontSize] = useState<number>(settings.editor.defaultFontSize || 16);
  const [maskShape, setMaskShape] = useState<MaskShape>(settings.editor.maskShape);
  const [blurRadius, setBlurRadius] = useState<number>(settings.editor.blurRadius);
  const [blurFeather, setBlurFeather] = useState<number>(settings.editor.blurFeather);
  const [pixelSize, setPixelSize] = useState<number>(settings.editor.pixelSize);
  const [maskOpacity, setMaskOpacity] = useState<number>(1);
  const [brushSize, setBrushSize] = useState<number>(settings.editor.brushDiameter);
  const [redactColor, setRedactColor] = useState<string>(settings.editor.redactFillColor);

  const [sceneHistory, setSceneHistory] = useState(() =>
    createHistoryStack<OverlaySceneState>({ masks: [], annotations: [] }, settings.editor.undoHistoryDepth),
  );
  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(null);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [draftMask, setDraftMask] = useState<PrivacyMask | null>(null);
  const [draftAnn, setDraftAnn] = useState<AnnotationObject | null>(null);
  const [pendingText, setPendingText] = useState<{ x: number; y: number; value: string } | null>(null);
  const [dragState, setDragState] = useState<DragInteraction | null>(null);
  const [hoverCursor, setHoverCursor] = useState<string>('crosshair');
  const [toolbarHidden, setToolbarHidden] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const masks = sceneHistory.present.masks;
  const annotations = sceneHistory.present.annotations;
  const allActiveMasks = useMemo(() => (draftMask ? [...masks, draftMask] : masks), [masks, draftMask]);
  const allActiveAnnotations = useMemo(() => (draftAnn ? [...annotations, draftAnn] : annotations), [annotations, draftAnn]);

  useEffect(() => {
    if (countdown <= 0) return;
    const id = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [countdown]);

  useEffect(() => {
    if (!statusNotice) return;
    const id = window.setTimeout(() => setStatusNotice(null), 2600);
    return () => window.clearTimeout(id);
  }, [statusNotice]);

  useEffect(() => {
    const handleResize = () => {
      const next = { width: window.innerWidth, height: window.innerHeight };
      setViewport(next);
      // Keep fullscreen selection synchronized and clamp custom regions when Wayland finalizes surface bounds
      setSelection((prev) => {
        if (!prev) return prev;
        if (mode === 'fullscreen' || mode === 'monitor') {
          return { x: 0, y: 0, width: next.width, height: next.height };
        }
        return clampSelectionRect(prev, next);
      });
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      if (pointerRafRef.current) cancelAnimationFrame(pointerRafRef.current);
      if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
    };
  }, [mode]);

  useEffect(() => {
    const src = externalSourceCanvas || renderWorkspaceBackdropCanvas(viewport.width, viewport.height);
    sourceCanvasRef.current = src;
    if (!composedCanvasRef.current) composedCanvasRef.current = document.createElement('canvas');
    // Match comp backing store to FULL native source resolution (1:1 copy — zero downscale blur!)
    if (composedCanvasRef.current.width !== src.width || composedCanvasRef.current.height !== src.height) {
      composedCanvasRef.current.width = src.width;
      composedCanvasRef.current.height = src.height;
      lastCleanCompRef.current = null;
    }

    const disp = displayCanvasRef.current;
    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(3, window.devicePixelRatio || 1)) : 1;
    const bw = Math.round(viewport.width * dpr);
    const bh = Math.round(viewport.height * dpr);
    if (disp && (disp.width !== bw || disp.height !== bh)) {
      disp.width = bw;
      disp.height = bh;
    }

    const raf = requestAnimationFrame(() => {
      // Sample eyedropper pixel directly from a tiny 1x1 read on src (0 MB buffer allocation!)
      sourcePixelsRef.current = null;
      if (settings.capture.showCoordinates) {
        const sctx = src.getContext('2d', { willReadFrequently: true });
        if (sctx) {
          const sx = viewport.width > 0 ? src.width / viewport.width : 1;
          const sy = viewport.height > 0 ? src.height / viewport.height : 1;
          const px = Math.max(0, Math.min(src.width - 1, Math.round(pointerPosRef.current.x * sx)));
          const py = Math.max(0, Math.min(src.height - 1, Math.round(pointerPosRef.current.y * sy)));
          const d = sctx.getImageData(px, py, 1, 1).data;
          sampledHexRef.current = sampleRgbaBufferHex(d, 1, 1, 0, 0).hex;
        }
      }
      if (settings.capture.showMagnifier) {
        drawLoupeFrame(loupeHandlesRef.current, src, pointerPosRef.current, viewport, sampledHexRef.current);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [externalSourceCanvas, viewport, settings.capture.showCoordinates, settings.capture.showMagnifier]);

  useEffect(() => {
    const src = sourceCanvasRef.current;
    const comp = composedCanvasRef.current;
    const disp = displayCanvasRef.current;
    if (!src || !comp) return;

    const hasEffects = allActiveMasks.length > 0 || allActiveAnnotations.length > 0;
    const clean = lastCleanCompRef.current;
    const canReuseCleanBase =
      !hasEffects &&
      clean !== null &&
      clean.src === src &&
      clean.w === src.width &&
      clean.h === src.height;

    // Skip copying full native image during pure selection drags when no masks/annotations exist
    if (!canReuseCleanBase) {
      composeOverlaySourceCanvas({
        src, comp, viewport,
        selection, extraRegions, masks: allActiveMasks, annotations: allActiveAnnotations,
      });
      lastCleanCompRef.current = hasEffects ? null : { src, w: src.width, h: src.height };
    }

    if (disp) {
      renderOverlayDisplayFrame({
        canvas: disp, comp, viewport,
        selection, extraRegions, masks: allActiveMasks, selectedMaskId,
        draftMaskId: draftMask?.id ?? null, pointerPos: pointerPosRef.current, scrimOpacity: settings.capture.overlayScrimOpacity,
      });
    }
  }, [viewport, selection, extraRegions, allActiveMasks, allActiveAnnotations, selectedMaskId, draftMask, settings.capture.overlayScrimOpacity]);

  const commitSceneChange = useCallback((next: OverlaySceneState) => {
    setSceneHistory((prev) => pushHistoryState(prev, next));
  }, []);

  const handleUndo = useCallback(() => {
    setSceneHistory((prev) => undoHistoryState(prev));
    setSelectedMaskId(null);
    setSelectedAnnId(null);
  }, []);

  const handleRedo = useCallback(() => {
    setSceneHistory((prev) => redoHistoryState(prev));
    setSelectedMaskId(null);
    setSelectedAnnId(null);
  }, []);

  const handleDeleteSelected = useCallback(() => {
    if (selectedMaskId) {
      commitSceneChange({ ...sceneHistory.present, masks: masks.filter((m) => m.id !== selectedMaskId) });
      setSelectedMaskId(null);
    } else if (selectedAnnId) {
      commitSceneChange({ ...sceneHistory.present, annotations: annotations.filter((a) => a.id !== selectedAnnId) });
      setSelectedAnnId(null);
    }
  }, [selectedMaskId, selectedAnnId, sceneHistory.present, masks, annotations, commitSceneChange]);

  const handleCommitAction = useCallback(
    async (action: OverlayCommitPayload['action']) => {
      if (!selection || selection.width < 4 || selection.height < 4 || !sourceCanvasRef.current) {
        setStatusNotice('Select a screenshot region first.');
        return;
      }
      setIsCommitting(true);
      try {
        const payload = await exportOverlayCapture({
          action, mode, sourceCanvas: sourceCanvasRef.current, viewport,
          selection, extraRegions, masks, annotations, settings,
        });
        await onCommit(payload);
      } finally {
        setIsCommitting(false);
      }
    },
    [selection, extraRegions, masks, annotations, settings, onCommit, mode],
  );

  const handleNudgeSelection = useCallback((dx: number, dy: number) => {
    setSelection((prev) => {
      if (!prev || prev.width < 8) return prev;
      const next = moveSelectionRect(prev, dx, dy, viewport);
      const actualDx = next.x - prev.x;
      const actualDy = next.y - prev.y;
      if (actualDx !== 0 || actualDy !== 0) {
        setSceneHistory((h) => ({
          ...h,
          present: {
            masks: h.present.masks.map((m) => translateMaskOnSelectionMove(m, actualDx, actualDy, next)),
            annotations: h.present.annotations.map((a) => translateOverlayAnnotation(a, actualDx, actualDy)),
          },
        }));
      }
      return next;
    });
  }, [viewport]);

  const handleResizeSelectionDelta = useCallback((dw: number, dh: number) => {
    setSelection((prev) => {
      if (!prev || prev.width < 8) return prev;
      return resizeSelectionByHandle(prev, 'se', dw, dh, viewport);
    });
  }, [viewport]);

  const handleSetToolSizeDigit = useCallback((digit: number) => {
    if (activeTool === 'blur') {
      const r = digit * 4;
      setBlurRadius(r);
      setStatusNotice(`Blur radius: ${r}px`);
    } else if (activeTool === 'pixelate') {
      const p = Math.max(4, digit * 5);
      setPixelSize(p);
      setStatusNotice(`Pixel block: ${p}px`);
    } else if (isPrivacyTool(activeTool) && maskShape === 'brush') {
      const b = digit * 8;
      setBrushSize(b);
      setStatusNotice(`Brush size: ${b}px`);
    } else if (isDrawTool(activeTool)) {
      setStrokeWidth(digit);
      setStatusNotice(`Stroke width: ${digit}px`);
    }
  }, [activeTool, maskShape]);

  useOverlayHotkeys({
    hasPendingText: Boolean(pendingText), hasDraftOrDrag: Boolean(draftMask || draftAnn || dragState),
    activeTool, hasSelectedItem: Boolean(selectedMaskId || selectedAnnId), selection,
    privacyVisible: settings.editor.overlayPrivacyToolsVisible,
    onCancelPendingText: () => setPendingText(null),
    onCancelDraftOrDrag: () => { setDraftMask(null); setDraftAnn(null); setDragState(null); },
    onSetActiveTool: setActiveTool, onSetStatusNotice: setStatusNotice,
    onCancelOverlay: onCancel, onUndo: handleUndo, onRedo: handleRedo,
    onDeleteSelected: handleDeleteSelected, onCommitAction: handleCommitAction,
    onNudgeSelection: handleNudgeSelection,
    onResizeSelectionDelta: handleResizeSelectionDelta,
    onToggleToolbar: () => setToolbarHidden((v) => !v),
    onSetToolSizeDigit: handleSetToolSizeDigit,
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (countdown > 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = { x: Math.round(e.clientX - rect.left), y: Math.round(e.clientY - rect.top) };
    pointerPosRef.current = pt;

    if (activeTool !== 'select' && selection && selection.width >= 8 && selection.height >= 8) {
      if (pt.x < selection.x || pt.x > selection.x + selection.width || pt.y < selection.y || pt.y > selection.y + selection.height) {
        setStatusNotice('Draw inside the selected region (or switch to Move to resize).');
        return;
      }
      if (isPrivacyTool(activeTool)) {
        setDragState({ kind: 'draw-mask', start: pt });
        setDraftMask(constrainMaskToSelection({
          id: `mask-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: activeTool, shape: maskShape,
          rect: { x: pt.x, y: pt.y, width: maskShape === 'brush' ? brushSize : 2, height: maskShape === 'brush' ? brushSize : 2 },
          points: maskShape === 'brush' ? [pt] : undefined,
          brushSize, blurRadius, pixelSize,
          feather: activeTool === 'blur' ? blurFeather : 0,
          fillColor: redactColor, opacity: activeTool === 'redact' ? 1 : maskOpacity,
        }, selection));
        return;
      }
      if (activeTool === 'text') { setPendingText({ x: pt.x, y: pt.y, value: '' }); return; }
      if (activeTool === 'step') {
        const nextNum = annotations.filter((a) => a.type === 'step').length + 1;
        const stepAnn: AnnotationObject = {
          id: `ovann-${Date.now()}`, type: 'step', x: pt.x, y: pt.y, width: 0, height: 0,
          color: drawColor, strokeWidth: 2, opacity: 1, fontSize: 16, stepNumber: nextNum,
          blurRadius: 14, pixelSize: 16, cornerRadius: 8,
        };
        commitSceneChange({ ...sceneHistory.present, annotations: [...annotations, stepAnn] });
        setSelectedAnnId(stepAnn.id);
        return;
      }
      if (isDrawTool(activeTool)) {
        setDragState({ kind: 'draw-ann', start: pt });
        setDraftAnn(createOverlayAnnotation(activeTool, pt, drawColor, strokeWidth));
        return;
      }
    }

    if (activeTool === 'select' && selection && selection.width >= 8 && selection.height >= 8) {
      const hitMask = [...masks].reverse().find((m) => pt.x >= m.rect.x && pt.x <= m.rect.x + m.rect.width && pt.y >= m.rect.y && pt.y <= m.rect.y + m.rect.height);
      if (hitMask) {
        setSelectedMaskId(hitMask.id); setSelectedAnnId(null);
        setDragState({ kind: 'move-mask', id: hitMask.id, dx: pt.x - hitMask.rect.x, dy: pt.y - hitMask.rect.y });
        return;
      }
      const hitAnn = [...annotations].reverse().find((a) => hitTestOverlayAnnotation(pt, a));
      if (hitAnn) {
        setSelectedAnnId(hitAnn.id); setSelectedMaskId(null);
        moveAnnLastPtRef.current = pt;
        setDragState({ kind: 'move-ann', id: hitAnn.id, lastPt: pt });
        return;
      }
      setSelectedMaskId(null); setSelectedAnnId(null);
      const hitSel = hitTestSelectionHandle(pt, selection);
      if (hitSel === 'move') {
        setDragState({ kind: 'move-selection', start: pt, initialSelection: selection, initialScene: sceneHistory.present });
        return;
      }
      if (hitSel) {
        setDragState({ kind: 'resize-selection', handle: hitSel, start: pt, initialSelection: selection });
        return;
      }
    }

    if (multiRegionEnabled && selection && selection.width >= 8 && selection.height >= 8) {
      setExtraRegions((prev) => [...prev, selection]);
    } else {
      setSceneHistory(createHistoryStack<OverlaySceneState>({ masks: [], annotations: [] }, settings.editor.undoHistoryDepth));
    }
    setDragState({ kind: 'new-selection', start: pt });
    setSelection({ x: pt.x, y: pt.y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = { x: Math.round(e.clientX - rect.left), y: Math.round(e.clientY - rect.top) };

    if (!dragState) {
      pointerPosRef.current = pt;
      if (pointerRafRef.current) return;
      pointerRafRef.current = requestAnimationFrame(() => {
        pointerRafRef.current = null;
        const curPt = pointerPosRef.current;
        if (settings.capture.showCoordinates && sourceCanvasRef.current) {
          const src = sourceCanvasRef.current;
          const sctx = src.getContext('2d', { willReadFrequently: true });
          if (sctx) {
            const sx = viewport.width > 0 ? src.width / viewport.width : 1;
            const sy = viewport.height > 0 ? src.height / viewport.height : 1;
            const px = Math.max(0, Math.min(src.width - 1, Math.round(curPt.x * sx)));
            const py = Math.max(0, Math.min(src.height - 1, Math.round(curPt.y * sy)));
            sampledHexRef.current = sampleRgbaBufferHex(sctx.getImageData(px, py, 1, 1).data, 1, 1, 0, 0).hex;
          }
        }
        if (displayCanvasRef.current && composedCanvasRef.current && (!selection || selection.width < 8)) {
          renderOverlayDisplayFrame({
            canvas: displayCanvasRef.current, comp: composedCanvasRef.current, viewport,
            selection, extraRegions, masks: allActiveMasks, selectedMaskId,
            draftMaskId: draftMask?.id ?? null, pointerPos: curPt, scrimOpacity: settings.capture.overlayScrimOpacity,
          });
        }
        if (settings.capture.showMagnifier && (!selection || selection.width < 8)) {
          drawLoupeFrame(loupeHandlesRef.current, sourceCanvasRef.current, curPt, viewport, sampledHexRef.current);
        }
        let nextCursor = 'crosshair';
        if (activeTool === 'select' && selection && selection.width >= 8) {
          const hit = hitTestSelectionHandle(curPt, selection);
          if (hit === 'move') nextCursor = 'move';
          else if (hit) nextCursor = getSelectionHandles(selection).find((h) => h.handle === hit)?.cursor ?? 'crosshair';
        }
        if (nextCursor !== lastCursorRef.current) {
          lastCursorRef.current = nextCursor;
          setHoverCursor(nextCursor);
        }
      });
      return;
    }

    pointerPosRef.current = pt;
    latestDragPtRef.current = pt;
    if (dragRafRef.current !== null) return;
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = null;
      const dpt = latestDragPtRef.current;
      if (!dpt) return;
      if (settings.capture.showMagnifier && (dragState.kind === 'new-selection' || dragState.kind === 'resize-selection')) {
        if (settings.capture.showCoordinates && sourceCanvasRef.current) {
          const src = sourceCanvasRef.current;
          const sctx = src.getContext('2d', { willReadFrequently: true });
          if (sctx) {
            const sx = viewport.width > 0 ? src.width / viewport.width : 1;
            const sy = viewport.height > 0 ? src.height / viewport.height : 1;
            const px = Math.max(0, Math.min(src.width - 1, Math.round(dpt.x * sx)));
            const py = Math.max(0, Math.min(src.height - 1, Math.round(dpt.y * sy)));
            sampledHexRef.current = sampleRgbaBufferHex(sctx.getImageData(px, py, 1, 1).data, 1, 1, 0, 0).hex;
          }
        }
        drawLoupeFrame(loupeHandlesRef.current, sourceCanvasRef.current, dpt, viewport, sampledHexRef.current);
      }
      if (dragState.kind === 'move-mask' && selection) {
        const nextMasks = masks.map((m) =>
          m.id === dragState.id ? constrainMaskToSelection({ ...m, rect: { ...m.rect, x: dpt.x - dragState.dx, y: dpt.y - dragState.dy } }, selection) : m,
        );
        setSceneHistory((prev) => ({ ...prev, present: { ...prev.present, masks: nextMasks } }));
      } else if (dragState.kind === 'move-ann') {
        const last = moveAnnLastPtRef.current ?? dragState.lastPt;
        const dx = dpt.x - last.x;
        const dy = dpt.y - last.y;
        moveAnnLastPtRef.current = dpt;
        if (dx !== 0 || dy !== 0) {
          setSceneHistory((prev) => ({
            ...prev,
            present: {
              ...prev.present,
              annotations: prev.present.annotations.map((a) => (a.id === dragState.id ? translateOverlayAnnotation(a, dx, dy) : a)),
            },
          }));
        }
      } else if (dragState.kind === 'move-selection') {
        const nextSel = moveSelectionRect(dragState.initialSelection, dpt.x - dragState.start.x, dpt.y - dragState.start.y, viewport);
        const dx = nextSel.x - dragState.initialSelection.x;
        const dy = nextSel.y - dragState.initialSelection.y;
        setSelection(nextSel);
        setSceneHistory((prev) => ({
          ...prev,
          present: {
            masks: dragState.initialScene.masks.map((m) => translateMaskOnSelectionMove(m, dx, dy, nextSel)),
            annotations: dragState.initialScene.annotations.map((a) => translateOverlayAnnotation(a, dx, dy)),
          },
        }));
      } else if (dragState.kind === 'resize-selection') {
        setSelection(resizeSelectionByHandle(dragState.initialSelection, dragState.handle, dpt.x - dragState.start.x, dpt.y - dragState.start.y, viewport));
      } else if (dragState.kind === 'draw-mask' && draftMask && selection) {
        const clamped = clampPointToRect(dpt, selection);
        setDraftMask(
          draftMask.shape === 'brush'
            ? updateBrushMaskDrag(draftMask, clamped, brushSize, selection)
            : constrainMaskToSelection({ ...draftMask, rect: normalizeDragRect(dragState.start, clamped, viewport) }, selection),
        );
      } else if (dragState.kind === 'draw-ann' && draftAnn && selection) {
        setDraftAnn(updateOverlayAnnotationDrag(draftAnn, dragState.start, dpt, selection));
      } else if (dragState.kind === 'new-selection') {
        setSelection(applyAspectRatioDrag(dragState.start, dpt, aspectPreset, viewport));
      }
    });
  };

  const handlePointerUp = () => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    if (!dragState) return;
    const kind = dragState.kind;
    moveAnnLastPtRef.current = null;
    setDragState(null);

    if (kind === 'draw-mask' && draftMask && selection) {
      const finalized = constrainMaskToSelection(draftMask, selection);
      if (finalized.rect.width >= 4 && finalized.rect.height >= 4) {
        commitSceneChange({ ...sceneHistory.present, masks: [...masks, finalized] });
        setSelectedMaskId(finalized.id); setSelectedAnnId(null);
        if (!settings.editor.keepPrivacyToolActive) setActiveTool('select');
      }
      setDraftMask(null);
    } else if (kind === 'draw-ann' && draftAnn) {
      const valid = draftAnn.type === 'pen' || draftAnn.type === 'highlighter'
        ? (draftAnn.points?.length ?? 0) > 1
        : Math.abs(draftAnn.width) >= 4 || Math.abs(draftAnn.height) >= 4;
      if (valid) {
        commitSceneChange({ ...sceneHistory.present, annotations: [...annotations, draftAnn] });
        setSelectedAnnId(draftAnn.id); setSelectedMaskId(null);
      }
      setDraftAnn(null);
    } else if (kind === 'resize-selection' && selection && masks.length > 0) {
      setSceneHistory((prev) => ({
        ...prev,
        present: { ...prev.present, masks: prev.present.masks.map((m) => constrainMaskToSelection(m, selection)) },
      }));
    }
  };

  const toolbarPos = selection && selection.width >= 8 ? computeOverlayToolbarPosition(selection, toolbarSize, viewport, 52) : null;
  const pickBarPos = pickRegionOnly && selection && selection.width >= 8
    ? computeOverlayToolbarPosition(selection, { width: 280, height: 52 }, viewport, 52)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 select-none overflow-hidden bg-slate-950"
      role="dialog" aria-modal="true" aria-label="Screenshot Region Selection and Live Privacy Overlay"
      data-testid="region-capture-overlay" data-active-tool={activeTool} data-mask-count={masks.length}
      data-annotation-count={annotations.length}
    >
      <canvas
        ref={displayCanvasRef} data-testid="capture-overlay-canvas"
        onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp}
        onContextMenu={(e) => {
          // Flameshot parity: right-click steps back (tool -> clear selection -> cancel overlay)
          e.preventDefault();
          if (pendingText) { setPendingText(null); return; }
          if (draftMask || draftAnn || dragState) { setDraftMask(null); setDraftAnn(null); setDragState(null); return; }
          if (activeTool !== 'select') { setActiveTool('select'); setStatusNotice('Returned to move/resize mode.'); return; }
          if (selection && selection.width >= 8) { setSelection(null); setStatusNotice('Selection cleared. Right-click again to cancel.'); return; }
          onCancel();
        }}
        onDoubleClick={(e) => {
          // Flameshot parity: double-click inside selection in Move mode copies & finishes immediately
          if (activeTool !== 'select' || !selection || selection.width < 8 || selection.height < 8) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          if (x >= selection.x && x <= selection.x + selection.width && y >= selection.y && y <= selection.y + selection.height) {
            void handleCommitAction(pickRegionOnly ? 'save' : 'copy');
          }
        }}
        onWheel={(e) => {
          if (activeTool === 'select') return;
          const delta = e.deltaY < 0 ? 2 : -2;
          if (activeTool === 'blur') setBlurRadius((v) => Math.max(2, Math.min(40, v + delta)));
          else if (activeTool === 'pixelate') setPixelSize((v) => Math.max(4, Math.min(48, v + delta)));
          else if (isPrivacyTool(activeTool) && maskShape === 'brush') setBrushSize((v) => Math.max(8, Math.min(72, v + delta)));
          else if (isDrawTool(activeTool)) setStrokeWidth((v) => Math.max(1, Math.min(14, v + (e.deltaY < 0 ? 1 : -1))));
        }}
        style={{ cursor: hoverCursor }} className="block h-full w-full"
      />

      <OverlayHelperBar
        countdown={countdown} selection={selection} pointerPos={pointerPosRef.current} sampledHex={sampledHexRef.current}
        showCoordinates={settings.capture.showCoordinates} aspectPreset={aspectPreset} setAspectPreset={setAspectPreset}
        multiRegionEnabled={multiRegionEnabled} setMultiRegionEnabled={setMultiRegionEnabled}
        extraRegionsCount={extraRegions.length}
        isSelecting={dragState?.kind === 'new-selection'}
        onSnapWindow={() => setSelection({ x: Math.round(viewport.width * 0.08), y: 64, width: Math.round(viewport.width * 0.56), height: Math.round(viewport.height * 0.74) })}
        onSnapTerminal={() => {
          const termX = Math.round(viewport.width * 0.64) + 24;
          setSelection({ x: termX, y: 96, width: Math.max(240, viewport.width - termX - 48), height: Math.round(viewport.height * 0.62) });
        }}
        onCancel={onCancel}
      />

      {settings.capture.showMagnifier && !pendingText && (!selection || selection.width < 8 || dragState?.kind === 'new-selection' || dragState?.kind === 'resize-selection') && (
        <OverlayMagnifierLoupe handlesRef={loupeHandlesRef} sourceCanvas={sourceCanvasRef.current} initialPos={pointerPosRef.current} viewport={viewport} initialHex={sampledHexRef.current} />
      )}

      {pendingText && (
        <OverlayTextPopover
          pendingText={pendingText}
          viewport={viewport}
          color={drawColor}
          onChange={(value) => setPendingText((prev) => (prev ? { ...prev, value } : null))}
          onCancel={() => setPendingText(null)}
          onCommit={() => {
            const label = pendingText.value.trim();
            if (label) {
              const estW = Math.max(48, Math.round(label.length * fontSize * 0.62 + 24));
              const estH = fontSize + 14;
              commitSceneChange({
                ...sceneHistory.present,
                annotations: [...annotations, {
                  id: `ovann-${Date.now()}`, type: 'text', x: pendingText.x, y: pendingText.y, width: estW, height: estH,
                  color: drawColor, fillColor: drawColor, strokeWidth: 2, opacity: 1,
                  text: label, fontSize, blurRadius: 14, pixelSize: 16, cornerRadius: 8,
                }],
              });
            }
            setPendingText(null);
          }}
        />
      )}

      {statusNotice && (
        <div className="overlay-drop-enter fixed right-4 top-14 z-50 rounded-[10px] border border-slate-900/12 dark:border-white/15 bg-white/[0.98] dark:bg-zinc-900/[0.97] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-zinc-100 shadow-[0_12px_28px_-8px_rgba(15,23,42,0.3)]">
          {statusNotice}
        </div>
      )}

      {pickRegionOnly && selection && selection.width >= 8 && selection.height >= 8 && pickBarPos && dragState?.kind !== 'new-selection' ? (
        <div
          style={{
            left: pickBarPos.x,
            ...(pickBarPos.placement === 'inside-bottom' ? { bottom: 20 } : { top: pickBarPos.y }),
          }}
          className="fixed z-50 flex items-center gap-2 rounded-[12px] border border-slate-900/12 dark:border-white/15 bg-white/[0.98] dark:bg-zinc-900/[0.97] px-3 py-2 shadow-[0_14px_34px_-10px_rgba(15,23,42,0.4)]"
        >
          <span className="font-mono text-[11.5px] font-semibold tabular-nums text-slate-800 dark:text-zinc-100">
            {selection.width}×{selection.height}
          </span>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-[8px] px-2.5 py-1 text-[12px] font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleCommitAction('save')}
            className="rounded-[8px] bg-blue-600 px-3 py-1 text-[12px] font-semibold text-white hover:bg-blue-700"
          >
            Use Region
          </button>
        </div>
      ) : !toolbarHidden && selection && selection.width >= 8 && selection.height >= 8 && toolbarPos && dragState?.kind !== 'new-selection' && (
        <OverlayToolbar
          pos={toolbarPos} viewport={viewport} onSizeChange={setToolbarSize}
          activeTool={activeTool} setActiveTool={setActiveTool}
          drawColor={drawColor} setDrawColor={setDrawColor}
          strokeWidth={strokeWidth} setStrokeWidth={setStrokeWidth}
          fontSize={fontSize} setFontSize={setFontSize}
          maskShape={maskShape} setMaskShape={setMaskShape}
          blurRadius={blurRadius} setBlurRadius={setBlurRadius} blurFeather={blurFeather} setBlurFeather={setBlurFeather}
          pixelSize={pixelSize} setPixelSize={setPixelSize} maskOpacity={maskOpacity} setMaskOpacity={setMaskOpacity}
          brushSize={brushSize} setBrushSize={setBrushSize} redactColor={redactColor} setRedactColor={setRedactColor}
          canUndo={sceneHistory.past.length > 0} canRedo={sceneHistory.future.length > 0}
          hasSelectedItem={Boolean(selectedMaskId || selectedAnnId)}
          selectedMask={masks.find((m) => m.id === selectedMaskId) ?? null}
          isCommitting={isCommitting} settings={settings}
          onUndo={handleUndo} onRedo={handleRedo}
          onDeleteSelected={handleDeleteSelected}
          onCommitAction={(action) => void handleCommitAction(action)}
        />
      )}
    </div>
  );
}
