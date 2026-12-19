import React, { useCallback, useEffect, useState } from 'react';
import { Copy, GripHorizontal, PinOff, X } from 'lucide-react';
import { DEFAULT_APP_SETTINGS, type AppSettings, type CaptureMode, type ClipboardItem, type RecordingMode } from '../../shared/contracts';
import { buildCaptureFilename } from '../../shared/domainLogic';
import { api } from '../../lib/api';
import { RegionCaptureOverlay, type OverlayCommitPayload } from '../capture/RegionCaptureOverlay';
import { FloatingRecordingModal } from '../recording/FloatingRecordingModal';
import { QuickClipboardPopover } from '../clipboard/QuickClipboardPopover';

function loadImageToCanvas(dataUrl: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      // Preserve full native physical pixels (e.g. 3072x1728 on HiDPI displays) with zero downscale blur
      const natW = img.naturalWidth || window.innerWidth || 1440;
      const natH = img.naturalHeight || window.innerHeight || 900;
      const canvas = document.createElement('canvas');
      canvas.width = natW;
      canvas.height = natH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('Canvas 2D context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, natW, natH);
      resolve(canvas);
    };
    img.onerror = () => reject(new Error('Failed to decode desktop snapshot'));
    img.src = dataUrl;
  });
}

function useDesktopSettings(): [AppSettings, React.Dispatch<React.SetStateAction<AppSettings>>, boolean] {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getSettings()
      .then((s) => {
        if (active) {
          setSettings(s);
          const root = document.documentElement;
          const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
          const useDark = s.general.theme === 'dark' || (s.general.theme === 'system' && prefersDark);
          root.classList.toggle('dark', useDark);
          root.classList.toggle('reduce-motion', s.general.reduceMotion);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return [settings, setSettings, loaded];
}

export function StandaloneCaptureApp() {
  const params = new URLSearchParams(window.location.search);
  const modeParam = params.get('mode');
  const isPickRegion = modeParam === 'pick-region';
  const mode: CaptureMode =
    modeParam === 'fullscreen' ? 'fullscreen' : modeParam === 'last_region' ? 'last_region' : 'region';
  const snapId = params.get('snapId') || '';

  const [settings, setSettings, settingsReady] = useDesktopSettings();
  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [snapshotReady, setSnapshotReady] = useState(false);

  useEffect(() => {
    let active = true;
    const bridge = window.omniDesktop;
    if (!bridge?.getPendingSnapshot || !snapId) {
      setSnapshotReady(true);
      return;
    }
    bridge
      .getPendingSnapshot(snapId)
      .then(async (snap) => {
        if (!active) return;
        if (snap?.dataUrl) {
          const canvas = await loadImageToCanvas(snap.dataUrl);
          if (active) setSourceCanvas(canvas);
        }
      })
      .catch(() => {
        // Fallback to overlay default canvas if snapshot decode failed
      })
      .finally(() => {
        if (active) setSnapshotReady(true);
      });
    return () => {
      active = false;
    };
  }, [snapId]);

  const closeOverlay = useCallback(() => {
    if (isPickRegion) {
      void window.omniDesktop?.submitRecordingRegion?.(null);
    }
    if (window.omniDesktop?.closeCurrentWindow) {
      void window.omniDesktop.closeCurrentWindow();
    } else {
      window.close();
    }
  }, [isPickRegion]);

  const handleCommit = useCallback(
    async (payload: OverlayCommitPayload) => {
      if (isPickRegion) {
        const vw = window.innerWidth || 1440;
        const vh = window.innerHeight || 900;
        await window.omniDesktop?.submitRecordingRegion?.({
          x: payload.selectionRect.x,
          y: payload.selectionRect.y,
          width: payload.selectionRect.width,
          height: payload.selectionRect.height,
          displayWidth: vw,
          displayHeight: vh,
        });
        void window.omniDesktop?.closeCurrentWindow?.();
        return;
      }

      const title = buildCaptureFilename(
        settings.capture.filenameTemplate,
        payload.mode,
        settings.capture.outputFormat,
      ).replace(/\.[^.]+$/, '');

      let ocrText = payload.hasRedactions ? 'Composed capture with applied privacy masks' : '';
      if (payload.action === 'ocr') {
        const ocrRes = await api.extractOcr({ dataUrl: payload.dataUrl }).catch(() => null);
        if (ocrRes?.text) {
          ocrText = ocrRes.text;
          await window.omniDesktop?.copyText?.(ocrRes.text);
        }
      }

      const created = await api.createCapture({
        title,
        mode: payload.mode,
        dataUrl: payload.dataUrl,
        originalDataUrl: payload.originalDataUrl,
        width: payload.width,
        height: payload.height,
        hasRedactions: payload.hasRedactions,
        annotations: payload.annotations,
        ocrText,
        tags: payload.hasRedactions ? ['redacted', payload.mode] : [payload.mode],
      });

      if (settings.capture.rememberLastRegion) {
        const nextSettings = structuredClone(settings);
        nextSettings.capture.lastRegion = payload.selectionRect;
        setSettings(await api.saveSettings(nextSettings).catch(() => settings));
      }

      if (payload.action === 'copy') {
        await window.omniDesktop?.copyImageDataUrl?.(payload.dataUrl);
        await window.omniDesktop?.showNotification?.('Screenshot copied', 'Copied region to clipboard and saved to library.');
      } else if (payload.action === 'save_file' && window.omniDesktop?.saveCaptureFile) {
        const ext = settings.capture.outputFormat === 'jpeg' ? 'jpg' : settings.capture.outputFormat === 'webp' ? 'webp' : 'png';
        const res = await window.omniDesktop.saveCaptureFile({ filename: `${title}.${ext}`, dataUrl: payload.dataUrl });
        if (res.ok && res.filePath) {
          await window.omniDesktop?.showNotification?.('Screenshot saved to Pictures', res.filePath);
        } else {
          await window.omniDesktop?.showNotification?.('Save failed', res.error || 'Could not save file to ~/Pictures/OmniCapture.');
        }
      } else if (payload.action === 'save') {
        await window.omniDesktop?.showNotification?.('Screenshot saved', `${created.title} saved to OmniCapture library.`);
      } else if (payload.action === 'ocr') {
        await window.omniDesktop?.showNotification?.(
          ocrText ? 'OCR text copied' : 'OCR complete',
          ocrText ? 'Extracted text copied to clipboard.' : 'No readable text detected in region.',
        );
      } else if (payload.action === 'pin') {
        await window.omniDesktop?.openPinWindow?.({
          id: created.id,
          title: created.title,
          dataUrl: payload.dataUrl,
          width: payload.width,
          height: payload.height,
        });
      } else if (payload.action === 'edit') {
        await window.omniDesktop?.openMainWindow?.({ id: 'edit-capture', captureId: created.id });
      }

      closeOverlay();
    },
    [isPickRegion, settings, setSettings, closeOverlay],
  );

  if (!settingsReady || !snapshotReady) {
    return <div className="h-screen w-screen bg-slate-950" />;
  }

  return (
    <RegionCaptureOverlay
      mode={mode}
      settings={settings}
      pickRegionOnly={isPickRegion}
      externalSourceCanvas={sourceCanvas}
      onCancel={closeOverlay}
      onCommit={handleCommit}
    />
  );
}

export function StandaloneRecorderApp() {
  const params = new URLSearchParams(window.location.search);
  const modeParam = params.get('mode');
  const initialMode: RecordingMode =
    modeParam === 'region' || modeParam === 'window' || modeParam === 'audio_only' ? modeParam : 'screen';

  const [settings, , ready] = useDesktopSettings();

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, []);

  const handleStatusChange = useCallback((nextStatus: string) => {
    if (!window.omniDesktop?.resizeCurrentWindow) return;
    if (nextStatus === 'recording' || nextStatus === 'paused' || nextStatus === 'finalizing') {
      void window.omniDesktop.resizeCurrentWindow(364, 122);
    } else {
      void window.omniDesktop.resizeCurrentWindow(384, 388);
    }
  }, []);

  const closeRecorder = useCallback(() => {
    if (window.omniDesktop?.closeCurrentWindow) {
      void window.omniDesktop.closeCurrentWindow();
    } else {
      window.close();
    }
  }, []);

  if (!ready) return null;

  return (
    <div className="p-2 bg-transparent">
      <FloatingRecordingModal
        standalone
        initialMode={initialMode}
        settings={settings}
        onStatusChange={handleStatusChange}
        onSaveRecording={async (payload) => {
          const saved = await api.createRecording(payload);
          await window.omniDesktop?.showNotification?.('Recording saved', `${saved.title} saved to OmniCapture library.`);
          return saved;
        }}
        onSaveRecordingBlob={async (blob, meta) => {
          const saved = await api.uploadRecordingBlob(blob, meta);
          await window.omniDesktop?.showNotification?.('Recording saved', `${saved.title} (${Math.max(1, Math.round(saved.fileSizeBytes / 1024))} KB)`);
          return saved;
        }}
        onOpenFullStudio={() => {
          void window.omniDesktop?.openMainWindow?.({ id: 'open-tab', tab: 'recordings' });
        }}
        onNotify={(msg) => {
          void window.omniDesktop?.showNotification?.('OmniCapture Recorder', msg);
        }}
        onClose={closeRecorder}
      />
    </div>
  );
}

export function StandalonePinApp() {
  const pinId = new URLSearchParams(window.location.search).get('pinId') || '';
  const [payload, setPayload] = useState<{ id: string; title: string; dataUrl: string; width: number; height: number } | null>(null);
  const [opacity, setOpacity] = useState(0.98);

  useEffect(() => {
    let active = true;
    window.omniDesktop?.getPinPayload?.(pinId).then((res) => {
      if (active && res) setPayload(res);
    });
    return () => {
      active = false;
    };
  }, [pinId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void window.omniDesktop?.closeCurrentWindow?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!payload) return <div className="h-screen w-screen bg-slate-950" />;

  return (
    <div
      style={{ opacity }}
      className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--color-bg-surface)] ring-1 ring-[var(--color-border-strong)]"
    >
      <div
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        className="flex shrink-0 cursor-grab items-center justify-between border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] px-2.5 py-1.5 text-xs"
      >
        <div className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--color-text-primary)]">
          <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--color-text-muted)]" />
          <span className="truncate">{payload.title}</span>
        </div>
        <div
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className="flex shrink-0 items-center gap-1"
        >
          <input
            type="range"
            min={0.35}
            max={1}
            step={0.05}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
            aria-label="Pin opacity"
            className="w-16 accent-[var(--color-primary)]"
          />
          <button
            type="button"
            onClick={() => {
              void window.omniDesktop?.copyImageDataUrl?.(payload.dataUrl).then(() => {
                void window.omniDesktop?.showNotification?.('Pinned image copied', payload.title);
              });
            }}
            aria-label="Copy pinned image"
            className="rounded p-1 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)]"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void window.omniDesktop?.closeCurrentWindow?.()}
            aria-label="Close pin"
            className="rounded p-1 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)]"
          >
            <PinOff className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void window.omniDesktop?.closeCurrentWindow?.()}
            aria-label="Dismiss pinned screenshot"
            className="rounded p-1 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center overflow-hidden bg-slate-950 p-1">
        <img src={payload.dataUrl} alt={payload.title} className="max-h-full max-w-full object-contain" />
      </div>
    </div>
  );
}

