import React, { useMemo, useRef, useState } from 'react';
import { Camera, Download, Film, FileVideo, FolderOpen, Image as ImageIcon, Star, Trash2 } from 'lucide-react';
import type { AppSettings, RecordingItem } from '../../shared/contracts';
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
  onExportMp4: (id: string, codec?: 'h264' | 'hevc') => Promise<{ downloadUrl: string; filename: string; segmentsExported?: number }>;
  onExtractStillFrame: (payload: { title: string; dataUrl: string; width: number; height: number }) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const selectedRec = recordings.find((r) => r.id === selectedRecId) ?? recordings[0] ?? null;
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [videoDurationMs, setVideoDurationMs] = useState(0);
  const [exportingGif, setExportingGif] = useState(false);
  const [exportingMp4, setExportingMp4] = useState(false);
  const [mp4Codec, setMp4Codec] = useState<'h264' | 'hevc'>('h264');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  React.useEffect(() => {
    setCurrentTimeMs(0);
    setVideoDurationMs(selectedRec?.durationMs ?? 0);
  }, [selectedRec?.id, selectedRec?.durationMs]);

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
      const res = await onExportMp4(selectedRec.id, mp4Codec);
      const a = document.createElement('a');
      a.href = res.downloadUrl;
      a.download = res.filename;
      a.click();
      const segMsg = res.segmentsExported && res.segmentsExported > 1 ? ` (${res.segmentsExported} cut segments stitched)` : '';
      onNotify(`MP4 export ready (${mp4Codec.toUpperCase()}): ${res.filename}${segMsg}`);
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
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      <div className="lg:col-span-4 space-y-2">
        {recordings.map((rec) => {
          const active = selectedRec?.id === rec.id;
          return (
            <div
              key={rec.id}
              className={`group flex items-center gap-3 rounded-[var(--radius-lg)] px-3.5 py-3 transition-[background-color,box-shadow] ${
                active
                  ? 'bg-[var(--color-bg-surface)] ring-1 ring-[var(--color-primary-border)] shadow-[var(--shadow-surface-xs)]'
                  : 'bg-[var(--color-bg-surface)]/55 ring-1 ring-[var(--color-border-subtle)] hover:bg-[var(--color-bg-surface)]'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedRecId(rec.id)}
                className="flex flex-1 items-center gap-3 text-left min-w-0"
              >
                <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] ${active ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]' : 'bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]'}`}>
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
        <div className="lg:col-span-8 rounded-[var(--radius-xl)] bg-[var(--color-bg-surface)] p-5 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-[var(--font-display)] text-[15.5px] font-semibold text-[var(--color-text-primary)] truncate">
                {selectedRec.title}
              </h3>
              <p className="mt-0.5 text-[12px] tabular-nums text-[var(--color-text-muted)]">
                {selectedRec.mode.replace('_', ' ')} · {selectedRec.quality} · {formatDurationMs(selectedRec.durationMs)} · {formatBytes(selectedRec.fileSizeBytes)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => void handleExtractFrame()}>
                <Camera className="h-3.5 w-3.5" />
                Still Frame
              </Button>
              <span className="mx-0.5 hidden sm:block h-4 w-px bg-[var(--color-border-subtle)]" />
              <Button variant="secondary" size="sm" disabled={exportingGif} onClick={() => void handleExportGif()}>
                <ImageIcon className="h-3.5 w-3.5" />
                {exportingGif ? 'Exporting…' : 'GIF'}
              </Button>
              <select
                aria-label="MP4 codec"
                value={mp4Codec}
                onChange={(e) => setMp4Codec(e.target.value as 'h264' | 'hevc')}
                className="h-8 rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-2 text-[12px] text-[var(--color-text-secondary)]"
              >
                <option value="h264">H.264</option>
                <option value="hevc">HEVC</option>
              </select>
              <Button variant="secondary" size="sm" disabled={exportingMp4} onClick={() => void handleExportMp4()}>
                <FileVideo className="h-3.5 w-3.5" />
                {exportingMp4 ? 'Transcoding…' : 'MP4'}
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
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] px-3 text-[12.5px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-muted)] transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                WebM
              </a>
            </div>
          </div>

          <div className="overflow-hidden rounded-[var(--radius-lg)] bg-slate-950 ring-1 ring-white/5">
            <video
              ref={videoRef}
              key={selectedRec.id}
              controls
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) setVideoDurationMs(Math.round(d * 1000));
              }}
              onTimeUpdate={handleTimeUpdate}
              src={`/api/assets/${selectedRec.filePath}`}
              className="block w-full max-h-80"
            />
          </div>

          <RecordingTimelineEditor
            recording={selectedRec}
            currentTimeMs={currentTimeMs}
            videoDurationMs={videoDurationMs}
            onSeek={handleSeek}
            onSavePatch={(patch) => onUpdateRecording(selectedRec.id, patch)}
            onNotify={onNotify}
          />
        </div>
      )}
    </div>
  );
}
