import React, { useState } from 'react';
import {
  ArrowRight,
  Camera,
  Clipboard,
  Code2,
  Copy,
  Edit3,
  Film,
  Folder,
  FolderPlus,
  Layers,
  Link2,
  Monitor,
  Repeat,
  ShieldCheck,
  Type,
  Video,
} from 'lucide-react';
import type {
  CaptureItem,
  CaptureMode,
  ClipboardItem,
  CollectionItem,
  RecordingItem,
} from '../../shared/contracts';
import { formatBytes, formatDurationMs } from '../../shared/domainLogic';
import { Button, EmptyState, Kbd, SectionHeader } from '../../components/ui/Primitives';

export { CapturesLibraryView } from './CapturesLibraryView';

function clipTypeIcon(clip: ClipboardItem) {
  if (clip.contentType === 'color') {
    return (
      <span
        className="h-4 w-4 rounded-[5px] ring-1 ring-[var(--color-border-strong)]"
        style={{ backgroundColor: clip.textContent.trim() }}
      />
    );
  }
  if (clip.contentType === 'code') return <Code2 className="h-4 w-4 text-[var(--color-accent-text)]" />;
  if (clip.contentType === 'link') return <Link2 className="h-4 w-4 text-[var(--color-primary-text)]" />;
  if (clip.imageDataUrl) return <Camera className="h-4 w-4 text-[var(--color-info-text)]" />;
  return <Type className="h-4 w-4 text-[var(--color-text-muted)]" />;
}

