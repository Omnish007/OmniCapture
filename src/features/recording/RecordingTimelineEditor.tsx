import React, { useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Check, Copy, Flag, RotateCcw, Scissors, Trash2 } from 'lucide-react';
import type { RecordingChapter, RecordingCutSegment, RecordingItem } from '../../shared/contracts';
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
  onSeek,
  onSavePatch,
  onNotify,
}: {
  recording: RecordingItem;
  currentTimeMs: number;
  videoDurationMs: number;
  onSeek: (timeMs: number) => void;
  onSavePatch: (patch: Partial<RecordingItem>) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const durationMs = Math.max(1000, videoDurationMs || recording.durationMs || 1000);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'start' | 'end' | 'playhead' | null>(null);
  const [trimStartMs, setTrimStartMs] = useState(recording.trimStartMs || 0);
  const [trimEndMs, setTrimEndMs] = useState(recording.trimEndMs || durationMs);
  const [cuts, setCuts] = useState<RecordingCutSegment[]>(recording.cuts ?? []);
  const [cutInMs, setCutInMs] = useState<number | null>(null);
  const [chapters, setChapters] = useState<RecordingChapter[]>(recording.chapters ?? []);
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [copiedMd, setCopiedMd] = useState(false);

  React.useEffect(() => {
    const safeDur = Math.max(1000, videoDurationMs || recording.durationMs || 1000);
    setTrimStartMs(Math.min(recording.trimStartMs || 0, safeDur));
    setTrimEndMs(recording.trimEndMs && recording.trimEndMs > 0 ? Math.min(recording.trimEndMs, safeDur) : safeDur);
    setCuts(recording.cuts ?? []);
    setChapters(recording.chapters ?? []);
    setCutInMs(null);
  }, [recording.id, recording.trimStartMs, recording.trimEndMs, recording.cuts, recording.chapters, recording.durationMs, videoDurationMs]);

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
    <div className="space-y-5 border-t border-[var(--color-border-subtle)] pt-5">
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
          className="relative h-12 select-none rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] cursor-pointer overflow-visible"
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
            className="h-9 flex-1 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] px-3 text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)]"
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
