import type { AnnotationObject, AppSettings, CaptureMode, PrivacyMask, Rect } from '../../shared/contracts';
import { mapViewportToSourceRect } from '../../shared/domainLogic';
import { composeCroppedCaptureCanvas } from '../../lib/imageProcessor';
import { copyCanvasToClipboard } from '../../lib/clipboardUtils';
import { toLocalAnnotations } from './overlayHelpers';
import type { OverlayCommitPayload } from './RegionCaptureOverlay';

function scaleMaskToSource(mask: PrivacyMask, sx: number, sy: number): PrivacyMask {
  if (Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001) return mask;
  const avg = (sx + sy) / 2;
  return {
    ...mask,
    rect: {
      x: Math.round(mask.rect.x * sx),
      y: Math.round(mask.rect.y * sy),
      width: Math.max(1, Math.round(mask.rect.width * sx)),
      height: Math.max(1, Math.round(mask.rect.height * sy)),
    },
    points: mask.points?.map((p) => ({ x: Math.round(p.x * sx), y: Math.round(p.y * sy) })),
    brushSize: Math.max(4, Math.round(mask.brushSize * avg)),
    blurRadius: Math.max(2, Math.round(mask.blurRadius * avg)),
    pixelSize: Math.max(4, Math.round(mask.pixelSize * avg)),
    feather: Math.round(mask.feather * avg),
  };
}

function scaleAnnotationToSource(ann: AnnotationObject, sx: number, sy: number): AnnotationObject {
  if (Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001) return ann;
  const avg = (sx + sy) / 2;
  return {
    ...ann,
    x: ann.x * sx,
    y: ann.y * sy,
    width: ann.width * sx,
    height: ann.height * sy,
    points: ann.points?.map((p) => ({ x: p.x * sx, y: p.y * sy })),
    strokeWidth: Math.max(1, ann.strokeWidth * avg),
    fontSize: Math.max(10, Math.round(ann.fontSize * avg)),
    blurRadius: Math.round(ann.blurRadius * avg),
    pixelSize: Math.round(ann.pixelSize * avg),
    cornerRadius: Math.round(ann.cornerRadius * avg),
  };
}

export async function exportOverlayCapture(params: {
  action: OverlayCommitPayload['action'];
  mode: CaptureMode;
  sourceCanvas: HTMLCanvasElement;
  viewport?: { width: number; height: number };
  selection: Rect;
  extraRegions: Rect[];
  masks: PrivacyMask[];
  annotations: AnnotationObject[];
  settings: AppSettings;
}): Promise<OverlayCommitPayload> {
  const { action, mode, sourceCanvas, selection, extraRegions, masks, annotations, settings } = params;
  const viewport = params.viewport ?? {
    width: typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : sourceCanvas.width,
    height: typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : sourceCanvas.height,
  };
  const sourceDims = { width: sourceCanvas.width, height: sourceCanvas.height };
  const sx = viewport.width > 0 ? sourceDims.width / viewport.width : 1;
  const sy = viewport.height > 0 ? sourceDims.height / viewport.height : 1;

  // Map logical viewport coordinates to full native physical pixels (zero HiDPI downscale loss!)
  const nativeSelection = mapViewportToSourceRect(selection, viewport, sourceDims);
  const nativeMasks = masks.map((m) => scaleMaskToSource(m, sx, sy));
  const nativeAnnotations = annotations.map((a) => scaleAnnotationToSource(a, sx, sy));
  const localAnns = toLocalAnnotations(nativeAnnotations, nativeSelection);

  let outCanvas: HTMLCanvasElement;
  let outW = nativeSelection.width;
  let outH = nativeSelection.height;

  if (extraRegions.length > 0) {
    const allRects = [...extraRegions.map((r) => mapViewportToSourceRect(r, viewport, sourceDims)), nativeSelection];
    const gap = Math.round(12 * sy);
    outW = Math.max(...allRects.map((r) => r.width));
    outH = allRects.reduce((acc, r) => acc + r.height, 0) + gap * (allRects.length - 1);
    const stitched = document.createElement('canvas');
    stitched.width = outW;
    stitched.height = outH;
    const sctx = stitched.getContext('2d');
    if (sctx) {
      sctx.fillStyle = '#0f172a';
      sctx.fillRect(0, 0, outW, outH);
      let yOff = 0;
      for (const r of allRects) {
        const part = composeCroppedCaptureCanvas(sourceCanvas, r, nativeMasks, toLocalAnnotations(nativeAnnotations, r));
        sctx.drawImage(part.canvas, 0, yOff);
        yOff += r.height + gap;
      }
    }
    outCanvas = stitched;
  } else {
    const composed = composeCroppedCaptureCanvas(sourceCanvas, nativeSelection, nativeMasks, localAnns);
    outCanvas = composed.canvas;
    outW = composed.width;
    outH = composed.height;
  }

  // Trigger clipboard write IMMEDIATELY from live full-res canvas
  const shouldCopyNow = action === 'copy' || settings.capture.copyAfterCapture;
  if (shouldCopyNow) {
    void copyCanvasToClipboard(outCanvas);
  }

  const fmt = settings.capture.outputFormat === 'jpeg' ? 'image/jpeg' : settings.capture.outputFormat === 'webp' ? 'image/webp' : 'image/png';
  const dataUrl = fmt === 'image/png' ? outCanvas.toDataURL(fmt) : outCanvas.toDataURL(fmt, settings.capture.quality);
  const originalDataUrl = settings.editor.preserveOriginal && masks.length === 0 ? dataUrl : undefined;

  return {
    action,
    mode,
    dataUrl,
    originalDataUrl,
    width: outW,
    height: outH,
    selectionRect: selection,
    hasRedactions: masks.length > 0,
    masks,
    annotations: localAnns,
  };
}
