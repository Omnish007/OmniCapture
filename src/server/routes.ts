import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import {
  AnnotationObjectSchema,
  AppSettingsSchema,
  CaptureModeSchema,
  DEFAULT_APP_SETTINGS,
  RecordingChapterSchema,
  RecordingCutSegmentSchema,
  RecordingEffectSegmentSchema,
  RecordingModeSchema,
  RecordingQualitySchema,
  type RecordingItem,
} from '../shared/contracts';
import { deleteFtsEntry, runIntegrityCheck, upsertFtsEntry } from './db';
import { optimizeImageAsset, optimizeRecordingAsset, unlinkSafeDataPath } from './mediaTools';
import { prepareAtomicDataFile, resolveSafeDataPath, saveDataUrlAsset } from './storage';
import { invalidateSettingsCache, loadSettings, mapCaptureRow, mapRecordingRow } from './routeMappers';
import { createLibraryRouter } from './libraryRoutes';
import { createExtraRouter } from './extraRoutes';

export function createApiRouter(db: DatabaseSync, dataDir: string): express.Router {
  const router = express.Router();
  const activeOptimizations = new Set<string>();

  function scheduleCaptureOptimization(captureId: string, expectedFilePath: string, mimeType: string): void {
    if (mimeType !== 'image/png') return;
    const jobKey = `cap:${captureId}:${expectedFilePath}`;
    if (activeOptimizations.has(jobKey)) return;
    activeOptimizations.add(jobKey);

    setImmediate(() => {
      void (async () => {
        try {
          const absPath = resolveSafeDataPath(dataDir, expectedFilePath);
          if (!fs.existsSync(absPath)) return;
          const opt = await optimizeImageAsset(absPath, mimeType, { allowWebpConversion: true });
          if (!opt.optimized) return;

          const newRel = path.posix.join('captures', path.basename(opt.absPath));
          // Guard against races if capture was edited, trashed, or permanently deleted while FFmpeg ran
          const row = db
            .prepare('SELECT file_path, original_file_path, is_trashed FROM captures WHERE id = ?')
            .get(captureId) as { file_path: string; original_file_path: string | null; is_trashed: number } | undefined;

          if (!row || row.file_path !== expectedFilePath || row.is_trashed === 1) {
            if (newRel !== expectedFilePath) unlinkSafeDataPath(dataDir, newRel);
            return;
          }

          const newOrig = row.original_file_path === expectedFilePath ? newRel : row.original_file_path;
          db.prepare(
            'UPDATE captures SET file_path = ?, original_file_path = ?, file_size_bytes = ?, mime_type = ?, checksum = ? WHERE id = ?',
          ).run(newRel, newOrig, opt.sizeBytes, opt.mimeType, opt.checksum, captureId);
          if (newRel !== expectedFilePath) {
            const oldPrefix = `/api/assets/${expectedFilePath}`;
            const newUrl = `/api/assets/${newRel}`;
            db.prepare(
              "UPDATE clipboard_items SET image_data_url = REPLACE(image_data_url, ?, ?) WHERE image_data_url LIKE ?",
            ).run(oldPrefix, newUrl, `${oldPrefix}%`);
          }
        } catch {
          // Keep original saved PNG cleanly if background optimization fails
        } finally {
          activeOptimizations.delete(jobKey);
        }
      })();
    });
  }

  function scheduleRecordingOptimization(recordingId: string, expectedFilePath: string): void {
    if (!expectedFilePath.toLowerCase().endsWith('.webm')) return;
    const jobKey = `rec:${recordingId}:${expectedFilePath}`;
    if (activeOptimizations.has(jobKey)) return;
    activeOptimizations.add(jobKey);

    setImmediate(() => {
      void (async () => {
        try {
          const row = db
            .prepare('SELECT file_path, is_trashed FROM recordings WHERE id = ?')
            .get(recordingId) as { file_path: string; is_trashed: number } | undefined;
          if (!row || row.file_path !== expectedFilePath || row.is_trashed === 1) return;

          const absPath = resolveSafeDataPath(dataDir, expectedFilePath);
          if (!fs.existsSync(absPath)) return;
          const opt = await optimizeRecordingAsset(absPath);
          if (!opt.optimized) return;

          db.prepare('UPDATE recordings SET file_size_bytes = ? WHERE id = ?').run(opt.sizeBytes, recordingId);
        } catch {
          // Keep original WebM cleanly if background optimization fails
        } finally {
          activeOptimizations.delete(jobKey);
        }
      })();
    });
  }

  router.get('/health', (_req: Request, res: Response) => {
    const integrity = runIntegrityCheck(db);
    res.json({ ok: integrity.ok, sqliteWal: true, integrity: integrity.result });
  });

  router.get('/assets/*', (req: Request, res: Response) => {
    try {
      const rel = String((req.params as Record<string, string>)[0] || '');
      const absPath = resolveSafeDataPath(dataDir, rel);
      if (!fs.existsSync(absPath)) {
        res.status(404).json({ error: 'ASSET_NOT_FOUND', message: 'Local asset file not found.' });
        return;
      }
      const isVersioned = typeof req.query.t === 'string' || typeof req.query.v === 'string';
      res.setHeader(
        'Cache-Control',
        isVersioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600, must-revalidate',
      );
      res.sendFile(absPath);
    } catch {
      res.status(400).json({ error: 'INVALID_PATH', message: 'Invalid asset path.' });
    }
  });

  // Settings
  router.get('/settings', (_req: Request, res: Response) => {
    res.json(loadSettings(db));
  });

  router.put('/settings', (req: Request, res: Response) => {
    const parsed = AppSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    ).run('app_settings', JSON.stringify(parsed.data), now);
    invalidateSettingsCache(db);
    res.json(parsed.data);
  });

  router.post('/settings/reset', (_req: Request, res: Response) => {
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    ).run('app_settings', JSON.stringify(DEFAULT_APP_SETTINGS), now);
    invalidateSettingsCache(db);
    res.json(DEFAULT_APP_SETTINGS);
  });

  // Captures
  router.get('/captures', (req: Request, res: Response) => {
    const includeTrashed = req.query.trashed === 'true';
    const rows = db
      .prepare('SELECT * FROM captures WHERE is_trashed = ? ORDER BY created_at DESC LIMIT 200')
      .all(includeTrashed ? 1 : 0) as Array<Record<string, unknown>>;
    res.json(rows.map(mapCaptureRow));
  });

  const CreateCaptureSchema = z.object({
    title: z.string().min(1).max(200),
    mode: CaptureModeSchema,
    dataUrl: z.string().startsWith('data:image/'),
    originalDataUrl: z.string().startsWith('data:image/').optional(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    sourceApp: z.string().default('Desktop Workspace'),
    ocrText: z.string().default(''),
    annotations: z.array(AnnotationObjectSchema).default([]),
    hasRedactions: z.boolean().default(false),
    tags: z.array(z.string()).default([]),
  });

  router.post('/captures', (req: Request, res: Response) => {
    const parsed = CreateCaptureSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const input = parsed.data;
    const id = `cap-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const ext = input.dataUrl.includes('image/jpeg') ? 'jpg' : input.dataUrl.includes('image/webp') ? 'webp' : 'png';
    const saved = saveDataUrlAsset(dataDir, 'captures', `${id}.${ext}`, input.dataUrl);

    const filePath = saved.relativePath;
    const fileSizeBytes = saved.sizeBytes;
    const mimeType = saved.mimeType;
    const checksum = saved.checksum;

    // Deduplicate identical original captures to avoid wasting 50% disk space
    let originalFilePath: string | null = filePath;
    if (input.hasRedactions && !input.originalDataUrl) {
      originalFilePath = null;
    } else if (input.originalDataUrl && input.originalDataUrl !== input.dataUrl) {
      const origSaved = saveDataUrlAsset(dataDir, 'captures', `${id}_orig.${ext}`, input.originalDataUrl);
      if (origSaved.checksum === saved.checksum) {
        unlinkSafeDataPath(dataDir, origSaved.relativePath);
        originalFilePath = filePath;
      } else {
        originalFilePath = origSaved.relativePath;
      }
    }

    db.prepare(`
      INSERT INTO captures (
        id, title, mode, file_path, original_file_path, width, height, file_size_bytes,
        mime_type, checksum, source_app, ocr_text, annotations_json, has_redactions,
        is_favorite, is_trashed, tags_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
    `).run(
      id, input.title, input.mode, filePath, originalFilePath, input.width, input.height,
      fileSizeBytes, mimeType, checksum, input.sourceApp, input.ocrText,
      JSON.stringify(input.annotations), input.hasRedactions ? 1 : 0, JSON.stringify(input.tags), now, now,
    );

    upsertFtsEntry(db, { itemId: id, itemKind: 'capture', title: input.title, body: input.ocrText, tags: input.tags, sourceApp: input.sourceApp });
    const created = db.prepare('SELECT * FROM captures WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapCaptureRow(created));

    // Losslessly optimize PNG -> WebP/PNG-9 off the request path for ~100x faster saves
    scheduleCaptureOptimization(id, filePath, mimeType);
  });

  const UpdateCaptureSchema = z.object({
    title: z.string().min(1).max(200).optional(),
    isFavorite: z.boolean().optional(),
    isTrashed: z.boolean().optional(),
    tags: z.array(z.string()).optional(),
    ocrText: z.string().optional(),
    annotations: z.array(AnnotationObjectSchema).optional(),
    hasRedactions: z.boolean().optional(),
    exportedDataUrl: z.string().startsWith('data:image/').optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
  });

  router.patch('/captures/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM captures WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Capture not found.' });
      return;
    }
    const parsed = UpdateCaptureSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const patch = parsed.data;
    const now = new Date().toISOString();
    const prevFilePath = String(existing.file_path);
    const prevOrigPath = existing.original_file_path ? String(existing.original_file_path) : null;
    let filePath = prevFilePath;
    let fileSizeBytes = Number(existing.file_size_bytes);
    let mimeType = String(existing.mime_type);
    let checksum = String(existing.checksum);
    const width = patch.width ?? Number(existing.width);
    const height = patch.height ?? Number(existing.height);
    let shouldOptimize = false;

    if (patch.exportedDataUrl) {
      const ext = patch.exportedDataUrl.includes('image/jpeg') ? 'jpg' : patch.exportedDataUrl.includes('image/webp') ? 'webp' : 'png';
      const saved = saveDataUrlAsset(dataDir, 'captures', `${id}_edited_${Date.now()}.${ext}`, patch.exportedDataUrl);
      filePath = saved.relativePath;
      fileSizeBytes = saved.sizeBytes;
      mimeType = saved.mimeType;
      checksum = saved.checksum;
      shouldOptimize = mimeType === 'image/png';

      // Clean up superseded prior edited file while preserving original_file_path
      if (prevFilePath && prevFilePath !== prevOrigPath && prevFilePath !== filePath) {
        unlinkSafeDataPath(dataDir, prevFilePath);
      }
    }

    const title = patch.title ?? String(existing.title);
    const ocrText = patch.ocrText ?? String(existing.ocr_text);
    const tags = patch.tags ?? (JSON.parse(String(existing.tags_json || '[]')) as string[]);
    const isFavorite = patch.isFavorite ?? Boolean(existing.is_favorite);
    const isTrashed = patch.isTrashed ?? Boolean(existing.is_trashed);
    const hasRedactions = patch.hasRedactions ?? Boolean(existing.has_redactions);
    const annotationsJson = patch.annotations ? JSON.stringify(patch.annotations) : String(existing.annotations_json);

    db.prepare(`
      UPDATE captures SET
        title = ?, file_path = ?, width = ?, height = ?, file_size_bytes = ?, mime_type = ?, checksum = ?,
        ocr_text = ?, annotations_json = ?, has_redactions = ?, is_favorite = ?, is_trashed = ?, tags_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      title, filePath, width, height, fileSizeBytes, mimeType, checksum, ocrText,
      annotationsJson, hasRedactions ? 1 : 0, isFavorite ? 1 : 0, isTrashed ? 1 : 0, JSON.stringify(tags), now, id,
    );

    if (isTrashed) {
      deleteFtsEntry(db, id, 'capture');
    } else {
      upsertFtsEntry(db, { itemId: id, itemKind: 'capture', title, body: ocrText, tags, sourceApp: String(existing.source_app) });
    }
    const updated = db.prepare('SELECT * FROM captures WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapCaptureRow(updated));

    if (shouldOptimize && !isTrashed) {
      scheduleCaptureOptimization(id, filePath, mimeType);
    }
  });

  router.delete('/captures/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM captures WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Capture not found.' });
      return;
    }
    if (req.query.permanent === 'true') {
      db.prepare('DELETE FROM captures WHERE id = ?').run(id);
      deleteFtsEntry(db, id, 'capture');
      unlinkSafeDataPath(dataDir, String(existing.file_path));
      if (existing.original_file_path && String(existing.original_file_path) !== String(existing.file_path)) {
        unlinkSafeDataPath(dataDir, String(existing.original_file_path));
      }
      res.json({ deleted: true, permanent: true });
      return;
    }
    db.prepare('UPDATE captures SET is_trashed = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    deleteFtsEntry(db, id, 'capture');
    res.json({ deleted: true, permanent: false });
  });

  // Recordings
  router.get('/recordings', (req: Request, res: Response) => {
    const includeTrashed = req.query.trashed === 'true';
    const rows = db
      .prepare('SELECT * FROM recordings WHERE is_trashed = ? ORDER BY created_at DESC LIMIT 100')
      .all(includeTrashed ? 1 : 0) as Array<Record<string, unknown>>;
    res.json(rows.map(mapRecordingRow));
  });

  const RecordingMetaSchema = z.object({
    title: z.string().min(1).max(200),
    mode: RecordingModeSchema,
    quality: RecordingQualitySchema,
    width: z.number().int().nonnegative().default(1280),
    height: z.number().int().nonnegative().default(720),
    durationMs: z.number().int().nonnegative().default(0),
    hasMicAudio: z.boolean().default(false),
    hasSystemAudio: z.boolean().default(false),
    hasWebcam: z.boolean().default(false),
    cuts: z.array(RecordingCutSegmentSchema).default([]),
    chapters: z.array(RecordingChapterSchema).default([]),
    effects: z.array(RecordingEffectSegmentSchema).default([]),
    tags: z.array(z.string()).default([]),
    deferOptimize: z.boolean().default(false),
  });

  const CreateRecordingSchema = RecordingMetaSchema.extend({
    dataUrl: z.string().refine((s) => s.startsWith('data:video/') || s.startsWith('data:audio/'), 'Invalid media dataUrl'),
  });

  const persistRecordingRow = (params: {
    id: string;
    input: z.infer<typeof RecordingMetaSchema>;
    relativePath: string;
    sizeBytes: number;
    mimeType: string;
    ext: string;
  }) => {
    const { id, input, relativePath, sizeBytes, mimeType, ext } = params;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO recordings (
        id, title, mode, quality, file_path, width, height, duration_ms, file_size_bytes, mime_type,
        has_mic_audio, has_system_audio, has_webcam, trim_start_ms, trim_end_ms, cuts_json, chapters_json, effects_json,
        is_favorite, is_trashed, tags_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, 0, ?, ?, ?)
    `).run(
      id, input.title, input.mode, input.quality, relativePath, input.width, input.height,
      input.durationMs, sizeBytes, mimeType, input.hasMicAudio ? 1 : 0,
      input.hasSystemAudio ? 1 : 0, input.hasWebcam ? 1 : 0, input.durationMs,
      JSON.stringify(input.cuts), JSON.stringify(input.chapters), JSON.stringify(input.effects), JSON.stringify(input.tags), now, now,
    );

    const chapterText = input.chapters.map((c) => `${c.title} ${c.note}`).join(' ');
    upsertFtsEntry(db, { itemId: id, itemKind: 'recording', title: input.title, body: `${input.mode} ${input.quality} ${chapterText}`.trim(), tags: input.tags, sourceApp: 'Screen Recorder' });
    const created = db.prepare('SELECT * FROM recordings WHERE id = ?').get(id) as Record<string, unknown>;
    if (ext === 'webm' && !input.deferOptimize) {
      scheduleRecordingOptimization(id, relativePath);
    }
    return mapRecordingRow(created);
  };

  // Streaming binary recording upload (no 50MB JSON cap, no +33% base64 memory bloat)
  const MAX_RECORDING_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB safety limit
  router.post('/recordings/upload', (req: Request, res: Response) => {
    let rawMeta: unknown = {};
    const headerMeta = req.get('x-recording-meta');
    if (headerMeta) {
      try {
        rawMeta = JSON.parse(decodeURIComponent(headerMeta));
      } catch {
        res.status(400).json({ error: 'INVALID_META', message: 'Malformed X-Recording-Meta header.' });
        return;
      }
    } else {
      rawMeta = {
        title: String(req.query.title || `Recording ${new Date().toLocaleTimeString()}`),
        mode: String(req.query.mode || 'screen'),
        quality: String(req.query.quality || 'balanced'),
        width: Number(req.query.width || 0),
        height: Number(req.query.height || 0),
        durationMs: Number(req.query.durationMs || 0),
        hasMicAudio: req.query.hasMicAudio === 'true',
        hasSystemAudio: req.query.hasSystemAudio === 'true',
        hasWebcam: req.query.hasWebcam === 'true',
        deferOptimize: req.query.deferOptimize === 'true',
      };
    }

    const parsed = RecordingMetaSchema.safeParse(rawMeta);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }

    const rawMime = String(req.get('content-type') || 'video/webm').split(';')[0]?.trim().toLowerCase() || 'video/webm';
    const isAudio = rawMime.startsWith('audio/');
    const ext = rawMime.includes('mp4') ? 'mp4' : rawMime.includes('ogg') ? 'ogg' : 'webm';
    const mimeType = isAudio || rawMime.startsWith('video/') ? rawMime : 'video/webm';
    const id = `rec-${crypto.randomUUID().slice(0, 8)}`;
    const target = prepareAtomicDataFile(dataDir, 'recordings', `${id}.${ext}`);
    const ws = fs.createWriteStream(target.tmpPath);
    let bytesWritten = 0;
    let settled = false;

    const cleanupTmp = () => {
      try { if (fs.existsSync(target.tmpPath)) fs.unlinkSync(target.tmpPath); } catch { /* noop */ }
    };
    const fail = (status: number, error: string, message: string) => {
      if (settled) return;
      settled = true;
      ws.destroy();
      cleanupTmp();
      if (!res.headersSent) res.status(status).json({ error, message });
    };

    req.on('data', (chunk: Buffer) => {
      bytesWritten += chunk.byteLength;
      if (bytesWritten > MAX_RECORDING_UPLOAD_BYTES) {
        req.destroy();
        fail(413, 'UPLOAD_TOO_LARGE', 'Recording exceeds 1 GB local upload limit.');
      }
    });
    req.on('aborted', () => fail(499, 'UPLOAD_ABORTED', 'Recording upload aborted.'));
    req.on('error', (err) => fail(500, 'UPLOAD_ERROR', err.message));
    ws.on('error', (err) => fail(500, 'DISK_WRITE_ERROR', err.message));

    req.pipe(ws);
    ws.on('finish', () => {
      if (settled) return;
      if (bytesWritten <= 0) {
        fail(400, 'EMPTY_RECORDING', 'Recorded media stream was empty.');
        return;
      }
      try {
        fs.renameSync(target.tmpPath, target.absPath);
        settled = true;
        const created = persistRecordingRow({
          id,
          input: parsed.data,
          relativePath: target.relativePath,
          sizeBytes: bytesWritten,
          mimeType,
          ext,
        });
        res.status(201).json(created);
      } catch (err) {
        fail(500, 'SAVE_FAILED', err instanceof Error ? err.message : 'Failed to save recording metadata.');
      }
    });
  });

  router.post('/recordings', (req: Request, res: Response) => {
    const parsed = CreateRecordingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const input = parsed.data;
    const id = `rec-${crypto.randomUUID().slice(0, 8)}`;
    const ext = input.dataUrl.includes('mp4') ? 'mp4' : 'webm';
    const saved = saveDataUrlAsset(dataDir, 'recordings', `${id}.${ext}`, input.dataUrl);
    const created = persistRecordingRow({
      id,
      input,
      relativePath: saved.relativePath,
      sizeBytes: saved.sizeBytes,
      mimeType: saved.mimeType,
      ext,
    });
    res.status(201).json(created);
  });

  router.patch('/recordings/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM recordings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Recording not found.' });
      return;
    }
    const body = req.body as Partial<RecordingItem>;
    const title = body.title ?? String(existing.title);
    const isFavorite = body.isFavorite ?? Boolean(existing.is_favorite);
    const isTrashed = body.isTrashed ?? Boolean(existing.is_trashed);
    const trimStartMs = typeof body.trimStartMs === 'number' ? body.trimStartMs : Number(existing.trim_start_ms);
    const trimEndMs = typeof body.trimEndMs === 'number' ? body.trimEndMs : Number(existing.trim_end_ms);
    const cutsJson = Array.isArray(body.cuts) ? JSON.stringify(body.cuts) : String(existing.cuts_json || '[]');
    const chaptersJson = Array.isArray(body.chapters) ? JSON.stringify(body.chapters) : String(existing.chapters_json || '[]');
    const effectsJson = Array.isArray(body.effects) ? JSON.stringify(body.effects) : String(existing.effects_json || '[]');
    const tags = Array.isArray(body.tags) ? body.tags : (JSON.parse(String(existing.tags_json || '[]')) as string[]);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE recordings SET title = ?, is_favorite = ?, is_trashed = ?, trim_start_ms = ?, trim_end_ms = ?, cuts_json = ?, chapters_json = ?, effects_json = ?, tags_json = ?, updated_at = ?
      WHERE id = ?
    `).run(title, isFavorite ? 1 : 0, isTrashed ? 1 : 0, trimStartMs, trimEndMs, cutsJson, chaptersJson, effectsJson, JSON.stringify(tags), now, id);

    if (!isTrashed) {
      const chaptersList = JSON.parse(chaptersJson) as Array<{ title?: string; note?: string }>;
      const chapterText = chaptersList.map((c) => `${c.title ?? ''} ${c.note ?? ''}`).join(' ');
      upsertFtsEntry(db, {
        itemId: id,
        itemKind: 'recording',
        title,
        body: `${String(existing.mode)} ${String(existing.quality)} ${chapterText}`.trim(),
        tags,
        sourceApp: 'Screen Recorder',
      });
    } else {
      deleteFtsEntry(db, id, 'recording');
    }

    const updated = db.prepare('SELECT * FROM recordings WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapRecordingRow(updated));
  });

  router.delete('/recordings/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM recordings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Recording not found.' });
      return;
    }
    if (req.query.permanent === 'true') {
      db.prepare('DELETE FROM recordings WHERE id = ?').run(id);
      deleteFtsEntry(db, id, 'recording');
      unlinkSafeDataPath(dataDir, String(existing.file_path));
      unlinkSafeDataPath(dataDir, path.posix.join('recordings', `${id}_export.mp4`));
      res.json({ deleted: true, permanent: true });
      return;
    }
    db.prepare('UPDATE recordings SET is_trashed = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    deleteFtsEntry(db, id, 'recording');
    res.json({ deleted: true, permanent: false });
  });

  router.use(createLibraryRouter(db));
  router.use(createExtraRouter(db, dataDir, scheduleRecordingOptimization));
  return router;
}
