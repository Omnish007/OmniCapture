import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Film,
  HardDrive,
  Monitor,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { formatBytes } from '../../shared/domainLogic';
import type { BackupEntry, DiagnosticsReport } from '../../lib/api';
import { Button } from '../../components/ui/Primitives';

interface StorageSegment {
  key: string;
  label: string;
  bytes: number;
  barClass: string;
  dotClass: string;
}

function formatDiskBytes(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1024) return `${(gb / 1024).toFixed(1)} TB`;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return formatBytes(bytes);
}

export function SettingsDiagnosticsTab({
  diagnostics,
  backups,
  onRebuildFts,
  onExportBackup,
  onRestoreBackup,
  onCleanupStorage,
  onOptimizeStorage,
}: {
  diagnostics: DiagnosticsReport | null;
  backups: BackupEntry[];
  onRebuildFts: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onRestoreBackup: (fileName: string) => Promise<void>;
  onCleanupStorage: (opts: { purgeTrash?: boolean; removeOrphans?: boolean }) => Promise<void>;
  onOptimizeStorage: () => Promise<void>;
}) {
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const runAction = async (id: string, fn: () => Promise<void>) => {
    setBusyAction(id);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const storageSummary = useMemo(() => {
    if (!diagnostics) return null;
    const captures = diagnostics.storageBytes.captures || 0;
    const recordings = diagnostics.storageBytes.recordings || 0;
    const backupBytes = backups.reduce((acc, b) => acc + (b.sizeBytes || 0), 0);
    const total = Math.max(0, captures + recordings + backupBytes);
    const safeTotal = Math.max(1, total);

    const segments: StorageSegment[] = [
      { key: 'captures', label: 'Captures', bytes: captures, barClass: 'bg-blue-500', dotClass: 'bg-blue-500' },
      { key: 'recordings', label: 'Recordings', bytes: recordings, barClass: 'bg-teal-500', dotClass: 'bg-teal-500' },
      { key: 'backups', label: 'Backups', bytes: backupBytes, barClass: 'bg-slate-400 dark:bg-slate-500', dotClass: 'bg-slate-400 dark:bg-slate-500' },
    ];

    return {
      total,
      segments: segments.map((s) => ({
        ...s,
        pct: total > 0 ? Math.max(s.bytes > 0 ? 1.5 : 0, (s.bytes / safeTotal) * 100) : 0,
      })),
    };
  }, [diagnostics, backups]);

  const integrityOk = diagnostics?.sqliteIntegrity.result?.toLowerCase() === 'ok';
  const trashedTotal = diagnostics?.storageAudit
    ? diagnostics.storageAudit.trashedCaptures + diagnostics.storageAudit.trashedRecordings
    : 0;
  const issueCount = diagnostics?.storageAudit
    ? diagnostics.storageAudit.orphanFiles.length +
      diagnostics.storageAudit.tempFiles.length +
      diagnostics.storageAudit.missingFiles.length
    : 0;

  return (
    <div className="space-y-8" data-testid="diagnostics-panel">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--color-border-subtle)] pb-5">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-[var(--font-display)] text-[20px] font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
              Diagnostics &amp; Storage Health
            </h2>
            {diagnostics && (
              <span
                className={`inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap ${
                  integrityOk ? 'text-[var(--color-success-text)]' : 'text-[var(--color-warning-text)]'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                {integrityOk ? 'Database Healthy' : `Check: ${diagnostics.sqliteIntegrity.result}`}
              </span>
            )}
          </div>
          <p className="text-[13px] text-[var(--color-text-secondary)]">
            Live SQLite WAL integrity, media encoder probes, disk breakdown, and local recovery snapshots.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          disabled={busyAction !== null}
          data-testid="optimize-storage-btn"
          className="shrink-0 whitespace-nowrap"
          onClick={() => void runAction('optimize', onOptimizeStorage)}
        >
          <Sparkles className="h-3.5 w-3.5" />
          {busyAction === 'optimize' ? 'Optimizing…' : 'Optimize Media'}
        </Button>
      </div>

      {!diagnostics ? (
        <div className="space-y-4">
          <div className="h-24 rounded-[var(--radius-lg)] bg-[var(--color-bg-subtle)] animate-pulse" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="h-44 rounded-[var(--radius-lg)] bg-[var(--color-bg-subtle)] animate-pulse" />
            <div className="h-44 rounded-[var(--radius-lg)] bg-[var(--color-bg-subtle)] animate-pulse" />
          </div>
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-4 py-3.5">
              <p className="text-[12px] font-medium text-[var(--color-text-muted)]">Library Footprint</p>
              <p className="mt-1.5 font-mono text-[22px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--color-text-primary)]">
                {formatBytes(storageSummary?.total ?? 0)}
              </p>
              <p className="mt-0.5 text-[11.5px] text-[var(--color-text-muted)] tabular-nums">
                {diagnostics.counts.captures + diagnostics.counts.recordings} media items
              </p>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-4 py-3.5">
              <p className="text-[12px] font-medium text-[var(--color-text-muted)]">Free Disk Space</p>
              <p className="mt-1.5 font-mono text-[22px] font-semibold tracking-[-0.02em] tabular-nums whitespace-nowrap text-[var(--color-text-primary)]">
                {diagnostics.storageAudit ? formatDiskBytes(diagnostics.storageAudit.freeBytes) : '—'}
              </p>
              <p className="mt-0.5 text-[11.5px] text-[var(--color-text-muted)]">Local data volume</p>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-4 py-3.5">
              <p className="text-[12px] font-medium text-[var(--color-text-muted)]">Audit Hygiene</p>
              <p
                className={`mt-1.5 font-mono text-[22px] font-semibold tracking-[-0.02em] tabular-nums ${
                  issueCount === 0 ? 'text-[var(--color-success-text)]' : 'text-[var(--color-warning-text)]'
                }`}
              >
                {issueCount === 0 ? 'Clean' : `${issueCount}`}
              </p>
              <p className="mt-0.5 text-[11.5px] text-[var(--color-text-muted)] tabular-nums">
                {diagnostics.storageAudit
                  ? `${diagnostics.storageAudit.orphanFiles.length} orphans · ${diagnostics.storageAudit.missingFiles.length} missing`
                  : 'Scan unavailable'}
              </p>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] px-4 py-3.5">
              <p className="text-[12px] font-medium text-[var(--color-text-muted)]">Recoverable Trash</p>
              <p className="mt-1.5 font-mono text-[22px] font-semibold tracking-[-0.02em] tabular-nums text-[var(--color-text-primary)]">
                {trashedTotal}
              </p>
              <p className="mt-0.5 text-[11.5px] text-[var(--color-text-muted)] tabular-nums">
                {diagnostics.storageAudit?.tempFiles.length ?? 0} temp files staged
              </p>
            </div>
          </div>

          {/* Stacked Storage Breakdown */}
          {storageSummary && (
            <section className="rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HardDrive className="h-4 w-4 text-[var(--color-primary-text)]" />
                  <h3 className="font-[var(--font-display)] text-[14.5px] font-semibold text-[var(--color-text-primary)]">
                    Storage Allocation
                  </h3>
                </div>
                <span className="font-mono text-[12px] tabular-nums text-[var(--color-text-muted)]">
                  {diagnostics.counts.captures} captures · {diagnostics.counts.recordings} recordings
                </span>
              </div>

              <div
                className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--color-bg-subtle)]"
                role="img"
                aria-label="Storage breakdown bar"
              >
                {storageSummary.total === 0 ? (
                  <div className="h-full w-full bg-[var(--color-border-subtle)]/70" />
                ) : (
                  storageSummary.segments.map((seg) =>
                    seg.bytes > 0 ? (
                      <div
                        key={seg.key}
                        style={{ width: `${seg.pct}%` }}
                        title={`${seg.label}: ${formatBytes(seg.bytes)}`}
                        className={`h-full transition-[width] duration-300 ${seg.barClass}`}
                      />
                    ) : null,
                  )
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {storageSummary.segments.map((seg) => {
                  const pctText =
                    storageSummary.total > 0 ? `${Math.round((seg.bytes / storageSummary.total) * 100)}%` : '0%';
                  return (
                    <div key={seg.key} className="flex items-start justify-between gap-2 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)]/55 px-3 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`h-2 w-2 rounded-full shrink-0 ${seg.dotClass}`} />
                          <span className="truncate text-[12px] font-medium text-[var(--color-text-secondary)]">
                            {seg.label}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[var(--color-text-primary)]">
                          {formatBytes(seg.bytes)}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--color-text-muted)]">
                        {pctText}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 2-Column Capabilities Matrix */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] px-5 py-3.5">
                <Monitor className="h-4 w-4 text-[var(--color-primary-text)]" />
                <h3 className="font-[var(--font-display)] text-[14px] font-semibold text-[var(--color-text-primary)]">
                  Desktop &amp; Runtime Environment
                </h3>
              </div>
              <dl className="divide-y divide-[var(--color-border-subtle)] text-[13px]">
                {[
                  { label: 'Desktop Environment', value: diagnostics.desktopEnvironment },
                  { label: 'Display Session', value: diagnostics.sessionType },
                  { label: 'Node.js Runtime', value: diagnostics.nodeVersion },
                  {
                    label: 'PipeWire Audio/Video',
                    value: diagnostics.linuxPortals?.pipewireAvailable ? 'Detected' : 'Unavailable',
                    ok: diagnostics.linuxPortals?.pipewireAvailable,
                  },
                  {
                    label: 'XDG Screenshot Portal',
                    value: diagnostics.linuxPortals?.screenshotPortalLikely ? 'Ready' : 'Headless / Browser',
                    ok: diagnostics.linuxPortals?.screenshotPortalLikely,
                  },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-4 px-5 py-2.5">
                    <dt className="text-[var(--color-text-secondary)]">{row.label}</dt>
                    <dd
                      className={`truncate font-mono text-[12px] font-medium ${
                        row.ok === true
                          ? 'text-[var(--color-success-text)]'
                          : row.ok === false
                            ? 'text-[var(--color-text-muted)]'
                            : 'text-[var(--color-text-primary)]'
                      }`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] px-5 py-3.5">
                <Cpu className="h-4 w-4 text-[var(--color-primary-text)]" />
                <h3 className="font-[var(--font-display)] text-[14px] font-semibold text-[var(--color-text-primary)]">
                  Database &amp; Media Pipeline
                </h3>
              </div>
              <dl className="divide-y divide-[var(--color-border-subtle)] text-[13px]">
                <div className="flex items-center justify-between gap-4 px-5 py-2.5">
                  <dt className="flex items-center gap-1.5 text-[var(--color-text-secondary)]">
                    <Database className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                    SQLite WAL Integrity
                  </dt>
                  <dd className="inline-flex items-center gap-1.5 font-mono text-[12px] font-medium text-[var(--color-success-text)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {diagnostics.sqliteIntegrity.result}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-5 py-2.5">
                  <dt className="flex items-center gap-1.5 text-[var(--color-text-secondary)]">
                    <Film className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                    FFmpeg Engine
                  </dt>
                  <dd className={`font-mono text-[12px] font-medium ${diagnostics.mediaEncoders?.ffmpegAvailable ? 'text-[var(--color-success-text)]' : 'text-[var(--color-text-muted)]'}`}>
                    {diagnostics.mediaEncoders?.ffmpegAvailable ? 'Available' : 'Not Installed'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-5 py-2.5">
                  <dt className="text-[var(--color-text-secondary)]">Video Encoders</dt>
                  <dd className="truncate max-w-[210px] font-mono text-[12px] text-[var(--color-text-primary)]" title={diagnostics.mediaEncoders?.encoders.join(', ') || 'None'}>
                    {diagnostics.mediaEncoders?.encoders.length ? diagnostics.mediaEncoders.encoders.join(', ') : 'Browser WebM'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 px-5 py-2.5">
                  <dt className="text-[var(--color-text-secondary)]">Library Records</dt>
                  <dd className="font-mono text-[12px] tabular-nums text-[var(--color-text-primary)]">
                    {diagnostics.counts.captures} captures · {diagnostics.counts.recordings} recordings · {diagnostics.counts.clipboard} clips
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          {/* Maintenance Operations */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/40 p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-[var(--font-display)] text-[14px] font-semibold text-[var(--color-text-primary)]">
                  Maintenance &amp; Recovery Actions
                </h3>
                <p className="text-[12px] text-[var(--color-text-muted)]">
                  Sensitive clipboard secrets are excluded automatically from search indexes and exported snapshots.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void runAction('fts', onRebuildFts)}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'fts' ? 'animate-spin' : ''}`} />
                {busyAction === 'fts' ? 'Rebuilding…' : 'Rebuild FTS5 Index'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void runAction('orphans', () => onCleanupStorage({ removeOrphans: true, purgeTrash: false }))}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {busyAction === 'orphans' ? 'Cleaning…' : 'Clean Temp & Orphans'}
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void runAction('backup', onExportBackup)}
              >
                <Download className="h-3.5 w-3.5" />
                {busyAction === 'backup' ? 'Exporting…' : 'Export Backup Snapshot'}
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void runAction('trash', () => onCleanupStorage({ removeOrphans: true, purgeTrash: true }))}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {busyAction === 'trash' ? 'Purging…' : 'Purge All Trash Now'}
              </Button>
            </div>
          </section>

          {/* Local Backup Snapshots */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-[var(--font-display)] text-[14.5px] font-semibold text-[var(--color-text-primary)]">
                <Archive className="h-4 w-4 text-[var(--color-text-muted)]" />
                Local Backup Snapshots
                <span className="font-mono text-[12px] font-normal tabular-nums text-[var(--color-text-muted)]">
                  ({backups.length})
                </span>
              </h3>
            </div>

            {backups.length === 0 ? (
              <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--color-border-default)] px-6 py-8 text-center">
                <p className="text-[13px] font-medium text-[var(--color-text-secondary)]">
                  No local backup snapshots yet
                </p>
                <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">
                  Export a consistent snapshot above to keep an offline restore point of your database.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--color-border-subtle)] rounded-[var(--radius-lg)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)] overflow-hidden">
                {backups.map((b) => (
                  <div
                    key={b.fileName}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-[var(--color-bg-subtle)]/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[12.5px] font-medium text-[var(--color-text-primary)]">
                        {b.fileName}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)] tabular-nums">
                        {formatBytes(b.sizeBytes)} · {new Date(b.modifiedAt).toLocaleString()}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busyAction !== null}
                      aria-label={`Restore backup ${b.fileName}`}
                      onClick={() => void runAction(`restore-${b.fileName}`, () => onRestoreBackup(b.fileName))}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {busyAction === `restore-${b.fileName}` ? 'Restoring…' : 'Restore'}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
