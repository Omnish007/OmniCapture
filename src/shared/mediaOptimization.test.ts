import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSavedPercent,
  computeSmartAudioBitrate,
  computeSmartVideoBitrate,
  detectVideoCodec,
  estimateBytesPerMinute,
  pickBestRecorderMimeType,
} from './mediaOptimization';

test('detectVideoCodec identifies common codecs', () => {
  assert.equal(detectVideoCodec('video/webm;codecs=av1,opus'), 'av1');
  assert.equal(detectVideoCodec('video/webm;codecs=vp9,opus'), 'vp9');
  assert.equal(detectVideoCodec('video/webm;codecs=vp8'), 'vp8');
  assert.equal(detectVideoCodec('video/mp4;codecs=avc1.42E01E'), 'h264');
  assert.equal(detectVideoCodec('video/webm'), 'unknown');
});

test('pickBestRecorderMimeType prefers AV1 then VP9 then VP8', () => {
  const av1Choice = pickBestRecorderMimeType(false, (m) => m.includes('av1') || m.includes('vp9'));
  assert.equal(av1Choice.mimeType, 'video/webm;codecs=av1,opus');
  assert.equal(av1Choice.codec, 'av1');

  const vp9Choice = pickBestRecorderMimeType(false, (m) => m.includes('vp9') || m.includes('vp8'));
  assert.equal(vp9Choice.mimeType, 'video/webm;codecs=vp9,opus');
  assert.equal(vp9Choice.codec, 'vp9');

  const audioChoice = pickBestRecorderMimeType(true, (m) => m.includes('opus'));
  assert.equal(audioChoice.mimeType, 'audio/webm;codecs=opus');
});

test('pickBestRecorderMimeType respects preferred codec overrides cleanly', () => {
  const vp9Pref = pickBestRecorderMimeType(false, (m) => m.includes('av1') || m.includes('vp9') || m.includes('vp8'), 'vp9');
  assert.equal(vp9Pref.mimeType, 'video/webm;codecs=vp9,opus');
  assert.equal(vp9Pref.codec, 'vp9');

  const vp8Pref = pickBestRecorderMimeType(false, (m) => m.includes('vp9') || m.includes('vp8'), 'vp8');
  assert.equal(vp8Pref.mimeType, 'video/webm;codecs=vp8,opus');
  assert.equal(vp8Pref.codec, 'vp8');
});

test('computeSmartVideoBitrate scales down sharply for AV1 and lower resolution', () => {
  const vp9Balanced1080 = computeSmartVideoBitrate({ codec: 'vp9', width: 1920, height: 1080, fps: 30, quality: 'balanced' });
  const av1Balanced1080 = computeSmartVideoBitrate({ codec: 'av1', width: 1920, height: 1080, fps: 30, quality: 'balanced' });
  const vp9Balanced540 = computeSmartVideoBitrate({ codec: 'vp9', width: 960, height: 540, fps: 30, quality: 'balanced' });

  assert.equal(vp9Balanced1080, 4_500_000);
  assert.ok(av1Balanced1080 < vp9Balanced1080 * 0.8);
  assert.ok(vp9Balanced540 < vp9Balanced1080 * 0.55);
  assert.ok(vp9Balanced540 >= 600_000);
});

test('audio bitrate and storage estimates stay sharp and bounded', () => {
  assert.equal(computeSmartAudioBitrate(false), 96_000);
  assert.equal(computeSmartAudioBitrate(true), 128_000);
  const bytesPerMin = estimateBytesPerMinute(4_500_000, 96_000);
  assert.ok(bytesPerMin < 36_000_000, '1080p30 VP9 balanced should stay under 36 MB/min ceiling');
  assert.equal(computeSavedPercent(1000, 600), 40);
  assert.equal(computeSavedPercent(1000, 1200), 0);
});
