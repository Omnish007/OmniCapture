import type {
  AppSettings,
  CaptureItem,
  ClipboardItem,
  CollectionItem,
  RecordingItem,
  SnippetItem,
  WorkflowDefinition,
  WorkflowRun,
} from '../shared/contracts';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { message?: string; error?: string }).message || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export interface SearchHit {
  itemId: string;
  itemKind: 'capture' | 'recording' | 'clipboard' | 'snippet';
  title: string;
  excerpt: string;
  tags: string[];
  sourceApp: string;
}

export interface StorageAuditReport {
  freeBytes: number;
  orphanFiles: string[];
  missingFiles: string[];
  tempFiles: string[];
  trashedCaptures: number;
  trashedRecordings: number;
}

export interface DiagnosticsReport {
  runtime: string;
  nodeVersion: string;
  platform: string;
  sessionType: string;
  desktopEnvironment: string;
  sqliteIntegrity: { ok: boolean; result: string };
  mediaEncoders?: {
    ffmpegAvailable: boolean;
    ffmpegPath: string;
    encoders: string[];
    hardwareEncoders: string[];
  };
  linuxPortals?: {
    sessionType: string;
    desktopEnvironment: string;
    appIndicatorLikely: boolean;
    globalShortcutsSupported: boolean;
    screenshotPortalLikely: boolean;
    screenCastPortalLikely: boolean;
    pipewireAvailable: boolean;
  };
  storageAudit?: StorageAuditReport;
  counts: { captures: number; recordings: number; clipboard: number };
  storageBytes: { captures: number; recordings: number; backups: number };
}

export interface BackupEntry {
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
}

