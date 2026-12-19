import { z } from 'zod';

export const CaptureModeSchema = z.enum([
  'region',
  'window',
  'monitor',
  'fullscreen',
  'delayed',
  'last_region',
]);
export type CaptureMode = z.infer<typeof CaptureModeSchema>;

export const AspectPresetSchema = z.enum(['free', '16:9', '4:3', '1:1', '800x600']);
export type AspectPreset = z.infer<typeof AspectPresetSchema>;

export const PrivacyToolTypeSchema = z.enum(['blur', 'pixelate', 'redact']);
export type PrivacyToolType = z.infer<typeof PrivacyToolTypeSchema>;

export const MaskShapeSchema = z.enum(['rect', 'brush']);
export type MaskShape = z.infer<typeof MaskShapeSchema>;

export const RectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().nonnegative(),
  height: z.number().finite().nonnegative(),
});
export type Rect = z.infer<typeof RectSchema>;

export const PointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export type Point = z.infer<typeof PointSchema>;

export const PrivacyMaskSchema = z.object({
  id: z.string().min(1),
  type: PrivacyToolTypeSchema,
  shape: MaskShapeSchema,
  rect: RectSchema,
  points: z.array(PointSchema).optional(),
  brushSize: z.number().min(6).max(96).default(24),
  blurRadius: z.number().min(2).max(40).default(14),
  pixelSize: z.number().min(4).max(48).default(16),
  feather: z.number().min(0).max(12).default(0),
  fillColor: z.string().default('#09090B'),
  opacity: z.number().min(0.1).max(1).default(1),
});
export type PrivacyMask = z.infer<typeof PrivacyMaskSchema>;

export const AnnotationTypeSchema = z.enum([
  'arrow',
  'double_arrow',
  'line',
  'rect',
  'rounded_rect',
  'ellipse',
  'pen',
  'highlighter',
  'text',
  'step',
  'callout',
  'spotlight',
  'magnifier',
  'blur',
  'pixelate',
  'redact',
]);
export type AnnotationType = z.infer<typeof AnnotationTypeSchema>;

export const AnnotationObjectSchema = z.object({
  id: z.string().min(1),
  type: AnnotationTypeSchema,
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().default(0),
  height: z.number().finite().default(0),
  x2: z.number().finite().optional(),
  y2: z.number().finite().optional(),
  points: z.array(PointSchema).optional(),
  color: z.string().default('#2563EB'),
  fillColor: z.string().optional(),
  strokeWidth: z.number().min(1).max(48).default(3),
  opacity: z.number().min(0.1).max(1).default(1),
  text: z.string().optional(),
  fontSize: z.number().min(10).max(72).default(16),
  stepNumber: z.number().int().positive().optional(),
  blurRadius: z.number().min(2).max(40).default(14),
  pixelSize: z.number().min(4).max(48).default(16),
  cornerRadius: z.number().min(0).max(48).default(8),
  zoomFactor: z.number().min(1.5).max(4).optional(),
});
export type AnnotationObject = z.infer<typeof AnnotationObjectSchema>;

export const ExportConfigSchema = z.object({
  format: z.enum(['png', 'jpeg', 'webp', 'pdf']).default('png'),
  quality: z.number().min(0.1).max(1).default(0.92),
  padding: z.number().min(0).max(120).default(0),
  background: z.string().default('transparent'),
  roundedCorners: z.number().min(0).max(32).default(0),
  shadow: z.boolean().default(false),
  watermarkText: z.string().default(''),
  scaleMultiplier: z.number().min(1).max(2).default(1),
});
export type ExportConfig = z.infer<typeof ExportConfigSchema>;

