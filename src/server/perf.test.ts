import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import express from 'express';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './db';
import { createLibraryRouter } from './libraryRoutes';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('GET /api/clipboard omits raw base64 blobs and serves binary image with immutable cache', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicapture-perf-'));
  const { db } = openDatabase(tmpDir);
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', createLibraryRouter(db));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const createRes = await fetch(`${baseUrl}/api/clipboard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        textContent: 'Perf test screenshot',
        contentType: 'image',
        imageDataUrl: TINY_PNG_DATA_URL,
        sourceApp: 'UnitTest',
        forceSave: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string; imageDataUrl: string };
    assert.ok(created.imageDataUrl.startsWith(`/api/clipboard/${created.id}/image`), 'POST should return lightweight image URL');

    const listRes = await fetch(`${baseUrl}/api/clipboard`);
    assert.equal(listRes.status, 200);
    const rawList = await listRes.text();
    assert.equal(rawList.includes('data:image/png;base64,'), false, 'List JSON must not embed raw base64 PNG strings');

    const list = JSON.parse(rawList) as Array<{ id: string; imageDataUrl: string }>;
    const row = list.find((r) => r.id === created.id);
    assert.ok(row && row.imageDataUrl.startsWith(`/api/clipboard/${created.id}/image`));

    const imgRes = await fetch(`${baseUrl}${row.imageDataUrl}`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/png');
    assert.match(imgRes.headers.get('cache-control') || '', /immutable/);
    const bytes = new Uint8Array(await imgRes.arrayBuffer());
    assert.equal(bytes[0], 0x89);
    assert.equal(bytes[1], 0x50);
    assert.equal(bytes[2], 0x4e);
    assert.equal(bytes[3], 0x47);

    const missingRes = await fetch(`${baseUrl}/api/clipboard/nonexistent-id/image`);
    assert.equal(missingRes.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
