import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAspectRatioDrag,
  applyClipboardAutoCollection,
  buildCaptureFilename,
  clampSelectionRect,
  computeOverlayToolbarPosition,
  constrainMaskToSelection,
  createHistoryStack,
  detectSensitiveClipboardContent,
  expandSnippetVariables,
  hitTestSelectionHandle,
  inferClipboardContentType,
  isDuplicateClipboardEntry,
  mapViewportToSourceRect,
  moveSelectionRect,
  pushHistoryState,
  redoHistoryState,
  resizeSelectionByHandle,
  sampleRgbaBufferHex,
  transformClipboardText,
  undoHistoryState,
  validateHotkeyConflicts,
} from './domainLogic';
import { DEFAULT_APP_SETTINGS } from './contracts';

test('constrainMaskToSelection clamps live blur/pixelate/redact masks strictly inside selection', () => {
  const selection = { x: 100, y: 100, width: 300, height: 200 };
  const mask = constrainMaskToSelection(
    {
      id: 'm1',
      type: 'redact',
      shape: 'rect',
      rect: { x: 50, y: 80, width: 400, height: 250 },
      brushSize: 24,
      blurRadius: 14,
      pixelSize: 16,
      feather: 0,
      fillColor: '#09090B',
      opacity: 0.4,
    },
    selection,
  );
  assert.deepEqual(mask.rect, { x: 100, y: 100, width: 300, height: 200 });
  assert.equal(mask.opacity, 1);
});

test('applyAspectRatioDrag enforces 16:9, 1:1, and fixed 800x600 presets', () => {
  const r169 = applyAspectRatioDrag({ x: 10, y: 10 }, { x: 330, y: 50 }, '16:9', { width: 1440, height: 900 });
  assert.equal(r169.width, 320);
  assert.equal(r169.height, 180);

  const r11 = applyAspectRatioDrag({ x: 20, y: 20 }, { x: 120, y: 40 }, '1:1', { width: 1440, height: 900 });
  assert.equal(r11.width, 100);
  assert.equal(r11.height, 100);

  const rFixed = applyAspectRatioDrag({ x: 50, y: 50 }, { x: 80, y: 80 }, '800x600', { width: 1440, height: 900 });
  assert.deepEqual(rFixed, { x: 50, y: 50, width: 800, height: 600 });
});

test('computeOverlayToolbarPosition adapts cleanly across bottom, top, right, and left edges', () => {
  const pos = computeOverlayToolbarPosition(
    { x: 200, y: 200, width: 400, height: 300 },
    { width: 460, height: 48 },
    { width: 1440, height: 900 },
  );
  assert.equal(pos.placement, 'bottom');
  assert.ok(pos.y >= 500);

  const bottomEdgePos = computeOverlayToolbarPosition(
    { x: 200, y: 650, width: 400, height: 230 },
    { width: 460, height: 48 },
    { width: 1440, height: 900 },
  );
  assert.equal(bottomEdgePos.placement, 'top');
  assert.ok(bottomEdgePos.y < 650);

  const tallLeftPos = computeOverlayToolbarPosition(
    { x: 20, y: 10, width: 500, height: 870 },
    { width: 420, height: 52 },
    { width: 1440, height: 900 },
  );
  assert.equal(tallLeftPos.placement, 'right');
  assert.ok(tallLeftPos.x > 520);

  const tallRightPos = computeOverlayToolbarPosition(
    { x: 920, y: 10, width: 500, height: 870 },
    { width: 420, height: 52 },
    { width: 1440, height: 900 },
  );
  assert.equal(tallRightPos.placement, 'left');
  assert.ok(tallRightPos.x + 420 <= 920);
});

