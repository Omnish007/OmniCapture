# User Personas, Core Journeys & Wireframes

## Target Personas
1. **Elena (Linux Backend Engineer — Ubuntu Wayland)**: Needs rapid region captures of terminal/dashboard errors with immediate Solid Redaction over API tokens, plus searchable clipboard history for SQL/CLI snippets.
2. **Marcus (Product & QA Lead)**: Records 30-second bug walkthroughs with microphone + click highlights, extracts GIFs or still frames, and organizes captures into Bug Reports collections.
3. **Priya (Technical Writer)**: Annotates UI flows with numbered steps, callouts, spotlight dimming, and rounded framed PNG/PDF exports.

## Top User Journeys & Latency Budgets
1. **Quick Bug Report with Live Redaction**: `Ctrl+Alt+X` -> Drag region -> `Shift+R` Solid Redact over secret -> `Save` -> Appears in Overview & FTS5 search (`< 5s` total interaction).
2. **Clipboard Recovery**: `Ctrl+Alt+H` -> Type query -> `ArrowDown` -> `Enter` restores entry -> Persists across app restart.
3. **Tutorial Recording + GIF/MP4**: Open Recordings -> Check Mic Meter -> Start -> Pause/Resume -> Stop -> Trim & Export GIF/MP4.
4. **Fast Repeat Capture**: Top Panel / `Ctrl+Alt+E` -> Reuses `lastRegion` coordinates.

## Keyboard Shortcut Map
| Action | Default Shortcut | Scope |
| :--- | :--- | :--- |
| Capture Region | `Ctrl+Alt+X` | Global / App |
| Capture Fullscreen | `Ctrl+Alt+F` | Global / App |
| Capture Last Region | `Ctrl+Alt+E` | Global / App |
| Screen Recording Studio | `Ctrl+Alt+R` | Global / App |
| Quick Clipboard Popover | `Ctrl+Alt+H` | Global / App |
| Quick Launcher Palette | `Ctrl+Alt+P` | Global / App |
| Recording Auto-Zoom / Live Draw / Spotlight / Chapter | `Ctrl+Alt+Z` / `Ctrl+Alt+Y` / `Ctrl+Alt+S` / `Ctrl+Alt+M` | Recording Studio |
| Overlay Blur / Pixelate / Solid Redact | `B` / `Shift+B` / `Shift+R` | Region Overlay Only |
| Undo / Redo / Cancel | `Ctrl+Z` / `Ctrl+Shift+Z` / `Esc` | Overlay & Editor |
