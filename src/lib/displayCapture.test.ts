import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDisplayError, formatDisplayCaptureFallbackMessage } from './displayCapture';
import { configureDisplayCapturePermissions, parseCliCommand, shouldOpenMainOnLaunch } from '../../electron/main';
import {
  buildFlameshotPortalPythonScript,
  captureDesktopPng,
  formatX11ParentWindow,
  selectPortalParentWindow,
} from '../../electron/desktopCapture';

test('classifyDisplayError distinguishes unsupported, timeout, blocked, cancelled, and unknown errors', () => {
  assert.equal(classifyDisplayError({ name: 'NotSupportedError', message: 'Not supported' }).reason, 'unsupported');
  assert.equal(classifyDisplayError({ name: 'TimeoutError', message: 'Timed out' }).reason, 'timeout');
  assert.equal(classifyDisplayError({ name: 'NotReadableError', message: 'Busy' }).reason, 'blocked');
  assert.equal(classifyDisplayError({ name: 'AbortError', message: 'Cancelled' }).reason, 'cancelled');
  assert.equal(classifyDisplayError({ name: 'Error', message: 'Disallowed by permissions policy' }).reason, 'policy');
  assert.equal(classifyDisplayError({ name: 'WeirdError', message: 'Boom' }).reason, 'error');
});

test('formatDisplayCaptureFallbackMessage surfaces error details without misleading cancel message', () => {
  const unsupported = formatDisplayCaptureFallbackMessage('unsupported', 'Not supported');
  assert.match(unsupported, /not supported/i);
  assert.match(unsupported, /Not supported/);

  const timeout = formatDisplayCaptureFallbackMessage('timeout', 'Timed out waiting for first screen frame.');
  assert.match(timeout, /Timed out/);

  const err = formatDisplayCaptureFallbackMessage('error', 'Portal disconnected');
  assert.match(err, /Portal disconnected/);
  assert.doesNotMatch(err, /cancelled/i);
});

test('configureDisplayCapturePermissions enforces origin checks and maps desktopCapturer sources', async () => {
  let checkHandler: ((wc: { getURL?: () => string } | null, perm: string, origin: string, details?: { requestingUrl?: string }) => boolean) | null = null;
  let reqHandler: ((wc: { getURL?: () => string } | null, perm: string, cb: (ok: boolean) => void, details?: { requestingUrl?: string }) => void) | null = null;
  let displayHandler: ((req: { securityOrigin?: string; videoRequested?: boolean; audioRequested?: boolean }, cb: (s: { video?: unknown; audio?: 'loopback' | 'loopbackWithMute' } | null) => void) => void) | null = null;

  const mockSession = {
    setPermissionCheckHandler: (fn: typeof checkHandler) => { checkHandler = fn; },
    setPermissionRequestHandler: (fn: typeof reqHandler) => { reqHandler = fn; },
    setDisplayMediaRequestHandler: (fn: typeof displayHandler) => { displayHandler = fn; },
  };

  let nextSources: Array<{ id: string; name: string }> = [
    { id: 'window:10:0', name: 'Editor' },
    { id: 'screen:1:0', name: 'Primary Display' },
  ];
  let shouldThrow = false;

  const mockCapturer = {
    getSources: async () => {
      if (shouldThrow) throw new Error('portal denied');
      return nextSources;
    },
  };

  configureDisplayCapturePermissions(mockSession, mockCapturer, 'http://127.0.0.1:41234');

  // Trailing slash in securityOrigin / requestingOrigin must be accepted
  assert.equal(checkHandler!(null, 'display-capture', 'http://127.0.0.1:41234/'), true);
  assert.equal(checkHandler!(null, 'display-capture', 'https://evil.example/'), false);
  assert.equal(checkHandler!(null, 'geolocation', 'http://127.0.0.1:41234/'), false);

  const allowedReq = await new Promise<boolean>((resolve) =>
    reqHandler!(null, 'media', resolve, { requestingUrl: 'http://127.0.0.1:41234/app' }),
  );
  assert.equal(allowedReq, true);

  const deniedReq = await new Promise<boolean>((resolve) =>
    reqHandler!(null, 'media', resolve, { requestingUrl: 'https://evil.example/' }),
  );
  assert.equal(deniedReq, false);

  // Selects screen source over window source
  const granted = await new Promise<{ video?: unknown; audio?: string } | null>((resolve) =>
    displayHandler!({ securityOrigin: 'http://127.0.0.1:41234/', videoRequested: true, audioRequested: false }, resolve),
  );
  assert.deepEqual(granted, { video: { id: 'screen:1:0', name: 'Primary Display' } });

  // Rejects foreign origin
  const foreign = await new Promise<{ video?: unknown } | null>((resolve) =>
    displayHandler!({ securityOrigin: 'https://evil.example/', videoRequested: true }, resolve),
  );
  assert.equal(foreign, null);

  // Rejects when videoRequested is false
  const noVideo = await new Promise<{ video?: unknown } | null>((resolve) =>
    displayHandler!({ securityOrigin: 'http://127.0.0.1:41234/', videoRequested: false }, resolve),
  );
  assert.equal(noVideo, null);

  // Rejects cleanly when portal returns empty list or throws
  nextSources = [];
  const empty = await new Promise<{ video?: unknown } | null>((resolve) =>
    displayHandler!({ securityOrigin: 'http://127.0.0.1:41234/', videoRequested: true }, resolve),
  );
  assert.equal(empty, null);

  shouldThrow = true;
  const failed = await new Promise<{ video?: unknown } | null>((resolve) =>
    displayHandler!({ securityOrigin: 'http://127.0.0.1:41234/', videoRequested: true }, resolve),
  );
  assert.equal(failed, null);
});

