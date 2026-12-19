import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPseudoPixelateToRgbaBuffer } from './pixelFilters';
import {
  ClipboardMonitorDaemon,
  computeClipboardHash,
  isClipboardPayloadSecret,
  readSafeClipboardSnapshot,
  readSafeClipboardSnapshotAsync,
} from '../../electron/clipboardMonitor';
import { parsePwDumpAudioDevices } from '../../electron/linuxAudio';
import {
  buildLiveRecordingTrayItems,
  clampClipboardWindowSize,
  mergeRecordingHotkeys,
  parseCliDelayMs,
  serializeHotkeysSignature,
} from '../../electron/main';
import { pickAutoPasteTool } from '../../electron/autoPaste';
import { clampToolbarPosition, computeZoomViewfinderRect, pruneFadedStrokes } from '../features/recording/recordingEffects';
import {
  INITIAL_KEYSTROKE_STATE,
  isSensitiveFieldMeta,
  splitKeyBadgeParts,
  stepKeystrokeOverlayState,
} from '../features/recording/keystrokeFormatter';
import { createXi2ParserState, formatX11Keycode, parseXi2Line } from '../../electron/inputMonitor';
import {
  buildAtempoFilterChain,
  buildEffectsVideoFilters,
  intersectSegments,
  parseSilenceDetectIntervals,
  remapEffectsToKeptSegments,
} from '../server/mediaTools';

test('Flameshot pseudo-pixelation is mathematically independent of interior secret pixels', () => {
  const width = 40;
  const height = 40;
  const makeImg = (interiorR: number, interiorG: number, interiorB: number) => {
    const buf = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const inside = x >= 8 && x < 32 && y >= 8 && y < 32;
        buf[i] = inside ? interiorR : (x * 6) % 255;
        buf[i + 1] = inside ? interiorG : (y * 6) % 255;
        buf[i + 2] = inside ? interiorB : 120;
        buf[i + 3] = 255;
      }
    }
    return buf;
  };

  const a = makeImg(0, 0, 0);
  const b = makeImg(255, 200, 10);
  const rect = { x: 8, y: 8, width: 24, height: 24 };

  applyPseudoPixelateToRgbaBuffer(a, width, height, rect, 8, 42);
  applyPseudoPixelateToRgbaBuffer(b, width, height, rect, 8, 42);

  // Every single byte of output must match identically regardless of interior secret pixels!
  assert.deepEqual(a, b);
});

test('CopyQ secret MIME filtering blocks KeePassXC, concealed, and Ignore hints', () => {
  assert.equal(
    isClipboardPayloadSecret(['text/plain', 'x-kde-passwordManagerHint'], () => Buffer.from('secret')),
    true,
  );
  assert.equal(
    isClipboardPayloadSecret(['text/plain', 'x-kde-passwordManagerHint'], () => Buffer.from('public')),
    false,
  );
  assert.equal(isClipboardPayloadSecret(['text/plain', 'application/x-nspasteboard-concealed-type']), true);
  assert.equal(isClipboardPayloadSecret(['Clipboard Viewer Ignore']), true);
  assert.equal(isClipboardPayloadSecret(['ExcludeClipboardContentFromMonitorProcessing']), true);
  assert.equal(isClipboardPayloadSecret(['application/x-copyq-secret']), true);
  assert.equal(isClipboardPayloadSecret(['text/plain', 'text/html']), false);

  const secretSnap = readSafeClipboardSnapshot({
    readText: () => 'super-secret-password',
    availableFormats: () => ['text/plain', 'x-kde-passwordManagerHint'],
    readBuffer: () => Buffer.from('secret'),
  });
  assert.deepEqual(secretSnap, { secret: true });
});

test('ClipboardMonitorDaemon deduplicates and suppresses OmniCapture self-writes', async () => {
  let clipText = 'initial';
  const captured: string[] = [];
  const daemon = new ClipboardMonitorDaemon(
    {
      readText: () => clipText,
      availableFormats: () => ['text/plain'],
    },
    async (item) => {
      captured.push(item.textContent);
      return { id: `clip-${captured.length}` };
    },
    undefined,
    10_000,
  );

  // Simulate self-write suppression
  daemon.markSelfWrite('text', 'from-omni');
  clipText = 'from-omni';
  assert.equal(computeClipboardHash('text', 'from-omni'), computeClipboardHash('text', 'from-omni'));
  await (daemon as unknown as { pollOnce: () => Promise<void> }).pollOnce();
  assert.equal(captured.length, 0);

  // External copy should be captured once, then deduped
  clipText = 'external copy';
  await (daemon as unknown as { pollOnce: () => Promise<void> }).pollOnce();
  await (daemon as unknown as { pollOnce: () => Promise<void> }).pollOnce();
  assert.deepEqual(captured, ['external copy']);
  daemon.stop();
});

