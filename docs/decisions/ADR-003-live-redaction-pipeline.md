# ADR-003: Live Blur, Pixelate & Destructive Solid Redaction in Overlay
- **Status**: Accepted
- **Decision**: Implement pure RGBA pixel filters (`src/shared/pixelFilters.ts`) directly inside `RegionCaptureOverlay` before capture commit, clamping masks inside selection bounds (`constrainMaskToSelection`) and locking `Solid Redact` to 100% opacity (`alpha = 255`).
- **Consequences**: No unredacted frame is copied or exported during a redaction workflow, and pixel math is verified directly by `node:test`.
