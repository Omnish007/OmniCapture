import type {
  AnnotationObject,
  AppSettings,
  AspectPreset,
  CaptureMode,
  ClipboardContentType,
  ClipboardItem,
  Point,
  PrivacyMask,
  Rect,
} from './contracts';

export function clampSelectionRect(rect: Rect, bounds: { width: number; height: number }): Rect {
  const x1 = Math.max(0, Math.min(bounds.width, rect.x));
  const y1 = Math.max(0, Math.min(bounds.height, rect.y));
  const x2 = Math.max(0, Math.min(bounds.width, rect.x + rect.width));
  const y2 = Math.max(0, Math.min(bounds.height, rect.y + rect.height));
  return {
    x: Math.round(Math.min(x1, x2)),
    y: Math.round(Math.min(y1, y2)),
    width: Math.round(Math.abs(x2 - x1)),
    height: Math.round(Math.abs(y2 - y1)),
  };
}

export function normalizeDragRect(start: Point, end: Point, bounds: { width: number; height: number }): Rect {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);
  return clampSelectionRect({ x, y, width, height }, bounds);
}

export function applyAspectRatioDrag(
  start: Point,
  end: Point,
  preset: AspectPreset,
  bounds: { width: number; height: number },
): Rect {
  if (preset === 'free') return normalizeDragRect(start, end, bounds);
  if (preset === '800x600') {
    return clampSelectionRect({ x: start.x, y: start.y, width: 800, height: 600 }, bounds);
  }
  const ratio = preset === '16:9' ? 16 / 9 : preset === '4:3' ? 4 / 3 : 1;
  const rawW = Math.abs(end.x - start.x);
  const rawH = Math.max(1, Math.round(rawW / ratio));
  const x = end.x >= start.x ? start.x : start.x - rawW;
  const y = end.y >= start.y ? start.y : start.y - rawH;
  return clampSelectionRect({ x, y, width: rawW, height: rawH }, bounds);
}

export function constrainMaskToSelection(mask: PrivacyMask, selection: Rect): PrivacyMask {
  const selRight = selection.x + selection.width;
  const selBottom = selection.y + selection.height;

  const clampedX = Math.max(selection.x, Math.min(selRight, mask.rect.x));
  const clampedY = Math.max(selection.y, Math.min(selBottom, mask.rect.y));
  const clampedRight = Math.max(selection.x, Math.min(selRight, mask.rect.x + mask.rect.width));
  const clampedBottom = Math.max(selection.y, Math.min(selBottom, mask.rect.y + mask.rect.height));

  const clampedPoints = mask.points?.map((pt) => ({
    x: Math.max(selection.x, Math.min(selRight, pt.x)),
    y: Math.max(selection.y, Math.min(selBottom, pt.y)),
  }));

  return {
    ...mask,
    opacity: mask.type === 'redact' ? 1 : mask.opacity,
    rect: {
      x: Math.round(clampedX),
      y: Math.round(clampedY),
      width: Math.round(Math.max(0, clampedRight - clampedX)),
      height: Math.round(Math.max(0, clampedBottom - clampedY)),
    },
    points: clampedPoints,
  };
}

export type SelectionHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export function getSelectionHandles(rect: Rect): Array<{ handle: SelectionHandle; x: number; y: number; cursor: string }> {
  const x1 = rect.x;
  const xm = rect.x + rect.width / 2;
  const x2 = rect.x + rect.width;
  const y1 = rect.y;
  const ym = rect.y + rect.height / 2;
  const y2 = rect.y + rect.height;
  return [
    { handle: 'nw', x: x1, y: y1, cursor: 'nwse-resize' },
    { handle: 'n', x: xm, y: y1, cursor: 'ns-resize' },
    { handle: 'ne', x: x2, y: y1, cursor: 'nesw-resize' },
    { handle: 'e', x: x2, y: ym, cursor: 'ew-resize' },
    { handle: 'se', x: x2, y: y2, cursor: 'nwse-resize' },
    { handle: 's', x: xm, y: y2, cursor: 'ns-resize' },
    { handle: 'sw', x: x1, y: y2, cursor: 'nesw-resize' },
    { handle: 'w', x: x1, y: ym, cursor: 'ew-resize' },
  ];
}

