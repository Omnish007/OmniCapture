import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPrivacyMasksBatch } from './pixelFilters';
import { sampleRgbaBufferHex } from './domainLogic';
import type { PrivacyMask } from './contracts';

test('sliding-window blur executes large 600x400@24px mask well under legacy 135ms budget', () => {
  const width = 1280;
  const height = 720;
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = (i >> 2) & 0xff;
    buf[i + 1] = (i >> 4) & 0xff;
    buf[i + 2] = 180;
    buf[i + 3] = 255;
  }
  const mask: PrivacyMask = {
    id: 'perf-blur',
    type: 'blur',
    shape: 'rect',
    rect: { x: 200, y: 120, width: 600, height: 400 },
    brushSize: 24,
    blurRadius: 24,
    pixelSize: 16,
    feather: 2,
    fillColor: '#09090B',
    opacity: 1,
  };

  const t0 = performance.now();
  applyPrivacyMasksBatch(buf, width, height, [mask]);
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 110, `Expected <110ms for single large blur pass, got ${elapsedMs.toFixed(2)}ms`);
});

test('O(1) cached pixel color lookup handles 10,000 samples rapidly without canvas readback', () => {
  const width = 1440;
  const height = 900;
  const buf = new Uint8ClampedArray(width * height * 4).fill(128);
  for (let i = 0; i < 500; i++) {
    sampleRgbaBufferHex(buf, width, height, i % width, i % height);
  }
  const t0 = performance.now();
  for (let i = 0; i < 10_000; i++) {
    sampleRgbaBufferHex(buf, width, height, (i * 17) % width, (i * 13) % height);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 85, `Expected <85ms for 10k samples, got ${elapsedMs.toFixed(2)}ms`);
});
