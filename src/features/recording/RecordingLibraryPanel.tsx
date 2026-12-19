import React, { useMemo, useRef, useState } from 'react';
import { Camera, Crosshair, Download, Film, FileVideo, FolderOpen, Image as ImageIcon, Star, Trash2, X } from 'lucide-react';
import type { AppSettings, RecordingEffectSegment, RecordingItem } from '../../shared/contracts';
import { formatBytes, formatDurationMs } from '../../shared/domainLogic';
import { computeKeptSegments, findNextPlaybackTimeMs } from '../../shared/smartFeatures';
import { exportVideoToGifBlob } from '../../lib/gifEncoder';
import { Button, EmptyState } from '../../components/ui/Primitives';
import { RecordingTimelineEditor } from './RecordingTimelineEditor';

export function RecordingLibraryPanel({
  recordings,
  selectedRecId,
  setSelectedRecId,
  settings,
  onStartRecording,
  onUpdateRecording,
  onDeleteRecording,
  onExportMp4,
  onExtractStillFrame,
  onNotify,
}: {
  recordings: RecordingItem[];
  selectedRecId: string | null;
  setSelectedRecId: (id: string) => void;
  settings: AppSettings;
  onStartRecording: () => void;
  onUpdateRecording: (id: string, patch: Partial<RecordingItem>) => Promise<void>;
  onDeleteRecording: (id: string) => Promise<void>;
  onExportMp4: (
    id: string,
    codec?: 'h264' | 'hevc',
    options?: { speed?: number; skipSilence?: boolean },
  ) => Promise<{ downloadUrl: string; filename: string; segmentsExported?: number; silenceTrimmedSegments?: number; effectsApplied?: number; speed?: number }>;
  onExtractStillFrame: (payload: { title: string; dataUrl: string; width: number; height: number }) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const selectedRec = recordings.find((r) => r.id === selectedRecId) ?? recordings[0] ?? null;
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [videoDurationMs, setVideoDurationMs] = useState(0);
  const [exportingGif, setExportingGif] = useState(false);
  const [exportingMp4, setExportingMp4] = useState(false);
  const [mp4Codec, setMp4Codec] = useState<'h264' | 'hevc'>('h264');
  const [exportSpeed, setExportSpeed] = useState<number>(1);
  const [skipSilence, setSkipSilence] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [pickTarget, setPickTarget] = useState<{ kind: 'zoom' | 'spotlight'; editId?: string; atMs?: number } | null>(null);
  const [selectedEffectId, setSelectedEffectId] = useState<string | null>(null);
  const [effectUndoStack, setEffectUndoStack] = useState<RecordingEffectSegment[][]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoStageRef = useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    setCurrentTimeMs(0);
    setVideoDurationMs(selectedRec?.durationMs ?? 0);
    setPickTarget(null);
    setSelectedEffectId(null);
    setEffectUndoStack([]);
    if (videoRef.current) videoRef.current.playbackRate = playbackSpeed;
  }, [selectedRec?.id, selectedRec?.durationMs, playbackSpeed]);

  const activeEffects = selectedRec?.effects ?? [];

  const activeZoomPreview = useMemo(() => {
    const z = activeEffects.find(
      (e) => e.kind === 'zoom' && currentTimeMs >= e.startMs && currentTimeMs <= e.endMs,
    );
    if (!z) return { scale: 1, nx: 0.5, ny: 0.5 };
    const dur = Math.max(300, z.endMs - z.startMs);
    const ramp = Math.min(320, dur * 0.25);
    const tIn = Math.min(1, Math.max(0, (currentTimeMs - z.startMs) / ramp));
    const tOut = Math.min(1, Math.max(0, (z.endMs - currentTimeMs) / ramp));
    const factor = Math.min(tIn, tOut);
    return { scale: 1 + (z.scale - 1) * factor, nx: z.nx, ny: z.ny };
  }, [activeEffects, currentTimeMs]);

  const activeSpotlightPreview = useMemo(
    () => activeEffects.find((e) => e.kind === 'spotlight' && currentTimeMs >= e.startMs && currentTimeMs <= e.endMs) ?? null,
    [activeEffects, currentTimeMs],
  );

  const commitEffects = async (next: RecordingEffectSegment[], pushUndo = true) => {
    if (!selectedRec) return;
    if (pushUndo) {
      setEffectUndoStack((prev) => [...prev.slice(-15), selectedRec.effects ?? []]);
    }
    await onUpdateRecording(selectedRec.id, { effects: next });
  };

  const handleVideoPickClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pickTarget || !selectedRec || !videoStageRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = videoStageRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const currentList = selectedRec.effects ?? [];

    if (pickTarget.editId) {
      const updated = currentList.map((item) => (item.id === pickTarget.editId ? { ...item, nx, ny } : item));
      setPickTarget(null);
      await commitEffects(updated);
      onNotify(`Updated ${pickTarget.kind} focus point.`);
      return;
    }

    const dur = Math.max(1000, videoDurationMs || selectedRec.durationMs || 1000);
    const centerMs = Math.round(typeof pickTarget.atMs === 'number' ? pickTarget.atMs : currentTimeMs);
    const startMs = Math.max(0, centerMs - 250);
    const endMs = Math.min(dur, startMs + 3000);
    const finalStart = Math.max(0, endMs - Math.min(3000, dur));
    const created: RecordingEffectSegment = {
      id: `fx-${Date.now()}`,
      kind: pickTarget.kind,
      startMs: finalStart,
      endMs: Math.max(finalStart + 400, endMs),
      nx,
      ny,
      scale: 1.7,
      radius: 0.2,
    };
    setPickTarget(null);
    setSelectedEffectId(created.id);
    await commitEffects([...currentList, created]);
    handleSeek(created.startMs + 250);
    onNotify(`Added ${pickTarget.kind === 'zoom' ? 'Zoom 1.7×' : 'Spotlight'} block — drag its edges on the timeline to resize.`);
  };

  const keptSegments = useMemo(() => {
    if (!selectedRec) return [];
    const dur = Math.max(1000, videoDurationMs || selectedRec.durationMs || 1000);
    return computeKeptSegments(
      selectedRec.trimStartMs || 0,
      selectedRec.trimEndMs || dur,
      selectedRec.cuts ?? [],
      dur,
    );
  }, [selectedRec, videoDurationMs]);

  if (recordings.length === 0) {
    return (
      <EmptyState
        icon={<Film className="h-6 w-6" />}
        title="No recordings yet"
        description="Start a screen, window, camera, or audio walkthrough above. Your recordings stay stored locally."
        action={
          <Button variant="primary" onClick={onStartRecording}>
            Record First Walkthrough
          </Button>
        }
      />
    );
  }

  const handleSeek = (ms: number) => {
    const v = videoRef.current;
    if (v) v.currentTime = Math.max(0, ms / 1000);
    setCurrentTimeMs(Math.max(0, ms));
  };

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v || !selectedRec) return;
    const nowMs = v.currentTime * 1000;
    setCurrentTimeMs(nowMs);
    if (!v.paused && keptSegments.length > 0 && ((selectedRec.cuts?.length ?? 0) > 0 || selectedRec.trimStartMs > 0 || selectedRec.trimEndMs > 0)) {
      const step = findNextPlaybackTimeMs(nowMs, keptSegments);
      if (step.ended) {
        v.pause();
        if (step.nextMs !== null) v.currentTime = step.nextMs / 1000;
      } else if (step.nextMs !== null) {
        v.currentTime = step.nextMs / 1000;
      }
    }
  };

  const handleExportGif = async () => {
    if (!selectedRec) return;
    setExportingGif(true);
    try {
      const trimStartSec = (selectedRec.trimStartMs || 0) / 1000;
      const trimEndSec = selectedRec.trimEndMs > selectedRec.trimStartMs ? selectedRec.trimEndMs / 1000 : undefined;
      const blob = await exportVideoToGifBlob(`/api/assets/${selectedRec.filePath}`, {
        fps: settings.recording.gifFps,
        maxDurationSec: settings.recording.gifMaxDurationSec,
        trimStartSec,
        trimEndSec,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selectedRec.id}.gif`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify(`Exported GIF (${formatBytes(blob.size)}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'GIF export failed.');
    } finally {
      setExportingGif(false);
    }
  };

  const handleExportMp4 = async () => {
    if (!selectedRec) return;
    setExportingMp4(true);
    try {
      const res = await onExportMp4(selectedRec.id, mp4Codec, { speed: exportSpeed, skipSilence });
      const a = document.createElement('a');
      a.href = res.downloadUrl;
      a.download = res.filename;
      a.click();
      const extras: string[] = [];
      if (exportSpeed !== 1) extras.push(`${exportSpeed}×`);
      if (res.silenceTrimmedSegments && res.silenceTrimmedSegments > 0) {
        extras.push(`${res.silenceTrimmedSegments} pauses trimmed`);
      } else if (skipSilence) {
        extras.push('silence scan');
      }
      if (res.segmentsExported && res.segmentsExported > 1) {
        extras.push(`${res.segmentsExported} cut segments`);
      }
      if (res.effectsApplied && res.effectsApplied > 0) {
        extras.push(`${res.effectsApplied} zoom/spotlight baked`);
      }
      onNotify(`MP4 export ready (${mp4Codec.toUpperCase()}${extras.length ? ` · ${extras.join(' · ')}` : ''}): ${res.filename}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'MP4 export failed.');
    } finally {
      setExportingMp4(false);
    }
  };

  const handleExtractFrame = async () => {
    const v = videoRef.current;
    if (!v || !selectedRec) return;
    if (v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
      onNotify('Video frame is still loading — play or seek briefly and try again.');
      return;
    }
    const w = v.videoWidth;
    const h = v.videoHeight;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')?.drawImage(v, 0, 0, w, h);
    await onExtractStillFrame({
      title: `${selectedRec.title} · Frame`,
      dataUrl: c.toDataURL('image/png'),
      width: w,
      height: h,
    });
    onNotify('Saved still frame to Captures.');
  };

  return (
    <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 items-start">
      <div className="lg:col-span-4 space-y-2.5">
        {recordings.map((rec) => {
          const active = selectedRec?.id === rec.id;
          return (
            <div
              key={rec.id}
              className={`group flex items-center gap-3 rounded-[16px] px-4 py-3.5 transition-[background-color,box-shadow] ${
                active
                  ? 'bg-[var(--color-bg-surface)] ring-1 ring-[var(--color-primary-border)] shadow-[var(--shadow-surface-md)]'
                  : 'bg-[var(--color-bg-surface)]/55 ring-1 ring-[var(--color-border-subtle)] hover:bg-[var(--color-bg-surface)]'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedRecId(rec.id)}
                className="flex flex-1 items-center gap-3 text-left min-w-0"
              >
                <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] ${active ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]' : 'bg-[var(--color-bg-canvas)]/80 text-[var(--color-text-muted)]'}`}>
                  <Film className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-[var(--color-text-primary)]">{rec.title}</p>
                  <p className="mt-0.5 truncate text-[12px] tabular-nums text-[var(--color-text-muted)]">
                    {formatDurationMs(rec.durationMs)} · {formatBytes(rec.fileSizeBytes)}
                    {(rec.chapters?.length ?? 0) > 0 ? ` · ${rec.chapters.length} ch` : ''}
                    {(rec.cuts?.length ?? 0) > 0 ? ` · ${rec.cuts.length} cuts` : ''}
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-0.5 shrink-0">
                <button type="button" aria-label={`Favorite ${rec.title}`} onClick={() => void onUpdateRecording(rec.id, { isFavorite: !rec.isFavorite })} className="rounded-[var(--radius-sm)] p-1.5 hover:bg-[var(--color-bg-subtle)]">
                  <Star className={`h-3.5 w-3.5 ${rec.isFavorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--color-text-muted)]'}`} />
                </button>
                <button type="button" aria-label={`Delete ${rec.title}`} onClick={() => void onDeleteRecording(rec.id)} className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {selectedRec && (
        <div className="lg:col-span-8 rounded-[20px] bg-[var(--color-bg-surface)] p-6 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-[var(--font-display)] text-[15.5px] font-semibold text-[var(--color-text-primary)] truncate">
                {selectedRec.title}
              </h3>
              <p className="mt-0.5 text-[12px] tabular-nums text-[var(--color-text-muted)]">
                {selectedRec.mode.replace('_', ' ')} · {selectedRec.quality} · {formatDurationMs(selectedRec.durationMs)} · {formatBytes(selectedRec.fileSizeBytes)}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="secondary" size="sm" onClick={() => void handleExtractFrame()}>
                <Camera className="h-3.5 w-3.5" />
                Still Frame
              </Button>
              {window.omniDesktop?.showInFolder && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void window.omniDesktop?.showInFolder?.({ kind: 'recording', relativePath: selectedRec.filePath });
                  }}
                  title="Show recording in file manager"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  Folder
                </Button>
              )}
              <a
                href={`/api/assets/${selectedRec.filePath}`}
                download={`${selectedRec.id}.webm`}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] px-3 text-[12.5px] font-medium text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)] hover:bg-[var(--color-bg-muted)] transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                WebM
              </a>
            </div>
          </div>

          <div
            ref={videoStageRef}
            className="relative overflow-hidden rounded-[var(--radius-lg)] bg-slate-950 ring-1 ring-white/5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
          >
            <video
              ref={videoRef}
              key={selectedRec.id}
              controls={!pickTarget}
              onLoadedMetadata={(e) => {
                e.currentTarget.playbackRate = playbackSpeed;
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setVideoDurationMs(Math.round(d * 1000));
              }}
              onTimeUpdate={handleTimeUpdate}
              src={`/api/assets/${selectedRec.filePath}`}
              style={{
                transform: activeZoomPreview.scale > 1.005 ? `scale(${activeZoomPreview.scale.toFixed(3)})` : undefined,
                transformOrigin: `${(activeZoomPreview.nx * 100).toFixed(1)}% ${(activeZoomPreview.ny * 100).toFixed(1)}%`,
                transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              className="block w-full max-h-80"
            />

            {/* Live Spotlight Preview */}
            {activeSpotlightPreview && !pickTarget && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute rounded-[10px] border-2 border-amber-400/90 transition-all duration-150"
                style={{
                  width: `${Math.min(76, Math.max(20, activeSpotlightPreview.radius * 230))}%`,
                  height: `${Math.min(76, Math.max(24, activeSpotlightPreview.radius * 185))}%`,
                  left: `${Math.max(4, Math.min(96, activeSpotlightPreview.nx * 100))}%`,
                  top: `${Math.max(4, Math.min(96, activeSpotlightPreview.ny * 100))}%`,
                  transform: 'translate(-50%, -50%)',
                  boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.54)',
                }}
              />
            )}

            {/* Click-on-frame Target Picker Overlay */}
            {pickTarget && (
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => void handleVideoPickClick(e)}
                onKeyDown={(e) => { if (e.key === 'Escape') setPickTarget(null); }}
                className="absolute inset-0 z-20 flex cursor-crosshair flex-col items-center justify-start bg-zinc-950/25 p-3"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="flex items-center gap-2 rounded-full bg-zinc-950/90 px-3 py-1.5 text-[12px] font-medium text-white shadow-lg ring-1 ring-white/20 backdrop-blur-md"
                >
                  <Crosshair className={`h-3.5 w-3.5 ${pickTarget.kind === 'zoom' ? 'text-sky-400' : 'text-amber-400'}`} />
                  <span>
                    Click anywhere on the frame to aim {pickTarget.kind === 'zoom' ? 'Zoom' : 'Spotlight'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickTarget(null)}
                    aria-label="Cancel target pick"
                    className="ml-1 rounded-full p-0.5 text-zinc-400 hover:bg-white/15 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Unified Playback & Export Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] bg-[var(--color-bg-subtle)]/55 px-3 py-2 ring-1 ring-[var(--color-border-subtle)]">
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] font-medium text-[var(--color-text-muted)]">Speed</span>
              <div className="inline-flex items-center gap-0.5 rounded-[9px] bg-[var(--color-bg-canvas)] p-0.5 ring-1 ring-[var(--color-border-subtle)]">
                {[1, 1.25, 1.5, 2].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => {
                      setPlaybackSpeed(spd);
                      if (videoRef.current) videoRef.current.playbackRate = spd;
                    }}
                    aria-pressed={playbackSpeed === spd}
                    className={`rounded-[6px] px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                      playbackSpeed === spd
                        ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs ring-1 ring-[var(--color-border-subtle)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    {spd}×
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="MP4 codec"
                value={mp4Codec}
                onChange={(e) => setMp4Codec(e.target.value as 'h264' | 'hevc')}
                className="h-8.5 rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] px-2.5 text-[12px] font-medium text-[var(--color-text-secondary)]"
              >
                <option value="h264">H.264</option>
                <option value="hevc">HEVC</option>
              </select>
              <select
                aria-label="MP4 export speed"
                value={exportSpeed}
                onChange={(e) => setExportSpeed(Number(e.target.value))}
                className="h-8.5 rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] px-2.5 font-mono text-[12px] font-medium text-[var(--color-text-secondary)]"
              >
                <option value={1}>1×</option>
                <option value={1.25}>1.25×</option>
                <option value={1.5}>1.5×</option>
                <option value={2}>2×</option>
              </select>
              <button
                type="button"
                aria-pressed={skipSilence}
                onClick={() => setSkipSilence((v) => !v)}
                title="Automatically cut silent pauses (>0.7s) during MP4 export"
                className={`inline-flex h-8.5 items-center rounded-[var(--radius-md)] px-2.5 text-[12px] font-medium ring-1 transition-colors ${
                  skipSilence
                    ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] ring-[var(--color-primary-border)]'
                    : 'bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] ring-[var(--color-border-default)] hover:bg-[var(--color-bg-canvas)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                Skip Silence
              </button>
              <span className="mx-0.5 hidden sm:block h-4 w-px bg-[var(--color-border-default)]" />
              <Button variant="secondary" size="sm" disabled={exportingGif} onClick={() => void handleExportGif()}>
                <ImageIcon className="h-3.5 w-3.5" />
                {exportingGif ? 'Exporting…' : 'GIF'}
              </Button>
              <Button variant="primary" size="sm" disabled={exportingMp4} onClick={() => void handleExportMp4()}>
                <FileVideo className="h-3.5 w-3.5" />
                {exportingMp4 ? 'Transcoding…' : 'Export MP4'}
              </Button>
            </div>
          </div>

          <RecordingTimelineEditor
            recording={selectedRec}
            currentTimeMs={currentTimeMs}
            videoDurationMs={videoDurationMs}
            selectedEffectId={selectedEffectId}
            canUndoEffects={effectUndoStack.length > 0}
            onSelectEffect={setSelectedEffectId}
            onStartPickEffect={(kind, opts) => {
              videoRef.current?.pause();
              setPickTarget({ kind, editId: opts?.editId, atMs: opts?.atMs });
            }}
            onCommitEffects={commitEffects}
            onUndoEffects={async () => {
              if (!effectUndoStack.length || !selectedRec) return;
              const prev = effectUndoStack[effectUndoStack.length - 1];
              setEffectUndoStack((s) => s.slice(0, -1));
              await onUpdateRecording(selectedRec.id, { effects: prev });
              onNotify('Undid timeline effect change.');
            }}
            onSeek={handleSeek}
            onSavePatch={(patch) => onUpdateRecording(selectedRec.id, patch)}
            onNotify={onNotify}
          />
        </div>
      )}
    </div>
  );
}
