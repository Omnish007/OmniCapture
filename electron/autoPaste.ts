/**
 * Sanctioned OS auto-paste helper for detached Quick Clipboard popup.
 * Strategy (Option C):
 * 1. On X11: uses `xdotool key --clearmodifiers ctrl+v`.
 * 2. On Wayland:
 *    - Priority 1: `ydotool` (if installed and `ydotoold` socket is writable — silent, zero indicator).
 *    - Priority 2: `wtype` (wlroots compositors).
 *    - Priority 3: built-in `org.freedesktop.portal.RemoteDesktop` (v2) with `persist_mode=2`
 *      (`restore_token` saved locally so GNOME asks permission only once).
 * Never bypasses `/dev/uinput` or compositor permissions.
 */
import { execFile, execFileSync, spawn, type ChildProcessByStdio } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Readable, Writable } from 'stream';

export type AutoPasteTool = 'xdotool' | 'wtype' | 'ydotool' | 'portal' | null;

export interface AutoPasteResult {
  pasted: boolean;
  tool: AutoPasteTool;
  reason?: 'no-tool' | 'cancelled' | 'failed';
  hint?: string;
}

export function pickAutoPasteTool(params: {
  sessionType: string;
  hasCommand: (bin: string) => boolean;
  ydotoolSocketWritable?: boolean;
  portalAvailable?: boolean;
}): AutoPasteTool {
  const session = params.sessionType.toLowerCase();
  if (session === 'x11' && params.hasCommand('xdotool')) return 'xdotool';
  if (session === 'wayland') {
    if (params.hasCommand('ydotool') && params.ydotoolSocketWritable) return 'ydotool';
    if (params.hasCommand('wtype')) return 'wtype';
    if (params.portalAvailable) return 'portal';
    return null;
  }
  if (params.hasCommand('xdotool')) return 'xdotool';
  if (params.hasCommand('ydotool') && params.ydotoolSocketWritable) return 'ydotool';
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

function isYdotoolSocketWritable(): boolean {
  const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
  const candidates = [
    process.env.YDOTOOL_SOCKET,
    uid >= 0 ? `/run/user/${uid}/.ydotool_socket` : null,
    '/tmp/.ydotool_socket',
  ].filter((p): p is string => Boolean(p));

  for (const sock of candidates) {
    try {
      fs.accessSync(sock, fs.constants.R_OK | fs.constants.W_OK);
      return true;
    } catch {
      // continue
    }
  }
  return false;
}

let cachedPortalSupport: boolean | null = null;
function hasRemoteDesktopPortal(): boolean {
  if (cachedPortalSupport !== null) return cachedPortalSupport;
  if (!hasCommand('python3')) {
    cachedPortalSupport = false;
    return false;
  }
  try {
    const out = execFileSync(
      'python3',
      [
        '-c',
        "import gi; gi.require_version('Gio','2.0'); from gi.repository import Gio; b=Gio.bus_get_sync(Gio.BusType.SESSION,None); r=b.call_sync('org.freedesktop.portal.Desktop','/org/freedesktop/portal/desktop','org.freedesktop.DBus.Properties','Get',Gio.Variant('(ss)',('org.freedesktop.portal.RemoteDesktop','AvailableDeviceTypes')),None,Gio.DBusCallFlags.NONE,1500,None); print(int(r.unpack()[0]))",
      ],
      { encoding: 'utf8', timeout: 2500, stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    const mask = Number(out || '0');
    cachedPortalSupport = (mask & 1) !== 0; // Bit 1 = KEYBOARD
  } catch {
    cachedPortalSupport = false;
  }
  return cachedPortalSupport;
}

function runExecFile(bin: string, args: string[], timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs }, (err) => {
      resolve(!err);
    });
  });
}

let tokenFilePath = path.join(os.homedir(), '.config', 'OmniCapture Studio', 'remote-desktop-token.txt');

