import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckSquare,
  Copy,
  Edit3,
  Grid,
  Layers,
  List,
  Pin,
  QrCode,
  RotateCcw,
  ScanText,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { CaptureItem, CaptureMode, CollectionItem } from '../../shared/contracts';
import { formatBytes } from '../../shared/domainLogic';
import { inspectImageLocally, type ImageInspectionReport } from '../../lib/ocrAndQr';
import { Button, EmptyState, SectionHeader } from '../../components/ui/Primitives';

export const CapturesLibraryView = React.memo(function CapturesLibraryView({
  captures,
  trashedCaptures,
  collections,
  onStartCapture,
  onOpenStitcher,
  onOpenEditor,
  onPinCapture,
  onCopyCapture,
  onUpdateCapture,
  onDeleteCapture,
  onBatchCaptures,
  onAssignCollection,
  onRunLocalOcr,
  onOpenSettings,
  onNotify,
}: {
  captures: CaptureItem[];
  trashedCaptures: CaptureItem[];
  collections: CollectionItem[];
  onStartCapture: (mode: CaptureMode) => void;
  onOpenStitcher: () => void;
  onOpenEditor: (cap: CaptureItem) => void;
  onPinCapture: (cap: CaptureItem) => void;
  onCopyCapture: (cap: CaptureItem) => void;
  onUpdateCapture: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteCapture: (id: string, permanent?: boolean) => Promise<void>;
  onBatchCaptures: (payload: { ids: string[]; action: 'trash' | 'restore' | 'tag' | 'collection'; tag?: string; collectionId?: string }) => Promise<void>;
  onAssignCollection: (collectionId: string, captureId: string) => Promise<void>;
  onRunLocalOcr: (cap: CaptureItem) => Promise<void>;
  onOpenSettings?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [filter, setFilter] = useState<'all' | 'favorites' | 'redacted' | 'trash'>('all');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'largest' | 'title'>('newest');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchTag, setBatchTag] = useState('');
  const [inspected, setInspected] = useState<{ cap: CaptureItem; report: ImageInspectionReport } | null>(null);

  useEffect(() => {
    if (!inspected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setInspected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspected]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = filter === 'trash' ? trashedCaptures : captures;
    const filtered = base.filter((c) => {
      if (filter === 'favorites' && !c.isFavorite) return false;
      if (filter === 'redacted' && !c.hasRedactions) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.mode.toLowerCase().includes(q) ||
        c.ocrText.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    if (sortBy === 'largest') return [...filtered].sort((a, b) => b.fileSizeBytes - a.fileSizeBytes);
    if (sortBy === 'title') return [...filtered].sort((a, b) => a.title.localeCompare(b.title));
    return filtered;
  }, [captures, trashedCaptures, filter, query, sortBy]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleInspect = async (cap: CaptureItem) => {
    const report = await inspectImageLocally(`/api/assets/${cap.filePath}?t=${encodeURIComponent(cap.updatedAt)}`, cap.title, cap.sourceApp);
    setInspected({ cap, report });
  };

  return (
    <div className="space-y-7">
      <SectionHeader
        title="Captures"
        subtitle="Browse, annotate, pin, inspect colors or QR codes, and manage your local screenshots."
        action={
          <>
            {onOpenSettings && (
              <Button variant="ghost" size="sm" onClick={onOpenSettings} data-testid="captures-settings-btn" aria-label="Screenshot Preferences">
                <Settings className="h-4 w-4" />
                Preferences
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={onOpenStitcher} data-testid="open-stitcher-btn">
              <Layers className="h-4 w-4" />
              Scrolling Stitch
            </Button>
            <Button variant="primary" size="sm" onClick={() => onStartCapture('region')}>
              <Camera className="h-4 w-4" />
              New Capture
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-0.5 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-1 ring-1 ring-[var(--color-border-subtle)]">
            {([['all', `All (${captures.length})`], ['favorites', 'Favorites'], ['redacted', 'Redacted'], ['trash', `Trash (${trashedCaptures.length})`]] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => { setFilter(key); setSelectedIds([]); }}
                className={`rounded-[var(--radius-sm)] px-3 py-1.5 text-[12.5px] font-medium transition-[background-color,color,box-shadow] duration-150 ${
                  filter === key
                    ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-surface-xs)]'
                    : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter captures…"
              aria-label="Filter captures"
              className="h-9 w-44 sm:w-52 rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] pl-8 pr-2.5 text-[12.5px] ring-1 ring-[var(--color-border-subtle)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Sort captures"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="h-9 rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] px-3 text-[12.5px] font-medium shadow-[var(--shadow-surface-xs)]"
          >
            <option value="newest">Newest</option>
            <option value="largest">Largest</option>
            <option value="title">Title A–Z</option>
          </select>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelectedIds(selectedIds.length === items.length && items.length > 0 ? [] : items.map((i) => i.id))}
          >
            <CheckSquare className="h-3.5 w-3.5" />
            {selectedIds.length === items.length && items.length > 0 ? 'Clear' : 'Select All'}
          </Button>
          <div className="inline-flex items-center gap-0.5 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-1 ring-1 ring-[var(--color-border-subtle)]">
            <button type="button" aria-label="Grid view" onClick={() => setViewMode('grid')} className={`rounded-[var(--radius-sm)] p-1.5 transition-colors ${viewMode === 'grid' ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-surface-xs)]' : 'text-[var(--color-text-muted)]'}`}><Grid className="h-3.5 w-3.5" /></button>
            <button type="button" aria-label="List view" onClick={() => setViewMode('list')} className={`rounded-[var(--radius-sm)] p-1.5 transition-colors ${viewMode === 'list' ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-surface-xs)]' : 'text-[var(--color-text-muted)]'}`}><List className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="modal-enter flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-lg)] bg-[var(--color-primary-subtle)] px-4 py-2.5 text-[13px] ring-1 ring-[var(--color-primary-border)]">
          <span className="font-semibold text-[var(--color-primary-text)]">{selectedIds.length} selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={batchTag}
                onChange={(e) => setBatchTag(e.target.value)}
                placeholder="Add tag…"
                className="h-8.5 w-32 rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] px-3 text-[12.5px] ring-1 ring-[var(--color-border-subtle)] focus:outline-none"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (!batchTag.trim()) return;
                  void onBatchCaptures({ ids: selectedIds, action: 'tag', tag: batchTag.trim() }).then(() => { setBatchTag(''); setSelectedIds([]); });
                }}
              >
                <Tag className="h-3.5 w-3.5" />
                Tag
              </Button>
            </div>
            {collections.length > 0 && (
              <select
                aria-label="Batch assign collection"
                defaultValue=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  void onBatchCaptures({ ids: selectedIds, action: 'collection', collectionId: e.target.value }).then(() => setSelectedIds([]));
                }}
                className="h-8.5 rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] px-3 text-[12.5px]"
              >
                <option value="" disabled>Move to collection…</option>
                {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            {filter === 'trash' ? (
              <Button variant="secondary" size="sm" onClick={() => void onBatchCaptures({ ids: selectedIds, action: 'restore' }).then(() => setSelectedIds([]))}>
                <RotateCcw className="h-3.5 w-3.5" />
                Restore
              </Button>
            ) : (
              <Button variant="danger" size="sm" onClick={() => void onBatchCaptures({ ids: selectedIds, action: 'trash' }).then(() => setSelectedIds([]))}>
                <Trash2 className="h-3.5 w-3.5" />
                Trash
              </Button>
            )}
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={<Camera className="h-6 w-6" />}
          title={filter === 'trash' ? 'Trash is empty' : query ? 'No matching captures' : 'No captures here yet'}
          description={query ? 'Try a different title, mode, or tag filter.' : 'Take a screenshot of any region, window, or scrolling page to save it locally.'}
          action={filter !== 'trash' && !query ? <Button variant="primary" size="sm" onClick={() => onStartCapture('region')}>Capture Region</Button> : undefined}
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((cap) => {
            const isSelected = selectedIds.includes(cap.id);
            return (
              <article key={cap.id} className="cv-card group space-y-2.5">
                <div
                  className={`relative aspect-[16/10] overflow-hidden rounded-[var(--radius-lg)] bg-[var(--color-bg-subtle)] p-2.5 ring-1 transition-[box-shadow,transform] duration-150 ${
                    isSelected
                      ? 'ring-2 ring-[var(--color-primary)] ring-offset-2 ring-offset-[var(--color-bg-canvas)] shadow-[var(--shadow-surface-md)]'
                      : 'ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)] group-hover:shadow-[var(--shadow-surface-md)] group-hover:-translate-y-[1px]'
                  }`}
                >
                  <label
                    className={`absolute left-3 top-3 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] bg-zinc-950/88 ring-1 ring-white/15 backdrop-blur-sm transition-opacity duration-120 ${
                      isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(cap.id)}
                      aria-label={`Select ${cap.title}`}
                      className="h-3.5 w-3.5 accent-[var(--color-primary)]"
                    />
                  </label>
                  {filter !== 'trash' && (
                    <button
                      type="button"
                      aria-label={`Favorite ${cap.title}`}
                      onClick={() => void onUpdateCapture(cap.id, { isFavorite: !cap.isFavorite })}
                      className={`absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-zinc-950/88 text-white ring-1 ring-white/15 backdrop-blur-sm transition-opacity duration-120 ${
                        cap.isFavorite ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                      }`}
                    >
                      <Star className={`h-3.5 w-3.5 ${cap.isFavorite ? 'fill-amber-400 text-amber-400' : 'text-zinc-200'}`} />
                    </button>
                  )}

                  <button type="button" onClick={() => onOpenEditor(cap)} className="flex h-full w-full items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-[var(--color-bg-surface)]/40">
                    <img
                      src={`/api/assets/${cap.filePath}?t=${encodeURIComponent(cap.updatedAt)}`}
                      alt={cap.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain transition-transform duration-200 ease-out group-hover:scale-[1.02]"
                    />
                  </button>

                  {filter !== 'trash' && (
                    <div className="absolute inset-x-2.5 bottom-2.5 z-10 flex items-center justify-between gap-1 rounded-[var(--radius-md)] bg-zinc-950/90 p-1 text-white ring-1 ring-white/15 shadow-[0_10px_24px_-6px_rgba(0,0,0,0.5)] backdrop-blur-sm opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                      <div className="flex items-center gap-0.5">
                        <button type="button" title="Copy image" aria-label={`Copy ${cap.title}`} onClick={() => onCopyCapture(cap)} className="rounded-[6px] p-1.5 hover:bg-white/15"><Copy className="h-3.5 w-3.5" /></button>
                        <button type="button" title="Pin floating" aria-label={`Pin ${cap.title}`} onClick={() => onPinCapture(cap)} className="rounded-[6px] p-1.5 hover:bg-white/15"><Pin className="h-3.5 w-3.5" /></button>
                        <button type="button" title="Inspect colors & QR" aria-label={`Inspect QR and colors for ${cap.title}`} onClick={() => void handleInspect(cap)} className="rounded-[6px] p-1.5 hover:bg-white/15"><QrCode className="h-3.5 w-3.5" /></button>
                        <button type="button" title="Extract text (offline OCR)" aria-label={`Extract text from ${cap.title}`} onClick={() => void onRunLocalOcr(cap)} className="rounded-[6px] p-1.5 hover:bg-white/15"><ScanText className="h-3.5 w-3.5" /></button>
                        <button type="button" title="Move to trash" aria-label={`Move ${cap.title} to trash`} onClick={() => void onDeleteCapture(cap.id, false)} className="rounded-[6px] p-1.5 text-red-300 hover:bg-red-500/25"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenEditor(cap)}
                        className="inline-flex items-center gap-1 rounded-[6px] bg-white/18 px-2.5 py-1 text-[11.5px] font-medium hover:bg-white/28"
                      >
                        <Edit3 className="h-3 w-3" />
                        Annotate
                      </button>
                    </div>
                  )}
                </div>

                <div className="relative flex items-start justify-between gap-2 px-0.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h3 className="truncate font-[var(--font-display)] text-[13.5px] font-semibold text-[var(--color-text-primary)]">
                        {cap.title}
                      </h3>
                      {cap.hasRedactions && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[5px] bg-[var(--color-success-subtle)] px-1.5 py-[1px] text-[10px] font-semibold text-[var(--color-success-text)]">
                          <ShieldCheck className="h-2.5 w-2.5" />
                          Safe
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[12px] tabular-nums text-[var(--color-text-muted)]">
                      {cap.mode.replace('_', ' ')} · {cap.width}×{cap.height} · {formatBytes(cap.fileSizeBytes)}
                    </p>
                  </div>
                  {filter === 'trash' ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => void onUpdateCapture(cap.id, { isTrashed: false })}>Restore</Button>
                      <Button variant="danger" size="sm" onClick={() => void onDeleteCapture(cap.id, true)}>Erase</Button>
                    </div>
                  ) : collections.length > 0 ? (
                    <select
                      aria-label={`Assign ${cap.title} to collection`}
                      defaultValue=""
                      onChange={(e) => { if (e.target.value) void onAssignCollection(e.target.value, cap.id); }}
                      className="hidden group-hover:block focus:block h-7 max-w-[118px] shrink-0 rounded-[6px] bg-[var(--color-bg-surface)] px-1.5 text-[11.5px] text-[var(--color-text-secondary)]"
                    >
                      <option value="" disabled>+ Collection</option>
                      {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[var(--radius-xl)] bg-[var(--color-bg-surface)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)] divide-y divide-[var(--color-border-subtle)]">
          {items.map((cap) => (
            <div key={cap.id} className="cv-row flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-[var(--color-bg-subtle)]/55">
              <div className="flex items-center gap-3.5 min-w-0">
                <input type="checkbox" checked={selectedIds.includes(cap.id)} onChange={() => toggleSelect(cap.id)} className="h-4 w-4 shrink-0 accent-[var(--color-primary)]" />
                <img src={`/api/assets/${cap.filePath}?t=${encodeURIComponent(cap.updatedAt)}`} alt={cap.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-11 w-18 rounded-[var(--radius-sm)] object-contain bg-[var(--color-bg-subtle)] p-1 shrink-0 ring-1 ring-[var(--color-border-subtle)]" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[13.5px] font-semibold text-[var(--color-text-primary)]">{cap.title}</p>
                    {cap.hasRedactions && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[5px] bg-[var(--color-success-subtle)] px-1.5 py-[1px] text-[10px] font-semibold text-[var(--color-success-text)]">
                        <ShieldCheck className="h-2.5 w-2.5" />
                        Safe
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[12px] tabular-nums text-[var(--color-text-muted)]">
                    {cap.mode.replace('_', ' ')} · {cap.width}×{cap.height} · {formatBytes(cap.fileSizeBytes)}
                  </p>
                </div>
              </div>
              {filter === 'trash' ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button variant="secondary" size="sm" onClick={() => void onUpdateCapture(cap.id, { isTrashed: false })}>Restore</Button>
                  <Button variant="danger" size="sm" onClick={() => void onDeleteCapture(cap.id, true)}>Erase</Button>
                </div>
              ) : (
                <div className="flex items-center gap-1 shrink-0">
                  <button type="button" title="Copy image" aria-label={`Copy ${cap.title}`} onClick={() => onCopyCapture(cap)} className="rounded-[var(--radius-sm)] p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-muted)] hover:text-[var(--color-text-primary)]"><Copy className="h-3.5 w-3.5" /></button>
                  <button type="button" title="Pin floating" aria-label={`Pin ${cap.title}`} onClick={() => onPinCapture(cap)} className="rounded-[var(--radius-sm)] p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-muted)] hover:text-[var(--color-text-primary)]"><Pin className="h-3.5 w-3.5" /></button>
                  <button type="button" title="Favorite" aria-label={`Favorite ${cap.title}`} onClick={() => void onUpdateCapture(cap.id, { isFavorite: !cap.isFavorite })} className="rounded-[var(--radius-sm)] p-2 hover:bg-[var(--color-bg-muted)]"><Star className={`h-3.5 w-3.5 ${cap.isFavorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--color-text-muted)]'}`} /></button>
                  <button type="button" title="Extract text (OCR)" aria-label={`Extract text from ${cap.title}`} onClick={() => void onRunLocalOcr(cap)} className="rounded-[var(--radius-sm)] p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-muted)] hover:text-[var(--color-text-primary)]"><ScanText className="h-3.5 w-3.5" /></button>
                  <button type="button" title="Inspect QR & colors" aria-label={`Inspect QR and colors for ${cap.title}`} onClick={() => void handleInspect(cap)} className="rounded-[var(--radius-sm)] p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-muted)] hover:text-[var(--color-text-primary)]"><QrCode className="h-3.5 w-3.5" /></button>
                  <button type="button" title="Move to trash" aria-label={`Move ${cap.title} to trash`} onClick={() => void onDeleteCapture(cap.id, false)} className="rounded-[var(--radius-sm)] p-2 text-[var(--color-text-muted)] hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]"><Trash2 className="h-3.5 w-3.5" /></button>
                  <Button variant="secondary" size="sm" className="ml-1" onClick={() => onOpenEditor(cap)}>Annotate</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {inspected && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setInspected(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay-scrim)] backdrop-blur-[4px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Capture QR and Palette Inspector"
        >
          <div className="modal-enter w-full max-w-md rounded-[var(--radius-xl)] bg-[var(--color-bg-elevated)] p-6 ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-lg)] space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-[var(--font-display)] text-[16px] font-semibold truncate">{inspected.cap.title}</h3>
              <button type="button" onClick={() => setInspected(null)} className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)]"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-4 text-[13.5px]">
              <p className="text-[var(--color-text-secondary)]">Dimensions: <span className="font-mono tabular-nums text-[var(--color-text-primary)]">{inspected.report.width}×{inspected.report.height}</span></p>
              <div className="rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-4 ring-1 ring-[var(--color-border-subtle)]">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">QR Code</p>
                <p className="mt-1.5 font-mono text-[12.5px] text-[var(--color-text-primary)] break-all">{inspected.report.qrPayload || 'No QR code detected.'}</p>
              </div>
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">Dominant Colors</p>
                <div className="flex flex-wrap gap-2">
                  {inspected.report.dominantColors.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => { void navigator.clipboard?.writeText(hex).catch(() => {}); onNotify(`Copied ${hex}`); }}
                      className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-bg-subtle)] px-2.5 py-1.5 font-mono text-[12px] ring-1 ring-[var(--color-border-subtle)] transition-colors hover:bg-[var(--color-bg-muted)]"
                    >
                      <span className="h-3.5 w-3.5 rounded-[4px] ring-1 ring-black/15" style={{ backgroundColor: hex }} />
                      {hex}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
