import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Clipboard,
  Command,
  FileText,
  FolderHeart,
  LayoutGrid,
  Monitor,
  Moon,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Sun,
  Video,
  Workflow,
  X,
} from 'lucide-react';
import type { AppSettings } from '../../shared/contracts';
import { formatDurationMs } from '../../shared/domainLogic';
import type { SearchHit } from '../../lib/api';
import { Button, Kbd } from '../../components/ui/Primitives';
import type { NavTab } from './useWorkspaceData';

interface NavEntry {
  id: NavTab;
  label: string;
  icon: React.ReactNode;
  count?: number;
  liveDot?: boolean;
}

function OmniBrandMark() {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#1e1b4b] via-[#312e81] to-[#0f172a] ring-1 ring-white/15 shadow-[0_4px_12px_-3px_rgba(30,27,75,0.55)]">
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" aria-hidden="true">
        <path d="M4.5 9V6a1.5 1.5 0 0 1 1.5-1.5h3" stroke="#38bdf8" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M15 4.5h3A1.5 1.5 0 0 1 19.5 6v3" stroke="#818cf8" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M4.5 15v3A1.5 1.5 0 0 0 6 19.5h3" stroke="#818cf8" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M19.5 15v3a1.5 1.5 0 0 1-1.5 1.5h-3" stroke="#38bdf8" strokeWidth="2.1" strokeLinecap="round" />
        <circle cx="12" cy="12" r="3.4" stroke="#e0e7ff" strokeWidth="1.8" />
        <circle cx="12" cy="12" r="1.4" fill="#38bdf8" />
        <circle cx="17.8" cy="6.2" r="1.4" fill="#f43f5e" />
      </svg>
    </span>
  );
}