test('computeOverlayToolbarPosition never goes offscreen across fullscreen and edge cases', () => {
  const scenarios = [
    { name: 'fullscreen 1536x864 single-row', sel: { x: 0, y: 0, width: 1536, height: 864 }, tb: { width: 920, height: 56 }, vp: { width: 1536, height: 864 }, expect: 'inside-bottom' },
    { name: 'fullscreen 1536x864 drawer-open', sel: { x: 0, y: 0, width: 1536, height: 864 }, tb: { width: 920, height: 112 }, vp: { width: 1536, height: 864 }, expect: 'inside-bottom' },
    { name: 'stale oversized selection', sel: { x: 0, y: 0, width: 1600, height: 948 }, tb: { width: 920, height: 56 }, vp: { width: 1536, height: 864 }, expect: 'inside-bottom' },
    { name: 'near-fullscreen margin 10px', sel: { x: 10, y: 10, width: 1516, height: 844 }, tb: { width: 920, height: 112 }, vp: { width: 1536, height: 864 }, expect: 'inside-bottom' },
    { name: 'top-left corner', sel: { x: 0, y: 0, width: 140, height: 100 }, tb: { width: 920, height: 56 }, vp: { width: 1536, height: 864 }, expect: 'bottom' },
    { name: 'top-right corner', sel: { x: 1400, y: 0, width: 136, height: 100 }, tb: { width: 920, height: 56 }, vp: { width: 1536, height: 864 }, expect: 'bottom' },
    { name: 'bottom-left corner', sel: { x: 0, y: 760, width: 140, height: 104 }, tb: { width: 920, height: 56 }, vp: { width: 1536, height: 864 }, expect: 'top' },
    { name: 'bottom-right corner', sel: { x: 1400, y: 760, width: 136, height: 104 }, tb: { width: 920, height: 56 }, vp: { width: 1536, height: 864 }, expect: 'top' },
    { name: 'tiny 480x360 wrapped toolbar', sel: { x: 0, y: 0, width: 480, height: 360 }, tb: { width: 448, height: 140 }, vp: { width: 480, height: 360 }, expect: 'inside-bottom' },
    { name: 'narrow 640x480 top strip', sel: { x: 0, y: 0, width: 640, height: 80 }, tb: { width: 600, height: 120 }, vp: { width: 640, height: 480 }, expect: 'bottom' },
    { name: 'wide strip near bottom', sel: { x: 0, y: 380, width: 1536, height: 484 }, tb: { width: 920, height: 112 }, vp: { width: 1536, height: 864 }, expect: 'top' },
    { name: 'ultra-wide selection 1536x200 at y=0', sel: { x: 0, y: 0, width: 1536, height: 200 }, tb: { width: 920, height: 112 }, vp: { width: 1536, height: 864 }, expect: 'bottom' },
  ] as const;

  for (const s of scenarios) {
    const pos = computeOverlayToolbarPosition(s.sel, s.tb, s.vp);
    const clampedW = Math.min(s.tb.width, s.vp.width - 32);
    const clampedH = Math.min(s.tb.height, s.vp.height - 32);
    assert.equal(pos.placement, s.expect, `${s.name}: unexpected placement`);
    assert.ok(pos.x >= 16, `${s.name}: x=${pos.x} clipped left`);
    assert.ok(pos.y >= 16, `${s.name}: y=${pos.y} clipped top`);
    assert.ok(pos.x + clampedW <= s.vp.width - 15, `${s.name}: right edge clipped (${pos.x}+${clampedW} > ${s.vp.width})`);
    assert.ok(pos.y + clampedH <= s.vp.height - 15, `${s.name}: bottom edge clipped (${pos.y}+${clampedH} > ${s.vp.height})`);
  }
});

test('hitTestSelectionHandle, moveSelectionRect, and resizeSelectionByHandle behave deterministically', () => {
  const rect = { x: 100, y: 100, width: 300, height: 200 };
  const bounds = { width: 1440, height: 900 };
  assert.equal(hitTestSelectionHandle({ x: 102, y: 101 }, rect), 'nw');
  assert.equal(hitTestSelectionHandle({ x: 400, y: 300 }, rect), 'se');
  assert.equal(hitTestSelectionHandle({ x: 250, y: 200 }, rect), 'move');
  assert.equal(hitTestSelectionHandle({ x: 50, y: 50 }, rect), null);

  const moved = moveSelectionRect(rect, 1200, 800, bounds);
  assert.deepEqual(moved, { x: 1140, y: 700, width: 300, height: 200 });

  const resized = resizeSelectionByHandle(rect, 'se', 50, -40, bounds);
  assert.deepEqual(resized, { x: 100, y: 100, width: 350, height: 160 });

  const clampedMin = resizeSelectionByHandle(rect, 'nw', 500, 500, bounds, 16);
  assert.equal(clampedMin.width, 16);
  assert.equal(clampedMin.height, 16);
});

test('sampleRgbaBufferHex reads exact pixel hex from RGBA buffer without canvas readback', () => {
  const buf = new Uint8ClampedArray([
    37, 99, 235, 255,
    16, 185, 129, 255,
    0, 0, 0, 255,
    255, 255, 255, 255,
  ]);
  assert.equal(sampleRgbaBufferHex(buf, 2, 2, 0, 0).hex, '#2563EB');
  assert.equal(sampleRgbaBufferHex(buf, 2, 2, 1, 0).hex, '#10B981');
});

