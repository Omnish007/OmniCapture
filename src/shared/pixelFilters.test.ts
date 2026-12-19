import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPrivacyMaskToRgbaBuffer, getContrastTextColor, isLightColor } from './pixelFilters';
import type { PrivacyMask } from './contracts';

test('Solid redaction irreversibly overwrites all pixels inside mask with opaque fill', () => {
  const width = 20;
  const height = 20;
  const buffer = new Uint8ClampedArray(width * height * 4);
  // Fill with bright secret pattern
  for (let i = 0; i < buffer.length; i += 4) {
    buffer[i] = 255;
    buffer[i + 1] = 128;
    buffer[i + 2] = 64;
    buffer[i + 3] = 255;
  }

  const redactMask: PrivacyMask = {
    id: 'redact-1',
    type: 'redact',
    shape: 'rect',
    rect: { x: 4, y: 4, width: 8, height: 8 },
    brushSize: 20,
    blurRadius: 12,
    pixelSize: 16,
    feather: 0,
    fillColor: '#09090B',
    opacity: 1,
  };

  applyPrivacyMaskToRgbaBuffer(buffer, width, height, redactMask);

  // Inside redacted box: every pixel must equal exact #09090B with alpha 255
  for (let y = 4; y < 12; y++) {
    for (let x = 4; x < 12; x++) {
      const idx = (y * width + x) * 4;
      assert.equal(buffer[idx], 9);
      assert.equal(buffer[idx + 1], 9);
      assert.equal(buffer[idx + 2], 11);
      assert.equal(buffer[idx + 3], 255);
    }
  }

  // Outside redacted box: original pixels preserved
  assert.equal(buffer[0], 255);
  assert.equal(buffer[1], 128);
});

test('Pixelate creates uniform color blocks across covered region', () => {
  const width = 16;
  const height = 16;
  const buffer = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      buffer[idx] = (x * 16) % 255;
      buffer[idx + 1] = (y * 16) % 255;
      buffer[idx + 2] = 100;
      buffer[idx + 3] = 255;
    }
  }

  const pixMask: PrivacyMask = {
    id: 'pix-1',
    type: 'pixelate',
    shape: 'rect',
    rect: { x: 0, y: 0, width: 16, height: 16 },
    brushSize: 20,
    blurRadius: 12,
    pixelSize: 8,
    feather: 0,
    fillColor: '#09090B',
    opacity: 1,
  };

  applyPrivacyMaskToRgbaBuffer(buffer, width, height, pixMask);

  // Every pixel in top-left 8x8 block should be identical
  const firstR = buffer[0];
  const firstG = buffer[1];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const idx = (y * width + x) * 4;
      assert.equal(buffer[idx], firstR);
      assert.equal(buffer[idx + 1], firstG);
    }
  }
});

test('Blur smooths high-contrast edge inside masked region', () => {
  const width = 16;
  const height = 16;
  const buffer = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const v = x < 8 ? 0 : 255;
      buffer[idx] = v;
      buffer[idx + 1] = v;
      buffer[idx + 2] = v;
      buffer[idx + 3] = 255;
    }
  }

  const blurMask: PrivacyMask = {
    id: 'blur-1',
    type: 'blur',
    shape: 'rect',
    rect: { x: 2, y: 2, width: 12, height: 12 },
    brushSize: 20,
    blurRadius: 4,
    pixelSize: 12,
    feather: 0,
    fillColor: '#09090B',
    opacity: 1,
  };

  applyPrivacyMaskToRgbaBuffer(buffer, width, height, blurMask);
  // Boundary pixel at (7, 8) should now be blended between 0 and 255
  const midIdx = (8 * width + 7) * 4;
  assert.ok(buffer[midIdx] > 10 && buffer[midIdx] < 245);
});

test('getContrastTextColor picks dark ink for white/light fills and white ink for dark/accent fills', () => {
  assert.equal(isLightColor('#FFFFFF'), true);
  assert.equal(isLightColor('#fff'), true);
  assert.equal(isLightColor('rgb(255, 255, 255)'), true);
  assert.equal(getContrastTextColor('#FFFFFF'), '#0f172a');
  assert.equal(getContrastTextColor('#FDE047'), '#0f172a');
  assert.equal(getContrastTextColor('#09090B'), '#ffffff');
  assert.equal(getContrastTextColor('#2563EB'), '#ffffff');
  assert.equal(getContrastTextColor('#EF4444'), '#ffffff');
  assert.equal(getContrastTextColor('#F59E0B'), '#ffffff');
});
