import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { getDataDirectories } from './storage';

export interface OmniDatabase {
  db: DatabaseSync;
  dbPath: string;
  dataDir: string;
}

export function openDatabase(customDataDir?: string): OmniDatabase {
  const dirs = getDataDirectories(
    customDataDir ?? process.env.OMNICAPTURE_DATA_DIR ?? path.resolve(process.cwd(), 'data'),
  );
  const dbPath = path.join(dirs.root, 'omnicapture.db');
  const db = new DatabaseSync(dbPath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16000;
    PRAGMA mmap_size = 67108864;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);

  runMigrations(db);
  purgeExpiredClipboard(db);
  return { db, dbPath, dataDir: dirs.root };
}

function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const currentRow = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null } | undefined;
  const currentVersion = currentRow?.v ?? 0;

  if (currentVersion < 1) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS captures (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mode TEXT NOT NULL,
        file_path TEXT NOT NULL,
        original_file_path TEXT,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        file_size_bytes INTEGER NOT NULL,
        mime_type TEXT NOT NULL,
        checksum TEXT NOT NULL,
        source_app TEXT NOT NULL DEFAULT 'Desktop Workspace',
        ocr_text TEXT NOT NULL DEFAULT '',
        annotations_json TEXT NOT NULL DEFAULT '[]',
        has_redactions INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        is_trashed INTEGER NOT NULL DEFAULT 0,
        tags_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_captures_created_at ON captures(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_captures_trashed ON captures(is_trashed, is_favorite);

      CREATE TABLE IF NOT EXISTS recordings (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mode TEXT NOT NULL,
        quality TEXT NOT NULL,
        file_path TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        file_size_bytes INTEGER NOT NULL,
        mime_type TEXT NOT NULL,
        has_mic_audio INTEGER NOT NULL DEFAULT 0,
        has_system_audio INTEGER NOT NULL DEFAULT 0,
        has_webcam INTEGER NOT NULL DEFAULT 0,
        trim_start_ms INTEGER NOT NULL DEFAULT 0,
        trim_end_ms INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        is_trashed INTEGER NOT NULL DEFAULT 0,
        tags_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_recordings_created_at ON recordings(created_at DESC);

      CREATE TABLE IF NOT EXISTS clipboard_items (
        id TEXT PRIMARY KEY,
        content_type TEXT NOT NULL,
        text_content TEXT NOT NULL,
        html_content TEXT,
        image_data_url TEXT,
        source_app TEXT NOT NULL DEFAULT 'System Clipboard',
        collection_name TEXT NOT NULL DEFAULT 'General',
        notes TEXT NOT NULL DEFAULT '',
        expires_at TEXT,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        is_sensitive INTEGER NOT NULL DEFAULT 0,
        sensitive_reason TEXT,
        is_trashed INTEGER NOT NULL DEFAULT 0,
        tags_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_clipboard_created_at ON clipboard_items(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_clipboard_pinned ON clipboard_items(is_pinned DESC, created_at DESC);

      CREATE TABLE IF NOT EXISTS snippets (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        shortcut TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'General',
        tags_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#2563EB',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS collection_items (
        collection_id TEXT NOT NULL,
        item_kind TEXT NOT NULL,
        item_id TEXT NOT NULL,
        PRIMARY KEY (collection_id, item_kind, item_id),
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS workflow_definitions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        trigger_mode TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        stop_on_error INTEGER NOT NULL DEFAULT 1,
        actions_json TEXT NOT NULL,
        default_tag TEXT NOT NULL DEFAULT '',
        last_run_at TEXT,
        run_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workflow_runs (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL,
        status TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (workflow_id) REFERENCES workflow_definitions(id) ON DELETE CASCADE
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS library_fts USING fts5(
        item_id UNINDEXED,
        item_kind UNINDEXED,
        title,
        body,
        tags,
        source_app
      );
    `);

    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(1, new Date().toISOString());
  }

  if (currentVersion < 2) {
    const cols = db.prepare('PRAGMA table_info(clipboard_items)').all() as Array<{ name: string }>;
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('notes')) {
      db.exec("ALTER TABLE clipboard_items ADD COLUMN notes TEXT NOT NULL DEFAULT '';");
    }
    if (!names.has('expires_at')) {
      db.exec('ALTER TABLE clipboard_items ADD COLUMN expires_at TEXT;');
    }
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(2, new Date().toISOString());
  }

  if (currentVersion < 3) {
    const recCols = new Set((db.prepare('PRAGMA table_info(recordings)').all() as Array<{ name: string }>).map((c) => c.name));
    if (!recCols.has('cuts_json')) {
      db.exec("ALTER TABLE recordings ADD COLUMN cuts_json TEXT NOT NULL DEFAULT '[]';");
    }
    if (!recCols.has('chapters_json')) {
      db.exec("ALTER TABLE recordings ADD COLUMN chapters_json TEXT NOT NULL DEFAULT '[]';");
    }
    const wfCols = new Set((db.prepare('PRAGMA table_info(workflow_definitions)').all() as Array<{ name: string }>).map((c) => c.name));
    if (!wfCols.has('conditions_json')) {
      db.exec("ALTER TABLE workflow_definitions ADD COLUMN conditions_json TEXT NOT NULL DEFAULT '[]';");
    }
    if (!wfCols.has('target_collection_id')) {
      db.exec('ALTER TABLE workflow_definitions ADD COLUMN target_collection_id TEXT;');
    }
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(3, new Date().toISOString());
  }

  if (currentVersion < 5) {
    db.exec(`
      DROP INDEX IF EXISTS idx_voice_dictations_created_at;
      DROP INDEX IF EXISTS idx_voice_dictations_status;
      DROP TABLE IF EXISTS voice_dictations;
      DROP TABLE IF EXISTS voice_dictionary;
    `);
    db.prepare('INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(4, new Date().toISOString());
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(5, new Date().toISOString());
  }

  if (currentVersion < 6) {
    // Upgrade untouched legacy factory-default shortcuts to conflict-free Ctrl+Alt+* bindings
    const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'app_settings'").get() as { value_json: string } | undefined;
    if (row?.value_json) {
      try {
        const parsed = JSON.parse(row.value_json) as {
          hotkeys?: Record<string, string>;
          recording?: Record<string, string>;
        };
        const hkMap: Array<[string, string, string]> = [
          ['captureRegion', 'Ctrl+Shift+X', 'Ctrl+Alt+X'],
          ['captureFullscreen', 'Ctrl+Shift+F', 'Ctrl+Alt+F'],
          ['captureLastRegion', 'Ctrl+Shift+L', 'Ctrl+Alt+E'],
          ['startRecording', 'Ctrl+Shift+R', 'Ctrl+Alt+R'],
          ['clipboardPopover', 'Ctrl+Shift+V', 'Ctrl+Alt+H'],
          ['quickLauncher', 'Ctrl+Shift+P', 'Ctrl+Alt+P'],
        ];
        const recMap: Array<[string, string, string]> = [
          ['autoZoomKey', 'Alt+Z', 'Ctrl+Alt+Z'],
          ['liveDrawKey', 'Alt+D', 'Ctrl+Alt+Y'],
          ['spotlightKey', 'Alt+S', 'Ctrl+Alt+S'],
          ['chapterMarkerKey', 'Alt+M', 'Ctrl+Alt+M'],
        ];
        let changed = false;
        if (parsed.hotkeys) {
          for (const [k, oldDef, newDef] of hkMap) {
            if (parsed.hotkeys[k] === oldDef) {
              parsed.hotkeys[k] = newDef;
              changed = true;
            }
          }
        }
        if (parsed.recording) {
          for (const [k, oldDef, newDef] of recMap) {
            if (parsed.recording[k] === oldDef) {
              parsed.recording[k] = newDef;
              changed = true;
            }
          }
        }
        if (changed) {
          db.prepare('UPDATE app_settings SET value_json = ?, updated_at = ? WHERE key = ?').run(
            JSON.stringify(parsed),
            new Date().toISOString(),
            'app_settings',
          );
        }
      } catch {
        // Leave malformed custom JSON untouched
      }
    }
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(6, new Date().toISOString());
  }

  if (currentVersion < 7) {
    const recCols = new Set((db.prepare('PRAGMA table_info(recordings)').all() as Array<{ name: string }>).map((c) => c.name));
    if (!recCols.has('effects_json')) {
      db.exec("ALTER TABLE recordings ADD COLUMN effects_json TEXT NOT NULL DEFAULT '[]';");
    }
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(7, new Date().toISOString());
  }

  // Always ensure lightweight performance index exists (idempotent, instant)
  db.exec('CREATE INDEX IF NOT EXISTS idx_clipboard_expires_at ON clipboard_items(expires_at) WHERE expires_at IS NOT NULL;');
}

export function purgeExpiredClipboard(db: DatabaseSync): number {
  const now = new Date().toISOString();
  const expired = db
    .prepare('SELECT id FROM clipboard_items WHERE expires_at IS NOT NULL AND expires_at <= ?')
    .all(now) as Array<{ id: string }>;
  if (expired.length === 0) return 0;
  const delFts = db.prepare('DELETE FROM library_fts WHERE item_id = ? AND item_kind = ?');
  const delRow = db.prepare('DELETE FROM clipboard_items WHERE id = ?');
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const row of expired) {
      delFts.run(row.id, 'clipboard');
      delRow.run(row.id);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  return expired.length;
}

export function upsertFtsEntry(
  db: DatabaseSync,
  entry: { itemId: string; itemKind: 'capture' | 'recording' | 'clipboard' | 'snippet'; title: string; body: string; tags: string[]; sourceApp: string },
): void {
  db.prepare('DELETE FROM library_fts WHERE item_id = ? AND item_kind = ?').run(entry.itemId, entry.itemKind);
  db.prepare('INSERT INTO library_fts (item_id, item_kind, title, body, tags, source_app) VALUES (?, ?, ?, ?, ?, ?)').run(
    entry.itemId,
    entry.itemKind,
    entry.title,
    entry.body,
    entry.tags.join(' '),
    entry.sourceApp,
  );
}

export function deleteFtsEntry(db: DatabaseSync, itemId: string, itemKind: string): void {
  db.prepare('DELETE FROM library_fts WHERE item_id = ? AND item_kind = ?').run(itemId, itemKind);
}

export function rebuildFtsIndex(db: DatabaseSync): number {
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec('DELETE FROM library_fts;');
    const insertFts = db.prepare('INSERT INTO library_fts (item_id, item_kind, title, body, tags, source_app) VALUES (?, ?, ?, ?, ?, ?)');
    let indexed = 0;

  const captures = db.prepare('SELECT id, title, ocr_text, tags_json, source_app FROM captures WHERE is_trashed = 0').all() as Array<{
    id: string;
    title: string;
    ocr_text: string;
    tags_json: string;
    source_app: string;
  }>;
  for (const c of captures) {
    insertFts.run(c.id, 'capture', c.title, c.ocr_text, (JSON.parse(c.tags_json) as string[]).join(' '), c.source_app);
    indexed++;
  }

  const recordings = db.prepare('SELECT id, title, mode, quality, chapters_json, tags_json FROM recordings WHERE is_trashed = 0').all() as Array<{
    id: string;
    title: string;
    mode: string;
    quality: string;
    chapters_json: string;
    tags_json: string;
  }>;
  for (const r of recordings) {
    let chapterText = '';
    try {
      const ch = JSON.parse(r.chapters_json || '[]') as Array<{ title?: string; note?: string }>;
      chapterText = ch.map((c) => `${c.title ?? ''} ${c.note ?? ''}`).join(' ').trim();
    } catch {
      chapterText = '';
    }
    insertFts.run(
      r.id,
      'recording',
      r.title,
      `${r.mode} ${r.quality} ${chapterText}`.trim(),
      (JSON.parse(r.tags_json) as string[]).join(' '),
      'Screen Recorder',
    );
    indexed++;
  }

  const clips = db.prepare('SELECT id, content_type, text_content, notes, tags_json, source_app FROM clipboard_items WHERE is_trashed = 0 AND is_sensitive = 0').all() as Array<{
    id: string;
    content_type: string;
    text_content: string;
    notes: string;
    tags_json: string;
    source_app: string;
  }>;
  for (const clip of clips) {
    insertFts.run(
      clip.id,
      'clipboard',
      `${clip.content_type} entry`,
      `${clip.text_content} ${clip.notes}`.trim(),
      (JSON.parse(clip.tags_json) as string[]).join(' '),
      clip.source_app,
    );
    indexed++;
  }

  const snippets = db.prepare('SELECT id, title, content, tags_json, category FROM snippets').all() as Array<{
    id: string;
    title: string;
    content: string;
    tags_json: string;
    category: string;
  }>;
  for (const s of snippets) {
    insertFts.run(s.id, 'snippet', s.title, s.content, (JSON.parse(s.tags_json) as string[]).join(' '), s.category);
    indexed++;
  }

  db.exec('COMMIT;');
  return indexed;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function runIntegrityCheck(db: DatabaseSync): { ok: boolean; result: string } {
  const row = db.prepare('PRAGMA integrity_check;').get() as { integrity_check: string } | undefined;
  const result = row?.integrity_check ?? 'unknown';
  return { ok: result === 'ok', result };
}
