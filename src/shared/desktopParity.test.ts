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
import { parseCliDelayMs } from '../../electron/main';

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
