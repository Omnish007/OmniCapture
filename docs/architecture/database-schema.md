# SQLite Schema & Asset Lifecycle

## Pragmas & Guarantees
- `PRAGMA journal_mode = WAL;`
- `PRAGMA foreign_keys = ON;`
- `PRAGMA busy_timeout = 5000;`
- Versioned migrations tracked in `schema_migrations` (`v1`, `v2`).

## Tables
- `app_settings`: JSON-serialized Zod-validated settings keyed by `'app_settings'`.
- `captures`: Image metadata, relative `file_path`, optional `original_file_path`, `checksum` (SHA-256), `ocr_text`, `annotations_json`, `has_redactions`, `is_favorite`, `is_trashed`, `tags_json`.
- `recordings`: Video metadata, `mode`, `quality`, `duration_ms`, `trim_start_ms`, `trim_end_ms`, `has_mic_audio`, `has_system_audio`, `has_webcam`.
- `clipboard_items`: MIME-typed entries (`text`, `html`, `code`, `link`, `color`, `image`, `file`), `notes`, `expires_at`, `is_pinned`, `is_sensitive`.
- `snippets`, `collections`, `collection_items`, `workflow_definitions`, `workflow_runs`.
- `library_fts`: FTS5 virtual table indexing `title`, `body`, `tags`, and `source_app` (sensitive clipboard entries excluded).

## Asset Lifecycle
`temporary (.tmp)` -> `atomic rename` -> `finalized (SHA-256)` -> `indexed (FTS5)` -> `edited/derived` -> `trashed` -> `permanently erased`.
