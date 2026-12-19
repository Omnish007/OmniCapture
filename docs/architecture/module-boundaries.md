# Module Boundaries & Electron / Web Parity

## Dependency Flow
`UI (src/features/*)` -> `Typed Client / Preload API (src/lib/api.ts | electron/preload.ts)` -> `Zod Boundary & Controllers (src/server/routes.ts | electron/main.ts)` -> `Pure Domain Logic (src/shared/domainLogic.ts, src/shared/pixelFilters.ts)` -> `SQLite & Filesystem Repositories (src/server/db.ts, src/server/storage.ts, src/server/mediaTools.ts)`

## Rules Enforced
- No direct SQL or Node `fs`/`child_process` calls from React components.
- Every IPC / HTTP boundary validates payloads with Zod schemas from `src/shared/contracts.ts`.
- Child processes (`/usr/bin/ffmpeg`) are executed strictly via `execFile` / `spawn` argument arrays with zero shell concatenation.
- Pure pixel filters (`applyPrivacyMaskToRgbaBuffer`) and state machines live in `src/shared/` so identical math runs in unit tests and live UI.