export function hitTestSelectionHandle(
  pt: Point,
  rect: Rect,
  handleRadius = 9,
): SelectionHandle | 'move' | null {
  for (const h of getSelectionHandles(rect)) {
    if (Math.abs(pt.x - h.x) <= handleRadius && Math.abs(pt.y - h.y) <= handleRadius) {
      return h.handle;
    }
  }
  if (pt.x >= rect.x && pt.x <= rect.x + rect.width && pt.y >= rect.y && pt.y <= rect.y + rect.height) {
    return 'move';
  }
  return null;
}

export function moveSelectionRect(
  rect: Rect,
  dx: number,
  dy: number,
  bounds: { width: number; height: number },
): Rect {
  const maxX = Math.max(0, bounds.width - rect.width);
  const maxY = Math.max(0, bounds.height - rect.height);
  return {
    x: Math.round(Math.max(0, Math.min(maxX, rect.x + dx))),
    y: Math.round(Math.max(0, Math.min(maxY, rect.y + dy))),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

export function resizeSelectionByHandle(
  rect: Rect,
  handle: SelectionHandle,
  dx: number,
  dy: number,
  bounds: { width: number; height: number },
  minSize = 12,
): Rect {
  let x1 = rect.x;
  let y1 = rect.y;
  let x2 = rect.x + rect.width;
  let y2 = rect.y + rect.height;

  if (handle.includes('w')) x1 = Math.max(0, Math.min(x2 - minSize, x1 + dx));
  if (handle.includes('e')) x2 = Math.min(bounds.width, Math.max(x1 + minSize, x2 + dx));
  if (handle.includes('n')) y1 = Math.max(0, Math.min(y2 - minSize, y1 + dy));
  if (handle.includes('s')) y2 = Math.min(bounds.height, Math.max(y1 + minSize, y2 + dy));

  return {
    x: Math.round(x1),
    y: Math.round(y1),
    width: Math.round(x2 - x1),
    height: Math.round(y2 - y1),
  };
}

const HEX_BYTE_LUT = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase());

export function sampleRgbaBufferHex(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
): { hex: string; rgb: string } {
  if (width <= 0 || height <= 0 || data.length < 4) {
    return { hex: '#0F172A', rgb: 'rgb(15, 23, 42)' };
  }
  const px = Math.max(0, Math.min(width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(height - 1, Math.round(y)));
  const i = (py * width + px) * 4;
  const r = data[i];
  const g = data[i + 1];
  const b = data[i + 2];
  return {
    hex: `#${HEX_BYTE_LUT[r]}${HEX_BYTE_LUT[g]}${HEX_BYTE_LUT[b]}`,
    rgb: `rgb(${r}, ${g}, ${b})`,
  };
}

export function computeOverlayToolbarPosition(
  selection: Rect,
  toolbarSize: { width: number; height: number },
  viewport: { width: number; height: number },
  topSafeMargin = 48,
): { x: number; y: number; placement: 'bottom' | 'top' | 'right' | 'left' | 'inside-bottom' } {
  const gap = 12;
  const margin = 16;
  const safeVw = Math.max(160, viewport.width);
  const safeVh = Math.max(120, viewport.height);
  const clampedW = Math.min(Math.max(120, toolbarSize.width), Math.max(120, safeVw - margin * 2));
  const clampedH = Math.min(Math.max(40, toolbarSize.height), Math.max(40, safeVh - margin * 2));
  const maxX = Math.max(margin, safeVw - clampedW - margin);
  const maxY = Math.max(margin, safeVh - clampedH - margin);
  const effectiveTop = Math.min(topSafeMargin, maxY);

  const idealX = Math.max(
    margin,
    Math.min(maxX, selection.x + selection.width / 2 - clampedW / 2),
  );

  // Fullscreen / monitor-spanning selections: dock neatly inside bottom center with safe margin
  const coversViewport =
    selection.height >= safeVh - margin * 2 && selection.width >= safeVw - margin * 2;
  if (coversViewport) {
    return { x: Math.round(idealX), y: Math.round(maxY), placement: 'inside-bottom' };
  }

  // 1. Prefer cleanly below the selection
  if (selection.y + selection.height + gap + clampedH + margin <= safeVh) {
    const y = Math.max(effectiveTop, Math.min(maxY, selection.y + selection.height + gap));
    return { x: Math.round(idealX), y: Math.round(y), placement: 'bottom' };
  }

  // 2. Else cleanly above the selection (respecting top safe bar)
  if (selection.y - gap - clampedH >= effectiveTop) {
    const y = Math.max(effectiveTop, Math.min(maxY, selection.y - gap - clampedH));
    return { x: Math.round(idealX), y: Math.round(y), placement: 'top' };
  }

  // 3. Else to the right or left of tall edge-to-edge selections if width fits
  const idealY = Math.max(
    effectiveTop,
    Math.min(maxY, selection.y + selection.height / 2 - clampedH / 2),
  );
  if (selection.x + selection.width + gap + clampedW + margin <= safeVw) {
    return {
      x: Math.round(Math.max(margin, Math.min(maxX, selection.x + selection.width + gap))),
      y: Math.round(idealY),
      placement: 'right',
    };
  }
  if (selection.x - gap - clampedW >= margin) {
    return {
      x: Math.round(Math.max(margin, Math.min(maxX, selection.x - gap - clampedW))),
      y: Math.round(idealY),
      placement: 'left',
    };
  }

  // 4. Guaranteed inside-bottom fallback (never clips off any edge)
  return {
    x: Math.round(idealX),
    y: Math.round(maxY),
    placement: 'inside-bottom',
  };
}

export function mapViewportToSourceRect(
  rect: Rect,
  viewport: { width: number; height: number },
  source: { width: number; height: number },
): Rect {
  if (viewport.width <= 0 || viewport.height <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const scaleX = source.width / viewport.width;
  const scaleY = source.height / viewport.height;
  return {
    x: Math.round(rect.x * scaleX),
    y: Math.round(rect.y * scaleY),
    width: Math.max(1, Math.round(rect.width * scaleX)),
    height: Math.max(1, Math.round(rect.height * scaleY)),
  };
}

export function buildCaptureFilename(
  template: string,
  mode: CaptureMode,
  ext: 'png' | 'jpeg' | 'webp',
  now: Date = new Date(),
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timeStr = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const raw = template
    .replaceAll('{date}', dateStr)
    .replaceAll('{time}', timeStr)
    .replaceAll('{mode}', mode);
  const sanitized = raw.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return `${sanitized || 'OmniCapture'}.${ext}`;
}

export interface SensitiveDetectionResult {
  isSensitive: boolean;
  reason: string | null;
}

export function detectSensitiveClipboardContent(text: string): SensitiveDetectionResult {
  const trimmed = text.trim();
  if (!trimmed) return { isSensitive: false, reason: null };

  if (
    /\b(sk|pk)_(live|test)_[0-9a-zA-Z_-]{10,}\b/.test(trimmed) ||
    /\b(whsec|ghp|gho)_[0-9a-zA-Z_-]{10,}\b/.test(trimmed) ||
    /\bAIza[0-9A-Za-z\-_]{20,}\b/.test(trimmed)
  ) {
    return { isSensitive: true, reason: 'Heuristic match: possible API key or secret token' };
  }
  if (/^eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+$/.test(trimmed)) {
    return { isSensitive: true, reason: 'Heuristic match: possible JWT bearer token' };
  }
  if (/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(trimmed)) {
    return { isSensitive: true, reason: 'Heuristic match: private cryptographic key block' };
  }
  if (/^(password|passwd|secret|api_key|token)\s*[:=]\s*\S{6,}/im.test(trimmed)) {
    return { isSensitive: true, reason: 'Heuristic match: credential assignment pattern' };
  }
  return { isSensitive: false, reason: null };
}

export function inferClipboardContentType(text: string, hasImage: boolean, htmlContent?: string | null): ClipboardContentType {
  if (hasImage) return 'image';
  if (htmlContent && /<[a-z][\s\S]*>/i.test(htmlContent)) return 'html';
  const trimmed = text.trim();
  if (/^https?:\/\/\S+$/i.test(trimmed)) return 'link';
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed) || /^rgba?\([^)]+\)$/i.test(trimmed)) {
    return 'color';
  }
  if (
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    /\b(const|function|import|export|SELECT|CREATE TABLE|def |class )\b/.test(trimmed)
  ) {
    return 'code';
  }
  if (trimmed.startsWith('file://') || /^\/[\w./-]+$/.test(trimmed)) return 'file';
  return 'text';
}

