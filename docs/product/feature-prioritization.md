# Feature Prioritization & Traceability Register

## Priority Classification
- **P0 (Core Release)**: Immediate region capture with live Blur/Pixelate/Solid Redact, Annotation Studio, Screen Recording with audio & recovery, Clipboard History with FTS5 search, Unified Library, Ubuntu Top Panel quick menu, 10-section persisted Settings, SQLite WAL + atomic filesystem storage.
- **P1 (Important Productivity)**: Multi-region capture, Aspect-ratio/Fixed-size lock, Magnifier loupe, Window-edge snapping, Scrolling segment stitcher, Spotlight/Callout/Magnifier/Watermark/PDF annotations, Webcam bubble, Click ripples, Keystroke visualizer (with password suppression), GIF & FFmpeg MP4 export, Still-frame extraction, Clipboard collections/merge/transforms/expiring items/auto-rules, Snippets with variables, Local QR & Color inspector, Workflow chains & run logs, Backup/Restore & Storage cleanup.
- **P2 (Advanced / Specialist)**: Browser DOM full-page extension, Optional S3/self-hosted uploaders (disabled by default), Optional local Whisper transcription.

---

## Feature: Live Blur, Pixelate & Solid Redaction in Region Overlay
- ID: CAP-PRIV-001
- Priority: P0
- User problem: Users sharing bug reports or docs expose API keys/PII if they must save an unredacted capture before opening a separate editor.
- User journey: Shortcut (`Ctrl+Alt+X`) -> drag region -> press `B` (Blur), `Shift+B` (Pixelate), or `Shift+R` (Solid Redact) -> drag subregion(s) -> Copy/Save/Pin composed result immediately.
- Supported platforms/sessions: Ubuntu GNOME (Wayland/X11), KDE Plasma, Web/Chromium runtime.
- Capability dependencies: Canvas2D pixel buffer (`applyPrivacyMaskToRgbaBuffer`), `constrainMaskToSelection`.
- Domain model: `PrivacyMask` (`blur` | `pixelate` | `redact`, `rect` | `brush`, `blurRadius`, `pixelSize`, `feather`, `fillColor`, `opacity`).
- IPC / API contract: `POST /api/captures` with `hasRedactions` flag and composed DataURL.
- Repository/persistence: SQLite `captures` table + atomic PNG/WebP/JPEG write under `./data/captures/`.
- Settings and defaults: `editor.overlayPrivacyToolsVisible`, `editor.defaultPrivacyTool`, `editor.blurRadius=14`, `editor.pixelSize=16`, `editor.redactFillColor='#09090B'`.
- Privacy/security impact: Solid Redaction enforces `opacity=1` and overwrites pixel RGBA data destructively on export; Blur/Pixelate show honest visual-softening disclaimer.
- Failure and recovery behavior: Failed writes leave original intact; never copies unredacted pixels during redaction workflow.
- Performance budget: < 16ms per drag update at preview resolution; non-blocking export.
- Unit tests: `src/shared/domainLogic.test.ts`, `src/shared/pixelFilters.test.ts`.
- Integration / E2E tests: `playwright-cli` live drag + multi-mask verification.
- Status: Tested

## Feature: Screen Recording & FFmpeg MP4/GIF Pipeline
- ID: REC-001
- Priority: P0 / P1
- User problem: Recording quick tutorials should not require OBS-grade scene setup while still offering mic/system audio, webcam bubble, trim, GIF, and MP4 output.
- Supported platforms/sessions: PipeWire / XDG ScreenCast Portal on Linux; MediaRecorder + `/usr/bin/ffmpeg` in Node runtime.
- Domain model: `RecordingItem` (`mode`, `quality`, `durationMs`, `trimStartMs`, `trimEndMs`, `hasMicAudio`, `hasSystemAudio`, `hasWebcam`).
- IPC / API contract: `POST /api/recordings`, `PATCH /api/recordings/:id`, `POST /api/recordings/:id/export-mp4`.
- Status: Tested

## Feature: Clipboard History, Snippets & Auto-Rules
- ID: CLIP-001
- Priority: P0 / P1
- User problem: Users lose copied code, links, and images across tasks and need instant keyboard search without leaking secrets.
- Domain model: `ClipboardItem` (`contentType`, `textContent`, `htmlContent`, `imageDataUrl`, `notes`, `expiresAt`, `isSensitive`), `SnippetItem`.
- Privacy/security impact: Heuristic secret detector excludes matches from FTS5 index & backup exports; app exclusions list skips password managers.
- Status: Tested
