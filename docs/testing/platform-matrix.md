# OmniCapture Studio — Platform Support & Compatibility Matrix

| Capability | Ubuntu X11 (`xorg`) | Ubuntu Wayland (`GNOME Shell`) | Headless / Browser Workspace |
| --- | --- | --- | --- |
| Region / Window / Fullscreen Capture | Native Electron `desktopCapturer` + X11 window bounds | `xdg-desktop-portal` (`Screenshot` / `ScreenCast`) + PipeWire | Canvas region overlay + optional `getDisplayMedia` |
| Live Blur, Pixelate & Solid Redact Overlay | Full interactive RGBA pixel pipeline in overlay before save | Full interactive RGBA pixel pipeline in overlay before save | Full interactive RGBA pixel pipeline in overlay before save |
| Global Hotkeys (`Ctrl+Alt+X/F/E/R/H/P`) | X11 `globalShortcut` registration | `org.freedesktop.portal.GlobalShortcuts` + DE fallback | Window-scoped keyboard listener (`Ctrl+Alt+...`) |
| Ubuntu Top Panel Menu | `AppIndicator3` / `libayatana-appindicator` + Electron `Tray` | `gnome-shell-extension-appindicator` / Electron `Tray` | Top-bar quick panel popover + Quick Launcher (`Ctrl+Alt+P`) |
| Screen Recording (`WebM` & `MP4`) | `MediaRecorder` + `/usr/bin/ffmpeg` (`libx264`) | PipeWire `ScreenCast` + `MediaRecorder` + FFmpeg | `canvas.captureStream` / `getDisplayMedia` + FFmpeg |
| Clipboard History & Primary Selection | X11 clipboard + primary selection watcher | Wayland clipboard + DataControl (where granted) | In-app `copy` event monitor + manual/import/merge |
| Local Persistence & Search | SQLite WAL + FTS5 + atomic `./data/` asset files | SQLite WAL + FTS5 + atomic `./data/` asset files | SQLite WAL + FTS5 + atomic `./data/` asset files |
