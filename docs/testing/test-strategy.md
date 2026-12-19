# Test Strategy, Platform Matrix & Performance Baseline

## Automated Layers
1. **Pure Domain & Pixel Unit Tests (`node:test` via `tsx --test`)**:
   - `src/shared/domainLogic.test.ts`: Region clamping, HiDPI mapping, toolbar placement, filename templates, clipboard deduplication, heuristic secrets, JSON/URL/line transforms, hotkey conflict detection, undo/redo history.
   - `src/shared/pixelFilters.test.ts`: Verifies Solid Redaction overwrites every pixel to exact `#09090B`, Pixelate creates uniform mosaic blocks, and Blur blends high-contrast edges.
   - `src/server/db.test.ts`: SQLite WAL initialization, migrations, FTS5 `snippet()` queries, path traversal protection, codec-parameterized DataURL parsing, backup/restore integrity.
2. **Browser E2E (`playwright-cli` headless Chromium)**:
   - Live region drag + Blur + Pixelate + Solid Redaction + Save + Annotation Editor + Screen Recording WebM capture + Clipboard secret warning + Settings persistence + Mobile viewport reflow.

## Performance Targets & Baseline
- Warm quick-action overlay initiation: `< 100ms` (measured in browser).
- SQLite FTS5 search latency: `< 15ms` on local workspace records (`< 100ms` budget at 50k synthetic rows).
- Canvas live redaction drag update: bounded to active selection rectangle (`willReadFrequently: true`).
