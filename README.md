# OmniCapture Studio

Local-first desktop productivity suite unifying screenshot capture with live privacy tools, annotation studio, screen recording, clipboard history, and workflow automation.

## Core Capabilities
- **Quick Region Capture & Live Privacy Tools (`B`, `Shift+B`, `Shift+R`)**: Select a screen region and apply live **Blur**, **Pixelate**, or 100%-opaque **Solid Redaction** directly inside the selection overlay before committing, copying, pinning, or saving.
- **Annotation Studio**: Non-destructive vector/pixel annotations (Arrow, Line, Rectangle, Ellipse, Pen, Highlighter, Text, Numbered Steps, Blur, Pixelate, Solid Redaction), undo/redo history, export padding, and flattened export.
- **Screen Recording Studio**: Local WebM capture with microphone/system audio controls, quality presets, webcam bubble preview, pause/resume/cancel, and non-destructive trim bounds.
- **Clipboard & Snippets**: Persistent SQLite clipboard history, MIME classification, heuristic secret warning, safe text transforms, quick search popover (`Ctrl+Alt+H`), and reusable templates.
- **Unified Library & FTS5 Search**: Full-text search across captures, recordings, clipboard items, and snippets, plus collections, trash recovery, and consistent local backups.

## Commands
- `npm run dev` — Start Express + Vite dev server with SQLite WAL/FTS5 on port 3000.
- `npm run build` — Build production client bundle.
- `npm run lint` — TypeScript strict check (`tsc --noEmit`).
- `npx --yes tsx --test src/shared/domainLogic.test.ts src/shared/pixelFilters.test.ts src/server/db.test.ts` — Run unit & SQLite integration tests.