test('Kooha/Kazam pw-dump parser discovers Audio/Sink .monitor and Audio/Source devices', () => {
  const sample = JSON.stringify([
    {
      id: 53,
      type: 'PipeWire:Interface:Node',
      info: {
        props: {
          'media.class': 'Audio/Sink',
          'node.name': 'alsa_output.pci-0000_00_1f.3.analog-stereo',
          'node.description': 'Built-in Audio Analog Stereo',
        },
      },
    },
    {
      id: 55,
      type: 'PipeWire:Interface:Node',
      info: {
        props: {
          'media.class': 'Audio/Source',
          'node.name': 'alsa_input.pci-0000_00_1f.3.analog-stereo',
          'node.description': 'Built-in Microphone',
        },
      },
    },
    {
      id: 99,
      type: 'PipeWire:Interface:Link',
      info: { props: {} },
    },
  ]);

  const inv = parsePwDumpAudioDevices(sample);
  assert.equal(inv.systemAudioAvailable, true);
  assert.equal(inv.defaultSinkMonitor, 'alsa_output.pci-0000_00_1f.3.analog-stereo.monitor');
  assert.equal(inv.defaultSource, 'alsa_input.pci-0000_00_1f.3.analog-stereo');
  assert.equal(inv.sinks.length, 1);
  assert.equal(inv.sources.length, 1);
});

test('Flameshot CLI --delay flag parses milliseconds safely', () => {
  assert.equal(parseCliDelayMs(['omnicapture-studio', '--capture-region', '--delay', '3000']), 3000);
  assert.equal(parseCliDelayMs(['omnicapture-studio', '--capture-region', '--delay=1500']), 1500);
  assert.equal(parseCliDelayMs(['omnicapture-studio', '--capture-region', '--delay=999999']), 60000);
  assert.equal(parseCliDelayMs(['omnicapture-studio', '--capture-region']), 0);
});

test('Electron 45+ async W3C Clipboard API never crashes startup and enforces secret hints', async () => {
  const asyncTextClip = {
    readText: async () => 'hello\r\nworld',
    read: async () => [
      {
        types: ['text/plain'],
        getType: async () => new Blob(['hello\r\nworld'], { type: 'text/plain' }),
      },
    ],
  };
  const snap = await readSafeClipboardSnapshotAsync(asyncTextClip);
  assert.ok('item' in snap && snap.item);
  assert.equal(snap.item.textContent, 'hello\nworld');

  const asyncSecretClip = {
    readText: async () => 'top-secret',
    read: async () => [
      {
        types: ['text/plain', 'x-kde-passwordManagerHint'],
        getType: async (t: string) =>
          new Blob([t === 'x-kde-passwordManagerHint' ? 'secret' : 'top-secret'], { type: 'text/plain' }),
      },
    ],
  };
  assert.deepEqual(await readSafeClipboardSnapshotAsync(asyncSecretClip), { secret: true });

  const daemon = new ClipboardMonitorDaemon(asyncTextClip, async () => null, undefined, 10_000);
  assert.doesNotThrow(() => daemon.start());
  daemon.stop();
});

test('mergeRecordingHotkeys registers effect hotkeys only while recording without overriding base bindings', () => {
  const base = {
    'capture-region': 'CommandOrControl+Alt+X',
    'custom-action': 'CommandOrControl+Alt+S',
  };
  const idle = mergeRecordingHotkeys(base, false);
  assert.deepEqual(idle, base);

  const live = mergeRecordingHotkeys(base, true);
  assert.equal(live['capture-region'], 'CommandOrControl+Alt+X');
  assert.equal(live['custom-action'], 'CommandOrControl+Alt+S');
  assert.equal(live['recording-toggle-zoom'], 'CommandOrControl+Alt+Z');
  assert.equal(live['recording-toggle-draw'], 'CommandOrControl+Alt+Y');
  assert.equal(live['recording-add-chapter'], 'CommandOrControl+Alt+M');
  assert.equal(live['recording-toggle-mic'], 'CommandOrControl+Alt+N');
  assert.equal(live['recording-toggle-spotlight'], undefined);
  assert.equal(
    serializeHotkeysSignature({ b: 'CommandOrControl+Alt+R', a: 'CommandOrControl+Alt+X' }),
    serializeHotkeysSignature({ a: 'commandorcontrol+alt+x', b: 'CommandOrControl+Alt+R ' }),
  );
});

