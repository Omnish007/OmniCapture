import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Crop, Headphones, Keyboard, Layers, LayoutTemplate, Mic, MicOff, Monitor, Settings, Volume2 } from 'lucide-react';
import type { AppSettings, RecordingChapter, RecordingItem, RecordingMode, RecordingQuality } from '../../shared/contracts';
import { formatDurationMs } from '../../shared/domainLogic';
import { api } from '../../lib/api';
import {
  computeSmartAudioBitrate,
  computeSmartVideoBitrate,
  pickBestRecorderMimeType,
  type PreferredRecorderCodec,
} from '../../shared/mediaOptimization';
import { isBareSingleKeyShortcut, matchesShortcut } from '../../shared/shortcuts';
import { Button, SectionHeader, Switch } from '../../components/ui/Primitives';
import { RecordingLibraryPanel } from './RecordingLibraryPanel';
import { RecordingEffectsBar } from './RecordingEffectsBar';
import { RecordingToggleHud, type RecordingToggleFeedback } from './RecordingToggleHud';
import { renderRecordingStageFrame } from './recordingPreview';
import {
  INITIAL_KEYSTROKE_STATE,
  KEYSTROKE_FADE_MS,
  isSensitiveFieldMeta,
  stepKeystrokeOverlayState,
  type KeystrokeOverlayState,
} from './keystrokeFormatter';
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
  pruneFadedStrokes,
  stepAutoZoomCamera,
  type CameraZoomState,
  type LiveDrawStroke,
  type LiveDrawTool,
  type LiveStrokePoint,
} from './recordingEffects';
import {
  checkDisplayCapturePolicy,
  formatDisplayCaptureFallbackMessage,
  requestDisplayStream,
  waitForVideoFrame,
} from '../../lib/displayCapture';

type RecorderStatus = 'idle' | 'countdown' | 'recording' | 'paused' | 'finalizing';

