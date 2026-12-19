/**
 * Electron Main Process Entrypoint for Ubuntu / Linux (.deb).
 * Provides Flameshot/Loom-style system-wide operation:
 * - Main Studio window stays hidden for tray, global shortcut, and CLI capture/record actions.
 * - Fullscreen frameless capture overlay window on the real unobstructed desktop snapshot.
 * - Frameless transparent always-on-top floating recorder pill window.
 * - Standalone frameless always-on-top pinned screenshot & quick clipboard popover windows.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { detectLinuxCapabilities } from './linuxPortals';
import { captureDesktopPng, formatX11ParentWindow } from './desktopCapture';
import { ClipboardMonitorDaemon, type RecentTrayClip } from './clipboardMonitor';
import { discoverLinuxAudioDevices, LinuxSystemAudioRecorder } from './linuxAudio';
import { GlobalInputMonitor } from './inputMonitor';
import { setAutoPasteTokenPath, shutdownAutoPasteHelper, triggerSystemPaste } from './autoPaste';
import { startBackendServer, type RunningBackendServer } from '../src/server/app';
import { parseBase64DataUrl, resolveSafeDataPath } from '../src/server/storage';
import { formatShortcutFromEvent, normalizeAcceleratorToUi } from '../src/shared/shortcuts';

function resolveBaseDir(): string {
  if (typeof __dirname !== 'undefined') return __dirname;
  try {
    return path.dirname(new URL(import.meta.url).pathname);
  } catch {
    return process.cwd();
  }
}

function resolvePreloadPath(): string {
  const baseDir = resolveBaseDir();
  const cjs = path.join(baseDir, 'preload.cjs');
  if (fs.existsSync(cjs)) return cjs;
  return path.join(baseDir, 'preload.js');
}

function resolveAppIconPath(): string {
  const baseDir = resolveBaseDir();
  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  const iconDirs = [
    path.join(baseDir, '..', 'packaging', 'icons'),
    path.resolve(process.cwd(), 'packaging', 'icons'),
    ...(typeof resourcesPath === 'string'
      ? [
          path.join(resourcesPath, 'packaging', 'icons'),
          path.join(resourcesPath, 'app.asar', 'packaging', 'icons'),
        ]
      : []),
  ];
  for (const dir of iconDirs) {
    for (const file of ['256x256.png', 'icon.png', 'omnicapture.svg']) {
      const candidate = path.join(dir, file);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return path.join(baseDir, '..', 'packaging', 'icons', 'omnicapture.svg');
}

function resolveDistDir(appPath?: string): string {
  const baseDir = resolveBaseDir();
  const candidates = [
    appPath ? path.join(appPath, 'dist') : null,
    path.join(baseDir, '..', 'dist'),
    path.resolve(process.cwd(), 'dist'),
  ].filter((p): p is string => Boolean(p));
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) return candidate;
  }
  return candidates[0] ?? path.resolve(process.cwd(), 'dist');
}

export function parseCliDelayMs(argv: string[]): number {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--delay' && i + 1 < argv.length) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n > 0) return Math.min(60_000, Math.round(n));
    } else if (arg.startsWith('--delay=')) {
      const n = Number(arg.slice('--delay='.length));
      if (Number.isFinite(n) && n > 0) return Math.min(60_000, Math.round(n));
    }
  }
  return 0;
}

export function parseCliCommand(argv: string[]): string | null {
  if (argv.includes('--capture-region')) return 'capture-region';
  if (argv.includes('--capture-fullscreen')) return 'capture-fullscreen';
  if (argv.includes('--capture-last')) return 'capture-last';
  if (argv.includes('--recording')) return 'open-recorder';
  if (argv.includes('--clipboard')) return 'clipboard-popover';
  if (argv.includes('--tray') || argv.includes('--background')) return 'background';
  return null;
}

export function shouldOpenMainOnLaunch(argv: string[]): boolean {
  return parseCliCommand(argv) === null;
}

export function clampClipboardWindowSize(
  size: { width?: unknown; height?: unknown } | null | undefined,
  workArea: { width: number; height: number },
): { width: number; height: number } {
  const maxW = Math.max(320, workArea.width - 24);
  const maxH = Math.max(320, workArea.height - 24);
  const rawW = Number(size?.width ?? 420);
  const rawH = Number(size?.height ?? 540);
  const width = Math.max(320, Math.min(maxW, Math.round(Number.isFinite(rawW) ? rawW : 420)));
  const height = Math.max(320, Math.min(maxH, Math.round(Number.isFinite(rawH) ? rawH : 540)));
  return { width, height };
}

export function serializeHotkeysSignature(hotkeys: Record<string, string>): string {
  return Object.entries(hotkeys)
    .map(([id, accel]) => `${id}=${accel.trim().toLowerCase()}`)
    .sort()
    .join('|');
}

export function mergeRecordingHotkeys(
  baseHotkeys: Record<string, string>,
  active: boolean,
): Record<string, string> {
  if (!active) return { ...baseHotkeys };
  const merged = { ...baseHotkeys };
  const used = new Set(Object.values(merged).map((v) => v.trim().toLowerCase()).filter(Boolean));
  const candidates: Array<[string, string]> = [
    ['recording-toggle-zoom', 'CommandOrControl+Alt+Z'],
    ['recording-toggle-draw', 'CommandOrControl+Alt+Y'],
    ['recording-toggle-spotlight', 'CommandOrControl+Alt+S'],
    ['recording-add-chapter', 'CommandOrControl+Alt+M'],
    ['recording-toggle-mic', 'CommandOrControl+Alt+N'],
  ];
  for (const [id, accel] of candidates) {
    if (Object.prototype.hasOwnProperty.call(merged, id)) continue;
    if (!used.has(accel.toLowerCase())) {
      merged[id] = accel;
      used.add(accel.toLowerCase());
    }
  }
  return merged;
}

export function buildLiveRecordingTrayItems(params: {
  status: string;
  recorderHidden: boolean;
  micMuted?: boolean;
  onAction: (id: string) => void;
}): Array<Record<string, unknown>> {
  const { status, recorderHidden, micMuted = false, onAction } = params;
  const isPaused = status === 'paused';
  return [
    {
      label: recorderHidden ? 'Show Recorder Bar' : 'Hide Recorder Bar',
      click: () => onAction(recorderHidden ? 'recording-show' : 'recording-hide'),
    },
    {
      label: micMuted ? 'Unmute Mic (Ctrl+Alt+N)' : 'Mute Mic (Ctrl+Alt+N)',
      click: () => onAction('recording-toggle-mic'),
    },
    {
      label: isPaused ? 'Resume Recording' : 'Pause Recording',
      click: () => onAction('recording-pause-resume'),
    },
    {
      label: 'Finish & Save Recording',
      click: () => onAction('recording-stop'),
    },
    {
      label: 'Stop & Discard',
      click: () => onAction('recording-discard'),
    },
  ];
}

export const ELECTRON_SECURITY_DEFAULTS = {
  webPreferences: {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    preload: resolvePreloadPath(),
  },
};

export interface TrayTemplateSpec {
  id: string;
  label: string;
  accelerator?: string;
}

export const TRAY_MENU_ACTIONS: TrayTemplateSpec[] = [
  { id: 'capture-region', label: 'Take Screenshot (Region)', accelerator: 'CommandOrControl+Alt+X' },
  { id: 'capture-fullscreen', label: 'Capture Full Desktop', accelerator: 'CommandOrControl+Alt+F' },
  { id: 'capture-last', label: 'Capture Last Region', accelerator: 'CommandOrControl+Alt+E' },
  { id: 'open-recorder', label: 'Record Screen (Floating Bar)', accelerator: 'CommandOrControl+Alt+R' },
  { id: 'clipboard-popover', label: 'Quick Clipboard History', accelerator: 'CommandOrControl+Alt+H' },
  { id: 'open-window', label: 'Open OmniCapture Studio' },
  { id: 'quit-app', label: 'Quit OmniCapture Studio' },
];

export async function bootstrapDesktopDiagnostics() {
  const caps = await detectLinuxCapabilities();
  return {
    singleInstance: true,
    trayFallbackActive: !caps.appIndicatorLikely,
    capabilities: caps,
  };
}

interface ElectronBrowserWindowLike {
  loadURL: (url: string) => Promise<void>;
  show: () => void;
  showInactive?: () => void;
  focus: () => void;
  hide: () => void;
  close?: () => void;
  isMinimized: () => boolean;
  isVisible?: () => boolean;
  isDestroyed?: () => boolean;
  getNativeWindowHandle?: () => Buffer;
  restore: () => void;
  getBounds?: () => { x: number; y: number; width: number; height: number };
  setBounds?: (bounds: { x: number; y: number; width: number; height: number }) => void;
  setSize?: (width: number, height: number) => void;
  setContentSize?: (width: number, height: number) => void;
  setPosition?: (x: number, y: number) => void;
  setAlwaysOnTop?: (flag: boolean, level?: string) => void;
  setVisibleOnAllWorkspaces?: (visible: boolean, opts?: { visibleOnFullScreen?: boolean }) => void;
  setIgnoreMouseEvents?: (ignore: boolean, opts?: { forward?: boolean }) => void;
  setMenuBarVisibility?: (visible: boolean) => void;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  once?: (event: string, listener: (...args: unknown[]) => void) => void;
  webContents: {
    send: (channel: string, payload?: unknown) => void;
    once: (event: string, listener: () => void) => void;
    on?: (event: string, listener: (...args: unknown[]) => void) => void;
  };
}

interface ElectronSessionLike {
  setPermissionCheckHandler?: (
    handler: (
      webContents: { getURL?: () => string } | null,
      permission: string,
      requestingOrigin: string,
      details?: { requestingUrl?: string },
    ) => boolean,
  ) => void;
  setPermissionRequestHandler?: (
    handler: (
      webContents: { getURL?: () => string } | null,
      permission: string,
      callback: (permissionGranted: boolean) => void,
      details?: { requestingUrl?: string },
    ) => void,
  ) => void;
  setDisplayMediaRequestHandler?: (
    handler: (
      request: {
        securityOrigin?: string;
        videoRequested?: boolean;
        audioRequested?: boolean;
      },
      callback: (streams: { video?: unknown; audio?: 'loopback' | 'loopbackWithMute' } | null) => void,
    ) => void,
  ) => void;
}

interface ElectronDesktopCapturerLike {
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

interface ElectronScreenLike {
  getPrimaryDisplay: () => {
    id: number;
    bounds: { x: number; y: number; width: number; height: number };
    workArea: { x: number; y: number; width: number; height: number };
    size: { width: number; height: number };
    scaleFactor: number;
  };
  getAllDisplays?: () => Array<{
    id: number;
    bounds: { x: number; y: number; width: number; height: number };
    workArea: { x: number; y: number; width: number; height: number };
    size: { width: number; height: number };
    scaleFactor: number;
  }>;
  getDisplayNearestPoint?: (point: { x: number; y: number }) => {
    id: number;
    bounds: { x: number; y: number; width: number; height: number };
    workArea: { x: number; y: number; width: number; height: number };
    size: { width: number; height: number };
    scaleFactor: number;
  };
  getCursorScreenPoint?: () => { x: number; y: number };
}

interface MinimalElectronModule {
  app?: {
    requestSingleInstanceLock: () => boolean;
    quit: () => void;
    whenReady: () => Promise<void>;
    getPath: (name: string) => string;
    getAppPath?: () => string;
    setName?: (name: string) => void;
    setDesktopName?: (desktopName: string) => void;
    commandLine?: {
      getSwitchValue: (name: string) => string;
      appendSwitch: (name: string, value?: string) => void;
    };
    on: (event: string, listener: (...args: unknown[]) => void) => void;
  };
  session?: {
    defaultSession?: ElectronSessionLike;
  };
  desktopCapturer?: ElectronDesktopCapturerLike;
  screen?: ElectronScreenLike;
  clipboard?: {
    writeImage?: (img: unknown) => void;
    writeText: (text: string) => void | Promise<void>;
    write?: (data: unknown[]) => Promise<void>;
    read?: () => Promise<Array<{ types: readonly string[]; getType: (type: string) => Promise<unknown> }>>;
    readText: () => string | Promise<string>;
    readHTML?: () => string;
    readImage?: () => {
      isEmpty: () => boolean;
      toPNG: () => Buffer;
      getSize: () => { width: number; height: number };
    };
    availableFormats?: () => string[];
    readBuffer?: (format: string) => Buffer;
  };
  ClipboardItem?: new (items: Record<string, string | Blob | Promise<Blob | string>>) => unknown;
  nativeImage?: {
    createFromDataURL: (dataUrl: string) => unknown;
    createFromBuffer?: (buf: Buffer) => {
      isEmpty: () => boolean;
      getSize: () => { width: number; height: number };
      crop: (rect: { x: number; y: number; width: number; height: number }) => {
        toPNG: () => Buffer;
        getSize: () => { width: number; height: number };
      };
    };
  };
  Notification?: {
    isSupported: () => boolean;
    new (opts: { title: string; body: string; icon?: string }): { show: () => void };
  };
  BrowserWindow?: {
    new (opts: Record<string, unknown>): ElectronBrowserWindowLike;
    fromWebContents?: (wc: unknown) => ElectronBrowserWindowLike | null;
  };
  Tray?: new (iconPath: string) => {
    setToolTip: (tip: string) => void;
    setContextMenu: (menu: unknown) => void;
    on: (event: string, listener: () => void) => void;
  };
  Menu?: {
    buildFromTemplate: (items: Array<Record<string, unknown>>) => unknown;
  };
  globalShortcut?: {
    register: (accelerator: string, cb: () => void) => boolean;
    unregisterAll: () => void;
  };
  ipcMain?: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => void;
  };
  shell?: {
    showItemInFolder: (fullPath: string) => void;
  };
}

const ALLOWED_LOCAL_PERMISSIONS = new Set([
  'display-capture',
  'media',
  'clipboard-read',
  'clipboard-sanitized-write',
  'notifications',
]);

function matchesAppOrigin(rawOrigin: string | undefined | null, appOrigin: string): boolean {
  if (!rawOrigin || !appOrigin) return false;
  try {
    return new URL(rawOrigin).origin === appOrigin;
  } catch {
    return false;
  }
}

export function configureDisplayCapturePermissions(
  targetSession: ElectronSessionLike | undefined,
  desktopCapturer: ElectronDesktopCapturerLike | undefined,
  appUrl: string,
): void {
  if (!targetSession) return;
  let appOrigin = '';
  try {
    appOrigin = new URL(appUrl).origin;
  } catch {
    return;
  }

  targetSession.setPermissionCheckHandler?.((webContents, permission, requestingOrigin, details) => {
    if (!ALLOWED_LOCAL_PERMISSIONS.has(permission)) return false;
    return matchesAppOrigin(requestingOrigin || details?.requestingUrl || webContents?.getURL?.(), appOrigin);
  });

  targetSession.setPermissionRequestHandler?.((webContents, permission, callback, details) => {
    if (!ALLOWED_LOCAL_PERMISSIONS.has(permission)) {
      callback(false);
      return;
    }
    callback(matchesAppOrigin(details?.requestingUrl || webContents?.getURL?.(), appOrigin));
  });

  if (!desktopCapturer) return;
  targetSession.setDisplayMediaRequestHandler?.((request, callback) => {
    let replied = false;
    const reply = (streams: { video?: unknown; audio?: 'loopback' | 'loopbackWithMute' } | null) => {
      if (replied) return;
      replied = true;
      callback(streams);
    };

    if (!request.videoRequested || !matchesAppOrigin(request.securityOrigin, appOrigin)) {
      reply(null);
      return;
    }

    void desktopCapturer
      .getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        const chosen = sources.find((s) => s.id.startsWith('screen:')) ?? sources[0];
        if (!chosen) {
          reply(null);
          return;
        }
        if (process.platform === 'win32' && request.audioRequested) {
          reply({ video: chosen, audio: 'loopback' });
          return;
        }
        reply({ video: chosen });
      })
      .catch((err) => {
        console.warn('Display media capture cancelled or failed:', err instanceof Error ? err.message : err);
        reply(null);
      });
  });
}

function loadElectronModule(): MinimalElectronModule | null {
  try {
    if (typeof require === 'function') {
      return require('electron') as MinimalElectronModule;
    }
    const req = createRequire(import.meta.url);
    return req('electron') as MinimalElectronModule;
  } catch {
    return null;
  }
}

export async function startElectronShell(explicitUrl = process.env.APP_URL): Promise<void> {
  const electron = loadElectronModule();
  if (!electron?.app || !electron.BrowserWindow) return;

  const {
    app,
    BrowserWindow,
    Tray,
    Menu,
    globalShortcut,
    ipcMain,
    shell,
    session,
    desktopCapturer,
    screen,
    clipboard,
    ClipboardItem,
    nativeImage,
    Notification,
  } = electron;

  app.setName?.('OmniCapture Studio');
  app.setDesktopName?.('omnicapture-studio.desktop');

  if (process.platform === 'linux' && app.commandLine) {
    const existing = app.commandLine.getSwitchValue('enable-features');
    const parts = existing ? existing.split(',').map((s) => s.trim()).filter(Boolean) : [];
    if (!parts.includes('WebRTCPipeWireCapturer')) {
      parts.push('WebRTCPipeWireCapturer');
      app.commandLine.appendSwitch('enable-features', parts.join(','));
    }
    app.commandLine.appendSwitch('enable-transparent-visuals');
  }

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  await app.whenReady();

  let targetUrl = explicitUrl;
  let backend: RunningBackendServer | null = null;
  if (!targetUrl) {
    const userDataDir = app.getPath('userData');
    const dataDir = process.env.OMNICAPTURE_DATA_DIR || path.join(userDataDir, 'data');
    process.env.OMNICAPTURE_DATA_DIR = dataDir;
    backend = await startBackendServer({
      port: Number(process.env.PORT || 0),
      host: '127.0.0.1',
      isProd: true,
      distDir: resolveDistDir(app.getAppPath?.()),
      dataDir,
    });
    targetUrl = backend.url;
  }

  configureDisplayCapturePermissions(session?.defaultSession, desktopCapturer, targetUrl);
  const iconPath = resolveAppIconPath();

  let mainWindow: ElectronBrowserWindowLike | null = null;
  let captureWindow: ElectronBrowserWindowLike | null = null;
  let recorderWindow: ElectronBrowserWindowLike | null = null;
  let clipboardWindow: ElectronBrowserWindowLike | null = null;
  let effectsWindow: ElectronBrowserWindowLike | null = null;
  let clipboardKeepOpen = false;
  let isQuitting = false;
  let trayCreated = false;
  let capturingInProgress = false;

  const sessionType = (process.env.XDG_SESSION_TYPE || '').toLowerCase();
  const isWaylandSession = sessionType === 'wayland';
  const isX11Session = sessionType === 'x11';
  type EffectsMode =
    | 'off'
    | 'pen'
    | 'highlighter'
    | 'arrow'
    | 'rect'
    | 'ellipse'
    | 'line'
    | 'spotlight'
    | 'zoom-target';
  let effectsMode: EffectsMode = 'off';
  let effectsInteractive = false;
  let recordingZoomActive = false;
  let zoomOverlayState: { active: boolean; scale: number; nx: number; ny: number; expiresAtMs?: number | null } = {
    active: false,
    scale: 1.65,
    nx: 0.5,
    ny: 0.5,
    expiresAtMs: null,
  };
  let recordingHotkeysActive = false;
  let recordingOwnerSenderId: number | null = null;
  let shortcutRecordingActive = false;
  let recorderHidden = false;
  let micMutedState = false;
  let ripplesEnabled = true;
  let keysEnabled = true;
  let cursorPollTimer: NodeJS.Timeout | null = null;
  let baseHotkeysMap: Record<string, string> = {};

  const pendingSnapshots = new Map<string, { dataUrl: string; width: number; height: number }>();
  const pinPayloads = new Map<string, { id: string; title: string; dataUrl: string; width: number; height: number }>();
  let pendingRegionPickerResolve: ((region: { x: number; y: number; width: number; height: number; displayWidth: number; displayHeight: number } | null) => void) | null = null;
  let activeRecordingState: { status: string; elapsedMs: number } = { status: 'idle', elapsedMs: 0 };
  const picturesDir = path.join(os.homedir(), 'Pictures', 'OmniCapture');
  const resolvedDataDir = backend?.dataDir || process.env.OMNICAPTURE_DATA_DIR || path.join(app.getPath('userData'), 'data');
  const clipboardStatePath = path.join(app.getPath('userData'), 'clipboard-window-state.json');
  setAutoPasteTokenPath(path.join(app.getPath('userData'), 'remote-desktop-token.txt'));

  const loadClipboardWindowSize = (workArea: { width: number; height: number }) => {
    try {
      if (fs.existsSync(clipboardStatePath)) {
        const parsed = JSON.parse(fs.readFileSync(clipboardStatePath, 'utf8')) as { width?: number; height?: number };
        return clampClipboardWindowSize(parsed, workArea);
      }
    } catch {
      // fall back to default size
    }
    return clampClipboardWindowSize(null, workArea);
  };

  const saveClipboardWindowSize = (width: number, height: number) => {
    try {
      const wa = getCursorDisplay()?.workArea ?? { width: 1440, height: 900 };
      const clamped = clampClipboardWindowSize({ width, height }, wa);
      fs.writeFileSync(clipboardStatePath, JSON.stringify(clamped), 'utf8');
    } catch {
      // ignore disk write errors
    }
  };

  const showOsNotification = (title: string, body: string) => {
    try {
      if (Notification?.isSupported()) {
        new Notification({ title, body, icon: iconPath }).show();
      }
    } catch {
      // Ignore notification failures on minimal desktops
    }
  };

  const getCursorDisplay = () => {
    if (screen?.getDisplayNearestPoint && screen?.getCursorScreenPoint) {
      return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    }
    return screen?.getPrimaryDisplay();
  };

  const ensureMainWindow = async (showOnReady = true, payload?: unknown): Promise<ElectronBrowserWindowLike> => {
    if (mainWindow && !mainWindow.isDestroyed?.()) {
      if (showOnReady) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      if (payload && typeof payload === 'object') {
        mainWindow.webContents.send('omnicapture:command', payload);
      }
      return mainWindow;
    }

    const wa = getCursorDisplay()?.workArea ?? { x: 0, y: 0, width: 1440, height: 900 };
    const winW = Math.min(1360, Math.max(960, wa.width - 24));
    const winH = Math.min(820, Math.max(560, wa.height - 24));

    mainWindow = new BrowserWindow({
      width: winW,
      height: winH,
      minWidth: Math.min(960, wa.width),
      minHeight: Math.min(560, wa.height),
      title: 'OmniCapture Studio',
      icon: iconPath,
      autoHideMenuBar: true,
      show: false,
      ...ELECTRON_SECURITY_DEFAULTS,
    });
    mainWindow.setMenuBarVisibility?.(false);
    mainWindow.webContents.on?.('before-input-event', (rawEvt, rawInput) => {
      if (!shortcutRecordingActive || !rawInput || typeof rawInput !== 'object') return;
      const input = rawInput as {
        type?: string;
        key?: string;
        code?: string;
        isAutoRepeat?: boolean;
        control?: boolean;
        alt?: boolean;
        shift?: boolean;
        meta?: boolean;
        modifiers?: string[];
      };
      if (input.type !== 'keyDown' || input.isAutoRepeat) return;
      const mods = new Set((input.modifiers || []).map((m) => String(m).toLowerCase()));
      const ctrlKey = Boolean(input.control || mods.has('control') || mods.has('ctrl'));
      const altKey = Boolean(input.alt || mods.has('alt'));
      const shiftKey = Boolean(input.shift || mods.has('shift'));
      const metaKey = Boolean(input.meta || mods.has('meta') || mods.has('super'));
      const key = String(input.key || '');
      const hasMods = ctrlKey || altKey || shiftKey || metaKey;
      if (key === 'Escape' || ((key === 'Backspace' || key === 'Delete') && !hasMods)) return;
      const combo = formatShortcutFromEvent({
        ctrlKey,
        altKey,
        shiftKey,
        metaKey,
        key,
        code: String(input.code || ''),
      });
      if (!combo) return;
      (rawEvt as { preventDefault?: () => void })?.preventDefault?.();
      mainWindow?.webContents.send('omnicapture:command', { id: 'shortcut-captured', combo });
    });

    mainWindow.on('close', (rawEvt) => {
      const e = rawEvt as { preventDefault: () => void };
      if (!isQuitting && trayCreated) {
        e.preventDefault();
        mainWindow?.hide();
      }
    });

    mainWindow.on('hide', () => {
      shortcutRecordingActive = false;
    });

    mainWindow.on('closed', () => {
      shortcutRecordingActive = false;
      mainWindow = null;
      if (recordingOwnerSenderId !== null && (!recorderWindow || recorderWindow.isDestroyed?.())) {
        recordingOwnerSenderId = null;
        if (activeRecordingState.status === 'recording' || activeRecordingState.status === 'paused') {
          activeRecordingState = { status: 'idle', elapsedMs: 0 };
          rebuildTrayMenu();
        }
      }
    });

    if (payload && typeof payload === 'object') {
      mainWindow.webContents.once('did-finish-load', () => {
        if (mainWindow && !mainWindow.isDestroyed?.()) {
          mainWindow.webContents.send('omnicapture:command', payload);
        }
      });
    }

    await mainWindow.loadURL(targetUrl!);
    if (showOnReady && mainWindow && !mainWindow.isDestroyed?.()) {
      mainWindow.show();
      mainWindow.focus();
    }
    return mainWindow;
  };

  const openMainWindow = async (payload?: unknown) => {
    await ensureMainWindow(true, payload);
  };

  const openCaptureOverlay = async (
    mode: 'region' | 'fullscreen' | 'last_region' | 'pick-region' = 'region',
    restoreMainAfter = false,
    delayMs = 0,
  ) => {
    if (captureWindow && !captureWindow.isDestroyed?.()) {
      captureWindow.show();
      captureWindow.focus();
      return;
    }

    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, Math.min(60_000, delayMs)));
    }

    capturingInProgress = true;
    const wasMainVisible = Boolean(mainWindow && !mainWindow.isDestroyed?.() && mainWindow.isVisible?.());
    if (wasMainVisible) {
      mainWindow?.hide();
      // Give GNOME Shell Wayland compositor time to unmap mainWindow so it doesn't appear in the snapshot.
      await new Promise((r) => setTimeout(r, 220));
    }

    const restoreMainWithToast = (message?: string) => {
      if (restoreMainAfter && wasMainVisible && mainWindow && !mainWindow.isDestroyed?.()) {
        mainWindow.show();
        mainWindow.focus();
        if (message) {
          mainWindow.webContents.send('omnicapture:command', { id: 'toast', message });
        }
      }
    };

    const x11WindowHandle =
      process.env.XDG_SESSION_TYPE?.toLowerCase() === 'x11'
        ? formatX11ParentWindow(mainWindow?.getNativeWindowHandle?.())
        : undefined;

    try {
      const outcome = await captureDesktopPng(desktopCapturer, screen, {
        x11WindowHandle,
        nativeImage,
      });
      if ('cancelled' in outcome) {
        if (mode === 'pick-region' && pendingRegionPickerResolve) {
          const resolvePicker = pendingRegionPickerResolve;
          pendingRegionPickerResolve = null;
          resolvePicker(null);
        }
        restoreMainWithToast('Screen capture cancelled.');
        return;
      }
      if ('error' in outcome) {
        if (mode === 'pick-region' && pendingRegionPickerResolve) {
          const resolvePicker = pendingRegionPickerResolve;
          pendingRegionPickerResolve = null;
          resolvePicker(null);
        }
        showOsNotification('OmniCapture Studio', `Screen capture failed: ${outcome.error}`);
        restoreMainWithToast(`Screen capture failed: ${outcome.error}`);
        return;
      }

      const snapId = crypto.randomUUID().slice(0, 12);
      pendingSnapshots.set(snapId, {
        dataUrl: outcome.dataUrl,
        width: outcome.width,
        height: outcome.height,
      });

      const display = getCursorDisplay();
      const bounds = display?.bounds ?? { x: 0, y: 0, width: 1440, height: 900 };
      const isWayland = process.env.XDG_SESSION_TYPE?.toLowerCase() === 'wayland';

      // On Wayland fractional scaling (e.g. 1.25x on 1920x1080 -> 1536x864), omit fixed width/height/resizable:false
      // when fullscreen:true so GNOME configures the overlay to the exact monitor logical size without stretching.
      captureWindow = new BrowserWindow({
        x: bounds.x,
        y: bounds.y,
        ...(isWayland ? {} : { width: bounds.width, height: bounds.height, resizable: false, movable: false }),
        frame: false,
        fullscreen: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        backgroundColor: '#0f172a',
        show: false,
        icon: iconPath,
        ...ELECTRON_SECURITY_DEFAULTS,
      });

      captureWindow.setAlwaysOnTop?.(true, 'screen-saver');
      captureWindow.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });

      let overlayShown = false;
      const revealOverlay = () => {
        if (overlayShown || !captureWindow || captureWindow.isDestroyed?.()) return;
        overlayShown = true;
        captureWindow.show();
        captureWindow.focus();
      };
      const revealFallback = setTimeout(revealOverlay, 450);

      captureWindow.once?.('ready-to-show', () => {
        clearTimeout(revealFallback);
        revealOverlay();
      });

      captureWindow.on('closed', () => {
        clearTimeout(revealFallback);
        pendingSnapshots.delete(snapId);
        captureWindow = null;
        if (pendingRegionPickerResolve) {
          const resolvePicker = pendingRegionPickerResolve;
          pendingRegionPickerResolve = null;
          resolvePicker(null);
        }
        if (restoreMainAfter && wasMainVisible && mainWindow && !mainWindow.isDestroyed?.()) {
          mainWindow.show();
          mainWindow.focus();
        }
      });

      const url = `${targetUrl}/?window=capture&mode=${encodeURIComponent(mode)}&snapId=${encodeURIComponent(snapId)}`;
      await captureWindow.loadURL(url);
    } finally {
      capturingInProgress = false;
    }
  };

  const setRecorderHidden = (hidden: boolean, notifyUser = false) => {
    recorderHidden = hidden;
    if (recorderWindow && !recorderWindow.isDestroyed?.()) {
      if (hidden) {
        recorderWindow.hide();
        if (notifyUser) {
          showOsNotification(
            'Recorder bar hidden',
            'Use the top tray menu or press Ctrl+Alt+R to pause, finish, or show it.',
          );
        }
      } else {
        recorderWindow.show();
        recorderWindow.focus();
      }
    }
    const payload = { id: 'recorder-visibility', hidden };
    if (mainWindow && !mainWindow.isDestroyed?.()) {
      mainWindow.webContents.send('omnicapture:command', payload);
    }
    if (recorderWindow && !recorderWindow.isDestroyed?.()) {
      recorderWindow.webContents.send('omnicapture:command', payload);
    }
    rebuildTrayMenu();
  };

  const openFloatingRecorder = async (mode = 'screen') => {
    if (recorderWindow && !recorderWindow.isDestroyed?.()) {
      setRecorderHidden(false);
      return;
    }
    recorderHidden = false;

    const display = getCursorDisplay();
    const wa = display?.workArea ?? { x: 0, y: 0, width: 1440, height: 900 };
    const winW = 360;
    const winH = 310;
    const x = Math.max(wa.x, wa.x + wa.width - winW - 24);
    const y = Math.max(wa.y, wa.y + wa.height - winH - 24);

    recorderWindow = new BrowserWindow({
      x,
      y,
      width: winW,
      height: winH,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      backgroundColor: '#00000000',
      show: false,
      icon: iconPath,
      ...ELECTRON_SECURITY_DEFAULTS,
    });

    recorderWindow.setAlwaysOnTop?.(true, 'screen-saver');
    recorderWindow.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });

    recorderWindow.once?.('ready-to-show', () => {
      if (recorderWindow && !recorderWindow.isDestroyed?.()) {
        recorderWindow.show();
        recorderWindow.focus();
      }
    });

    recorderWindow.on('closed', () => {
      recorderWindow = null;
      recorderHidden = false;
      micMutedState = false;
      recordingZoomActive = false;
      zoomOverlayState = { ...zoomOverlayState, active: false, expiresAtMs: null };
      if (activeRecordingState.status === 'recording' || activeRecordingState.status === 'paused') {
        recordingOwnerSenderId = null;
        activeRecordingState = { status: 'idle', elapsedMs: 0 };
        rebuildTrayMenu();
      }
      inputMonitor.stop();
      setRecordingHotkeysActive(false);
      closeEffectsOverlay();
      if (mainWindow && !mainWindow.isDestroyed?.()) {
        mainWindow.webContents.send('omnicapture:command', { id: 'recorder-visibility', hidden: false });
      }
    });

    await recorderWindow.loadURL(`${targetUrl}/?window=recorder&mode=${encodeURIComponent(mode)}`);
  };

  const emitEffectsKey = (label: string) => {
    if (!keysEnabled) return;
    // On Wayland, never pop a fullscreen-ish transparent overlay window solely for a key badge
    // when no drawing/spotlight/zoom effect is active (prevents compositor black-backing artifacts).
    if (isWaylandSession && (!effectsWindow || effectsWindow.isDestroyed?.() || (effectsMode === 'off' && !zoomOverlayState.active))) {
      return;
    }
    if (effectsWindow && !effectsWindow.isDestroyed?.()) {
      effectsWindow.webContents.send('omnicapture:command', { id: 'effects-key', label });
    }
  };

  const inputMonitor = new GlobalInputMonitor((evt) => {
    if (!effectsWindow || effectsWindow.isDestroyed?.()) return;
    if (evt.kind === 'click' && ripplesEnabled) {
      const disp = screen?.getDisplayNearestPoint
        ? screen.getDisplayNearestPoint({ x: evt.x, y: evt.y })
        : screen?.getPrimaryDisplay();
      const b = disp?.bounds ?? { x: 0, y: 0, width: 1280, height: 720 };
      effectsWindow.webContents.send('omnicapture:command', {
        id: 'effects-click',
        nx: Math.max(0, Math.min(1, (evt.x - b.x) / Math.max(1, b.width))),
        ny: Math.max(0, Math.min(1, (evt.y - b.y) / Math.max(1, b.height))),
        button: evt.button,
      });
    } else if (evt.kind === 'key' && keysEnabled) {
      emitEffectsKey(evt.label);
    }
  }, true);

  const getEffectsState = () => ({
    mode: effectsMode,
    interactive: effectsInteractive,
    cursorTracking: isX11Session,
    isWayland: isWaylandSession,
    ripplesEnabled,
    keysEnabled,
    zoomOverlay: zoomOverlayState,
    inputMonitor: inputMonitor.getStatus(),
  });

  const stopCursorPolling = () => {
    if (cursorPollTimer) {
      clearInterval(cursorPollTimer);
      cursorPollTimer = null;
    }
  };

  const syncCursorPolling = () => {
    const needsPolling =
      isX11Session &&
      recordingHotkeysActive &&
      Boolean(screen?.getCursorScreenPoint) &&
      (effectsMode === 'spotlight' || recordingZoomActive);
    if (!needsPolling) {
      stopCursorPolling();
      return;
    }
    if (cursorPollTimer) return;
    cursorPollTimer = setInterval(() => {
      if (!screen?.getCursorScreenPoint) return;
      const pt = screen.getCursorScreenPoint();
      const disp = screen.getDisplayNearestPoint ? screen.getDisplayNearestPoint(pt) : screen.getPrimaryDisplay();
      const b = disp?.bounds ?? { x: 0, y: 0, width: 1280, height: 720 };
      const nx = Math.max(0, Math.min(1, (pt.x - b.x) / Math.max(1, b.width)));
      const ny = Math.max(0, Math.min(1, (pt.y - b.y) / Math.max(1, b.height)));
      if (effectsWindow && !effectsWindow.isDestroyed?.() && effectsMode === 'spotlight') {
        effectsWindow.webContents.send('omnicapture:command', { id: 'effects-cursor', nx, ny });
      }
      if (recorderWindow && !recorderWindow.isDestroyed?.() && recordingZoomActive) {
        recorderWindow.webContents.send('omnicapture:command', { id: 'effects-cursor', nx, ny });
        zoomOverlayState = { ...zoomOverlayState, active: true, nx, ny };
        if (effectsWindow && !effectsWindow.isDestroyed?.()) {
          effectsWindow.webContents.send('omnicapture:command', {
            id: 'zoom-overlay',
            ...zoomOverlayState,
          });
        }
      }
    }, 33);
  };

  const broadcastEffectsState = () => {
    const payload = { id: 'effects-mode', mode: effectsMode, interactive: effectsInteractive };
    if (effectsWindow && !effectsWindow.isDestroyed?.()) {
      effectsWindow.webContents.send('omnicapture:command', payload);
    }
    if (recorderWindow && !recorderWindow.isDestroyed?.()) {
      recorderWindow.webContents.send('omnicapture:command', payload);
    }
    if (mainWindow && !mainWindow.isDestroyed?.()) {
      mainWindow.webContents.send('omnicapture:command', payload);
    }
  };

  const openEffectsOverlay = async () => {
    if (effectsWindow && !effectsWindow.isDestroyed?.()) return effectsWindow;
    const display = getCursorDisplay();
    const wa = display?.workArea ?? { x: 0, y: 0, width: 1440, height: 900 };
    // Never use fullscreen:true or exact monitor dimensions on transparent overlays:
    // GNOME Mutter can composite fullscreen transparent surfaces over an opaque black layer.
    const winW = Math.max(320, wa.width);
    const winH = Math.max(200, wa.height - 1);

    const win = new BrowserWindow({
      x: wa.x,
      y: wa.y,
      width: winW,
      height: winH,
      title: 'OmniCapture Spotlight & Draw',
      ...(isWaylandSession ? {} : { type: 'toolbar' }),
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      hasShadow: false,
      backgroundColor: '#00000000',
      show: false,
      icon: iconPath,
      ...ELECTRON_SECURITY_DEFAULTS,
    });

    effectsWindow = win;
    win.setAlwaysOnTop?.(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
    win.setIgnoreMouseEvents?.(true, { forward: true });

    let revealed = false;
    const revealIfActive = () => {
      if (revealed || effectsWindow !== win || win.isDestroyed?.() || (effectsMode === 'off' && !zoomOverlayState.active)) return;
      revealed = true;
      if (effectsInteractive) {
        win.show();
        win.focus();
      } else if (win.showInactive) {
        win.showInactive();
      } else {
        win.show();
      }
      win.setIgnoreMouseEvents?.(!effectsInteractive, { forward: true });
    };

    win.webContents.once('did-finish-load', () => {
      setTimeout(revealIfActive, 40);
    });

    win.on('closed', () => {
      if (effectsWindow === win) {
        effectsWindow = null;
        effectsMode = 'off';
        effectsInteractive = false;
        stopCursorPolling();
        broadcastEffectsState();
      }
    });

    await win.loadURL(`${targetUrl}/?window=effects`);
    return win;
  };

  const closeEffectsOverlay = () => {
    stopCursorPolling();
    effectsMode = 'off';
    effectsInteractive = false;
    zoomOverlayState = { ...zoomOverlayState, active: false, expiresAtMs: null };
    if (effectsWindow && !effectsWindow.isDestroyed?.()) {
      const win = effectsWindow;
      effectsWindow = null;
      win.close?.();
    }
    broadcastEffectsState();
  };

  const syncEffectsOverlayVisibility = async () => {
    const shouldShow = effectsMode !== 'off' || zoomOverlayState.active;
    if (!shouldShow) {
      if (effectsWindow && !effectsWindow.isDestroyed?.()) {
        if (isWaylandSession) {
          // Close completely on Wayland when idle so no extra overlay window lingers in Alt+Tab
          const win = effectsWindow;
          effectsWindow = null;
          win.close?.();
        } else {
          effectsWindow.setIgnoreMouseEvents?.(true, { forward: true });
          effectsWindow.hide();
        }
      }
      return;
    }
    if (!effectsWindow || effectsWindow.isDestroyed?.()) {
      await openEffectsOverlay();
    }
    if (effectsWindow && !effectsWindow.isDestroyed?.()) {
      effectsWindow.setIgnoreMouseEvents?.(!effectsInteractive, { forward: true });
      if (effectsInteractive) {
        effectsWindow.show();
        effectsWindow.focus();
      } else if (effectsWindow.showInactive) {
        effectsWindow.showInactive();
      } else {
        effectsWindow.show();
      }
    }
  };

  const isDrawingMode = (m: EffectsMode) =>
    m === 'pen' || m === 'highlighter' || m === 'arrow' || m === 'rect' || m === 'ellipse' || m === 'line';

  const applyEffectsMode = async (next: EffectsMode) => {
    // Keep Wayland effectsWindow strictly draw-only so Spotlight never creates an extra Alt+Tab window.
    if (isWaylandSession && next === 'spotlight') {
      effectsMode = 'off';
      effectsInteractive = false;
      await syncEffectsOverlayVisibility();
      syncCursorPolling();
      broadcastEffectsState();
      return getEffectsState();
    }
    effectsMode = next;
    effectsInteractive =
      isDrawingMode(next) ||
      next === 'zoom-target' ||
      (next === 'spotlight' && !isX11Session);

    await syncEffectsOverlayVisibility();
    syncCursorPolling();
    broadcastEffectsState();
    return getEffectsState();
  };

  const openPinWindow = async (payload: { id: string; title: string; dataUrl: string; width: number; height: number }) => {
    const pinId = crypto.randomUUID().slice(0, 12);
    pinPayloads.set(pinId, payload);

    const winW = Math.min(680, Math.max(220, Math.round(payload.width || 320)));
    const winH = Math.min(540, Math.max(150, Math.round(payload.height || 240)));

    const pinWin = new BrowserWindow({
      width: winW,
      height: winH,
      frame: false,
      transparent: true,
      hasShadow: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      backgroundColor: '#00000000',
      show: false,
      icon: iconPath,
      ...ELECTRON_SECURITY_DEFAULTS,
    });

    pinWin.setAlwaysOnTop?.(true, 'screen-saver');
    pinWin.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });

    pinWin.once?.('ready-to-show', () => {
      if (!pinWin.isDestroyed?.()) {
        pinWin.show();
        pinWin.focus();
      }
    });
    pinWin.on('closed', () => {
      pinPayloads.delete(pinId);
    });

    await pinWin.loadURL(`${targetUrl}/?window=pin&pinId=${encodeURIComponent(pinId)}`);
  };

  const openClipboardWindow = async () => {
    if (clipboardWindow && !clipboardWindow.isDestroyed?.()) {
      if (clipboardKeepOpen) {
        clipboardWindow.show();
        clipboardWindow.focus();
      } else {
        clipboardWindow.close?.();
        clipboardWindow = null;
      }
      return;
    }

    clipboardKeepOpen = false;
    const display = getCursorDisplay();
    const wa = display?.workArea ?? { x: 0, y: 0, width: 1440, height: 900 };
    const savedSize = loadClipboardWindowSize(wa);
    const winW = savedSize.width;
    const winH = savedSize.height;
    const x = Math.max(wa.x, wa.x + Math.round((wa.width - winW) / 2));
    const y = Math.max(wa.y, wa.y + Math.round((wa.height - winH) / 3));

    const win = new BrowserWindow({
      x,
      y,
      width: winW,
      height: winH,
      minWidth: 320,
      minHeight: 320,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      backgroundColor: '#00000000',
      show: false,
      icon: iconPath,
      ...ELECTRON_SECURITY_DEFAULTS,
    });
    clipboardWindow = win;

    let saveSizeTimer: NodeJS.Timeout | null = null;
    const persistSize = () => {
      if (win.isDestroyed?.() || !win.getBounds) return;
      const b = win.getBounds();
      saveClipboardWindowSize(b.width, b.height);
    };

    win.on('resize', () => {
      if (saveSizeTimer) clearTimeout(saveSizeTimer);
      saveSizeTimer = setTimeout(persistSize, 180);
    });
    win.on('resized', persistSize);

    win.setAlwaysOnTop?.(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });

    win.once?.('ready-to-show', () => {
      if (clipboardWindow === win && !win.isDestroyed?.()) {
        win.show();
        win.focus();
      }
    });
    win.on('blur', () => {
      if (!clipboardKeepOpen && clipboardWindow === win && !win.isDestroyed?.()) {
        persistSize();
        win.close?.();
      }
    });
    win.on('closed', () => {
      if (saveSizeTimer) {
        clearTimeout(saveSizeTimer);
        saveSizeTimer = null;
      }
      if (clipboardWindow === win) {
        clipboardKeepOpen = false;
        clipboardWindow = null;
      }
    });

    await win.loadURL(`${targetUrl}/?window=clipboard`);
  };

  /** Route tray, global shortcut, and CLI commands without opening mainWindow unless requested. */
  const dispatchDesktopCommand = (id: string, delayMs = 0) => {
    if (id === 'quit-app') {
      isQuitting = true;
      app.quit();
    } else if (id === 'open-window') {
      void openMainWindow();
    } else if (id === 'capture-region') {
      void openCaptureOverlay('region', false, delayMs);
    } else if (id === 'capture-region-delayed') {
      void openCaptureOverlay('region', false, 3000);
    } else if (id === 'capture-fullscreen') {
      void openCaptureOverlay('fullscreen', false, delayMs);
    } else if (id === 'capture-last') {
      void openCaptureOverlay('last_region', false, delayMs);
    } else if (id === 'open-recorder') {
      void openFloatingRecorder('screen');
    } else if (id === 'clipboard-popover') {
      void openClipboardWindow();
    } else if (id === 'recording-show') {
      setRecorderHidden(false);
    } else if (id === 'recording-hide') {
      setRecorderHidden(true, true);
    } else if (id === 'recording-toggle-hidden') {
      setRecorderHidden(!recorderHidden, !recorderHidden);
    } else if (
      id === 'recording-toggle-mic' ||
      id === 'recording-toggle-zoom' ||
      id === 'recording-toggle-draw' ||
      id === 'recording-toggle-spotlight' ||
      id === 'recording-add-chapter'
    ) {
      // On Wayland, recording shortcuts stay registered in the single portal session and are gated in memory
      // so starting/stopping recording never calls unregisterAll() or re-opens GNOME's Add Shortcuts modal.
      if (!recordingHotkeysActive) return;
      const boundAccel = baseHotkeysMap[id] || '';
      if (id === 'recording-toggle-zoom') emitEffectsKey(normalizeAcceleratorToUi(boundAccel || 'Ctrl+Alt+Z'));
      else if (id === 'recording-toggle-draw') emitEffectsKey(normalizeAcceleratorToUi(boundAccel || 'Ctrl+Alt+Y'));
      else if (id === 'recording-toggle-spotlight') emitEffectsKey(normalizeAcceleratorToUi(boundAccel || 'Ctrl+Alt+S'));
      else if (id === 'recording-add-chapter') emitEffectsKey(normalizeAcceleratorToUi(boundAccel || 'Ctrl+Alt+M'));
      else if (id === 'recording-toggle-mic') emitEffectsKey(normalizeAcceleratorToUi(boundAccel || 'Ctrl+Alt+N'));

      if (recorderWindow && !recorderWindow.isDestroyed?.()) {
        recorderWindow.webContents.send('omnicapture:command', { id });
      } else if (mainWindow && !mainWindow.isDestroyed?.()) {
        mainWindow.webContents.send('omnicapture:command', { id });
      }
    } else if (
      id === 'recording-pause-resume' ||
      id === 'recording-stop' ||
      id === 'recording-discard'
    ) {
      if (recorderWindow && !recorderWindow.isDestroyed?.()) {
        recorderWindow.webContents.send('omnicapture:command', { id });
      } else if (mainWindow && !mainWindow.isDestroyed?.()) {
        mainWindow.webContents.send('omnicapture:command', { id });
      }
    } else if (id === 'background') {
      // Stay quietly in tray
    }
  };

  let lastHotkeysSignature = '';
  let lastRegisteredResult: { registered: string[]; failed: string[] } = { registered: [], failed: [] };

  const applyHotkeysMap = (hotkeys: Record<string, string>) => {
    if (!globalShortcut) return { registered: [], failed: [] };
    const sig = serializeHotkeysSignature(hotkeys);
    // Avoid calling unregisterAll() when bindings did not change: on GNOME Wayland that tears down
    // the GlobalShortcuts portal session and pops up the "Add Keyboard Shortcuts" modal again!
    if (sig === lastHotkeysSignature) {
      return lastRegisteredResult;
    }
    lastHotkeysSignature = sig;
    const registered: string[] = [];
    const failed: string[] = [];
    globalShortcut.unregisterAll();
    for (const [id, accelerator] of Object.entries(hotkeys)) {
      if (!accelerator.trim()) continue;
      try {
        const ok = globalShortcut.register(accelerator, () => {
          if (shortcutRecordingActive && mainWindow && !mainWindow.isDestroyed?.()) {
            mainWindow.webContents.send('omnicapture:command', {
              id: 'shortcut-captured',
              combo: normalizeAcceleratorToUi(accelerator),
            });
            return;
          }
          dispatchDesktopCommand(id);
        });
        if (ok) registered.push(id);
        else failed.push(id);
      } catch {
        failed.push(id);
      }
    }
    lastRegisteredResult = { registered, failed };
    return lastRegisteredResult;
  };

  const registerHotkeys = (hotkeys: Record<string, string>) => {
    baseHotkeysMap = { ...hotkeys };
    // On Wayland, always bind the full stable set once (base + recording) so starting/stopping
    // recording never alters the portal session or re-triggers GNOME's shortcut approval dialog.
    return applyHotkeysMap(mergeRecordingHotkeys(baseHotkeysMap, isWaylandSession || recordingHotkeysActive));
  };

  const setRecordingHotkeysActive = (active: boolean) => {
    if (recordingHotkeysActive === active) return;
    recordingHotkeysActive = active;
    if (!isWaylandSession) {
      applyHotkeysMap(mergeRecordingHotkeys(baseHotkeysMap, recordingHotkeysActive));
    }
    syncCursorPolling();
  };

  let trayInstance: InstanceType<NonNullable<MinimalElectronModule['Tray']>> | null = null;
  let clipboardDaemon: ClipboardMonitorDaemon | null = null;
  const sysAudioRecorder = new LinuxSystemAudioRecorder();
  let recentTrayClips: RecentTrayClip[] = [];

  const writeImageToOsClipboard = async (dataUrl: string): Promise<boolean> => {
    if (!clipboard) return false;
    const parsed = parseBase64DataUrl(dataUrl);
    if (!parsed) return false;
    try {
      clipboardDaemon?.markSelfWrite('image', parsed.buffer);
      if (typeof clipboard.write === 'function' && ClipboardItem) {
        const mime = parsed.mimeType || 'image/png';
        const blob = new Blob([new Uint8Array(parsed.buffer)], { type: mime });
        await clipboard.write([new ClipboardItem({ [mime]: blob })]);
        return true;
      }
      if (typeof clipboard.writeImage === 'function' && nativeImage) {
        clipboard.writeImage(nativeImage.createFromDataURL(dataUrl));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const writeTextToOsClipboard = async (text: string): Promise<boolean> => {
    if (!clipboard) return false;
    try {
      clipboardDaemon?.markSelfWrite('text', text);
      await Promise.resolve(clipboard.writeText(text));
      return true;
    } catch {
      return false;
    }
  };

  let lastTrayTooltip = '';
  const updateTrayTooltip = () => {
    if (!trayInstance) return;
    const isRecordingAudio = sysAudioRecorder.isRecording();
    const isRecordingLive = activeRecordingState.status === 'recording' || activeRecordingState.status === 'paused';
    // Keep tooltip text stable across timer ticks: on GNOME AppIndicator, calling setToolTip()
    // with changing timestamps every second emits DBus updates that flicker an open menu!
    const nextTip = isRecordingLive
      ? `OmniCapture Studio — ${activeRecordingState.status === 'paused' ? 'Paused' : 'Recording'}`
      : isRecordingAudio
        ? 'OmniCapture Studio — Recording System Audio'
        : 'OmniCapture Studio';
    if (nextTip === lastTrayTooltip) return;
    lastTrayTooltip = nextTip;
    trayInstance.setToolTip(nextTip);
  };

  let lastTrayMenuSignature = '';
  const rebuildTrayMenu = () => {
    if (!trayInstance || !Menu) return;
    updateTrayTooltip();
    const isRecordingLive = activeRecordingState.status === 'recording' || activeRecordingState.status === 'paused';
    const isClipPaused = clipboardDaemon?.isPaused() ?? false;
    const signature = isRecordingLive
      ? `live|${activeRecordingState.status}|${recorderHidden}|${micMutedState}`
      : `idle|${isClipPaused}|${recentTrayClips.map((c) => c.id + c.label).join(',')}`;
    // Skip setContextMenu when menu items did not change: rebuilding an open AppIndicator DBus menu causes flickering!
    if (signature === lastTrayMenuSignature) return;
    lastTrayMenuSignature = signature;

    if (isRecordingLive) {
      const liveTemplate = buildLiveRecordingTrayItems({
        status: activeRecordingState.status,
        recorderHidden,
        micMuted: micMutedState,
        onAction: (id) => dispatchDesktopCommand(id),
      });
      trayInstance.setContextMenu(Menu.buildFromTemplate(liveTemplate));
      return;
    }

    const recentClipSubmenu =
      recentTrayClips.length > 0
        ? recentTrayClips.map((clip) => ({
            label: clip.label,
            click: () => {
              if (clip.imageDataUrl) {
                void writeImageToOsClipboard(clip.imageDataUrl);
              } else {
                void writeTextToOsClipboard(clip.textContent);
              }
            },
          }))
        : [{ label: 'No recent clipboard entries', enabled: false }];

    const template: Array<Record<string, unknown>> = [
      ...TRAY_MENU_ACTIONS.slice(0, 5).map((item) => ({
        label: item.label,
        accelerator: item.accelerator,
        click: () => dispatchDesktopCommand(item.id),
      })),
      {
        label: 'Delayed Screenshot (3s)',
        click: () => dispatchDesktopCommand('capture-region-delayed'),
      },
      { type: 'separator' },
      { label: 'Recent Clips', submenu: recentClipSubmenu },
      {
        label: isClipPaused ? 'Resume Clipboard Monitor' : 'Pause Clipboard Monitor',
        click: () => {
          clipboardDaemon?.setPaused(!isClipPaused);
          rebuildTrayMenu();
        },
      },
      { type: 'separator' },
      ...TRAY_MENU_ACTIONS.slice(5).map((item) => ({
        label: item.label,
        accelerator: item.accelerator,
        click: () => dispatchDesktopCommand(item.id),
      })),
    ];
    trayInstance.setContextMenu(Menu.buildFromTemplate(template));
  };

  if (Tray && Menu) {
    try {
      trayInstance = new Tray(iconPath);
      trayInstance.on('click', () => dispatchDesktopCommand('open-window'));
      rebuildTrayMenu();
      trayCreated = true;
    } catch {
      trayInstance = null;
      trayCreated = false;
    }
  }

  // CopyQ-grade background OS clipboard monitoring daemon (runs even when Studio window is closed)
  if (clipboard && targetUrl) {
    const apiBase = targetUrl;
    clipboardDaemon = new ClipboardMonitorDaemon(
      clipboard,
      async (item) => {
        const res = await fetch(`${apiBase}/api/clipboard`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contentType: item.contentType,
            textContent: item.textContent,
            htmlContent: item.htmlContent,
            imageDataUrl: item.imageDataUrl,
            sourceApp: 'System Clipboard',
          }),
        });
        if (!res.ok) return null;
        const saved = (await res.json()) as { id?: string; skipped?: boolean; deduplicated?: boolean };
        if (saved?.id && !saved.skipped && !saved.deduplicated) {
          if (mainWindow && !mainWindow.isDestroyed?.()) {
            mainWindow.webContents.send('omnicapture:command', { id: 'clipboard-updated' });
          }
          if (clipboardWindow && !clipboardWindow.isDestroyed?.()) {
            clipboardWindow.webContents.send('omnicapture:command', { id: 'clipboard-updated' });
          }
        }
        return saved;
      },
      (clips) => {
        recentTrayClips = clips;
        rebuildTrayMenu();
      },
    );
    // Seed tray Recent Clips from existing SQLite history on boot (pinned clips marked ★)
    void fetch(`${apiBase}/api/clipboard`)
      .then(async (r) => (r.ok ? ((await r.json()) as Array<{ id: string; textContent: string; imageDataUrl?: string | null; isSensitive?: boolean; isPinned?: boolean }>) : []))
      .then((list) => {
        const seeded = list
          .filter((c) => !c.isSensitive)
          .slice(0, 8)
          .map((c) => {
            const raw = (c.imageDataUrl ? c.textContent || 'Image' : c.textContent).replace(/\s+/g, ' ').trim();
            const prefix = c.isPinned ? '★ ' : '';
            return {
              id: c.id,
              label: `${prefix}${raw.length > 40 ? `${raw.slice(0, 40)}…` : raw || 'Clipboard item'}`,
              textContent: c.textContent,
              imageDataUrl: c.imageDataUrl || undefined,
            };
          });
        clipboardDaemon?.setRecentClips(seeded);
      })
      .catch(() => {});
    clipboardDaemon.start();
  }

  const defaultMap: Record<string, string> = {};
  for (const action of TRAY_MENU_ACTIONS) {
    if (action.accelerator) defaultMap[action.id] = action.accelerator;
  }
  registerHotkeys(defaultMap);

  // IPC registration
  ipcMain?.handle('omnicapture:capabilities', () => detectLinuxCapabilities());
  ipcMain?.handle('omnicapture:register-hotkeys', (_e, hotkeys: unknown) => {
    if (!hotkeys || typeof hotkeys !== 'object') return { registered: [], failed: [] };
    return registerHotkeys(hotkeys as Record<string, string>);
  });
  ipcMain?.handle('omnicapture:invoke-capture', (_e, mode: unknown) => {
    const m = mode === 'fullscreen' ? 'fullscreen' : mode === 'last_region' ? 'last_region' : 'region';
    void openCaptureOverlay(m, false);
  });
  ipcMain?.handle('omnicapture:open-capture', (_e, mode: unknown, delayMs: unknown) => {
    const m = mode === 'fullscreen' ? 'fullscreen' : mode === 'last_region' ? 'last_region' : 'region';
    const d = typeof delayMs === 'number' && Number.isFinite(delayMs) ? Math.max(0, Math.min(60_000, delayMs)) : 0;
    // Always keep capture fully detached — never reopen mainWindow automatically
    void openCaptureOverlay(m, false, d);
  });
  ipcMain?.handle('omnicapture:pick-recording-region', async () => {
    if (pendingRegionPickerResolve) {
      pendingRegionPickerResolve(null);
      pendingRegionPickerResolve = null;
    }
    return new Promise((resolve) => {
      pendingRegionPickerResolve = resolve;
      void openCaptureOverlay('pick-region', false, 0);
    });
  });
  ipcMain?.handle('omnicapture:submit-recording-region', (_e, region: unknown) => {
    const resolvePicker = pendingRegionPickerResolve;
    pendingRegionPickerResolve = null;
    if (resolvePicker) {
      resolvePicker(
        region && typeof region === 'object'
          ? (region as { x: number; y: number; width: number; height: number; displayWidth: number; displayHeight: number })
          : null,
      );
    }
  });
  ipcMain?.handle('omnicapture:set-recording-state', (_e, state: unknown) => {
    if (!state || typeof state !== 'object') return;
    const senderId = (_e as { sender?: { id?: number } } | null)?.sender?.id;
    const s = state as { status?: unknown; elapsedMs?: unknown };
    const nextStatus = String(s.status || 'idle');
    const prevStatus = activeRecordingState.status;
    const isNowLive = nextStatus === 'recording' || nextStatus === 'paused';
    const wasLive = prevStatus === 'recording' || prevStatus === 'paused';

    // Ownership guard: ignore idle updates from an inactive window (e.g. Studio tab mounted
    // while Quick Recorder is recording) so tray menu never toggles back & forth or flickers.
    if (wasLive && !isNowLive && recordingOwnerSenderId !== null && typeof senderId === 'number' && senderId !== recordingOwnerSenderId) {
      return;
    }
    if (isNowLive && typeof senderId === 'number') {
      recordingOwnerSenderId = senderId;
    } else if (!isNowLive && (typeof senderId !== 'number' || senderId === recordingOwnerSenderId)) {
      recordingOwnerSenderId = null;
    }

    activeRecordingState = {
      status: nextStatus,
      elapsedMs: Math.max(0, Number(s.elapsedMs || 0)),
    };
    if (isNowLive && !wasLive) {
      setRecordingHotkeysActive(true);
      inputMonitor.start();
      // Open effects overlay lazily only when an effect is enabled (never eagerly on Wayland!)
      if (isX11Session) {
        void openEffectsOverlay();
      }
    } else if (!isNowLive && wasLive) {
      recordingZoomActive = false;
      micMutedState = false;
      inputMonitor.stop();
      setRecordingHotkeysActive(false);
      closeEffectsOverlay();
      if (recorderHidden && nextStatus === 'idle') {
        setRecorderHidden(false);
      }
    }
    if (mainWindow && !mainWindow.isDestroyed?.() && (nextStatus !== prevStatus || isNowLive)) {
      mainWindow.webContents.send('omnicapture:command', {
        id: 'recording-state',
        status: nextStatus,
        elapsedMs: activeRecordingState.elapsedMs,
      });
    }
    if (nextStatus !== prevStatus) {
      rebuildTrayMenu();
    }
  });
  ipcMain?.handle('omnicapture:set-recorder-hidden', (_e, payload: unknown) => {
    if (payload && typeof payload === 'object') {
      const { hidden, notify } = payload as { hidden?: unknown; notify?: unknown };
      setRecorderHidden(Boolean(hidden), Boolean(notify));
    } else {
      setRecorderHidden(Boolean(payload), false);
    }
    return recorderHidden;
  });
  ipcMain?.handle('omnicapture:get-recorder-hidden', () => recorderHidden);
  ipcMain?.handle('omnicapture:set-shortcut-recording', (_e, active: unknown) => {
    shortcutRecordingActive = Boolean(active);
    return shortcutRecordingActive;
  });
  ipcMain?.handle('omnicapture:recording-action', (_e, action: unknown) => {
    if (action === 'pause-resume') dispatchDesktopCommand('recording-pause-resume');
    else if (action === 'stop') dispatchDesktopCommand('recording-stop');
    else if (action === 'discard') dispatchDesktopCommand('recording-discard');
    else if (action === 'toggle-mic') dispatchDesktopCommand('recording-toggle-mic');
  });
  ipcMain?.handle('omnicapture:set-mic-muted', (_e, muted: unknown) => {
    micMutedState = Boolean(muted);
    if (mainWindow && !mainWindow.isDestroyed?.()) {
      mainWindow.webContents.send('omnicapture:command', { id: 'mic-muted', muted: micMutedState });
    }
    rebuildTrayMenu();
  });
  ipcMain?.handle('omnicapture:set-effects-prefs', (_e, prefs: unknown) => {
    if (prefs && typeof prefs === 'object') {
      const p = prefs as { ripplesEnabled?: unknown; keysEnabled?: unknown };
      if (typeof p.ripplesEnabled === 'boolean') ripplesEnabled = p.ripplesEnabled;
      if (typeof p.keysEnabled === 'boolean') keysEnabled = p.keysEnabled;
      if (effectsWindow && !effectsWindow.isDestroyed?.()) {
        effectsWindow.webContents.send('omnicapture:command', {
          id: 'effects-prefs',
          ripplesEnabled,
          keysEnabled,
        });
      }
    }
  });
  ipcMain?.handle('omnicapture:get-effects-state', () => getEffectsState());
  ipcMain?.handle('omnicapture:set-effects-mode', async (_e, mode: unknown) => {
    const validModes: EffectsMode[] = [
      'pen', 'highlighter', 'arrow', 'rect', 'ellipse', 'line', 'spotlight', 'zoom-target',
    ];
    const next: EffectsMode = validModes.includes(mode as EffectsMode) ? (mode as EffectsMode) : 'off';
    return applyEffectsMode(next);
  });
  ipcMain?.handle('omnicapture:set-effects-interactive', (_e, interactive: unknown) => {
    effectsInteractive = Boolean(interactive);
    if (effectsWindow && !effectsWindow.isDestroyed?.()) {
      effectsWindow.setIgnoreMouseEvents?.(!effectsInteractive, { forward: true });
      if (effectsInteractive) {
        effectsWindow.show();
        effectsWindow.focus();
      }
    }
    broadcastEffectsState();
    return effectsInteractive;
  });
  ipcMain?.handle('omnicapture:clear-effects', () => {
    if (effectsWindow && !effectsWindow.isDestroyed?.()) {
      effectsWindow.webContents.send('omnicapture:command', { id: 'effects-clear' });
    }
  });
  ipcMain?.handle('omnicapture:set-zoom-active', (_e, active: unknown) => {
    recordingZoomActive = Boolean(active);
    if (!recordingZoomActive) {
      zoomOverlayState = { ...zoomOverlayState, active: false, expiresAtMs: null };
      if (effectsWindow && !effectsWindow.isDestroyed?.()) {
        effectsWindow.webContents.send('omnicapture:command', { id: 'zoom-overlay', ...zoomOverlayState });
      }
      void syncEffectsOverlayVisibility();
    }
    syncCursorPolling();
  });
  ipcMain?.handle('omnicapture:set-zoom-overlay', async (_e, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return;
    const p = payload as { active?: unknown; scale?: unknown; nx?: unknown; ny?: unknown; expiresAtMs?: unknown };
    zoomOverlayState = {
      active: Boolean(p.active),
      scale: Math.max(1.15, Math.min(2.6, Number(p.scale || 1.65))),
      nx: Math.max(0, Math.min(1, Number(p.nx ?? 0.5))),
      ny: Math.max(0, Math.min(1, Number(p.ny ?? 0.5))),
      expiresAtMs: typeof p.expiresAtMs === 'number' ? p.expiresAtMs : null,
    };
    await syncEffectsOverlayVisibility();
    if (effectsWindow && !effectsWindow.isDestroyed?.()) {
      effectsWindow.webContents.send('omnicapture:command', { id: 'zoom-overlay', ...zoomOverlayState });
    }
  });
  ipcMain?.handle('omnicapture:submit-zoom-target', async (_e, point: unknown) => {
    if (point && typeof point === 'object') {
      const { nx, ny } = point as { nx?: unknown; ny?: unknown };
      const payload = {
        id: 'recording-zoom-target',
        nx: Math.max(0, Math.min(1, Number(nx ?? 0.5))),
        ny: Math.max(0, Math.min(1, Number(ny ?? 0.5))),
      };
      if (recorderWindow && !recorderWindow.isDestroyed?.()) {
        recorderWindow.webContents.send('omnicapture:command', payload);
      } else if (mainWindow && !mainWindow.isDestroyed?.()) {
        mainWindow.webContents.send('omnicapture:command', payload);
      }
    }
    await applyEffectsMode('off');
  });
  ipcMain?.handle('omnicapture:save-capture-file', (_e, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid payload.' };
    const { filename, dataUrl } = payload as { filename?: unknown; dataUrl?: unknown };
    if (typeof filename !== 'string' || typeof dataUrl !== 'string') {
      return { ok: false, error: 'Missing filename or image data.' };
    }
    const parsed = parseBase64DataUrl(dataUrl);
    if (!parsed || !parsed.mimeType.startsWith('image/')) {
      return { ok: false, error: 'Invalid image data URL.' };
    }
    try {
      fs.mkdirSync(picturesDir, { recursive: true });
      const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._-]+/g, '_') || `omnicapture_${Date.now()}.png`;
      const absTarget = path.join(picturesDir, safeName);
      if (!absTarget.startsWith(picturesDir + path.sep)) {
        return { ok: false, error: 'Invalid output filename.' };
      }
      const tmp = `${absTarget}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmp, parsed.buffer);
      fs.renameSync(tmp, absTarget);
      return { ok: true, filePath: absTarget };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to write image file.' };
    }
  });
  ipcMain?.handle('omnicapture:show-in-folder', (_e, target: unknown) => {
    if (!shell?.showItemInFolder || !target || typeof target !== 'object') return false;
    const t = target as { kind?: unknown; relativePath?: unknown; filePath?: unknown };
    try {
      if (t.kind === 'file' && typeof t.filePath === 'string') {
        const resolved = path.resolve(t.filePath);
        if (!resolved.startsWith(picturesDir + path.sep) && !resolved.startsWith(resolvedDataDir + path.sep)) {
          return false;
        }
        if (!fs.existsSync(resolved)) return false;
        shell.showItemInFolder(resolved);
        return true;
      }
      if ((t.kind === 'recording' || t.kind === 'capture') && typeof t.relativePath === 'string') {
        const resolved = resolveSafeDataPath(resolvedDataDir, t.relativePath);
        if (!fs.existsSync(resolved)) return false;
        shell.showItemInFolder(resolved);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  });
  ipcMain?.handle('omnicapture:open-recorder', (_e, mode: unknown) => {
    void openFloatingRecorder(typeof mode === 'string' ? mode : 'screen');
  });
  ipcMain?.handle('omnicapture:open-pin', (_e, payload: unknown) => {
    if (payload && typeof payload === 'object') {
      void openPinWindow(payload as { id: string; title: string; dataUrl: string; width: number; height: number });
    }
  });
  ipcMain?.handle('omnicapture:open-clipboard', () => {
    void openClipboardWindow();
  });
  ipcMain?.handle('omnicapture:set-clipboard-keep-open', (_e, keepOpen: unknown) => {
    clipboardKeepOpen = Boolean(keepOpen);
    return clipboardKeepOpen;
  });
  ipcMain?.handle('omnicapture:get-pending-snapshot', (_e, snapId: unknown) => {
    if (typeof snapId !== 'string') return null;
    const snap = pendingSnapshots.get(snapId) ?? null;
    if (snap) pendingSnapshots.delete(snapId);
    return snap;
  });
  ipcMain?.handle('omnicapture:get-pin-payload', (_e, pinId: unknown) => {
    if (typeof pinId !== 'string') return null;
    return pinPayloads.get(pinId) ?? null;
  });
  ipcMain?.handle('omnicapture:copy-image', async (_e, dataUrl: unknown) => {
    if (typeof dataUrl !== 'string') return false;
    return writeImageToOsClipboard(dataUrl);
  });
  ipcMain?.handle('omnicapture:copy-text', async (_e, text: unknown) => {
    if (typeof text !== 'string') return false;
    return writeTextToOsClipboard(text);
  });
  ipcMain?.handle('omnicapture:copy-and-paste', async (_e, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return { copied: false, pasted: false };
    const { text, imageDataUrl, closeWindow = true } = payload as {
      text?: unknown;
      imageDataUrl?: unknown;
      closeWindow?: unknown;
    };
    const copied =
      typeof imageDataUrl === 'string' && imageDataUrl
        ? await writeImageToOsClipboard(imageDataUrl)
        : typeof text === 'string'
          ? await writeTextToOsClipboard(text)
          : false;
    if (!copied) return { copied: false, pasted: false };
    if (!closeWindow) return { copied: true, pasted: false };

    const win = clipboardWindow;
    if (win && !win.isDestroyed?.()) {
      if (win.getBounds) {
        const b = win.getBounds();
        saveClipboardWindowSize(b.width, b.height);
      }
      clipboardKeepOpen = false;
      clipboardWindow = null;
      win.hide();
      win.close?.();
    }

    // Wait briefly so OS focus returns to the previously active input field before sending Ctrl+V
    await new Promise((r) => setTimeout(r, 170));
    const pasteRes = await triggerSystemPaste();
    if (!pasteRes.pasted && pasteRes.hint) {
      showOsNotification('Clipboard copied', pasteRes.hint);
    }
    return { copied: true, pasted: pasteRes.pasted, hint: pasteRes.hint };
  });
  ipcMain?.handle('omnicapture:set-clipboard-paused', (_e, paused: unknown) => {
    clipboardDaemon?.setPaused(Boolean(paused));
    rebuildTrayMenu();
    return Boolean(paused);
  });
  ipcMain?.handle('omnicapture:audio-devices', () => discoverLinuxAudioDevices());
  ipcMain?.handle('omnicapture:start-system-audio', async (_e, preferred: unknown) => {
    const res = await sysAudioRecorder.start(typeof preferred === 'string' ? preferred : undefined);
    rebuildTrayMenu();
    return res;
  });
  ipcMain?.handle('omnicapture:stop-system-audio', async (_e, discard: unknown) => {
    const res = await sysAudioRecorder.stop(Boolean(discard));
    rebuildTrayMenu();
    return res;
  });
  ipcMain?.handle('omnicapture:notify', (_e, payload: unknown) => {
    if (payload && typeof payload === 'object') {
      const p = payload as { title?: unknown; body?: unknown };
      showOsNotification(String(p.title || 'OmniCapture Studio'), String(p.body || ''));
    }
  });
  ipcMain?.handle('omnicapture:close-window', (event: unknown) => {
    const sender = (event as { sender?: unknown })?.sender;
    const win = sender ? BrowserWindow.fromWebContents?.(sender) : null;
    win?.close?.();
  });
  ipcMain?.handle('omnicapture:resize-window', (event: unknown, dims: unknown) => {
    const sender = (event as { sender?: unknown })?.sender;
    const win = sender ? BrowserWindow.fromWebContents?.(sender) : null;
    if (!win || !dims || typeof dims !== 'object') return;
    const { width, height, anchorRight } = dims as { width?: unknown; height?: unknown; anchorRight?: unknown };
    const w = Math.max(88, Math.round(Number(width || 0)));
    const h = Math.max(48, Math.round(Number(height || 0)));
    if (anchorRight && win.getBounds && win.setBounds) {
      const b = win.getBounds();
      const rightEdge = b.x + b.width;
      const bottomEdge = b.y + b.height;
      const wa = getCursorDisplay()?.workArea ?? { x: 0, y: 0, width: 1440, height: 900 };
      const nextX = Math.max(wa.x, Math.min(wa.x + wa.width - w, rightEdge - w));
      const nextY = Math.max(wa.y, Math.min(wa.y + wa.height - h, bottomEdge - h));
      win.setBounds({ x: nextX, y: nextY, width: w, height: h });
    } else if (win.setContentSize) {
      win.setContentSize(w, h);
    } else {
      win.setSize?.(w, h);
    }
    if (clipboardWindow && win === clipboardWindow) {
      saveClipboardWindowSize(w, h);
    }
  });
  ipcMain?.handle('omnicapture:open-main-window', (_e, payload: unknown) => {
    void openMainWindow(payload);
  });

  app.on('second-instance', (_event, argv) => {
    const cmd = Array.isArray(argv) ? parseCliCommand(argv as string[]) : null;
    const delayMs = Array.isArray(argv) ? parseCliDelayMs(argv as string[]) : 0;
    if (cmd) {
      dispatchDesktopCommand(cmd, delayMs);
    } else {
      void openMainWindow();
    }
  });

  app.on('window-all-closed', () => {
    if (!trayCreated && !capturingInProgress) {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    shutdownAutoPasteHelper();
    inputMonitor.stop();
    stopCursorPolling();
    closeEffectsOverlay();
    clipboardDaemon?.stop();
    if (sysAudioRecorder.isRecording()) {
      void sysAudioRecorder.stop(true).catch(() => {});
    }
    globalShortcut?.unregisterAll();
    void backend?.close().catch(() => {});
  });

  // Initial launch decision: never force mainWindow open for overlay/tray CLI flags
  const initialCmd = parseCliCommand(process.argv);
  const initialDelayMs = parseCliDelayMs(process.argv);
  if (initialCmd) {
    dispatchDesktopCommand(initialCmd, initialDelayMs);
  } else {
    await openMainWindow();
  }
}

const isElectronMain =
  typeof process !== 'undefined' &&
  Boolean(process.versions?.electron) &&
  (process as { type?: string }).type === 'browser';

if (isElectronMain) {
  startElectronShell().catch((err) => {
    console.error('Failed to start OmniCapture Studio desktop shell:', err);
    process.exit(1);
  });
}
