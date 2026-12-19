/**
 * Electron Preload Script — Secure narrow contextBridge API.
 * Enforces contextIsolation: true, sandbox: true, nodeIntegration: false.
 */

export interface SnapshotPayload {
  dataUrl: string;
  width: number;
  height: number;
}

export interface PinWindowPayload {
  id: string;
  title: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface RecordingRegionPayload {
  x: number;
  y: number;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
}

export type EffectsOverlayMode =
  | 'off'
  | 'pen'
  | 'highlighter'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'spotlight'
  | 'zoom-target';

export interface ZoomOverlayPayload {
  active: boolean;
  scale: number;
  nx: number;
  ny: number;
  expiresAtMs?: number | null;
}

export interface EffectsOverlayState {
  mode: EffectsOverlayMode;
  interactive: boolean;
  cursorTracking: boolean;
  isWayland: boolean;
  ripplesEnabled?: boolean;
  keysEnabled?: boolean;
  zoomOverlay?: ZoomOverlayPayload;
  inputMonitor?: { mode: string; detail: string };
}

export interface DesktopCommandPayload {
  id: string;
  subTab?: string;
  captureId?: string;
  tab?: string;
  message?: string;
  mode?: string;
  interactive?: boolean;
  hidden?: boolean;
  muted?: boolean;
  ripplesEnabled?: boolean;
  keysEnabled?: boolean;
  active?: boolean;
  scale?: number;
  expiresAtMs?: number | null;
  button?: number;
  label?: string;
  combo?: string;
  status?: string;
  elapsedMs?: number;
  nx?: number;
  ny?: number;
}

export interface ElectronOmniBridge {
  isElectron: true;
  invokeCapture: (mode: string) => Promise<void>;
  getLinuxCapabilities: () => Promise<Record<string, unknown>>;
  registerGlobalHotkeys: (hotkeys: Record<string, string>) => Promise<{ registered: string[]; failed: string[] }>;
  openMainWindow: (payload?: { id: string; subTab?: string; captureId?: string; tab?: string }) => Promise<void>;
  openStandaloneCapture: (mode?: string, delayMs?: number) => Promise<void>;
  openFloatingRecorder: (mode?: string) => Promise<void>;
  openPinWindow: (payload: PinWindowPayload) => Promise<void>;
  openClipboardWindow: () => Promise<void>;
  setClipboardKeepOpen: (keepOpen: boolean) => Promise<boolean>;
  pickRecordingRegion: () => Promise<RecordingRegionPayload | null>;
  submitRecordingRegion: (region: RecordingRegionPayload | null) => Promise<void>;
  setRecordingState: (state: { status: string; elapsedMs: number }) => Promise<void>;
  setRecorderHidden: (hidden: boolean, notify?: boolean) => Promise<boolean>;
  getRecorderHidden: () => Promise<boolean>;
  setShortcutRecordingActive: (active: boolean) => Promise<boolean>;
  sendRecordingAction: (action: 'pause-resume' | 'stop' | 'discard' | 'toggle-mic') => Promise<void>;
  setMicMutedState: (muted: boolean) => Promise<void>;
  getEffectsState: () => Promise<EffectsOverlayState>;
  setEffectsMode: (mode: EffectsOverlayMode) => Promise<EffectsOverlayState>;
  setEffectsPrefs: (prefs: { ripplesEnabled?: boolean; keysEnabled?: boolean }) => Promise<void>;
  setEffectsInteractive: (interactive: boolean) => Promise<boolean>;
  clearEffects: () => Promise<void>;
  setRecordingZoomActive: (active: boolean) => Promise<void>;
  setZoomOverlayState: (payload: ZoomOverlayPayload) => Promise<void>;
  submitZoomTarget: (point: { nx: number; ny: number }) => Promise<void>;
  saveCaptureFile: (payload: { filename: string; dataUrl: string }) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  showInFolder: (target: { kind: 'recording' | 'capture' | 'file'; relativePath?: string; filePath?: string }) => Promise<boolean>;
  getPendingSnapshot: (snapId: string) => Promise<SnapshotPayload | null>;
  getPinPayload: (pinId: string) => Promise<PinWindowPayload | null>;
  copyImageDataUrl: (dataUrl: string) => Promise<boolean>;
  copyText: (text: string) => Promise<boolean>;
  copyAndPasteClipboard: (payload: { text?: string; imageDataUrl?: string; closeWindow?: boolean }) => Promise<{ copied: boolean; pasted: boolean; hint?: string }>;
  getAudioDevices: () => Promise<{
    sinks: Array<{ id: number; name: string; description: string; kind: 'sink' | 'source'; monitorSource?: string }>;
    sources: Array<{ id: number; name: string; description: string; kind: 'sink' | 'source' }>;
    defaultSinkMonitor: string | null;
    defaultSource: string | null;
    systemAudioAvailable: boolean;
  }>;
  startSystemAudioCapture: (preferredMonitorSource?: string) => Promise<{ ok: boolean; source?: string; error?: string }>;
  stopSystemAudioCapture: (discard?: boolean) => Promise<{ ok: boolean; dataUrl?: string; mimeType?: string; sizeBytes?: number; error?: string }>;
  setClipboardMonitorPaused: (paused: boolean) => Promise<boolean>;
  showNotification: (title: string, body: string) => Promise<void>;
  closeCurrentWindow: () => Promise<void>;
  resizeCurrentWindow: (width: number, height: number, anchorRight?: boolean) => Promise<void>;
  onDesktopCommand: (cb: (cmd: DesktopCommandPayload) => void) => () => void;
}

export const PRELOAD_SECURITY_POLICY = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  allowArbitraryFs: false,
};

