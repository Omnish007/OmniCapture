import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import {
  CaptureModeSchema,
  ClipboardContentTypeSchema,
  WorkflowActionTypeSchema,
  WorkflowConditionSchema,
  type ClipboardItem,
  type WorkflowDefinition,
} from '../shared/contracts';
import {
  applyClipboardAutoCollection,
  detectSensitiveClipboardContent,
  inferClipboardContentType,
  isDuplicateClipboardEntry,
} from '../shared/domainLogic';
import { deleteFtsEntry, purgeExpiredClipboard, rebuildFtsIndex, upsertFtsEntry } from './db';
import { parseBase64DataUrl } from './storage';
import {
  loadSettings,
  mapClipboardRow,
  mapSnippetRow,
  mapWorkflowRow,
} from './routeMappers';

export function createLibraryRouter(db: DatabaseSync): express.Router {
  const router = express.Router();

  const CLIPBOARD_LIST_COLUMNS = `
    id, content_type, text_content, html_content,
    (image_data_url IS NOT NULL AND length(image_data_url) > 0) AS has_image,
    source_app, collection_name, notes, expires_at,
    is_pinned, is_favorite, is_sensitive, sensitive_reason,
    is_trashed, tags_json, created_at, updated_at
  `;

  // Clipboard Manager
  router.get('/clipboard', (_req: Request, res: Response) => {
    purgeExpiredClipboard(db);
    const rows = db
      .prepare(`SELECT ${CLIPBOARD_LIST_COLUMNS} FROM clipboard_items WHERE is_trashed = 0 ORDER BY is_pinned DESC, created_at DESC LIMIT 300`)
      .all() as Array<Record<string, unknown>>;
    res.json(rows.map(mapClipboardRow));
  });

  router.get('/clipboard/:id/image', (req: Request, res: Response) => {
    const row = db
      .prepare('SELECT image_data_url FROM clipboard_items WHERE id = ?')
      .get(req.params.id) as { image_data_url: string | null } | undefined;
    const raw = row?.image_data_url;
    if (!raw) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Clipboard image not found.' });
      return;
    }
    const parsedImg = parseBase64DataUrl(raw);
    if (!parsedImg || !parsedImg.mimeType.startsWith('image/')) {
      res.status(422).json({ error: 'INVALID_IMAGE', message: 'Clipboard image data is malformed.' });
      return;
    }
    const buf = parsedImg.buffer;
    res.setHeader('Content-Type', parsedImg.mimeType);
    res.setHeader('Content-Length', String(buf.byteLength));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(buf);
  });

  const CreateClipboardSchema = z.object({
    textContent: z.string().default(''),
    htmlContent: z.string().nullable().optional(),
    imageDataUrl: z.string().nullable().optional(),
    contentType: ClipboardContentTypeSchema.optional(),
    sourceApp: z.string().default('System Clipboard'),
    collectionName: z.string().optional(),
    notes: z.string().default(''),
    ttlMinutes: z.number().int().positive().max(10080).optional(),
    tags: z.array(z.string()).default([]),
    forceSave: z.boolean().default(false),
  });

  router.post('/clipboard', (req: Request, res: Response) => {
    const parsed = CreateClipboardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const input = parsed.data;
    const settings = loadSettings(db);
    if (!settings.clipboard.monitoringEnabled && !input.forceSave) {
      res.status(409).json({ error: 'MONITORING_PAUSED', message: 'Clipboard monitoring is currently paused.' });
      return;
    }
    if (settings.clipboard.excludedApps.some((app) => app.toLowerCase() === input.sourceApp.toLowerCase())) {
      res.status(200).json({ skipped: true, reason: 'Excluded application' });
      return;
    }

    const contentType = input.contentType ?? inferClipboardContentType(input.textContent, Boolean(input.imageDataUrl), input.htmlContent);
    const latestRow = db
      .prepare('SELECT content_type, text_content, created_at FROM clipboard_items WHERE is_trashed = 0 ORDER BY created_at DESC LIMIT 1')
      .get() as { content_type: string; text_content: string; created_at: string } | undefined;

    if (
      latestRow && !input.imageDataUrl &&
      isDuplicateClipboardEntry(
        input.textContent,
        contentType,
        { contentType: latestRow.content_type as ClipboardItem['contentType'], textContent: latestRow.text_content, createdAt: latestRow.created_at },
        settings.clipboard.deduplicateWindowMs,
      )
    ) {
      res.status(200).json({ deduplicated: true });
      return;
    }

    const sensitivity = settings.clipboard.detectSensitiveContent
      ? detectSensitiveClipboardContent(input.textContent)
      : { isSensitive: false, reason: null };

    const collectionName = input.collectionName?.trim()
      ? input.collectionName.trim()
      : settings.clipboard.autoOrganizeEnabled
        ? applyClipboardAutoCollection(contentType, 'General')
        : 'General';

    const expiresAt = input.ttlMinutes ? new Date(Date.now() + input.ttlMinutes * 60_000).toISOString() : null;
    const id = `clip-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO clipboard_items (
        id, content_type, text_content, html_content, image_data_url, source_app,
        collection_name, notes, expires_at, is_pinned, is_favorite, is_sensitive, sensitive_reason,
        is_trashed, tags_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 0, ?, ?, ?)
    `).run(
      id, contentType, input.textContent, input.htmlContent ?? null, input.imageDataUrl ?? null,
      input.sourceApp, collectionName, input.notes, expiresAt,
      sensitivity.isSensitive ? 1 : 0, sensitivity.reason, JSON.stringify(input.tags), now, now,
    );

    if (!sensitivity.isSensitive) {
      upsertFtsEntry(db, {
        itemId: id,
        itemKind: 'clipboard',
        title: `${contentType} entry`,
        body: `${input.textContent} ${input.notes}`.trim(),
        tags: input.tags,
        sourceApp: input.sourceApp,
      });
    }
    // Enforce max history limit while preserving pinned and favorite items
    const maxItems = Math.max(20, settings.clipboard.maxItems || 500);
    const totalRow = db.prepare('SELECT COUNT(*) AS cnt FROM clipboard_items WHERE is_trashed = 0').get() as { cnt: number };
    const overflow = Math.max(0, Number(totalRow?.cnt || 0) - maxItems);
    if (overflow > 0) {
      const toPrune = db
        .prepare('SELECT id FROM clipboard_items WHERE is_trashed = 0 AND is_pinned = 0 AND is_favorite = 0 ORDER BY created_at ASC LIMIT ?')
        .all(overflow) as Array<{ id: string }>;
      const delStmt = db.prepare('DELETE FROM clipboard_items WHERE id = ?');
      for (const row of toPrune) {
        delStmt.run(row.id);
        deleteFtsEntry(db, row.id, 'clipboard');
      }
    }

    const created = db.prepare(`SELECT ${CLIPBOARD_LIST_COLUMNS} FROM clipboard_items WHERE id = ?`).get(id) as Record<string, unknown>;
    res.status(201).json(mapClipboardRow(created));
  });

  router.patch('/clipboard/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM clipboard_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Clipboard item not found.' });
      return;
    }
    const patch = req.body as Partial<ClipboardItem>;
    const textContent = patch.textContent ?? String(existing.text_content);
    const collectionName = patch.collectionName ?? String(existing.collection_name);
    const notes = patch.notes ?? String(existing.notes ?? '');
    const isPinned = patch.isPinned ?? Boolean(existing.is_pinned);
    const isFavorite = patch.isFavorite ?? Boolean(existing.is_favorite);
    const tags = patch.tags ?? (JSON.parse(String(existing.tags_json || '[]')) as string[]);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE clipboard_items SET text_content = ?, collection_name = ?, notes = ?, is_pinned = ?, is_favorite = ?, tags_json = ?, updated_at = ?
      WHERE id = ?
    `).run(textContent, collectionName, notes, isPinned ? 1 : 0, isFavorite ? 1 : 0, JSON.stringify(tags), now, id);

    if (!existing.is_sensitive) {
      upsertFtsEntry(db, {
        itemId: id,
        itemKind: 'clipboard',
        title: `${String(existing.content_type)} entry`,
        body: `${textContent} ${notes}`.trim(),
        tags,
        sourceApp: String(existing.source_app),
      });
    }
    const updated = db.prepare(`SELECT ${CLIPBOARD_LIST_COLUMNS} FROM clipboard_items WHERE id = ?`).get(id) as Record<string, unknown>;
    res.json(mapClipboardRow(updated));
  });

  router.delete('/clipboard/:id', (req: Request, res: Response) => {
    db.prepare('DELETE FROM clipboard_items WHERE id = ?').run(req.params.id);
    deleteFtsEntry(db, req.params.id, 'clipboard');
    res.json({ deleted: true });
  });

  router.post('/clipboard/clear', (req: Request, res: Response) => {
    const keepPinned = (req.body as { keepPinned?: boolean })?.keepPinned !== false;
    if (keepPinned) {
      db.prepare('DELETE FROM clipboard_items WHERE is_pinned = 0 AND is_favorite = 0').run();
    } else {
      db.prepare('DELETE FROM clipboard_items').run();
    }
    rebuildFtsIndex(db);
    res.json({ cleared: true });
  });

  // Snippets
  router.get('/snippets', (_req: Request, res: Response) => {
    const rows = db.prepare('SELECT * FROM snippets ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>;
    res.json(rows.map(mapSnippetRow));
  });

  router.post('/snippets', (req: Request, res: Response) => {
    const schema = z.object({
      title: z.string().min(1).max(120),
      content: z.string().min(1),
      shortcut: z.string().default(''),
      category: z.string().default('General'),
      tags: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const id = `snip-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare('INSERT INTO snippets (id, title, content, shortcut, category, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      id, parsed.data.title, parsed.data.content, parsed.data.shortcut, parsed.data.category, JSON.stringify(parsed.data.tags), now, now,
    );
    upsertFtsEntry(db, { itemId: id, itemKind: 'snippet', title: parsed.data.title, body: parsed.data.content, tags: parsed.data.tags, sourceApp: parsed.data.category });
    const created = db.prepare('SELECT * FROM snippets WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapSnippetRow(created));
  });

  router.delete('/snippets/:id', (req: Request, res: Response) => {
    db.prepare('DELETE FROM snippets WHERE id = ?').run(req.params.id);
    deleteFtsEntry(db, req.params.id, 'snippet');
    res.json({ deleted: true });
  });

  // Collections
  router.get('/collections', (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT c.*, (SELECT COUNT(*) FROM collection_items ci WHERE ci.collection_id = c.id) AS item_count FROM collections c ORDER BY c.created_at ASC')
      .all() as Array<Record<string, unknown>>;
    res.json(rows.map((r) => ({ id: String(r.id), name: String(r.name), description: String(r.description), color: String(r.color), itemCount: Number(r.item_count), createdAt: String(r.created_at) })));
  });

  router.post('/collections', (req: Request, res: Response) => {
    const schema = z.object({ name: z.string().min(1).max(80), description: z.string().default(''), color: z.string().default('#2563EB') });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const id = `col-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    try {
      db.prepare('INSERT INTO collections (id, name, description, color, created_at) VALUES (?, ?, ?, ?, ?)').run(id, parsed.data.name, parsed.data.description, parsed.data.color, now);
      res.status(201).json({ id, ...parsed.data, itemCount: 0, createdAt: now });
    } catch {
      res.status(409).json({ error: 'DUPLICATE_NAME', message: 'A collection with that name already exists.' });
    }
  });

  router.post('/collections/:id/items', (req: Request, res: Response) => {
    const schema = z.object({ itemKind: z.enum(['capture', 'recording', 'clipboard']), itemId: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    db.prepare('INSERT OR IGNORE INTO collection_items (collection_id, item_kind, item_id) VALUES (?, ?, ?)').run(req.params.id, parsed.data.itemKind, parsed.data.itemId);
    res.json({ assigned: true });
  });

  // Workflows
  router.get('/workflows', (_req: Request, res: Response) => {
    const rows = db.prepare('SELECT * FROM workflow_definitions ORDER BY created_at ASC').all() as Array<Record<string, unknown>>;
    res.json(rows.map(mapWorkflowRow));
  });

  router.post('/workflows', (req: Request, res: Response) => {
    const schema = z.object({
      name: z.string().min(1).max(100),
      description: z.string().default(''),
      triggerMode: CaptureModeSchema,
      enabled: z.boolean().default(true),
      stopOnError: z.boolean().default(true),
      actions: z.array(WorkflowActionTypeSchema).min(1),
      conditions: z.array(WorkflowConditionSchema).default([]),
      targetCollectionId: z.string().nullable().default(null),
      defaultTag: z.string().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues });
      return;
    }
    const id = `wf-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO workflow_definitions (
        id, name, description, trigger_mode, enabled, stop_on_error, actions_json,
        conditions_json, target_collection_id, default_tag, last_run_at, run_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)
    `).run(
      id,
      parsed.data.name,
      parsed.data.description,
      parsed.data.triggerMode,
      parsed.data.enabled ? 1 : 0,
      parsed.data.stopOnError ? 1 : 0,
      JSON.stringify(parsed.data.actions),
      JSON.stringify(parsed.data.conditions),
      parsed.data.targetCollectionId,
      parsed.data.defaultTag,
      now,
    );
    const created = db.prepare('SELECT * FROM workflow_definitions WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json(mapWorkflowRow(created));
  });

  router.patch('/workflows/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM workflow_definitions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Workflow not found.' });
      return;
    }
    const body = req.body as Partial<WorkflowDefinition>;
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : String(existing.name);
    const description = typeof body.description === 'string' ? body.description : String(existing.description);
    const triggerMode = body.triggerMode ?? String(existing.trigger_mode);
    const defaultTag = typeof body.defaultTag === 'string' ? body.defaultTag : String(existing.default_tag);
    const enabled = body.enabled ?? Boolean(existing.enabled);
    const stopOnError = body.stopOnError ?? Boolean(existing.stop_on_error);
    const actions = body.actions ?? (JSON.parse(String(existing.actions_json)) as WorkflowDefinition['actions']);
    const conditionsJson = Array.isArray(body.conditions) ? JSON.stringify(body.conditions) : String(existing.conditions_json || '[]');
    const targetCollectionId = body.targetCollectionId !== undefined
      ? body.targetCollectionId
      : (existing.target_collection_id ? String(existing.target_collection_id) : null);

    db.prepare(`
      UPDATE workflow_definitions
      SET name = ?, description = ?, trigger_mode = ?, default_tag = ?, enabled = ?, stop_on_error = ?,
          actions_json = ?, conditions_json = ?, target_collection_id = ?
      WHERE id = ?
    `).run(name, description, triggerMode, defaultTag, enabled ? 1 : 0, stopOnError ? 1 : 0, JSON.stringify(actions), conditionsJson, targetCollectionId, id);

    const updated = db.prepare('SELECT * FROM workflow_definitions WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(mapWorkflowRow(updated));
  });

  router.delete('/workflows/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT id FROM workflow_definitions WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Workflow not found.' });
      return;
    }
    db.prepare('DELETE FROM workflow_definitions WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  router.post('/workflows/:id/duplicate', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM workflow_definitions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Workflow not found.' });
      return;
    }
    const newId = `wf-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const copyName = `${String(existing.name)} (Copy)`;
    db.prepare(`
      INSERT INTO workflow_definitions (
        id, name, description, trigger_mode, enabled, stop_on_error, actions_json,
        conditions_json, target_collection_id, default_tag, last_run_at, run_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)
    `).run(
      newId,
      copyName,
      String(existing.description),
      String(existing.trigger_mode),
      Number(existing.enabled),
      Number(existing.stop_on_error),
      String(existing.actions_json),
      String(existing.conditions_json || '[]'),
      existing.target_collection_id ? String(existing.target_collection_id) : null,
      String(existing.default_tag),
      now,
    );
    const created = db.prepare('SELECT * FROM workflow_definitions WHERE id = ?').get(newId) as Record<string, unknown>;
    res.status(201).json(mapWorkflowRow(created));
  });

  router.post('/workflows/:id/run', (req: Request, res: Response) => {
    const id = req.params.id;
    const existing = db.prepare('SELECT * FROM workflow_definitions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Workflow not found.' });
      return;
    }
    const now = new Date().toISOString();
    const actions = JSON.parse(String(existing.actions_json)) as string[];
    const contextTitle = typeof (req.body as { captureTitle?: string })?.captureTitle === 'string'
      ? ` on "${(req.body as { captureTitle: string }).captureTitle}"`
      : '';
    const summary = `Executed ${actions.length} actions (${actions.join(' → ')})${contextTitle}`;
    db.prepare('UPDATE workflow_definitions SET last_run_at = ?, run_count = run_count + 1 WHERE id = ?').run(now, id);
    db.prepare('INSERT INTO workflow_runs (id, workflow_id, status, summary, created_at) VALUES (?, ?, ?, ?, ?)').run(
      `run-${crypto.randomUUID().slice(0, 8)}`, id, 'success', summary, now,
    );
    const updated = db.prepare('SELECT * FROM workflow_definitions WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ workflow: mapWorkflowRow(updated), summary });
  });

  // Unified FTS5 Search
  router.get('/library/search', (req: Request, res: Response) => {
    const query = String(req.query.q || '').trim();
    if (!query) {
      res.json([]);
      return;
    }
    const safeTokens = query.replace(/["'()*]/g, ' ').split(/\s+/).filter(Boolean).map((t) => `"${t}"*`).join(' ');
    if (!safeTokens) {
      res.json([]);
      return;
    }
    try {
      const rows = db
        .prepare("SELECT item_id, item_kind, title, snippet(library_fts, 3, '[', ']', '...', 12) AS excerpt, tags, source_app FROM library_fts WHERE library_fts MATCH ? ORDER BY rank LIMIT 60")
        .all(safeTokens) as Array<Record<string, unknown>>;
      res.json(rows.map((r) => ({ itemId: String(r.item_id), itemKind: String(r.item_kind), title: String(r.title), excerpt: String(r.excerpt), tags: String(r.tags || '').split(/\s+/).filter(Boolean), sourceApp: String(r.source_app) })));
    } catch {
      res.json([]);
    }
  });

  return router;
}