export const ScreenRecordingStudio = React.memo(function ScreenRecordingStudio({
  recordings,
  settings,
  onSaveRecording,
  onSaveRecordingBlob,
  onUpdateRecording,
  onDeleteRecording,
  onExportMp4,
  onExtractStillFrame,
  onNotify,
  onOpenSettings,
  onRecordingStateChange,
}: {
  recordings: RecordingItem[];
  settings: AppSettings;
  onSaveRecording: (payload: {
    title: string; mode: RecordingMode; quality: RecordingQuality; dataUrl: string;
    width: number; height: number; durationMs: number;
    hasMicAudio: boolean; hasSystemAudio: boolean; hasWebcam: boolean;
    chapters?: RecordingChapter[];
    deferOptimize?: boolean;
  }) => Promise<RecordingItem | void>;
  onSaveRecordingBlob?: (blob: Blob, meta: RecordingUploadPayload) => Promise<RecordingItem>;
  onUpdateRecording: (id: string, patch: Partial<RecordingItem>) => Promise<void>;
  onDeleteRecording: (id: string) => Promise<void>;
  onExportMp4: (
    id: string,
    codec?: 'h264' | 'hevc',
    options?: { speed?: number; skipSilence?: boolean },
  ) => Promise<{ downloadUrl: string; filename: string; segmentsExported?: number; silenceTrimmedSegments?: number; effectsApplied?: number; speed?: number }>;
  onExtractStillFrame: (payload: { title: string; dataUrl: string; width: number; height: number }) => Promise<void>;
  onNotify: (msg: string) => void;
  onOpenSettings?: () => void;
  onRecordingStateChange?: (state: { status: RecorderStatus; elapsedMs: number }) => void;
}) {
  const [mode, setMode] = useState<RecordingMode>(settings.recording.defaultMode);
  const [quality, setQuality] = useState<RecordingQuality>(settings.recording.qualityPreset);
  const [useMic, setUseMic] = useState(settings.recording.recordMicrophone);
  const [micGain, setMicGain] = useState(settings.recording.micGain);
  const [useSystemAudio, setUseSystemAudio] = useState(settings.recording.recordSystemAudio);
  const [showWebcam, setShowWebcam] = useState(settings.recording.showWebcamBubble);
  const [webcamCorner, setWebcamCorner] = useState(settings.recording.webcamCorner);
  const [clickHighlights, setClickHighlights] = useState(settings.recording.showClickHighlights);
  const [showKeystrokes, setShowKeystrokes] = useState(settings.recording.showKeystrokes);
  const [keystrokeState, setKeystrokeState] = useState<KeystrokeOverlayState>(INITIAL_KEYSTROKE_STATE);
  const keystrokeTimerRef = useRef<number | null>(null);

  const [autoZoomActive, setAutoZoomActive] = useState(false);
  const [liveDrawTool, setLiveDrawTool] = useState<LiveDrawTool>('off');
  const [liveChapters, setLiveChapters] = useState<RecordingChapter[]>([]);
  const [toggleFeedback, setToggleFeedback] = useState<RecordingToggleFeedback | null>(null);

  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [linuxSinks, setLinuxSinks] = useState<Array<{ name: string; description: string; monitorSource?: string }>>([]);
  const [selectedMonitorSource, setSelectedMonitorSource] = useState<string>('');
  const [codecPref, setCodecPref] = useState<PreferredRecorderCodec>(() => loadRecorderCodecPreference());
  const [selectedRegion, setSelectedRegion] = useState<RecordingRegionCrop | null>(null);
  const [selectedMicId, setSelectedMicId] = useState<string>('');
  const [selectedCamId, setSelectedCamId] = useState<string>('');

  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [countdownLeft, setCountdownLeft] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBytes, setRecordedBytes] = useState(0);
  const [useLiveScreenPicker, setUseLiveScreenPicker] = useState(true);
  const [policyBlocked] = useState(() => !checkDisplayCapturePolicy());
  const [selectedRecId, setSelectedRecId] = useState<string | null>(recordings[0]?.id ?? null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const micMeterBarRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioMixCleanupRef = useRef<(() => void) | null>(null);
  const cropStopRef = useRef<(() => void) | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recordDimsRef = useRef<{ width: number; height: number }>({ width: 1280, height: 720 });
  const startedAtRef = useRef<number>(0);
  const discardRef = useRef(false);
  const sysAudioActiveRef = useRef(false);

  // High-frequency refs keep 60fps canvas rendering & elapsed timer isolated from React keystroke re-renders
  const cursorRef = useRef<LiveStrokePoint>({ x: 640, y: 360 });
  const zoomRef = useRef<CameraZoomState>({ scale: 1, centerX: 640, centerY: 360 });
  const strokesRef = useRef<LiveDrawStroke[]>([]);
  const drawingStrokeRef = useRef<LiveDrawStroke | null>(null);
  const autoZoomActiveRef = useRef(false);
  autoZoomActiveRef.current = autoZoomActive;
  const liveDrawToolRef = useRef<LiveDrawTool>('off');
  liveDrawToolRef.current = liveDrawTool;
  const liveChaptersRef = useRef<RecordingChapter[]>([]);
  liveChaptersRef.current = liveChapters;
  const stagePropsRef = useRef({
    mode, quality, status, frameRate: settings.recording.frameRate,
    clickHighlights, showKeystrokes, keystrokeState, showWebcam, webcamCorner,
    webcamShape: settings.recording.webcamShape, mirrorWebcam: settings.recording.mirrorWebcam,
    autoZoomEnabled: settings.recording.autoZoomEnabled, autoZoomLevel: settings.recording.autoZoomLevel,
    autoZoomKey: settings.recording.autoZoomKey, liveDrawKey: settings.recording.liveDrawKey,
    spotlightKey: settings.recording.spotlightKey,
  });
  stagePropsRef.current = {
    mode, quality, status, frameRate: settings.recording.frameRate,
    clickHighlights, showKeystrokes, keystrokeState, showWebcam, webcamCorner,
    webcamShape: settings.recording.webcamShape, mirrorWebcam: settings.recording.mirrorWebcam,
    autoZoomEnabled: settings.recording.autoZoomEnabled, autoZoomLevel: settings.recording.autoZoomLevel,
    autoZoomKey: settings.recording.autoZoomKey, liveDrawKey: settings.recording.liveDrawKey,
    spotlightKey: settings.recording.spotlightKey,
  };

  const emitToggleFeedback = useCallback((payload: Omit<RecordingToggleFeedback, 'id'>) => {
    setToggleFeedback({ ...payload, id: Date.now() + Math.floor(Math.random() * 1000) });
  }, []);

  const announceDrawTool = useCallback(
    (next: LiveDrawTool) => {
      if (next === 'spotlight') {
        emitToggleFeedback({ feature: 'spotlight', label: 'Spotlight', stateLabel: 'ON', active: true, shortcut: settings.recording.spotlightKey });
      } else if (next === 'pen') {
        emitToggleFeedback({ feature: 'pen', label: 'Live Draw', stateLabel: 'Pen', active: true, shortcut: settings.recording.liveDrawKey });
      } else if (next === 'arrow') {
        emitToggleFeedback({ feature: 'arrow', label: 'Live Draw', stateLabel: 'Arrow', active: true, shortcut: settings.recording.liveDrawKey });
      } else {
        emitToggleFeedback({ feature: 'draw_off', label: 'Live Draw / Spotlight', stateLabel: 'OFF', active: false, shortcut: settings.recording.liveDrawKey });
      }
    },
    [emitToggleFeedback, settings.recording.liveDrawKey, settings.recording.spotlightKey],
  );

  const toggleAutoZoom = useCallback(() => {
    if (!settings.recording.autoZoomEnabled) return;
    const next = !autoZoomActiveRef.current;
    autoZoomActiveRef.current = next;
    setAutoZoomActive(next);
    emitToggleFeedback({
      feature: 'zoom',
      label: 'Auto-Zoom',
      stateLabel: next ? `ON · ${settings.recording.autoZoomLevel.toFixed(1)}×` : 'OFF',
      active: next,
      shortcut: settings.recording.autoZoomKey,
    });
  }, [emitToggleFeedback, settings.recording.autoZoomEnabled, settings.recording.autoZoomKey, settings.recording.autoZoomLevel]);

  const addLiveChapter = useCallback(() => {
    const timeMs = status === 'recording' || status === 'paused' ? Math.max(0, Date.now() - startedAtRef.current) : 0;
    const nextNum = liveChaptersRef.current.length + 1;
    setLiveChapters((prev) => [...prev, { id: `ch-${Date.now()}`, timeMs, title: `Chapter ${nextNum}`, note: '' }]);
    emitToggleFeedback({
      feature: 'chapter',
      label: `Chapter ${nextNum}`,
      stateLabel: formatDurationMs(timeMs),
      active: true,
      shortcut: settings.recording.chapterMarkerKey,
    });
    onNotify(`Chapter dropped at ${formatDurationMs(timeMs)}.`);
  }, [status, onNotify, emitToggleFeedback, settings.recording.chapterMarkerKey]);

  const syncRemoteEffects = useCallback((next: LiveDrawTool) => {
    liveDrawToolRef.current = next;
    setLiveDrawTool(next);
    if (status === 'recording' || status === 'paused') {
      void window.omniDesktop?.setEffectsMode?.(next)?.then((res) => {
        if (next === 'spotlight' && res && res.mode === 'off') {
          liveDrawToolRef.current = 'off';
          setLiveDrawTool('off');
          onNotify('On Wayland, Spotlight is added cleanly in the Timeline Editor after recording (no extra Alt+Tab window).');
        }
      });
    }
  }, [onNotify, status]);

  useEffect(() => {
    void window.omniDesktop?.setEffectsPrefs?.({
      ripplesEnabled: clickHighlights,
      keysEnabled: showKeystrokes,
    });
  }, [clickHighlights, showKeystrokes]);

  useEffect(() => {
    if (status === 'idle' || status === 'finalizing') {
      void window.omniDesktop?.setEffectsMode?.('off');
    }
  }, [status]);

  useEffect(() => {
    onRecordingStateChange?.({ status, elapsedMs: elapsedSec * 1000 });
    void window.omniDesktop?.setRecordingState?.({ status, elapsedMs: elapsedSec * 1000 });
  }, [status, elapsedSec, onRecordingStateChange]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then((devs) => {
      setAudioDevices(devs.filter((d) => d.kind === 'audioinput'));
      setVideoDevices(devs.filter((d) => d.kind === 'videoinput'));
    }).catch(() => {});
  }, []);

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
      } else if (cmd.id === 'recording-toggle-zoom') {
        toggleAutoZoom();
      } else if (cmd.id === 'recording-toggle-draw') {
        const isDraw = liveDrawToolRef.current !== 'off' && liveDrawToolRef.current !== 'spotlight';
        const next: LiveDrawTool = isDraw ? 'off' : 'pen';
        syncRemoteEffects(next);
        announceDrawTool(next);
      } else if (cmd.id === 'recording-toggle-spotlight') {
        const next: LiveDrawTool = liveDrawToolRef.current === 'spotlight' ? 'off' : 'spotlight';
        syncRemoteEffects(next);
        emitToggleFeedback({
          feature: next === 'spotlight' ? 'spotlight' : 'draw_off',
          label: 'Spotlight',
          stateLabel: next === 'spotlight' ? 'ON' : 'OFF',
          active: next === 'spotlight',
          shortcut: settings.recording.spotlightKey,
        });
      } else if (cmd.id === 'recording-add-chapter') {
        addLiveChapter();
      } else if (cmd.id === 'effects-mode' && cmd.mode) {
        const next = cmd.mode as LiveDrawTool;
        liveDrawToolRef.current = next;
        setLiveDrawTool(next);
      }
    });
  }, [addLiveChapter, announceDrawTool, emitToggleFeedback, settings.recording.spotlightKey, syncRemoteEffects, toggleAutoZoom]);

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
      void window.omniDesktop?.setRecordingState?.({ status: 'idle', elapsedMs: 0 });
    };
  }, []);

  // Custom modifier-combo hotkeys for Auto-Zoom, Live Draw/Spotlight, Chapter Markers, and optional Keystrokes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-shortcut-recorder="true"]')) return;
      const isInput = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable));

      const zoomCombo = settings.recording.autoZoomKey;
      const drawCombo = settings.recording.liveDrawKey;
      const spotlightCombo = settings.recording.spotlightKey;
      const chapterCombo = settings.recording.chapterMarkerKey;

      const canFire = (combo: string) => Boolean(combo.trim()) && !(isInput && isBareSingleKeyShortcut(combo));

      if (settings.recording.autoZoomEnabled && canFire(zoomCombo) && matchesShortcut(e, zoomCombo)) {
        e.preventDefault();
        toggleAutoZoom();
        return;
      }
      if (canFire(spotlightCombo) && matchesShortcut(e, spotlightCombo)) {
        e.preventDefault();
        const next: LiveDrawTool = liveDrawToolRef.current === 'spotlight' ? 'off' : 'spotlight';
        syncRemoteEffects(next);
        emitToggleFeedback({
          feature: next === 'spotlight' ? 'spotlight' : 'draw_off',
          label: 'Spotlight',
          stateLabel: next === 'spotlight' ? 'ON' : 'OFF',
          active: next === 'spotlight',
          shortcut: spotlightCombo,
        });
        return;
      }
      if (canFire(drawCombo) && matchesShortcut(e, drawCombo)) {
        e.preventDefault();
        const isDraw = liveDrawToolRef.current !== 'off' && liveDrawToolRef.current !== 'spotlight';
        const next: LiveDrawTool = isDraw ? 'off' : 'pen';
        syncRemoteEffects(next);
        announceDrawTool(next);
        return;
      }
      if ((status === 'recording' || status === 'paused') && canFire(chapterCombo) && matchesShortcut(e, chapterCombo)) {
        e.preventDefault();
        addLiveChapter();
        return;
      }

      if (!showKeystrokes) {
        setKeystrokeState(INITIAL_KEYSTROKE_STATE);
        return;
      }
      const fieldMeta = target as (HTMLInputElement | null);
      const isSensitiveField = settings.recording.suppressSensitiveKeys && isSensitiveFieldMeta(fieldMeta);
      setKeystrokeState((prev) =>
        stepKeystrokeOverlayState(
          prev,
          {
            key: e.key,
            code: e.code,
            ctrlKey: e.ctrlKey,
            altKey: e.altKey,
            shiftKey: e.shiftKey,
            metaKey: e.metaKey,
          },
          Date.now(),
          { isSensitiveField },
        ),
      );
      if (keystrokeTimerRef.current !== null) window.clearTimeout(keystrokeTimerRef.current);
      keystrokeTimerRef.current = window.setTimeout(() => {
        keystrokeTimerRef.current = null;
        setKeystrokeState(INITIAL_KEYSTROKE_STATE);
      }, KEYSTROKE_FADE_MS + 40);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (keystrokeTimerRef.current !== null) {
        window.clearTimeout(keystrokeTimerRef.current);
        keystrokeTimerRef.current = null;
      }
    };
  }, [showKeystrokes, status, settings.recording, addLiveChapter, toggleAutoZoom, announceDrawTool, emitToggleFeedback]);

  useEffect(() => {
    if (!useMic || status !== 'recording') {
      if (micMeterBarRef.current) micMeterBarRef.current.style.width = useMic ? '18%' : '0%';
      return;
    }
    let rafId = 0;
    let lastMeterMs = 0;
    const freq = analyserRef.current ? new Uint8Array(analyserRef.current.frequencyBinCount) : null;
    const updateMeter = (now: number) => {
      if (now - lastMeterMs >= 66 && micMeterBarRef.current) {
        lastMeterMs = now;
        let pct = 18;
        if (analyserRef.current && freq) {
          analyserRef.current.getByteFrequencyData(freq);
          pct = Math.min(100, Math.round((freq.reduce((a, b) => a + b, 0) / Math.max(1, freq.length)) * 1.35 * micGain));
        } else {
          pct = Math.min(100, Math.round((24 + Math.abs(Math.sin(now / 180)) * 52) * micGain));
        }
        micMeterBarRef.current.style.width = `${pct}%`;
      }
      rafId = requestAnimationFrame(updateMeter);
    };
    rafId = requestAnimationFrame(updateMeter);
    return () => cancelAnimationFrame(rafId);
  }, [useMic, micGain, status]);

  // Smooth rAF stage renderer decoupled from keystroke/HUD React state so typing never stutters or resets timer
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    if (canvas.width < 1280 || canvas.height < 720) {
      canvas.width = 1920;
      canvas.height = 1080;
    }
    let tick = 0;
    let rafId = 0;
    let lastDrawMs = 0;

    const drawFrame = (now: number) => {
      const p = stagePropsRef.current;
      tick += 1;
      strokesRef.current = pruneFadedStrokes(strokesRef.current, now);
      zoomRef.current = stepAutoZoomCamera(
        zoomRef.current,
        p.autoZoomEnabled && autoZoomActiveRef.current,
        p.autoZoomLevel,
        cursorRef.current,
        canvas.width,
        canvas.height,
      );
      renderRecordingStageFrame({
        canvas, tick, mode: p.mode, quality: p.quality, status: p.status, frameRate: p.frameRate,
        clickHighlights: p.clickHighlights, showKeystrokes: p.showKeystrokes, lastKeyBadge: null,
        keystrokeState: p.keystrokeState,
        showWebcam: p.showWebcam, webcamCorner: p.webcamCorner,
        webcamShape: p.webcamShape, mirrorWebcam: p.mirrorWebcam,
        zoomState: zoomRef.current,
        spotlightActive: liveDrawToolRef.current === 'spotlight',
        cursor: cursorRef.current,
        drawStrokes: drawingStrokeRef.current ? [...strokesRef.current, drawingStrokeRef.current] : strokesRef.current,
        now,
        sourceVideo: screenVideoRef.current,
        autoZoomKey: p.autoZoomKey,
        liveDrawKey: p.liveDrawKey,
        spotlightKey: p.spotlightKey,
      });
    };

    drawFrame(performance.now());

    const shouldAnimate =
      status === 'recording' || status === 'countdown' || autoZoomActive || liveDrawTool !== 'off' ||
      strokesRef.current.length > 0 || Math.abs(zoomRef.current.scale - 1) > 0.01;
    if (!shouldAnimate) return;

    const isDirectStreamRecording =
      status === 'recording' &&
      Boolean(screenVideoRef.current?.srcObject) &&
      !autoZoomActive &&
      liveDrawTool === 'off' &&
      !showWebcam &&
      !showKeystrokes;

    // Throttle passive preview redraw when recording directly from MediaStream to free CPU/GPU for encoding
    const minFrameMs = isDirectStreamRecording
      ? 100
      : Math.max(16, Math.round(1000 / Math.min(60, Math.max(15, settings.recording.frameRate))));
    const loop = (now: number) => {
      if ((!isDirectStreamRecording || !document.hidden) && now - lastDrawMs >= minFrameMs) {
        lastDrawMs = now;
        drawFrame(now);
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [mode, quality, status, autoZoomActive, liveDrawTool, showWebcam, webcamCorner, clickHighlights, showKeystrokes, keystrokeState, settings.recording.frameRate]);

  // Dedicated elapsed-seconds timer so keystrokes or effect toggles never cause timer drift
  useEffect(() => {
    if (status !== 'recording') return;
    const secTimer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 500);
    return () => window.clearInterval(secTimer);
  }, [status]);

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): LiveStrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * e.currentTarget.height,
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasPoint(e);
    cursorRef.current = pt;
    if (liveDrawTool === 'pen' || liveDrawTool === 'arrow') {
      e.currentTarget.setPointerCapture(e.pointerId);
      drawingStrokeRef.current = {
        id: `stk-${Date.now()}`,
        kind: liveDrawTool,
        color: liveDrawTool === 'arrow' ? '#38bdf8' : '#fbbf24',
        points: [pt],
        createdAt: performance.now(),
        fadeMs: 3600,
      };
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasPoint(e);
    cursorRef.current = pt;
    if (drawingStrokeRef.current) drawingStrokeRef.current.points.push(pt);
  };
  const handleStagePointerUp = () => {
    if (!drawingStrokeRef.current) return;
    drawingStrokeRef.current.createdAt = performance.now();
    strokesRef.current = [...strokesRef.current, drawingStrokeRef.current];
    drawingStrokeRef.current = null;
  };

  const stopAuxMedia = () => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    cropStopRef.current?.();
    cropStopRef.current = null;
    displayStreamRef.current?.getTracks().forEach((t) => t.stop());
    displayStreamRef.current = null;
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    analyserRef.current = null;
    audioMixCleanupRef.current?.();
    audioMixCleanupRef.current = null;
  };

  const startMediaRecorder = (stream: MediaStream, isAudio: boolean) => {
    activeStreamRef.current = stream;
    chunksRef.current = [];
    discardRef.current = false;
    setRecordedBytes(0);
    setLiveChapters([]);

    const { mimeType, codec } = pickBestRecorderMimeType(
      isAudio,
      (m) => MediaRecorder.isTypeSupported(m),
      codecPref,
    );
    const recWidth = isAudio ? 0 : (recordDimsRef.current.width || stream.getVideoTracks()[0]?.getSettings?.().width || previewCanvasRef.current?.width || 1280);
    const recHeight = isAudio ? 0 : (recordDimsRef.current.height || stream.getVideoTracks()[0]?.getSettings?.().height || previewCanvasRef.current?.height || 720);
    const videoBitsPerSecond = isAudio
      ? undefined
      : computeSmartVideoBitrate({
          codec,
          width: recWidth,
          height: recHeight,
          fps: settings.recording.frameRate,
          quality,
        });
    const audioBitsPerSecond = computeSmartAudioBitrate(isAudio);
    const recorderOptions: MediaRecorderOptions = {
      ...(mimeType ? { mimeType } : {}),
      ...(videoBitsPerSecond ? { videoBitsPerSecond } : {}),
      ...(stream.getAudioTracks().length > 0 ? { audioBitsPerSecond } : {}),
    };
    const recorder = new MediaRecorder(stream, recorderOptions);

    recorder.ondataavailable = (ev) => {
      if (ev.data?.size > 0) {
        chunksRef.current.push(ev.data);
        setRecordedBytes((prev) => prev + ev.data.size);
      }
    };

    recorder.onerror = () => {
      discardRef.current = true;
      if (sysAudioActiveRef.current) {
        sysAudioActiveRef.current = false;
        void window.omniDesktop?.stopSystemAudioCapture?.(true);
      }
      activeStreamRef.current?.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
      stopAuxMedia();
      setStatus('idle');
      setElapsedSec(0);
      setRecordedBytes(0);
      onNotify('Media recorder encountered an encoding error.');
    };

    recorder.onstop = () => {
      const wasDiscarded = discardRef.current;
      discardRef.current = false;
      setStatus('finalizing');
      const finalDuration = Math.max(1000, Date.now() - startedAtRef.current);
      const finalW = isAudio ? 0 : recWidth;
      const finalH = isAudio ? 0 : recHeight;
      const recordedMime = recorder.mimeType || mimeType || (isAudio ? 'audio/webm' : 'video/webm');
      const blob = new Blob(chunksRef.current, { type: recordedMime });
      chunksRef.current = [];
      activeStreamRef.current?.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
      stopAuxMedia();

      if (wasDiscarded || blob.size === 0) {
        if (sysAudioActiveRef.current) {
          sysAudioActiveRef.current = false;
          void window.omniDesktop?.stopSystemAudioCapture?.(true);
        }
        setStatus('idle'); setElapsedSec(0); setRecordedBytes(0); setLiveChapters([]);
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
            title: `Walkthrough (${mode}) ${new Date().toLocaleTimeString()}`,
            mode,
            quality,
            width: finalW,
            height: finalH,
            durationMs: finalDuration,
            hasMicAudio: useMic,
            hasSystemAudio: useSystemAudio || willAttachSysAudio,
            hasWebcam: showWebcam,
            chapters: liveChaptersRef.current,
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
            onNotify(audioMuxed ? 'Recording saved with desktop audio & chapters.' : 'Recording saved with chapters to your library.');
          }
          if (savedItem?.id) setSelectedRecId(savedItem.id);
        } catch (err) {
          onNotify(`Failed to save recording: ${err instanceof Error ? err.message : 'Unknown error'}`);
        } finally {
          setStatus('idle'); setElapsedSec(0); setRecordedBytes(0); setLiveChapters([]);
        }
      })();
    };

    mediaRecorderRef.current = recorder;
    startedAtRef.current = Date.now();
    setElapsedSec(0);
    recorder.start(1000);
    setStatus('recording');
  };

  // Call getDisplayMedia immediately inside click handler BEFORE countdown so user activation is preserved
  const handleStart = async () => {
    if (status !== 'idle') return;
    const isAudio = mode === 'audio_only';
    try {
      let regionCrop = selectedRegion;
      if (mode === 'region' && useLiveScreenPicker && !regionCrop && window.omniDesktop?.pickRecordingRegion) {
        const picked = await window.omniDesktop.pickRecordingRegion();
        if (!picked) {
          onNotify('Region selection cancelled.');
          return;
        }
        regionCrop = picked;
        setSelectedRegion(picked);
      }

      let rawDisplayStream: MediaStream | null = null;
      let stream: MediaStream | null = null;
      if (isAudio && navigator.mediaDevices?.getUserMedia) {
        rawDisplayStream = await navigator.mediaDevices.getUserMedia({ audio: selectedMicId ? { deviceId: { exact: selectedMicId } } : true });
        stream = rawDisplayStream;
      } else if (useLiveScreenPicker) {
        const res = await requestDisplayStream({ frameRate: settings.recording.frameRate, audio: useSystemAudio });
        if (res.stream) {
          const dispStream = res.stream;
          rawDisplayStream = dispStream;
          displayStreamRef.current = dispStream;
          const v = screenVideoRef.current;
          if (v) {
            v.srcObject = dispStream;
            await v.play();
            await waitForVideoFrame(v);
          }
          const vSettings = dispStream.getVideoTracks()[0]?.getSettings?.();
          const nativeW = v?.videoWidth || vSettings?.width || 1920;
          const nativeH = v?.videoHeight || vSettings?.height || 1080;
          // Size composite canvas cleanly to native display aspect ratio (never crushes 3K/1080p to 720p)
          const maxW = quality === 'high' ? 3840 : quality === 'balanced' ? 1920 : 1280;
          const maxH = quality === 'high' ? 2160 : quality === 'balanced' ? 1080 : 720;
          const fitScale = Math.min(1, maxW / Math.max(1, nativeW), maxH / Math.max(1, nativeH));
          const stageW = Math.max(320, Math.floor((nativeW * fitScale) / 2) * 2);
          const stageH = Math.max(180, Math.floor((nativeH * fitScale) / 2) * 2);
          if (previewCanvasRef.current && (previewCanvasRef.current.width !== stageW || previewCanvasRef.current.height !== stageH)) {
            previewCanvasRef.current.width = stageW;
            previewCanvasRef.current.height = stageH;
          }
          // Record crisp native display stream directly unless live canvas overlays are active
          const needsStageComposite = autoZoomActiveRef.current || liveDrawToolRef.current !== 'off' || showWebcam || showKeystrokes;
          if (mode === 'region' && regionCrop && v && v.readyState >= 2) {
            const cropped = createCroppedVideoStream({
              sourceVideo: v,
              crop: regionCrop,
              fps: settings.recording.frameRate,
            });
            if (cropped) {
              cropStopRef.current = cropped.stop;
              recordDimsRef.current = { width: cropped.width, height: cropped.height };
              stream = new MediaStream(cropped.stream.getVideoTracks());
            } else {
              recordDimsRef.current = { width: nativeW, height: nativeH };
              stream = new MediaStream(dispStream.getVideoTracks());
            }
          } else if (needsStageComposite && previewCanvasRef.current && 'captureStream' in previewCanvasRef.current && v && v.readyState >= 2) {
            recordDimsRef.current = { width: stageW, height: stageH };
            stream = previewCanvasRef.current.captureStream(settings.recording.frameRate);
          } else {
            recordDimsRef.current = { width: nativeW, height: nativeH };
            stream = new MediaStream(dispStream.getVideoTracks());
          }
          dispStream.getVideoTracks()[0]?.addEventListener('ended', () => {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
              mediaRecorderRef.current.stop();
            }
          });
        } else if (res.reason === 'cancelled') {
          onNotify('Screen picker cancelled.');
          setStatus('idle');
          return;
        } else {
          onNotify(formatDisplayCaptureFallbackMessage(res.reason, res.detail));
        }
      }
      if (!stream && previewCanvasRef.current && 'captureStream' in previewCanvasRef.current) {
        recordDimsRef.current = { width: previewCanvasRef.current.width, height: previewCanvasRef.current.height };
        stream = previewCanvasRef.current.captureStream(settings.recording.frameRate);
      }
      if (!stream) { onNotify('Unable to initialize media stream in this browser.'); setStatus('idle'); return; }

      if (!isAudio) {
        if (useMic && navigator.mediaDevices?.getUserMedia) {
          try {
            micStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: selectedMicId ? { deviceId: { exact: selectedMicId } } : true });
          } catch { /* Graceful fallback */ }
        }
        const mix = buildRecordingAudioMix({
          displayAudioTracks: rawDisplayStream?.getAudioTracks() ?? [],
          micStream: micStreamRef.current,
          micGain,
        });
        analyserRef.current = mix.analyser;
        audioMixCleanupRef.current = mix.cleanup;
        mix.audioTracks.forEach((track) => stream?.addTrack(track));
      }

      if (useSystemAudio && !isAudio && window.omniDesktop?.startSystemAudioCapture) {
        const sysStart = await window.omniDesktop
          .startSystemAudioCapture(selectedMonitorSource || undefined)
          .catch(() => ({ ok: false }));
        sysAudioActiveRef.current = Boolean(sysStart?.ok);
      }

      const cd = settings.recording.countdownSeconds;
      if (cd > 0) {
        setStatus('countdown'); setCountdownLeft(cd);
        playCountdownPip(false);
        let remaining = cd;
        countdownTimerRef.current = window.setInterval(() => {
          remaining -= 1; setCountdownLeft(remaining);
          if (remaining <= 0) {
            if (countdownTimerRef.current !== null) {
              window.clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
            }
            playCountdownPip(true);
            startMediaRecorder(stream!, isAudio);
          } else {
            playCountdownPip(false);
          }
        }, 1000);
      } else {
        startMediaRecorder(stream, isAudio);
      }
    } catch (err) {
      stopAuxMedia();
      setStatus('idle');
      onNotify(err instanceof Error ? err.message : 'Recording failed to start.');
    }
  };

  return (
    <div className="space-y-10">
      <SectionHeader
        title="Recording Studio"
        subtitle="Record crisp walkthroughs with Auto-Zoom, live drawing, chapters, and MP4 export."
        action={
          <div className="flex items-center gap-3">
            {status === 'recording' || status === 'paused' ? (
              <span className="font-mono text-[13px] font-semibold tabular-nums text-[var(--color-error-text)]">
                {status === 'paused' ? 'Paused · ' : 'Recording · '}{formatDurationMs(elapsedSec * 1000)}
              </span>
            ) : (
              <span className="text-[12.5px] font-medium tabular-nums text-[var(--color-text-muted)]">
                {quality.charAt(0).toUpperCase() + quality.slice(1)} · {settings.recording.frameRate} fps
              </span>
            )}
            {onOpenSettings && (
              <Button variant="ghost" size="sm" onClick={onOpenSettings} data-testid="recording-settings-btn" aria-label="Recording Preferences">
                <Settings className="h-4 w-4" />
                Preferences
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        <div className="lg:col-span-8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-[var(--font-display)] text-[14px] font-semibold text-[var(--color-text-primary)]">Stage Preview</h2>
            <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors">
              <input type="checkbox" checked={useLiveScreenPicker} onChange={(e) => setUseLiveScreenPicker(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--color-primary)]" />
              Capture live display
            </label>
          </div>
          <div className="overflow-hidden rounded-[20px] bg-slate-950 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)]">
            <video ref={screenVideoRef} muted playsInline autoPlay className="sr-only" aria-hidden="true" />
            <canvas
              ref={previewCanvasRef}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              data-testid="recording-preview-canvas"
              className={`block w-full ${liveDrawTool === 'pen' || liveDrawTool === 'arrow' ? 'cursor-crosshair' : 'cursor-default'}`}
            />
          </div>
          {policyBlocked && useLiveScreenPicker && mode !== 'audio_only' && (
            <p className="rounded-[var(--radius-md)] bg-[var(--color-warning-subtle)] px-3.5 py-2 text-[12px] leading-snug text-[var(--color-warning-text)]">
              Screen sharing is blocked inside this embedded preview iframe. Open the app in a separate browser tab to capture your real desktop screen.
            </p>
          )}
          <RecordingEffectsBar
            status={status}
            countdownLeft={countdownLeft}
            elapsedSec={elapsedSec}
            recordedBytes={recordedBytes}
            autoZoomEnabled={settings.recording.autoZoomEnabled}
            autoZoomActive={autoZoomActive}
            autoZoomKey={settings.recording.autoZoomKey}
            liveDrawTool={liveDrawTool}
            liveDrawKey={settings.recording.liveDrawKey}
            spotlightKey={settings.recording.spotlightKey}
            chapterMarkerKey={settings.recording.chapterMarkerKey}
            liveChapters={liveChapters}
            onToggleAutoZoom={toggleAutoZoom}
            onSelectDrawTool={(next) => {
              syncRemoteEffects(next);
              announceDrawTool(next);
            }}
            onAddChapter={addLiveChapter}
            onStart={handleStart}
            onTogglePause={() => { const rec = mediaRecorderRef.current; if (!rec) return; if (rec.state === 'recording') { rec.pause(); setStatus('paused'); } else if (rec.state === 'paused') { rec.resume(); setStatus('recording'); } }}
            onStop={() => mediaRecorderRef.current?.stop()}
            onCancel={() => { discardRef.current = true; chunksRef.current = []; mediaRecorderRef.current?.stop(); }}
          />
        </div>

        <aside className="lg:col-span-4 rounded-[20px] bg-[var(--color-bg-surface)] p-6 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] space-y-6">
          <div className="space-y-3">
            <p className="text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--color-text-muted)]">Capture Source</p>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'screen', label: 'Screen', icon: Monitor },
                { id: 'window', label: 'Window', icon: LayoutTemplate },
                { id: 'region', label: 'Region', icon: Crop },
                { id: 'camera', label: 'Camera', icon: Camera },
                { id: 'screen_camera', label: 'Cam + Screen', icon: Layers },
                { id: 'audio_only', label: 'Audio Only', icon: Headphones },
              ] as Array<{ id: RecordingMode; label: string; icon: React.ComponentType<{ className?: string }> }>).map(({ id, label, icon: Icon }) => {
                const active = mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMode(id)}
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-[12px] px-2 py-3 text-[11.5px] font-medium transition-[background-color,color,box-shadow,border-color] duration-120 border ${
                      active
                        ? 'border-[var(--color-primary-border)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] shadow-xs'
                        : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)]/75 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="truncate max-w-full">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium text-[var(--color-text-muted)]">Quality</span>
              <select value={quality} onChange={(e) => setQuality(e.target.value as RecordingQuality)} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)] px-3 text-[13px] text-[var(--color-text-primary)]">
                <option value="draft">Draft</option><option value="balanced">Balanced</option><option value="high">High</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium text-[var(--color-text-muted)]">Codec</span>
              <select
                value={codecPref}
                onChange={(e) => {
                  const next = e.target.value as PreferredRecorderCodec;
                  setCodecPref(next);
                  saveRecorderCodecPreference(next);
                }}
                className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)] px-3 text-[13px] text-[var(--color-text-primary)]"
              >
                <option value="vp9">VP9 (Smooth)</option>
                <option value="vp8">VP8 (Low CPU)</option>
                <option value="av1">AV1 (Compact)</option>
                <option value="auto">Auto</option>
              </select>
            </label>
            <label className="col-span-2 block space-y-1.5">
              <span className="text-[12px] font-medium text-[var(--color-text-muted)]">Camera Corner</span>
              <select value={webcamCorner} onChange={(e) => setWebcamCorner(e.target.value as typeof webcamCorner)} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)] px-3 text-[13px] text-[var(--color-text-primary)]">
                <option value="bottom-right">Bottom Right</option><option value="bottom-left">Bottom Left</option><option value="top-right">Top Right</option><option value="top-left">Top Left</option>
              </select>
            </label>
          </div>

          {mode === 'region' && window.omniDesktop?.pickRecordingRegion && (
            <button
              type="button"
              onClick={() => {
                void window.omniDesktop?.pickRecordingRegion?.().then((picked) => {
                  if (picked) setSelectedRegion(picked);
                });
              }}
              className="flex w-full items-center justify-between rounded-[var(--radius-md)] border border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] px-3 py-2 text-[12.5px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              <span className="inline-flex items-center gap-2">
                <Crop className="h-3.5 w-3.5" />
                {selectedRegion ? `Selected: ${selectedRegion.width}×${selectedRegion.height}` : 'Pick Screen Region…'}
              </span>
              {selectedRegion && <span className="text-[11px] text-[var(--color-primary-text)]">Change</span>}
            </button>
          )}

          {(audioDevices.length > 0 || videoDevices.length > 0 || linuxSinks.length > 0) && (
            <div className="space-y-3">
              {useSystemAudio && linuxSinks.length > 0 && (
                <label className="block space-y-1.5">
                  <span className="text-[12px] font-medium text-[var(--color-text-muted)]">System Audio Output</span>
                  <select
                    value={selectedMonitorSource}
                    onChange={(e) => setSelectedMonitorSource(e.target.value)}
                    className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)] px-3 text-[13px]"
                  >
                    {linuxSinks.map((s) => (
                      <option key={s.monitorSource || s.name} value={s.monitorSource || ''}>
                        {s.description}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {audioDevices.length > 0 && (
                <label className="block space-y-1.5">
                  <span className="text-[12px] font-medium text-[var(--color-text-muted)]">Microphone</span>
                  <select value={selectedMicId} onChange={(e) => setSelectedMicId(e.target.value)} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)] px-3 text-[13px]">
                    <option value="">System Default</option>{audioDevices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}
                  </select>
                </label>
              )}
              {videoDevices.length > 0 && (
                <label className="block space-y-1.5">
                  <span className="text-[12px] font-medium text-[var(--color-text-muted)]">Camera</span>
                  <select value={selectedCamId} onChange={(e) => setSelectedCamId(e.target.value)} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)] px-3 text-[13px]">
                    <option value="">System Default</option>{videoDevices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}

          <div className="divide-y divide-[var(--color-border-subtle)] border-t border-[var(--color-border-subtle)]">
            <div className="py-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--color-text-primary)]">{useMic ? <Mic className="h-4 w-4 text-[var(--color-primary-text)]" /> : <MicOff className="h-4 w-4 text-[var(--color-text-muted)]" />}Microphone audio</span>
                <Switch checked={useMic} onCheckedChange={setUseMic} label="Toggle microphone audio" />
              </div>
              {useMic && (
                <div className="space-y-1.5 pl-6">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-bg-muted)]"><div ref={micMeterBarRef} className="h-full bg-[var(--color-success)] transition-[width] duration-75" style={{ width: '18%' }} /></div>
                  <label className="flex items-center gap-2.5 text-[12px] text-[var(--color-text-muted)]"><span>Gain</span><input type="range" min={0.2} max={2.5} step={0.1} value={micGain} onChange={(e) => setMicGain(Number(e.target.value))} className="flex-1 accent-[var(--color-primary)]" /><span className="font-mono tabular-nums w-8 text-right">{micGain.toFixed(1)}×</span></label>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between py-3"><span className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--color-text-primary)]"><Volume2 className="h-4 w-4 text-[var(--color-text-muted)]" />System audio</span><Switch checked={useSystemAudio} onCheckedChange={setUseSystemAudio} label="Toggle system audio" /></div>
            <div className="flex items-center justify-between py-3"><span className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--color-text-primary)]"><Camera className="h-4 w-4 text-[var(--color-text-muted)]" />Webcam bubble</span><Switch checked={showWebcam} onCheckedChange={setShowWebcam} label="Toggle webcam bubble" /></div>
            <div className="flex items-center justify-between py-3"><span className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--color-text-primary)]"><Monitor className="h-4 w-4 text-[var(--color-text-muted)]" />Click highlights</span><Switch checked={clickHighlights} onCheckedChange={setClickHighlights} label="Toggle click highlights" /></div>
            <div className="flex items-center justify-between py-3"><span className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--color-text-primary)]"><Keyboard className="h-4 w-4 text-[var(--color-text-muted)]" />Keystroke overlay</span><Switch checked={showKeystrokes} onCheckedChange={setShowKeystrokes} label="Toggle keystroke visualizer" /></div>
          </div>
        </aside>
      </div>

      <section className="space-y-5">
        <h2 className="font-[var(--font-display)] text-[length:var(--text-h2)] font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">Saved Recordings <span className="font-normal text-[var(--color-text-muted)]">({recordings.length})</span></h2>
        <RecordingLibraryPanel
          recordings={recordings} selectedRecId={selectedRecId} setSelectedRecId={setSelectedRecId} settings={settings}
          onStartRecording={handleStart} onUpdateRecording={onUpdateRecording} onDeleteRecording={onDeleteRecording}
          onExportMp4={onExportMp4} onExtractStillFrame={onExtractStillFrame} onNotify={onNotify}
        />
      </section>
      <RecordingToggleHud feedback={toggleFeedback} />
    </div>
  );
});
