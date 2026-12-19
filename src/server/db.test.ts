import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, purgeExpiredClipboard, rebuildFtsIndex, runIntegrityCheck, upsertFtsEntry } from './db';
import { auditStorage, probeMediaEncoders } from './mediaTools';
import { ensureInitialSeed } from './seed';
import { parseBase64DataUrl, resolveSafeDataPath, saveDataUrlAsset } from './storage';

test('SQLite initializes in WAL mode, runs v2 migrations, seeds assets, and indexes FTS5', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicapture-test-'));
  try {
    const { db, dataDir } = openDatabase(tmpDir);
    ensureInitialSeed(db, dataDir);

    const integrity = runIntegrityCheck(db);
    assert.equal(integrity.ok, true);

    const modeRow = db.prepare('PRAGMA journal_mode;').get() as { journal_mode: string };
    assert.equal(modeRow.journal_mode.toLowerCase(), 'wal');

    const captures = db.prepare('SELECT id, file_path FROM captures').all() as Array<{ id: string; file_path: string }>;
    assert.ok(captures.length >= 3);

    for (const c of captures) {
      const abs = resolveSafeDataPath(dataDir, c.file_path);
      assert.equal(fs.existsSync(abs), true);
    }

    upsertFtsEntry(db, {
      itemId: 'cap-fts-check',
      itemKind: 'capture',
      title: 'Quarterly Redaction Verification',
      body: 'Opaque black mask verified',
      tags: ['privacy', 'audit'],
      sourceApp: 'OmniCapture',
    });

    const ftsRows = db
      .prepare("SELECT item_id, snippet(library_fts, 3, '[', ']', '...', 12) AS excerpt FROM library_fts WHERE library_fts MATCH ?")
      .all('"Redaction"*') as Array<{ item_id: string; excerpt: string }>;
    assert.ok(ftsRows.some((r) => r.item_id === 'cap-fts-check'));

    // Test v2 expires_at automatic purge
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    db.prepare(`
      INSERT INTO clipboard_items (
        id, content_type, text_content, source_app, collection_name, notes, expires_at,
        is_pinned, is_favorite, is_sensitive, is_trashed, tags_json, created_at, updated_at
      ) VALUES ('clip-expired', 'text', 'ephemeral secret', 'Test', 'General', 'note', ?, 0, 0, 0, 0, '[]', ?, ?)
    `).run(pastIso, pastIso, pastIso);

    const purged = purgeExpiredClipboard(db);
    assert.equal(purged, 1);

    const audit = auditStorage(db, dataDir);
    assert.equal(audit.missingFiles.length, 0);
    assert.ok(audit.freeBytes >= 0);

    const rebuilt = rebuildFtsIndex(db);
    assert.ok(rebuilt >= 3);
    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('probeMediaEncoders detects system ffmpeg availability cleanly', async () => {
  const probe = await probeMediaEncoders();
  assert.equal(typeof probe.ffmpegAvailable, 'boolean');
  assert.equal(Array.isArray(probe.encoders), true);
});

test('saveDataUrlAsset parses comma-containing codec MIME types (av1,opus / vp9,opus / vp8,opus)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicapture-media-'));
  try {
    for (const mime of [
      'video/webm;codecs=av1,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'audio/webm;codecs=opus',
      'video/webm;codecs=vp9',
      'audio/ogg',
    ]) {
      const parsed = parseBase64DataUrl(`data:${mime};base64,AAAA`);
      assert.ok(parsed, `Expected ${mime} to parse`);
      assert.equal(parsed.mimeType, mime.split(';')[0]);
      assert.equal(parsed.buffer.byteLength, 3);
    }
    const res = saveDataUrlAsset(tmpDir, 'recordings', 'clip.webm', 'data:video/webm;codecs=av1,opus;base64,AAAA');
    assert.equal(res.mimeType, 'video/webm');
    assert.equal(res.sizeBytes, 3);
    assert.equal(parseBase64DataUrl('data:video/webm;base64,'), null);
    assert.equal(parseBase64DataUrl('not-a-data-url'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('recording JSON and raw binary streaming upload endpoints persist recordings cleanly', async () => {
  const { startBackendServer } = await import('./app');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicapture-upload-'));
  const backend = await startBackendServer({ port: 0, host: '127.0.0.1', isProd: true, distDir: path.join(tmpDir, 'no-dist'), dataDir: tmpDir });
  try {
    // 1. Legacy JSON save with comma-containing av1,opus MIME type
    const jsonRes = await fetch(`${backend.url}/api/recordings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'AV1 Opus Regression Check',
        mode: 'screen',
        quality: 'balanced',
        dataUrl: 'data:video/webm;codecs=av1,opus;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/',
        width: 1280,
        height: 720,
        durationMs: 2500,
        hasMicAudio: false,
        hasSystemAudio: false,
        hasWebcam: false,
        deferOptimize: true,
      }),
    });
    assert.equal(jsonRes.status, 201);
    const jsonItem = (await jsonRes.json()) as { id: string; filePath: string; fileSizeBytes: number };
    assert.ok(jsonItem.id.startsWith('rec-'));
    assert.ok(jsonItem.fileSizeBytes > 0);
    assert.equal(fs.existsSync(resolveSafeDataPath(tmpDir, jsonItem.filePath)), true);

    // 2. Streaming raw binary upload with X-Recording-Meta header
    const rawBytes = Buffer.from('1a45dfa39f4286810142f7810142f2810442f381084282847765626d', 'hex');
    const meta = {
      title: 'Binary Stream Upload Check',
      mode: 'region',
      quality: 'high',
      width: 800,
      height: 600,
      durationMs: 4200,
      hasMicAudio: true,
      hasSystemAudio: true,
      hasWebcam: false,
      chapters: [{ id: 'ch-1', timeMs: 1000, title: 'Intro', note: 'Start' }],
      deferOptimize: true,
    };
    const upRes = await fetch(`${backend.url}/api/recordings/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'video/webm;codecs=vp9,opus',
        'X-Recording-Meta': encodeURIComponent(JSON.stringify(meta)),
      },
      body: rawBytes,
    });
    assert.equal(upRes.status, 201);
    const upItem = (await upRes.json()) as { id: string; filePath: string; fileSizeBytes: number; title: string };
    assert.equal(upItem.title, meta.title);
    assert.equal(upItem.fileSizeBytes, rawBytes.byteLength);
    assert.equal(fs.existsSync(resolveSafeDataPath(tmpDir, upItem.filePath)), true);

    const listRes = await fetch(`${backend.url}/api/recordings`);
    const list = (await listRes.json()) as Array<{ id: string }>;
    assert.equal(list.length, 2);
  } finally {
    await backend.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveSafeDataPath blocks path traversal attempts', () => {
  const root = '/tmp/omni-root';
  assert.throws(() => resolveSafeDataPath(root, '../../etc/passwd'));
  assert.equal(resolveSafeDataPath(root, 'captures/shot.png'), path.resolve(root, 'captures/shot.png'));
});

test('settings cache serves repeat reads from memory until invalidated and expiry index exists', async () => {
  const { invalidateSettingsCache, loadSettings } = await import('./routeMappers');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicapture-cache-'));
  try {
    const { db } = openDatabase(tmpDir);
    const first = loadSettings(db);
    const second = loadSettings(db);
    assert.equal(first, second);
    invalidateSettingsCache(db);
    const third = loadSettings(db);
    assert.deepEqual(third, first);

    const idx = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_clipboard_expires_at'")
      .get() as { name: string } | undefined;
    assert.equal(idx?.name, 'idx_clipboard_expires_at');
    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
