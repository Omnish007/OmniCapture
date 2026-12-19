/**
 * Reliable Linux global input monitor for recording click ripples & keystroke badges.
 *
 * Security & platform behavior:
 * - X11: uses standard unprivileged `xinput test-xi2 --root` when installed.
 * - Wayland: respects compositor input isolation (never bypasses `/dev/input` permissions).
 *   Returns status `'wayland-limited'` so the UI can honestly note that recording hotkeys
 *   and overlay interactions still show ripples/keycaps, while full system-wide snooping
 *   across unfocused apps requires an X11 session.
 */
import { spawn, execFileSync, type ChildProcessByStdio } from 'child_process';
import type { Readable } from 'stream';

export type InputMonitorStatus = {
  mode: 'x11-xi2' | 'wayland-limited' | 'unavailable' | 'stopped';
  detail: string;
};

export type GlobalInputEvent =
  | { kind: 'click'; x: number; y: number; button: number }
  | { kind: 'key'; label: string };

// Standard evdev + 8 X11 keycodes (pc105 layout)
const X11_KEYCODE_LABELS: Record<number, string> = {
  9: 'Esc',
  10: '1', 11: '2', 12: '3', 13: '4', 14: '5', 15: '6', 16: '7', 17: '8', 18: '9', 19: '0',
  20: '-', 21: '=', 22: 'Backspace', 23: 'Tab',
  24: 'Q', 25: 'W', 26: 'E', 27: 'R', 28: 'T', 29: 'Y', 30: 'U', 31: 'I', 32: 'O', 33: 'P',
  34: '[', 35: ']', 36: 'Enter',
  38: 'A', 39: 'S', 40: 'D', 41: 'F', 42: 'G', 43: 'H', 44: 'J', 45: 'K', 46: 'L',
  47: ';', 48: "'", 49: '`', 51: '\\',
  52: 'Z', 53: 'X', 54: 'C', 55: 'V', 56: 'B', 57: 'N', 58: 'M', 59: ',', 60: '.', 61: '/',
  65: 'Space',
  67: 'F1', 68: 'F2', 69: 'F3', 70: 'F4', 71: 'F5', 72: 'F6',
  73: 'F7', 74: 'F8', 75: 'F9', 76: 'F10', 95: 'F11', 96: 'F12',
  107: 'PrtSc', 110: 'Home', 111: '↑', 112: 'PgUp', 113: '←', 114: '→',
  115: 'End', 116: '↓', 117: 'PgDn', 118: 'Ins', 119: 'Del',
};

const MODIFIER_KEYCODES = new Set([37, 50, 62, 64, 105, 108, 133, 134, 66]); // Ctrl/Shift/Alt/Super/Caps
const SPECIAL_SAFE_KEYS = new Set([
  'Esc', 'Enter', 'Tab', 'Space', 'Backspace', 'Del', 'Ins', 'Home', 'End', 'PgUp', 'PgDn',
  '↑', '↓', '←', '→', 'PrtSc',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
]);

/**
 * Formats an X11 XI2 keycode + effective modifier mask into a safe keycap label.
 * When suppressSensitiveKeys is true, bare printable characters (potential passwords/text) are suppressed.
 */
export function formatX11Keycode(
  keycode: number,
  modMask: number,
  suppressSensitiveKeys = true,
): string | null {
  if (MODIFIER_KEYCODES.has(keycode)) return null;
  const base = X11_KEYCODE_LABELS[keycode];
  if (!base) return null;

  const shift = (modMask & 0x01) !== 0;
  const ctrl = (modMask & 0x04) !== 0;
  const alt = (modMask & 0x08) !== 0;
  const superKey = (modMask & 0x40) !== 0;

  const hasShortcutMod = ctrl || alt || superKey;
  if (suppressSensitiveKeys && !hasShortcutMod && !SPECIAL_SAFE_KEYS.has(base)) {
    return null;
  }

  const parts: string[] = [];
  if (ctrl) parts.push('Ctrl');
  if (alt) parts.push('Alt');
  if (superKey) parts.push('Super');
  if (shift && (hasShortcutMod || SPECIAL_SAFE_KEYS.has(base))) parts.push('Shift');
  parts.push(base);
  return parts.join('+');
}

export interface Xi2ParserState {
  currentType: 'click' | 'key' | null;
  detail: number | null;
  rootX: number | null;
  rootY: number | null;
  modMask: number;
}

export function createXi2ParserState(): Xi2ParserState {
  return { currentType: null, detail: null, rootX: null, rootY: null, modMask: 0 };
}

/**
 * Incrementally parses lines emitted by `xinput test-xi2 --root`.
 * Emits a click event on ButtonPress once root coords & button detail are parsed,
 * and a key event on KeyPress once detail & modifiers are parsed.
 */
