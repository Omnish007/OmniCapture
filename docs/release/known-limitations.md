# Known Limitations & Release Notes

## Known Platform & Runtime Boundaries
- **Web Sandbox vs Packaged Electron**: In the web runtime (`localhost:3000`), OS-wide global shortcuts outside the focused window and background OS clipboard polling when the tab is unfocused require the packaged Electron shell (`electron/main.ts`). In the browser, in-app hotkeys (`Ctrl+Shift+*`), `getDisplayMedia` screen capture, and workspace capture fallbacks operate immediately.
- **Blur & Pixelate Privacy Caveat**: Blur and mosaic pixelation soften visuals and can leak information if block sizes are too small. Use **Solid Redaction** (100% opaque destructive fill) for API keys, passwords, and PII.
- **Scrolling Capture**: Implemented as explicit multi-segment frame capture & overlap stitching (`ScrollingStitchModal`), not automatic silent window scrolling across arbitrary Linux apps.
- **Clipboard Exclusions**: App-based exclusions rely on process/source metadata exposed by the OS session; heuristic secret detection is a privacy aid and never guarantees complete secret detection.
