import React, { useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Copy, Crosshair, Flag, Focus, RotateCcw, Scissors, Trash2, Undo2, ZoomIn } from 'lucide-react';
import type { RecordingChapter, RecordingCutSegment, RecordingEffectSegment, RecordingItem } from '../../shared/contracts';
import { formatDurationMs } from '../../shared/domainLogic';
import {
  computeKeptSegments,
  formatChaptersMarkdown,
  normalizeCutSegments,
} from '../../shared/smartFeatures';
import { Button } from '../../components/ui/Primitives';

export function RecordingTimelineEditor({
  recording,
  currentTimeMs,
  videoDurationMs,
  selectedEffectId = null,
  canUndoEffects = false,
  onSelectEffect,
  onStartPickEffect,
  onCommitEffects,
  onUndoEffects,
  onSeek,
  onSavePatch,
  onNotify,
}: {
  recording: RecordingItem;
  currentTimeMs: number;
  videoDurationMs: number;
  selectedEffectId?: string | null;
  canUndoEffects?: boolean;
  onSelectEffect?: (id: string | null) => void;
  onStartPickEffect?: (kind: 'zoom' | 'spotlight', opts?: { editId?: string; atMs?: number }) => void;
  onCommitEffects?: (next: RecordingEffectSegment[]) => Promise<void>;
  onUndoEffects?: () => Promise<void>;
  onSeek: (timeMs: number) => void;
  onSavePatch: (patch: Partial<RecordingItem>) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const durationMs = Math.max(1000, videoDurationMs || recording.durationMs || 1000);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fxTrackRef = useRef<HTMLDivElement | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | 'playhead' | null>(null);
  const [draggingFx, setDraggingFx] = useState<{ id: string; edge: 'start' | 'end' } | null>(null);
  const [trimStartMs, setTrimStartMs] = useState(recording.trimStartMs || 0);
  const [trimEndMs, setTrimEndMs] = useState(recording.trimEndMs || durationMs);
  const [cuts, setCuts] = useState<RecordingCutSegment[]>(recording.cuts ?? []);
  const [effects, setEffects] = useState<RecordingEffectSegment[]>(recording.effects ?? []);
  const [cutInMs, setCutInMs] = useState<number | null>(null);
  const [chapters, setChapters] = useState<RecordingChapter[]>(recording.chapters ?? []);
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [copiedMd, setCopiedMd] = useState(false);

  React.useEffect(() => {
    const safeDur = Math.max(1000, videoDurationMs || recording.durationMs || 1000);
    setTrimStartMs(Math.min(recording.trimStartMs || 0, safeDur));
    setTrimEndMs(recording.trimEndMs && recording.trimEndMs > 0 ? Math.min(recording.trimEndMs, safeDur) : safeDur);
    setCuts(recording.cuts ?? []);
    setEffects(recording.effects ?? []);
    setChapters(recording.chapters ?? []);
    setCutInMs(null);
  }, [recording.id, recording.trimStartMs, recording.trimEndMs, recording.cuts, recording.effects, recording.chapters, recording.durationMs, videoDurationMs]);

  const selectedFx = effects.find((e) => e.id === selectedEffectId) ?? null;

  const fxClientXToMs = (clientX: number) => {
    const rect = fxTrackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * durationMs);
  };

  const handleFxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingFx) return;
    const ms = fxClientXToMs(e.clientX);
    setEffects((prev) =>
      prev.map((fx) => {
        if (fx.id !== draggingFx.id) return fx;
        if (draggingFx.edge === 'start') {
          return { ...fx, startMs: Math.max(0, Math.min(ms, fx.endMs - 400)) };
        }
        return { ...fx, endMs: Math.min(durationMs, Math.max(ms, fx.startMs + 400)) };
      }),
    );
  };

  const commitFxDrag = async () => {
    if (!draggingFx) return;
    setDraggingFx(null);
    if (onCommitEffects) await onCommitEffects(effects);
    else await onSavePatch({ effects });
  };

  const updateFx = async (id: string, patch: Partial<RecordingEffectSegment>) => {
    const next = effects.map((f) => (f.id === id ? { ...f, ...patch } : f));
    setEffects(next);
    if (onCommitEffects) await onCommitEffects(next);
    else await onSavePatch({ effects: next });
  };

  const deleteFx = async (id: string) => {
    const next = effects.filter((f) => f.id !== id);
    setEffects(next);
    onSelectEffect?.(null);
    if (onCommitEffects) await onCommitEffects(next);
    else await onSavePatch({ effects: next });
    onNotify('Removed timeline effect.');
  };

  const keptSegments = useMemo(
    () => computeKeptSegments(trimStartMs, trimEndMs, cuts, durationMs),
    [trimStartMs, trimEndMs, cuts, durationMs],
  );
  const keptDurationMs = useMemo(
    () => keptSegments.reduce((acc, s) => acc + (s.endMs - s.startMs), 0),
    [keptSegments],
  );

  const clientXToMs = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * durationMs);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingHandle) return;
    const ms = clientXToMs(e.clientX);
    if (draggingHandle === 'start') {
      setTrimStartMs(Math.min(ms, Math.max(0, trimEndMs - 300)));
    } else if (draggingHandle === 'end') {
      setTrimEndMs(Math.max(ms, Math.min(durationMs, trimStartMs + 300)));
    } else {
      onSeek(ms);
    }
  };

  const handleSplitCut = async () => {
    if (cutInMs === null) {
      setCutInMs(Math.round(currentTimeMs));
      onNotify(`Cut start marked at ${formatDurationMs(currentTimeMs)}. Move playhead & click Cut End.`);
      return;
    }
    const startMs = Math.min(cutInMs, Math.round(currentTimeMs));
    const endMs = Math.max(cutInMs, Math.round(currentTimeMs));
    setCutInMs(null);
    if (endMs - startMs < 200) {
      // Quick 1.5s cut centered at playhead if clicked twice at same spot
      const qStart = Math.max(0, Math.round(currentTimeMs - 750));
      const qEnd = Math.min(durationMs, Math.round(currentTimeMs + 750));
      const next = normalizeCutSegments([...cuts, { id: `cut-${Date.now()}`, startMs: qStart, endMs: qEnd }], durationMs);
      setCuts(next);
      await onSavePatch({ cuts: next, trimStartMs, trimEndMs });
      onNotify(`Cut segment ${formatDurationMs(qStart)}–${formatDurationMs(qEnd)}.`);
      return;
    }
    const next = normalizeCutSegments([...cuts, { id: `cut-${Date.now()}`, startMs, endMs }], durationMs);
    setCuts(next);
    await onSavePatch({ cuts: next, trimStartMs, trimEndMs });
    onNotify(`Cut segment ${formatDurationMs(startMs)}–${formatDurationMs(endMs)}.`);
  };

  const handleRemoveCut = async (id: string) => {
    const next = cuts.filter((c) => c.id !== id);
    setCuts(next);
    await onSavePatch({ cuts: next });
    onNotify('Restored cut segment.');
  };

  const handleSaveTrim = async () => {
    await onSavePatch({ trimStartMs, trimEndMs, cuts });
    onNotify(`Saved timeline trim (${formatDurationMs(keptDurationMs)} kept).`);
  };

  const handleAddChapter = async () => {
    const title = newChapterTitle.trim() || `Chapter ${chapters.length + 1}`;
    const next: RecordingChapter[] = [
      ...chapters,
      { id: `ch-${Date.now()}`, timeMs: Math.round(currentTimeMs), title, note: '' },
    ].sort((a, b) => a.timeMs - b.timeMs);
    setChapters(next);
    setNewChapterTitle('');
    await onSavePatch({ chapters: next });
    onNotify(`Added chapter "${title}" at ${formatDurationMs(currentTimeMs)}.`);
  };

  const handleUpdateChapter = (id: string, patch: Partial<RecordingChapter>) => {
    setChapters((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleCommitChapters = async (list: RecordingChapter[]) => {
    const sorted = [...list].sort((a, b) => a.timeMs - b.timeMs);
    setChapters(sorted);
    await onSavePatch({ chapters: sorted });
  };

  const handleCopyMarkdown = () => {
    const md = formatChaptersMarkdown(chapters);
    if (!md) return;
    try { void navigator.clipboard?.writeText(md); } catch { /* Headless fallback */ }
    setCopiedMd(true);
    window.setTimeout(() => setCopiedMd(false), 1600);
    onNotify('Copied chapters list as Markdown.');
  };

  const pct = (ms: number) => `${Math.max(0, Math.min(100, (ms / durationMs) * 100))}%`;

  return (
    <div className="space-y-6 border-t border-[var(--color-border-subtle)] pt-6">
      {/* Visual Timeline Scrubber + Multi-Cut Segments */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="flex items-center gap-2 font-medium text-[var(--color-text-secondary)]">
            <Scissors className="h-3.5 w-3.5" />
            <span>Timeline</span>
            <span className="font-mono tabular-nums text-[var(--color-text-muted)]">
              {formatDurationMs(currentTimeMs)} / {formatDurationMs(durationMs)} · Kept {formatDurationMs(keptDurationMs)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => void handleSplitCut()} data-testid="mark-cut-btn">
              <Scissors className="h-3.5 w-3.5" />
              {cutInMs !== null ? `Cut End (${formatDurationMs(cutInMs)})` : 'Mark Cut'}
            </Button>
            {cutInMs !== null && (
              <Button variant="ghost" size="sm" onClick={() => setCutInMs(null)}>Cancel</Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => void handleSaveTrim()}>
              Save Trim
            </Button>
          </div>
        </div>

        <div
          ref={trackRef}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDraggingHandle(null)}
          onPointerLeave={() => setDraggingHandle(null)}
          onClick={(e) => {
            if (e.target === trackRef.current) onSeek(clientXToMs(e.clientX));
          }}
          className="relative h-12 select-none rounded-[12px] bg-[var(--color-bg-canvas)]/85 ring-1 ring-inset ring-[var(--color-border-subtle)] cursor-pointer overflow-visible"
          data-testid="recording-timeline-track"
        >
          {/* Active trim region */}
          <div
            className="pointer-events-none absolute top-1 bottom-1 rounded-[var(--radius-sm)] bg-[var(--color-primary-subtle)] border border-[var(--color-primary-border)]"
            style={{ left: pct(trimStartMs), width: `calc(${pct(trimEndMs)} - ${pct(trimStartMs)})` }}
          />

          {/* Excluded left/right regions */}
          <div className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-l-[var(--radius-sm)] bg-zinc-950/15 dark:bg-black/45" style={{ width: pct(trimStartMs) }} />
          <div className="pointer-events-none absolute top-1 bottom-1 right-0 rounded-r-[var(--radius-sm)] bg-zinc-950/15 dark:bg-black/45" style={{ width: `calc(100% - ${pct(trimEndMs)})` }} />

          {/* Multi-cut excluded segments */}
          {cuts.map((cut) => (
            <div
              key={cut.id}
              title={`Cut: ${formatDurationMs(cut.startMs)} – ${formatDurationMs(cut.endMs)}`}
              className="pointer-events-none absolute top-1 bottom-1 bg-[var(--color-error-subtle)] border-x border-[var(--color-error)]/70 opacity-90"
              style={{
                left: pct(cut.startMs),
                width: `max(4px, calc(${pct(cut.endMs)} - ${pct(cut.startMs)}))`,
                backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(220,38,38,0.18) 4px, rgba(220,38,38,0.18) 8px)',
              }}
            />
          ))}

          {/* Pending cut-in pin */}
          {cutInMs !== null && (
            <div className="pointer-events-none absolute -top-1 bottom-0 w-0.5 bg-[var(--color-error)]" style={{ left: pct(cutInMs) }} />
          )}

          {/* Chapter marker flags */}
          {chapters.map((ch) => (
            <button
              key={ch.id}
              type="button"
              title={`${formatDurationMs(ch.timeMs)} — ${ch.title}`}
              onClick={(e) => { e.stopPropagation(); onSeek(ch.timeMs); }}
              style={{ left: pct(ch.timeMs) }}
              className="absolute -top-2 z-20 -translate-x-1/2 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-zinc-950 shadow-sm hover:scale-110 transition-transform"
            >
              <Flag className="h-2.5 w-2.5" />
            </button>
          ))}

          {/* Draggable Trim Start / End Handles */}
          <div
            role="slider"
            aria-label="Trim start handle"
            aria-valuemin={0}
            aria-valuemax={durationMs}
            aria-valuenow={trimStartMs}
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDraggingHandle('start'); }}
            style={{ left: pct(trimStartMs) }}
            className="absolute top-0 bottom-0 z-10 w-2.5 -translate-x-1/2 rounded-[4px] bg-[var(--color-primary)] cursor-ew-resize shadow-sm"
          />
          <div
            role="slider"
            aria-label="Trim end handle"
            aria-valuemin={0}
            aria-valuemax={durationMs}
            aria-valuenow={trimEndMs}
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDraggingHandle('end'); }}
            style={{ left: pct(trimEndMs) }}
            className="absolute top-0 bottom-0 z-10 w-2.5 -translate-x-1/2 rounded-[4px] bg-[var(--color-primary)] cursor-ew-resize shadow-sm"
          />

          {/* Playhead */}
          <div
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setDraggingHandle('playhead'); }}
            style={{ left: pct(currentTimeMs) }}
            className="absolute -top-1 -bottom-1 z-20 w-0.5 -translate-x-1/2 bg-[var(--color-text-primary)] cursor-ew-resize"
          >
            <div className="absolute -top-1 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full bg-[var(--color-text-primary)]" />
          </div>
        </div>

        {cuts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {cuts.map((cut) => (
              <span
                key={cut.id}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-error-subtle)] px-2.5 py-1 text-[12px] font-mono tabular-nums text-[var(--color-error-text)]"
              >
                Cut {formatDurationMs(cut.startMs)}–{formatDurationMs(cut.endMs)}
                <button
                  type="button"
                  title="Restore segment"
                  aria-label="Restore cut segment"
                  onClick={() => void handleRemoveCut(cut.id)}
                  className="hover:opacity-75"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Post-Recording Zoom & Spotlight Track */}
      {onStartPickEffect && (
        <div className="space-y-2.5 border-t border-[var(--color-border-subtle)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex items-center gap-2 font-medium text-[var(--color-text-secondary)]">
              <ZoomIn className="h-3.5 w-3.5 text-sky-500" />
              <span>Zoom &amp; Spotlight</span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--color-text-muted)]">
                ({effects.length})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {canUndoEffects && onUndoEffects && (
                <Button variant="ghost" size="sm" onClick={() => void onUndoEffects()}>
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => onStartPickEffect('zoom')}>
                <ZoomIn className="h-3.5 w-3.5 text-sky-500" />
                + Zoom
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onStartPickEffect('spotlight')}>
                <Focus className="h-3.5 w-3.5 text-amber-500" />
                + Spotlight
              </Button>
            </div>
          </div>

          <div
            ref={fxTrackRef}
            onPointerMove={handleFxPointerMove}
            onPointerUp={() => void commitFxDrag()}
            onPointerLeave={() => void commitFxDrag()}
            onClick={(e) => {
              if (e.target === fxTrackRef.current) {
                onSelectEffect?.(null);
                onSeek(fxClientXToMs(e.clientX));
              }
            }}
            data-testid="effects-timeline-track"
            className="relative h-10 select-none rounded-[12px] bg-[var(--color-bg-canvas)]/85 cursor-pointer ring-1 ring-inset ring-[var(--color-border-subtle)]"
          >
            {effects.length === 0 && (
              <p className="pointer-events-none flex h-full items-center justify-center text-[11px] text-[var(--color-text-muted)]">
                Scrub or click a bookmark marker, then click + Zoom or + Spotlight
              </p>
            )}
            {effects.map((fx) => {
              const isZoom = fx.kind === 'zoom';
              const isSelected = fx.id === selectedEffectId;
              return (
                <div
                  key={fx.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectEffect?.(fx.id);
                    onSeek(Math.round((fx.startMs + fx.endMs) / 2));
                  }}
                  style={{
                    left: pct(fx.startMs),
                    width: `max(24px, calc(${pct(fx.endMs)} - ${pct(fx.startMs)}))`,
                  }}
                  title={`${isZoom ? `Zoom ${fx.scale.toFixed(1)}×` : 'Spotlight'} · ${formatDurationMs(fx.startMs)}–${formatDurationMs(fx.endMs)}`}
                  className={`absolute top-1 bottom-1 flex items-center justify-center overflow-hidden rounded-[6px] text-[10.5px] font-semibold transition-shadow ${
                    isZoom
                      ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300 ring-1 ring-sky-500/50'
                      : 'bg-amber-500/20 text-amber-700 dark:text-amber-300 ring-1 ring-amber-500/50'
                  } ${isSelected ? 'ring-2 shadow-sm' : ''}`}
                >
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      onSelectEffect?.(fx.id);
                      setDraggingFx({ id: fx.id, edge: 'start' });
                    }}
                    className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-current/25"
                  />
                  <span className="pointer-events-none truncate px-2 font-mono">
                    {isZoom ? `${fx.scale.toFixed(1)}×` : 'Spot'}
                  </span>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      onSelectEffect?.(fx.id);
                      setDraggingFx({ id: fx.id, edge: 'end' });
                    }}
                    className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-current/25"
                  />
                </div>
              );
            })}

            {/* Synced playhead */}
            <div
              style={{ left: pct(currentTimeMs) }}
              className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-0.5 -translate-x-1/2 bg-[var(--color-text-primary)]/50"
            />
          </div>

          {selectedFx && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)]/55 px-3 py-2 text-[11.5px] ring-1 ring-[var(--color-border-subtle)]">
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold text-[var(--color-text-primary)]">
                  {selectedFx.kind === 'zoom' ? 'Zoom' : 'Spotlight'} {formatDurationMs(selectedFx.startMs)}–{formatDurationMs(selectedFx.endMs)}
                </span>
                {selectedFx.kind === 'zoom' ? (
                  <div className="inline-flex items-center gap-0.5 rounded-[7px] bg-[var(--color-bg-canvas)] p-0.5 ring-1 ring-[var(--color-border-subtle)]">
                    {[1.4, 1.7, 2.0].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => void updateFx(selectedFx.id, { scale: lvl })}
                        className={`rounded-[5px] px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors ${
                          Math.abs(selectedFx.scale - lvl) < 0.08
                            ? 'bg-sky-500 text-white'
                            : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                        }`}
                      >
                        {lvl.toFixed(1)}×
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-0.5 rounded-[7px] bg-[var(--color-bg-canvas)] p-0.5 ring-1 ring-[var(--color-border-subtle)]">
                    {([
                      [0.14, 'S'],
                      [0.2, 'M'],
                      [0.28, 'L'],
                    ] as Array<[number, string]>).map(([r, lbl]) => (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => void updateFx(selectedFx.id, { radius: r })}
                        className={`rounded-[5px] px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors ${
                          Math.abs(selectedFx.radius - r) < 0.03
                            ? 'bg-amber-500 text-zinc-950'
                            : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onStartPickEffect(selectedFx.kind, { editId: selectedFx.id })}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  Repick
                </Button>
                <button
                  type="button"
                  onClick={() => void deleteFx(selectedFx.id)}
                  aria-label="Delete effect"
                  className="inline-flex h-8.5 items-center gap-1 rounded-[var(--radius-md)] px-2.5 text-[12px] font-medium text-[var(--color-error-text)] hover:bg-[var(--color-error-subtle)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Interactive Chapter Markers & Clickable Notes */}
      <div className="space-y-3 border-t border-[var(--color-border-subtle)] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-[var(--color-text-primary)]">
            Chapters <span className="font-normal text-[var(--color-text-muted)]">({chapters.length})</span>
          </p>
          {chapters.length > 0 && (
            <Button variant="ghost" size="sm" onClick={handleCopyMarkdown}>
              {copiedMd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedMd ? 'Copied Markdown' : 'Copy Markdown'}
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newChapterTitle}
            onChange={(e) => setNewChapterTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void handleAddChapter(); }}
            placeholder={`Add chapter at ${formatDurationMs(currentTimeMs)}…`}
            className="h-9.5 flex-1 rounded-[11px] bg-[var(--color-bg-canvas)]/80 px-3.5 text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-canvas)] focus:ring-[var(--color-primary-border)] focus:outline-none"
          />
          <Button variant="secondary" size="sm" onClick={() => void handleAddChapter()} data-testid="add-chapter-btn">
            <BookmarkPlus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>

        {chapters.length > 0 && (
          <div className="divide-y divide-[var(--color-border-subtle)] max-h-52 overflow-y-auto">
            {chapters.map((ch) => (
              <div key={ch.id} className="flex items-start gap-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onSeek(ch.timeMs)}
                  className="mt-0.5 rounded-[6px] bg-[var(--color-primary-subtle)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--color-primary-text)] hover:opacity-85 shrink-0"
                >
                  {formatDurationMs(ch.timeMs)}
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <input
                    type="text"
                    value={ch.title}
                    onChange={(e) => handleUpdateChapter(ch.id, { title: e.target.value })}
                    onBlur={() => void handleCommitChapters(chapters)}
                    className="w-full bg-transparent text-[13px] font-medium text-[var(--color-text-primary)] focus:outline-none focus:bg-[var(--color-bg-subtle)] focus:px-1.5 rounded"
                  />
                  <input
                    type="text"
                    value={ch.note}
                    placeholder="Add clickable note…"
                    onChange={(e) => handleUpdateChapter(ch.id, { note: e.target.value })}
                    onBlur={() => void handleCommitChapters(chapters)}
                    className="w-full bg-transparent text-[12px] text-[var(--color-text-muted)] placeholder:text-[var(--color-text-disabled)] focus:outline-none focus:bg-[var(--color-bg-subtle)] focus:px-1.5 rounded"
                  />
                </div>
                {onStartPickEffect && (
                  <button
                    type="button"
                    title={`Add Zoom at ${formatDurationMs(ch.timeMs)}`}
                    aria-label={`Zoom at chapter ${ch.title}`}
                    onClick={() => {
                      onSeek(ch.timeMs);
                      onStartPickEffect('zoom', { atMs: ch.timeMs });
                    }}
                    className="mt-0.5 rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-sky-500/15 hover:text-sky-500"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Delete chapter ${ch.title}`}
                  onClick={() => void handleCommitChapters(chapters.filter((c) => c.id !== ch.id))}
                  className="mt-0.5 rounded-[6px] p-1 text-[var(--color-text-muted)] hover:text-[var(--color-error-text)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
