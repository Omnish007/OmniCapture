import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  Crop,
  EyeOff,
  GripHorizontal,
  Headphones,
  Keyboard,
  Maximize2,
  Mic,
  MicOff,
  Monitor,
  MousePointerClick,
  Pause,
  Pencil,
  Play,
  Settings,
  Square,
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
  loadClickRipplesPreference,
  loadHideRecorderBarPreference,
  loadKeystrokesPreference,
  loadRecorderCodecPreference,
  loadRecorderDelayPreference,
  playCountdownPip,
  saveClickRipplesPreference,
  saveHideRecorderBarPreference,
  saveKeystrokesPreference,
  saveRecorderCodecPreference,
  saveRecorderDelayPreference,
  type RecorderDelayOption,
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
  onLayoutChange,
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
  onLayoutChange?: (dims: { width: number; height: number; anchorRight?: boolean }) => void;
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
  const [delaySec, setDelaySec] = useState<RecorderDelayOption>(() =>
    loadRecorderDelayPreference(settings.recording.countdownSeconds),
  );
  const [selectedRegion, setSelectedRegion] = useState<RecordingRegionCrop | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [hideBarWhileRecording, setHideBarWhileRecording] = useState<boolean>(() => loadHideRecorderBarPreference());
  const [clickRipplesEnabled, setClickRipplesEnabled] = useState<boolean>(() => loadClickRipplesPreference());
  const [keystrokesEnabled, setKeystrokesEnabled] = useState<boolean>(() => loadKeystrokesPreference());
  const [inputMonitorNote, setInputMonitorNote] = useState<string>('');
  const [micMuted, setMicMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [effectsMode, setEffectsMode] = useState<
    'off' | 'pen' | 'highlighter' | 'arrow' | 'rect' | 'ellipse' | 'line' | 'spotlight' | 'zoom-target'
  >('off');
  const [cursorTrackingSupported, setCursorTrackingSupported] = useState(false);
  const effectsModeRef = useRef<
    'off' | 'pen' | 'highlighter' | 'arrow' | 'rect' | 'ellipse' | 'line' | 'spotlight' | 'zoom-target'
  >('off');
  const cursorTrackingRef = useRef(false);
  const micMutedRef = useRef(false);
  effectsModeRef.current = effectsMode;
  cursorTrackingRef.current = cursorTrackingSupported;
  micMutedRef.current = micMuted;
  const [toggleFeedback, setToggleFeedback] = useState<RecordingToggleFeedback | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioMixCleanupRef = useRef<(() => void) | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const setMicMutedTrackRef = useRef<((muted: boolean) => void) | null>(null);
  const micMeterTimerRef = useRef<number | null>(null);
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
    void window.omniDesktop?.getEffectsState?.()
      .then((st) => {
        if (!st) return;
        setCursorTrackingSupported(Boolean(st.cursorTracking));
        if (st.inputMonitor?.mode === 'wayland-limited') {
          setInputMonitorNote('Wayland: hotkeys & overlay clicks show; use X11 for global clicks/keys.');
        }
      })
      .catch(() => {});
    void window.omniDesktop?.setEffectsPrefs?.({
      ripplesEnabled: clickRipplesEnabled,
      keysEnabled: keystrokesEnabled,
    });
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
    if (micMeterTimerRef.current !== null) {
      window.clearInterval(micMeterTimerRef.current);
      micMeterTimerRef.current = null;
    }
    micAnalyserRef.current = null;
    setMicMutedTrackRef.current = null;
    setMicLevel(0);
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

  const setRemoteEffectsMode = useCallback(
    (next: 'off' | 'pen' | 'highlighter' | 'arrow' | 'rect' | 'ellipse' | 'line' | 'spotlight' | 'zoom-target') => {
      setEffectsMode(next);
      effectsModeRef.current = next;
      void window.omniDesktop?.setEffectsMode?.(next);
    },
    [],
  );

  const toggleDrawEffect = useCallback(() => {
    const cur = effectsModeRef.current;
    const isDrawing =
      cur === 'pen' || cur === 'highlighter' || cur === 'arrow' || cur === 'rect' || cur === 'ellipse' || cur === 'line';
    const next = isDrawing ? 'off' : 'pen';
    setRemoteEffectsMode(next);
    emitToggleFeedback({
      feature: next === 'pen' ? 'pen' : 'draw_off',
      label: 'Live Draw',
      stateLabel: next === 'off' ? 'OFF' : 'ON',
      active: next !== 'off',
      shortcut: settings.recording.liveDrawKey,
    });
  }, [emitToggleFeedback, setRemoteEffectsMode, settings.recording.liveDrawKey]);

  const toggleSpotlightEffect = useCallback(() => {
    if (!cursorTrackingRef.current) {
      // Wayland Option 1: keep effectsWindow strictly draw-only so no extra Alt+Tab window appears.
      emitToggleFeedback({
        feature: 'spotlight',
        label: 'Spotlight',
        stateLabel: 'In Timeline',
        active: false,
        shortcut: settings.recording.spotlightKey,
      });
      onNotify('On Wayland, Spotlight is added cleanly in the Timeline Editor after recording (no extra Alt+Tab window).');
      return;
    }
    const next = effectsModeRef.current === 'spotlight' ? 'off' : 'spotlight';
    setRemoteEffectsMode(next);
    emitToggleFeedback({
      feature: 'spotlight',
      label: 'Spotlight',
      stateLabel: next === 'spotlight' ? 'ON' : 'OFF',
      active: next === 'spotlight',
      shortcut: settings.recording.spotlightKey,
    });
  }, [emitToggleFeedback, onNotify, setRemoteEffectsMode, settings.recording.spotlightKey]);

  const toggleZoomEffect = useCallback(() => {
    const timeMs =
      status === 'recording' || status === 'paused' ? Math.max(0, Date.now() - startedAtRef.current) : 0;
    const nextNum = chaptersRef.current.length + 1;
    setChapters((prev) => [
      ...prev,
      { id: `ch-${Date.now()}`, timeMs, title: `Zoom ${nextNum}`, note: 'Zoom marker' },
    ]);
    emitToggleFeedback({
      feature: 'zoom',
      label: 'Zoom Marker',
      stateLabel: formatDurationMs(timeMs),
      active: true,
      shortcut: settings.recording.autoZoomKey,
    });
    onNotify(`Zoom marker dropped at ${formatDurationMs(timeMs)} — click it in Timeline Editor after recording.`);
  }, [emitToggleFeedback, onNotify, settings.recording.autoZoomKey, status]);

  const toggleMicMute = useCallback(() => {
    if (!useMic) {
      onNotify('Microphone was disabled before recording started.');
      return;
    }
    const next = !micMutedRef.current;
    micMutedRef.current = next;
    setMicMuted(next);
    if (next) setMicLevel(0);
    setMicMutedTrackRef.current?.(next);
    void window.omniDesktop?.setMicMutedState?.(next);
    emitToggleFeedback({
      feature: 'chapter',
      label: next ? 'Mic Muted' : 'Mic Live',
      stateLabel: next ? 'OFF' : 'ON',
      active: !next,
      shortcut: 'Ctrl+Alt+N',
    });
  }, [emitToggleFeedback, onNotify, useMic]);

  const toggleRipplesPref = useCallback(() => {
    setClickRipplesEnabled((prev) => {
      const next = !prev;
      saveClickRipplesPreference(next);
      void window.omniDesktop?.setEffectsPrefs?.({ ripplesEnabled: next });
      return next;
    });
  }, []);

  const toggleKeystrokesPref = useCallback(() => {
    setKeystrokesEnabled((prev) => {
      const next = !prev;
      saveKeystrokesPreference(next);
      void window.omniDesktop?.setEffectsPrefs?.({ keysEnabled: next });
      return next;
    });
  }, []);

  // Listen for Kazam-style live tray controls + dynamic recording-effect global hotkeys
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
      } else if (cmd.id === 'recording-toggle-mic') {
        toggleMicMute();
      } else if (cmd.id === 'recording-toggle-zoom') {
        toggleZoomEffect();
      } else if (cmd.id === 'recording-toggle-draw') {
        toggleDrawEffect();
      } else if (cmd.id === 'recording-toggle-spotlight') {
        toggleSpotlightEffect();
      } else if (cmd.id === 'recording-add-chapter') {
        addChapter();
      } else if (cmd.id === 'effects-mode' && cmd.mode) {
        const next = cmd.mode as
          | 'off'
          | 'pen'
          | 'highlighter'
          | 'arrow'
          | 'rect'
          | 'ellipse'
          | 'line'
          | 'spotlight'
          | 'zoom-target';
        setEffectsMode(next);
        effectsModeRef.current = next;
      }
    });
  }, [addChapter, toggleDrawEffect, toggleMicMute, toggleSpotlightEffect, toggleZoomEffect]);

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
      void window.omniDesktop?.setEffectsMode?.('off');
      void window.omniDesktop?.setRecordingZoomActive?.(false);
      void window.omniDesktop?.setZoomOverlayState?.({ active: false, scale: 1.65, nx: 0.5, ny: 0.5, expiresAtMs: null });
      void window.omniDesktop?.setRecordingState?.({ status: 'idle', elapsedMs: 0 });
      stopStreams();
    };
  }, [stopStreams]);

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
        !isInput &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'm'
      ) {
        e.preventDefault();
        toggleMicMute();
        return;
      }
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
        toggleZoomEffect();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [status, onClose, addChapter, toggleMicMute, toggleZoomEffect, settings.recording]);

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
      void window.omniDesktop?.setRecorderHidden?.(false);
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
      setEffectsMode('off');
      effectsModeRef.current = 'off';
      void window.omniDesktop?.setEffectsMode?.('off');
      void window.omniDesktop?.setRecordingZoomActive?.(false);
      stopStreams();

      if (wasDiscarded || blob.size === 0) {
        if (sysAudioActiveRef.current) {
          sysAudioActiveRef.current = false;
          void window.omniDesktop?.stopSystemAudioCapture?.(true);
        }
        void window.omniDesktop?.setRecorderHidden?.(false);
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
    const shouldAutoHide = standalone && !isAudio && hideBarWhileRecording && Boolean(window.omniDesktop?.setRecorderHidden);
    if (shouldAutoHide) {
      void window.omniDesktop?.setRecorderHidden?.(true, true);
      window.setTimeout(() => {
        if (mediaRecorderRef.current === recorder && recorder.state === 'inactive') {
          startedAtRef.current = Date.now();
          recorder.start(1000);
          setStatus('recording');
        }
      }, 160);
    } else {
      recorder.start(1000);
      setStatus('recording');
    }
  }, [codecPref, hideBarWhileRecording, mode, onClose, onNotify, onSaveRecording, onSaveRecordingBlob, settings.recording.frameRate, settings.recording.qualityPreset, showWebcam, standalone, stopStreams, useMic, useSystemAudio]);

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
          // Always record crisp, uncropped full-resolution video unless user explicitly selected a region.
          // Zoom & Spotlight are applied smoothly post-recording in the Timeline Editor.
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
        micAnalyserRef.current = mix.analyser;
        setMicMutedTrackRef.current = mix.setMicMuted;
        micMutedRef.current = false;
        setMicMuted(false);
        void window.omniDesktop?.setMicMutedState?.(false);
        mix.audioTracks.forEach((t) => recordStream?.addTrack(t));
        if (mix.analyser) {
          const buf = new Uint8Array(mix.analyser.frequencyBinCount);
          micMeterTimerRef.current = window.setInterval(() => {
            if (!micAnalyserRef.current || micMutedRef.current) {
              setMicLevel(0);
              return;
            }
            micAnalyserRef.current.getByteTimeDomainData(buf);
            let sumSq = 0;
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / Math.max(1, buf.length));
            setMicLevel(Math.min(1, rms * 4.2));
          }, 90);
        }
      } else {
        const micTracks = rawDisplayStream?.getAudioTracks() ?? [];
        setMicMutedTrackRef.current = (muted) => {
          micTracks.forEach((t) => { t.enabled = !muted; });
        };
        micMutedRef.current = false;
        setMicMuted(false);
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

      const cd = delaySec;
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
    if (!onLayoutChange) return;
    if (isLive || status === 'finalizing') {
      // Single calm, predictable pill size — zero resizing jumps while recording
      onLayoutChange({ width: mode === 'audio_only' ? 356 : 398, height: 68, anchorRight: standalone });
      return;
    }
    let h = 356;
    if (optionsOpen && mode !== 'audio_only') {
      h += cursorTrackingSupported ? 128 : 56;
      if (standalone) h += 62;
    }
    if (mode === 'region' && Boolean(window.omniDesktop?.pickRecordingRegion)) h += 44;
    if (policyBlocked && mode !== 'audio_only') h += 54;
    onLayoutChange({ width: 368, height: h });
  }, [status, isLive, optionsOpen, mode, policyBlocked, standalone, cursorTrackingSupported, onStatusChange, onLayoutChange]);

  const appDragStyle = standalone ? ({ WebkitAppRegion: 'drag' } as React.CSSProperties) : undefined;
  const appNoDragStyle = standalone ? ({ WebkitAppRegion: 'no-drag' } as React.CSSProperties) : undefined;
  const drawActive = effectsMode === 'pen' || effectsMode === 'arrow';
  const codecShortLabel = codecPref === 'auto' ? 'Auto' : codecPref.toUpperCase();
  const micActiveDotClass =
    !useMic
      ? 'bg-zinc-500/60'
      : micMuted
        ? 'bg-rose-500/80'
        : micLevel > 0.14
          ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
          : 'bg-emerald-500/45';

  if (isLive || status === 'finalizing') {
    return (
      <>
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Live Recording Controls"
          data-testid="floating-recording-modal"
          style={standalone ? undefined : { transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)` }}
          onPointerDown={standalone ? undefined : startDrag}
          onPointerMove={standalone ? undefined : moveDrag}
          onPointerUp={standalone ? undefined : endDrag}
          className={
            standalone
              ? 'flex h-[52px] w-full items-center justify-between gap-2 rounded-full bg-gradient-to-b from-[#1f2430]/96 to-[#11141b]/96 pl-3 pr-2 text-zinc-100 shadow-[0_22px_52px_-12px_rgba(0,0,0,0.75),0_6px_16px_-4px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.16)] ring-1 ring-white/[0.12] backdrop-blur-2xl'
              : 'fixed bottom-5 right-5 z-50 flex h-[52px] cursor-grab items-center justify-between gap-2 rounded-full bg-gradient-to-b from-[#1f2430]/96 to-[#11141b]/96 pl-3 pr-2 text-zinc-100 shadow-[0_22px_52px_-12px_rgba(0,0,0,0.72),0_6px_16px_-4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.16)] ring-1 ring-white/[0.12] backdrop-blur-2xl active:cursor-grabbing'
          }
        >
          {/* Dedicated small drag grip + live status & timer */}
          <div
            style={appDragStyle}
            title="Drag bar"
            className="flex items-center gap-2 cursor-grab active:cursor-grabbing shrink-0"
          >
            <GripHorizontal className="h-3.5 w-3.5 text-zinc-500" />
            <span
              title={status === 'paused' ? 'Paused' : realStreamActive ? 'Recording live screen' : 'Recording'}
              className={`h-2 w-2 rounded-full shrink-0 ${
                status === 'paused'
                  ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]'
                  : 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.85)] animate-pulse'
              }`}
            />
            <span className="min-w-[42px] font-mono text-[12.5px] font-semibold tabular-nums text-zinc-50">
              {formatDurationMs(elapsedSec * 1000)}
            </span>
          </div>

          {/* Recessed calm 6-control trough: Pause · Mic · Draw · Hide */}
          <div
            style={appNoDragStyle}
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center gap-0.5 rounded-full bg-black/35 p-[3px] ring-1 ring-inset ring-white/[0.06] shrink-0"
          >
            <button
              type="button"
              onClick={() => {
                const rec = mediaRecorderRef.current;
                if (!rec) return;
                if (rec.state === 'recording') { rec.pause(); setStatus('paused'); }
                else if (rec.state === 'paused') { rec.resume(); setStatus('recording'); }
              }}
              title={status === 'paused' ? 'Resume recording' : 'Pause recording'}
              aria-label={status === 'paused' ? 'Resume recording' : 'Pause recording'}
              className="flex h-7.5 w-7.5 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-white"
            >
              {status === 'paused' ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={toggleMicMute}
              title={
                !useMic
                  ? 'Mic disabled'
                  : micMuted
                    ? 'Unmute mic (M or Ctrl+Alt+N)'
                    : 'Mute mic (M or Ctrl+Alt+N)'
              }
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              aria-pressed={micMuted}
              className={`relative flex h-7.5 w-7.5 items-center justify-center rounded-full transition-colors ${
                !useMic
                  ? 'text-zinc-600'
                  : micMuted
                    ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/40'
                    : 'text-zinc-300 hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              {micMuted || !useMic ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
              <span
                className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full transition-all duration-100 ${micActiveDotClass}`}
                style={{ transform: !micMuted && useMic ? `scale(${1 + micLevel * 0.45})` : undefined }}
              />
            </button>

            {mode !== 'audio_only' && (
              <button
                type="button"
                onClick={toggleDrawEffect}
                title={`Live Draw (${settings.recording.liveDrawKey}) — auto-fading ink`}
                aria-label="Toggle Live Draw"
                aria-pressed={drawActive}
                className={`flex h-7.5 w-7.5 items-center justify-center rounded-full transition-colors ${
                  drawActive
                    ? 'bg-blue-500/25 text-sky-200 ring-1 ring-sky-400/50 shadow-[0_0_12px_-2px_rgba(56,189,248,0.5)]'
                    : 'text-zinc-300 hover:bg-white/[0.1] hover:text-white'
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}

            {standalone && window.omniDesktop?.setRecorderHidden && (
              <button
                type="button"
                onClick={() => void window.omniDesktop?.setRecorderHidden?.(true, true)}
                title="Hide bar (Ctrl+Alt+R or top menu to restore · Ctrl+Alt+M marks a moment)"
                aria-label="Hide recorder bar"
                className="flex h-7.5 w-7.5 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-white"
              >
                <EyeOff className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            style={appNoDragStyle}
            disabled={status === 'finalizing'}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => mediaRecorderRef.current?.stop()}
            className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-b from-rose-500 to-rose-600 px-3.5 text-[12px] font-semibold text-white shadow-[0_6px_16px_-4px_rgba(225,29,72,0.6),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:brightness-105 active:scale-[0.97] disabled:opacity-60"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            {status === 'finalizing' ? 'Saving' : 'Stop'}
          </button>
        </div>
        {!standalone && <RecordingToggleHud feedback={toggleFeedback} />}
      </>
    );
  }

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
          ? 'w-full overflow-hidden rounded-[22px] bg-gradient-to-b from-[#1f2430]/96 to-[#131720]/96 text-zinc-100 shadow-[0_24px_56px_-14px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] ring-1 ring-white/[0.12] backdrop-blur-2xl'
          : 'fixed bottom-5 right-5 z-50 w-[356px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[22px] bg-gradient-to-b from-[#1f2430]/96 to-[#131720]/96 text-zinc-100 shadow-[0_26px_60px_-14px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.14)] ring-1 ring-white/[0.12] backdrop-blur-2xl'
      }
    >
      {/* Clean draggable header */}
      <div
        style={appDragStyle}
        onPointerDown={standalone ? undefined : startDrag}
        onPointerMove={standalone ? undefined : moveDrag}
        onPointerUp={standalone ? undefined : endDrag}
        className="flex cursor-grab items-center justify-between px-4 pt-3.5 pb-2 active:cursor-grabbing"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)] shrink-0" />
          <span className="truncate font-[var(--font-display)] text-[13.5px] font-semibold tracking-[-0.015em] text-zinc-50">
            {status === 'countdown' ? `Starting in ${countdownLeft}…` : 'Quick Recorder'}
          </span>
        </div>
        <div style={appNoDragStyle} className="flex items-center gap-0.5 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              title="Recording Preferences"
              aria-label="Recording Preferences"
              className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.09] hover:text-white"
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
            className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.09] hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick Recorder"
            className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.09] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Calm, minimal idle body */}
      <div className="space-y-3 px-4 pb-4 pt-1">
        {/* Recessed segmented mode bar */}
        <div className="grid grid-cols-4 gap-1 rounded-[13px] bg-black/35 p-1 ring-1 ring-inset ring-white/[0.06]">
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
                  className={`flex flex-col items-center gap-1 rounded-[9px] px-1.5 py-2 text-[11px] font-medium transition-all ${
                    active
                      ? 'bg-white/[0.14] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] ring-1 ring-white/[0.1]'
                      : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            },
          )}
        </div>

        {/* Clean audio & camera pills */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setUseMic((v) => !v)}
            aria-pressed={useMic}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[10px] border px-2.5 py-2 text-[12px] font-medium transition-colors ${
              useMic
                ? 'border-sky-400/40 bg-sky-500/18 text-sky-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                : 'border-white/[0.07] bg-black/25 text-zinc-400 hover:text-zinc-100'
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
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[10px] border px-2.5 py-2 text-[12px] font-medium transition-colors ${
                  useSystemAudio
                    ? 'border-sky-400/40 bg-sky-500/18 text-sky-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'border-white/[0.07] bg-black/25 text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Volume2 className="h-3.5 w-3.5" />
                System
              </button>
              <button
                type="button"
                onClick={() => setShowWebcam((v) => !v)}
                aria-pressed={showWebcam}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[10px] border px-2.5 py-2 text-[12px] font-medium transition-colors ${
                  showWebcam
                    ? 'border-sky-400/40 bg-sky-500/18 text-sky-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'border-white/[0.07] bg-black/25 text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Camera className="h-3.5 w-3.5" />
                Cam
              </button>
            </>
          )}
        </div>

        {/* Sculpted Delay selector row (Off / 3s / 5s / 10s) */}
        <div className="flex items-center justify-between gap-2 rounded-[11px] bg-black/25 px-2.5 py-1.5 ring-1 ring-white/[0.06]">
          <span className="pl-0.5 text-[11.5px] font-medium text-zinc-400">Delay</span>
          <div className="inline-flex items-center gap-0.5 rounded-full bg-black/40 p-0.5 ring-1 ring-inset ring-white/[0.05]">
            {([0, 3, 5, 10] as const).map((sec) => {
              const active = delaySec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  data-testid={`recorder-delay-${sec}`}
                  aria-pressed={active}
                  onClick={() => {
                    setDelaySec(sec);
                    saveRecorderDelayPreference(sec);
                  }}
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium transition-all ${
                    active
                      ? 'bg-white/[0.16] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {sec === 0 ? 'Off' : `${sec}s`}
                </button>
              );
            })}
          </div>
        </div>

        {mode === 'region' && window.omniDesktop?.pickRecordingRegion && (
          <button
            type="button"
            onClick={() => {
              void window.omniDesktop?.pickRecordingRegion?.().then((picked) => {
                if (picked) setSelectedRegion(picked);
              });
            }}
            className="flex w-full items-center justify-between rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/55 px-3 py-2 text-[11.5px] font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Crop className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
              {selectedRegion ? `${selectedRegion.width} × ${selectedRegion.height}` : 'Select screen region…'}
            </span>
            {selectedRegion && (
              <span className="text-[11px] font-semibold text-[var(--color-primary-text)]">Change</span>
            )}
          </button>
        )}

        {/* Collapsible Options disclosure (keeps codec / sink selectors out of the way until needed) */}
        {mode !== 'audio_only' && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setOptionsOpen((v) => !v)}
              aria-expanded={optionsOpen}
              className="flex w-full items-center justify-between rounded-[9px] px-1 py-0.5 text-[11.5px] font-medium text-[var(--color-text-muted)] transition-colors hover:text-[var(--color-text-primary)]"
            >
              <span className="inline-flex items-center gap-1">
                <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${optionsOpen ? 'rotate-180' : ''}`} />
                Options
              </span>
              <span className="font-mono text-[10.5px] tabular-nums opacity-80">
                {codecShortLabel} · {settings.recording.frameRate}fps{standalone && hideBarWhileRecording ? ' · Auto-hide' : ''}
              </span>
            </button>

            {optionsOpen && (
              <div className="space-y-2 pt-0.5">
                <div className="grid grid-cols-2 gap-1.5">
                  {useSystemAudio && linuxSinks.length > 0 && (
                    <select
                      aria-label="System audio monitor source"
                      value={selectedMonitorSource}
                      onChange={(e) => setSelectedMonitorSource(e.target.value)}
                      className="h-8 rounded-[9px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-2 text-[11px] text-[var(--color-text-secondary)] outline-none focus:border-[var(--color-primary-border)]"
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
                    className={`h-8 rounded-[9px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-2 text-[11px] text-[var(--color-text-secondary)] outline-none focus:border-[var(--color-primary-border)] ${
                      useSystemAudio && linuxSinks.length > 0 ? '' : 'col-span-2'
                    }`}
                  >
                    <option value="vp9">VP9 · Balanced & Crisp</option>
                    <option value="vp8">VP8 · Low CPU</option>
                    <option value="av1">AV1 · Smallest File</option>
                    <option value="auto">Auto Codec</option>
                  </select>
                </div>

                {cursorTrackingSupported && (
                  <>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={clickRipplesEnabled}
                      onClick={toggleRipplesPref}
                      className="flex w-full items-center justify-between rounded-[9px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/45 px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <MousePointerClick className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                        Click ripples
                      </span>
                      <span
                        className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                          clickRipplesEnabled ? 'bg-[var(--color-primary)] justify-end' : 'bg-[var(--color-border-strong)]/60 justify-start'
                        }`}
                      >
                        <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                      </span>
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={keystrokesEnabled}
                      onClick={toggleKeystrokesPref}
                      className="flex w-full items-center justify-between rounded-[9px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/45 px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Keyboard className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                        Keystroke overlay
                      </span>
                      <span
                        className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                          keystrokesEnabled ? 'bg-[var(--color-primary)] justify-end' : 'bg-[var(--color-border-strong)]/60 justify-start'
                        }`}
                      >
                        <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                      </span>
                    </button>
                  </>
                )}

                {standalone && (
                  <>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hideBarWhileRecording}
                      onClick={() => {
                        const next = !hideBarWhileRecording;
                        setHideBarWhileRecording(next);
                        saveHideRecorderBarPreference(next);
                      }}
                      className="flex w-full items-center justify-between rounded-[9px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/45 px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <EyeOff className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                        Hide bar while recording
                      </span>
                      <span
                        className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                          hideBarWhileRecording ? 'bg-[var(--color-primary)] justify-end' : 'bg-[var(--color-border-strong)]/60 justify-start'
                        }`}
                      >
                        <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                      </span>
                    </button>
                    <p className="px-1 text-[10px] leading-snug text-[var(--color-text-muted)]">
                      Zoom &amp; Spotlight are added cleanly after recording in Studio Timeline. Press Ctrl+Alt+M to bookmark a moment.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {policyBlocked && mode !== 'audio_only' && (
          <p className="rounded-[10px] bg-[var(--color-warning-subtle)] px-3 py-2 text-[11px] leading-snug text-[var(--color-warning-text)]">
            Screen sharing is blocked inside this preview frame. Open in a separate tab to record your desktop.
          </p>
        )}

        <Button
          variant="danger"
          size="md"
          disabled={status === 'countdown'}
          onClick={() => void handleStart()}
          className="h-10 w-full justify-center rounded-[12px] bg-rose-600 font-semibold shadow-[0_8px_20px_-6px_rgba(225,29,72,0.55)] hover:bg-rose-500"
          data-testid="quick-record-start-btn"
        >
          <span className="h-2 w-2 rounded-full bg-white" />
          {status === 'countdown' ? `Starting in ${countdownLeft}…` : mode === 'audio_only' ? 'Start Voice Note' : 'Start Recording'}
        </Button>
      </div>
    </div>
    {!standalone && <RecordingToggleHud feedback={toggleFeedback} />}
    </>
  );
}