export const CaptureItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  mode: CaptureModeSchema,
  filePath: z.string(),
  originalFilePath: z.string().nullable(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fileSizeBytes: z.number().int().nonnegative(),
  mimeType: z.string(),
  checksum: z.string(),
  sourceApp: z.string().default('Desktop Workspace'),
  ocrText: z.string().default(''),
  annotationsJson: z.string().default('[]'),
  hasRedactions: z.boolean().default(false),
  isFavorite: z.boolean().default(false),
  isTrashed: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CaptureItem = z.infer<typeof CaptureItemSchema>;

export const RecordingModeSchema = z.enum(['screen', 'window', 'region', 'camera', 'screen_camera', 'audio_only']);
export type RecordingMode = z.infer<typeof RecordingModeSchema>;

export const RecordingQualitySchema = z.enum(['draft', 'balanced', 'high']);
export type RecordingQuality = z.infer<typeof RecordingQualitySchema>;

export const RecordingCutSegmentSchema = z.object({
  id: z.string().min(1),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
});
export type RecordingCutSegment = z.infer<typeof RecordingCutSegmentSchema>;

export const RecordingChapterSchema = z.object({
  id: z.string().min(1),
  timeMs: z.number().int().nonnegative(),
  title: z.string().min(1).max(120),
  note: z.string().default(''),
});
export type RecordingChapter = z.infer<typeof RecordingChapterSchema>;

export const RecordingEffectSegmentSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['zoom', 'spotlight']),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  nx: z.number().min(0).max(1).default(0.5),
  ny: z.number().min(0).max(1).default(0.5),
  scale: z.number().min(1.15).max(2.6).default(1.7),
  radius: z.number().min(0.08).max(0.45).default(0.2),
});
export type RecordingEffectSegment = z.infer<typeof RecordingEffectSegmentSchema>;

export const RecordingItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  mode: RecordingModeSchema,
  quality: RecordingQualitySchema,
  filePath: z.string(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  fileSizeBytes: z.number().int().nonnegative(),
  mimeType: z.string(),
  hasMicAudio: z.boolean().default(false),
  hasSystemAudio: z.boolean().default(false),
  hasWebcam: z.boolean().default(false),
  trimStartMs: z.number().int().nonnegative().default(0),
  trimEndMs: z.number().int().nonnegative().default(0),
  cuts: z.array(RecordingCutSegmentSchema).default([]),
  chapters: z.array(RecordingChapterSchema).default([]),
  effects: z.array(RecordingEffectSegmentSchema).default([]),
  isFavorite: z.boolean().default(false),
  isTrashed: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RecordingItem = z.infer<typeof RecordingItemSchema>;

export const ClipboardContentTypeSchema = z.enum(['text', 'html', 'code', 'link', 'color', 'image', 'file']);
export type ClipboardContentType = z.infer<typeof ClipboardContentTypeSchema>;

export const ClipboardItemSchema = z.object({
  id: z.string(),
  contentType: ClipboardContentTypeSchema,
  textContent: z.string(),
  htmlContent: z.string().nullable().default(null),
  imageDataUrl: z.string().nullable().default(null),
  sourceApp: z.string().default('System Clipboard'),
  collectionName: z.string().default('General'),
  notes: z.string().default(''),
  expiresAt: z.string().nullable().default(null),
  isPinned: z.boolean().default(false),
  isFavorite: z.boolean().default(false),
  isSensitive: z.boolean().default(false),
  sensitiveReason: z.string().nullable().default(null),
  isTrashed: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ClipboardItem = z.infer<typeof ClipboardItemSchema>;

export const SnippetItemSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  content: z.string().min(1),
  shortcut: z.string().default(''),
  category: z.string().default('General'),
  tags: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SnippetItem = z.infer<typeof SnippetItemSchema>;

export const CollectionItemSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  description: z.string().default(''),
  color: z.string().default('#2563EB'),
  itemCount: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
});
export type CollectionItem = z.infer<typeof CollectionItemSchema>;

export const WorkflowActionTypeSchema = z.enum([
  'copy_clipboard',
  'save_library',
  'open_editor',
  'run_ocr',
  'pin_floating',
  'auto_tag',
  'route_collection',
]);
export type WorkflowActionType = z.infer<typeof WorkflowActionTypeSchema>;

export const WorkflowConditionSchema = z.object({
  id: z.string().min(1),
  field: z.enum(['mode', 'sourceApp', 'ocrText', 'width']),
  operator: z.enum(['equals', 'contains', 'gte']),
  value: z.string(),
});
export type WorkflowCondition = z.infer<typeof WorkflowConditionSchema>;

export const WorkflowDefinitionSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  description: z.string().default(''),
  triggerMode: CaptureModeSchema,
  enabled: z.boolean().default(true),
  stopOnError: z.boolean().default(true),
  actions: z.array(WorkflowActionTypeSchema).min(1),
  conditions: z.array(WorkflowConditionSchema).default([]),
  targetCollectionId: z.string().nullable().default(null),
  defaultTag: z.string().default(''),
  lastRunAt: z.string().nullable().default(null),
  runCount: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
});
export type WorkflowDefinition = z.infer<typeof WorkflowDefinitionSchema>;