test('buildLiveRecordingTrayItems exposes stable recording-only labels without timer churn', () => {
  const fired: string[] = [];
  const hiddenItems = buildLiveRecordingTrayItems({
    status: 'recording',
    recorderHidden: true,
    micMuted: false,
    onAction: (id) => fired.push(id),
  });
  const labels = hiddenItems.filter((i) => typeof i.label === 'string').map((i) => i.label);
  assert.deepEqual(labels, [
    'Show Recorder Bar',
    'Mute Mic (Ctrl+Alt+N)',
    'Pause Recording',
    'Finish & Save Recording',
    'Stop & Discard',
  ]);
  for (const item of hiddenItems) {
    if (typeof item.click === 'function') (item.click as () => void)();
  }
  assert.deepEqual(fired, [
    'recording-show',
    'recording-toggle-mic',
    'recording-pause-resume',
    'recording-stop',
    'recording-discard',
  ]);

  const pausedVisible = buildLiveRecordingTrayItems({
    status: 'paused',
    recorderHidden: false,
    micMuted: true,
    onAction: () => {},
  });
  assert.equal(pausedVisible[0].label, 'Hide Recorder Bar');
  assert.equal(pausedVisible[1].label, 'Unmute Mic (Ctrl+Alt+N)');
  assert.equal(pausedVisible[2].label, 'Resume Recording');
});

test('GlobalInputMonitor XI2 parser parses clicks, ignores wheel scroll, and suppresses plain text keys', () => {
  assert.equal(formatX11Keycode(39, 0x04, true), 'Ctrl+S');
  assert.equal(formatX11Keycode(39, 0x00, true), null); // bare 'S' suppressed
  assert.equal(formatX11Keycode(36, 0x00, true), 'Enter'); // safe special key
  assert.equal(formatX11Keycode(37, 0x04, true), null); // bare modifier

  const state = createXi2ParserState();
  assert.equal(parseXi2Line(state, 'EVENT type 4 (ButtonPress)'), null);
  assert.equal(parseXi2Line(state, '    detail: 1'), null);
  assert.equal(parseXi2Line(state, '    root: 420.50/310.25'), null);
  const clickEvt = parseXi2Line(state, 'EVENT type 6 (Motion)');
  assert.deepEqual(clickEvt, { kind: 'click', x: 420.5, y: 310.25, button: 1 });

  // Scroll wheel button 4 must be ignored
  parseXi2Line(state, 'EVENT type 4 (ButtonPress)');
  parseXi2Line(state, '    detail: 4');
  parseXi2Line(state, '    root: 100.0/200.0');
  assert.equal(parseXi2Line(state, 'EVENT type 5 (ButtonRelease)'), null);

  // Ctrl+S KeyPress emits safe shortcut label
  parseXi2Line(state, 'EVENT type 2 (KeyPress)');
  parseXi2Line(state, '    detail: 39');
  parseXi2Line(state, '    modifiers: locked 0x0 latched 0x0 base 0x4 effective: 0x4');
  assert.deepEqual(parseXi2Line(state, 'EVENT type 3 (KeyRelease)'), { kind: 'key', label: 'Ctrl+S' });
});

test('FFmpeg speed & silence-skip helpers chain atempo and keep padded speech intervals', () => {
  assert.equal(buildAtempoFilterChain(1.25), 'atempo=1.25');
  assert.equal(buildAtempoFilterChain(1.5), 'atempo=1.5');
  assert.equal(buildAtempoFilterChain(2), 'atempo=2');
  assert.equal(buildAtempoFilterChain(3), 'atempo=2.0,atempo=1.5');

  const stderr = [
    '[silencedetect @ 0x1] silence_start: 2.000',
    '[silencedetect @ 0x1] silence_end: 4.000 | silence_duration: 2.000',
    '[silencedetect @ 0x1] silence_start: 6.000',
    '[silencedetect @ 0x1] silence_end: 6.300 | silence_duration: 0.300', // shorter than minGapMs=600 -> ignored
  ].join('\n');
  const kept = parseSilenceDetectIntervals(stderr, 10_000, 600, 120);
  assert.deepEqual(kept, [
    { startMs: 0, endMs: 2120 },
    { startMs: 3880, endMs: 10_000 },
  ]);

  assert.deepEqual(
    intersectSegments([{ startMs: 1000, endMs: 5000 }], kept),
    [
      { startMs: 1000, endMs: 2120 },
      { startMs: 3880, endMs: 5000 },
    ],
  );
});

