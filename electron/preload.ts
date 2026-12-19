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
  pickRecordingRegion: () => Promise<RecordingRegionPayload | null>;
  submitRecordingRegion: (region: RecordingRegionPayload | null) => Promise<void>;
  setRecordingState: (state: { status: string; elapsedMs: number }) => Promise<void>;
  saveCaptureFile: (payload: { filename: string; dataUrl: string }) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  showInFolder: (target: { kind: 'recording' | 'capture' | 'file'; relativePath?: string; filePath?: string }) => Promise<boolean>;
  getPendingSnapshot: (snapId: string) => Promise<SnapshotPayload | null>;
  getPinPayload: (pinId: string) => Promise<PinWindowPayload | null>;
  copyImageDataUrl: (dataUrl: string) => Promise<boolean>;
  copyText: (text: string) => Promise<boolean>;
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
  resizeCurrentWindow: (width: number, height: number) => Promise<void>;
  onDesktopCommand: (cb: (cmd: { id: string; subTab?: string; captureId?: string; tab?: string; message?: string }) => void) => () => void;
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
      on: (ch: string, listener: (_e: unknown, payload: { id: string; subTab?: string; captureId?: string; tab?: string; message?: string }) => void) => void;
      removeListener: (ch: string, listener: (_e: unknown, payload: { id: string; subTab?: string; captureId?: string; tab?: string; message?: string }) => void) => void;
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
      pickRecordingRegion: async () =>
        (await ipcRenderer.invoke('omnicapture:pick-recording-region')) as RecordingRegionPayload | null,
      submitRecordingRegion: async (region: RecordingRegionPayload | null) => {
        await ipcRenderer.invoke('omnicapture:submit-recording-region', region);
      },
      setRecordingState: async (state: { status: string; elapsedMs: number }) => {
        await ipcRenderer.invoke('omnicapture:set-recording-state', state);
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
      resizeCurrentWindow: async (width: number, height: number) => {
        await ipcRenderer.invoke('omnicapture:resize-window', { width, height });
      },
      onDesktopCommand: (cb: (cmd: { id: string; subTab?: string; captureId?: string; tab?: string; message?: string }) => void) => {
        const listener = (_e: unknown, payload: { id: string; subTab?: string; captureId?: string; tab?: string; message?: string }) => cb(payload);
        ipcRenderer.on('omnicapture:command', listener);
        return () => ipcRenderer.removeListener('omnicapture:command', listener);
      },
    });
  }
} catch {
  // Non-Electron web/test environment
}
