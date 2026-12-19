import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  Camera,
  Clipboard,
  Command,
  Eye,
  EyeOff,
  FileText,
  FolderHeart,
  LayoutGrid,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Power,
  Repeat,
  Settings,
  Square,
  Timer,
  Trash2,
  Video,
  Workflow,
  X,
} from 'lucide-react';
import type { AppSettings, CaptureItem, CaptureMode } from '../../shared/contracts';
import { formatDurationMs } from '../../shared/domainLogic';
import { Kbd } from '../../components/ui/Primitives';

export function UbuntuTopPanelPopover({
  settings,
  recentCaptures,
  recordingState,
  recorderHidden = false,
  micMuted = false,
  onRecordingAction,
  onStartCapture,
  onOpenRecording,
  onOpenClipboardPopover,
  onToggleClipboardMonitoring,
  onOpenEditor,
  onOpenSettings,
  onClose,
}: {
  settings: AppSettings;
  recentCaptures: CaptureItem[];
  recordingState: { status: string; elapsedMs: number };
  recorderHidden?: boolean;
  micMuted?: boolean;
  onRecordingAction?: (action: 'pause-resume' | 'stop' | 'discard' | 'show' | 'hide' | 'toggle-mic') => void;
  onStartCapture: (mode: CaptureMode) => void;
  onOpenRecording: (mode: 'screen' | 'audio_only') => void;
  onOpenClipboardPopover: () => void;
  onToggleClipboardMonitoring: () => void;
  onOpenEditor: (cap: CaptureItem) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}) {
  const isRecording = recordingState.status === 'recording' || recordingState.status === 'paused';
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target || menuRef.current?.contains(target)) return;
      if ((target as Element).closest?.('[data-testid="top-panel-trigger"]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [onClose]);

  if (isRecording) {
    return (
      <div
        ref={menuRef}
        className="modal-enter fixed right-4 top-[68px] z-40 w-[304px] overflow-hidden rounded-[var(--radius-xl)] bg-[var(--color-bg-elevated)] p-2.5 shadow-[var(--shadow-surface-lg)] ring-1 ring-[var(--color-border-default)]"
        role="menu"
        aria-label="Recording Controls"
        data-testid="top-panel-menu"
      >
        <div className="flex items-center justify-between px-1.5 pb-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">
            <span className={`h-2 w-2 rounded-full ${recordingState.status === 'paused' ? 'bg-amber-500' : 'bg-rose-500 animate-pulse'}`} />
            {recordingState.status === 'paused' ? 'Paused' : 'Recording'}
          </span>
          <span className="font-mono text-[12px] font-semibold tabular-nums text-[var(--color-text-primary)]">
            {formatDurationMs(recordingState.elapsedMs)}
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                if (onRecordingAction) onRecordingAction('pause-resume');
              }}
              className="flex items-center justify-center gap-1.5 rounded-[9px] bg-[var(--color-bg-subtle)] px-2.5 py-2 text-[12px] font-medium text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)] transition-colors hover:bg-[var(--color-bg-muted)]"
            >
              {recordingState.status === 'paused' ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5" />}
              {recordingState.status === 'paused' ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                if (onRecordingAction) onRecordingAction('stop');
              }}
              className="flex items-center justify-center gap-1.5 rounded-[9px] bg-rose-600 px-2.5 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-rose-500"
            >
              <Square className="h-3 w-3 fill-current" />
              Finish & Save
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                if (onRecordingAction) onRecordingAction('toggle-mic');
              }}
              className={`flex items-center justify-center gap-1 rounded-[8px] px-1.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                micMuted
                  ? 'bg-rose-500/15 text-rose-500'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              {micMuted ? 'Unmute' : 'Mute'}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                if (onRecordingAction) onRecordingAction(recorderHidden ? 'show' : 'hide');
                else onOpenRecording('screen');
              }}
              className="flex items-center justify-center gap-1 rounded-[8px] px-1.5 py-1.5 text-[11.5px] font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              {recorderHidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {recorderHidden ? 'Show' : 'Hide'}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                if (onRecordingAction) onRecordingAction('discard');
              }}
              className="flex items-center justify-center gap-1 rounded-[8px] px-1.5 py-1.5 text-[11.5px] font-medium text-[var(--color-error-text)] transition-colors hover:bg-[var(--color-error-subtle)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Discard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={menuRef}
      className="modal-enter fixed right-4 top-[68px] z-40 w-[332px] overflow-hidden rounded-[var(--radius-xl)] bg-[var(--color-bg-elevated)] p-2 shadow-[var(--shadow-surface-lg)] ring-1 ring-[var(--color-border-default)]"
      role="menu"
      aria-label="Ubuntu Top Panel Quick Menu"
      data-testid="top-panel-menu"
    >
      <div className="flex items-center justify-between px-2.5 py-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">Screenshot</span>
        <span className="font-mono text-[10px] text-[var(--color-text-muted)]">Tray / Indicator</span>
      </div>
      <div className="space-y-0.5">
        {(
          [
            ['region', 'Take Screenshot (Region)', settings.hotkeys.captureRegion, <Camera key="r" className="h-3.5 w-3.5 text-[var(--color-primary-text)]" />],
            ['window', 'Capture Active Window', '', <Monitor key="w" className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />],
            ['fullscreen', 'Capture Full Desktop', settings.hotkeys.captureFullscreen, <Monitor key="f" className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />],
            ['delayed', `Delayed Capture (${settings.capture.delaySeconds || 3}s)`, '', <Timer key="d" className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />],
            ['last_region', 'Capture Last Region', settings.hotkeys.captureLastRegion, <Repeat key="l" className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />],
          ] as Array<[CaptureMode, string, string, React.ReactNode]>
        ).map(([mode, label, hotkey, icon]) => (
          <button
            key={mode}
            type="button"
            onClick={() => {
              onClose();
              onStartCapture(mode);
            }}
            className="flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2.5 py-2 text-[12.5px] font-medium text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-subtle)]"
          >
            <span className="inline-flex items-center gap-2.5">
              {icon}
              {label}
            </span>
            {hotkey && <Kbd>{hotkey}</Kbd>}
          </button>
        ))}
      </div>

      <div className="my-1.5 border-t border-[var(--color-border-subtle)]" />
      <div className="flex items-center justify-between px-2.5 py-1">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">Recording</span>
      </div>
      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenRecording('screen');
        }}
        className="flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2.5 py-2 text-[12.5px] font-medium text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-subtle)]"
      >
        <span className="inline-flex items-center gap-2.5">
          <Video className="h-3.5 w-3.5 text-[var(--color-error-text)]" />
          Start Screen Recording
        </span>
        <Kbd>{settings.hotkeys.startRecording}</Kbd>
      </button>
      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenRecording('audio_only');
        }}
        className="flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2.5 py-2 text-[12.5px] font-medium text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-subtle)]"
      >
        <span className="inline-flex items-center gap-2.5">
          <Mic className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
          Audio-Only Voice Note
        </span>
      </button>

      <div className="my-1.5 border-t border-[var(--color-border-subtle)]" />
      <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">
        Clipboard
      </div>
      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenClipboardPopover();
        }}
        className="flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2.5 py-2 text-[12.5px] font-medium text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-subtle)]"
      >
        <span className="inline-flex items-center gap-2.5">
          <Clipboard className="h-3.5 w-3.5 text-[var(--color-accent-text)]" />
          Quick Clipboard History
        </span>
        <Kbd>{settings.hotkeys.clipboardPopover}</Kbd>
      </button>
      <button
        type="button"
        onClick={() => {
          onToggleClipboardMonitoring();
          onClose();
        }}
        className="flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2.5 py-2 text-[12.5px] font-medium text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-subtle)]"
      >
        <span className="inline-flex items-center gap-2.5">
          {settings.clipboard.monitoringEnabled ? <Pause className="h-3.5 w-3.5 text-[var(--color-text-muted)]" /> : <Play className="h-3.5 w-3.5 text-[var(--color-success)]" />}
          {settings.clipboard.monitoringEnabled ? 'Pause Clipboard Monitor' : 'Resume Clipboard Monitor'}
        </span>
      </button>

      {recentCaptures.length > 0 && (
        <>
          <div className="my-1.5 border-t border-[var(--color-border-subtle)]" />
          <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">
            Recent Captures
          </div>
          {recentCaptures.slice(0, 3).map((cap) => (
            <button
              key={cap.id}
              type="button"
              onClick={() => {
                onClose();
                onOpenEditor(cap);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[12px] text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              <span className="truncate">{cap.title}</span>
              <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--color-text-muted)]">{cap.width}×{cap.height}</span>
            </button>
          ))}
        </>
      )}

      <div className="my-1.5 border-t border-[var(--color-border-subtle)]" />
      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={onClose}
          className="flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-[12px] font-medium text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-subtle)]"
        >
          <AppWindow className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
          Focus App
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
          className="flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-[12px] font-medium text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-subtle)]"
        >
          <Settings className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
          Preferences
        </button>
      </div>
      <div className="mt-1.5 flex items-center justify-between rounded-[var(--radius-sm)] bg-[var(--color-bg-subtle)] px-2.5 py-1.5 text-[10.5px] text-[var(--color-text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <Power className="h-3 w-3 text-[var(--color-success)]" />
          Policy: {settings.general.closeToTray ? 'Close to Tray' : 'Quit on Close'}
        </span>
      </div>
    </div>
  );
}

export interface CommandPaletteAction {
  id: string;
  label: string;
  group: string;
  shortcut?: string;
  run: () => void;
}

function groupIcon(group: string) {
  switch (group) {
    case 'Capture':
      return <Camera className="h-4 w-4 text-[var(--color-primary-text)]" />;
    case 'Recording':
      return <Video className="h-4 w-4 text-[var(--color-error-text)]" />;
    case 'Clipboard':
      return <Clipboard className="h-4 w-4 text-[var(--color-accent-text)]" />;
    case 'Workflows':
      return <Workflow className="h-4 w-4 text-amber-500" />;
    case 'Navigate':
      return <LayoutGrid className="h-4 w-4 text-[var(--color-text-muted)]" />;
    case 'Library':
      return <FolderHeart className="h-4 w-4 text-[var(--color-info-text)]" />;
    case 'Snippets':
      return <FileText className="h-4 w-4 text-[var(--color-text-muted)]" />;
    default:
      return <Settings className="h-4 w-4 text-[var(--color-text-muted)]" />;
  }
}

export function QuickLauncherModal({
  actions,
  onClose,
}: {
  actions: CommandPaletteAction[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return actions.filter((a) => !q || a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q));
  }, [actions, query]);

  const safeActiveIdx = filtered.length === 0 ? 0 : Math.min(activeIdx, filtered.length - 1);

  useEffect(() => {
    itemRefs.current[safeActiveIdx]?.scrollIntoView({ block: 'nearest' });
  }, [safeActiveIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && filtered[safeActiveIdx]) {
        e.preventDefault();
        filtered[safeActiveIdx].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filtered, safeActiveIdx, onClose]);

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-[var(--color-overlay-scrim)] backdrop-blur-[4px] pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Launcher Command Palette"
      data-testid="quick-launcher-modal"
    >
      <div className="modal-enter w-full max-w-xl overflow-hidden rounded-[var(--radius-xl)] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-surface-lg)] ring-1 ring-[var(--color-border-default)]">
        <div className="flex items-center gap-3 border-b border-[var(--color-border-subtle)] px-4 py-3.5">
          <Command className="h-4 w-4 shrink-0 text-[var(--color-primary-text)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Run any capture, recording, clipboard, or navigation command…"
            aria-label="Quick launcher command search"
            className="flex-1 bg-transparent text-[14px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick launcher"
            className="rounded-[6px] p-1 text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-1.5 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13.5px] text-[var(--color-text-muted)]">
              No matching commands for &ldquo;{query.trim()}&rdquo;
            </div>
          ) : (
            filtered.map((act, idx) => (
              <button
                key={act.id}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  act.run();
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-left transition-colors ${
                  idx === safeActiveIdx
                    ? 'bg-[var(--color-primary-subtle)] text-[var(--color-text-primary)]'
                    : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--color-bg-surface)] ring-1 ring-[var(--color-border-subtle)]">
                    {groupIcon(act.group)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-medium text-[var(--color-text-primary)]">{act.label}</p>
                    <p className="text-[11px] text-[var(--color-text-muted)]">{act.group}</p>
                  </div>
                </div>
                {act.shortcut && <Kbd>{act.shortcut}</Kbd>}
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/45 px-4 py-2 text-[11px] text-[var(--color-text-muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1"><Kbd>↑↓</Kbd> Navigate</span>
            <span className="inline-flex items-center gap-1"><Kbd>↵</Kbd> Run</span>
            <span className="inline-flex items-center gap-1"><Kbd>Esc</Kbd> Close</span>
          </div>
          <span className="font-mono tabular-nums">{filtered.length} commands</span>
        </div>
      </div>
    </div>
  );
}
