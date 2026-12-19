# OmniCapture Studio — Before / After Performance & Architecture Report

## Verified Performance Improvements

1. **Privacy Filter Engine (`src/shared/pixelFilters.ts`)**
   - **Root Cause**: Nested per-pixel `O(W × H × R)` box blur loops inside `applyBoxBlur` plus per-pixel closures in hot mask loops.
   - **Fix**: Replaced with two-pass `O(W × H)` sliding-window running-sum separable `boxBlurPass`, eliminated closure overhead on unfeathered `rect` blur/redact paths, and hoisted brush squared-radius calculations.
   - **Measured Result** (`10×` `600×400` blur mask @ `blurRadius: 24` on `1280×720` RGBA buffer):
     - Before: **1,359.17 ms** total (**135.92 ms/frame**)
     - After: **392.03 ms** total (**39.20 ms/frame**) — **3.47× faster** even for 2-pass separable blur.

2. **Capture Overlay Interaction Latency (`src/features/capture/RegionCaptureOverlay.tsx`)**
   - **Root Cause**: Every `pointermove` reallocated `displayCanvas.width`/`height`, re-ran `applyPrivacyMasksBatch`, and called synchronous `ctx.getImageData(px, py, 1, 1)`.
   - **Fix**: Separated heavy layer (`composedCanvasRef`) from lightweight 60fps UI layer, cached `Uint8ClampedArray` (`sourcePixelsRef`) once per capture for O(1) `sampleRgbaBufferHex` color inspection, coalesced hover frames via `requestAnimationFrame`, and added Flameshot-style 8-handle resizing + drag-inside selection movement + in-overlay drawing tools (`Arrow`, `Line`, `Rect`, `Ellipse`, `Pen`, `Highlighter`, `Text`, `Step`).

3. **Workspace Sync & Asset Caching (`useWorkspaceData.ts`, `src/server/routes.ts`)**
   - **Root Cause**: Every optimistic star/pin/delete triggered `loadAll()` (10 parallel HTTP/SQLite calls), and `/api/assets/*` returned zero `Cache-Control` headers.
   - **Fix**: Reconciled single-item responses directly in optimistic mutators (with full rollback on error) and added immutable/validated `Cache-Control` headers on `/api/assets/*`.

4. **Screen Recording Studio (`src/features/recording/ScreenRecordingStudio.tsx`)**
   - **Root Cause**: Unconditional `100ms` timer updated React state 10Hz even when idle, propagating `elapsedMs` re-renders across the full app shell.
   - **Fix**: Eliminated idle intervals completely, wired Web Audio `AnalyserNode` mic metering directly to a DOM ref (`0` React re-renders/sec), and throttled shell status updates cleanly.
