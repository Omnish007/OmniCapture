# ADR-002: Linux X11/Wayland Portals & Dual Web/Electron Parity
- **Status**: Accepted
- **Decision**: Abstract desktop capture, tray/AppIndicator, and global shortcuts behind runtime capability detection (`electron/linuxPortals.ts` + `src/server/mediaTools.ts`). Never hard-code X11-only hacks or promise unsupported Wayland global monitoring.
- **Consequences**: Transparently communicates session capabilities in Diagnostics and degrades cleanly in restricted browser or Wayland environments.
