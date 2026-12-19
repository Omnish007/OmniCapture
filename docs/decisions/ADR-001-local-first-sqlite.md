# ADR-001: Local-First SQLite Storage with WAL & FTS5
- **Status**: Accepted
- **Decision**: Use SQLite (`node:sqlite` / `DatabaseSync`) with `WAL` mode, `foreign_keys = ON`, versioned migrations, and `FTS5` for metadata & search, storing large PNG/WebM binaries in `./data/` via atomic `.tmp` rename.
- **Consequences**: Zero external database dependencies, sub-5ms local search, full offline resilience, and consistent backup snapshots excluding heuristic secrets.
