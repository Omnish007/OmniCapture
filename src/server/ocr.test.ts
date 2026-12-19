import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractTextFromFile, terminateOcrWorker } from './ocrService';

describe('Offline High-Accuracy OCR Service', () => {
  after(async () => {
    await terminateOcrWorker();
  });

  it('extracts clear English text locally using Tesseract 5 BEST LSTM with preprocessing', async () => {
    const tmpImg = path.join(os.tmpdir(), `omnicap_ocr_test_${Date.now()}.png`);
    try {
      const font = fs.existsSync('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')
        ? '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
        : '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf';
      const drawFilter = fs.existsSync(font)
        ? `drawtext=fontfile=${font}:text='OmniCapture OCR Ready 2026':fontcolor=black:fontsize=42:x=48:y=78`
        : `drawtext=text='OmniCapture OCR Ready 2026':fontcolor=black:fontsize=42:x=48:y=78`;
      execFileSync('/usr/bin/ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=white:s=900x200:d=1',
        '-vf',
        drawFilter,
        '-frames:v',
        '1',
        tmpImg,
      ]);

      const result = await extractTextFromFile(tmpImg);
      assert.equal(result.engine, 'tesseract-5-best-int');
      assert.ok(result.confidence >= 60, `Expected high OCR confidence, got ${result.confidence}`);
      assert.match(result.text, /OmniCapture/i);
      assert.match(result.text, /OCR/i);
      assert.match(result.text, /2026/);
    } finally {
      if (fs.existsSync(tmpImg)) fs.unlinkSync(tmpImg);
    }
  });
});
