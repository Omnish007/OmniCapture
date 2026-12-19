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
    `inline-flex h-7.5 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition-all duration-150 whitespace-nowrap ${
      active
        ? 'bg-blue-600/12 text-blue-700 ring-1 ring-blue-500/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:bg-blue-500/22 dark:text-sky-200 dark:ring-sky-400/45 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_2px_10px_-2px_rgba(59,130,246,0.45)]'
        : 'text-slate-600 hover:bg-slate-900/[0.06] hover:text-slate-900 dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white'
    }`;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 rounded-full bg-gradient-to-b from-white/[0.98] to-slate-50/[0.98] dark:from-[#1f2430]/96 dark:to-[#11141b]/96 px-2.5 py-1.5 text-slate-900 dark:text-zinc-100 ring-1 ring-slate-900/10 dark:ring-white/[0.12] shadow-[0_14px_34px_-12px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_18px_42px_-12px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl">
        {/* Live Stage Effects inside recessed trough */}
        <div className="flex flex-wrap items-center gap-0.5 rounded-full bg-slate-900/[0.05] dark:bg-black/35 p-[3px] ring-1 ring-inset ring-slate-900/[0.05] dark:ring-white/[0.06]">
          {autoZoomEnabled && (
            <button type="button" onClick={onToggleAutoZoom} data-testid="toggle-auto-zoom-btn" className={toolCls(autoZoomActive)}>
              {autoZoomActive ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
              Zoom
              <kbd className={`rounded-full px-1.5 py-[1px] text-[9.5px] font-mono ${autoZoomActive ? 'bg-blue-600/15 text-blue-800 dark:bg-white/15 dark:text-white' : 'bg-slate-900/[0.06] text-slate-500 dark:bg-white/[0.07] dark:text-zinc-400'}`}>{autoZoomKey}</kbd>
            </button>
          )}
          <button type="button" onClick={() => onSelectDrawTool(liveDrawTool === 'spotlight' ? 'off' : 'spotlight')} data-testid="toggle-spotlight-btn" className={toolCls(liveDrawTool === 'spotlight')}>
            <Flashlight className="h-3.5 w-3.5" />
            Spotlight
            {spotlightKey && (
              <kbd className={`rounded-full px-1.5 py-[1px] text-[9.5px] font-mono ${liveDrawTool === 'spotlight' ? 'bg-blue-600/15 text-blue-800 dark:bg-white/15 dark:text-white' : 'bg-slate-900/[0.06] text-slate-500 dark:bg-white/[0.07] dark:text-zinc-400'}`}>{spotlightKey}</kbd>
            )}
          </button>
          <button type="button" onClick={() => onSelectDrawTool(liveDrawTool === 'pen' ? 'off' : 'pen')} data-testid="toggle-draw-btn" className={toolCls(liveDrawTool === 'pen')}>
            <Pen className="h-3.5 w-3.5" />
            Draw
            {liveDrawKey && (
              <kbd className={`rounded-full px-1.5 py-[1px] text-[9.5px] font-mono ${liveDrawTool === 'pen' ? 'bg-blue-600/15 text-blue-800 dark:bg-white/15 dark:text-white' : 'bg-slate-900/[0.06] text-slate-500 dark:bg-white/[0.07] dark:text-zinc-400'}`}>{liveDrawKey}</kbd>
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
            className="inline-flex h-7.5 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium text-slate-600 hover:bg-slate-900/[0.06] hover:text-slate-900 dark:text-zinc-300 dark:hover:bg-white/[0.08] dark:hover:text-white disabled:opacity-35 whitespace-nowrap transition-colors"
          >
            <BookmarkPlus className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
            Marker
            <kbd className="rounded-full bg-slate-900/[0.06] dark:bg-white/[0.07] px-1.5 py-[1px] text-[9.5px] font-mono text-slate-500 dark:text-zinc-400">{chapterMarkerKey}</kbd>
          </button>
        </div>

        {/* Integrated Studio Transport Controls */}
        <div className="flex items-center gap-2 shrink-0 pr-0.5">
          {status === 'idle' && onStart && (
            <button
              type="button"
              onClick={onStart}
              data-testid="start-recording-btn"
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-gradient-to-b from-rose-500 to-rose-600 px-4 text-[12.5px] font-semibold text-white shadow-[0_6px_16px_-4px_rgba(225,29,72,0.6),inset_0_1px_0_rgba(255,255,255,0.28)] hover:brightness-105 active:scale-[0.97] transition-[transform,filter] whitespace-nowrap"
            >
              <span className="h-2 w-2 rounded-full bg-white" />
              Start Recording
            </button>
          )}
          {status === 'countdown' && (
            <span className="inline-flex h-8.5 items-center gap-2 rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] px-3.5 font-mono text-[12.5px] font-semibold tabular-nums text-slate-900 dark:text-white ring-1 ring-slate-900/10 dark:ring-white/[0.1]">
              <Video className="h-3.5 w-3.5 text-blue-600 dark:text-sky-300" />
              Starting in {countdownLeft}s
            </span>
          )}
          {isLive && (
            <>
              <span className="inline-flex items-center gap-1.5 font-mono text-[12.5px] font-semibold tabular-nums text-rose-600 dark:text-rose-300">
                <span className={`h-2 w-2 rounded-full ${status === 'paused' ? 'bg-amber-500 dark:bg-amber-400' : 'bg-rose-500 animate-pulse'}`} />
                {formatDurationMs(elapsedSec * 1000)}
              </span>
              {recordedBytes > 0 && (
                <span className="hidden sm:inline text-[11.5px] tabular-nums text-slate-500 dark:text-zinc-400">
                  {formatBytes(recordedBytes)}
                </span>
              )}
              {onTogglePause && (
                <button
                  type="button"
                  onClick={onTogglePause}
                  aria-label={status === 'paused' ? 'Resume recording' : 'Pause recording'}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/[0.07] text-slate-800 ring-1 ring-slate-900/10 hover:bg-slate-900/[0.12] dark:bg-white/[0.09] dark:text-zinc-100 dark:ring-white/[0.08] dark:hover:bg-white/[0.16] transition-colors"
                >
                  {status === 'paused' ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5" />}
                </button>
              )}
              {onStop && (
                <button
                  type="button"
                  onClick={onStop}
                  data-testid="stop-recording-btn"
                  aria-label="Stop and save recording"
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-gradient-to-b from-rose-500 to-rose-600 px-3.5 text-[12px] font-semibold text-white shadow-[0_6px_16px_-4px_rgba(225,29,72,0.58),inset_0_1px_0_rgba(255,255,255,0.28)] hover:brightness-105 transition-all whitespace-nowrap"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                  Stop &amp; Save
                </button>
              )}
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-2 text-[12px] font-medium text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white"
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
