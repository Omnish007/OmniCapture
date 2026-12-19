# UI/UX Principles & Design Translation — OmniCapture Studio

This document translates Apple HIG, Microsoft Fluent 2, Material Design 3, GNOME HIG, and Nielsen Norman Group heuristics into concrete interaction rules for OmniCapture Studio.

1. **Immediate Acknowledgement (<100ms, NNG Visibility of System Status & Apple Feedback)**
   - Every shortcut, tray menu item, or capture CTA triggers immediate visual transition (selection overlay, countdown ring, or recording indicator).
2. **Recognition Over Recall (NNG #6 & GNOME Keyboard Guidelines)**
   - Every tool and action displays a clear icon, tooltip, and keyboard shortcut hint (e.g., `B` Blur, `Shift+B` Pixelate, `Shift+R` Solid Redact, `Esc` Cancel).
3. **User Control & Safe Escape Hatch (NNG #3)**
   - Inside the region-selection overlay, `Escape` cancels an active drawing gesture first, and a second `Escape` exits the overlay without losing work silently.
4. **Error Prevention & Privacy Honesty (NNG #5)**
   - Solid Redaction defaults to 100% opaque fill and irreversibly flattens exported pixels. Blur/Pixelate show concise guidance explaining they are visual softening effects rather than cryptographic erasure.
5. **Restrained Premium Neutral Craft (Fluent 2 Focus & Material 3 Semantic Tokens)**
   - Single-elevation flat surfaces with crisp `1px` borders, zero decorative pill clutter on static metadata, tabular figures (`tabular-nums`) for all pixel dimensions, timestamps, and file sizes.
6. **Accessible Keyboard & Contrast Discipline (WCAG AA & Fluent Accessibility)**
   - Visible focus rings, full keyboard navigation across sidebar, library, clipboard popover, and editor tools, plus `prefers-reduced-motion` support.