export function setAutoPasteTokenPath(customPath: string): void {
  if (customPath) tokenFilePath = customPath;
}

export function buildRemoteDesktopPastePythonScript(savedTokenPath: string): string {
  const safePath = JSON.stringify(savedTokenPath);
  return String.raw`
import json
import os
import sys
import threading
import uuid
import gi
gi.require_version('Gio', '2.0')
from gi.repository import Gio, GLib

TOKEN_PATH = ${safePath}
PORTAL_DEST = 'org.freedesktop.portal.Desktop'
PORTAL_PATH = '/org/freedesktop/portal/desktop'
IFACE_RD = 'org.freedesktop.portal.RemoteDesktop'
IFACE_REQ = 'org.freedesktop.portal.Request'

def emit(obj):
    sys.stdout.write(json.dumps(obj) + '\n')
    sys.stdout.flush()

def load_token():
    try:
        with open(TOKEN_PATH, 'r', encoding='utf-8') as f:
            t = f.read().strip()
            return t or None
    except Exception:
        return None

def save_token(token):
    if not token:
        return
    try:
        os.makedirs(os.path.dirname(TOKEN_PATH), exist_ok=True)
        with open(TOKEN_PATH, 'w', encoding='utf-8') as f:
            f.write(token)
    except Exception:
        pass

bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
sender = bus.get_unique_name()[1:].replace('.', '_')

def call_portal_request(method, args_variant, timeout_sec=60):
    token = uuid.uuid4().hex
    expected = f'/org/freedesktop/portal/desktop/request/{sender}/{token}'
    loop = GLib.MainLoop()
    outcome = {'resp': -1, 'results': {}}

    def on_resp(_conn, _sender, _path, _iface, _signal, params):
        resp, results = params.unpack()
        outcome['resp'] = int(resp)
        outcome['results'] = results or {}
        if loop.is_running():
            loop.quit()

    sub = bus.signal_subscribe(PORTAL_DEST, IFACE_REQ, 'Response', expected, None, Gio.DBusSignalFlags.NONE, on_resp)
    timer = GLib.timeout_add_seconds(timeout_sec, lambda: (loop.quit(), False)[1])
    try:
        # Inject handle_token inside options dict (always last arg)
        raw = list(args_variant.unpack())
        opts = dict(raw[-1]) if raw else {}
        opts['handle_token'] = token
        # Rebuild exact variant using GLib helper below
        if method == 'CreateSession':
            opts_v = {k: GLib.Variant('s', v) for k, v in opts.items()}
            res = bus.call_sync(PORTAL_DEST, PORTAL_PATH, IFACE_RD, method, GLib.Variant('(a{sv})', (opts_v,)), None, Gio.DBusCallFlags.NONE, 10000, None)
        elif method == 'SelectDevices':
            sess_path = raw[0]
            opts_v = {}
            for k, v in opts.items():
                if k in ('types', 'persist_mode'):
                    opts_v[k] = GLib.Variant('u', int(v))
                else:
                    opts_v[k] = GLib.Variant('s', str(v))
            res = bus.call_sync(PORTAL_DEST, PORTAL_PATH, IFACE_RD, method, GLib.Variant('(oa{sv})', (sess_path, opts_v)), None, Gio.DBusCallFlags.NONE, 10000, None)
        elif method == 'Start':
            sess_path, parent_win = raw[0], raw[1]
            opts_v = {k: GLib.Variant('s', str(v)) for k, v in opts.items()}
            res = bus.call_sync(PORTAL_DEST, PORTAL_PATH, IFACE_RD, method, GLib.Variant('(osa{sv})', (sess_path, parent_win, opts_v)), None, Gio.DBusCallFlags.NONE, 10000, None)
        else:
            raise RuntimeError('Unsupported method')

        actual = res.unpack()[0]
        if actual != expected:
            bus.signal_unsubscribe(sub)
            sub = bus.signal_subscribe(PORTAL_DEST, IFACE_REQ, 'Response', actual, None, Gio.DBusSignalFlags.NONE, on_resp)
        loop.run()
    finally:
        GLib.source_remove(timer)
        bus.signal_unsubscribe(sub)
    return outcome['resp'], outcome['results']

def ensure_session():
    st = uuid.uuid4().hex
    r, res = call_portal_request('CreateSession', GLib.Variant('(a{sv})', ({'session_handle_token': st},)), 15)
    if r != 0 or 'session_handle' not in res:
        return None, 'cancelled' if r == 1 else 'failed'
    sess = res['session_handle']

    sel_opts = {'types': 1, 'persist_mode': 2}
    tok = load_token()
    if tok:
        sel_opts['restore_token'] = tok
    r2, _ = call_portal_request('SelectDevices', GLib.Variant('(oa{sv})', (sess, sel_opts)), 15)
    if r2 != 0:
        return None, 'cancelled' if r2 == 1 else 'failed'

    r3, res3 = call_portal_request('Start', GLib.Variant('(osa{sv})', (sess, 'wayland:', {})), 60)
    if r3 != 0:
        return None, 'cancelled' if r3 == 1 else 'failed'
    new_tok = res3.get('restore_token')
    if new_tok:
        save_token(str(new_tok))
    return sess, None

def send_ctrl_v(sess):
    # Linux evdev keycodes: KEY_LEFTCTRL = 29, KEY_V = 47
    for code, state in ((29, 1), (47, 1), (47, 0), (29, 0)):
        bus.call_sync(
            PORTAL_DEST, PORTAL_PATH, IFACE_RD, 'NotifyKeyboardKeycode',
            GLib.Variant('(oa{sv}iu)', (sess, {}, code, state)),
            None, Gio.DBusCallFlags.NONE, 3000, None,
        )

session, err = ensure_session()
if not session:
    emit({'ready': False, 'reason': err or 'failed'})
    sys.exit(0)

emit({'ready': True})

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    try:
        msg = json.loads(line)
    except Exception:
        continue
    cmd = msg.get('cmd')
    if cmd == 'quit':
        break
    if cmd == 'paste':
        try:
            send_ctrl_v(session)
            emit({'ok': True})
        except Exception as e:
            emit({'ok': False, 'error': str(e)})
            break
`;
}