export function applyClipboardAutoCollection(contentType: ClipboardContentType, fallback = 'General'): string {
  switch (contentType) {
    case 'code':
      return 'Code';
    case 'link':
      return 'Links';
    case 'image':
      return 'Images';
    case 'color':
      return 'Design';
    default:
      return fallback;
  }
}

export function isDuplicateClipboardEntry(
  textContent: string,
  contentType: ClipboardContentType,
  latest: Pick<ClipboardItem, 'textContent' | 'contentType' | 'createdAt'> | undefined,
  windowMs: number,
  nowMs: number = Date.now(),
): boolean {
  if (!latest) return false;
  if (latest.contentType !== contentType || latest.textContent !== textContent) return false;
  const age = nowMs - new Date(latest.createdAt).getTime();
  return age >= 0 && age <= windowMs;
}

export type ClipboardTransformAction =
  | 'trim'
  | 'uppercase'
  | 'lowercase'
  | 'format_json'
  | 'url_encode'
  | 'url_decode'
  | 'sort_lines'
  | 'unique_lines'
  | 'split_lines';

export function transformClipboardText(text: string, action: ClipboardTransformAction): { ok: true; value: string } | { ok: false; error: string } {
  switch (action) {
    case 'trim':
      return { ok: true, value: text.trim() };
    case 'uppercase':
      return { ok: true, value: text.toUpperCase() };
    case 'lowercase':
      return { ok: true, value: text.toLowerCase() };
    case 'format_json':
      try {
        return { ok: true, value: JSON.stringify(JSON.parse(text), null, 2) };
      } catch {
        return { ok: false, error: 'Content is not valid JSON.' };
      }
    case 'url_encode':
      return { ok: true, value: encodeURIComponent(text) };
    case 'url_decode':
      try {
        return { ok: true, value: decodeURIComponent(text) };
      } catch {
        return { ok: false, error: 'Content contains malformed URL encoding.' };
      }
    case 'sort_lines':
      return {
        ok: true,
        value: text
          .split(/\r?\n/)
          .sort((a, b) => a.localeCompare(b))
          .join('\n'),
      };
    case 'unique_lines': {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const line of text.split(/\r?\n/)) {
        if (!seen.has(line)) {
          seen.add(line);
          out.push(line);
        }
      }
      return { ok: true, value: out.join('\n') };
    }
    case 'split_lines':
      return {
        ok: true,
        value: text
          .split(/[,;\s]+/)
          .filter(Boolean)
          .join('\n'),
      };
  }
}

