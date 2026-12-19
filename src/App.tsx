import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { AnnotationObject, CaptureItem, CaptureMode, ClipboardItem, RecordingMode } from './shared/contracts';
import { buildCaptureFilename, formatBytes } from './shared/domainLogic';
import { isBareSingleKeyShortcut, matchesShortcut } from './shared/shortcuts';
import { findMatchingWorkflow } from './shared/smartFeatures';
import { api } from './lib/api';
import { copyImageUrlToClipboard } from './lib/clipboardUtils';
import { captureDisplaySnapshot, checkDisplayCapturePolicy, formatDisplayCaptureFallbackMessage } from './lib/displayCapture';
import { inspectImageLocally } from './lib/ocrAndQr';
import { RegionCaptureOverlay, type OverlayCommitPayload } from './features/capture/RegionCaptureOverlay';
import { FloatingPinWindow, type PinnedScreenshot } from './features/capture/FloatingPinWindow';
import { CaptureToastThumbnail } from './features/capture/CaptureToastThumbnail';
import { OcrResultModal, type OcrModalState } from './features/capture/OcrResultModal';
import { QuickClipboardPopover } from './features/clipboard/QuickClipboardPopover';
import { ToolSettingsModal, type ToolSettingsKind } from './features/settings/ToolSettingsModal';
import { CapturesLibraryView, CollectionsView, OverviewView } from './features/library/CapturesAndOverviewView';
import { QuickLauncherModal, UbuntuTopPanelPopover, type CommandPaletteAction } from './features/desktop/TopPanelAndLauncher';
import { WorkspaceSidebar, WorkspaceTopBar } from './features/desktop/WorkspaceChrome';
import { useWorkspaceData } from './features/desktop/useWorkspaceData';

// Lazy-load secondary heavy views & modals to keep initial boot & capture opening instant
const AnnotationEditorModal = lazy(() => import('./features/editor/AnnotationEditorModal').then((m) => ({ default: m.AnnotationEditorModal })));
const ScrollingStitchModal = lazy(() => import('./features/capture/ScrollingStitchModal').then((m) => ({ default: m.ScrollingStitchModal })));
const ScreenRecordingStudio = lazy(() => import('./features/recording/ScreenRecordingStudio').then((m) => ({ default: m.ScreenRecordingStudio })));
const FloatingRecordingModal = lazy(() => import('./features/recording/FloatingRecordingModal').then((m) => ({ default: m.FloatingRecordingModal })));
const ClipboardManagerView = lazy(() => import('./features/clipboard/ClipboardManagerView').then((m) => ({ default: m.ClipboardManagerView })));
const WorkflowsView = lazy(() => import('./features/workflows/WorkflowsView').then((m) => ({ default: m.WorkflowsView })));
const SettingsView = lazy(() => import('./features/settings/SettingsView').then((m) => ({ default: m.SettingsView })));
const StandaloneCaptureApp = lazy(() => import('./features/desktop/StandaloneOverlays').then((m) => ({ default: m.StandaloneCaptureApp })));
const StandaloneRecorderApp = lazy(() => import('./features/desktop/StandaloneOverlays').then((m) => ({ default: m.StandaloneRecorderApp })));
const StandalonePinApp = lazy(() => import('./features/desktop/StandaloneOverlays').then((m) => ({ default: m.StandalonePinApp })));
const StandaloneClipboardApp = lazy(() => import('./features/desktop/StandaloneOverlays').then((m) => ({ default: m.StandaloneClipboardApp })));
const StandaloneEffectsOverlay = lazy(() => import('./features/recording/StandaloneEffectsOverlay').then((m) => ({ default: m.StandaloneEffectsOverlay })));

const ViewFallback = () => (
  <div className="space-y-6 py-2">
    <div className="h-20 rounded-[var(--radius-xl)] bg-[var(--color-bg-subtle)] animate-pulse" />
    <div className="h-64 rounded-[var(--radius-xl)] bg-[var(--color-bg-subtle)] animate-pulse" />
  </div>
);

export default function App() {
  const windowRole = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('window') : null;
  if (windowRole === 'capture') {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-slate-950" />}>
        <StandaloneCaptureApp />
      </Suspense>
    );
  }
  if (windowRole === 'recorder') {
    return (
      <Suspense fallback={null}>
        <StandaloneRecorderApp />
      </Suspense>
    );
  }
  if (windowRole === 'pin') {
    return (
      <Suspense fallback={<div className="h-screen w-screen bg-slate-950" />}>
        <StandalonePinApp />
      </Suspense>
    );
  }
  if (windowRole === 'clipboard') {
    return (
      <Suspense fallback={null}>
        <StandaloneClipboardApp />
      </Suspense>
    );
  }
  if (windowRole === 'effects') {
    return (
      <Suspense fallback={null}>
        <StandaloneEffectsOverlay />
      </Suspense>
    );
  }
  return <WorkspaceApp />;
}