test('clampClipboardWindowSize bounds persisted clipboard dimensions safely', () => {
  assert.deepEqual(clampClipboardWindowSize(null, { width: 1536, height: 864 }), { width: 420, height: 540 });
  assert.deepEqual(clampClipboardWindowSize({ width: 120, height: 90 }, { width: 1536, height: 864 }), { width: 320, height: 320 });
  assert.deepEqual(clampClipboardWindowSize({ width: 2500, height: 1500 }, { width: 1536, height: 864 }), { width: 1512, height: 840 });
  assert.deepEqual(clampClipboardWindowSize({ width: Number.NaN, height: 612.4 }, { width: 1536, height: 864 }), { width: 420, height: 612 });
});

test('pickAutoPasteTool picks sanctioned paste helper per session without bypassing permissions', () => {
  assert.equal(
    pickAutoPasteTool({ sessionType: 'x11', hasCommand: (b) => b === 'xdotool' }),
    'xdotool',
  );
  assert.equal(
    pickAutoPasteTool({ sessionType: 'wayland', hasCommand: (b) => b === 'wtype' }),
    'wtype',
  );
  assert.equal(
    pickAutoPasteTool({ sessionType: 'wayland', hasCommand: (b) => b === 'ydotool', ydotoolSocketWritable: true }),
    'ydotool',
  );
  assert.equal(
    pickAutoPasteTool({ sessionType: 'wayland', hasCommand: (b) => b === 'ydotool', ydotoolSocketWritable: false }),
    null,
  );
  assert.equal(
    pickAutoPasteTool({ sessionType: 'wayland', hasCommand: (b) => b === 'xdotool' }),
    null,
  );
  assert.equal(
    pickAutoPasteTool({ sessionType: 'wayland', hasCommand: () => false, portalAvailable: true }),
    'portal',
  );
  assert.equal(
    pickAutoPasteTool({
      sessionType: 'wayland',
      hasCommand: (b) => b === 'ydotool',
      ydotoolSocketWritable: true,
      portalAvailable: true,
    }),
    'ydotool',
  );
});

test('remapEffectsToKeptSegments and buildEffectsVideoFilters map zoom and spotlight accurately', () => {
  const fx = [
    { id: 'z1', kind: 'zoom' as const, startMs: 1000, endMs: 4000, nx: 0.7, ny: 0.3, scale: 1.7, radius: 0.2 },
    { id: 's1', kind: 'spotlight' as const, startMs: 5000, endMs: 7000, nx: 0.5, ny: 0.5, scale: 1.7, radius: 0.2 },
  ];
  // Cut out 2000..3000 -> kept [0..2000], [3000..8000]
  const remapped = remapEffectsToKeptSegments(fx, [
    { startMs: 0, endMs: 2000 },
    { startMs: 3000, endMs: 8000 },
  ]);
  assert.equal(remapped.length, 3);
  assert.deepEqual(
    remapped.map((r) => [r.kind, r.startMs, r.endMs]),
    [
      ['zoom', 1000, 2000],
      ['zoom', 2000, 3000],
      ['spotlight', 4000, 6000],
    ],
  );
  const filters = buildEffectsVideoFilters(remapped, 1280, 720, 30);
  assert.ok(filters.some((f) => f.startsWith('zoompan=')));
  assert.ok(filters.some((f) => f.startsWith('drawbox=')));
});

test('computeZoomViewfinderRect matches exact clamped crop bounds so overlay chrome stays outside video', () => {
  const center = computeZoomViewfinderRect(2, 0.5, 0.5, 1000, 500);
  assert.deepEqual(center, { x: 250, y: 125, width: 500, height: 250 });

  // Corner target clamps strictly inside viewport bounds
  const topLeft = computeZoomViewfinderRect(2, 0.02, 0.01, 1000, 500);
  assert.deepEqual(topLeft, { x: 0, y: 0, width: 500, height: 250 });

  const bottomRight = computeZoomViewfinderRect(2, 0.99, 0.98, 1000, 500);
  assert.deepEqual(bottomRight, { x: 500, y: 250, width: 500, height: 250 });
});

