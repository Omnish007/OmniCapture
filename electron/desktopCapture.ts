/**
 * Full-desktop PNG capture modeled directly on Flameshot's src/utils/screengrabber.cpp:
 * - On Linux, calls org.freedesktop.portal.Screenshot FIRST with:
 *   - parent_window = "wayland:" on Wayland (avoids xdg-desktop-portal-gnome >= 46
 *     rejecting an empty "" handle) or "x11:0x<hex>" on X11 when a native handle is given.
 *   - options = { handle_token, interactive: false } (no modal key).
 *   - Request.Response signal subscribed BEFORE invoking Screenshot (no race).
 *   - 15-second timeout, fail-fast on D-Bus error, and Request.Close() cleanup.
 *   - Immediate unlink of the temporary file:// PNG returned by the portal.
 *   - Logical-coordinate multi-monitor crop matching Flameshot's cropToMonitor().
 * - Distinguishes response 0 (ok), 1 (user cancel), and 2 (portal denial/error).
 * - Falls back to Electron desktopCapturer at full HiDPI resolution if the portal
 *   is unavailable or fails (e.g. X11 WMs without a portal backend).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface DesktopSnapshotResult {
  dataUrl: string;
  width: number;
  height: number;
  source: 'portal' | 'capturer';
}

export type DesktopSnapshotOutcome =
  | DesktopSnapshotResult
  | { cancelled: true }
  | { error: string };

interface MinimalCapturer {
  getSources: (opts: {
    types: Array<'screen' | 'window'>;
    thumbnailSize?: { width: number; height: number };
  }) => Promise<Array<{
    id: string;
    name: string;
    display_id?: string;
    thumbnail?: {
      isEmpty: () => boolean;
      toDataURL: () => string;
      getSize: () => { width: number; height: number };
    };
  }>>;
}

interface MinimalDisplay {
  id: number;
  bounds?: { x: number; y: number; width: number; height: number };
  size: { width: number; height: number };
  scaleFactor: number;
}

interface MinimalScreen {
  getPrimaryDisplay: () => MinimalDisplay;
  getAllDisplays?: () => MinimalDisplay[];
  getDisplayNearestPoint?: (point: { x: number; y: number }) => MinimalDisplay;
  getCursorScreenPoint?: () => { x: number; y: number };
}

interface MinimalNativeImage {
  createFromBuffer?: (buf: Buffer) => {
    isEmpty: () => boolean;
    getSize: () => { width: number; height: number };
    crop: (rect: { x: number; y: number; width: number; height: number }) => {
      toPNG: () => Buffer;
      getSize: () => { width: number; height: number };
    };
  };
}

export interface CaptureDesktopOptions {
  /** Optional X11 native window handle formatted as "x11:0x<hex>" (Flameshot parity). */
  x11WindowHandle?: string;
  /** Optional Electron nativeImage module for Flameshot-style multi-monitor cropping. */
  nativeImage?: MinimalNativeImage;
}

export function formatX11ParentWindow(handle: Buffer | undefined | null): string | undefined {
  if (!handle || handle.length < 4) return undefined;
  const wid = handle.readUInt32LE(0);
  if (wid === 0) return undefined;
  return `x11:0x${wid.toString(16)}`;
}

export function selectPortalParentWindow(
  sessionType: string,
  x11WindowHandle?: string,
): string {
  if (sessionType.toLowerCase() === 'wayland') {
    // Matches Flameshot screengrabber.cpp: xdg-desktop-portal-gnome >= 46 rejects "".
    return 'wayland:';
  }
  return x11WindowHandle || '';
}

