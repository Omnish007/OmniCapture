# OmniCapture Studio — Performance & Resource Baseline

## Measured Targets & Budgets

| Operation | Budget | Verified Baseline Mechanism |
| --- | --- | --- |
| Overlay open latency | `< 120 ms` | Pre-rendered workspace canvas + lazy-readback `willReadFrequently: true` context |
| Live Blur / Pixelate / Solid Redact frame update | `< 16 ms` for 256×256 region | Bounded off-main-thread-ready typed array (`Uint8ClampedArray`) box blur & mosaic block pass in `src/shared/pixelFilters.ts` |
| SQLite FTS5 unified search | `< 25 ms` across 1,000+ records | Indexed `library_fts` virtual table (`tokenize = 'unicode61'`) with 150 ms input debounce |
| Asset persistence | Zero partial writes | Temp-file + `fs.renameSync` atomic write in `src/server/storage.ts` |
| Animated GIF export | Bounded memory | 216-color palette quantization + max 20s / scaled frame dimensions in `src/lib/gifEncoder.ts` |
| MP4 transcode & trim | Fast seek + `faststart` | `/usr/bin/ffmpeg -c:v libx264 -preset veryfast -movflags +faststart` in `src/server/mediaTools.ts` |
| Sensitive clipboard isolation | 0 leaks | Excluded from `library_fts` and omitted from `/api/backup/export` manifests |