export function expandSnippetVariables(content: string, sessionType = 'wayland', now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  return content
    .replaceAll('{{date}}', dateStr)
    .replaceAll('{{time}}', timeStr)
    .replaceAll('{{datetime}}', `${dateStr} ${timeStr}`)
    .replaceAll('{{session}}', sessionType);
}

export function validateHotkeyConflicts(
  hotkeys: AppSettings['hotkeys'],
  extraBindings: Record<string, string> = {},
): Array<{ combo: string; actions: string[] }> {
  const byCombo = new Map<string, string[]>();
  const combined: Array<[string, string]> = [
    ...Object.entries(hotkeys),
    ...Object.entries(extraBindings),
  ];
  for (const [action, combo] of combined) {
    const normalized = combo.trim().toLowerCase();
    if (!normalized) continue;
    const list = byCombo.get(normalized) ?? [];
    list.push(action);
    byCombo.set(normalized, list);
  }
  const conflicts: Array<{ combo: string; actions: string[] }> = [];
  for (const [combo, actions] of byCombo.entries()) {
    if (actions.length > 1) {
      conflicts.push({ combo, actions });
    }
  }
  return conflicts;
}

export interface HistoryStack<T> {
  past: T[];
  present: T;
  future: T[];
  maxDepth: number;
}

export function createHistoryStack<T>(initial: T, maxDepth = 50): HistoryStack<T> {
  return { past: [], present: initial, future: [], maxDepth };
}

export function pushHistoryState<T>(stack: HistoryStack<T>, next: T): HistoryStack<T> {
  const past = [...stack.past, stack.present];
  const trimmedPast = past.length > stack.maxDepth ? past.slice(past.length - stack.maxDepth) : past;
  return {
    past: trimmedPast,
    present: next,
    future: [],
    maxDepth: stack.maxDepth,
  };
}

export function undoHistoryState<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.past.length === 0) return stack;
  const previous = stack.past[stack.past.length - 1];
  return {
    past: stack.past.slice(0, -1),
    present: previous,
    future: [stack.present, ...stack.future],
    maxDepth: stack.maxDepth,
  };
}

export function redoHistoryState<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.future.length === 0) return stack;
  const next = stack.future[0];
  return {
    past: [...stack.past, stack.present],
    present: next,
    future: stack.future.slice(1),
    maxDepth: stack.maxDepth,
  };
}

export function annotationsContainPrivacyMask(annotations: AnnotationObject[], masks: PrivacyMask[] = []): boolean {
  if (masks.length > 0) return true;
  return annotations.some((a) => a.type === 'blur' || a.type === 'pixelate' || a.type === 'redact');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