export function buildFlameshotPortalPythonScript(parentWindow: string): string {
  const safeParent = JSON.stringify(parentWindow);
  return String.raw`
import json
import uuid
import gi
gi.require_version('Gio', '2.0')
from gi.repository import Gio, GLib

bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
sender = bus.get_unique_name()[1:].replace('.', '_')
token = uuid.uuid4().hex
expected_path = f'/org/freedesktop/portal/desktop/request/{sender}/{token}'
actual_path = expected_path

loop = GLib.MainLoop()
outcome = {'response': -1, 'uri': '', 'status': 'failed'}

def on_signal(_conn, _sender, _path, _iface, _signal, params):
    resp, results = params.unpack()
    outcome['response'] = int(resp)
    if int(resp) == 0:
        outcome['status'] = 'ok'
        if isinstance(results, dict) and 'uri' in results:
            outcome['uri'] = str(results['uri'])
    elif int(resp) == 1:
        outcome['status'] = 'cancelled'
    else:
        outcome['status'] = 'failed'
    loop.quit()

# Subscribe before calling Screenshot to avoid race conditions (Flameshot pattern).
sub_id = bus.signal_subscribe(
    'org.freedesktop.portal.Desktop',
    'org.freedesktop.portal.Request',
    'Response',
    expected_path,
    None,
    Gio.DBusSignalFlags.NONE,
    on_signal,
)

def on_timeout():
    outcome['status'] = 'timeout'
    outcome['error'] = 'The xdg-desktop-portal backend did not respond within 15s'
    loop.quit()
    return False

timeout_id = GLib.timeout_add_seconds(15, on_timeout)
request_sent = False

try:
    options = {
        'handle_token': GLib.Variant('s', token),
        'interactive': GLib.Variant('b', False),
    }
    res = bus.call_sync(
        'org.freedesktop.portal.Desktop',
        '/org/freedesktop/portal/desktop',
        'org.freedesktop.portal.Screenshot',
        'Screenshot',
        GLib.Variant('(sa{sv})', (${safeParent}, options)),
        GLib.VariantType('(o)'),
        Gio.DBusCallFlags.NONE,
        10000,
        None,
    )
    request_sent = True
    actual_path = res.unpack()[0]
    if actual_path != expected_path:
        bus.signal_unsubscribe(sub_id)
        sub_id = bus.signal_subscribe(
            'org.freedesktop.portal.Desktop',
            'org.freedesktop.portal.Request',
            'Response',
            actual_path,
            None,
            Gio.DBusSignalFlags.NONE,
            on_signal,
        )
    loop.run()
except Exception as exc:
    outcome['status'] = 'unavailable'
    outcome['error'] = str(exc)
finally:
    GLib.source_remove(timeout_id)
    bus.signal_unsubscribe(sub_id)
    if request_sent:
        try:
            bus.call_sync(
                'org.freedesktop.portal.Desktop',
                actual_path,
                'org.freedesktop.portal.Request',
                'Close',
                None,
                None,
                Gio.DBusCallFlags.NONE,
                1000,
                None,
            )
        except Exception:
            pass

print(json.dumps(outcome))
`;
}

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }
  return { width: 0, height: 0 };
}

function shouldCleanupPortalFile(filePath: string, startedAtMs: number): boolean {
  try {
    const resolved = path.resolve(filePath);
    const home = os.homedir();
    const tmp = os.tmpdir();
    const inTemp = resolved.startsWith(tmp + path.sep) || resolved.startsWith('/tmp/');
    const inPictures = resolved.startsWith(path.join(home, 'Pictures') + path.sep);
    if (!inTemp && !inPictures) return false;
    const base = path.basename(resolved);
    if (inPictures && !/^Screenshot/i.test(base)) return false;
    const stat = fs.statSync(resolved);
    return stat.mtimeMs >= startedAtMs - 5000;
  } catch {
    return false;
  }
}

function cropPortalBufferToActiveMonitor(
  buf: Buffer,
  dims: { width: number; height: number },
  screenMod: MinimalScreen | undefined,
  nativeImage: MinimalNativeImage | undefined,
): { buffer: Buffer; width: number; height: number } {
  const displays = screenMod?.getAllDisplays?.() ?? [];
  if (displays.length <= 1 || !nativeImage?.createFromBuffer || dims.width <= 0 || dims.height <= 0) {
    return { buffer: buf, width: dims.width, height: dims.height };
  }

  const target =
    screenMod?.getDisplayNearestPoint && screenMod?.getCursorScreenPoint
      ? screenMod.getDisplayNearestPoint(screenMod.getCursorScreenPoint())
      : screenMod?.getPrimaryDisplay();
  if (!target?.bounds) {
    return { buffer: buf, width: dims.width, height: dims.height };
  }

  // Compute virtual desktop logical bounds matching Flameshot's cropToMonitor()
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const d of displays) {
    const b = d.bounds ?? { x: 0, y: 0, width: d.size.width, height: d.size.height };
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  const totalW = maxX - minX;
  const totalH = maxY - minY;
  if (totalW <= 0 || totalH <= 0) {
    return { buffer: buf, width: dims.width, height: dims.height };
  }

  const scaleX = dims.width / totalW;
  const scaleY = dims.height / totalH;
  const x = Math.max(0, Math.round((target.bounds.x - minX) * scaleX));
  const y = Math.max(0, Math.round((target.bounds.y - minY) * scaleY));
  const width = Math.min(dims.width - x, Math.round(target.bounds.width * scaleX));
  const height = Math.min(dims.height - y, Math.round(target.bounds.height * scaleY));
  if (width <= 0 || height <= 0 || (width === dims.width && height === dims.height)) {
    return { buffer: buf, width: dims.width, height: dims.height };
  }

  try {
    const img = nativeImage.createFromBuffer(buf);
    if (img.isEmpty()) return { buffer: buf, width: dims.width, height: dims.height };
    const cropped = img.crop({ x, y, width, height });
    const size = cropped.getSize();
    return {
      buffer: cropped.toPNG(),
      width: size.width || width,
      height: size.height || height,
    };
  } catch {
    return { buffer: buf, width: dims.width, height: dims.height };
  }
}

