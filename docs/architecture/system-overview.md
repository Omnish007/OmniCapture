# System Architecture & Linux Platform Capability Overview

## Architectural Layers
- **Presentation (`src/components/`, `src/features/`)**: Pure React + Tailwind v4 + semantic design tokens (`src/tokens.css`). Zero direct SQL or Node APIs.
- **Typed Domain & Validation (`src/shared/`)**: Zod schemas, discriminated unions, pure state machines (`captureOverlayEngine`, `editorHistory`, `clipboardRules`, `workflowRunner`), unit-tested via `node:test`.
- **Application API / IPC Boundary (`server.ts` & `src/server/`)**: Express + Zod-validated `/api/*` endpoints serving as the typed transport boundary in the web runtime, aligned with Electron `contextBridge` IPC contracts.
- **Persistence (`src/server/db.ts` & `src/server/storage.ts`)**: `node:sqlite` (`DatabaseSync`) with `WAL` mode, `PRAGMA foreign_keys = ON`, versioned migrations, serialized writes, and `FTS5` virtual table (`library_fts`). Large binary PNG/WebP/WebM assets reside in `./data/` with SHA-256 checksums and atomic writes.

## Linux Desktop Session & Browser Runtime Matrix

| Capability | Ubuntu GNOME (Wayland) | Ubuntu GNOME (X11) | KDE Plasma (Wayland/X11) | Web / Headless Runtime |
| :--- | :--- | :--- | :--- | :--- |
| **Region Selection + Live Redact** | XDG Screenshot Portal / Compositor | Native X11 Overlay | Spectacle / KWin Portal | `getDisplayMedia` + Interactive Canvas Fallback |
| **Active Window Capture** | Portal Window Picker | Native `_NET_ACTIVE_WINDOW` | KWin / Portal | DisplayMedia Window Picker / Simulated Window Target |
| **Global Shortcuts** | XDG GlobalShortcuts Portal (Identity req.) | `XGrabKey` / Electron `globalShortcut` | KGlobalAccel / Portal | In-app global keyboard listeners (`Ctrl+Shift+*`) |
| **Top Panel / Tray** | AppIndicator extension (optional fallback) | Native X11 System Tray | Native StatusNotifierItem | Persistent Ubuntu Top-Panel Quick Access Bar |
| **Screen + Audio Recording** | PipeWire + XDG ScreenCast Portal | X11 + PulseAudio/PipeWire | PipeWire + ScreenCast Portal | `MediaRecorder` (`getDisplayMedia` + `getUserMedia`) + Canvas Stream Fallback |
| **Clipboard Monitoring** | Restricted without focus/portal | `CLIPBOARD` + optional `PRIMARY` | Klipper / Wayland DataControl | Browser Clipboard API + In-App Sync & Paste Capture |
