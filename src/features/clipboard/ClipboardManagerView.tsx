import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  ChevronDown,
  Clipboard,
  Copy,
  Download,
  Layers,
  Merge,
  MoreHorizontal,
  Pin,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppSettings, ClipboardItem, SnippetItem } from '../../shared/contracts';
import {
  consumePasteStackHead,
  expandSmartSnippet,
  movePasteStackItem,
  parseSnippetPlaceholders,
  type PasteStackEntry,
  type PasteStackMode,
} from '../../shared/smartFeatures';
import { ShortcutRecorderInput } from '../../components/ui/ShortcutRecorderInput';
import { Button, EmptyState } from '../../components/ui/Primitives';
import type { ToolSettingsKind } from '../settings/ToolSettingsModal';
import { ClipboardInspector } from './ClipboardInspector';
import { SnippetFormModal } from './SnippetFormModal';
import { PasteStackDrawer } from './PasteStackDrawer';

const COLLECTION_TABS = ['All', 'Work', 'Code', 'Links', 'Design', 'Images', 'Notes', 'General'];

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
    if (diffMin < 1) return 'now';
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export const ClipboardManagerView = React.memo(function ClipboardManagerView({
  items,
  snippets,
  settings,
  initialTab = 'history',
  onAddClipboard,
  onUpdateClipboard,
  onDeleteClipboard,
  onClearClipboard,
  onMergeClipboard,
  onImportClipboard,
  onToggleMonitoring,
  onCreateSnippet,
  onDeleteSnippet,
  onOpenToolSettings,
  onNotify,
}: {
  items: ClipboardItem[];
  snippets: SnippetItem[];
  settings: AppSettings;
  initialTab?: 'history' | 'snippets';
  onAddClipboard: (payload: { textContent: string; sourceApp?: string; collectionName?: string; ttlMinutes?: number; forceSave?: boolean }) => Promise<void>;
  onUpdateClipboard: (id: string, patch: Partial<ClipboardItem>) => Promise<void>;
  onDeleteClipboard: (id: string) => Promise<void>;
  onClearClipboard: (keepPinned: boolean) => Promise<void>;
  onMergeClipboard: (ids: string[]) => Promise<void>;
  onImportClipboard: (items: Array<{ textContent: string; sourceApp?: string; collectionName?: string; notes?: string }>) => Promise<void>;
  onToggleMonitoring: () => Promise<void>;
  onCreateSnippet: (payload: { title: string; content: string; shortcut?: string; category?: string }) => Promise<void>;
  onDeleteSnippet: (id: string) => Promise<void>;
  onOpenToolSettings?: (tool: ToolSettingsKind) => void;
  onQuickOpenClipboard?: () => void;
  onQuickStartCapture?: () => void;
  onQuickStartRecording?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'history' | 'snippets'>(initialTab);
  const [search, setSearch] = useState('');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [collectionTab, setCollectionTab] = useState<string>('All');
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showManageMenu, setShowManageMenu] = useState(false);
  const [newClipText, setNewClipText] = useState('');
  const [ttlMinutes, setTtlMinutes] = useState<number>(0);
  const filterRef = useRef<HTMLDivElement | null>(null);
  const manageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showFilters && !showManageMenu) return;
    const onDown = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) setShowFilters(false);
      if (manageRef.current && !manageRef.current.contains(e.target as Node)) setShowManageMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setShowFilters(false); setShowManageMenu(false); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showFilters, showManageMenu]);

  const activeFilterCount = (pinnedOnly ? 1 : 0) + (collectionTab !== 'All' ? 1 : 0);

  const [snipTitle, setSnipTitle] = useState('');
  const [snipContent, setSnipContent] = useState('');
  const [snipShortcut, setSnipShortcut] = useState('');
  const [activeSnippetForm, setActiveSnippetForm] = useState<SnippetItem | null>(null);
  const [pasteStack, setPasteStack] = useState<PasteStackEntry[]>(() => {
    try {
      const raw = window.localStorage.getItem('omnicapture.clipboard.pasteStack');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PasteStackEntry[]) : [];
    } catch {
      return [];
    }
  });
  const [stackMode, setStackMode] = useState<PasteStackMode>(() => {
    try {
      const raw = window.localStorage.getItem('omnicapture.clipboard.pasteStackMode');
      if (raw === 'repeat' || raw === 'cycle' || raw === 'consume') return raw;
    } catch { /* ignore */ }
    return 'consume';
  });
  const [lastCopiedLabel, setLastCopiedLabel] = useState<string | null>(null);
  const [inspectorMode, setInspectorMode] = useState<'preview' | 'stack'>('preview');

  useEffect(() => {
    try {
      window.localStorage.setItem('omnicapture.clipboard.pasteStack', JSON.stringify(pasteStack));
    } catch {
      // If oversized image data URLs exceed localStorage quota, persist without inline image bytes
      try {
        const slim = pasteStack.map(({ imageDataUrl: _img, ...rest }) => rest);
        window.localStorage.setItem('omnicapture.clipboard.pasteStack', JSON.stringify(slim));
      } catch { /* ignore */ }
    }
  }, [pasteStack]);

  useEffect(() => {
    try {
      window.localStorage.setItem('omnicapture.clipboard.pasteStackMode', stackMode);
    } catch { /* ignore */ }
  }, [stackMode]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (collectionTab !== 'All' && item.collectionName !== collectionTab) return false;
      if (pinnedOnly && !item.isFavorite && !item.isPinned) return false;
      if (!q) return true;
      return (
        item.textContent.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q) ||
        item.sourceApp.toLowerCase().includes(q) ||
        item.collectionName.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, search, pinnedOnly, collectionTab]);

  const selected = filtered.find((i) => i.id === selectedId) ?? filtered[0] ?? null;
  const allFilteredChecked = filtered.length > 0 && filtered.every((i) => checkedIds.includes(i.id));

  const writeToSystemClipboard = async (text: string, imageDataUrl?: string): Promise<boolean> => {
    if (imageDataUrl && window.omniDesktop?.copyImageDataUrl) {
      return Boolean(await window.omniDesktop.copyImageDataUrl(imageDataUrl));
    }
    const finalText = settings.clipboard.pasteAsPlainTextDefault ? text.replace(/\r\n/g, '\n') : text;
    if (window.omniDesktop?.copyText) {
      return Boolean(await window.omniDesktop.copyText(finalText));
    }
    try {
      await navigator.clipboard?.writeText(finalText);
      return true;
    } catch {
      return false;
    }
  };

  const handleCopyItem = async (text: string, label?: string, imageDataUrl?: string) => {
    const ok = await writeToSystemClipboard(text, imageDataUrl);
    onNotify(ok ? (label ?? 'Copied to clipboard.') : 'Could not access system clipboard.');
  };

  const handleAddToStack = (item: ClipboardItem) => {
    setPasteStack((prev) => [
      ...prev,
      {
        id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        clipboardId: item.id,
        label: (item.textContent || 'Image').slice(0, 42),
        textContent: item.textContent,
        imageDataUrl: item.imageDataUrl || undefined,
        contentType: item.contentType,
        pasteCount: 0,
        lockedRepeat: false,
      },
    ]);
    setInspectorMode('stack');
    onNotify('Added item to Paste Stack.');
  };

  const handleBatchCopy = async () => {
    const chosen = filtered.filter((i) => checkedIds.includes(i.id));
    if (chosen.length === 0) return;
    await handleCopyItem(chosen.map((i) => i.textContent).join('\n'), `Copied ${chosen.length} selected items.`);
  };

  const handleBatchPin = async () => {
    const chosen = filtered.filter((i) => checkedIds.includes(i.id));
    if (chosen.length === 0) return;
    const targetPin = chosen.some((i) => !i.isPinned);
    await Promise.all(chosen.map((i) => onUpdateClipboard(i.id, { isPinned: targetPin })));
    onNotify(targetPin ? `Pinned ${chosen.length} items.` : `Unpinned ${chosen.length} items.`);
  };

  const handleBatchQueue = () => {
    const chosen = filtered.filter((i) => checkedIds.includes(i.id));
    if (chosen.length === 0) return;
    setPasteStack((prev) => [
      ...prev,
      ...chosen.map((item) => ({
        id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        clipboardId: item.id,
        label: (item.textContent || 'Image').slice(0, 42),
        textContent: item.textContent,
        imageDataUrl: item.imageDataUrl || undefined,
        contentType: item.contentType,
        pasteCount: 0,
        lockedRepeat: false,
      })),
    ]);
    setInspectorMode('stack');
    setCheckedIds([]);
    onNotify(`Queued ${chosen.length} items into Paste Stack.`);
  };

  const handleBatchDelete = async () => {
    const ids = [...checkedIds];
    if (ids.length === 0) return;
    await Promise.all(ids.map((id) => onDeleteClipboard(id)));
    setCheckedIds([]);
    onNotify(`Deleted ${ids.length} items.`);
  };

  const handlePasteNextFromStack = async () => {
    const { popped, nextStack } = consumePasteStackHead(pasteStack, stackMode);
    if (!popped) return;
    const copied = await writeToSystemClipboard(popped.textContent, popped.imageDataUrl);
    if (!copied) {
      onNotify('Could not copy top stack item to system clipboard.');
      return;
    }
    setPasteStack(nextStack);
    setLastCopiedLabel(popped.imageDataUrl ? (popped.textContent || 'Image') : popped.textContent.replace(/\s+/g, ' ').slice(0, 48));
    onNotify(
      popped.lockedRepeat || stackMode === 'repeat'
        ? `Copied top item (repeat #${popped.pasteCount}).`
        : stackMode === 'cycle'
          ? `Copied & rotated to bottom (#${popped.pasteCount}).`
          : nextStack.length === 0
            ? 'Copied last item from stack.'
            : `Copied & popped item (${nextStack.length} left).`,
    );
  };

  const handleSnippetCopyClick = (snip: SnippetItem) => {
    const fields = parseSnippetPlaceholders(snip.content);
    if (fields.length > 0) {
      setActiveSnippetForm(snip);
      return;
    }
    const latestClip = items[0]?.textContent ?? '';
    void handleCopyItem(expandSmartSnippet(snip.content, {}, latestClip));
  };

  const handleExportJson = () => {
    const exportable = items.filter((i) => !i.isSensitive).map((i) => ({
      contentType: i.contentType, textContent: i.textContent, sourceApp: i.sourceApp,
      collectionName: i.collectionName, notes: i.notes, tags: i.tags,
    }));
    const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omnicapture_clipboard_${Date.now()}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(`Exported ${exportable.length} clipboard items.`);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '[]'));
        if (Array.isArray(parsed)) void onImportClipboard(parsed);
      } catch {
        onNotify('Invalid JSON clipboard export file.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-7">
      {/* Clean single-row header — no duplicate quick-tool bar stealing whitespace */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-5">
          <h1 className="font-[var(--font-display)] text-[length:var(--text-h1)] font-semibold tracking-[-0.03em] text-[var(--color-text-primary)]">
            Clipboard
          </h1>
          <div className="inline-flex items-center gap-1 rounded-[11px] bg-[var(--color-bg-surface)] p-1 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)]">
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`rounded-[8px] px-3.5 py-1.5 text-[13px] font-medium transition-all ${
                tab === 'history'
                  ? 'bg-[var(--color-bg-subtle)] text-[var(--color-text-primary)] shadow-xs'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              History <span className="ml-1 font-mono text-[11px] tabular-nums opacity-70">{items.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('snippets')}
              className={`rounded-[8px] px-3.5 py-1.5 text-[13px] font-medium transition-all ${
                tab === 'snippets'
                  ? 'bg-[var(--color-bg-subtle)] text-[var(--color-text-primary)] shadow-xs'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Snippets <span className="ml-1 font-mono text-[11px] tabular-nums opacity-70">{snippets.length}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onToggleMonitoring()}
            className="inline-flex h-8.5 items-center gap-2 rounded-full bg-[var(--color-bg-surface)] px-3 text-[12px] font-medium text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)] transition-colors hover:text-[var(--color-text-primary)]"
          >
            <span className={`h-2 w-2 rounded-full ${settings.clipboard.monitoringEnabled ? 'bg-[var(--color-success)]' : 'bg-[var(--color-text-disabled)]'}`} />
            {settings.clipboard.monitoringEnabled ? 'Live' : 'Paused'}
          </button>
          {onOpenToolSettings && (
            <Button variant="ghost" size="sm" onClick={() => onOpenToolSettings('clipboard')} data-testid="clipboard-settings-btn" aria-label="Clipboard Preferences">
              <Settings className="h-3.5 w-3.5" />
              Preferences
            </Button>
          )}
        </div>
      </div>

      {tab === 'history' ? (
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 items-start">
          {/* LEFT PANE: Ultra-calm Raycast/Maccy-grade scannable queue */}
          <div className="lg:col-span-5 flex flex-col rounded-[20px] bg-[var(--color-bg-surface)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)]">
            {/* Minimal 1-row search + Filter popover + Add button */}
            <div className="flex items-center gap-2 px-4 pt-4 pb-3">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-muted)]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search clipboard…"
                  aria-label="Filter clipboard items"
                  className="h-9.5 w-full rounded-[11px] bg-[var(--color-bg-canvas)]/80 pl-9 pr-3 text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-subtle)] transition-colors focus:bg-[var(--color-bg-canvas)] focus:ring-[var(--color-primary-border)] focus:outline-none"
                />
              </div>

              <div ref={filterRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  aria-expanded={showFilters}
                  aria-label="Filter clipboard by type"
                  className={`inline-flex h-9.5 items-center gap-1.5 rounded-[11px] px-3 text-[12px] font-medium ring-1 transition-colors ${
                    activeFilterCount > 0 || showFilters
                      ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] ring-[var(--color-primary-border)]'
                      : 'bg-[var(--color-bg-canvas)]/80 text-[var(--color-text-secondary)] ring-[var(--color-border-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {activeFilterCount > 0 && <span className="font-mono text-[11px]">{activeFilterCount}</span>}
                </button>

                {showFilters && (
                  <div className="modal-enter absolute right-0 top-11 z-30 w-60 rounded-[14px] bg-[var(--color-bg-elevated)] p-3.5 ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-lg)] space-y-3">
                    <button
                      type="button"
                      onClick={() => setPinnedOnly((v) => !v)}
                      className={`flex w-full items-center justify-between rounded-[10px] px-3 py-2 text-[12.5px] font-medium transition-colors ${
                        pinnedOnly
                          ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] ring-1 ring-[var(--color-primary-border)]'
                          : 'bg-[var(--color-bg-canvas)]/75 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Pin className="h-3.5 w-3.5" />
                        Pinned only
                      </span>
                      <span className={`h-2 w-2 rounded-full ${pinnedOnly ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-border-strong)]'}`} />
                    </button>

                    <div className="space-y-1.5 border-t border-[var(--color-border-subtle)] pt-3">
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">Collection</p>
                      <div className="flex flex-wrap gap-1">
                        {COLLECTION_TABS.map((col) => (
                          <button
                            key={col}
                            type="button"
                            onClick={() => setCollectionTab(col)}
                            className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                              collectionTab === col
                                ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] ring-1 ring-[var(--color-primary-border)]'
                                : 'bg-[var(--color-bg-canvas)]/80 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                            }`}
                          >
                            {col}
                          </button>
                        ))}
                      </div>
                    </div>

                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => { setPinnedOnly(false); setCollectionTab('All'); }}
                        className="w-full rounded-[8px] py-1 text-[11.5px] font-medium text-[var(--color-primary-text)] hover:bg-[var(--color-primary-subtle)]"
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                title="Add new clipboard entry"
                aria-label="Add new clipboard entry"
                className={`flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-[11px] ring-1 transition-colors ${
                  showAddForm
                    ? 'bg-[var(--color-primary)] text-white ring-[var(--color-primary)]'
                    : 'bg-[var(--color-bg-canvas)]/80 text-[var(--color-text-secondary)] ring-[var(--color-border-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {showAddForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              </button>
            </div>

            {/* Active filter chip only when a filter is actually applied */}
            {activeFilterCount > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2.5 text-[11px]">
                {pinnedOnly && (
                  <button
                    type="button"
                    onClick={() => setPinnedOnly(false)}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary-subtle)] px-2 py-0.5 font-medium text-[var(--color-primary-text)]"
                  >
                    Pinned
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
                {collectionTab !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setCollectionTab('All')}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--color-primary-subtle)] px-2 py-0.5 font-medium text-[var(--color-primary-text)]"
                  >
                    {collectionTab}
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            )}

            {/* Collapsible compact Add form */}
            {showAddForm && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newClipText.trim()) return;
                  void onAddClipboard({
                    textContent: newClipText, sourceApp: 'Manual Entry',
                    collectionName: collectionTab === 'All' ? undefined : collectionTab,
                    ttlMinutes: ttlMinutes > 0 ? ttlMinutes : undefined, forceSave: true,
                  }).then(() => { setNewClipText(''); setShowAddForm(false); });
                }}
                className="flex flex-wrap items-center gap-2 border-y border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)]/55 px-4 py-3"
              >
                <input
                  type="text"
                  autoFocus
                  value={newClipText}
                  onChange={(e) => setNewClipText(e.target.value)}
                  placeholder="Paste text, URL, code, or #hex…"
                  aria-label="New clipboard entry"
                  className="h-9 flex-1 min-w-[160px] rounded-[9px] bg-[var(--color-bg-surface)] px-3 text-[12.5px] ring-1 ring-[var(--color-border-default)] focus:ring-[var(--color-primary)] focus:outline-none"
                />
                <select aria-label="Expiration TTL" value={ttlMinutes} onChange={(e) => setTtlMinutes(Number(e.target.value))} className="h-9 rounded-[9px] bg-[var(--color-bg-surface)] px-2 text-[12px]">
                  <option value={0}>Keep</option>
                  <option value={5}>5m</option>
                  <option value={60}>1h</option>
                </select>
                <Button type="submit" variant="primary" size="sm">Save</Button>
              </form>
            )}

            {/* Batch bar appears strictly when items are checked */}
            {checkedIds.length > 0 && (
              <div className="mx-3 mb-2 flex flex-wrap items-center justify-between gap-1.5 rounded-[11px] bg-[var(--color-primary-subtle)] px-3 py-2 text-[11.5px] ring-1 ring-[var(--color-primary-border)]">
                <span className="font-semibold text-[var(--color-primary-text)]">{checkedIds.length} selected</span>
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" onClick={() => void handleBatchCopy()} className="rounded-[6px] bg-[var(--color-bg-surface)] px-2 py-1 font-medium text-[var(--color-text-primary)] hover:opacity-90">Copy</button>
                  <button type="button" onClick={() => void handleBatchPin()} className="rounded-[6px] bg-[var(--color-bg-surface)] px-2 py-1 font-medium text-[var(--color-text-primary)] hover:opacity-90">Pin</button>
                  <button type="button" onClick={handleBatchQueue} className="rounded-[6px] bg-[var(--color-bg-surface)] px-2 py-1 font-medium text-[var(--color-text-primary)] hover:opacity-90">Queue</button>
                  {checkedIds.length >= 2 && (
                    <button type="button" onClick={() => void onMergeClipboard(checkedIds).then(() => setCheckedIds([]))} className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--color-primary)] px-2 py-1 font-medium text-white">
                      <Merge className="h-3 w-3" />
                      Merge
                    </button>
                  )}
                  <button type="button" onClick={() => void handleBatchDelete()} className="rounded-[6px] bg-[var(--color-error-subtle)] px-2 py-1 font-medium text-[var(--color-error-text)]">Delete</button>
                  <button type="button" onClick={() => setCheckedIds([])} aria-label="Clear selection" className="rounded p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"><X className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            )}

            {/* Ultra-clean scannable rows: content + type icon + quiet time only */}
            {filtered.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={<Clipboard className="h-5 w-5" />} title="No entries" description="Try another search or click + to add one." />
              </div>
            ) : (
              <div className="max-h-[560px] overflow-y-auto px-2.5 pb-3 space-y-0.5">
                {filtered.map((item) => {
                  const isSelected = selected?.id === item.id;
                  const isChecked = checkedIds.includes(item.id);
                  const hasBatchSelection = checkedIds.length > 0;
                  const isCodeLike = item.contentType === 'code' || item.contentType === 'color';
                  return (
                    <div
                      key={item.id}
                      className={`cv-row group relative flex items-center gap-3 rounded-[12px] px-3 py-2.5 transition-colors ${
                        isSelected
                          ? 'bg-[var(--color-primary-subtle)] ring-1 ring-[var(--color-primary-border)]'
                          : isChecked
                            ? 'bg-[var(--color-bg-subtle)]'
                            : 'hover:bg-[var(--color-bg-subtle)]/70'
                      }`}
                    >
                      {/* Leading checkbox appears cleanly only on hover or multi-select (swatch dot shown solely for hex colors) */}
                      {(hasBatchSelection || isChecked || item.contentType === 'color') ? (
                        <div className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                          {item.contentType === 'color' && !hasBatchSelection && !isChecked && (
                            <span
                              className="h-3.5 w-3.5 rounded-[4px] ring-1 ring-[var(--color-border-strong)] group-hover:opacity-0"
                              style={{ backgroundColor: item.textContent.trim() }}
                            />
                          )}
                          <label className={`absolute inset-0 flex cursor-pointer items-center justify-center transition-opacity ${hasBatchSelection || isChecked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}`}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => setCheckedIds((prev) => (e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)))}
                              aria-label={`Select ${item.id} for batch action`}
                              className="peer h-3.5 w-3.5 appearance-none rounded-[4px] border border-[var(--color-border-strong)] bg-[var(--color-bg-canvas)] transition-colors checked:border-[var(--color-primary)] checked:bg-[var(--color-primary)]"
                            />
                            <svg
                              viewBox="0 0 12 12"
                              fill="none"
                              aria-hidden="true"
                              className="pointer-events-none absolute h-2.5 w-2.5 text-white opacity-0 transition-opacity peer-checked:opacity-100"
                            >
                              <path d="M2.5 6.2L5 8.7L9.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </label>
                        </div>
                      ) : (
                        <label className="relative hidden h-4 w-4 shrink-0 cursor-pointer items-center justify-center group-hover:flex group-focus-within:flex">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => setCheckedIds((prev) => (e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)))}
                            aria-label={`Select ${item.id} for batch action`}
                            className="peer h-3.5 w-3.5 appearance-none rounded-[4px] border border-[var(--color-border-strong)] bg-[var(--color-bg-canvas)] transition-colors checked:border-[var(--color-primary)] checked:bg-[var(--color-primary)]"
                          />
                          <svg
                            viewBox="0 0 12 12"
                            fill="none"
                            aria-hidden="true"
                            className="pointer-events-none absolute h-2.5 w-2.5 text-white opacity-0 transition-opacity peer-checked:opacity-100"
                          >
                            <path d="M2.5 6.2L5 8.7L9.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </label>
                      )}

                      <button type="button" onClick={() => { setSelectedId(item.id); setInspectorMode('preview'); }} className="flex-1 min-w-0 text-left">
                        {item.imageDataUrl ? (
                          <div className="flex items-center gap-2.5">
                            <img src={item.imageDataUrl} alt="Copied image preview" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-9 w-14 rounded-[6px] object-cover bg-[var(--color-bg-canvas)] ring-1 ring-[var(--color-border-subtle)]" />
                            <span className="truncate text-[12.5px] text-[var(--color-text-secondary)]">{item.textContent || 'Image'}</span>
                          </div>
                        ) : (
                          <p
                            className={`line-clamp-1 text-[13.5px] leading-[1.45] text-[var(--color-text-primary)] ${
                              isCodeLike ? 'font-mono text-[12.5px]' : 'font-sans'
                            }`}
                          >
                            {item.textContent}
                          </p>
                        )}
                      </button>

                      {/* Quiet status indicators / timestamp at rest; quick actions strictly on hover */}
                      <div className="flex items-center gap-1 shrink-0">
                        <div className="flex items-center gap-1 group-hover:hidden group-focus-within:hidden">
                          {item.isPinned && <Pin className="h-3 w-3 text-[var(--color-primary)] fill-current" />}
                          {item.isFavorite && <Star className="h-3 w-3 text-amber-500 fill-amber-400" />}
                          {item.isSensitive && <AlertTriangle className="h-3 w-3 text-[var(--color-warning-text)]" />}
                          <span className="font-mono text-[10.5px] tabular-nums text-[var(--color-text-muted)]/75">
                            {formatShortTime(item.createdAt)}
                          </span>
                        </div>
                        <div className="hidden items-center gap-0.5 group-hover:flex group-focus-within:flex">
                          <button type="button" title="Copy" aria-label={`Copy ${item.id}`} onClick={() => void handleCopyItem(item.textContent, undefined, item.imageDataUrl || undefined)} className="rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)]"><Copy className="h-3.5 w-3.5" /></button>
                          <button type="button" title="Pin" aria-label={`Pin ${item.id}`} onClick={() => void onUpdateClipboard(item.id, { isPinned: !item.isPinned })} className="rounded-[6px] p-1 hover:bg-[var(--color-bg-surface)]"><Pin className={`h-3.5 w-3.5 ${item.isPinned ? 'text-[var(--color-primary)] fill-current' : 'text-[var(--color-text-muted)]'}`} /></button>
                          <button type="button" title="Queue in Paste Stack" aria-label={`Queue ${item.id} in Paste Stack`} onClick={() => handleAddToStack(item)} className="rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-primary-text)]"><Layers className="h-3.5 w-3.5" /></button>
                          <button type="button" title="Delete" aria-label={`Delete ${item.id}`} onClick={() => void onDeleteClipboard(item.id)} className="rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Ultra-quiet footer: count + single Manage dropdown */}
            <div className="flex items-center justify-between gap-2 rounded-b-[20px] border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)]/45 px-4 py-2.5 text-[11.5px] text-[var(--color-text-muted)]">
              <span className="tabular-nums">{filtered.length} {filtered.length === 1 ? 'item' : 'items'}</span>
              <div ref={manageRef} className="relative">
                <button
                  type="button"
                  onClick={() => setShowManageMenu((v) => !v)}
                  aria-expanded={showManageMenu}
                  className="inline-flex items-center gap-1 rounded-[7px] px-2 py-1 font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                >
                  <MoreHorizontal className="h-3.5 w-3.5" />
                  Manage
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </button>
                {showManageMenu && (
                  <div className="modal-enter absolute bottom-9 right-0 z-30 w-44 rounded-[12px] bg-[var(--color-bg-elevated)] p-1.5 ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-lg)] text-[12.5px]">
                    <button
                      type="button"
                      onClick={() => { setCheckedIds(allFilteredChecked ? [] : filtered.map((i) => i.id)); setShowManageMenu(false); }}
                      className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                    >
                      <CheckSquare className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                      {allFilteredChecked ? 'Deselect all' : 'Select all'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { handleExportJson(); setShowManageMenu(false); }}
                      className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]"
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                      Export JSON
                    </button>
                    <label className="flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[var(--color-text-primary)] hover:bg-[var(--color-bg-subtle)]">
                      <Upload className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                      Import JSON
                      <input type="file" accept="application/json" onChange={(e) => { handleImportJson(e); setShowManageMenu(false); }} className="hidden" />
                    </label>
                    <div className="my-1 border-t border-[var(--color-border-subtle)]" />
                    <button
                      type="button"
                      onClick={() => { void onClearClipboard(true); setShowManageMenu(false); }}
                      className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-left text-[var(--color-error-text)] hover:bg-[var(--color-error-subtle)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear unpinned
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Unobstructed Preview (Paste Stack tabs appear only when active) */}
          <div className="lg:col-span-7 lg:sticky lg:top-20 space-y-4">
            {(inspectorMode === 'stack' || pasteStack.length > 0) && (
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-[11px] bg-[var(--color-bg-surface)] p-1 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)]">
                  <button
                    type="button"
                    onClick={() => setInspectorMode('preview')}
                    className={`rounded-[8px] px-3.5 py-1.5 text-[12.5px] font-medium transition-all ${
                      inspectorMode === 'preview' ? 'bg-[var(--color-bg-subtle)] text-[var(--color-text-primary)] shadow-xs' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorMode('stack')}
                    className={`inline-flex items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-[12.5px] font-medium transition-all ${
                      inspectorMode === 'stack' ? 'bg-[var(--color-bg-subtle)] text-[var(--color-text-primary)] shadow-xs' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Paste Stack <span className="font-mono text-[11px] opacity-70">{pasteStack.length}</span>
                  </button>
                </div>
              </div>
            )}

            {inspectorMode === 'stack' ? (
              <PasteStackDrawer
                stack={pasteStack}
                mode={stackMode}
                lastCopiedLabel={lastCopiedLabel}
                onModeChange={setStackMode}
                onPasteNext={() => void handlePasteNextFromStack()}
                onMove={(from, to) => setPasteStack((prev) => movePasteStackItem(prev, from, to))}
                onToggleLock={(id) => setPasteStack((prev) => prev.map((item) => (item.id === id ? { ...item, lockedRepeat: !item.lockedRepeat } : item)))}
                onRemove={(id) => setPasteStack((prev) => prev.filter((item) => item.id !== id))}
                onClear={() => { setPasteStack([]); setLastCopiedLabel(null); }}
                onClose={() => setInspectorMode('preview')}
              />
            ) : selected ? (
              <ClipboardInspector
                selected={selected}
                stackCount={pasteStack.length}
                onCopy={(t, img) => handleCopyItem(t, undefined, img)}
                onUpdateClipboard={onUpdateClipboard}
                onDeleteClipboard={onDeleteClipboard}
                onAddToStack={handleAddToStack}
                onOpenStack={() => setInspectorMode('stack')}
                onNotify={onNotify}
              />
            ) : (
              <div className="rounded-[20px] bg-[var(--color-bg-surface)] p-12 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] text-center text-[13.5px] text-[var(--color-text-muted)]">
                Select an item from the queue to inspect, edit, or transform.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!snipTitle.trim() || !snipContent.trim()) return;
              void onCreateSnippet({ title: snipTitle.trim(), content: snipContent, shortcut: snipShortcut.trim() }).then(() => {
                setSnipTitle(''); setSnipContent(''); setSnipShortcut(''); onNotify('Saved snippet.');
              });
            }}
            className="lg:col-span-5 lg:sticky lg:top-20 space-y-5 rounded-[20px] bg-[var(--color-bg-surface)] p-7 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)]"
          >
            <h3 className="font-[var(--font-display)] text-[17px] font-semibold tracking-[-0.015em] text-[var(--color-text-primary)]">New Snippet</h3>
            <label className="block space-y-1.5"><span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Title</span><input type="text" required value={snipTitle} onChange={(e) => setSnipTitle(e.target.value)} placeholder="e.g. Bug Reproduction Header" className="h-10 w-full rounded-[11px] bg-[var(--color-bg-canvas)]/80 px-3.5 text-[13px] ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-canvas)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none" /></label>
            <ShortcutRecorderInput
              label="Shortcut Key"
              description="Click and press a key combo to assign a snippet shortcut."
              value={snipShortcut}
              defaultValue=""
              testId="snippet-shortcut-recorder"
              onChange={(combo) => setSnipShortcut(combo)}
            />
            <div className="space-y-2.5">
              <label className="block space-y-1.5"><span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Template</span><textarea rows={5} required value={snipContent} onChange={(e) => setSnipContent(e.target.value)} placeholder="Use {{date}}, {{clipboard}}, {{name|Team}}, {{env:Staging|Production}}…" className="w-full rounded-[12px] bg-[var(--color-bg-canvas)]/80 p-3.5 font-mono text-[12.5px] leading-relaxed ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-canvas)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none" /></label>
              <div className="flex flex-wrap items-center gap-1.5">
                {['{{date}}', '{{clipboard}}', '{{name|Team}}', '{{env:Staging|Production}}'].map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => setSnipContent((prev) => (prev ? `${prev} ${tok}` : tok))}
                    className="rounded-[7px] bg-[var(--color-bg-canvas)]/80 px-2.5 py-1 font-mono text-[11px] text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                  >
                    + {tok}
                  </button>
                ))}
              </div>
            </div>
            <Button type="submit" variant="primary" size="md"><Plus className="h-4 w-4" />Save Snippet</Button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            {snippets.map((snip) => {
              const hasForm = parseSnippetPlaceholders(snip.content).length > 0;
              return (
                <div key={snip.id} className="rounded-[20px] bg-[var(--color-bg-surface)] p-6 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] space-y-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h4 className="font-[var(--font-display)] text-[15px] font-semibold text-[var(--color-text-primary)]">{snip.title}</h4>
                      <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">
                        {snip.category}{snip.shortcut ? ` · ${snip.shortcut}` : ''}{hasForm ? ' · Interactive Form' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => handleSnippetCopyClick(snip)}>
                        <Copy className="h-3.5 w-3.5" />
                        {hasForm ? 'Fill & Copy' : 'Copy'}
                      </Button>
                      <button type="button" aria-label={`Delete snippet ${snip.title}`} onClick={() => void onDeleteSnippet(snip.id)} className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap rounded-[12px] bg-[var(--color-bg-canvas)]/85 p-4 font-mono text-[12.5px] leading-relaxed text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)]">{snip.content}</pre>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeSnippetForm && (
        <SnippetFormModal
          snippet={activeSnippetForm}
          latestClipboardText={items[0]?.textContent ?? ''}
          onCopyExpanded={(text) => void handleCopyItem(text)}
          onClose={() => setActiveSnippetForm(null)}
        />
      )}
    </div>
  );
});
