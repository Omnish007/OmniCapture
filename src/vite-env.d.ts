/// <reference types="vite/client" />

interface OmniDesktopSnapshot {
  dataUrl: string;
  width: number;
  height: number;
}

interface OmniDesktopPinPayload {
  id: string;
  title: string;
  dataUrl: string;
  width: number;
  height: number;
}

interface OmniDesktopRecordingRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
}

type OmniDesktopEffectsMode =
  | 'off'
  | 'pen'
  | 'highlighter'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'spotlight'
  | 'zoom-target';

interface OmniDesktopZoomOverlay {
  active: boolean;
  scale: number;
  nx: number;
  ny: number;
  expiresAtMs?: number | null;
}

interface OmniDesktopEffectsState {
  mode: OmniDesktopEffectsMode;
  interactive: boolean;
  cursorTracking: boolean;
  isWayland: boolean;
  ripplesEnabled?: boolean;
  keysEnabled?: boolean;
  zoomOverlay?: OmniDesktopZoomOverlay;
  inputMonitor?: { mode: string; detail: string };
}

interface OmniDesktopCommand {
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

interface OmniDesktopApi {
  isElectron: true;
  invokeCapture: (mode: string) => Promise<void>;
  getLinuxCapabilities: () => Promise<Record<string, unknown>>;
  registerGlobalHotkeys: (hotkeys: Record<string, string>) => Promise<{ registered: string[]; failed: string[] }>;
  openMainWindow: (payload?: { id: string; subTab?: string; captureId?: string; tab?: string }) => Promise<void>;
  openStandaloneCapture: (mode?: string, delayMs?: number) => Promise<void>;
  openFloatingRecorder: (mode?: string) => Promise<void>;
  openPinWindow: (payload: OmniDesktopPinPayload) => Promise<void>;
  openClipboardWindow: () => Promise<void>;
  setClipboardKeepOpen: (keepOpen: boolean) => Promise<boolean>;
  pickRecordingRegion: () => Promise<OmniDesktopRecordingRegion | null>;
  submitRecordingRegion: (region: OmniDesktopRecordingRegion | null) => Promise<void>;
  setRecordingState: (state: { status: string; elapsedMs: number }) => Promise<void>;
  setRecorderHidden: (hidden: boolean, notify?: boolean) => Promise<boolean>;
  getRecorderHidden: () => Promise<boolean>;
  setShortcutRecordingActive: (active: boolean) => Promise<boolean>;
  sendRecordingAction: (action: 'pause-resume' | 'stop' | 'discard' | 'toggle-mic') => Promise<void>;
  setMicMutedState: (muted: boolean) => Promise<void>;
  getEffectsState: () => Promise<OmniDesktopEffectsState>;
  setEffectsMode: (mode: OmniDesktopEffectsMode) => Promise<OmniDesktopEffectsState>;
  setEffectsPrefs: (prefs: { ripplesEnabled?: boolean; keysEnabled?: boolean }) => Promise<void>;
  setEffectsInteractive: (interactive: boolean) => Promise<boolean>;
  clearEffects: () => Promise<void>;
  setRecordingZoomActive: (active: boolean) => Promise<void>;
  setZoomOverlayState: (payload: OmniDesktopZoomOverlay) => Promise<void>;
  submitZoomTarget: (point: { nx: number; ny: number }) => Promise<void>;
  saveCaptureFile: (payload: { filename: string; dataUrl: string }) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  showInFolder: (target: { kind: 'recording' | 'capture' | 'file'; relativePath?: string; filePath?: string }) => Promise<boolean>;
  getPendingSnapshot: (snapId: string) => Promise<OmniDesktopSnapshot | null>;
  getPinPayload: (pinId: string) => Promise<OmniDesktopPinPayload | null>;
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
  onDesktopCommand: (cb: (cmd: OmniDesktopCommand) => void) => () => void;
}

declare global {
  interface Window {
    omniDesktop?: OmniDesktopApi;
  }
}

export {};
