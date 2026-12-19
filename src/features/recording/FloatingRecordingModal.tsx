import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Crop,
  Flag,
  GripHorizontal,
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Settings,
  Square,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import type { AppSettings, RecordingChapter, RecordingItem, RecordingMode, RecordingQuality } from '../../shared/contracts';
import { formatDurationMs } from '../../shared/domainLogic';
import {
  computeSmartAudioBitrate,
  computeSmartVideoBitrate,
  pickBestRecorderMimeType,
  type PreferredRecorderCodec,
} from '../../shared/mediaOptimization';
import { isBareSingleKeyShortcut, matchesShortcut } from '../../shared/shortcuts';
import { Button } from '../../components/ui/Primitives';
import { api } from '../../lib/api';
import { RecordingToggleHud, type RecordingToggleFeedback } from './RecordingToggleHud';
import { renderRecordingStageFrame } from './recordingPreview';
import {
  buildRecordingAudioMix,
  createCroppedVideoStream,
  loadRecorderCodecPreference,
  playCountdownPip,
  saveRecorderCodecPreference,
  type RecordingRegionCrop,
  type RecordingUploadPayload,
} from './recordingMedia';
import {
  checkDisplayCapturePolicy,
  formatDisplayCaptureFallbackMessage,
  requestDisplayStream,
  waitForVideoFrame,
} from '../../lib/displayCapture';

type HudStatus = 'idle' | 'countdown' | 'recording' | 'paused' | 'finalizing';