export function parseXi2Line(
  state: Xi2ParserState,
  line: string,
  suppressSensitiveKeys = true,
): GlobalInputEvent | null {
  const flush = (): GlobalInputEvent | null => {
    let evt: GlobalInputEvent | null = null;
    if (state.currentType === 'click' && state.rootX !== null && state.rootY !== null && state.detail !== null) {
      // Ignore scroll wheel buttons (4..7) so wheel scrolling doesn't spam click ripples
      if (state.detail >= 1 && state.detail <= 3) {
        evt = { kind: 'click', x: state.rootX, y: state.rootY, button: state.detail };
      }
    } else if (state.currentType === 'key' && state.detail !== null) {
      const label = formatX11Keycode(state.detail, state.modMask, suppressSensitiveKeys);
      if (label) evt = { kind: 'key', label };
    }
    state.currentType = null;
    state.detail = null;
    state.rootX = null;
    state.rootY = null;
    state.modMask = 0;
    return evt;
  };

  const trimmed = line.trim();
  if (trimmed.startsWith('EVENT type ')) {
    const prev = flush();
    if (trimmed.includes('(ButtonPress)')) state.currentType = 'click';
    else if (trimmed.includes('(KeyPress)')) state.currentType = 'key';
    else state.currentType = null;
    return prev;
  }

  if (!state.currentType) return null;

  if (trimmed.startsWith('detail:')) {
    const n = Number(trimmed.slice('detail:'.length).trim());
    if (Number.isFinite(n)) state.detail = n;
  } else if (trimmed.startsWith('root:')) {
    const m = trimmed.match(/root:\s*([-\d.]+)\s*\/\s*([-\d.]+)/);
    if (m) {
      state.rootX = Number(m[1]);
      state.rootY = Number(m[2]);
    }
  } else if (trimmed.startsWith('modifiers:')) {
    const eff = trimmed.match(/effective:\s*0x([0-9a-fA-F]+)/);
    if (eff) {
      state.modMask = parseInt(eff[1], 16);
    }
  }

  return null;
}

function hasCommand(bin: string): boolean {
  try {
    execFileSync('which', [bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export class GlobalInputMonitor {
  private proc: ChildProcessByStdio<null, Readable, Readable> | null = null;
  private status: InputMonitorStatus = { mode: 'stopped', detail: 'Idle' };
  private lineBuf = '';
  private parserState = createXi2ParserState();

  constructor(
    private readonly onEvent: (evt: GlobalInputEvent) => void,
    private readonly suppressSensitiveKeys = true,
  ) {}

  getStatus(): InputMonitorStatus {
    return this.status;
  }

  start(): InputMonitorStatus {
    if (this.proc) return this.status;
    const sessionType = (process.env.XDG_SESSION_TYPE || '').toLowerCase();

    if (sessionType === 'wayland') {
      this.status = {
        mode: 'wayland-limited',
        detail: 'Wayland blocks global snooping across apps. Hotkeys & overlay clicks always show; switch to X11 for full system-wide clicks/keys.',
      };
      return this.status;
    }

    if (sessionType !== 'x11' || !hasCommand('xinput')) {
      this.status = {
        mode: 'unavailable',
        detail: 'Install xinput on X11 for system-wide click ripples and keystrokes. Hotkeys & overlay clicks still show.',
      };
      return this.status;
    }

    try {
      this.parserState = createXi2ParserState();
      this.lineBuf = '';
      const child = spawn('xinput', ['test-xi2', '--root'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.proc = child;
      this.status = {
        mode: 'x11-xi2',
        detail: 'Tracking X11 clicks and shortcut keys reliably via XI2.',
      };

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        this.lineBuf += chunk;
        let idx = this.lineBuf.indexOf('\n');
        while (idx !== -1) {
          const line = this.lineBuf.slice(0, idx);
          this.lineBuf = this.lineBuf.slice(idx + 1);
          const evt = parseXi2Line(this.parserState, line, this.suppressSensitiveKeys);
          if (evt) this.onEvent(evt);
          idx = this.lineBuf.indexOf('\n');
        }
      });

      child.on('error', () => {
        this.proc = null;
        this.status = {
          mode: 'unavailable',
          detail: 'xinput failed to start. Hotkeys & overlay clicks still show.',
        };
      });

      child.on('exit', () => {
        if (this.proc === child) {
          this.proc = null;
          this.status = { mode: 'stopped', detail: 'Stopped' };
        }
      });
    } catch {
      this.proc = null;
      this.status = {
        mode: 'unavailable',
        detail: 'Unable to monitor X11 input events.',
      };
    }

    return this.status;
  }

  stop(): void {
    const child = this.proc;
    this.proc = null;
    if (child) {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    this.lineBuf = '';
    this.parserState = createXi2ParserState();
    this.status = { mode: 'stopped', detail: 'Idle' };
  }
}
