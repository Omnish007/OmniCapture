# Settings Catalog — All 10 Sections

Every setting is validated by `AppSettingsSchema` (Zod), stored in SQLite `app_settings`, and synchronized across UI and backend routes.

1. **General & Startup**: Theme (`system`/`light`/`dark`), Launch at login, Start minimized, Show tray/AppIndicator menu, Close to tray, Default landing page, Confirm quit while recording, Reduce motion, Check for updates (off by default).
2. **Capture**: Default mode, Delay seconds, Remember last region, Include cursor, Output format (`png`/`jpeg`/`webp`), Compression quality, Filename template, Copy after capture, Open editor after capture, Auto-save, Overlay scrim opacity, Show magnifier loupe, Show coordinates & color sampler, Aspect lock default, Last region memory.
3. **Annotation Editor & Live Overlay Privacy**: Default tool, Color, Stroke width, Font size, Preserve original capture, Undo depth, Overlay visibility toggles (`blur`, `pixelate`, `redact`), Default privacy tool, Keep privacy tool active, Persist mask settings, Blur radius, Blur feathering, Pixelate block size, Brush diameter, Mask shape, Redact fill color, Floating pin opacity.
4. **Screen Recording**: Default mode, Quality preset (`draft`/`balanced`/`high`), FPS (`24`/`30`/`60`), Countdown seconds, Record microphone, Record system audio, Mic gain, Webcam bubble toggle/corner/shape/mirror, Click highlights, Keystroke visualizer, Suppress sensitive keys, GIF FPS & max duration, Hardware encoder preference.
5. **Clipboard Manager**: Monitoring enabled, Monitor X11 PRIMARY selection, Max history count, Retention days, Deduplicate window, Excluded apps, Heuristic sensitive detection, Paste as plain text default, Auto-organization rules toggle, Clear on quit.
6. **Library & Storage**: Data directory, Trash retention days, Max library quota (MB), Auto-generate thumbnails.
7. **Hotkeys & Quick Panel**: Editable shortcuts for all capture/record/clipboard/overlay tools with live conflict detection (`validateHotkeyConflicts`).
8. **Workflows**: Default capture workflow, Stop on error vs continue, Action chain configuration.
9. **Privacy & Security**: Offline local-only mode, Telemetry disabled, Strip metadata on export, Warn on unredacted editable project.
10. **Advanced & Diagnostics**: Desktop session detection (`XDG_SESSION_TYPE`, `XDG_CURRENT_DESKTOP`), FFmpeg & encoder probe, Disk free space, SQLite WAL & `PRAGMA integrity_check`, FTS5 index rebuild, Backup export/restore, Storage orphan audit & trash purge.