export function FloatingRecordingModal({
  initialMode = 'screen',
  settings,
  onSaveRecording,
  onSaveRecordingBlob,
  onOpenFullStudio,
  onOpenSettings,
  onClose,
  onNotify,
  onRecordingStateChange,
  standalone = false,
  onStatusChange,
}: {
  initialMode?: RecordingMode;
  settings: AppSettings;
  onSaveRecording: (payload: {
    title: string;
    mode: RecordingMode;
    quality: RecordingQuality;
    dataUrl: string;
    width: number;
    height: number;
    durationMs: number;
    hasMicAudio: boolean;
    hasSystemAudio: boolean;
    hasWebcam: boolean;
    chapters?: RecordingChapter[];
    deferOptimize?: boolean;
  }) => Promise<RecordingItem | void>;
  onSaveRecordingBlob?: (blob: Blob, meta: RecordingUploadPayload) => Promise<RecordingItem>;
  onOpenFullStudio: () => void;
  onOpenSettings?: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onRecordingStateChange?: (state: { status: string; elapsedMs: number }) => void;
  standalone?: boolean;
  onStatusChange?: (status: HudStatus) => void;
}) {
  const [mode, setMode] = useState<RecordingMode>(initialMode);
  const [useMic, setUseMic] = useState(settings.recording.recordMicrophone);
  const [useSystemAudio, setUseSystemAudio] = useState(settings.recording.recordSystemAudio);
  const [showWebcam, setShowWebcam] = useState(settings.recording.showWebcamBubble);
  const [status, setStatus] = useState<HudStatus>('idle');
  const [countdownLeft, setCountdownLeft] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [chapters, setChapters] = useState<RecordingChapter[]>([]);
  const [realStreamActive, setRealStreamActive] = useState(false);
  const [policyBlocked] = useState(() => !checkDisplayCapturePolicy());
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [linuxSinks, setLinuxSinks] = useState<Array<{ name: string; description: string; monitorSource?: string }>>([]);
  const [selectedMonitorSource, setSelectedMonitorSource] = useState<string>('');
  const [codecPref, setCodecPref] = useState<PreferredRecorderCodec>(() => loadRecorderCodecPreference());
  const [selectedRegion, setSelectedRegion] = useState<RecordingRegionCrop | null>(null);
  const autoZoomHintOnRef = useRef(false);
  const [toggleFeedback, setToggleFeedback] = useState<RecordingToggleFeedback | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioMixCleanupRef = useRef<(() => void) | null>(null);
  const cropStopRef = useRef<(() => void) | null>(null);
  const cropVideoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const secTimerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const discardRef = useRef(false);
  const sysAudioActiveRef = useRef(false);
  const recordDimsRef = useRef<{ width: number; height: number }>({ width: 1280, height: 720 });
  const chaptersRef = useRef<RecordingChapter[]>([]);
  const dragStartRef = useRef<{ mx: number; my: number; ox: number; oy: number } | null>(null);
  chaptersRef.current = chapters;

  useEffect(() => {
    const loader = window.omniDesktop?.getAudioDevices ?? api.getLinuxAudioDevices;
    void loader()
      .then((inv) => {
        if (!inv) return;
        setLinuxSinks(inv.sinks || []);
        if (inv.defaultSinkMonitor) setSelectedMonitorSource((prev) => prev || inv.defaultSinkMonitor || '');
      })
      .catch(() => {});
  }, []);

  const stopStreams = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (fallbackTimerRef.current !== null) {
      window.clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (secTimerRef.current !== null) {
      window.clearInterval(secTimerRef.current);
      secTimerRef.current = null;
    }
    cropStopRef.current?.();
    cropStopRef.current = null;
    if (cropVideoRef.current) {
      cropVideoRef.current.srcObject = null;
      cropVideoRef.current = null;
    }
    audioMixCleanupRef.current?.();
    audioMixCleanupRef.current = null;
    displayStreamRef.current?.getTracks().forEach((t) => t.stop());
    displayStreamRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    setRealStreamActive(false);
  }, []);

  useEffect(() => {
    onRecordingStateChange?.({ status, elapsedMs: elapsedSec * 1000 });
    void window.omniDesktop?.setRecordingState?.({ status, elapsedMs: elapsedSec * 1000 });
  }, [status, elapsedSec, onRecordingStateChange]);

  // Listen for Kazam-style live tray controls (Pause/Resume, Stop & Save, Discard)
  useEffect(() => {
    if (!window.omniDesktop?.onDesktopCommand) return;
    return window.omniDesktop.onDesktopCommand((cmd) => {
      const rec = mediaRecorderRef.current;
      if (cmd.id === 'recording-pause-resume' && rec) {
        if (rec.state === 'recording') { rec.pause(); setStatus('paused'); }
        else if (rec.state === 'paused') { rec.resume(); setStatus('recording'); }
      } else if (cmd.id === 'recording-stop' && rec && rec.state !== 'inactive') {
        rec.stop();
      } else if (cmd.id === 'recording-discard' && rec && rec.state !== 'inactive') {
        discardRef.current = true;
        chunksRef.current = [];
        rec.stop();
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        discardRef.current = true;
        try { mediaRecorderRef.current.stop(); } catch { /* noop */ }
      }
      if (sysAudioActiveRef.current) {
        sysAudioActiveRef.current = false;
        void window.omniDesktop?.stopSystemAudioCapture?.(true);
      }
      void window.omniDesktop?.setRecordingState?.({ status: 'idle', elapsedMs: 0 });
      stopStreams();
    };
  }, [stopStreams]);

  const emitToggleFeedback = useCallback((payload: Omit<RecordingToggleFeedback, 'id'>) => {
    setToggleFeedback({ ...payload, id: Date.now() + Math.floor(Math.random() * 1000) });
  }, []);

  const addChapter = useCallback(() => {
    const timeMs = Math.max(0, Date.now() - startedAtRef.current);
    const nextNum = chaptersRef.current.length + 1;
    setChapters((prev) => [
      ...prev,
      { id: `ch-${Date.now()}`, timeMs, title: `Marker ${nextNum}`, note: '' },
    ]);
    emitToggleFeedback({
      feature: 'chapter',
      label: `Chapter ${nextNum}`,
      stateLabel: formatDurationMs(timeMs),
      active: true,
      shortcut: settings.recording.chapterMarkerKey,
    });
    onNotify(`Added marker at ${formatDurationMs(timeMs)}.`);
  }, [emitToggleFeedback, onNotify, settings.recording.chapterMarkerKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder="true"]')) return;
      const isInput = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));

      if (e.key === 'Escape' && status === 'idle') {
        e.preventDefault();
        onClose();
        return;
      }

      const canFire = (combo: string) => !(isInput && isBareSingleKeyShortcut(combo));
      if (
        (status === 'recording' || status === 'paused') &&
        canFire(settings.recording.chapterMarkerKey) &&
        matchesShortcut(e, settings.recording.chapterMarkerKey)
      ) {
        e.preventDefault();
        addChapter();
        return;
      }
      if (
        settings.recording.autoZoomEnabled &&
        canFire(settings.recording.autoZoomKey) &&
        matchesShortcut(e, settings.recording.autoZoomKey)
      ) {
        e.preventDefault();
        const next = !autoZoomHintOnRef.current;
        autoZoomHintOnRef.current = next;
        emitToggleFeedback({
          feature: 'zoom',
          label: 'Auto-Zoom',
          stateLabel: next ? `ON · ${settings.recording.autoZoomLevel.toFixed(1)}×` : 'OFF',
          active: next,
          shortcut: settings.recording.autoZoomKey,
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [status, onClose, addChapter, emitToggleFeedback, settings.recording]);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStartRef.current = { mx: e.clientX, my: e.clientY, ox: dragOffset.x, oy: dragOffset.y };
  };
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    setDragOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.mx),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.my),
    });
  };
  const endDrag = () => {
    dragStartRef.current = null;
  };

  const startRecorderWithStream = useCallback((stream: MediaStream, isAudio: boolean) => {
    const { mimeType, codec } = pickBestRecorderMimeType(
      isAudio,
      (m) => MediaRecorder.isTypeSupported(m),
      codecPref,
    );
    const recWidth = isAudio ? 0 : (recordDimsRef.current.width || stream.getVideoTracks()[0]?.getSettings?.().width || 1280);
    const recHeight = isAudio ? 0 : (recordDimsRef.current.height || stream.getVideoTracks()[0]?.getSettings?.().height || 720);
    const videoBitsPerSecond = isAudio
      ? undefined
      : computeSmartVideoBitrate({
          codec,
          width: recWidth,
          height: recHeight,
          fps: settings.recording.frameRate,
          quality: settings.recording.qualityPreset,
        });
    const audioBitsPerSecond = computeSmartAudioBitrate(isAudio);
    const recorder = new MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      ...(videoBitsPerSecond ? { videoBitsPerSecond } : {}),
      ...(stream.getAudioTracks().length > 0 ? { audioBitsPerSecond } : {}),
    });

    recorder.ondataavailable = (ev) => {
      if (ev.data?.size > 0) chunksRef.current.push(ev.data);
    };

    recorder.onerror = () => {
      discardRef.current = true;
      if (sysAudioActiveRef.current) {
        sysAudioActiveRef.current = false;
        void window.omniDesktop?.stopSystemAudioCapture?.(true);
      }
      stopStreams();
      setStatus('idle');
      setElapsedSec(0);
      onNotify('Media recorder encountered an encoding error.');
    };

    recorder.onstop = () => {
      const wasDiscarded = discardRef.current;
      discardRef.current = false;
      setStatus('finalizing');
      const finalDuration = Math.max(1000, Date.now() - startedAtRef.current);
      const finalWidth = isAudio ? 0 : recWidth;
      const finalHeight = isAudio ? 0 : recHeight;
      const recordedMime = recorder.mimeType || mimeType || (isAudio ? 'audio/webm' : 'video/webm');
      const blob = new Blob(chunksRef.current, { type: recordedMime });
      chunksRef.current = [];
      stopStreams();

      if (wasDiscarded || blob.size === 0) {
        if (sysAudioActiveRef.current) {
          sysAudioActiveRef.current = false;
          void window.omniDesktop?.stopSystemAudioCapture?.(true);
        }
        setStatus('idle');
        setElapsedSec(0);
        setChapters([]);
        onNotify(wasDiscarded ? 'Recording discarded.' : 'Recording was empty and could not be saved.');
        return;
      }

      const hadSysAudio = sysAudioActiveRef.current;
      const sysAudioPromise = hadSysAudio
        ? (() => {
            sysAudioActiveRef.current = false;
            return window.omniDesktop?.stopSystemAudioCapture?.(false) ?? Promise.resolve(null);
          })()
        : Promise.resolve(null);

      void (async () => {
        try {
          const sysRes = await sysAudioPromise.catch(() => null);
          const willAttachSysAudio = Boolean(sysRes?.ok && sysRes.dataUrl);
          const meta: RecordingUploadPayload = {
            title: `${isAudio ? 'Voice Note' : 'Quick Recording'} ${new Date().toLocaleTimeString()}`,
            mode,
            quality: settings.recording.qualityPreset,
            width: finalWidth,
            height: finalHeight,
            durationMs: finalDuration,
            hasMicAudio: useMic,
            hasSystemAudio: useSystemAudio || willAttachSysAudio,
            hasWebcam: showWebcam,
            chapters: chaptersRef.current,
            deferOptimize: willAttachSysAudio,
          };

          let savedItem: RecordingItem | void;
          if (onSaveRecordingBlob) {
            savedItem = await onSaveRecordingBlob(blob, meta);
          } else {
            savedItem = await api.uploadRecordingBlob(blob, meta);
            await onSaveRecording({ ...meta, dataUrl: 'data:video/webm;base64,' }).catch(() => {});
          }

          let audioMuxed = false;
          if (willAttachSysAudio && sysRes?.dataUrl && savedItem?.id) {
            try {
              await api.attachRecordingAudio(savedItem.id, sysRes.dataUrl);
              audioMuxed = true;
            } catch (muxErr) {
              onNotify(`Video saved, but desktop audio mux failed: ${muxErr instanceof Error ? muxErr.message : 'unknown error'}`);
            }
          }

          if (!willAttachSysAudio || audioMuxed) {
            onNotify(audioMuxed ? 'Recording saved with desktop audio.' : 'Recording saved locally.');
          }
          setStatus('idle');
          setElapsedSec(0);
          setChapters([]);
          onClose();
        } catch (err) {
          setStatus('idle');
          setElapsedSec(0);
          onNotify(`Failed to save recording: ${err instanceof Error ? err.message : 'Unknown error'}`);
        }
      })();
    };

    mediaRecorderRef.current = recorder;
    startedAtRef.current = Date.now();
    setElapsedSec(0);
    secTimerRef.current = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 500);
    recorder.start(1000);
    setStatus('recording');
  }, [codecPref, mode, onClose, onNotify, onSaveRecording, onSaveRecordingBlob, settings.recording.frameRate, settings.recording.qualityPreset, showWebcam, stopStreams, useMic, useSystemAudio]);

  // Acquire getDisplayMedia IMMEDIATELY inside click gesture (BEFORE any countdown timer!)
  const handleStart = async () => {
    if (status !== 'idle') return;
    const isAudio = mode === 'audio_only';
    try {
      let regionCrop = selectedRegion;
      if (mode === 'region' && !regionCrop && window.omniDesktop?.pickRecordingRegion) {
        const picked = await window.omniDesktop.pickRecordingRegion();
        if (!picked) {
          onNotify('Region selection cancelled.');
          return;
        }
        regionCrop = picked;
        setSelectedRegion(picked);
      }

      let rawDisplayStream: MediaStream | null = null;
      let recordStream: MediaStream | null = null;
      let usedRealScreen = false;

      if (isAudio && navigator.mediaDevices?.getUserMedia) {
        try {
          rawDisplayStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          recordStream = rawDisplayStream;
          usedRealScreen = true;
        } catch {
          onNotify('Microphone unavailable; unable to start voice note.');
          setStatus('idle');
          return;
        }
      } else {
        const res = await requestDisplayStream({ frameRate: settings.recording.frameRate, audio: useSystemAudio });
        if (res.stream) {
          rawDisplayStream = res.stream;
          usedRealScreen = true;
          const vSettings = rawDisplayStream.getVideoTracks()[0]?.getSettings?.();
          if (mode === 'region' && regionCrop) {
            const v = document.createElement('video');
            v.muted = true;
            v.playsInline = true;
            v.srcObject = rawDisplayStream;
            await v.play();
            await waitForVideoFrame(v);
            const cropped = createCroppedVideoStream({
              sourceVideo: v,
              crop: regionCrop,
              fps: settings.recording.frameRate,
            });
            if (cropped) {
              cropVideoRef.current = v;
              cropStopRef.current = cropped.stop;
              recordDimsRef.current = { width: cropped.width, height: cropped.height };
              recordStream = new MediaStream(cropped.stream.getVideoTracks());
            } else {
              recordDimsRef.current = { width: vSettings?.width || 1280, height: vSettings?.height || 720 };
              recordStream = new MediaStream(rawDisplayStream.getVideoTracks());
            }
          } else {
            recordDimsRef.current = { width: vSettings?.width || 1280, height: vSettings?.height || 720 };
            recordStream = new MediaStream(rawDisplayStream.getVideoTracks());
          }
        } else if (res.reason === 'cancelled') {
          onNotify('Screen picker cancelled.');
          setStatus('idle');
          return;
        } else {
          onNotify(formatDisplayCaptureFallbackMessage(res.reason, res.detail));
        }
      }

      if (!recordStream && !isAudio) {
        const c = document.createElement('canvas');
        c.width = 960;
        c.height = 540;
        recordDimsRef.current = { width: 960, height: 540 };
        fallbackCanvasRef.current = c;
        let tick = 0;
        const draw = () => {
          tick += 1;
          renderRecordingStageFrame({
            canvas: c,
            tick,
            mode,
            quality: settings.recording.qualityPreset,
            status: 'recording',
            frameRate: settings.recording.frameRate,
            clickHighlights: true,
            showKeystrokes: false,
            lastKeyBadge: null,
            showWebcam,
            webcamCorner: settings.recording.webcamCorner,
            webcamShape: settings.recording.webcamShape,
            mirrorWebcam: settings.recording.mirrorWebcam,
          });
        };
        draw();
        fallbackTimerRef.current = window.setInterval(draw, 40);
        if ('captureStream' in c) {
          recordStream = c.captureStream(settings.recording.frameRate);
        }
      }

      if (!recordStream) {
        setStatus('idle');
        onNotify('Could not initialize media recorder stream.');
        return;
      }

      if (!isAudio) {
        if (useMic && navigator.mediaDevices?.getUserMedia) {
          try {
            micStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true });
          } catch { /* Mic optional fallback */ }
        }
        const mix = buildRecordingAudioMix({
          displayAudioTracks: rawDisplayStream?.getAudioTracks() ?? [],
          micStream: micStreamRef.current,
          micGain: settings.recording.micGain,
        });
        audioMixCleanupRef.current = mix.cleanup;
        mix.audioTracks.forEach((t) => recordStream?.addTrack(t));
      }

      if (useSystemAudio && !isAudio && window.omniDesktop?.startSystemAudioCapture) {
        const sysStart = await window.omniDesktop
          .startSystemAudioCapture(selectedMonitorSource || undefined)
          .catch(() => ({ ok: false }));
        sysAudioActiveRef.current = Boolean(sysStart?.ok);
      }

      displayStreamRef.current = rawDisplayStream ?? recordStream;
      setRealStreamActive(usedRealScreen);
      chunksRef.current = [];
      setChapters([]);

      rawDisplayStream?.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      });

      const cd = settings.recording.countdownSeconds;
      if (cd > 0) {
        setStatus('countdown');
        setCountdownLeft(cd);
        playCountdownPip(false);
        let rem = cd;
        countdownTimerRef.current = window.setInterval(() => {
          rem -= 1;
          setCountdownLeft(rem);
          if (rem <= 0) {
            if (countdownTimerRef.current !== null) {
              window.clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
            }
            playCountdownPip(true);
            startRecorderWithStream(recordStream!, isAudio);
          } else {
            playCountdownPip(false);
          }
        }, 1000);
      } else {
        startRecorderWithStream(recordStream, isAudio);
      }
    } catch (err) {
      stopStreams();
      setStatus('idle');
      onNotify(err instanceof Error ? err.message : 'Recording failed to start.');
    }
  };

  const isLive = status === 'recording' || status === 'paused';

  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  const appDragStyle = standalone ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined;
  const appNoDragStyle = standalone ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined;

  return (
    <>
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Quick Recording Utility"
      data-testid="floating-recording-modal"
      style={standalone ? undefined : { transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)` }}
      className={
        standalone
          ? 'w-full overflow-hidden rounded-[18px] bg-[var(--color-bg-surface)] shadow-[0_14px_34px_-10px_rgba(15,23,42,0.45)] ring-1 ring-[var(--color-border-default)]'
          : 'fixed bottom-5 right-5 z-50 w-[356px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[18px] bg-[var(--color-bg-surface)] shadow-[0_22px_50px_-14px_rgba(15,23,42,0.34)] ring-1 ring-[var(--color-border-default)]'
      }
    >
      {/* Compact draggable title bar */}
      <div
        style={appDragStyle}
        onPointerDown={standalone ? undefined : startDrag}
        onPointerMove={standalone ? undefined : moveDrag}
        onPointerUp={standalone ? undefined : endDrag}
        className="flex cursor-grab items-center justify-between border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/65 px-3.5 py-2.5 active:cursor-grabbing"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="h-3.5 w-3.5 text-[var(--color-text-muted)] shrink-0" />
          <span className={`h-2 w-2 rounded-full shrink-0 ${isLive ? 'bg-[var(--color-error)] animate-pulse' : 'bg-[var(--color-primary)]'}`} />
          <span className="truncate font-[var(--font-display)] text-[13px] font-semibold text-[var(--color-text-primary)]">
            {status === 'countdown'
              ? `Starting in ${countdownLeft}…`
              : isLive
                ? `${status === 'paused' ? 'Paused' : realStreamActive ? 'Recording Screen' : 'Recording'} · ${formatDurationMs(elapsedSec * 1000)}`
                : 'Quick Recorder'}
          </span>
        </div>
        <div style={appNoDragStyle} className="flex items-center gap-0.5 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              title="Recording Preferences"
              aria-label="Recording Preferences"
              className="rounded-[7px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)]"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onOpenFullStudio();
              onClose();
            }}
            title="Open Full Recording Studio"
            aria-label="Open Full Recording Studio"
            className="rounded-[7px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={isLive || status === 'finalizing'}
            onClick={onClose}
            aria-label="Close Quick Recorder"
            className="rounded-[7px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)] disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      {isLive || status === 'finalizing' ? (
        <div className="flex items-center justify-between gap-2 p-3.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const rec = mediaRecorderRef.current;
                if (!rec) return;
                if (rec.state === 'recording') { rec.pause(); setStatus('paused'); }
                else if (rec.state === 'paused') { rec.resume(); setStatus('recording'); }
              }}
              aria-label={status === 'paused' ? 'Resume recording' : 'Pause recording'}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] px-3 text-[12.5px] font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
            >
              {status === 'paused' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {status === 'paused' ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={addChapter}
              title="Drop chapter marker"
              aria-label="Add chapter marker"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              <Flag className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                discardRef.current = true;
                chunksRef.current = [];
                mediaRecorderRef.current?.stop();
              }}
              title="Discard recording"
              aria-label="Discard recording"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] text-[var(--color-text-muted)] hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button
            variant="danger"
            size="sm"
            disabled={status === 'finalizing'}
            onClick={() => mediaRecorderRef.current?.stop()}
            className="whitespace-nowrap"
          >
            <Square className="h-3 w-3 fill-current" />
            {status === 'finalizing' ? 'Saving…' : 'Stop & Save'}
          </Button>
        </div>
      ) : (
        <div className="space-y-3.5 p-3.5">
          {/* Mode selector pills */}
          <div className="grid grid-cols-4 gap-1.5">
            {([
              { id: 'screen', label: 'Screen', icon: Monitor },
              { id: 'window', label: 'Window', icon: Video },
              { id: 'region', label: 'Region', icon: Crop },
              { id: 'audio_only', label: 'Audio', icon: Headphones },
            ] as Array<{ id: RecordingMode; label: string; icon: React.ComponentType<{ className?: string }> }>).map(
              ({ id, label, icon: Icon }) => {
                const active = mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMode(id)}
                    className={`flex flex-col items-center gap-1 rounded-[10px] border px-2 py-2 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--color-primary-border)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]'
                        : 'border-transparent bg-[var(--color-bg-subtle)]/70 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                );
              },
            )}
          </div>

          {/* Compact audio/cam toggles */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setUseMic((v) => !v)}
              aria-pressed={useMic}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                useMic
                  ? 'border-[var(--color-primary-border)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]'
                  : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] text-[var(--color-text-muted)]'
              }`}
            >
              {useMic ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
              Mic
            </button>
            {mode !== 'audio_only' && (
              <>
                <button
                  type="button"
                  onClick={() => setUseSystemAudio((v) => !v)}
                  aria-pressed={useSystemAudio}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                    useSystemAudio
                      ? 'border-[var(--color-primary-border)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]'
                      : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] text-[var(--color-text-muted)]'
                  }`}
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  System
                </button>
                <button
                  type="button"
                  onClick={() => setShowWebcam((v) => !v)}
                  aria-pressed={showWebcam}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[9px] border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                    showWebcam
                      ? 'border-[var(--color-primary-border)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]'
                      : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] text-[var(--color-text-muted)]'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  Cam
                </button>
              </>
            )}
          </div>

          {mode !== 'audio_only' && (
            <div className="grid grid-cols-2 gap-1.5">
              {useSystemAudio && linuxSinks.length > 0 && (
                <select
                  aria-label="System audio monitor source"
                  value={selectedMonitorSource}
                  onChange={(e) => setSelectedMonitorSource(e.target.value)}
                  className="h-8 rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-2 text-[11px] text-[var(--color-text-secondary)]"
                >
                  {linuxSinks.map((s) => (
                    <option key={s.monitorSource || s.name} value={s.monitorSource || ''}>
                      {s.description}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Recording codec preference"
                value={codecPref}
                onChange={(e) => {
                  const next = e.target.value as PreferredRecorderCodec;
                  setCodecPref(next);
                  saveRecorderCodecPreference(next);
                }}
                className={`h-8 rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-2 text-[11px] text-[var(--color-text-secondary)] ${
                  useSystemAudio && linuxSinks.length > 0 ? '' : 'col-span-2'
                }`}
              >
                <option value="vp9">VP9 · Smooth & Crisp</option>
                <option value="vp8">VP8 · Low CPU</option>
                <option value="av1">AV1 · Smallest File</option>
                <option value="auto">Auto Codec</option>
              </select>
            </div>
          )}

          {mode === 'region' && window.omniDesktop?.pickRecordingRegion && (
            <button
              type="button"
              onClick={() => {
                void window.omniDesktop?.pickRecordingRegion?.().then((picked) => {
                  if (picked) setSelectedRegion(picked);
                });
              }}
              className="flex w-full items-center justify-between rounded-[9px] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Crop className="h-3.5 w-3.5" />
                {selectedRegion ? `Region: ${selectedRegion.width}×${selectedRegion.height}` : 'Pick screen region…'}
              </span>
              {selectedRegion && (
                <span className="text-[10.5px] text-[var(--color-primary-text)]">Change</span>
              )}
            </button>
          )}

          {policyBlocked && mode !== 'audio_only' && (
            <p className="rounded-[9px] bg-[var(--color-warning-subtle)] px-2.5 py-2 text-[11px] leading-snug text-[var(--color-warning-text)]">
              Screen sharing is blocked inside this preview frame. Open the app in a separate browser tab to record your real screen.
            </p>
          )}

          <Button
            variant="danger"
            size="md"
            disabled={status === 'countdown'}
            onClick={() => void handleStart()}
            className="w-full justify-center"
            data-testid="quick-record-start-btn"
          >
            <span className="h-2 w-2 rounded-full bg-white" />
            {status === 'countdown' ? `Starting in ${countdownLeft}…` : mode === 'audio_only' ? 'Start Voice Note' : 'Share Screen & Record'}
          </Button>
        </div>
      )}
    </div>
    <RecordingToggleHud feedback={toggleFeedback} />
    </>
  );
}