let portalProc: ChildProcessByStdio<Writable, Readable, Readable> | null = null;
let portalReadyPromise: Promise<'ready' | 'cancelled' | 'failed'> | null = null;
let portalLineBuf = '';
let pendingPasteWaiters: Array<(ok: boolean) => void> = [];

function resetPortalProcess(): void {
  const proc = portalProc;
  portalProc = null;
  portalReadyPromise = null;
  portalLineBuf = '';
  const waiters = pendingPasteWaiters;
  pendingPasteWaiters = [];
  for (const resolve of waiters) resolve(false);
  if (proc) {
    try {
      proc.stdin.write('{"cmd":"quit"}\n');
    } catch {
      // ignore
    }
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
}

export function shutdownAutoPasteHelper(): void {
  resetPortalProcess();
}

function ensurePortalSession(): Promise<'ready' | 'cancelled' | 'failed'> {
  if (portalProc && portalReadyPromise) return portalReadyPromise;

  portalLineBuf = '';
  const script = buildRemoteDesktopPastePythonScript(tokenFilePath);
  const child = spawn('python3', ['-c', script], { stdio: ['pipe', 'pipe', 'pipe'] });
  portalProc = child;

  portalReadyPromise = new Promise((resolveReady) => {
    let resolved = false;
    const finishReady = (state: 'ready' | 'cancelled' | 'failed') => {
      if (resolved) return;
      resolved = true;
      resolveReady(state);
    };

    const timer = setTimeout(() => {
      finishReady('failed');
      if (portalProc === child) resetPortalProcess();
    }, 65_000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      portalLineBuf += chunk;
      let idx = portalLineBuf.indexOf('\n');
      while (idx !== -1) {
        const line = portalLineBuf.slice(0, idx).trim();
        portalLineBuf = portalLineBuf.slice(idx + 1);
        idx = portalLineBuf.indexOf('\n');
        if (!line) continue;
        try {
          const msg = JSON.parse(line) as { ready?: boolean; reason?: string; ok?: boolean };
          if (typeof msg.ready === 'boolean') {
            clearTimeout(timer);
            if (msg.ready) {
              finishReady('ready');
            } else {
              finishReady(msg.reason === 'cancelled' ? 'cancelled' : 'failed');
              if (portalProc === child) resetPortalProcess();
            }
          } else if (typeof msg.ok === 'boolean') {
            const waiter = pendingPasteWaiters.shift();
            waiter?.(msg.ok);
            if (!msg.ok && portalProc === child) {
              resetPortalProcess();
            }
          }
        } catch {
          // ignore malformed line
        }
      }
    });

    child.on('error', () => {
      clearTimeout(timer);
      finishReady('failed');
      if (portalProc === child) resetPortalProcess();
    });

    child.on('exit', () => {
      clearTimeout(timer);
      finishReady('failed');
      if (portalProc === child) resetPortalProcess();
    });
  });

  return portalReadyPromise;
}

