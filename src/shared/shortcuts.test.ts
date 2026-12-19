import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RECORDING_SHORTCUTS,
  formatShortcutFromEvent,
  getHeldModifiers,
  isBareSingleKeyShortcut,
  matchesShortcut,
  normalizeAcceleratorToUi,
  normalizeLegacyRecordingKey,
  parseShortcut,
  splitShortcutParts,
} from './shortcuts';

test('parseShortcut and matchesShortcut handle Alt+Z and cross-layout e.code', () => {
  assert.deepEqual(parseShortcut('Alt+Z'), { ctrl: false, alt: true, shift: false, meta: false, key: 'Z' });
  assert.equal(parseShortcut(''), null);
  assert.equal(matchesShortcut({ ctrlKey: false, altKey: true, shiftKey: false, metaKey: false, key: 'z', code: 'KeyZ' }, 'Alt+Z'), true);
  assert.equal(matchesShortcut({ ctrlKey: false, altKey: true, shiftKey: false, metaKey: false, key: 'Ω', code: 'KeyZ' }, 'Alt+Z'), true);
  assert.equal(matchesShortcut({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, key: 'z', code: 'KeyZ' }, 'Alt+Z'), false);
  assert.equal(matchesShortcut({ ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, key: 'z', code: 'KeyZ' }, 'Alt+Z'), false);
});

test('formatShortcutFromEvent ignores modifier-only presses and formats combos cleanly', () => {
  assert.equal(formatShortcutFromEvent({ ctrlKey: false, altKey: true, shiftKey: false, metaKey: false, key: 'Alt', code: 'AltLeft' }), null);
  assert.equal(formatShortcutFromEvent({ ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, key: 'AltGraph', code: 'AltRight' }), null);
  assert.equal(formatShortcutFromEvent({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, key: 'CapsLock', code: 'CapsLock' }), null);
  assert.equal(formatShortcutFromEvent({ ctrlKey: false, altKey: true, shiftKey: false, metaKey: false, key: 'z', code: 'KeyZ' }), 'Alt+Z');
  assert.equal(formatShortcutFromEvent({ ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, key: 'Dead', code: 'KeyA' }), 'Ctrl+Alt+A');
  assert.equal(formatShortcutFromEvent({ ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, key: '\x01', code: '' }), 'Ctrl+A');
  assert.equal(formatShortcutFromEvent({ ctrlKey: true, altKey: false, shiftKey: true, metaKey: false, key: 'D', code: 'KeyD' }), 'Ctrl+Shift+D');
  assert.equal(formatShortcutFromEvent({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, key: 'F8', code: 'F8' }), 'F8');
  assert.deepEqual(getHeldModifiers({ ctrlKey: true, altKey: true, shiftKey: false, metaKey: false }), ['Ctrl', 'Alt']);
  assert.equal(normalizeAcceleratorToUi('CommandOrControl+Alt+X'), 'Ctrl+Alt+X');
});

test('isBareSingleKeyShortcut flags plain keys while allowing modifiers and function keys', () => {
  assert.equal(isBareSingleKeyShortcut('Z'), true);
  assert.equal(isBareSingleKeyShortcut('Space'), true);
  assert.equal(isBareSingleKeyShortcut('Alt+Z'), false);
  assert.equal(isBareSingleKeyShortcut('Ctrl+Shift+D'), false);
  assert.equal(isBareSingleKeyShortcut('F9'), false);
});

test('splitShortcutParts, DEFAULT_RECORDING_SHORTCUTS separation, and normalizeLegacyRecordingKey work cleanly', async () => {
  const { DEFAULT_APP_SETTINGS } = await import('./contracts');
  assert.deepEqual(splitShortcutParts('Ctrl+Alt+Y'), ['Ctrl', 'Alt', 'Y']);
  assert.deepEqual(splitShortcutParts(''), []);
  assert.notEqual(DEFAULT_RECORDING_SHORTCUTS.liveDraw, DEFAULT_RECORDING_SHORTCUTS.spotlight);
  assert.equal(normalizeLegacyRecordingKey('Z', 'Ctrl+Alt+Z'), 'Ctrl+Alt+Z');
  assert.equal(normalizeLegacyRecordingKey('Alt+Z', 'Ctrl+Alt+Z'), 'Ctrl+Alt+Z');
  assert.equal(normalizeLegacyRecordingKey('D', 'Ctrl+Alt+Y'), 'Ctrl+Alt+Y');
  assert.equal(normalizeLegacyRecordingKey('Alt+D', 'Ctrl+Alt+Y'), 'Ctrl+Alt+Y');
  assert.equal(normalizeLegacyRecordingKey('M', 'Ctrl+Alt+M'), 'Ctrl+Alt+M');
  assert.equal(normalizeLegacyRecordingKey('Alt+S', 'Ctrl+Alt+S'), 'Ctrl+Alt+S');
  assert.equal(normalizeLegacyRecordingKey('Ctrl+Alt+Q', 'Ctrl+Alt+Z'), 'Ctrl+Alt+Q');

  // Verify zero internal collisions and zero conflicts with Ubuntu GNOME / Terminal / Flameshot / CopyQ / VS Code
  const allDefaults = [
    DEFAULT_APP_SETTINGS.hotkeys.captureRegion,
    DEFAULT_APP_SETTINGS.hotkeys.captureFullscreen,
    DEFAULT_APP_SETTINGS.hotkeys.captureLastRegion,
    DEFAULT_APP_SETTINGS.hotkeys.startRecording,
    DEFAULT_APP_SETTINGS.hotkeys.clipboardPopover,
    DEFAULT_APP_SETTINGS.hotkeys.quickLauncher,
    DEFAULT_APP_SETTINGS.recording.autoZoomKey,
    DEFAULT_APP_SETTINGS.recording.liveDrawKey,
    DEFAULT_APP_SETTINGS.recording.spotlightKey,
    DEFAULT_APP_SETTINGS.recording.chapterMarkerKey,
  ];
  assert.equal(new Set(allDefaults).size, allDefaults.length, 'Default shortcuts must be unique');

  const reservedSystemAndAppShortcuts = new Set([
    'Print', 'Shift+Print', 'Alt+Print', 'Ctrl+Print',
    'Alt+X', 'Ctrl+Alt+T', 'Ctrl+Alt+D', 'Ctrl+Alt+L', 'Ctrl+Alt+Delete',
    'Ctrl+Shift+Alt+R', 'Ctrl+Shift+X', 'Ctrl+Shift+F', 'Ctrl+Shift+L',
    'Ctrl+Shift+R', 'Ctrl+Shift+V', 'Ctrl+Shift+P', 'Alt+Z', 'Alt+D',
  ]);
  for (const combo of allDefaults) {
    assert.equal(reservedSystemAndAppShortcuts.has(combo), false, `Shortcut ${combo} conflicts with a reserved shortcut`);
  }
});
