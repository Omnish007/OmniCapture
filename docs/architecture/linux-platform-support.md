# Linux Platform Support & Known Realities

## Display Servers & Portals
- **Ubuntu GNOME (Wayland)**: Screen capture and screen recording go through `org.freedesktop.portal.Screenshot` and `org.freedesktop.portal.ScreenCast` + PipeWire. Global shortcuts use `org.freedesktop.portal.GlobalShortcuts` when registered with a valid `.desktop` app ID (`packaging/omnicapture-studio.desktop`).
- **Ubuntu GNOME / KDE (X11)**: Supports direct screen coordinates, `CLIPBOARD` + optional `PRIMARY` selection, and `globalShortcut`.
- **Top Panel / AppIndicator**: GNOME does not display legacy tray icons without an AppIndicator extension (`gnome-shell-extension-appindicator`); OmniCapture exposes a unified Flameshot-style Tray menu in `electron/main.ts` and `UbuntuTopPanelPopover` while preserving full access via global shortcuts, launcher, and main window.
- **Audio & Encoders**: PipeWire/PulseAudio device selection is explicit; FFmpeg hardware encoder probing (`h264_vaapi`, `hevc_vaapi`, `h264_nvenc`, `h264_qsv`) falls back cleanly to `libx264` when GPU nodes are unavailable.
- **Packaging**: `.desktop` entry (`packaging/omnicapture-studio.desktop`), vector icon (`packaging/icons/omnicapture.svg`), `electron-builder.yml` (`.deb` and `AppImage`), and `scripts/package-ubuntu.sh`.