async function pasteViaPortal(): Promise<AutoPasteResult> {
  const state = await ensurePortalSession();
  if (state !== 'ready' || !portalProc) {
    return {
      pasted: false,
      tool: 'portal',
      reason: state === 'cancelled' ? 'cancelled' : 'failed',
      hint:
        state === 'cancelled'
          ? 'Copied — press Ctrl+V (enable Remote Desktop permission or install ydotool for auto-paste).'
          : 'Copied — press Ctrl+V to paste.',
    };
  }

  const ok = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      const idx = pendingPasteWaiters.indexOf(resolve);
      if (idx !== -1) pendingPasteWaiters.splice(idx, 1);
      resolve(false);
    }, 3000);
    pendingPasteWaiters.push((val) => {
      clearTimeout(timer);
      resolve(val);
    });
    try {
      portalProc?.stdin.write('{"cmd":"paste"}\n');
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });

  return ok
    ? { pasted: true, tool: 'portal' }
    : { pasted: false, tool: 'portal', reason: 'failed', hint: 'Copied — press Ctrl+V to paste.' };
}

export async function triggerSystemPaste(): Promise<AutoPasteResult> {
  const sessionType = (process.env.XDG_SESSION_TYPE || '').toLowerCase();
  const tool = pickAutoPasteTool({
    sessionType,
    hasCommand,
    ydotoolSocketWritable: isYdotoolSocketWritable(),
    portalAvailable: sessionType === 'wayland' && hasRemoteDesktopPortal(),
  });

  if (!tool) {
    return {
      pasted: false,
      tool: null,
      reason: 'no-tool',
      hint:
        sessionType === 'wayland'
          ? 'Copied — press Ctrl+V to paste (install ydotool/ydotoold for silent auto-paste).'
          : 'Copied — press Ctrl+V to paste (install xdotool for auto-paste).',
    };
  }

  if (tool === 'portal') {
    return pasteViaPortal();
  }

  let ok = false;
  if (tool === 'xdotool') {
    ok = await runExecFile('xdotool', ['key', '--clearmodifiers', 'ctrl+v']);
  } else if (tool === 'wtype') {
    ok = await runExecFile('wtype', ['-M', 'ctrl', '-k', 'v', '-m', 'ctrl']);
  } else if (tool === 'ydotool') {
    ok = await runExecFile('ydotool', ['key', '29:1', '47:1', '47:0', '29:0']);
  }

  if (ok) return { pasted: true, tool };
  return {
    pasted: false,
    tool,
    reason: 'failed',
    hint: 'Copied — press Ctrl+V to paste.',
  };
}
