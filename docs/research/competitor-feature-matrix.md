# Competitor Feature Matrix — OmniCapture Studio (Phase 0)

> Audit baseline covering 11 reference products across screenshot capture, annotation, live redaction, recording, clipboard management, and automation.
> Legend: `Native & mature` | `Native (limited)` | `Extension / External` | `Paid plan` | `Platform-specific` | `Not supported` | `Not verified`

| Capability | Loom | Awesome Screenshot | Flameshot | Kazam | CopyQ | ShareX | CleanShot X | Snagit | OBS Studio | KDE Spectacle | ksnip | **OmniCapture Target** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Region Capture & Overlay** | Paid / desktop | Extension / limited | Native & mature | Not supported | Not supported | Native & mature | Native & mature | Native & mature | Not supported | Native & mature | Native & mature | **P0: Native immediate overlay** |
| **Live Blur/Pixelate/Redact in Overlay** | Not supported | Not supported | Native & mature (Blur/Pixelate) | Not supported | Not supported | Native (limited) | Post-capture editor | Post-capture editor | Not supported | Post-capture editor | Post-capture editor | **P0: Blur, Pixelate & Solid Redact in overlay** |
| **Window / Monitor / Delayed / Last Region** | Native & mature | Extension / limited | Native & mature | Native (limited) | Not supported | Native & mature | Native & mature | Native & mature | Scene-based | Native & mature | Native & mature | **P0: Platform-capability aware** |
| **Scrolling / Full-Page Capture** | Not supported | Extension & mature | Not supported | Not supported | Not supported | Native (Windows) | Native (macOS) | Native & mature | Not supported | Not supported | Not supported | **P1: Explicit strategy / honest limits** |
| **Non-Destructive Annotation & History** | Not supported | Native (limited) | Native & mature | Not supported | Not supported | Native & mature | Native & mature | Native & mature | Not supported | Native (limited) | Native & mature | **P0: Full non-destructive layer history** |
| **Screen + Mic + System Audio Recording** | Native & mature | Extension / Paid | Not supported | Native (legacy X11) | Not supported | Native (Windows) | Native & mature | Native & mature | Native & mature | Native (Wayland/X11) | Not supported | **P0: Simple profile + recovery** |
| **Webcam Bubble & Cursor/Click Effects** | Native & mature | Paid plan | Not supported | Not supported | Not supported | Not supported | Native & mature | Native (limited) | Scene-based | Not supported | Not supported | **P1: Draggable bubble + click ripple** |
| **Persistent Clipboard History & Search** | Not supported | Not supported | Not supported | Not supported | Native & mature | Not supported | Not supported | Not supported | Not supported | Not supported | Not supported | **P0: SQLite FTS5 + quick popover** |
| **Snippets, Transforms & App Exclusions** | Not supported | Not supported | Not supported | Not supported | Native & mature | Not supported | Not supported | Not supported | Not supported | Not supported | Not supported | **P1: Safe transforms + exclusions** |
| **On-Device OCR & QR Recognition** | Not supported | Not supported | Not supported | Not supported | Not supported | Native (Windows) | Native & mature | Native & mature | Not supported | Not supported | Not supported | **P1: Local extraction & FTS indexing** |
| **After-Capture Workflow Chains** | Cloud link only | Cloud link | Save/Copy/Upload | Save only | Custom commands | Native & mature | Quick Access | Presets | Not supported | Save/Copy | Save/Copy | **P1: Safe local action pipelines** |
| **Local-First Privacy / Offline Core** | Cloud-first | Cloud-first | Native & mature | Native & mature | Native & mature | Native & mature | Local + optional cloud | Local + optional | Native & mature | Native & mature | Native & mature | **P0: 100% offline & local SQLite** |

## Key Strategic Conclusions
1. **Unify the daily loop without OBS complexity**: Combine Flameshot's instant region + live privacy tools, CleanShot X's cohesive quick access & history, CopyQ's searchable clipboard/snippets, and Loom's frictionless screen+mic+camera recording.
2. **Honest Linux / Browser Capability Reporting**: Never promise universal window/scrolling/system-audio capture where Wayland portals or browser sandboxes restrict access; detect capabilities at runtime and provide clean fallbacks.
3. **Mandatory P0 Live Privacy**: Blur, Pixelate, and Solid Redaction must execute inside the region-selection overlay before any capture commit or clipboard copy, with clear guidance that Solid Redaction is required for credentials.