export const OverviewView = React.memo(function OverviewView({
  captures,
  recordings,
  clipboard,
  onStartCapture,
  onOpenStitcher,
  onOpenRecordingTab,
  onOpenEditor,
  onOpenClipboardPopover,
  onCopyCapture,
  onCopyClipboard,
  onNavigate,
}: {
  captures: CaptureItem[];
  recordings: RecordingItem[];
  clipboard: ClipboardItem[];
  onStartCapture: (mode: CaptureMode) => void;
  onOpenStitcher: () => void;
  onOpenRecordingTab: () => void;
  onOpenEditor: (cap: CaptureItem) => void;
  onOpenClipboardPopover: () => void;
  onCopyCapture: (cap: CaptureItem) => void;
  onCopyClipboard: (clip: ClipboardItem) => void;
  onNavigate: (tab: 'captures' | 'recordings' | 'clipboard') => void;
}) {
  const secondaryActions: Array<{
    id: string;
    label: string;
    hint: string;
    shortcut?: string;
    icon: React.ReactNode;
    onClick: () => void;
  }> = [
    { id: 'window', label: 'Active Window', hint: 'Snap focused app', icon: <Monitor className="h-4 w-4" />, onClick: () => onStartCapture('window') },
    { id: 'fullscreen', label: 'Full Screen', hint: 'Entire desktop', shortcut: 'Ctrl+Alt+F', icon: <Camera className="h-4 w-4" />, onClick: () => onStartCapture('fullscreen') },
    { id: 'last', label: 'Last Region', hint: 'Instant repeat', shortcut: 'Ctrl+Alt+E', icon: <Repeat className="h-4 w-4" />, onClick: () => onStartCapture('last_region') },
    { id: 'stitch', label: 'Scrolling Stitch', hint: 'Merge frames', icon: <Layers className="h-4 w-4" />, onClick: onOpenStitcher },
    { id: 'record', label: 'Record Screen', hint: 'Floating HUD', shortcut: 'Ctrl+Alt+R', icon: <Video className="h-4 w-4" />, onClick: onOpenRecordingTab },
    { id: 'clipboard', label: 'Quick Clipboard', hint: 'Search history', shortcut: 'Ctrl+Alt+H', icon: <Clipboard className="h-4 w-4" />, onClick: onOpenClipboardPopover },
  ];

  return (
    <div className="space-y-12">
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-[var(--font-display)] text-[length:var(--text-h1)] font-semibold tracking-[-0.03em] text-[var(--color-text-primary)]">
              Studio Workspace
            </h1>
            <p className="mt-1.5 text-[14.5px] text-[var(--color-text-secondary)]">
              Capture, redact, record, and organize across your desktop without leaving flow.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-full bg-[var(--color-bg-surface)] px-3.5 py-1.5 text-[12.5px] font-medium tabular-nums text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)]">
            <span><strong className="font-semibold text-[var(--color-text-primary)]">{captures.length}</strong> captures</span>
            <span className="text-[var(--color-border-strong)]">·</span>
            <span><strong className="font-semibold text-[var(--color-text-primary)]">{recordings.length}</strong> recordings</span>
            <span className="text-[var(--color-border-strong)]">·</span>
            <span><strong className="font-semibold text-[var(--color-text-primary)]">{clipboard.length}</strong> clips</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <button
            type="button"
            data-testid="hero-capture-region-btn"
            onClick={() => onStartCapture('region')}
            className="lg:col-span-5 group relative flex flex-col justify-between overflow-hidden rounded-[var(--radius-xl)] bg-gradient-to-br from-[#1d4ed8] via-[#2563eb] to-[#0f172a] p-6 text-left text-white ring-1 ring-white/15 shadow-[0_18px_38px_-14px_rgba(37,99,235,0.55),inset_0_1px_0_rgba(255,255,255,0.22)] transition-[transform,filter,box-shadow] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:brightness-105 hover:-translate-y-[1px] active:scale-[0.99]"
          >
            {/* Subtle specular viewfinder sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[#38bdf8]/25 blur-2xl transition-opacity duration-200 group-hover:opacity-90"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-4 right-5 h-10 w-10 rounded-br-lg border-b-2 border-r-2 border-white/18"
            />

            <div className="relative flex items-center justify-between gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-white/16 ring-1 ring-white/20 backdrop-blur-sm">
                <Camera className="h-5 w-5" />
              </span>
              <span className="rounded-[6px] bg-black/22 px-2 py-1 font-mono text-[11px] font-medium text-white/95 ring-1 ring-white/15">
                Ctrl+Alt+X
              </span>
            </div>
            <div className="relative mt-9 flex items-end justify-between gap-4">
              <div>
                <p className="font-[var(--font-display)] text-[21px] font-semibold tracking-[-0.025em]">
                  Capture Region
                </p>
                <p className="mt-1 max-w-xs text-[13.5px] leading-snug text-white/82">
                  Frame any area with live blur, pixelate, solid redaction, OCR, and pinning.
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/14 ring-1 ring-white/20 transition-transform duration-150 group-hover:translate-x-1">
                <ArrowRight className="h-4 w-4" />
              </span>
            </div>
          </button>

          <div className="lg:col-span-7 grid grid-cols-2 gap-3 sm:grid-cols-3 rounded-[20px] bg-[var(--color-bg-surface)] p-3.5 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)]">
            {secondaryActions.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={act.onClick}
                className="group flex flex-col justify-between rounded-[14px] bg-[var(--color-bg-canvas)]/75 p-4 text-left ring-1 ring-[var(--color-border-subtle)] transition-[background-color,box-shadow,transform,border-color] duration-150 hover:bg-[var(--color-bg-elevated)] hover:ring-[var(--color-border-strong)] hover:shadow-[var(--shadow-surface-xs)] hover:-translate-y-[1px] active:scale-[0.99]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] transition-colors duration-150 group-hover:bg-[var(--color-primary-subtle)] group-hover:text-[var(--color-primary-text)] group-hover:ring-[var(--color-primary-border)]">
                    {act.icon}
                  </span>
                  {act.shortcut && <span className="hidden xl:inline-flex"><Kbd>{act.shortcut}</Kbd></span>}
                </div>
                <div className="mt-4">
                  <p className="font-[var(--font-display)] text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--color-text-primary)]">
                    {act.label}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[var(--color-text-muted)]">{act.hint}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-5">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-[var(--font-display)] text-[length:var(--text-h2)] font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
            Recent Captures
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('captures')}
            className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[var(--color-primary-text)] hover:underline"
          >
            View all ({captures.length})
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {captures.length === 0 ? (
          <EmptyState
            icon={<Camera className="h-6 w-6" />}
            title="No captures yet"
            description="Take your first region, window, or scrolling screenshot to start building your local library."
            action={
              <Button variant="primary" size="sm" onClick={() => onStartCapture('region')}>
                <Camera className="h-4 w-4" />
                Capture Region
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-x-7 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {captures.slice(0, 6).map((cap) => (
              <article key={cap.id} className="cv-card group space-y-3">
                <div className="relative overflow-hidden rounded-[18px] bg-[var(--color-bg-surface)] p-2.5 aspect-[16/10] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)] transition-[box-shadow,transform] duration-150 group-hover:shadow-[var(--shadow-surface-md)] group-hover:-translate-y-[1px]">
                  <button
                    type="button"
                    onClick={() => onOpenEditor(cap)}
                    className="flex h-full w-full items-center justify-center overflow-hidden rounded-[10px] bg-[var(--color-bg-canvas)]/75"
                  >
                    <img
                      src={`/api/assets/${cap.filePath}?t=${encodeURIComponent(cap.updatedAt)}`}
                      alt={cap.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain transition-transform duration-200 ease-out group-hover:scale-[1.02]"
                    />
                  </button>
                  {cap.hasRedactions && (
                    <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-zinc-950/82 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300 ring-1 ring-white/15 backdrop-blur-sm">
                      <ShieldCheck className="h-3 w-3" />
                      Redacted
                    </span>
                  )}
                  <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-end gap-1.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label={`Copy ${cap.title}`}
                      onClick={() => onCopyCapture(cap)}
                      className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-zinc-950/90 text-white ring-1 ring-white/15 shadow-sm backdrop-blur-sm transition-colors hover:bg-zinc-900"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${cap.title}`}
                      onClick={() => onOpenEditor(cap)}
                      className="pointer-events-auto inline-flex h-8 items-center gap-1 rounded-[var(--radius-sm)] bg-zinc-950/90 px-2.5 text-[11.5px] font-medium text-white ring-1 ring-white/15 shadow-sm backdrop-blur-sm transition-colors hover:bg-zinc-900"
                    >
                      <Edit3 className="h-3 w-3" />
                      Edit
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-[var(--font-display)] text-[13.5px] font-semibold text-[var(--color-text-primary)]">
                      {cap.title}
                    </h3>
                    <p className="mt-0.5 text-[12px] tabular-nums text-[var(--color-text-muted)]">
                      {cap.width}×{cap.height} · {formatBytes(cap.fileSizeBytes)}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-[5px] bg-[var(--color-bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium capitalize text-[var(--color-text-muted)]">
                    {cap.mode.replace('_', ' ')}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 pt-1">
        <section className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-[var(--font-display)] text-[length:var(--text-h2)] font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
              Recent Clipboard
            </h2>
            <button type="button" onClick={() => onNavigate('clipboard')} className="text-[13.5px] font-medium text-[var(--color-primary-text)] hover:underline">
              Open all
            </button>
          </div>
          <div className="overflow-hidden rounded-[20px] bg-[var(--color-bg-surface)] p-2 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] space-y-1">
            {clipboard.length === 0 ? (
              <p className="px-5 py-10 text-center text-[13px] text-[var(--color-text-muted)]">No clipboard entries yet.</p>
            ) : (
              clipboard.slice(0, 4).map((clip) => (
                <div key={clip.id} className="flex items-center justify-between gap-3 rounded-[13px] px-3.5 py-3 transition-colors hover:bg-[var(--color-bg-subtle)]/65">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-bg-canvas)]/85 ring-1 ring-[var(--color-border-subtle)]">
                      {clipTypeIcon(clip)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={`truncate text-[13px] text-[var(--color-text-primary)] ${clip.contentType === 'code' || clip.contentType === 'color' ? 'font-mono text-[12.5px]' : 'font-sans'}`}>
                        {clip.imageDataUrl ? '[Copied Image]' : clip.textContent}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-[var(--color-text-muted)]">
                        <span className="capitalize">{clip.contentType}</span> · {clip.sourceApp}
                      </p>
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => onCopyClipboard(clip)}>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </Button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-[var(--font-display)] text-[length:var(--text-h2)] font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
              Recent Recordings
            </h2>
            <button type="button" onClick={() => onNavigate('recordings')} className="text-[13.5px] font-medium text-[var(--color-primary-text)] hover:underline">
              Open studio
            </button>
          </div>
          {recordings.length === 0 ? (
            <div className="flex flex-col items-start rounded-[var(--radius-xl)] bg-[var(--color-bg-surface)] p-6 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)]">
              <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] ring-1 ring-[var(--color-primary-border)]">
                <Film className="h-5 w-5" />
              </div>
              <p className="mt-4 font-[var(--font-display)] text-[15px] font-semibold text-[var(--color-text-primary)]">
                No recordings yet
              </p>
              <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--color-text-secondary)]">
                Record your screen, window, or camera with Auto-Zoom, live drawing, and MP4 export.
              </p>
              <Button variant="secondary" size="sm" className="mt-5" onClick={onOpenRecordingTab}>
                Open Recording Studio
              </Button>
            </div>
          ) : (
            <div className="overflow-hidden rounded-[20px] bg-[var(--color-bg-surface)] p-2 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] space-y-1">
              {recordings.slice(0, 4).map((rec) => (
                <div key={rec.id} className="flex items-center justify-between gap-3 rounded-[13px] px-3.5 py-3 transition-colors hover:bg-[var(--color-bg-subtle)]/65">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-error-subtle)] text-[var(--color-error-text)]">
                      <Film className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-medium text-[var(--color-text-primary)]">{rec.title}</p>
                      <p className="mt-0.5 text-[11.5px] tabular-nums text-[var(--color-text-muted)]">
                        {rec.mode.replace('_', ' ')} · {formatDurationMs(rec.durationMs)} · {formatBytes(rec.fileSizeBytes)}
                      </p>
                    </div>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => onNavigate('recordings')}>Play</Button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
});

export const CollectionsView = React.memo(function CollectionsView({
  collections,
  captures,
  clipboard,
  onCreateCollection,
  onOpenEditor,
}: {
  collections: CollectionItem[];
  captures: CaptureItem[];
  clipboard: ClipboardItem[];
  onCreateCollection: (payload: { name: string; description?: string; color?: string }) => Promise<void>;
  onOpenEditor: (cap: CaptureItem) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#2563eb');
  const swatches = ['#2563eb', '#0891b2', '#059669', '#d97706', '#e11d48', '#7c3aed'];

  const favorites = captures.filter((c) => c.isFavorite);
  const favClips = clipboard.filter((c) => c.isFavorite || c.isPinned);

  return (
    <div className="space-y-10">
      <SectionHeader
        title="Collections"
        subtitle="Organize screenshots, bug reports, and pinned clipboard items into focused spaces."
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 space-y-10">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {collections.map((col) => (
              <div
                key={col.id}
                className="group rounded-[20px] bg-[var(--color-bg-surface)] p-6 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] transition-[box-shadow,transform] duration-150 hover:-translate-y-[1px]"
              >
                <div className="flex items-start justify-between gap-3">
                  <span
                    className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-md)] ring-1 ring-black/5"
                    style={{ backgroundColor: `${col.color}18`, color: col.color }}
                  >
                    <Folder className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[11.5px] font-medium tabular-nums text-[var(--color-text-secondary)]">
                    {col.itemCount} {col.itemCount === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <h3 className="mt-4 font-[var(--font-display)] text-[15px] font-semibold text-[var(--color-text-primary)]">{col.name}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-[var(--color-text-secondary)]">
                  {col.description || 'Grouped workspace items and references.'}
                </p>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h2 className="font-[var(--font-display)] text-[length:var(--text-h2)] font-semibold tracking-[-0.02em]">
              Starred &amp; Pinned <span className="font-normal text-[var(--color-text-muted)]">({favorites.length + favClips.length})</span>
            </h2>
            <div className="overflow-hidden rounded-[20px] bg-[var(--color-bg-surface)] p-2 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] space-y-1">
              {favorites.length === 0 && favClips.length === 0 ? (
                <p className="px-5 py-10 text-center text-[13px] text-[var(--color-text-muted)]">Star captures or pin clipboard items to surface them here.</p>
              ) : (
                <>
                  {favorites.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-4 rounded-[13px] px-4 py-3 transition-colors hover:bg-[var(--color-bg-subtle)]/65">
                      <span className="truncate text-[13.5px] font-medium text-[var(--color-text-primary)]">{c.title}</span>
                      <Button variant="ghost" size="sm" onClick={() => onOpenEditor(c)}>Open</Button>
                    </div>
                  ))}
                  {favClips.map((cl) => (
                    <div key={cl.id} className="flex items-center justify-between gap-4 rounded-[13px] px-4 py-3 transition-colors hover:bg-[var(--color-bg-subtle)]/65">
                      <span className={`truncate text-[13px] text-[var(--color-text-secondary)] ${cl.contentType === 'code' || cl.contentType === 'color' ? 'font-mono text-[12.5px]' : 'font-sans'}`}>
                        {cl.imageDataUrl ? `[Image] ${cl.textContent || 'Copied screenshot'}` : cl.textContent}
                      </span>
                      <span className="text-[11.5px] text-[var(--color-text-muted)] shrink-0">Clipboard</span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            void onCreateCollection({ name: name.trim(), description: description.trim(), color }).then(() => { setName(''); setDescription(''); });
          }}
          className="lg:col-span-5 lg:sticky lg:top-20 h-fit space-y-5 rounded-[20px] bg-[var(--color-bg-surface)] p-7 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)]"
        >
          <h3 className="font-[var(--font-display)] text-[17px] font-semibold tracking-[-0.015em]">New Collection</h3>
          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Name</span>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Security Audits" className="h-10 w-full rounded-[11px] bg-[var(--color-bg-canvas)]/80 px-3.5 text-[13.5px] ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-canvas)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none" />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Description</span>
            <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional summary…" className="h-10 w-full rounded-[11px] bg-[var(--color-bg-canvas)]/80 px-3.5 text-[13.5px] ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-canvas)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none" />
          </label>
          <div className="space-y-2">
            <span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Folder Color</span>
            <div className="flex items-center gap-2.5">
              {swatches.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Select color ${hex}`}
                  onClick={() => setColor(hex)}
                  className={`h-7 w-7 rounded-full transition-transform ${color === hex ? 'scale-110 ring-2 ring-[var(--color-text-primary)] ring-offset-2 ring-offset-[var(--color-bg-surface)]' : 'hover:scale-105'}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
          <Button type="submit" variant="primary"><FolderPlus className="h-4 w-4" />Create Collection</Button>
        </form>
      </div>
    </div>
  );
});
