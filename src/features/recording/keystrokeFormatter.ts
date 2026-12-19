/**
 * Screen Studio / KeyCastr-style keystroke overlay formatter and state reducer.
 *
 * Rules:
 * - Never emits standalone modifier keys (no "Ctrl+Control" or "Shift+Shift").
 * - Formats modifier shortcuts & special keys cleanly as discrete keycap arrays
 *   (e.g. ["Ctrl", "Shift", "A"], ["Enter"], ["↑"]).
 * - Collapses repeated identical shortcut/special-key presses into a repeat count (×2, ×3…).
 * - Buffers consecutive printable characters into a readable word/phrase pill
 *   instead of flashing one lonely character at a time; Backspace edits the active buffer.
 * - Always suppresses sensitive fields (password / OTP / card / token inputs).
 */

export interface KeystrokeOverlayState {
  mode: 'idle' | 'combo' | 'text' | 'suppressed';
  /** Individual keycap tokens for shortcuts/special keys, e.g. ['Ctrl', 'Shift', 'K']. */
  parts: string[];
  /** Buffered text phrase when typing printable characters outside shortcuts. */
  text: string;
  /** Repeat counter for consecutive identical shortcuts / special keys. */
  count: number;
  /** Timestamp (ms) of the most recent key event (for auto-fade). */
  updatedAt: number;
}

export const KEYSTROKE_FADE_MS = 1800;
export const KEYSTROKE_TEXT_MAX_LEN = 24;

export const INITIAL_KEYSTROKE_STATE: KeystrokeOverlayState = {
  mode: 'idle',
  parts: [],
  text: '',
  count: 0,
  updatedAt: 0,
};

const MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'OS',
  'AltGraph',
  'Super',
  'Hyper',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

const SPECIAL_KEY_LABELS: Record<string, string> = {
  Enter: 'Enter',
  Return: 'Enter',
  Escape: 'Esc',
  Esc: 'Esc',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Del',
  Insert: 'Ins',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ' ': 'Space',
  Spacebar: 'Space',
  Space: 'Space',
};

export interface KeystrokeEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export function isSensitiveFieldMeta(meta: {
  type?: string;
  autocomplete?: string;
  name?: string;
  id?: string;
} | null | undefined): boolean {
  if (!meta) return false;
  const type = (meta.type || '').toLowerCase();
  if (type === 'password') return true;
  const auto = (meta.autocomplete || '').toLowerCase();
  if (auto.includes('password') || auto.includes('one-time-code') || auto.includes('cc-')) return true;
  const hint = `${meta.name || ''} ${meta.id || ''}`.toLowerCase();
  return /(^|[^a-z0-9])(password|passwd|secret|token|otp|cvv|pin)([^a-z0-9]|$)/.test(hint);
}

function normalizeShortcutKey(e: KeystrokeEventLike): string | null {
  if (SPECIAL_KEY_LABELS[e.key]) return SPECIAL_KEY_LABELS[e.key];
  if (/^F([1-9]|1[0-2])$/i.test(e.key)) return e.key.toUpperCase();
  if (e.code?.startsWith('Key') && e.code.length === 4) return e.code.slice(3).toUpperCase();
  if (e.code?.startsWith('Digit') && e.code.length === 6) return e.code.slice(5);
  if (e.key.length === 1) {
    const cc = e.key.charCodeAt(0);
    if (cc >= 1 && cc <= 26) return String.fromCharCode(64 + cc);
    return e.key.toUpperCase();
  }
  if (e.key === 'Dead' || e.key === 'Unidentified' || e.key === 'Process') return null;
  return e.key;
}

/**
 * Splits a formatted shortcut label (like "Ctrl+Alt+Z" or "Ctrl++") into keycap parts cleanly.
 */