export const WorkspaceSidebar = React.memo(function WorkspaceSidebar({
  activeTab,
  setActiveTab,
  counts,
  recordingState,
  onOpenQuickLauncher,
}: {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  counts: {
    captures: number;
    recordings: number;
    clipboard: number;
    snippets: number;
    collections: number;
    workflows: number;
  };
  recordingState?: { status: string; elapsedMs: number };
  onOpenQuickLauncher: () => void;
}) {
  const isRecording = recordingState?.status === 'recording' || recordingState?.status === 'paused';

  const primaryNavItems: NavEntry[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutGrid className="h-[16px] w-[16px]" /> },
    { id: 'captures', label: 'Captures', icon: <Camera className="h-[16px] w-[16px]" />, count: counts.captures },
    { id: 'recordings', label: 'Recordings', icon: <Video className="h-[16px] w-[16px]" />, count: counts.recordings, liveDot: isRecording },
    { id: 'clipboard', label: 'Clipboard', icon: <Clipboard className="h-[16px] w-[16px]" />, count: counts.clipboard },
    { id: 'snippets', label: 'Snippets', icon: <FileText className="h-[16px] w-[16px]" />, count: counts.snippets },
  ];

  const organizeNavItems: NavEntry[] = [
    { id: 'collections', label: 'Collections', icon: <FolderHeart className="h-[16px] w-[16px]" />, count: counts.collections },
    { id: 'workflows', label: 'Workflows', icon: <Workflow className="h-[16px] w-[16px]" />, count: counts.workflows },
    { id: 'settings', label: 'Settings', icon: <SettingsIcon className="h-[16px] w-[16px]" /> },
  ];

  const renderNavGroup = (heading: string, items: NavEntry[]) => (
    <div className="space-y-0.5">
      <p className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]/85">
        {heading}
      </p>
      {items.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            aria-current={active ? 'page' : undefined}
            className={`group relative flex w-full items-center justify-between rounded-[var(--radius-md)] px-2.5 py-[7px] text-[13.5px] font-medium transition-[background-color,color,box-shadow] duration-150 whitespace-nowrap ${
              active
                ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)]'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]/90 hover:text-[var(--color-text-primary)]'
            }`}
          >
            {active && (
              <span
                aria-hidden="true"
                className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--color-primary)]"
              />
            )}
            <span className="flex items-center gap-2.5 min-w-0">
              <span
                className={
                  active
                    ? 'text-[var(--color-primary-text)]'
                    : 'text-[var(--color-text-muted)] transition-colors group-hover:text-[var(--color-text-secondary)]'
                }
              >
                {item.icon}
              </span>
              <span className="truncate">{item.label}</span>
              {item.liveDot && (
                <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-error)] animate-pulse" aria-label="Recording active" />
              )}
            </span>
            {typeof item.count === 'number' && (
              <span
                className={`shrink-0 rounded-[5px] px-1.5 py-[1px] font-mono text-[11px] tabular-nums ${
                  active
                    ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <aside
      data-testid="main-sidebar"
      className="hidden md:flex sticky top-0 h-screen w-[248px] shrink-0 flex-col overflow-hidden border-r border-[var(--color-border-subtle)] bg-[var(--color-bg-sidebar)]"
    >
      <div className="flex h-16 shrink-0 items-center justify-between px-4">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className="flex items-center gap-2.5 rounded-[var(--radius-md)] py-1 pr-2 text-left transition-opacity hover:opacity-90"
        >
          <OmniBrandMark />
          <div className="min-w-0">
            <span className="block font-[var(--font-display)] text-[14.5px] font-semibold leading-tight tracking-[-0.025em] text-[var(--color-text-primary)]">
              OmniCapture
            </span>
            <span className="block text-[10.5px] font-medium leading-tight text-[var(--color-text-muted)]">
              Studio Suite
            </span>
          </div>
        </button>
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-6" aria-label="Primary Workspace Navigation">
        {renderNavGroup('Workspace', primaryNavItems)}
        {renderNavGroup('Organize & System', organizeNavItems)}
      </nav>

      <div className="shrink-0 space-y-2.5 border-t border-[var(--color-border-subtle)] p-3">
        <button
          type="button"
          onClick={onOpenQuickLauncher}
          className="flex w-full items-center justify-between rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] px-3 py-2 text-[12.5px] font-medium text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-xs)] transition-all hover:text-[var(--color-text-primary)] hover:ring-[var(--color-border-strong)]"
        >
          <span className="inline-flex items-center gap-2">
            <Command className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
            Commands
          </span>
          <Kbd>Ctrl+Alt+P</Kbd>
        </button>
        <div className="flex items-center justify-between px-1.5 text-[11px] text-[var(--color-text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-success)]" />
            Local-first SQLite
          </span>
          <span className="font-mono text-[10px]">v1.2.0</span>
        </div>
      </div>
    </aside>
  );
});

const MOBILE_NAV_OPTIONS: Array<{ id: NavTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'captures', label: 'Captures' },
  { id: 'recordings', label: 'Recordings' },
  { id: 'clipboard', label: 'Clipboard' },
  { id: 'snippets', label: 'Snippets' },
  { id: 'collections', label: 'Collections' },
  { id: 'workflows', label: 'Workflows' },
  { id: 'settings', label: 'Settings' },
];

export function WorkspaceTopBar({
  activeTab,
  setActiveTab,
  searchQuery,
  setSearchQuery,
  searchHits = [],
  onSelectSearchHit,
  recordingState,
  searchInputRef,
  settings,
  onOpenQuickLauncher,
  onToggleTopPanel,
  onToggleTheme,
  onStartCapture,
}: {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  searchHits?: SearchHit[];
  onSelectSearchHit?: (hit: SearchHit) => void;
  recordingState?: { status: string; elapsedMs: number };
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  settings: AppSettings;
  onOpenQuickLauncher: () => void;
  onToggleTopPanel: () => void;
  onToggleTheme: () => void;
  onStartCapture: () => void;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeHitIdx, setActiveHitIdx] = useState(0);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const visibleHits = searchHits.slice(0, 8);
  const isRecording = recordingState?.status === 'recording' || recordingState?.status === 'paused';

  useEffect(() => {
    setActiveHitIdx(0);
  }, [searchQuery, searchHits.length]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const showPopover = searchOpen && searchQuery.trim().length > 0;

  return (
    <header className="glass-bar sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[var(--color-border-subtle)] px-4 sm:px-6 lg:px-10">
      <div ref={searchBoxRef} className="hidden sm:flex items-center flex-1 max-w-md lg:max-w-lg min-w-0">
        <div className="relative w-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
          <input
            ref={searchInputRef}
            type="text"
            role="searchbox"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (!showPopover || visibleHits.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveHitIdx((i) => Math.min(visibleHits.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveHitIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && visibleHits[activeHitIdx]) {
                e.preventDefault();
                onSelectSearchHit?.(visibleHits[activeHitIdx]);
                setSearchOpen(false);
              }
            }}
            placeholder="Search captures, recordings, clipboard…"
            aria-label="Search library"
            className="h-9.5 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-surface)]/80 pl-9.5 pr-16 text-[13.5px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-subtle)] transition-[background-color,box-shadow,border-color] focus:bg-[var(--color-bg-surface)] focus:ring-[var(--color-primary-border)] focus:shadow-[var(--shadow-brand-glow)] focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchQuery('');
                setSearchOpen(false);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 hidden md:inline-flex">
              <Kbd>Ctrl+K</Kbd>
            </span>
          )}
          {showPopover && (
            <div
              role="listbox"
              aria-label="Search results"
              className="modal-enter absolute left-0 right-0 top-[calc(100%+8px)] z-50 max-h-80 overflow-y-auto rounded-[var(--radius-lg)] bg-[var(--color-bg-elevated)] ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-lg)] divide-y divide-[var(--color-border-subtle)]"
            >
              {visibleHits.length === 0 ? (
                <p className="px-4 py-6 text-center text-[13px] text-[var(--color-text-muted)]">
                  No matches for &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                visibleHits.map((hit, idx) => (
                  <button
                    key={`${hit.itemKind}-${hit.itemId}`}
                    type="button"
                    role="option"
                    aria-selected={idx === activeHitIdx}
                    onMouseEnter={() => setActiveHitIdx(idx)}
                    onClick={() => {
                      onSelectSearchHit?.(hit);
                      setSearchOpen(false);
                    }}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-2.5 text-left transition-colors ${
                      idx === activeHitIdx ? 'bg-[var(--color-primary-subtle)]' : 'hover:bg-[var(--color-bg-subtle)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-[var(--color-text-primary)]">{hit.title}</p>
                      {hit.excerpt && (
                        <p className="mt-0.5 truncate font-mono text-[11.5px] text-[var(--color-text-secondary)]">
                          {hit.excerpt}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 rounded-[5px] bg-[var(--color-bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium capitalize text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-subtle)]">
                      {hit.itemKind}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex md:hidden min-w-0">
        <select
          aria-label="Navigate section"
          value={activeTab}
          onChange={(e) => setActiveTab(e.target.value as NavTab)}
          className="h-9 max-w-[132px] rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] px-2.5 text-[13px] font-medium shadow-[var(--shadow-surface-xs)]"
        >
          {MOBILE_NAV_OPTIONS.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {isRecording && (
          <button
            type="button"
            onClick={() => setActiveTab('recordings')}
            className="inline-flex h-8.5 items-center gap-2 rounded-full bg-[var(--color-error-subtle)] px-3 font-mono text-[12px] font-semibold tabular-nums text-[var(--color-error-text)] ring-1 ring-[var(--color-error-border)] transition-opacity hover:opacity-90"
          >
            <span className="h-2 w-2 rounded-full bg-[var(--color-error)] animate-pulse" />
            {recordingState?.status === 'paused' ? 'Paused' : formatDurationMs(recordingState?.elapsedMs ?? 0)}
          </button>
        )}
        <Button variant="ghost" size="sm" onClick={onOpenQuickLauncher} aria-label="Open Quick Launcher" title="Quick Launcher (Ctrl+Alt+P)">
          <Command className="h-4 w-4" />
          <span className="hidden lg:inline">Actions</span>
        </Button>
        {settings.general.showTrayIcon && (
          <Button variant="secondary" size="sm" onClick={onToggleTopPanel} aria-label="Toggle Ubuntu Top Panel Menu" data-testid="top-panel-trigger">
            <Monitor className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Top Panel</span>
          </Button>
        )}
        <Button variant="ghost" size="icon" aria-label="Toggle Light or Dark theme" onClick={onToggleTheme}>
          {settings.general.theme === 'dark' ? <Sun className="h-[17px] w-[17px]" /> : <Moon className="h-[17px] w-[17px]" />}
        </Button>
        <Button variant="primary" size="sm" onClick={onStartCapture} data-testid="topbar-capture-btn">
          <Camera className="h-3.5 w-3.5" />
          <span>Capture</span>
        </Button>
      </div>
    </header>
  );
}
