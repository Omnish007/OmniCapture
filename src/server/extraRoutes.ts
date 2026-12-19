import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { AppSettingsSchema, type RecordingCutSegment, type RecordingEffectSegment } from '../shared/contracts';
import { detectSensitiveClipboardContent } from '../shared/domainLogic';
import { computeKeptSegments } from '../shared/smartFeatures';
import { deleteFtsEntry, rebuildFtsIndex, runIntegrityCheck, upsertFtsEntry } from './db';
import { auditStorage, cleanupStorage, muxAudioIntoVideo, optimizeExistingLibraryStorage, probeMediaEncoders, transcodeToMp4 } from './mediaTools';
import { discoverLinuxAudioDevices } from '../../electron/linuxAudio';
import { extractTextFromDataUrl, extractTextFromFile } from './ocrService';
import { detectLinuxCapabilities } from '../../electron/linuxPortals';
import { atomicWriteFile, getDataDirectories, parseBase64DataUrl, resolveSafeDataPath } from './storage';
import { invalidateSettingsCache, loadSettings, mapClipboardRow, mapWorkflowRunRow } from './routeMappers';

export function createExtraRouter(
  db: DatabaseSync,
  dataDir: string,
  onRecordingReadyForOptimize?: (recordingId: string, relativePath: string) => void,
): express.Router {
  const router = express.Router();

  // Merge multiple clipboard items into a new entry
  router.post('/clipboard/merge', (req: Request, res: Response) => {
    const schema = z.object({
      ids: z.array(z.string().min(1)).min(2).max(20),
      separator: z.string().default('\n'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const rows = parsed.data.ids
      .map((id) => db.prepare('SELECT * FROM clipboard_items WHERE id = ?').get(id) as Record<string, unknown> | undefined)
      .filter((r): r is Record<string, unknown> => Boolean(r));
    if (rows.length < 2) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Select at least two existing clipboard items to merge.' });
      return;
    }
    const joined = rows.map((r) => String(r.text_content)).join(parsed.data.separator);
    const settings = loadSettings(db);
    const sensitivity = settings.clipboard.detectSensitiveContent
      ? detectSensitiveClipboardContent(joined)
      : { isSensitive: false, reason: null };

    const id = `clip-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO clipboard_items (
        id, content_type, text_content, html_content, image_data_url, source_app,
        collection_name, notes, expires_at, is_pinned, is_favorite, is_sensitive, sensitive_reason,
        is_trashed, tags_json, created_at, updated_at
      ) VALUES (?, 'text', ?, NULL, NULL, 'Merged Clipboard', 'Notes', 'Merged entry', NULL, 0, 0, ?, ?, 0, '["merged"]', ?, ?)
    `).run(id, joined, sensitivity.isSensitive ? 1 : 0, sensitivity.reason, now, now);

    if (!sensitivity.isSensitive) {
      upsertFtsEntry(db, {
        itemId: id,
        itemKind: 'clipboard',
        title: 'text entry',
        body: joined,
        tags: ['merged'],
        sourceApp: 'Merged Clipboard',
      });
    }
    const created = db.prepare(`
      SELECT id, content_type, text_content, html_content,
        (image_data_url IS NOT NULL AND length(image_data_url) > 0) AS has_image,
        source_app, collection_name, notes, expires_at,
        is_pinned, is_favorite, is_sensitive, sensitive_reason,
        is_trashed, tags_json, created_at, updated_at
      FROM clipboard_items WHERE id = ?
    `).get(id) as Record<string, unknown>;
    res.status(201).json(mapClipboardRow(created));
  });

  // Import clipboard JSON items
  router.post('/clipboard/import', (req: Request, res: Response) => {
    const schema = z.object({
      items: z.array(
        z.object({
          textContent: z.string().min(1),
          sourceApp: z.string().default('Imported JSON'),
          collectionName: z.string().default('General'),
          notes: z.string().default(''),
          tags: z.array(z.string()).default([]),
        }),
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const now = new Date().toISOString();
    let imported = 0;
    for (const item of parsed.data.items.slice(0, 200)) {
      const id = `clip-${crypto.randomUUID().slice(0, 8)}`;
      const sens = detectSensitiveClipboardContent(item.textContent);
      db.prepare(`
        INSERT INTO clipboard_items (
          id, content_type, text_content, html_content, image_data_url, source_app,
          collection_name, notes, expires_at, is_pinned, is_favorite, is_sensitive, sensitive_reason,
          is_trashed, tags_json, created_at, updated_at
        ) VALUES (?, 'text', ?, NULL, NULL, ?, ?, ?, NULL, 0, 0, ?, ?, 0, ?, ?, ?)
      `).run(
        id,
        item.textContent,
        item.sourceApp,
        item.collectionName,
        item.notes,
        sens.isSensitive ? 1 : 0,
        sens.reason,
        JSON.stringify(item.tags),
        now,
        now,
      );
      if (!sens.isSensitive) {
        upsertFtsEntry(db, {
          itemId: id,
          itemKind: 'clipboard',
          title: 'text entry',
          body: `${item.textContent} ${item.notes}`.trim(),
          tags: item.tags,
          sourceApp: item.sourceApp,
        });
      }
      imported++;
    }
    res.json({ ok: true, imported });
  });

  // Batch capture actions: tag, trash, restore, collection
  router.post('/captures/batch', (req: Request, res: Response) => {
    const schema = z.object({
      ids: z.array(z.string().min(1)).min(1),
      action: z.enum(['trash', 'restore', 'tag', 'collection']),
      tag: z.string().optional(),
      collectionId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const { ids, action, tag, collectionId } = parsed.data;
    const now = new Date().toISOString();
    let updatedCount = 0;

    for (const id of ids) {
      const existing = db.prepare('SELECT * FROM captures WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!existing) continue;
      if (action === 'trash') {
        db.prepare('UPDATE captures SET is_trashed = 1, updated_at = ? WHERE id = ?').run(now, id);
        deleteFtsEntry(db, id, 'capture');
        updatedCount++;
      } else if (action === 'restore') {
        db.prepare('UPDATE captures SET is_trashed = 0, updated_at = ? WHERE id = ?').run(now, id);
        upsertFtsEntry(db, {
          itemId: id,
          itemKind: 'capture',
          title: String(existing.title),
          body: String(existing.ocr_text),
          tags: JSON.parse(String(existing.tags_json || '[]')) as string[],
          sourceApp: String(existing.source_app),
        });
        updatedCount++;
      } else if (action === 'tag' && tag?.trim()) {
        const currentTags = JSON.parse(String(existing.tags_json || '[]')) as string[];
        const mergedTags = Array.from(new Set([...currentTags, tag.trim()]));
        db.prepare('UPDATE captures SET tags_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(mergedTags), now, id);
        upsertFtsEntry(db, {
          itemId: id,
          itemKind: 'capture',
          title: String(existing.title),
          body: String(existing.ocr_text),
          tags: mergedTags,
          sourceApp: String(existing.source_app),
        });
        updatedCount++;
      } else if (action === 'collection' && collectionId) {
        db.prepare('INSERT OR IGNORE INTO collection_items (collection_id, item_kind, item_id) VALUES (?, ?, ?)').run(
          collectionId,
          'capture',
          id,
        );
        updatedCount++;
      }
    }
    res.json({ ok: true, updatedCount });
  });

  // Workflow run history
  router.get('/workflows/runs', (_req: Request, res: Response) => {
    const rows = db
      .prepare(
        `SELECT wr.*, wd.name AS workflow_name
         FROM workflow_runs wr
         LEFT JOIN workflow_definitions wd ON wd.id = wr.workflow_id
         ORDER BY wr.created_at DESC LIMIT 50`,
      )
      .all() as Array<Record<string, unknown>>;
    res.json(rows.map(mapWorkflowRunRow));
  });

  // Offline high-accuracy Tesseract 5 LSTM OCR extraction
  router.post('/ocr/extract', async (req: Request, res: Response) => {
    const schema = z.object({
      dataUrl: z.string().startsWith('data:image/').optional(),
      filePath: z.string().min(1).optional(),
      captureId: z.string().min(1).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    try {
      let result;
      if (parsed.data.dataUrl) {
        result = await extractTextFromDataUrl(parsed.data.dataUrl);
      } else if (parsed.data.filePath) {
        const abs = resolveSafeDataPath(dataDir, parsed.data.filePath);
        if (!fs.existsSync(abs)) {
          res.status(404).json({ error: 'ASSET_MISSING', message: 'Image file not found on disk.' });
          return;
        }
        result = await extractTextFromFile(abs);
      } else if (parsed.data.captureId) {
        const cap = db.prepare('SELECT * FROM captures WHERE id = ?').get(parsed.data.captureId) as Record<string, unknown> | undefined;
        if (!cap) {
          res.status(404).json({ error: 'NOT_FOUND', message: 'Capture not found.' });
          return;
        }
        const abs = resolveSafeDataPath(dataDir, String(cap.file_path));
        if (!fs.existsSync(abs)) {
          res.status(404).json({ error: 'ASSET_MISSING', message: 'Capture image missing on disk.' });
          return;
        }
        result = await extractTextFromFile(abs);
      } else {
        res.status(400).json({ error: 'MISSING_INPUT', message: 'Provide dataUrl, filePath, or captureId.' });
        return;
      }

      if (parsed.data.captureId) {
        const existing = db.prepare('SELECT * FROM captures WHERE id = ?').get(parsed.data.captureId) as Record<string, unknown> | undefined;
        if (existing) {
          const now = new Date().toISOString();
          db.prepare('UPDATE captures SET ocr_text = ?, updated_at = ? WHERE id = ?').run(result.text, now, parsed.data.captureId);
          upsertFtsEntry(db, {
            itemId: parsed.data.captureId,
            itemKind: 'capture',
            title: String(existing.title),
            body: result.text,
            tags: JSON.parse(String(existing.tags_json || '[]')) as string[],
            sourceApp: String(existing.source_app),
          });
        }
      }

      res.json(result);
    } catch (err) {
      res.status(500).json({ error: 'OCR_FAILED', message: err instanceof Error ? err.message : 'OCR extraction failed.' });
    }
  });

  // Real FFmpeg MP4 transcode & multi-cut trim export
  router.post('/recordings/:id/export-mp4', async (req: Request, res: Response) => {
    const existing = db.prepare('SELECT * FROM recordings WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Recording not found.' });
      return;
    }
    try {
      const inputAbs = resolveSafeDataPath(dataDir, String(existing.file_path));
      if (!fs.existsSync(inputAbs)) {
        res.status(404).json({ error: 'ASSET_MISSING', message: 'Recording file missing on disk.' });
        return;
      }
      const dirs = getDataDirectories(dataDir);
      const outName = `${req.params.id}_export.mp4`;
      const outAbs = path.join(dirs.recordings, outName);
      const durationMs = Number(existing.duration_ms || 0);
      const trimStartMs = Number(existing.trim_start_ms || 0);
      const trimEndMs = Number(existing.trim_end_ms || 0);
      const trimStartSec = trimStartMs / 1000;
      const trimEndSec = trimEndMs > trimStartMs ? trimEndMs / 1000 : undefined;

      let cuts: RecordingCutSegment[] = [];
      try {
        cuts = JSON.parse(String(existing.cuts_json || '[]')) as RecordingCutSegment[];
      } catch {
        cuts = [];
      }
      const keptSegments = durationMs > 0 && cuts.length > 0
        ? computeKeptSegments(trimStartMs, trimEndMs || durationMs, cuts, durationMs)
        : undefined;

      let effects: RecordingEffectSegment[] = [];
      try {
        effects = JSON.parse(String(existing.effects_json || '[]')) as RecordingEffectSegment[];
      } catch {
        effects = [];
      }

      const body = (req.body as { codec?: string; speed?: number; skipSilence?: boolean } | undefined) ?? {};
      const reqCodec = body.codec === 'hevc' ? 'hevc' : 'h264';
      const rawSpeed = Number(body.speed ?? 1);
      const speed = Number.isFinite(rawSpeed) ? Math.max(0.5, Math.min(4, rawSpeed)) : 1;
      const skipSilence = Boolean(body.skipSilence);
      const result = await transcodeToMp4(inputAbs, outAbs, trimStartSec, trimEndSec, keptSegments, reqCodec, {
        speed,
        skipSilence,
        durationMs,
        effects,
      });
      if (!result.ok) {
        res.status(500).json({ error: 'TRANSCODE_FAILED', message: result.error });
        return;
      }
      res.json({
        ok: true,
        downloadUrl: `/api/assets/recordings/${outName}?t=${Date.now()}`,
        filename: `${req.params.id}.mp4`,
        sizeBytes: result.sizeBytes,
        segmentsExported: keptSegments ? keptSegments.length : 1,
        silenceTrimmedSegments: result.silenceTrimmedSegments ?? 0,
        effectsApplied: result.effectsApplied ?? 0,
        speed,
        codec: reqCodec,
      });
    } catch (err) {
      res.status(500).json({ error: 'TRANSCODE_ERROR', message: err instanceof Error ? err.message : 'Export error' });
    }
  });

  // Diagnostics (includes FFmpeg encoders, Linux portals, and storage audit)
  router.get('/diagnostics', async (_req: Request, res: Response) => {
    const integrity = runIntegrityCheck(db);
    const dirs = getDataDirectories(dataDir);
    const countDirBytes = (dir: string): number => {
      if (!fs.existsSync(dir)) return 0;
      let total = 0;
      for (const f of fs.readdirSync(dir)) {
        const st = fs.statSync(path.join(dir, f));
        if (st.isFile()) total += st.size;
      }
      return total;
    };
    const [mediaEncoders, linuxPortals] = await Promise.all([probeMediaEncoders(), detectLinuxCapabilities()]);
    const storageAudit = auditStorage(db, dataDir);
    const capturesCount = (db.prepare('SELECT COUNT(*) AS c FROM captures WHERE is_trashed = 0').get() as { c: number }).c;
    const recordingsCount = (db.prepare('SELECT COUNT(*) AS c FROM recordings WHERE is_trashed = 0').get() as { c: number }).c;
    const clipboardCount = (db.prepare('SELECT COUNT(*) AS c FROM clipboard_items WHERE is_trashed = 0').get() as { c: number }).c;

    res.json({
      runtime: 'Node.js + Express + SQLite WAL/FTS5 + FFmpeg',
      nodeVersion: process.version,
      platform: process.platform,
      sessionType: process.env.XDG_SESSION_TYPE || linuxPortals.sessionType,
      desktopEnvironment: process.env.XDG_CURRENT_DESKTOP || linuxPortals.desktopEnvironment,
      sqliteIntegrity: integrity,
      mediaEncoders,
      linuxPortals,
      storageAudit,
      counts: { captures: capturesCount, recordings: recordingsCount, clipboard: clipboardCount },
      storageBytes: {
        captures: countDirBytes(dirs.captures),
        recordings: countDirBytes(dirs.recordings),
        backups: countDirBytes(dirs.backups),
      },
    });
  });

  router.post('/diagnostics/rebuild-fts', (_req: Request, res: Response) => {
    res.json({ ok: true, indexed: rebuildFtsIndex(db) });
  });

  router.get('/storage/audit', (_req: Request, res: Response) => {
    res.json(auditStorage(db, dataDir));
  });

  router.post('/storage/cleanup', (req: Request, res: Response) => {
    const schema = z.object({
      purgeTrash: z.boolean().default(false),
      removeOrphans: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body ?? {});
    const opts = parsed.success ? parsed.data : { purgeTrash: false, removeOrphans: true };
    const result = cleanupStorage(db, dataDir, opts);
    rebuildFtsIndex(db);
    res.json({ ok: true, ...result, audit: auditStorage(db, dataDir) });
  });

  router.post('/storage/optimize', async (_req: Request, res: Response) => {
    try {
      const summary = await optimizeExistingLibraryStorage(db, dataDir);
      res.json({ ok: true, ...summary, audit: auditStorage(db, dataDir) });
    } catch (err) {
      res.status(500).json({ error: 'OPTIMIZE_FAILED', message: err instanceof Error ? err.message : 'Storage optimization failed.' });
    }
  });

  // Backups: Export, List, Restore
  router.post('/backup/export', (_req: Request, res: Response) => {
    const settings = loadSettings(db);
    const captures = db.prepare('SELECT * FROM captures').all();
    const recordings = db.prepare('SELECT * FROM recordings').all();
    const clipboard = db.prepare('SELECT * FROM clipboard_items WHERE is_sensitive = 0').all();
    const snippets = db.prepare('SELECT * FROM snippets').all();
    const workflows = db.prepare('SELECT * FROM workflow_definitions').all();

    const manifest = {
      app: 'OmniCapture Studio',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      sensitiveClipboardExcluded: true,
      counts: {
        captures: captures.length,
        recordings: recordings.length,
        clipboard: clipboard.length,
        snippets: snippets.length,
        workflows: workflows.length,
      },
      settings,
      captures,
      recordings,
      clipboard,
      snippets,
      workflows,
    };

    const dirs = getDataDirectories(dataDir);
    const fileName = `omnicapture_backup_${Date.now()}.json`;
    const written = atomicWriteFile(path.join(dirs.backups, fileName), JSON.stringify(manifest, null, 2));
    res.json({ ok: true, backupFile: fileName, sizeBytes: written.sizeBytes, checksum: written.checksum, counts: manifest.counts });
  });

  router.get('/backup/list', (_req: Request, res: Response) => {
    const dirs = getDataDirectories(dataDir);
    const files = fs
      .readdirSync(dirs.backups)
      .filter((f) => f.endsWith('.json'))
      .sort((a, b) => b.localeCompare(a))
      .map((name) => {
        const st = fs.statSync(path.join(dirs.backups, name));
        return { fileName: name, sizeBytes: st.size, modifiedAt: st.mtime.toISOString() };
      });
    res.json(files);
  });

  router.post('/backup/restore', (req: Request, res: Response) => {
    const schema = z.object({ fileName: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    try {
      const abs = resolveSafeDataPath(dataDir, path.posix.join('backups', path.basename(parsed.data.fileName)));
      if (!fs.existsSync(abs)) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Backup snapshot not found.' });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(abs, 'utf8')) as Record<string, unknown>;
      if (raw.app !== 'OmniCapture Studio' || !raw.settings) {
        res.status(400).json({ error: 'INVALID_BACKUP', message: 'Backup manifest format is invalid.' });
        return;
      }
      const validSettings = AppSettingsSchema.parse(raw.settings);
      const now = new Date().toISOString();
      db.exec('BEGIN IMMEDIATE;');
      try {
        db.prepare(
          'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
        ).run('app_settings', JSON.stringify(validSettings), now);

        const snippetsArr = Array.isArray(raw.snippets) ? (raw.snippets as Array<Record<string, unknown>>) : [];
        for (const s of snippetsArr) {
          db.prepare(
            'INSERT OR REPLACE INTO snippets (id, title, content, shortcut, category, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          ).run(String(s.id), String(s.title), String(s.content), String(s.shortcut ?? ''), String(s.category ?? 'General'), String(s.tags_json ?? '[]'), String(s.created_at ?? now), String(s.updated_at ?? now));
        }

        const wfArr = Array.isArray(raw.workflows) ? (raw.workflows as Array<Record<string, unknown>>) : [];
        for (const w of wfArr) {
          db.prepare(
            `INSERT OR REPLACE INTO workflow_definitions (
              id, name, description, trigger_mode, enabled, stop_on_error, actions_json,
              conditions_json, target_collection_id, default_tag, last_run_at, run_count, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            String(w.id),
            String(w.name),
            String(w.description ?? ''),
            String(w.trigger_mode ?? 'region'),
            Number(w.enabled ?? 1),
            Number(w.stop_on_error ?? 1),
            String(w.actions_json ?? '[]'),
            String(w.conditions_json ?? '[]'),
            w.target_collection_id ? String(w.target_collection_id) : null,
            String(w.default_tag ?? ''),
            w.last_run_at ? String(w.last_run_at) : null,
            Number(w.run_count ?? 0),
            String(w.created_at ?? now),
          );
        }

        db.exec('COMMIT;');
        invalidateSettingsCache(db);
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      const indexed = rebuildFtsIndex(db);
      res.json({ ok: true, restoredFile: path.basename(parsed.data.fileName), indexed });
    } catch (err) {
      res.status(400).json({ error: 'RESTORE_FAILED', message: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  // Kazam / Kooha parity: expose real PipeWire/PulseAudio monitor & mic devices
  router.get('/audio/devices', async (_req: Request, res: Response) => {
    try {
      res.json(await discoverLinuxAudioDevices());
    } catch (err) {
      res.status(500).json({ error: 'AUDIO_PROBE_FAILED', message: err instanceof Error ? err.message : 'Failed to list audio devices.' });
    }
  });

  // Mux a captured Linux system-audio Ogg/Opus monitor track into a saved WebM recording
  router.post('/recordings/:id/attach-audio', async (req: Request, res: Response) => {
    const schema = z.object({ audioDataUrl: z.string().startsWith('data:audio/') });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const row = db.prepare('SELECT * FROM recordings WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Recording not found.' });
      return;
    }
    try {
      const videoRel = String(row.file_path);
      const videoAbs = resolveSafeDataPath(dataDir, videoRel);
      const parsedAudio = parseBase64DataUrl(parsed.data.audioDataUrl);
      if (!parsedAudio) {
        res.status(400).json({ error: 'INVALID_AUDIO', message: 'Invalid audio data URL.' });
        return;
      }
      const audioBuf = parsedAudio.buffer;
      const tmpAudio = `${videoAbs}.sysaudio.ogg`;
      const tmpOut = `${videoAbs}.muxed.webm`;
      fs.writeFileSync(tmpAudio, audioBuf);
      try {
        const muxRes = await muxAudioIntoVideo(videoAbs, tmpAudio, tmpOut);
        if (!muxRes.ok) {
          res.status(500).json({ error: 'MUX_FAILED', message: muxRes.error });
          return;
        }
        fs.renameSync(tmpOut, videoAbs);
        db.prepare('UPDATE recordings SET file_size_bytes = ?, has_system_audio = 1, updated_at = ? WHERE id = ?').run(
          muxRes.sizeBytes,
          new Date().toISOString(),
          req.params.id,
        );
        onRecordingReadyForOptimize?.(req.params.id, videoRel);
        res.json({ ok: true, sizeBytes: muxRes.sizeBytes });
      } finally {
        try { fs.unlinkSync(tmpAudio); } catch { /* noop */ }
        try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch { /* noop */ }
      }
    } catch (err) {
      res.status(500).json({ error: 'MUX_ERROR', message: err instanceof Error ? err.message : 'Failed to mux audio.' });
    }
  });

  return router;
}
