import React from 'react';
import { BookmarkPlus, Flashlight, MoveUpRight, Pause, Pen, Play, Square, Video, ZoomIn, ZoomOut } from 'lucide-react';
import type { RecordingChapter } from '../../shared/contracts';
import { formatBytes, formatDurationMs } from '../../shared/domainLogic';
import type { LiveDrawTool } from './recordingEffects';

export function RecordingEffectsBar({
  status,
  countdownLeft = 0,
  elapsedSec = 0,
  recordedBytes = 0,
  autoZoomEnabled,
  autoZoomActive,
  autoZoomKey,
  liveDrawTool,
  liveDrawKey,
  spotlightKey,
  chapterMarkerKey,
  liveChapters,
  onToggleAutoZoom,
  onSelectDrawTool,
  onAddChapter,
  onStart,
  onTogglePause,
  onStop,
  onCancel,
}: {
  status: string;
  countdownLeft?: number;
  elapsedSec?: number;
  recordedBytes?: number;
  autoZoomEnabled: boolean;
  autoZoomActive: boolean;
  autoZoomKey: string;
  liveDrawTool: LiveDrawTool;
  liveDrawKey: string;
  spotlightKey: string;
  chapterMarkerKey: string;
  liveChapters: RecordingChapter[];
  onToggleAutoZoom: () => void;
  onSelectDrawTool: (tool: LiveDrawTool) => void;
  onAddChapter: () => void;
  onStart?: () => void;
  onTogglePause?: () => void;
  onStop?: () => void;
  onCancel?: () => void;
}) {
  const isLive = status === 'recording' || status === 'paused';

  const toolCls = (active: boolean) =>
    `inline-flex h-8 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[11.5px] font-medium transition-colors duration-120 whitespace-nowrap ${
      active
        ? 'bg-[var(--color-primary)] text-white shadow-[0_1px_4px_rgba(37,99,235,0.35)]'
        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
    }`;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 rounded-[var(--radius-xl)] bg-[var(--color-bg-surface)] px-3 py-2 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)]">
        {/* Live Stage Effects */}
        <div className="flex flex-wrap items-center gap-0.5">
          {autoZoomEnabled && (
            <button type="button" onClick={onToggleAutoZoom} data-testid="toggle-auto-zoom-btn" className={toolCls(autoZoomActive)}>
              {autoZoomActive ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
              Zoom
              <kbd className={`rounded px-1 text-[10px] font-mono ${autoZoomActive ? 'bg-white/20 text-white' : 'bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]'}`}>{autoZoomKey}</kbd>
            </button>
          )}
          <button type="button" onClick={() => onSelectDrawTool(liveDrawTool === 'spotlight' ? 'off' : 'spotlight')} data-testid="toggle-spotlight-btn" className={toolCls(liveDrawTool === 'spotlight')}>
            <Flashlight className="h-3.5 w-3.5" />
            Spotlight
            {spotlightKey && (
              <kbd className={`rounded px-1 text-[10px] font-mono ${liveDrawTool === 'spotlight' ? 'bg-white/20 text-white' : 'bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]'}`}>{spotlightKey}</kbd>
            )}
          </button>
          <button type="button" onClick={() => onSelectDrawTool(liveDrawTool === 'pen' ? 'off' : 'pen')} data-testid="toggle-draw-btn" className={toolCls(liveDrawTool === 'pen')}>
            <Pen className="h-3.5 w-3.5" />
            Draw
            {liveDrawKey && (
              <kbd className={`rounded px-1 text-[10px] font-mono ${liveDrawTool === 'pen' ? 'bg-white/20 text-white' : 'bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]'}`}>{liveDrawKey}</kbd>
            )}
          </button>
          <button type="button" onClick={() => onSelectDrawTool(liveDrawTool === 'arrow' ? 'off' : 'arrow')} className={toolCls(liveDrawTool === 'arrow')}>
            <MoveUpRight className="h-3.5 w-3.5" />
            Arrow
          </button>
          <button
            type="button"
            onClick={onAddChapter}
            disabled={!isLive}
            title={isLive ? `Drop chapter marker (${chapterMarkerKey})` : 'Available while recording'}
            data-testid="live-chapter-btn"
            className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[11.5px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] disabled:opacity-40 whitespace-nowrap transition-colors"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-amber-500" />
            Chapter
            <kbd className="rounded bg-[var(--color-bg-subtle)] px-1 text-[10px] font-mono text-[var(--color-text-muted)]">{chapterMarkerKey}</kbd>
          </button>
        </div>

        {/* Integrated Studio Transport Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {status === 'idle' && onStart && (
            <button
              type="button"
              onClick={onStart}
              data-testid="start-recording-btn"
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[var(--color-error)] px-3.5 text-[12.5px] font-semibold text-white shadow-[0_2px_10px_rgba(220,38,38,0.3)] hover:brightness-105 active:scale-[0.98] transition-[transform,filter] whitespace-nowrap"
            >
              <span className="h-2 w-2 rounded-full bg-white" />
              Start Recording
            </button>
          )}
          {status === 'countdown' && (
            <span className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--color-bg-subtle)] px-4 font-mono text-[13px] font-semibold tabular-nums text-[var(--color-text-primary)]">
              <Video className="h-3.5 w-3.5 text-[var(--color-primary-text)]" />
              Starting in {countdownLeft}s
            </span>
          )}
          {isLive && (
            <>
              <span className="font-mono text-[13px] font-semibold tabular-nums text-[var(--color-error-text)]">
                {formatDurationMs(elapsedSec * 1000)}
              </span>
              {recordedBytes > 0 && (
                <span className="hidden sm:inline text-[12px] tabular-nums text-[var(--color-text-muted)]">
                  {formatBytes(recordedBytes)}
                </span>
              )}
              {onTogglePause && (
                <button
                  type="button"
                  onClick={onTogglePause}
                  aria-label={status === 'paused' ? 'Resume recording' : 'Pause recording'}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--color-bg-subtle)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-muted)] transition-colors"
                >
                  {status === 'paused' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                </button>
              )}
              {onStop && (
                <button
                  type="button"
                  onClick={onStop}
                  data-testid="stop-recording-btn"
                  aria-label="Stop and save recording"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--color-error)] px-3.5 text-[12px] font-semibold text-white hover:brightness-105 transition-all whitespace-nowrap"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop &amp; Save
                </button>
              )}
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-2 text-[12px] font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
                >
                  Discard
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {liveChapters.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12px] text-[var(--color-text-secondary)]">
          {liveChapters.map((ch) => (
            <span key={ch.id} className="inline-flex items-center gap-1.5 font-mono text-[11.5px] tabular-nums">
              <span className="text-amber-600 dark:text-amber-400 font-semibold">{formatDurationMs(ch.timeMs)}</span>
              <span className="font-sans text-[var(--color-text-primary)]">{ch.title}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