function WorkspaceApp() {
  const {
    activeTab, setActiveTab, settings, setSettings, captures, trashedCaptures, recordings,
    clipboard, snippets, collections, workflows, workflowRuns, backups, diagnostics,
    loading, toast, notify, clearToast, searchQuery, setSearchQuery, searchHits, loadAll,
    refreshCaptures, refreshRecordings, refreshClipboard, refreshSnippets,
    refreshCollections, refreshWorkflows, refreshBackups,
    refreshDiagnostics, handleSaveSettings, optimisticUpdateCapture, optimisticDeleteCapture,
    optimisticUpdateClipboard, optimisticDeleteClipboard,
  } = useWorkspaceData();

  const [captureOverlayMode, setCaptureOverlayMode] = useState<CaptureMode | null>(null);
  const [liveSourceCanvas, setLiveSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [showStitcher, setShowStitcher] = useState(false);
  const [editorCapture, setEditorCapture] = useState<CaptureItem | null>(null);
  const [pinnedItem, setPinnedItem] = useState<PinnedScreenshot | null>(null);
  const [showClipboardPopover, setShowClipboardPopover] = useState(false);
  const [showTopPanelMenu, setShowTopPanelMenu] = useState(false);
  const [showQuickLauncher, setShowQuickLauncher] = useState(false);
  const [floatingRecorderMode, setFloatingRecorderMode] = useState<RecordingMode | null>(null);
  const [recentThumbnail, setRecentThumbnail] = useState<CaptureItem | null>(null);
  const [ocrModal, setOcrModal] = useState<OcrModalState | null>(null);
  const [activeToolSettings, setActiveToolSettings] = useState<ToolSettingsKind | null>(null);
  const [recordingState, setRecordingState] = useState<{ status: string; elapsedMs: number }>({ status: 'idle', elapsedMs: 0 });
  const [recorderHidden, setRecorderHidden] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void window.omniDesktop?.setClipboardMonitorPaused?.(!settings.clipboard.monitoringEnabled);
  }, [settings.clipboard.monitoringEnabled]);

  useEffect(() => {
    const active = recordingState.status === 'recording' || recordingState.status === 'paused';
    if (!settings.general.confirmQuitWhileRecording || !active) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [settings.general.confirmQuitWhileRecording, recordingState.status]);

  const startCaptureFlow = useCallback(async (mode: CaptureMode, useOsPicker = true) => {
    if (useOsPicker && window.omniDesktop?.openStandaloneCapture) {
      await window.omniDesktop.openStandaloneCapture(mode);
      return;
    }
    if (!useOsPicker || !checkDisplayCapturePolicy()) {
      setLiveSourceCanvas(null);
      setCaptureOverlayMode(mode);
      return;
    }
    const snap = await captureDisplaySnapshot({
      targetWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
      targetHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
    });
    if (snap.canvas) {
      setLiveSourceCanvas(snap.canvas);
    } else {
      setLiveSourceCanvas(null);
      notify(formatDisplayCaptureFallbackMessage(snap.reason, snap.detail));
    }
    setCaptureOverlayMode(mode);
  }, [notify]);

  const openQuickRecorder = useCallback((mode: RecordingMode = 'screen') => {
    if (window.omniDesktop?.openFloatingRecorder) {
      void window.omniDesktop.openFloatingRecorder(mode);
      return;
    }
    setFloatingRecorderMode(mode);
  }, []);

  const openQuickClipboard = useCallback(() => {
    if (window.omniDesktop?.openClipboardWindow) {
      void window.omniDesktop.openClipboardWindow();
      return;
    }
    setShowClipboardPopover((v) => !v);
  }, []);

  // Keep Electron global OS shortcuts synchronized with user settings
  useEffect(() => {
    if (!window.omniDesktop?.registerGlobalHotkeys) return;
    const toAccel = (combo: string) => combo.replace(/\bCtrl\+/gi, 'CommandOrControl+');
    void window.omniDesktop.registerGlobalHotkeys({
      'capture-region': toAccel(settings.hotkeys.captureRegion),
      'capture-fullscreen': toAccel(settings.hotkeys.captureFullscreen),
      'capture-last': toAccel(settings.hotkeys.captureLastRegion),
      'open-recorder': toAccel(settings.hotkeys.startRecording),
      'clipboard-popover': toAccel(settings.hotkeys.clipboardPopover),
      'recording-toggle-zoom': toAccel(settings.recording.autoZoomKey),
      'recording-toggle-draw': toAccel(settings.recording.liveDrawKey),
      'recording-toggle-spotlight': toAccel(settings.recording.spotlightKey),
      'recording-add-chapter': toAccel(settings.recording.chapterMarkerKey),
    });
  }, [
    settings.hotkeys.captureRegion,
    settings.hotkeys.captureFullscreen,
    settings.hotkeys.captureLastRegion,
    settings.hotkeys.startRecording,
    settings.hotkeys.clipboardPopover,
    settings.recording.autoZoomKey,
    settings.recording.liveDrawKey,
    settings.recording.spotlightKey,
    settings.recording.chapterMarkerKey,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || captureOverlayMode || editorCapture || showStitcher) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder="true"]')) return;
      const isInput = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));
      const canFire = (combo: string) => Boolean(combo.trim()) && !(isInput && isBareSingleKeyShortcut(combo));
      const hk = settings.hotkeys;

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (canFire(hk.captureRegion) && matchesShortcut(e, hk.captureRegion)) { e.preventDefault(); void startCaptureFlow('region'); }
      else if (canFire(hk.captureFullscreen) && matchesShortcut(e, hk.captureFullscreen)) { e.preventDefault(); void startCaptureFlow('fullscreen'); }
      else if (canFire(hk.captureLastRegion) && matchesShortcut(e, hk.captureLastRegion)) { e.preventDefault(); void startCaptureFlow('last_region'); }
      else if (canFire(hk.clipboardPopover) && matchesShortcut(e, hk.clipboardPopover)) { e.preventDefault(); openQuickClipboard(); }
      else if (canFire(hk.quickLauncher) && matchesShortcut(e, hk.quickLauncher)) { e.preventDefault(); setShowQuickLauncher((v) => !v); }
      else if (canFire(hk.startRecording) && matchesShortcut(e, hk.startRecording)) { e.preventDefault(); openQuickRecorder('screen'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [captureOverlayMode, editorCapture, showStitcher, settings.hotkeys, startCaptureFlow, openQuickRecorder, openQuickClipboard]);

  // Receive global shortcuts, tray IPC commands, and cross-window Studio actions from Electron main process
  useEffect(() => {
    if (!window.omniDesktop?.onDesktopCommand) return;
    return window.omniDesktop.onDesktopCommand((cmd) => {
      if (cmd.id === 'capture-region') void startCaptureFlow('region');
      else if (cmd.id === 'capture-fullscreen') void startCaptureFlow('fullscreen');
      else if (cmd.id === 'capture-last') void startCaptureFlow('last_region');
      else if (cmd.id === 'open-recorder') openQuickRecorder('screen');
      else if (cmd.id === 'clipboard-popover') openQuickClipboard();
      else if (cmd.id === 'clipboard-updated') void refreshClipboard();
      else if (cmd.id === 'recorder-visibility' && typeof cmd.hidden === 'boolean') setRecorderHidden(cmd.hidden);
      else if (cmd.id === 'mic-muted' && typeof cmd.muted === 'boolean') setMicMuted(cmd.muted);
      else if (cmd.id === 'recording-state' && cmd.status) {
        setRecordingState({ status: cmd.status, elapsedMs: Number(cmd.elapsedMs || 0) });
      }
      else if (cmd.id === 'toast' && cmd.message) notify(cmd.message);
      else if (cmd.id === 'open-tab' && cmd.tab) {
        setActiveTab(cmd.tab as typeof activeTab);
        void refreshCaptures();
        void refreshRecordings();
        void refreshClipboard();
      } else if (cmd.id === 'edit-capture' && cmd.captureId) {
        void api.listCaptures(false).then((list) => {
          const found = list.find((c) => c.id === cmd.captureId);
          void refreshCaptures();
          if (found) setEditorCapture(found);
        });
      }
    });
  }, [startCaptureFlow, openQuickRecorder, setActiveTab, refreshCaptures, refreshRecordings, refreshClipboard]);

  const runRealOcrForCapture = useCallback(async (cap: CaptureItem) => {
    setOcrModal({ title: cap.title, text: '', loading: true });
    try {
      const res = await api.extractOcr({ captureId: cap.id });
      setOcrModal({
        title: cap.title,
        text: res.text,
        confidence: res.confidence,
        wordsCount: res.wordsCount,
        durationMs: res.durationMs,
        invertedDarkBg: res.invertedDarkBg,
      });
      await refreshCaptures();
      if (res.text) {
        try { await navigator.clipboard?.writeText(res.text); } catch { /* Headless fallback */ }
        notify(`Extracted ${res.wordsCount} words (${res.confidence}% confidence).`);
      } else {
        notify('No readable text found in capture.');
      }
    } catch (err) {
      setOcrModal({ title: cap.title, text: '', error: err instanceof Error ? err.message : 'OCR extraction failed.' });
    }
  }, [refreshCaptures, notify]);

  const handleOverlayCommit = useCallback(async (payload: OverlayCommitPayload) => {
    const title = buildCaptureFilename(settings.capture.filenameTemplate, payload.mode, settings.capture.outputFormat).replace(/\.[^.]+$/, '');
    const isInstantDismissAction = payload.action === 'copy' || payload.action === 'save' || payload.action === 'pin' || payload.action === 'save_file';

    // Close overlay & give instant feedback BEFORE waiting on server persistence/workflows/FFmpeg
    if (isInstantDismissAction && !settings.capture.openEditorAfterCapture) {
      setCaptureOverlayMode(null);
      if (payload.action === 'pin') {
        if (window.omniDesktop?.openPinWindow) {
          void window.omniDesktop.openPinWindow({
            id: `pin-${Date.now()}`,
            title,
            dataUrl: payload.dataUrl,
            width: payload.width,
            height: payload.height,
          });
        } else {
          setPinnedItem({ id: `pin-${Date.now()}`, title, dataUrl: payload.dataUrl, width: payload.width, height: payload.height });
        }
        notify('Composed screenshot pinned as floating reference.');
      } else if (payload.action === 'copy') {
        notify('Copied to clipboard.');
      } else if (payload.action === 'save_file') {
        notify('Saving to ~/Pictures/OmniCapture…');
      } else {
        notify('Saving screenshot locally…');
      }
    }

    const persistPipeline = async () => {
      if (payload.action === 'save_file' && window.omniDesktop?.saveCaptureFile) {
        const ext = settings.capture.outputFormat === 'jpeg' ? 'jpg' : settings.capture.outputFormat === 'webp' ? 'webp' : 'png';
        const fileRes = await window.omniDesktop.saveCaptureFile({ filename: `${title}.${ext}`, dataUrl: payload.dataUrl });
        if (fileRes.ok && fileRes.filePath) {
          notify(`Saved file: ${fileRes.filePath}`);
        }
      }
      let ocrSummary = payload.hasRedactions ? 'Composed capture with applied privacy masks' : '';
      let ocrMeta: { confidence?: number; wordsCount?: number; durationMs?: number; invertedDarkBg?: boolean } | null = null;
      let qrFound: string | null = null;

      if (payload.action === 'ocr') {
        const [report, ocrRes] = await Promise.all([
          inspectImageLocally(payload.dataUrl, title, 'OmniCapture Overlay'),
          api.extractOcr({ dataUrl: payload.dataUrl }).catch(() => null),
        ]);
        qrFound = report.qrPayload;
        if (ocrRes) {
          ocrSummary = ocrRes.text || report.extractedTextHint;
          ocrMeta = ocrRes;
        } else {
          ocrSummary = report.extractedTextHint;
        }
      }

      const created = await api.createCapture({
        title, mode: payload.mode, dataUrl: payload.dataUrl, originalDataUrl: payload.originalDataUrl,
        width: payload.width, height: payload.height, hasRedactions: payload.hasRedactions,
        annotations: payload.annotations,
        ocrText: ocrSummary, tags: payload.hasRedactions ? ['redacted', payload.mode] : [payload.mode],
      });

      const matchedWf = settings.workflows.autoRunMatchingWorkflow
        ? findMatchingWorkflow(workflows, {
            mode: payload.mode,
            sourceApp: 'OmniCapture Overlay',
            ocrText: ocrSummary,
            width: payload.width,
          })
        : undefined;

      const copiedToClipboard = Boolean(payload.action === 'copy' || settings.capture.copyAfterCapture || matchedWf?.actions.includes('copy_clipboard'));

      // Run independent post-save writes concurrently and reference saved asset URL (no duplicate multi-MB base64 upload!)
      const bgTasks: Promise<unknown>[] = [];
      if (settings.capture.rememberLastRegion) {
        const nextSettings = structuredClone(settings);
        nextSettings.capture.lastRegion = payload.selectionRect;
        setSettings(nextSettings);
        bgTasks.push(api.saveSettings(nextSettings).then((saved) => setSettings(saved)).catch(() => {}));
      }
      if (copiedToClipboard) {
        bgTasks.push(
          api.addClipboardItem({
            textContent: `${title} (${payload.width}×${payload.height})`,
            imageDataUrl: `/api/assets/${created.filePath}?t=${encodeURIComponent(created.updatedAt)}`,
            contentType: 'image',
            sourceApp: 'OmniCapture Overlay',
            forceSave: true,
          }).then(() => refreshClipboard()).catch(() => {}),
        );
      }
      if (matchedWf) {
        bgTasks.push((async () => {
          await api.runWorkflow(matchedWf.id, created.title);
          const wfFollowUps: Promise<unknown>[] = [];
          if (matchedWf.actions.includes('auto_tag') && matchedWf.defaultTag) {
            wfFollowUps.push(api.updateCapture(created.id, { tags: Array.from(new Set([...created.tags, matchedWf.defaultTag])) }));
          }
          if (matchedWf.actions.includes('route_collection') && matchedWf.targetCollectionId) {
            wfFollowUps.push(api.assignCollectionItem(matchedWf.targetCollectionId, 'capture', created.id));
          }
          if (matchedWf.actions.includes('run_ocr') && payload.action !== 'ocr') {
            wfFollowUps.push(api.extractOcr({ captureId: created.id }).catch(() => null));
          }
          await Promise.all(wfFollowUps);
          await Promise.all([
            refreshWorkflows(),
            matchedWf.actions.includes('route_collection') && matchedWf.targetCollectionId ? refreshCollections() : Promise.resolve(),
          ]);
        })());
      }

      if (!isInstantDismissAction || settings.capture.openEditorAfterCapture) {
        setCaptureOverlayMode(null);
      }

      if (payload.action === 'edit' || settings.capture.openEditorAfterCapture || matchedWf?.actions.includes('open_editor')) {
        setEditorCapture(created);
        notify('Capture saved and opened in Annotation Studio.');
      } else if (payload.action === 'ocr') {
        setOcrModal({
          title: created.title,
          text: ocrSummary,
          confidence: ocrMeta?.confidence,
          wordsCount: ocrMeta?.wordsCount,
          durationMs: ocrMeta?.durationMs,
          invertedDarkBg: ocrMeta?.invertedDarkBg,
        });
        notify(qrFound ? `Decoded QR & extracted text: ${qrFound}` : 'Extracted text locally & indexed into search.');
      } else if (payload.action === 'save') {
        if (settings.capture.thumbnailOverlayEnabled) setRecentThumbnail(created);
        notify(matchedWf ? `Saved and executed workflow "${matchedWf.name}".` : 'Screenshot saved locally.');
      } else if (payload.action === 'copy' && settings.capture.thumbnailOverlayEnabled) {
        setRecentThumbnail(created);
      } else if (payload.action !== 'pin' && matchedWf?.actions.includes('pin_floating')) {
        setPinnedItem({ id: created.id, title: created.title, dataUrl: `/api/assets/${created.filePath}?t=${encodeURIComponent(created.updatedAt)}`, width: payload.width, height: payload.height });
      }

      await Promise.all([refreshCaptures(), ...bgTasks]);
    };

    if (isInstantDismissAction && !settings.capture.openEditorAfterCapture) {
      void persistPipeline().catch((err) => {
        notify(err instanceof Error ? err.message : 'Failed to save capture in background.');
      });
    } else {
      await persistPipeline();
    }
  }, [settings, workflows, refreshCaptures, refreshClipboard, refreshWorkflows, refreshCollections, notify, setSettings]);

  const handlePinCapture = useCallback(async (cap: CaptureItem) => {
    const assetUrl = `/api/assets/${cap.filePath}?t=${encodeURIComponent(cap.updatedAt)}`;
    if (window.omniDesktop?.openPinWindow) {
      try {
        const res = await fetch(assetUrl);
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read image'));
          reader.readAsDataURL(blob);
        });
        await window.omniDesktop.openPinWindow({
          id: cap.id,
          title: cap.title,
          dataUrl,
          width: cap.width,
          height: cap.height,
        });
        notify(`Pinned "${cap.title}" above all windows.`);
        return;
      } catch {
        // Fallback to in-app floating pin
      }
    }
    setPinnedItem({ id: cap.id, title: cap.title, dataUrl: assetUrl, width: cap.width, height: cap.height });
  }, [notify]);

  const handleCopyCaptureImage = useCallback(async (cap: CaptureItem) => {
    const url = `/api/assets/${cap.filePath}?t=${encodeURIComponent(cap.updatedAt)}`;
    if (window.omniDesktop?.copyImageDataUrl) {
      try {
        const res = await fetch(url);
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed to read image'));
          reader.readAsDataURL(blob);
        });
        const ok = await window.omniDesktop.copyImageDataUrl(dataUrl);
        if (ok) {
          notify(`Copied "${cap.title}" to clipboard.`);
          return;
        }
      } catch {
        // Fallback to browser clipboard API
      }
    }
    const ok = await copyImageUrlToClipboard(url);
    if (ok) {
      notify(`Copied "${cap.title}" to clipboard.`);
    } else {
      notify(`Could not copy "${cap.title}" — download or open in editor instead.`);
    }
  }, [notify]);

  const handleCopyClipboardEntry = useCallback(async (clip: ClipboardItem) => {
    if (window.omniDesktop?.copyImageDataUrl && clip.imageDataUrl) {
      await window.omniDesktop.copyImageDataUrl(clip.imageDataUrl);
    } else if (window.omniDesktop?.copyText) {
      await window.omniDesktop.copyText(clip.textContent);
    } else {
      try { await navigator.clipboard?.writeText(clip.textContent); } catch { /* Headless fallback */ }
    }
    notify('Restored item to system clipboard.');
  }, [notify]);

  const commandActions: CommandPaletteAction[] = useMemo(() => [
    { id: 'cap-region', group: 'Capture', label: 'Capture Region (Live Blur / Redact)', shortcut: settings.hotkeys.captureRegion, run: () => void startCaptureFlow('region') },
    { id: 'cap-window', group: 'Capture', label: 'Capture Active Window', run: () => void startCaptureFlow('window') },
    { id: 'cap-full', group: 'Capture', label: 'Capture Full Desktop', shortcut: settings.hotkeys.captureFullscreen, run: () => void startCaptureFlow('fullscreen') },
    { id: 'cap-last', group: 'Capture', label: 'Recapture Last Region', shortcut: settings.hotkeys.captureLastRegion, run: () => void startCaptureFlow('last_region') },
    { id: 'cap-stitch', group: 'Capture', label: 'Scrolling / Multi-Segment Stitcher', run: () => setShowStitcher(true) },
    { id: 'rec-quick', group: 'Recording', label: 'Open Floating Quick Recorder', shortcut: settings.hotkeys.startRecording, run: () => openQuickRecorder('screen') },
    { id: 'rec-studio', group: 'Recording', label: 'Open Recording Studio', run: () => setActiveTab('recordings') },
    { id: 'cb-pop', group: 'Clipboard', label: 'Open Quick Clipboard Popover', shortcut: settings.hotkeys.clipboardPopover, run: openQuickClipboard },
    { id: 'nav-ov', group: 'Navigate', label: 'Go to Overview', run: () => setActiveTab('overview') },
    { id: 'nav-cap', group: 'Navigate', label: 'Go to Captures Library', run: () => setActiveTab('captures') },
    { id: 'nav-cb', group: 'Navigate', label: 'Go to Clipboard Manager', run: () => setActiveTab('clipboard') },
    { id: 'nav-sn', group: 'Snippets', label: 'Go to Snippets', run: () => setActiveTab('snippets') },
    { id: 'nav-col', group: 'Library', label: 'Go to Collections', run: () => setActiveTab('collections') },
    { id: 'nav-wf', group: 'Workflows', label: 'Go to Workflows & Execution Log', run: () => setActiveTab('workflows') },
    { id: 'nav-set', group: 'System', label: 'Go to Settings & Diagnostics', run: () => setActiveTab('settings') },
  ], [settings.hotkeys, startCaptureFlow, openQuickRecorder, openQuickClipboard, setActiveTab]);

  return (
    <div className="studio-canvas-ambient flex min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)]">
      <WorkspaceSidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        recordingState={recordingState}
        counts={{
          captures: captures.length,
          recordings: recordings.length,
          clipboard: clipboard.length,
          snippets: snippets.length,
          collections: collections.length,
          workflows: workflows.length,
        }}
        onOpenQuickLauncher={() => setShowQuickLauncher(true)}
      />

      <div className="flex flex-1 flex-col min-w-0">
        <WorkspaceTopBar
          activeTab={activeTab} setActiveTab={setActiveTab}
          searchQuery={searchQuery} setSearchQuery={setSearchQuery} settings={settings}
          searchHits={searchHits}
          recordingState={recordingState}
          searchInputRef={searchInputRef}
          onSelectSearchHit={(hit) => {
            if (hit.itemKind === 'capture') {
              const found = captures.find((c) => c.id === hit.itemId);
              if (found) setEditorCapture(found); else setActiveTab('captures');
            } else if (hit.itemKind === 'recording') setActiveTab('recordings');
            else if (hit.itemKind === 'clipboard') setActiveTab('clipboard');
            else if (hit.itemKind === 'snippet') setActiveTab('snippets');
          }}
          onOpenQuickLauncher={() => setShowQuickLauncher(true)}
          onToggleTopPanel={() => setShowTopPanelMenu((v) => !v)}
          onToggleTheme={() => {
            const next = structuredClone(settings);
            next.general.theme = settings.general.theme === 'dark' ? 'light' : 'dark';
            void handleSaveSettings(next);
          }}
          onStartCapture={() => void startCaptureFlow('region')}
        />

        <main className="flex-1 px-5 py-7 sm:px-8 sm:py-9 lg:px-12 lg:py-10 max-w-[1360px] w-full mx-auto">
          {loading ? (
            <div className="space-y-10 py-2">
              <div className="h-28 rounded-[var(--radius-xl)] bg-[var(--color-bg-subtle)] animate-pulse" />
              <div className="grid grid-cols-1 gap-7 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="space-y-3">
                    <div className="aspect-[16/10] rounded-[var(--radius-lg)] bg-[var(--color-bg-subtle)] animate-pulse" />
                    <div className="h-4 w-2/3 rounded bg-[var(--color-bg-subtle)] animate-pulse" />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div key={activeTab} className="view-enter">
            <Suspense fallback={<ViewFallback />}>
              {activeTab === 'overview' && (
                <OverviewView
                  captures={captures} recordings={recordings} clipboard={clipboard}
                  onStartCapture={(mode) => void startCaptureFlow(mode)}
                  onOpenStitcher={() => setShowStitcher(true)}
                  onOpenRecordingTab={() => openQuickRecorder('screen')}
                  onOpenEditor={(cap) => setEditorCapture(cap)}
                  onOpenClipboardPopover={openQuickClipboard}
                  onCopyCapture={(cap) => void handleCopyCaptureImage(cap)}
                  onCopyClipboard={(clip) => void handleCopyClipboardEntry(clip)}
                  onNavigate={(t) => setActiveTab(t)}
                />
              )}

              {activeTab === 'captures' && (
                <CapturesLibraryView
                  captures={captures} trashedCaptures={trashedCaptures} collections={collections}
                  onStartCapture={(mode) => void startCaptureFlow(mode)}
                  onOpenStitcher={() => setShowStitcher(true)}
                  onOpenEditor={(cap) => setEditorCapture(cap)}
                  onPinCapture={(cap) => void handlePinCapture(cap)}
                  onCopyCapture={(cap) => void handleCopyCaptureImage(cap)}
                  onUpdateCapture={optimisticUpdateCapture}
                  onDeleteCapture={optimisticDeleteCapture}
                  onBatchCaptures={async (payload) => { const res = await api.batchCaptures(payload); await refreshCaptures(); notify(`Updated ${res.updatedCount} captures.`); }}
                  onAssignCollection={async (collectionId, captureId) => { await api.assignCollectionItem(collectionId, 'capture', captureId); await refreshCollections(); notify('Assigned capture to collection.'); }}
                  onRunLocalOcr={runRealOcrForCapture}
                  onOpenSettings={() => setActiveToolSettings('capture')}
                  onNotify={notify}
                />
              )}

              {activeTab === 'recordings' && (
                <ScreenRecordingStudio
                  recordings={recordings} settings={settings}
                  onSaveRecording={async (payload) => { const saved = await api.createRecording(payload); await refreshRecordings(); return saved; }}
                  onSaveRecordingBlob={async (blob, meta) => { const saved = await api.uploadRecordingBlob(blob, meta); await refreshRecordings(); return saved; }}
                  onUpdateRecording={async (id, patch) => { await api.updateRecording(id, patch); await refreshRecordings(); }}
                  onDeleteRecording={async (id) => { await api.deleteRecording(id, false); await refreshRecordings(); notify('Moved recording to trash.'); }}
                  onExportMp4={(id, codec, options) => api.exportRecordingMp4(id, codec, options)}
                  onExtractStillFrame={async (payload) => {
                    await api.createCapture({ title: payload.title, mode: 'region', dataUrl: payload.dataUrl, width: payload.width, height: payload.height, sourceApp: 'Screen Recording Studio', tags: ['video-frame'] });
                    await refreshCaptures();
                    notify('Saved video still frame to Captures Library.');
                  }}
                  onNotify={notify}
                  onOpenSettings={() => setActiveToolSettings('recording')}
                  onRecordingStateChange={setRecordingState}
                />
              )}

              {(activeTab === 'clipboard' || activeTab === 'snippets') && (
                <ClipboardManagerView
                  key={activeTab} items={clipboard} snippets={snippets} settings={settings}
                  initialTab={activeTab === 'snippets' ? 'snippets' : 'history'}
                  onAddClipboard={async (payload) => {
                    const res = await api.addClipboardItem(payload);
                    if (res.deduplicated) notify('Skipped duplicate consecutive clipboard entry.');
                    else if (res.skipped) notify('Skipped entry from excluded application.');
                    else notify('Saved entry to SQLite clipboard history.');
                    await refreshClipboard();
                  }}
                  onUpdateClipboard={optimisticUpdateClipboard}
                  onDeleteClipboard={optimisticDeleteClipboard}
                  onClearClipboard={async (keepPinned) => { await api.clearClipboard(keepPinned); await refreshClipboard(); notify('Cleared unpinned clipboard entries.'); }}
                  onMergeClipboard={async (ids) => { await api.mergeClipboard(ids); await refreshClipboard(); notify('Merged clipboard entries into a new item.'); }}
                  onImportClipboard={async (items) => { const res = await api.importClipboard(items); await refreshClipboard(); notify(`Imported ${res.imported} clipboard items.`); }}
                  onToggleMonitoring={async () => { const next = structuredClone(settings); next.clipboard.monitoringEnabled = !next.clipboard.monitoringEnabled; await handleSaveSettings(next); }}
                  onCreateSnippet={async (payload) => { await api.createSnippet(payload); await refreshSnippets(); }}
                  onDeleteSnippet={async (id) => { await api.deleteSnippet(id); await refreshSnippets(); }}
                  onOpenToolSettings={(tool) => setActiveToolSettings(tool)}
                  onNotify={notify}
                />
              )}

              {activeTab === 'collections' && (
                <CollectionsView
                  collections={collections} captures={captures} clipboard={clipboard}
                  onCreateCollection={async (payload) => { await api.createCollection(payload); await refreshCollections(); notify('Created collection.'); }}
                  onOpenEditor={(cap) => setEditorCapture(cap)}
                />
              )}

              {activeTab === 'workflows' && (
                <WorkflowsView
                  workflows={workflows} workflowRuns={workflowRuns} collections={collections}
                  onCreateWorkflow={async (payload) => { await api.createWorkflow(payload); await refreshWorkflows(); notify('Created workflow pipeline.'); }}
                  onUpdateWorkflow={async (id, patch) => { await api.updateWorkflow(id, patch); await refreshWorkflows(); notify('Updated workflow pipeline.'); }}
                  onDeleteWorkflow={async (id) => { await api.deleteWorkflow(id); await refreshWorkflows(); notify('Deleted workflow pipeline.'); }}
                  onDuplicateWorkflow={async (id) => { await api.duplicateWorkflow(id); await refreshWorkflows(); notify('Duplicated workflow pipeline.'); }}
                  onToggleWorkflow={async (id, enabled) => { await api.updateWorkflow(id, { enabled }); await refreshWorkflows(); }}
                  onRunWorkflow={async (id) => { const res = await api.runWorkflow(id); await refreshWorkflows(); notify(res.summary); }}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  settings={settings} diagnostics={diagnostics} backups={backups}
                  onSaveSettings={handleSaveSettings}
                  onResetSettings={async () => { const reset = await api.resetSettings(); setSettings(reset); notify('Restored default settings.'); }}
                  onRebuildFts={async () => { const res = await api.rebuildFts(); notify(`Rebuilt FTS5 index (${res.indexed} records).`); }}
                  onExportBackup={async () => { const res = await api.exportBackup(); await refreshBackups(); notify(`Backup saved: ${res.backupFile}`); }}
                  onRestoreBackup={async (fileName) => { const res = await api.restoreBackup(fileName); await loadAll(); notify(`Restored backup ${res.restoredFile} (${res.indexed} FTS records).`); }}
                  onCleanupStorage={async (opts) => {
                    const res = await api.cleanupStorage(opts);
                    await Promise.all([refreshCaptures(), refreshRecordings(), refreshClipboard(), refreshDiagnostics()]);
                    notify(`Cleaned ${res.removedFiles} orphan files and ${res.purgedRows} trashed items.`);
                  }}
                  onOptimizeStorage={async () => {
                    const res = await api.optimizeStorage();
                    await Promise.all([refreshCaptures(), refreshRecordings(), refreshDiagnostics()]);
                    if (res.savedBytes > 0) {
                      notify(
                        `Saved ${formatBytes(res.savedBytes)} (${res.optimizedCaptures} screenshots, ${res.optimizedRecordings} recordings, ${res.deduplicatedOriginals} duplicate originals removed).`,
                      );
                    } else {
                      notify('All media files are already optimally compressed.');
                    }
                  }}
                />
              )}
            </Suspense>
            </div>
          )}
        </main>
      </div>

      {captureOverlayMode && (
        <RegionCaptureOverlay
          mode={captureOverlayMode} settings={settings} externalSourceCanvas={liveSourceCanvas}
          onCancel={() => setCaptureOverlayMode(null)} onCommit={handleOverlayCommit}
        />
      )}

      <Suspense fallback={null}>
        {showStitcher && (
          <ScrollingStitchModal
            onClose={() => setShowStitcher(false)} onNotify={notify}
            onSaveStitched={async (payload) => {
              await api.createCapture({ title: payload.title, mode: 'region', dataUrl: payload.dataUrl, width: payload.width, height: payload.height, sourceApp: 'Scrolling Stitcher', tags: ['stitched', 'scrolling'] });
              await refreshCaptures();
            }}
          />
        )}

        {editorCapture && (
          <AnnotationEditorModal
            capture={editorCapture} settings={settings} onClose={() => setEditorCapture(null)}
            onSaveExport={async (captureId, payload: { title: string; exportedDataUrl: string; annotations: AnnotationObject[]; hasRedactions: boolean; width: number; height: number }) => {
              await api.updateCapture(captureId, payload);
              await refreshCaptures();
            }}
            onNotify={notify}
          />
        )}

        {floatingRecorderMode && (
          <FloatingRecordingModal
            initialMode={floatingRecorderMode}
            settings={settings}
            onSaveRecording={async (payload) => { const saved = await api.createRecording(payload); await refreshRecordings(); return saved; }}
            onSaveRecordingBlob={async (blob, meta) => { const saved = await api.uploadRecordingBlob(blob, meta); await refreshRecordings(); return saved; }}
            onOpenFullStudio={() => setActiveTab('recordings')}
            onOpenSettings={() => setActiveToolSettings('recording')}
            onClose={() => setFloatingRecorderMode(null)}
            onNotify={notify}
            onRecordingStateChange={setRecordingState}
          />
        )}
      </Suspense>

      {pinnedItem && (
        <FloatingPinWindow
          pinned={pinnedItem}
          defaultOpacity={settings.editor.floatingPinOpacity}
          onClose={() => setPinnedItem(null)}
          onCopy={async (url) => {
            const ok = await copyImageUrlToClipboard(url);
            notify(ok ? 'Copied pinned screenshot.' : 'Could not copy pinned screenshot in this browser context.');
          }}
        />
      )}
      {showClipboardPopover && (
        <QuickClipboardPopover
          items={clipboard}
          onClose={() => setShowClipboardPopover(false)}
          onCopy={(item) => void handleCopyClipboardEntry(item)}
          onCopyText={(text) => {
            if (window.omniDesktop?.copyText) void window.omniDesktop.copyText(text);
            else { try { void navigator.clipboard?.writeText(text); } catch { /* noop */ } }
            notify('Copied text to clipboard.');
          }}
          onUpdateItem={(id, textContent) => void optimisticUpdateClipboard(id, { textContent })}
          onTogglePin={(item) => void optimisticUpdateClipboard(item.id, { isPinned: !item.isPinned })}
          onDelete={(item) => void optimisticDeleteClipboard(item.id)}
          onOpenFullManager={() => setActiveTab('clipboard')}
          onOpenSettings={() => setActiveToolSettings('clipboard')}
        />
      )}

      {showTopPanelMenu && (
        <UbuntuTopPanelPopover
          settings={settings} recentCaptures={captures} recordingState={recordingState}
          recorderHidden={recorderHidden}
          micMuted={micMuted}
          onRecordingAction={(action) => {
            if (action === 'show') void window.omniDesktop?.setRecorderHidden?.(false);
            else if (action === 'hide') void window.omniDesktop?.setRecorderHidden?.(true, true);
            else void window.omniDesktop?.sendRecordingAction?.(action);
          }}
          onStartCapture={(mode) => void startCaptureFlow(mode)}
          onOpenRecording={(recMode) => openQuickRecorder(recMode)}
          onOpenClipboardPopover={openQuickClipboard}
          onToggleClipboardMonitoring={() => { const next = structuredClone(settings); next.clipboard.monitoringEnabled = !next.clipboard.monitoringEnabled; void handleSaveSettings(next); }}
          onOpenEditor={(cap) => setEditorCapture(cap)} onOpenSettings={() => setActiveTab('settings')} onClose={() => setShowTopPanelMenu(false)}
        />
      )}

      {showQuickLauncher && <QuickLauncherModal actions={commandActions} onClose={() => setShowQuickLauncher(false)} />}

      {recentThumbnail && (
        <CaptureToastThumbnail
          capture={recentThumbnail}
          durationSeconds={settings.capture.thumbnailOverlaySeconds}
          onCopy={(cap) => void handleCopyCaptureImage(cap)}
          onEdit={(cap) => setEditorCapture(cap)}
          onPin={(cap) => void handlePinCapture(cap)}
          onOcr={(cap) => void runRealOcrForCapture(cap)}
          onDelete={(cap) => void optimisticDeleteCapture(cap.id, false)}
          onClose={() => setRecentThumbnail(null)}
        />
      )}

      {ocrModal && (
        <OcrResultModal
          state={ocrModal}
          onCopy={(text) => {
            try { void navigator.clipboard?.writeText(text); } catch { /* Headless fallback */ }
            notify('Copied extracted text to clipboard.');
          }}
          onClose={() => setOcrModal(null)}
        />
      )}

      {activeToolSettings && (
        <ToolSettingsModal
          tool={activeToolSettings}
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => setActiveToolSettings(null)}
        />
      )}

      {toast && (
        <div
          role="status" aria-live="polite" data-testid="app-toast"
          className="toast-enter fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full bg-zinc-950/92 px-4 py-2 text-[12.5px] font-medium text-zinc-50 ring-1 ring-white/15 shadow-[0_14px_34px_-8px_rgba(0,0,0,0.48)] backdrop-blur-md"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>{toast}</span>
          <button
            type="button"
            onClick={clearToast}
            aria-label="Dismiss notification"
            className="ml-0.5 rounded-full p-0.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  );
}