export function StandaloneClipboardApp() {
  const [items, setItems] = useState<ClipboardItem[]>([]);
  useDesktopSettings();

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    api.listClipboard().then(setItems).catch(() => {});
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, []);

  useEffect(() => {
    if (!window.omniDesktop?.onDesktopCommand) return;
    return window.omniDesktop.onDesktopCommand((cmd) => {
      if (cmd.id === 'clipboard-updated') {
        api.listClipboard().then(setItems).catch(() => {});
      }
    });
  }, []);

  const closePopover = useCallback(() => {
    void window.omniDesktop?.closeCurrentWindow?.();
  }, []);

  return (
    <div className="h-screen w-screen p-2 bg-transparent">
      <QuickClipboardPopover
        standalone
        items={items}
        onClose={closePopover}
        onCopy={(item) => {
          if (item.imageDataUrl) {
            void window.omniDesktop?.copyImageDataUrl?.(item.imageDataUrl);
          } else {
            void window.omniDesktop?.copyText?.(item.textContent);
          }
          void window.omniDesktop?.showNotification?.('Copied to clipboard', item.textContent.slice(0, 64) || 'Image item');
          closePopover();
        }}
        onCopyText={(text) => {
          void window.omniDesktop?.copyText?.(text);
          void window.omniDesktop?.showNotification?.('Copied to clipboard', text.slice(0, 64));
          closePopover();
        }}
        onUpdateItem={(id, textContent) => {
          setItems((prev) => prev.map((c) => (c.id === id ? { ...c, textContent } : c)));
          void api.updateClipboardItem(id, { textContent }).catch(() => {
            api.listClipboard().then(setItems).catch(() => {});
          });
        }}
        onTogglePin={(item) => {
          const nextPinned = !item.isPinned;
          setItems((prev) => prev.map((c) => (c.id === item.id ? { ...c, isPinned: nextPinned } : c)));
          void api.updateClipboardItem(item.id, { isPinned: nextPinned }).catch(() => {
            api.listClipboard().then(setItems).catch(() => {});
          });
        }}
        onDelete={(item) => {
          setItems((prev) => prev.filter((c) => c.id !== item.id));
          void api.deleteClipboardItem(item.id).catch(() => {
            api.listClipboard().then(setItems).catch(() => {});
          });
        }}
        onOpenFullManager={() => {
          void window.omniDesktop?.openMainWindow?.({ id: 'open-tab', tab: 'clipboard' });
          closePopover();
        }}
      />
    </div>
  );
}
