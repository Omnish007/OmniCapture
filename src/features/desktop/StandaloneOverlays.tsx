import React, { useCallback, useEffect, useState } from 'react';
import { Copy, GripHorizontal, X } from 'lucide-react';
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

  const handleLayoutChange = useCallback((dims: { width: number; height: number; anchorRight?: boolean }) => {
    if (!window.omniDesktop?.resizeCurrentWindow) return;
    void window.omniDesktop.resizeCurrentWindow(dims.width, dims.height, Boolean(dims.anchorRight));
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
        onLayoutChange={handleLayoutChange}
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
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    let active = true;
    window.omniDesktop?.getPinPayload?.(pinId).then((res) => {
      if (active && res) setPayload(res);
    });
    return () => {
      active = false;
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, [pinId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void window.omniDesktop?.closeCurrentWindow?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!payload) return null;

  return (
    <div className="h-screen w-screen p-1.5 bg-transparent">
      <div
        style={{ opacity, WebkitAppRegion: 'drag' } as React.CSSProperties}
        className="group relative flex h-full w-full cursor-grab items-center justify-center overflow-hidden rounded-[14px] bg-zinc-950/90 shadow-[0_18px_46px_-10px_rgba(0,0,0,0.68)] ring-1 ring-white/15 active:cursor-grabbing"
      >
        <img
          src={payload.dataUrl}
          alt={payload.title}
          draggable={false}
          className="h-full w-full select-none object-contain"
        />

        {/* Auto-hiding minimal floating hover glass header */}
        <div
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
          className="pointer-events-none absolute inset-x-2 top-2 flex items-center justify-between gap-2 rounded-full bg-zinc-950/80 px-2.5 py-1 text-zinc-100 opacity-0 shadow-lg ring-1 ring-white/15 backdrop-blur-md transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
        >
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium">
            <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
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
              title={`Opacity ${Math.round(opacity * 100)}%`}
              className="h-1 w-14 cursor-pointer accent-blue-400"
            />
            <button
              type="button"
              onClick={() => {
                void window.omniDesktop?.copyImageDataUrl?.(payload.dataUrl).then(() => {
                  void window.omniDesktop?.showNotification?.('Pinned image copied', payload.title);
                });
              }}
              aria-label="Copy pinned image"
              title="Copy image"
              className="flex h-6 w-6 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-white/15 hover:text-white"
            >
              <Copy className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void window.omniDesktop?.closeCurrentWindow?.()}
              aria-label="Dismiss pinned screenshot"
              title="Close (Esc)"
              className="flex h-6 w-6 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-rose-500/80 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function StandaloneClipboardApp() {
  const [items, setItems] = useState<ClipboardItem[]>([]);
  const [keepOpen, setKeepOpen] = useState(false);
  const resizeDragRef = React.useRef<{ sx: number; sy: number; w: number; h: number } | null>(null);
  const resizeRafRef = React.useRef<number | null>(null);
  const latestSizeRef = React.useRef<{ w: number; h: number } | null>(null);
  useDesktopSettings();

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    api.listClipboard().then(setItems).catch(() => {});
    return () => {
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = null;
      }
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
    void window.omniDesktop?.setClipboardKeepOpen?.(false);
    void window.omniDesktop?.closeCurrentWindow?.();
  }, []);

  const toggleKeepOpen = useCallback(() => {
    setKeepOpen((prev) => {
      const next = !prev;
      void window.omniDesktop?.setClipboardKeepOpen?.(next);
      return next;
    });
  }, []);

  const startCornerResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    resizeDragRef.current = {
      sx: e.screenX,
      sy: e.screenY,
      w: window.outerWidth || window.innerWidth || 420,
      h: window.outerHeight || window.innerHeight || 540,
    };
  };

  const moveCornerResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = resizeDragRef.current;
    if (!start) return;
    const nextW = Math.max(320, Math.round(start.w + (e.screenX - start.sx)));
    const nextH = Math.max(320, Math.round(start.h + (e.screenY - start.sy)));
    latestSizeRef.current = { w: nextW, h: nextH };
    if (resizeRafRef.current !== null) return;
    resizeRafRef.current = window.requestAnimationFrame(() => {
      resizeRafRef.current = null;
      const sz = latestSizeRef.current;
      if (sz) void window.omniDesktop?.resizeCurrentWindow?.(sz.w, sz.h);
    });
  };

  const endCornerResize = () => {
    resizeDragRef.current = null;
    if (latestSizeRef.current) {
      void window.omniDesktop?.resizeCurrentWindow?.(latestSizeRef.current.w, latestSizeRef.current.h);
    }
  };

  return (
    <div className="relative h-screen w-screen p-2 bg-transparent">
      <QuickClipboardPopover
        standalone
        autoCloseOnSelect={false}
        keepOpen={keepOpen}
        onToggleKeepOpen={toggleKeepOpen}
        items={items}
        onClose={closePopover}
        onCopy={(item) => {
          const payload = item.imageDataUrl
            ? { imageDataUrl: item.imageDataUrl, closeWindow: !keepOpen }
            : { text: item.textContent, closeWindow: !keepOpen };
          if (window.omniDesktop?.copyAndPasteClipboard) {
            void window.omniDesktop.copyAndPasteClipboard(payload).then((res) => {
              if (keepOpen && res.copied) {
                void window.omniDesktop?.showNotification?.('Copied to clipboard', item.textContent.slice(0, 64) || 'Image item');
              }
            });
          } else {
            if (item.imageDataUrl) void window.omniDesktop?.copyImageDataUrl?.(item.imageDataUrl);
            else void window.omniDesktop?.copyText?.(item.textContent);
            if (!keepOpen) closePopover();
          }
        }}
        onCopyText={(text) => {
          if (window.omniDesktop?.copyAndPasteClipboard) {
            void window.omniDesktop.copyAndPasteClipboard({ text, closeWindow: !keepOpen }).then((res) => {
              if (keepOpen && res.copied) {
                void window.omniDesktop?.showNotification?.('Copied to clipboard', text.slice(0, 64));
              }
            });
          } else {
            void window.omniDesktop?.copyText?.(text);
            if (!keepOpen) closePopover();
          }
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

      {/* Bottom-right manual resize grip (persists size across every launch) */}
      <div
        role="separator"
        aria-label="Resize clipboard window"
        data-testid="clipboard-resize-handle"
        title="Drag to resize (size is remembered)"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        onPointerDown={startCornerResize}
        onPointerMove={moveCornerResize}
        onPointerUp={endCornerResize}
        onPointerCancel={endCornerResize}
        className="absolute bottom-2.5 right-2.5 z-20 flex h-5 w-5 cursor-nwse-resize items-end justify-end p-1 text-[var(--color-text-muted)]/65 transition-colors hover:text-[var(--color-primary)]"
      >
        <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden="true">
          <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
}