test('stepKeystrokeOverlayState groups typing into phrases, formats combos, collapses repeats, and ignores lone modifiers', () => {
  const mods = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
  // Never emit standalone modifier presses ("Shift+Shift" / "Ctrl+Control")
  let st = stepKeystrokeOverlayState(INITIAL_KEYSTROKE_STATE, { key: 'Shift', code: 'ShiftLeft', ...mods, shiftKey: true }, 100);
  assert.equal(st.mode, 'idle');
  st = stepKeystrokeOverlayState(st, { key: 'Control', code: 'ControlLeft', ...mods, ctrlKey: true }, 120);
  assert.equal(st.mode, 'idle');

  // Consecutive printable letters group into a readable phrase + space + Backspace editing
  st = stepKeystrokeOverlayState(st, { key: 'h', code: 'KeyH', ...mods }, 200);
  st = stepKeystrokeOverlayState(st, { key: 'i', code: 'KeyI', ...mods }, 260);
  st = stepKeystrokeOverlayState(st, { key: ' ', code: 'Space', ...mods }, 320);
  st = stepKeystrokeOverlayState(st, { key: '!', code: 'Digit1', ...mods, shiftKey: true }, 380);
  assert.equal(st.mode, 'text');
  assert.equal(st.text, 'hi !');
  st = stepKeystrokeOverlayState(st, { key: 'Backspace', code: 'Backspace', ...mods }, 440);
  assert.equal(st.text, 'hi ');

  // Shortcut replaces text buffer cleanly as discrete keycaps and collapses repeated presses
  st = stepKeystrokeOverlayState(st, { key: 's', code: 'KeyS', ctrlKey: true, altKey: false, shiftKey: true, metaKey: false }, 600);
  assert.equal(st.mode, 'combo');
  assert.deepEqual(st.parts, ['Ctrl', 'Shift', 'S']);
  assert.equal(st.count, 1);
  st = stepKeystrokeOverlayState(st, { key: 's', code: 'KeyS', ctrlKey: true, altKey: false, shiftKey: true, metaKey: false }, 900);
  assert.equal(st.count, 2);

  // Special arrow key repeats cleanly
  st = stepKeystrokeOverlayState(st, { key: 'ArrowDown', code: 'ArrowDown', ...mods }, 1100);
  st = stepKeystrokeOverlayState(st, { key: 'ArrowDown', code: 'ArrowDown', ...mods }, 1300);
  assert.deepEqual(st.parts, ['↓']);
  assert.equal(st.count, 2);

  // Password/OTP fields stay suppressed
  assert.equal(isSensitiveFieldMeta({ type: 'password' }), true);
  assert.equal(isSensitiveFieldMeta({ name: 'user_otp' }), true);
  assert.equal(isSensitiveFieldMeta({ type: 'text', name: 'title' }), false);
  st = stepKeystrokeOverlayState(st, { key: 'a', code: 'KeyA', ...mods }, 1500, { isSensitiveField: true });
  assert.equal(st.mode, 'suppressed');
  assert.deepEqual(st.parts, ['•••']);

  // Literal '+' shortcut splits cleanly
  assert.deepEqual(splitKeyBadgeParts('Ctrl++'), ['Ctrl', '+']);
  assert.deepEqual(splitKeyBadgeParts('Ctrl+Alt+Z'), ['Ctrl', 'Alt', 'Z']);
});

test('clampToolbarPosition and persistent pruneFadedStrokes keep live drawing bar on-screen and hold ink', () => {
  assert.deepEqual(
    clampToolbarPosition({ x: -120, y: 950 }, { width: 520, height: 48 }, { width: 1536, height: 832 }, 12),
    { x: 12, y: 772 },
  );
  assert.deepEqual(
    clampToolbarPosition({ x: 2000, y: -30 }, { width: 520, height: 48 }, { width: 1536, height: 832 }, 12),
    { x: 1004, y: 12 },
  );

  const strokes = [
    { id: 'fade', kind: 'pen' as const, color: '#3b82f6', points: [{ x: 0, y: 0 }, { x: 10, y: 10 }], createdAt: 0, fadeMs: 4200, persistent: false },
    { id: 'hold', kind: 'rect' as const, color: '#f59e0b', points: [{ x: 0, y: 0 }, { x: 100, y: 80 }], createdAt: 0, fadeMs: 4200, persistent: true },
  ];
  assert.deepEqual(pruneFadedStrokes(strokes, 10_000).map((s) => s.id), ['hold']);
});