export function splitKeyBadgeParts(label: string): string[] {
  const trimmed = label.trim();
  if (!trimmed) return [];
  if (trimmed === '+') return ['+'];
  if (trimmed.endsWith('++')) {
    const prefix = trimmed.slice(0, -2);
    return [...prefix.split('+').filter(Boolean), '+'];
  }
  return trimmed.split('+').filter(Boolean);
}

/**
 * Advances the keystroke overlay state for a single keydown event.
 */
export function stepKeystrokeOverlayState(
  prev: KeystrokeOverlayState,
  evt: KeystrokeEventLike,
  nowMs: number,
  options?: { isSensitiveField?: boolean; suppressPlainText?: boolean },
): KeystrokeOverlayState {
  if (MODIFIER_KEYS.has(evt.key)) return prev;

  const isExpired = prev.mode === 'idle' || nowMs - prev.updatedAt > KEYSTROKE_FADE_MS;
  const active = isExpired ? INITIAL_KEYSTROKE_STATE : prev;

  if (options?.isSensitiveField) {
    return { mode: 'suppressed', parts: ['•••'], text: '', count: 1, updatedAt: nowMs };
  }

  const hasShortcutMod = evt.ctrlKey || evt.altKey || evt.metaKey;

  // 1. Modifier shortcuts (Ctrl/Alt/Meta + key)
  if (hasShortcutMod) {
    const base = normalizeShortcutKey(evt);
    if (!base) return active;
    const parts: string[] = [];
    if (evt.ctrlKey) parts.push('Ctrl');
    if (evt.altKey) parts.push('Alt');
    if (evt.metaKey) parts.push('Meta');
    if (evt.shiftKey) parts.push('Shift');
    parts.push(base);
    const same =
      active.mode === 'combo' &&
      active.parts.length === parts.length &&
      active.parts.every((p, idx) => p === parts[idx]);
    return {
      mode: 'combo',
      parts,
      text: '',
      count: same ? active.count + 1 : 1,
      updatedAt: nowMs,
    };
  }

  // 2. Backspace edits active typing buffer naturally instead of breaking the word
  if (evt.key === 'Backspace' && active.mode === 'text' && active.text.length > 0) {
    const sliced = active.text.slice(0, -1);
    if (!sliced) return INITIAL_KEYSTROKE_STATE;
    return { mode: 'text', parts: [], text: sliced, count: 1, updatedAt: nowMs };
  }

  // 3. Space inside an active word buffer inserts a space (until Enter or pause)
  if (evt.key === ' ' && active.mode === 'text' && active.text.length > 0 && !options?.suppressPlainText) {
    const nextText = `${active.text} `.slice(-KEYSTROKE_TEXT_MAX_LEN);
    return { mode: 'text', parts: [], text: nextText, count: 1, updatedAt: nowMs };
  }

  // 4. Special action / navigation / function keys (Enter, Tab, Esc, arrows, F1-F12, Shift+Tab…)
  const special = SPECIAL_KEY_LABELS[evt.key] ?? (/^F([1-9]|1[0-2])$/i.test(evt.key) ? evt.key.toUpperCase() : null);
  if (special) {
    const parts = evt.shiftKey ? ['Shift', special] : [special];
    const same =
      active.mode === 'combo' &&
      active.parts.length === parts.length &&
      active.parts.every((p, idx) => p === parts[idx]);
    return {
      mode: 'combo',
      parts,
      text: '',
      count: same ? active.count + 1 : 1,
      updatedAt: nowMs,
    };
  }

  // 5. Printable characters — buffer into a readable word/phrase pill (never lone single chars overwriting each other)
  if (evt.key.length === 1) {
    if (options?.suppressPlainText) return active;
    const baseText = active.mode === 'text' ? active.text : '';
    const nextText = (baseText + evt.key).slice(-KEYSTROKE_TEXT_MAX_LEN);
    return {
      mode: 'text',
      parts: [],
      text: nextText,
      count: 1,
      updatedAt: nowMs,
    };
  }

  return active;
}
