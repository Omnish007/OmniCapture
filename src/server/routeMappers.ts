import type { DatabaseSync } from 'node:sqlite';
import {
  AppSettingsSchema,
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type CaptureItem,
  type ClipboardItem,
  type RecordingItem,
  type SnippetItem,
  type WorkflowDefinition,
  type WorkflowRun,
} from '../shared/contracts';
import { DEFAULT_RECORDING_SHORTCUTS, normalizeLegacyRecordingKey } from '../shared/shortcuts';

const settingsCache = new WeakMap<DatabaseSync, { value: AppSettings; cachedAt: number }>();
const SETTINGS_CACHE_TTL_MS = 30_000;

export function invalidateSettingsCache(db: DatabaseSync): void {
  settingsCache.delete(db);
}

export function mapCaptureRow(row: Record<string, unknown>): CaptureItem {
  return {
    id: String(row.id),
    title: String(row.title),
    mode: row.mode as CaptureItem['mode'],
    filePath: String(row.file_path),
    originalFilePath: row.original_file_path ? String(row.original_file_path) : null,
    width: Number(row.width),
    height: Number(row.height),
    fileSizeBytes: Number(row.file_size_bytes),
    mimeType: String(row.mime_type),
    checksum: String(row.checksum),
    sourceApp: String(row.source_app),
    ocrText: String(row.ocr_text),
    annotationsJson: String(row.annotations_json),
    hasRedactions: Boolean(row.has_redactions),
    isFavorite: Boolean(row.is_favorite),
    isTrashed: Boolean(row.is_trashed),
    tags: JSON.parse(String(row.tags_json || '[]')) as string[],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapRecordingRow(row: Record<string, unknown>): RecordingItem {
  return {
    id: String(row.id),
    title: String(row.title),
    mode: row.mode as RecordingItem['mode'],
    quality: row.quality as RecordingItem['quality'],
    filePath: String(row.file_path),
    width: Number(row.width),
    height: Number(row.height),
    durationMs: Number(row.duration_ms),
    fileSizeBytes: Number(row.file_size_bytes),
    mimeType: String(row.mime_type),
    hasMicAudio: Boolean(row.has_mic_audio),
    hasSystemAudio: Boolean(row.has_system_audio),
    hasWebcam: Boolean(row.has_webcam),
    trimStartMs: Number(row.trim_start_ms),
    trimEndMs: Number(row.trim_end_ms),
    cuts: JSON.parse(String(row.cuts_json || '[]')) as RecordingItem['cuts'],
    chapters: JSON.parse(String(row.chapters_json || '[]')) as RecordingItem['chapters'],
    effects: JSON.parse(String(row.effects_json || '[]')) as RecordingItem['effects'],
    isFavorite: Boolean(row.is_favorite),
    isTrashed: Boolean(row.is_trashed),
    tags: JSON.parse(String(row.tags_json || '[]')) as string[],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapClipboardRow(row: Record<string, unknown>): ClipboardItem {
  const id = String(row.id);
  const updatedAt = String(row.updated_at);
  const rawImage = row.image_data_url ? String(row.image_data_url) : null;
  const hasImage = Boolean(row.has_image) || Boolean(rawImage);
  const imageDataUrl = hasImage
    ? rawImage && (rawImage.startsWith('/api/') || rawImage.startsWith('http://') || rawImage.startsWith('https://'))
      ? rawImage
      : `/api/clipboard/${encodeURIComponent(id)}/image?v=${encodeURIComponent(updatedAt)}`
    : null;

  return {
    id,
    contentType: row.content_type as ClipboardItem['contentType'],
    textContent: String(row.text_content),
    htmlContent: row.html_content ? String(row.html_content) : null,
    imageDataUrl,
    sourceApp: String(row.source_app),
    collectionName: String(row.collection_name),
    notes: String(row.notes ?? ''),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    isPinned: Boolean(row.is_pinned),
    isFavorite: Boolean(row.is_favorite),
    isSensitive: Boolean(row.is_sensitive),
    sensitiveReason: row.sensitive_reason ? String(row.sensitive_reason) : null,
    isTrashed: Boolean(row.is_trashed),
    tags: JSON.parse(String(row.tags_json || '[]')) as string[],
    createdAt: String(row.created_at),
    updatedAt,
  };
}

export function mapSnippetRow(row: Record<string, unknown>): SnippetItem {
  return {
    id: String(row.id),
    title: String(row.title),
    content: String(row.content),
    shortcut: String(row.shortcut),
    category: String(row.category),
    tags: JSON.parse(String(row.tags_json || '[]')) as string[],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapWorkflowRow(row: Record<string, unknown>): WorkflowDefinition {
  return {
    id: String(row.id),
    name: String(row.name),
    description: String(row.description),
    triggerMode: row.trigger_mode as WorkflowDefinition['triggerMode'],
    enabled: Boolean(row.enabled),
    stopOnError: Boolean(row.stop_on_error),
    actions: JSON.parse(String(row.actions_json || '[]')) as WorkflowDefinition['actions'],
    conditions: JSON.parse(String(row.conditions_json || '[]')) as WorkflowDefinition['conditions'],
    targetCollectionId: row.target_collection_id ? String(row.target_collection_id) : null,
    defaultTag: String(row.default_tag),
    lastRunAt: row.last_run_at ? String(row.last_run_at) : null,
    runCount: Number(row.run_count),
    createdAt: String(row.created_at),
  };
}

export function mapWorkflowRunRow(row: Record<string, unknown>): WorkflowRun {
  return {
    id: String(row.id),
    workflowId: String(row.workflow_id),
    workflowName: row.workflow_name ? String(row.workflow_name) : undefined,
    status: row.status as WorkflowRun['status'],
    summary: String(row.summary),
    createdAt: String(row.created_at),
  };
}

export function loadSettings(db: DatabaseSync): AppSettings {
  const cached = settingsCache.get(db);
  if (cached && Date.now() - cached.cachedAt < SETTINGS_CACHE_TTL_MS) {
    return cached.value;
  }

  const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('app_settings') as
    | { value_json: string }
    | undefined;
  if (!row) {
    settingsCache.set(db, { value: DEFAULT_APP_SETTINGS, cachedAt: Date.now() });
    return DEFAULT_APP_SETTINGS;
  }
  try {
    const raw = JSON.parse(row.value_json) as Record<string, unknown>;
    const rawRec = (raw.recording ?? {}) as Record<string, unknown>;
    const parsed = AppSettingsSchema.parse({
      ...raw,
      recording: {
        spotlightKey: DEFAULT_RECORDING_SHORTCUTS.spotlight,
        ...rawRec,
      },
    });
    const normalizedLiveDraw = normalizeLegacyRecordingKey(
      parsed.recording.liveDrawKey,
      DEFAULT_RECORDING_SHORTCUTS.liveDraw,
    );
    const spotlightKey =
      parsed.recording.spotlightKey &&
      parsed.recording.spotlightKey.trim().toLowerCase() !== normalizedLiveDraw.trim().toLowerCase()
        ? parsed.recording.spotlightKey
        : DEFAULT_RECORDING_SHORTCUTS.spotlight;

    const result: AppSettings = {
      ...parsed,
      recording: {
        ...parsed.recording,
        autoZoomKey: normalizeLegacyRecordingKey(parsed.recording.autoZoomKey, DEFAULT_RECORDING_SHORTCUTS.autoZoom),
        liveDrawKey: normalizedLiveDraw,
        spotlightKey,
        chapterMarkerKey: normalizeLegacyRecordingKey(parsed.recording.chapterMarkerKey, DEFAULT_RECORDING_SHORTCUTS.chapterMarker),
      },
    };
    settingsCache.set(db, { value: result, cachedAt: Date.now() });
    return result;
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}