test('mapViewportToSourceRect maps fractional HiDPI viewport coords accurately', () => {
  const mapped = mapViewportToSourceRect(
    { x: 100, y: 50, width: 200, height: 100 },
    { width: 1000, height: 500 },
    { width: 2000, height: 1000 },
  );
  assert.deepEqual(mapped, { x: 200, y: 100, width: 400, height: 200 });
});

test('clampSelectionRect handles out-of-bounds dimensions cleanly', () => {
  const clamped = clampSelectionRect({ x: -20, y: 10, width: 1600, height: 500 }, { width: 1440, height: 900 });
  assert.deepEqual(clamped, { x: 0, y: 10, width: 1440, height: 500 });
});

test('buildCaptureFilename formats templates deterministically', () => {
  const fixedDate = new Date(2026, 4, 9, 14, 5, 3);
  const name = buildCaptureFilename('OmniCapture_{date}_{time}_{mode}', 'region', 'png', fixedDate);
  assert.equal(name, 'OmniCapture_2026-05-09_14-05-03_region.png');
});

test('detectSensitiveClipboardContent and auto-collection work accurately', () => {
  const sampleKey = `${'sk'}_${'live'}_51NxYzAbCdEfGhIjKlMnOp`;
  assert.equal(detectSensitiveClipboardContent(sampleKey).isSensitive, true);
  assert.equal(detectSensitiveClipboardContent('hello world').isSensitive, false);
  assert.equal(inferClipboardContentType('https://example.com/docs', false), 'link');
  assert.equal(inferClipboardContentType('#2563EB', false), 'color');
  assert.equal(applyClipboardAutoCollection('code'), 'Code');
  assert.equal(applyClipboardAutoCollection('link'), 'Links');
  assert.equal(applyClipboardAutoCollection('color'), 'Design');
});

test('isDuplicateClipboardEntry respects deduplication window', () => {
  const now = 1_700_000_000_000;
  const latest = {
    textContent: 'npm run build',
    contentType: 'text' as const,
    createdAt: new Date(now - 2000).toISOString(),
  };
  assert.equal(isDuplicateClipboardEntry('npm run build', 'text', latest, 5000, now), true);
  assert.equal(isDuplicateClipboardEntry('npm run build', 'text', latest, 1000, now), false);
});

test('transformClipboardText handles JSON formatting, split_lines, and error cases cleanly', () => {
  const ok = transformClipboardText('{"a":1}', 'format_json');
  assert.equal(ok.ok, true);
  if (ok.ok) assert.match(ok.value, /\n {2}"a": 1/);

  const split = transformClipboardText('alpha, beta; gamma', 'split_lines');
  assert.deepEqual(split, { ok: true, value: 'alpha\nbeta\ngamma' });

  const bad = transformClipboardText('{bad json', 'format_json');
  assert.equal(bad.ok, false);
});

test('expandSnippetVariables expands date, time, datetime, and session', () => {
  const fixedDate = new Date(2026, 4, 9, 14, 5, 3);
  const out = expandSnippetVariables('{{date}} {{time}} on {{session}}', 'wayland', fixedDate);
  assert.equal(out, '2026-05-09 14:05:03 on wayland');
});

test('undo/redo history stack works and clears future on new push', () => {
  let stack = createHistoryStack<string[]>(['a'], 10);
  stack = pushHistoryState(stack, ['a', 'b']);
  stack = pushHistoryState(stack, ['a', 'b', 'c']);
  stack = undoHistoryState(stack);
  assert.deepEqual(stack.present, ['a', 'b']);
  stack = redoHistoryState(stack);
  assert.deepEqual(stack.present, ['a', 'b', 'c']);
  stack = undoHistoryState(stack);
  stack = pushHistoryState(stack, ['a', 'b', 'd']);
  assert.deepEqual(stack.future, []);
  assert.deepEqual(stack.present, ['a', 'b', 'd']);
});

test('validateHotkeyConflicts detects duplicate key bindings across groups', () => {
  const clean = validateHotkeyConflicts(DEFAULT_APP_SETTINGS.hotkeys, {
    liveDraw: DEFAULT_APP_SETTINGS.recording.liveDrawKey,
    spotlight: DEFAULT_APP_SETTINGS.recording.spotlightKey,
  });
  assert.equal(clean.length, 0);

  const dup = validateHotkeyConflicts(
    {
      ...DEFAULT_APP_SETTINGS.hotkeys,
      captureFullscreen: DEFAULT_APP_SETTINGS.hotkeys.captureRegion,
    },
    { liveDraw: 'Alt+D', spotlight: 'Alt+D' },
  );
  assert.equal(dup.length, 2);
});