export const WorkflowRunSchema = z.object({
  id: z.string(),
  workflowId: z.string(),
  workflowName: z.string().optional(),
  status: z.enum(['success', 'partial', 'failed']),
  summary: z.string(),
  createdAt: z.string(),
});
export type WorkflowRun = z.infer<typeof WorkflowRunSchema>;

export const AppSettingsSchema = z.object({
  general: z.object({
    theme: z.enum(['system', 'light', 'dark']).default('light'),
    launchAtLogin: z.boolean().default(false),
    startMinimized: z.boolean().default(false),
    showTrayIcon: z.boolean().default(true),
    closeToTray: z.boolean().default(true),
    defaultLandingPage: z.enum(['overview', 'captures', 'recordings', 'clipboard', 'workflows']).default('overview'),
    confirmQuitWhileRecording: z.boolean().default(true),
    reduceMotion: z.boolean().default(false),
    checkUpdates: z.boolean().default(false),
  }),
  capture: z.object({
    defaultMode: CaptureModeSchema.default('region'),
    aspectPreset: AspectPresetSchema.default('free'),
    delaySeconds: z.number().int().min(0).max(15).default(0),
    rememberLastRegion: z.boolean().default(true),
    includeCursor: z.boolean().default(false),
    outputFormat: z.enum(['png', 'jpeg', 'webp']).default('png'),
    quality: z.number().min(0.5).max(1).default(0.95),
    filenameTemplate: z.string().default('OmniCapture_{date}_{time}_{mode}'),
    copyAfterCapture: z.boolean().default(true),
    openEditorAfterCapture: z.boolean().default(false),
    autoSaveAfterCapture: z.boolean().default(true),
    overlayScrimOpacity: z.number().min(0.2).max(0.85).default(0.55),
    showMagnifier: z.boolean().default(true),
    showCoordinates: z.boolean().default(true),
    snapToWindows: z.boolean().default(true),
    thumbnailOverlayEnabled: z.boolean().default(true),
    thumbnailOverlaySeconds: z.number().int().min(2).max(20).default(6),
    lastRegion: RectSchema.nullable().default(null),
  }),
  editor: z.object({
    defaultTool: z.enum(['select', 'arrow', 'rect', 'text', 'step', 'blur', 'pixelate', 'redact']).default('arrow'),
    defaultColor: z.string().default('#2563EB'),
    defaultStrokeWidth: z.number().min(1).max(24).default(3),
    defaultFontSize: z.number().min(12).max(48).default(16),
    preserveOriginal: z.boolean().default(true),
    undoHistoryDepth: z.number().int().min(10).max(200).default(50),
    overlayPrivacyToolsVisible: z.object({
      blur: z.boolean().default(true),
      pixelate: z.boolean().default(true),
      redact: z.boolean().default(true),
    }),
    defaultPrivacyTool: PrivacyToolTypeSchema.default('blur'),
    keepPrivacyToolActive: z.boolean().default(true),
    persistMaskSettings: z.boolean().default(true),
    blurRadius: z.number().min(4).max(36).default(14),
    blurFeather: z.number().min(0).max(12).default(2),
    pixelSize: z.number().min(6).max(40).default(16),
    brushDiameter: z.number().min(10).max(72).default(24),
    maskShape: MaskShapeSchema.default('rect'),
    redactFillColor: z.string().default('#09090B'),
    floatingPinOpacity: z.number().min(0.3).max(1).default(0.96),
  }),
  recording: z.object({
    defaultMode: RecordingModeSchema.default('screen'),
    qualityPreset: RecordingQualitySchema.default('balanced'),
    frameRate: z.number().int().refine((v) => [24, 30, 60].includes(v)).default(30),
    countdownSeconds: z.number().int().min(0).max(10).default(3),
    recordMicrophone: z.boolean().default(true),
    recordSystemAudio: z.boolean().default(false),
    micGain: z.number().min(0.2).max(2.5).default(1),
    showWebcamBubble: z.boolean().default(false),
    mirrorWebcam: z.boolean().default(true),
    webcamCorner: z.enum(['bottom-left', 'bottom-right', 'top-left', 'top-right']).default('bottom-right'),
    webcamShape: z.enum(['circle', 'rounded']).default('circle'),
    showClickHighlights: z.boolean().default(true),
    showKeystrokes: z.boolean().default(false),
    suppressSensitiveKeys: z.boolean().default(true),
    gifFps: z.number().int().min(5).max(24).default(12),
    gifMaxDurationSec: z.number().int().min(3).max(60).default(20),
    autoZoomEnabled: z.boolean().default(true),
    autoZoomKey: z.string().default('Ctrl+Alt+Z'),
    autoZoomLevel: z.number().min(1.25).max(2.5).default(1.65),
    chapterMarkerKey: z.string().default('Ctrl+Alt+M'),
    liveDrawKey: z.string().default('Ctrl+Alt+Y'),
    spotlightKey: z.string().default('Ctrl+Alt+S'),
    hardwareEncoderPreferred: z.boolean().default(true),
  }),
  clipboard: z.object({
    monitoringEnabled: z.boolean().default(true),
    monitorPrimarySelection: z.boolean().default(false),
    autoOrganizeEnabled: z.boolean().default(true),
    maxItems: z.number().int().min(50).max(5000).default(500),
    retentionDays: z.number().int().min(1).max(365).default(30),
    deduplicateWindowMs: z.number().int().min(0).max(60000).default(5000),
    excludedApps: z.array(z.string()).default(['1Password', 'Bitwarden', 'KeePassXC', 'gnome-keyring']),
    detectSensitiveContent: z.boolean().default(true),
    pasteAsPlainTextDefault: z.boolean().default(false),
    clearOnQuit: z.boolean().default(false),
  }),
  storage: z.object({
    dataDirectory: z.string().default('./data'),
    trashRetentionDays: z.number().int().min(1).max(90).default(14),
    maxLibrarySizeMb: z.number().int().min(256).max(50000).default(4096),
    autoGenerateThumbnails: z.boolean().default(true),
  }),
  hotkeys: z.object({
    captureRegion: z.string().default('Ctrl+Alt+X'),
    captureFullscreen: z.string().default('Ctrl+Alt+F'),
    captureLastRegion: z.string().default('Ctrl+Alt+E'),
    startRecording: z.string().default('Ctrl+Alt+R'),
    clipboardPopover: z.string().default('Ctrl+Alt+H'),
    quickLauncher: z.string().default('Ctrl+Alt+P'),
    overlayBlur: z.string().default('B'),
    overlayPixelate: z.string().default('Shift+B'),
    overlayRedact: z.string().default('Shift+R'),
  }),
  workflows: z.object({
    autoRunMatchingWorkflow: z.boolean().default(false),
    defaultStopOnError: z.boolean().default(true),
    allowCustomScripts: z.boolean().default(false),
  }),
  privacy: z.object({
    offlineOnlyMode: z.boolean().default(true),
    telemetryEnabled: z.boolean().default(false),
    stripMetadataOnExport: z.boolean().default(true),
    warnOnUnredactedProject: z.boolean().default(true),
  }),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const DEFAULT_APP_SETTINGS: AppSettings = AppSettingsSchema.parse({
  general: {},
  capture: {},
  editor: { overlayPrivacyToolsVisible: {} },
  recording: {},
  clipboard: {},
  storage: {},
  hotkeys: {},
  workflows: {},
  privacy: {},
});