try {
  const electronMod = typeof require === 'function' ? (require('electron') as {
    contextBridge?: { exposeInMainWorld: (key: string, api: ElectronOmniBridge) => void };
    ipcRenderer?: {
      invoke: (ch: string, ...args: unknown[]) => Promise<unknown>;
      on: (ch: string, listener: (_e: unknown, payload: DesktopCommandPayload) => void) => void;
      removeListener: (ch: string, listener: (_e: unknown, payload: DesktopCommandPayload) => void) => void;
    };
  }) : null;

  const contextBridge = electronMod?.contextBridge;
  const ipcRenderer = electronMod?.ipcRenderer;

  if (contextBridge && ipcRenderer) {
    contextBridge.exposeInMainWorld('omniDesktop', {
      isElectron: true,
      invokeCapture: async (mode: string) => {
        await ipcRenderer.invoke('omnicapture:invoke-capture', mode);
      },
      getLinuxCapabilities: async () => (await ipcRenderer.invoke('omnicapture:capabilities')) as Record<string, unknown>,
      registerGlobalHotkeys: async (hotkeys: Record<string, string>) =>
        (await ipcRenderer.invoke('omnicapture:register-hotkeys', hotkeys)) as { registered: string[]; failed: string[] },
      openMainWindow: async (payload?: { id: string; subTab?: string; captureId?: string; tab?: string }) => {
        await ipcRenderer.invoke('omnicapture:open-main-window', payload);
      },
      openStandaloneCapture: async (mode = 'region', delayMs = 0) => {
        await ipcRenderer.invoke('omnicapture:open-capture', mode, delayMs);
      },
      openFloatingRecorder: async (mode = 'screen') => {
        await ipcRenderer.invoke('omnicapture:open-recorder', mode);
      },
      openPinWindow: async (payload: PinWindowPayload) => {
        await ipcRenderer.invoke('omnicapture:open-pin', payload);
      },
      openClipboardWindow: async () => {
        await ipcRenderer.invoke('omnicapture:open-clipboard');
      },
      setClipboardKeepOpen: async (keepOpen: boolean) =>
        Boolean(await ipcRenderer.invoke('omnicapture:set-clipboard-keep-open', keepOpen)),
      pickRecordingRegion: async () =>
        (await ipcRenderer.invoke('omnicapture:pick-recording-region')) as RecordingRegionPayload | null,
      submitRecordingRegion: async (region: RecordingRegionPayload | null) => {
        await ipcRenderer.invoke('omnicapture:submit-recording-region', region);
      },
      setRecordingState: async (state: { status: string; elapsedMs: number }) => {
        await ipcRenderer.invoke('omnicapture:set-recording-state', state);
      },
      setRecorderHidden: async (hidden: boolean, notify = false) =>
        Boolean(await ipcRenderer.invoke('omnicapture:set-recorder-hidden', { hidden, notify })),
      getRecorderHidden: async () =>
        Boolean(await ipcRenderer.invoke('omnicapture:get-recorder-hidden')),
      setShortcutRecordingActive: async (active: boolean) =>
        Boolean(await ipcRenderer.invoke('omnicapture:set-shortcut-recording', active)),
      sendRecordingAction: async (action: 'pause-resume' | 'stop' | 'discard' | 'toggle-mic') => {
        await ipcRenderer.invoke('omnicapture:recording-action', action);
      },
      setMicMutedState: async (muted: boolean) => {
        await ipcRenderer.invoke('omnicapture:set-mic-muted', muted);
      },
      getEffectsState: async () =>
        (await ipcRenderer.invoke('omnicapture:get-effects-state')) as EffectsOverlayState,
      setEffectsMode: async (mode: EffectsOverlayMode) =>
        (await ipcRenderer.invoke('omnicapture:set-effects-mode', mode)) as EffectsOverlayState,
      setEffectsPrefs: async (prefs: { ripplesEnabled?: boolean; keysEnabled?: boolean }) => {
        await ipcRenderer.invoke('omnicapture:set-effects-prefs', prefs);
      },
      setEffectsInteractive: async (interactive: boolean) =>
        Boolean(await ipcRenderer.invoke('omnicapture:set-effects-interactive', interactive)),
      clearEffects: async () => {
        await ipcRenderer.invoke('omnicapture:clear-effects');
      },
      setRecordingZoomActive: async (active: boolean) => {
        await ipcRenderer.invoke('omnicapture:set-zoom-active', active);
      },
      setZoomOverlayState: async (payload: ZoomOverlayPayload) => {
        await ipcRenderer.invoke('omnicapture:set-zoom-overlay', payload);
      },
      submitZoomTarget: async (point: { nx: number; ny: number }) => {
        await ipcRenderer.invoke('omnicapture:submit-zoom-target', point);
      },
      saveCaptureFile: async (payload: { filename: string; dataUrl: string }) =>
        (await ipcRenderer.invoke('omnicapture:save-capture-file', payload)) as { ok: boolean; filePath?: string; error?: string },
      showInFolder: async (target: { kind: 'recording' | 'capture' | 'file'; relativePath?: string; filePath?: string }) =>
        Boolean(await ipcRenderer.invoke('omnicapture:show-in-folder', target)),
      getPendingSnapshot: async (snapId: string) =>
        (await ipcRenderer.invoke('omnicapture:get-pending-snapshot', snapId)) as SnapshotPayload | null,
      getPinPayload: async (pinId: string) =>
        (await ipcRenderer.invoke('omnicapture:get-pin-payload', pinId)) as PinWindowPayload | null,
      copyImageDataUrl: async (dataUrl: string) =>
        Boolean(await ipcRenderer.invoke('omnicapture:copy-image', dataUrl)),
      copyText: async (text: string) =>
        Boolean(await ipcRenderer.invoke('omnicapture:copy-text', text)),
      copyAndPasteClipboard: async (payload: { text?: string; imageDataUrl?: string; closeWindow?: boolean }) =>
        (await ipcRenderer.invoke('omnicapture:copy-and-paste', payload)) as { copied: boolean; pasted: boolean; hint?: string },
      getAudioDevices: async () =>
        (await ipcRenderer.invoke('omnicapture:audio-devices')) as {
          sinks: Array<{ id: number; name: string; description: string; kind: 'sink' | 'source'; monitorSource?: string }>;
          sources: Array<{ id: number; name: string; description: string; kind: 'sink' | 'source' }>;
          defaultSinkMonitor: string | null;
          defaultSource: string | null;
          systemAudioAvailable: boolean;
        },
      startSystemAudioCapture: async (preferredMonitorSource?: string) =>
        (await ipcRenderer.invoke('omnicapture:start-system-audio', preferredMonitorSource)) as { ok: boolean; source?: string; error?: string },
      stopSystemAudioCapture: async (discard = false) =>
        (await ipcRenderer.invoke('omnicapture:stop-system-audio', discard)) as { ok: boolean; dataUrl?: string; mimeType?: string; sizeBytes?: number; error?: string },
      setClipboardMonitorPaused: async (paused: boolean) =>
        Boolean(await ipcRenderer.invoke('omnicapture:set-clipboard-paused', paused)),
      showNotification: async (title: string, body: string) => {
        await ipcRenderer.invoke('omnicapture:notify', { title, body });
      },
      closeCurrentWindow: async () => {
        await ipcRenderer.invoke('omnicapture:close-window');
      },
      resizeCurrentWindow: async (width: number, height: number, anchorRight = false) => {
        await ipcRenderer.invoke('omnicapture:resize-window', { width, height, anchorRight });
      },
      onDesktopCommand: (cb: (cmd: DesktopCommandPayload) => void) => {
        const listener = (_e: unknown, payload: DesktopCommandPayload) => cb(payload);
        ipcRenderer.on('omnicapture:command', listener);
        return () => ipcRenderer.removeListener('omnicapture:command', listener);
      },
    });
  }
} catch {
  // Non-Electron web/test environment
}
