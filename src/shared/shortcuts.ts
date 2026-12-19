export interface ParsedShortcut {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  key: string;
}

export const DEFAULT_RECORDING_SHORTCUTS = {
  autoZoom: 'Ctrl+Alt+Z',
  liveDraw: 'Ctrl+Alt+Y',
  spotlight: 'Ctrl+Alt+S',
  chapterMarker: 'Ctrl+Alt+M',
} as const;

const MODIFIER_KEYS = new Set([
  'Control',
  'Control_L',
  'Control_R',
  'Shift',
  'Shift_L',
  'Shift_R',
  'Alt',
  'Alt_L',
  'Alt_R',
  'Meta',
  'Meta_L',
  'Meta_R',
  'OS',
  'AltGraph',
  'ISO_Level3_Shift',
  'Super',
  'Super_L',
  'Super_R',
  'Hyper',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

function normalizeCodeKey(code: string): string | null {
  if (!code) return null;
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  const map: Record<string, string> = {
    Space: 'Space',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Enter: 'Enter',
    Tab: 'Tab',
  };
  return map[code] ?? null;
}

function normalizeTextKey(key: string): string {
  // Handle ASCII control characters (0x01–0x1A) emitted on some Linux X11/Wayland builds when Ctrl is held
  if (key.length === 1) {
    const code = key.charCodeAt(0);
    if (code >= 1 && code <= 26) return String.fromCharCode(64 + code);
  }
  const lower = key.toLowerCase();
  if (lower === ' ' || lower === 'spacebar' || lower === 'space') return 'Space';
  if (lower === 'arrowup' || lower === 'up') return 'Up';
  if (lower === 'arrowdown' || lower === 'down') return 'Down';
  if (lower === 'arrowleft' || lower === 'left') return 'Left';
  if (lower === 'arrowright' || lower === 'right') return 'Right';
  if (/^f([1-9]|1[0-2])$/.test(lower)) return lower.toUpperCase();
  if (lower === 'ctrl' || lower === 'control' || lower === 'commandorcontrol') return 'Ctrl';
  if (lower === 'esc' || lower === 'escape') return 'Escape';
  if (key.length === 1) return key.toUpperCase();
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function normalizeAcceleratorToUi(accelerator: string): string {
  return accelerator
    .replace(/\bCommandOrControl\+/gi, 'Ctrl+')
    .replace(/\bCmdOrCtrl\+/gi, 'Ctrl+')
    .replace(/\bControl\+/gi, 'Ctrl+')
    .replace(/\bOption\+/gi, 'Alt+')
    .replace(/\bSuper\+/gi, 'Meta+');
}

export function isShortcutModifierOnly(e: Pick<KeyboardEvent, 'key'>): boolean {
  return MODIFIER_KEYS.has(e.key);
}

export function getHeldModifiers(
  e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>,
): string[] {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  return parts;
}

export function formatShortcutFromEvent(
  e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'key' | 'code'>,
): string | null {
  if (isShortcutModifierOnly(e)) return null;
  if (e.key === 'Escape') return null;

  const rawCode = normalizeCodeKey(e.code);
  const rawText = e.key === 'Dead' || e.key === 'Unidentified' || e.key === 'Process' ? '' : normalizeTextKey(e.key);
  const baseKey = rawCode ?? (rawText || null);
  if (!baseKey || MODIFIER_KEYS.has(baseKey)) return null;

  const parts = getHeldModifiers(e);
  parts.push(baseKey);
  return parts.join('+');
}

export function parseShortcut(combo: string): ParsedShortcut | null {
  const trimmed = combo.trim();
  if (!trimmed) return null;
  const tokens = trimmed.split('+').map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) return null;

  const parsed: ParsedShortcut = { ctrl: false, alt: false, shift: false, meta: false, key: '' };
  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    const lower = raw.toLowerCase();
    const isLast = i === tokens.length - 1;
    if (!isLast && (lower === 'ctrl' || lower === 'control')) parsed.ctrl = true;
    else if (!isLast && (lower === 'alt' || lower === 'option')) parsed.alt = true;
    else if (!isLast && lower === 'shift') parsed.shift = true;
    else if (!isLast && (lower === 'meta' || lower === 'cmd' || lower === 'super' || lower === 'win')) parsed.meta = true;
    else parsed.key = normalizeTextKey(raw);
  }
  return parsed.key ? parsed : null;
}

export function matchesShortcut(
  e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'key' | 'code'>,
  combo: string,
): boolean {
  const target = parseShortcut(combo);
  if (!target) return false;
  if (e.ctrlKey !== target.ctrl) return false;
  if (e.altKey !== target.alt) return false;
  if (e.shiftKey !== target.shift) return false;
  if (e.metaKey !== target.meta) return false;

  const codeKey = normalizeCodeKey(e.code);
  const textKey = normalizeTextKey(e.key);
  return codeKey === target.key || textKey === target.key;
}

export function isBareSingleKeyShortcut(combo: string): boolean {
  const parsed = parseShortcut(combo);
  if (!parsed) return false;
  const hasModifier = parsed.ctrl || parsed.alt || parsed.shift || parsed.meta;
  if (hasModifier) return false;
  if (/^F([1-9]|1[0-2])$/.test(parsed.key)) return false;
  return true;
}

export function splitShortcutParts(combo: string): string[] {
  const parsed = parseShortcut(combo);
  if (!parsed) return [];
  const parts: string[] = [];
  if (parsed.ctrl) parts.push('Ctrl');
  if (parsed.alt) parts.push('Alt');
  if (parsed.shift) parts.push('Shift');
  if (parsed.meta) parts.push('Meta');
  parts.push(parsed.key);
  return parts;
}

export function normalizeLegacyRecordingKey(combo: string, fallback: string): string {
  const trimmed = combo.trim();
  if (!trimmed) return fallback;
  // Upgrade old unsafe single-letter defaults ('Z', 'D', 'M') and conflicting Alt+* combos
  const upper = trimmed.toUpperCase();
  if (upper === 'Z' || upper === 'ALT+Z') return DEFAULT_RECORDING_SHORTCUTS.autoZoom;
  if (upper === 'D' || upper === 'ALT+D') return DEFAULT_RECORDING_SHORTCUTS.liveDraw;
  if (upper === 'M' || upper === 'ALT+M') return DEFAULT_RECORDING_SHORTCUTS.chapterMarker;
  if (upper === 'ALT+S') return DEFAULT_RECORDING_SHORTCUTS.spotlight;
  return trimmed;
}