export const api = {
  getSettings: () => request<AppSettings>('/api/settings'),
  saveSettings: (settings: AppSettings) =>
    request<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(settings) }),
  resetSettings: () => request<AppSettings>('/api/settings/reset', { method: 'POST' }),

  listCaptures: (trashed = false) => request<CaptureItem[]>(`/api/captures?trashed=${trashed}`),
  createCapture: (payload: {
    title: string;
    mode: CaptureItem['mode'];
    dataUrl: string;
    originalDataUrl?: string;
    width: number;
    height: number;
    sourceApp?: string;
    ocrText?: string;
    annotations?: unknown[];
    hasRedactions?: boolean;
    tags?: string[];
  }) => request<CaptureItem>('/api/captures', { method: 'POST', body: JSON.stringify(payload) }),
  updateCapture: (id: string, patch: Record<string, unknown>) =>
    request<CaptureItem>(`/api/captures/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteCapture: (id: string, permanent = false) =>
    request<{ deleted: boolean }>(`/api/captures/${id}?permanent=${permanent}`, { method: 'DELETE' }),
  batchCaptures: (payload: { ids: string[]; action: 'trash' | 'restore' | 'tag' | 'collection'; tag?: string; collectionId?: string }) =>
    request<{ ok: boolean; updatedCount: number }>('/api/captures/batch', { method: 'POST', body: JSON.stringify(payload) }),

  listRecordings: (trashed = false) => request<RecordingItem[]>(`/api/recordings?trashed=${trashed}`),
  createRecording: (payload: {
    title: string;
    mode: RecordingItem['mode'];
    quality: RecordingItem['quality'];
    dataUrl: string;
    width: number;
    height: number;
    durationMs: number;
    hasMicAudio: boolean;
    hasSystemAudio: boolean;
    hasWebcam: boolean;
    cuts?: RecordingItem['cuts'];
    chapters?: RecordingItem['chapters'];
    tags?: string[];
    deferOptimize?: boolean;
  }) => request<RecordingItem>('/api/recordings', { method: 'POST', body: JSON.stringify(payload) }),
  uploadRecordingBlob: async (
    blob: Blob,
    meta: {
      title: string;
      mode: RecordingItem['mode'];
      quality: RecordingItem['quality'];
      width: number;
      height: number;
      durationMs: number;
      hasMicAudio: boolean;
      hasSystemAudio: boolean;
      hasWebcam: boolean;
      cuts?: RecordingItem['cuts'];
      chapters?: RecordingItem['chapters'];
      tags?: string[];
      deferOptimize?: boolean;
    },
  ): Promise<RecordingItem> => {
    const res = await fetch('/api/recordings/upload', {
      method: 'POST',
      headers: {
        'Content-Type': blob.type || 'video/webm',
        'X-Recording-Meta': encodeURIComponent(JSON.stringify(meta)),
      },
      body: blob,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { message?: string; error?: string }).message || `Upload failed (${res.status})`);
    }
    return res.json() as Promise<RecordingItem>;
  },
  updateRecording: (id: string, patch: Partial<RecordingItem>) =>
    request<RecordingItem>(`/api/recordings/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteRecording: (id: string, permanent = false) =>
    request<{ deleted: boolean }>(`/api/recordings/${id}?permanent=${permanent}`, { method: 'DELETE' }),
  exportRecordingMp4: (
    id: string,
    codec: 'h264' | 'hevc' = 'h264',
    options?: { speed?: number; skipSilence?: boolean },
  ) =>
    request<{
      ok: boolean;
      downloadUrl: string;
      filename: string;
      sizeBytes: number;
      segmentsExported?: number;
      silenceTrimmedSegments?: number;
      effectsApplied?: number;
      speed?: number;
      codec?: string;
    }>(
      `/api/recordings/${id}/export-mp4`,
      { method: 'POST', body: JSON.stringify({ codec, speed: options?.speed ?? 1, skipSilence: Boolean(options?.skipSilence) }) },
    ),
  extractOcr: (payload: { dataUrl?: string; filePath?: string; captureId?: string }) =>
    request<{
      text: string;
      confidence: number;
      wordsCount: number;
      durationMs: number;
      engine: string;
      invertedDarkBg: boolean;
    }>('/api/ocr/extract', { method: 'POST', body: JSON.stringify(payload) }),

  listClipboard: () => request<ClipboardItem[]>('/api/clipboard'),
  addClipboardItem: (payload: {
    textContent: string;
    htmlContent?: string | null;
    imageDataUrl?: string | null;
    contentType?: ClipboardItem['contentType'];
    sourceApp?: string;
    collectionName?: string;
    notes?: string;
    ttlMinutes?: number;
    tags?: string[];
    forceSave?: boolean;
  }) => request<ClipboardItem & { skipped?: boolean; deduplicated?: boolean }>('/api/clipboard', { method: 'POST', body: JSON.stringify(payload) }),
  updateClipboardItem: (id: string, patch: Partial<ClipboardItem>) =>
    request<ClipboardItem>(`/api/clipboard/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteClipboardItem: (id: string) => request<{ deleted: boolean }>(`/api/clipboard/${id}`, { method: 'DELETE' }),
  clearClipboard: (keepPinned = true) =>
    request<{ cleared: boolean }>('/api/clipboard/clear', { method: 'POST', body: JSON.stringify({ keepPinned }) }),
  mergeClipboard: (ids: string[], separator = '\n') =>
    request<ClipboardItem>('/api/clipboard/merge', { method: 'POST', body: JSON.stringify({ ids, separator }) }),
  importClipboard: (items: Array<{ textContent: string; sourceApp?: string; collectionName?: string; notes?: string; tags?: string[] }>) =>
    request<{ ok: boolean; imported: number }>('/api/clipboard/import', { method: 'POST', body: JSON.stringify({ items }) }),

  listSnippets: () => request<SnippetItem[]>('/api/snippets'),
  createSnippet: (payload: { title: string; content: string; shortcut?: string; category?: string; tags?: string[] }) =>
    request<SnippetItem>('/api/snippets', { method: 'POST', body: JSON.stringify(payload) }),
  deleteSnippet: (id: string) => request<{ deleted: boolean }>(`/api/snippets/${id}`, { method: 'DELETE' }),

  listCollections: () => request<CollectionItem[]>('/api/collections'),
  createCollection: (payload: { name: string; description?: string; color?: string }) =>
    request<CollectionItem>('/api/collections', { method: 'POST', body: JSON.stringify(payload) }),
  assignCollectionItem: (collectionId: string, itemKind: 'capture' | 'recording' | 'clipboard', itemId: string) =>
    request<{ assigned: boolean }>(`/api/collections/${collectionId}/items`, { method: 'POST', body: JSON.stringify({ itemKind, itemId }) }),

  listWorkflows: () => request<WorkflowDefinition[]>('/api/workflows'),
  listWorkflowRuns: () => request<WorkflowRun[]>('/api/workflows/runs'),
  createWorkflow: (payload: Omit<WorkflowDefinition, 'id' | 'lastRunAt' | 'runCount' | 'createdAt'>) =>
    request<WorkflowDefinition>('/api/workflows', { method: 'POST', body: JSON.stringify(payload) }),
  updateWorkflow: (id: string, patch: Partial<WorkflowDefinition>) =>
    request<WorkflowDefinition>(`/api/workflows/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteWorkflow: (id: string) =>
    request<{ deleted: boolean }>(`/api/workflows/${id}`, { method: 'DELETE' }),
  duplicateWorkflow: (id: string) =>
    request<WorkflowDefinition>(`/api/workflows/${id}/duplicate`, { method: 'POST' }),
  runWorkflow: (id: string, captureTitle?: string) =>
    request<{ workflow: WorkflowDefinition; summary: string }>(`/api/workflows/${id}/run`, {
      method: 'POST',
      body: JSON.stringify({ captureTitle }),
    }),

  searchLibrary: (q: string) => request<SearchHit[]>(`/api/library/search?q=${encodeURIComponent(q)}`),
  getDiagnostics: () => request<DiagnosticsReport>('/api/diagnostics'),
  rebuildFts: () => request<{ ok: boolean; indexed: number }>('/api/diagnostics/rebuild-fts', { method: 'POST' }),
  getStorageAudit: () => request<StorageAuditReport>('/api/storage/audit'),
  cleanupStorage: (opts: { purgeTrash?: boolean; removeOrphans?: boolean }) =>
    request<{ ok: boolean; removedFiles: number; purgedRows: number; audit: StorageAuditReport }>('/api/storage/cleanup', {
      method: 'POST',
      body: JSON.stringify(opts),
    }),
  optimizeStorage: () =>
    request<{
      ok: boolean;
      savedBytes: number;
      optimizedCaptures: number;
      optimizedRecordings: number;
      deduplicatedOriginals: number;
      audit: StorageAuditReport;
    }>('/api/storage/optimize', { method: 'POST' }),
  exportBackup: () =>
    request<{ ok: boolean; backupFile: string; sizeBytes: number; checksum: string }>('/api/backup/export', { method: 'POST' }),
  listBackups: () => request<BackupEntry[]>('/api/backup/list'),
  restoreBackup: (fileName: string) =>
    request<{ ok: boolean; restoredFile: string; indexed: number }>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify({ fileName }),
    }),
  getLinuxAudioDevices: () =>
    request<{
      sinks: Array<{ id: number; name: string; description: string; kind: 'sink' | 'source'; monitorSource?: string }>;
      sources: Array<{ id: number; name: string; description: string; kind: 'sink' | 'source' }>;
      defaultSinkMonitor: string | null;
      defaultSource: string | null;
      systemAudioAvailable: boolean;
    }>('/api/audio/devices'),
  attachRecordingAudio: (recordingId: string, audioDataUrl: string) =>
    request<{ ok: boolean; sizeBytes: number }>(`/api/recordings/${recordingId}/attach-audio`, {
      method: 'POST',
      body: JSON.stringify({ audioDataUrl }),
    }),
};
