import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Clipboard,
  HardDrive,
  Keyboard,
  Lock,
  PencilRuler,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Video,
  Workflow,
} from 'lucide-react';
import type { AppSettings } from '../../shared/contracts';
import type { BackupEntry, DiagnosticsReport } from '../../lib/api';
import { Button, SectionHeader } from '../../components/ui/Primitives';
import { SettingsCoreSections, type SettingsSectionId } from './SettingsCoreSections';
import { SettingsDiagnosticsTab } from './SettingsDiagnosticsTab';

const SECTIONS: Array<{ id: SettingsSectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'capture', label: 'Capture', icon: Camera },
  { id: 'editor', label: 'Annotation & Redaction', icon: PencilRuler },
  { id: 'recording', label: 'Recording', icon: Video },
  { id: 'clipboard', label: 'Clipboard', icon: Clipboard },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'hotkeys', label: 'Shortcuts', icon: Keyboard },
  { id: 'workflows', label: 'Workflows', icon: Workflow },
  { id: 'privacy', label: 'Privacy', icon: Lock },
  { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
];

export const SettingsView = React.memo(function SettingsView({
  settings,
  diagnostics,
  backups,
  onSaveSettings,
  onResetSettings,
  onRebuildFts,
  onExportBackup,
  onRestoreBackup,
  onCleanupStorage,
  onOptimizeStorage,
}: {
  settings: AppSettings;
  diagnostics: DiagnosticsReport | null;
  backups: BackupEntry[];
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onResetSettings: () => Promise<void>;
  onRebuildFts: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onRestoreBackup: (fileName: string) => Promise<void>;
  onCleanupStorage: (opts: { purgeTrash?: boolean; removeOrphans?: boolean }) => Promise<void>;
  onOptimizeStorage: () => Promise<void>;
}) {
  const [section, setSection] = useState<SettingsSectionId>('general');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const saveTimerRef = useRef<number | null>(null);
  const pendingDraftRef = useRef<AppSettings | null>(null);
  const onSaveRef = useRef(onSaveSettings);
  onSaveRef.current = onSaveSettings;

  useEffect(() => {
    if (!pendingDraftRef.current) setDraft(settings);
  }, [settings]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (pendingDraftRef.current) {
        const toFlush = pendingDraftRef.current;
        pendingDraftRef.current = null;
        void onSaveRef.current(toFlush);
      }
    };
  }, []);

  const update = (mutator: (nextDraft: AppSettings) => AppSettings) => {
    setDraft((prev) => {
      const next = mutator(structuredClone(prev));
      pendingDraftRef.current = next;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        const payload = pendingDraftRef.current;
        pendingDraftRef.current = null;
        if (payload) void onSaveRef.current(payload);
      }, 260);
      return next;
    });
  };

  const visibleSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter((s) => s.label.toLowerCase().includes(q));
  }, [search]);

  return (
    <div className="space-y-10">
      <SectionHeader
        title="Settings"
        subtitle="Customize capture defaults, redaction tools, shortcuts, privacy, and local storage."
        action={
          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[var(--color-success-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--color-success-text)] ring-1 ring-[var(--color-success-border)]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Auto-saved locally
            </span>
            <Button variant="secondary" size="sm" onClick={() => void onResetSettings()}>
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Defaults
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 items-start">
        <aside className="lg:col-span-3 lg:sticky lg:top-20 space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter settings…"
              aria-label="Search settings groups"
              className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] pl-9 pr-3 text-[13px] ring-1 ring-[var(--color-border-subtle)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none"
            />
          </div>

          <nav className="space-y-0.5" aria-label="Settings sections">
            {visibleSections.map((s) => {
              const Icon = s.icon;
              const active = section === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id)}
                  className={`relative flex w-full items-center gap-2.5 rounded-[var(--radius-md)] px-3 py-2 text-left text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150 ${
                    active
                      ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)]'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  {active && (
                    <span aria-hidden="true" className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--color-primary)]" />
                  )}
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[var(--color-primary-text)]' : 'text-[var(--color-text-muted)]'}`} />
                  <span className="truncate">{s.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="lg:col-span-9 rounded-[var(--radius-xl)] bg-[var(--color-bg-surface)] px-7 py-6 sm:px-9 sm:py-7 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)]">
          {section === 'diagnostics' ? (
            <SettingsDiagnosticsTab
              diagnostics={diagnostics}
              backups={backups}
              onRebuildFts={onRebuildFts}
              onExportBackup={onExportBackup}
              onRestoreBackup={onRestoreBackup}
              onCleanupStorage={onCleanupStorage}
              onOptimizeStorage={onOptimizeStorage}
            />
          ) : (
            <SettingsCoreSections section={section} settings={draft} update={update} />
          )}
        </div>
      </div>
    </div>
  );
});