async function captureViaFlameshotPortal(
  sessionType: string,
  screenMod: MinimalScreen | undefined,
  options?: CaptureDesktopOptions,
): Promise<DesktopSnapshotOutcome> {
  const startedAt = Date.now();
  const parentWindow = selectPortalParentWindow(sessionType, options?.x11WindowHandle);
  const pyScript = buildFlameshotPortalPythonScript(parentWindow);

  try {
    const { stdout } = await execFileAsync('python3', ['-c', pyScript], { timeout: 20000 });
    const parsed = JSON.parse(stdout.trim()) as {
      status?: 'ok' | 'cancelled' | 'failed' | 'timeout' | 'unavailable';
      response?: number;
      uri?: string;
      error?: string;
    };

    if (parsed.status === 'cancelled' || parsed.response === 1) {
      return { cancelled: true };
    }
    if (parsed.status !== 'ok' || !parsed.uri) {
      return {
        error: parsed.error || `Portal screenshot failed (status=${String(parsed.status)}, response=${String(parsed.response)}).`,
      };
    }

    const uriUrl = new URL(parsed.uri);
    if (uriUrl.protocol !== 'file:') {
      return { error: 'Screenshot portal returned a non-file URI.' };
    }
    const filePath = decodeURIComponent(uriUrl.pathname);
    if (!fs.existsSync(filePath)) {
      return { error: 'Screenshot file returned by portal does not exist.' };
    }

    const rawBuf = fs.readFileSync(filePath);
    if (shouldCleanupPortalFile(filePath, startedAt)) {
      try { fs.unlinkSync(filePath); } catch { /* Best-effort temp cleanup */ }
    }

    const dims = readPngDimensions(rawBuf);
    const cropped = cropPortalBufferToActiveMonitor(rawBuf, dims, screenMod, options?.nativeImage);
    return {
      dataUrl: `data:image/png;base64,${cropped.buffer.toString('base64')}`,
      width: cropped.width || 1440,
      height: cropped.height || 900,
      source: 'portal',
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function captureDesktopPng(
  desktopCapturer: MinimalCapturer | undefined,
  screenMod: MinimalScreen | undefined,
  options?: CaptureDesktopOptions,
): Promise<DesktopSnapshotOutcome> {
  const sessionType = (process.env.XDG_SESSION_TYPE || '').toLowerCase();
  let portalError: string | null = null;

  // 1. Primary path (matches Flameshot unixScreenshot): FreeDesktop Screenshot portal.
  if (process.platform === 'linux' && process.env.DBUS_SESSION_BUS_ADDRESS) {
    const portalRes = await captureViaFlameshotPortal(sessionType, screenMod, options);
    if ('dataUrl' in portalRes || 'cancelled' in portalRes) return portalRes;
    portalError = portalRes.error;
  }

  // 2. Fallback path: Electron desktopCapturer at full HiDPI resolution.
  if (desktopCapturer) {
    const display =
      screenMod?.getDisplayNearestPoint && screenMod?.getCursorScreenPoint
        ? screenMod.getDisplayNearestPoint(screenMod.getCursorScreenPoint())
        : screenMod?.getPrimaryDisplay();

    const scale = display?.scaleFactor || 1;
    const thumbW = Math.max(1, Math.round((display?.size.width || 1440) * scale));
    const thumbH = Math.max(1, Math.round((display?.size.height || 900) * scale));

    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: thumbW, height: thumbH },
      });
      const targetDisplayId = display ? String(display.id) : '';
      const chosen =
        (targetDisplayId ? sources.find((s) => s.display_id === targetDisplayId) : undefined) ??
        sources.find((s) => s.id.startsWith('screen:')) ??
        sources[0];

      const thumb = chosen?.thumbnail;
      if (thumb && !thumb.isEmpty()) {
        const size = thumb.getSize();
        return {
          dataUrl: thumb.toDataURL(),
          width: size.width || thumbW,
          height: size.height || thumbH,
          source: 'capturer',
        };
      }
      const capErr = sources.length === 0
        ? 'No display sources returned by desktopCapturer.'
        : 'Captured screen image was empty.';
      return { error: portalError ? `${portalError}; fallback: ${capErr}` : capErr };
    } catch (err) {
      const capErr = err instanceof Error ? err.message : String(err);
      return { error: portalError ? `${portalError}; fallback: ${capErr}` : capErr };
    }
  }

  return { error: portalError ?? 'No desktop capture backend available on this system.' };
}