test('parseCliCommand and shouldOpenMainOnLaunch keep main window closed for global actions', () => {
  assert.equal(parseCliCommand(['omnicapture-studio', '--capture-region']), 'capture-region');
  assert.equal(shouldOpenMainOnLaunch(['omnicapture-studio', '--capture-region']), false);

  assert.equal(parseCliCommand(['omnicapture-studio', '--capture-fullscreen']), 'capture-fullscreen');
  assert.equal(shouldOpenMainOnLaunch(['omnicapture-studio', '--capture-fullscreen']), false);

  assert.equal(parseCliCommand(['omnicapture-studio', '--capture-last']), 'capture-last');
  assert.equal(shouldOpenMainOnLaunch(['omnicapture-studio', '--capture-last']), false);

  assert.equal(parseCliCommand(['omnicapture-studio', '--recording']), 'open-recorder');
  assert.equal(shouldOpenMainOnLaunch(['omnicapture-studio', '--recording']), false);

  assert.equal(parseCliCommand(['omnicapture-studio', '--clipboard']), 'clipboard-popover');
  assert.equal(shouldOpenMainOnLaunch(['omnicapture-studio', '--clipboard']), false);

  assert.equal(parseCliCommand(['omnicapture-studio', '--tray']), 'background');
  assert.equal(shouldOpenMainOnLaunch(['omnicapture-studio', '--tray']), false);

  assert.equal(parseCliCommand(['omnicapture-studio']), null);
  assert.equal(shouldOpenMainOnLaunch(['omnicapture-studio']), true);
});

test('selectPortalParentWindow and formatX11ParentWindow match Flameshot portal contract', () => {
  assert.equal(selectPortalParentWindow('wayland'), 'wayland:');
  assert.equal(selectPortalParentWindow('WAYLAND', 'x11:0x1234'), 'wayland:');
  assert.equal(selectPortalParentWindow('x11', 'x11:0x1a2b'), 'x11:0x1a2b');
  assert.equal(selectPortalParentWindow('x11'), '');

  const buf = Buffer.alloc(8);
  buf.writeUInt32LE(0x2a00042, 0);
  assert.equal(formatX11ParentWindow(buf), 'x11:0x2a00042');
  assert.equal(formatX11ParentWindow(Buffer.alloc(4)), undefined);

  const script = buildFlameshotPortalPythonScript('wayland:');
  assert.match(script, /"wayland:"/);
  assert.match(script, /'interactive': GLib\.Variant\('b', False\)/);
  assert.doesNotMatch(script, /'modal':/);
  assert.match(script, /'Close'/);
});

test('captureDesktopPng falls back to desktopCapturer when DBus portal is unavailable', async () => {
  const prevDbus = process.env.DBUS_SESSION_BUS_ADDRESS;
  const prevSession = process.env.XDG_SESSION_TYPE;
  delete process.env.DBUS_SESSION_BUS_ADDRESS;
  process.env.XDG_SESSION_TYPE = 'x11';
  try {
    const res = await captureDesktopPng(
      {
        getSources: async () => [
          {
            id: 'screen:1:0',
            name: 'Primary',
            display_id: '10',
            thumbnail: {
              isEmpty: () => false,
              toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
              getSize: () => ({ width: 1920, height: 1080 }),
            },
          },
        ],
      },
      {
        getPrimaryDisplay: () => ({ id: 10, size: { width: 1536, height: 864 }, scaleFactor: 1.25 }),
      },
    );
    assert.deepEqual(res, {
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      width: 1920,
      height: 1080,
      source: 'capturer',
    });

    const empty = await captureDesktopPng(
      {
        getSources: async () => [],
      },
      {
        getPrimaryDisplay: () => ({ id: 10, size: { width: 1280, height: 720 }, scaleFactor: 1 }),
      },
    );
    assert.equal('error' in empty, true);
  } finally {
    if (prevDbus === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS;
    else process.env.DBUS_SESSION_BUS_ADDRESS = prevDbus;
    if (prevSession === undefined) delete process.env.XDG_SESSION_TYPE;
    else process.env.XDG_SESSION_TYPE = prevSession;
  }
});
