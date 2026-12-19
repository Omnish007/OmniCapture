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
  pickRecordingRegion: () => Promise<OmniDesktopRecordingRegion | null>;
  submitRecordingRegion: (region: OmniDesktopRecordingRegion | null) => Promise<void>;
  setRecordingState: (state: { status: string; elapsedMs: number }) => Promise<void>;
  saveCaptureFile: (payload: { filename: string; dataUrl: string }) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  showInFolder: (target: { kind: 'recording' | 'capture' | 'file'; relativePath?: string; filePath?: string }) => Promise<boolean>;
  getPendingSnapshot: (snapId: string) => Promise<OmniDesktopSnapshot | null>;
  getPinPayload: (pinId: string) => Promise<OmniDesktopPinPayload | null>;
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

declare global {
  interface Window {
    omniDesktop?: OmniDesktopApi;
  }
}

export {};
