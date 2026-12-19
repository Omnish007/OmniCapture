import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckSquare,
  Clipboard,
  Code2,
  Copy,
  Download,
  Layers,
  Link2,
  Merge,
  Palette,
  Pause,
  Pin,
  Play,
  Plus,
  Search,
  Settings,
  Star,
  Trash2,
  Type,
  Upload,
  Video,
  X,
} from 'lucide-react';
import type { AppSettings, ClipboardContentType, ClipboardItem, SnippetItem } from '../../shared/contracts';
import {
  consumePasteStackHead,
  expandSmartSnippet,
  movePasteStackItem,
  parseSnippetPlaceholders,
  type PasteStackEntry,
  type PasteStackMode,
} from '../../shared/smartFeatures';
import { ShortcutRecorderInput } from '../../components/ui/ShortcutRecorderInput';
import { Button, EmptyState, Kbd } from '../../components/ui/Primitives';
import type { ToolSettingsKind } from '../settings/ToolSettingsModal';
import { ClipboardInspector } from './ClipboardInspector';
import { SnippetFormModal } from './SnippetFormModal';
import { PasteStackDrawer } from './PasteStackDrawer';

const COLLECTION_TABS = ['All', 'Work', 'Code', 'Links', 'Design', 'Images', 'Notes', 'General'];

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
  onQuickOpenClipboard,
  onQuickStartCapture,
  onQuickStartRecording,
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
  const [typeFilter, setTypeFilter] = useState<'all' | 'favorites' | ClipboardContentType>('all');
  const [collectionTab, setCollectionTab] = useState<string>('All');
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newClipText, setNewClipText] = useState('');
  const [ttlMinutes, setTtlMinutes] = useState<number>(0);

  const [snipTitle, setSnipTitle] = useState('');
  const [snipContent, setSnipContent] = useState('');
  const [snipShortcut, setSnipShortcut] = useState('');
  const [activeSnippetForm, setActiveSnippetForm] = useState<SnippetItem | null>(null);
  const [pasteStack, setPasteStack] = useState<PasteStackEntry[]>([]);
  const [stackMode, setStackMode] = useState<PasteStackMode>('consume');
  const [inspectorMode, setInspectorMode] = useState<'preview' | 'stack'>('preview');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (collectionTab !== 'All' && item.collectionName !== collectionTab) return false;
      if (typeFilter === 'favorites' && !item.isFavorite && !item.isPinned) return false;
      if (typeFilter !== 'all' && typeFilter !== 'favorites' && item.contentType !== typeFilter) return false;
      if (!q) return true;
      return (
        item.textContent.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q) ||
        item.sourceApp.toLowerCase().includes(q) ||
        item.collectionName.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, search, typeFilter, collectionTab]);

  const selected = filtered.find((i) => i.id === selectedId) ?? filtered[0] ?? null;
  const allFilteredChecked = filtered.length > 0 && filtered.every((i) => checkedIds.includes(i.id));

  const handleCopyItem = async (text: string, label?: string) => {
    const finalText = settings.clipboard.pasteAsPlainTextDefault ? text.replace(/\r\n/g, '\n') : text;
    try { await navigator.clipboard?.writeText(finalText)?.catch(() => {}); } catch { /* Headless permission fallback */ }
    onNotify(label ?? 'Copied to clipboard.');
  };

  const handleAddToStack = (item: ClipboardItem) => {
    setPasteStack((prev) => [
      ...prev,
      {
        id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        clipboardId: item.id,
        label: item.textContent.slice(0, 42),
        textContent: item.textContent,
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
        label: item.textContent.slice(0, 42),
        textContent: item.textContent,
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
    setPasteStack(nextStack);
    try { await navigator.clipboard?.writeText(popped.textContent)?.catch(() => {}); } catch { /* Headless fallback */ }
    onNotify(
      popped.lockedRepeat || stackMode === 'repeat'
        ? `Copied top item (repeat #${popped.pasteCount}).`
        : stackMode === 'cycle'
          ? `Copied & rotated to bottom (#${popped.pasteCount}).`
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

  const renderTypeBadge = (item: ClipboardItem) => {
    if (item.contentType === 'code') return <Code2 className="h-3.5 w-3.5 text-[var(--color-accent-text)]" />;
    if (item.contentType === 'link') return <Link2 className="h-3.5 w-3.5 text-[var(--color-primary-text)]" />;
    if (item.contentType === 'color') {
      return <span className="h-3.5 w-3.5 rounded-[4px] border border-[var(--color-border-strong)]" style={{ backgroundColor: item.textContent.trim() }} />;
    }
    if (item.contentType === 'image') return <Palette className="h-3.5 w-3.5 text-[var(--color-info-text)]" />;
    return <Type className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />;
  };

  return (
    <div className="space-y-5">
      {/* Row 1: Calm unified header + integrated History/Snippets switch + core controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-[var(--font-display)] text-[length:var(--text-h1)] font-bold tracking-[-0.03em] text-[var(--color-text-primary)]">
            Clipboard
          </h1>
          <div className="inline-flex items-center gap-1 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-1 ring-1 ring-[var(--color-border-subtle)]">
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`rounded-[var(--radius-sm)] px-3.5 py-1 text-[13px] font-medium transition-colors ${
                tab === 'history' ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs' : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              History <span className="ml-1 font-mono text-[11px] opacity-65">{items.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('snippets')}
              className={`rounded-[var(--radius-sm)] px-3.5 py-1 text-[13px] font-medium transition-colors ${
                tab === 'snippets' ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs' : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Snippets <span className="ml-1 font-mono text-[11px] opacity-65">{snippets.length}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void onToggleMonitoring()}>
            {settings.clipboard.monitoringEnabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {settings.clipboard.monitoringEnabled ? 'Monitoring' : 'Paused'}
          </Button>
          {onOpenToolSettings && (
            <Button variant="secondary" size="sm" onClick={() => onOpenToolSettings('clipboard')} data-testid="clipboard-settings-btn">
              <Settings className="h-3.5 w-3.5" />
              Preferences
            </Button>
          )}
        </div>
      </div>

      {/* Row 2: Sleek compact quick-tool strip (saves vertical height vs bulky launcher cards) */}
      <div className="flex flex-wrap items-center gap-2">
        {([
          {
            id: 'clipboard' as ToolSettingsKind,
            label: 'Quick Clipboard',
            shortcut: settings.hotkeys.clipboardPopover,
            icon: Clipboard,
            onLaunch: onQuickOpenClipboard,
            accent: 'text-[var(--color-accent-text)]',
          },
          {
            id: 'capture' as ToolSettingsKind,
            label: 'Screenshot',
            shortcut: settings.hotkeys.captureRegion,
            icon: Camera,
            onLaunch: onQuickStartCapture,
            accent: 'text-[var(--color-primary-text)]',
          },
          {
            id: 'recording' as ToolSettingsKind,
            label: 'Recording',
            shortcut: settings.hotkeys.startRecording,
            icon: Video,
            onLaunch: onQuickStartRecording,
            accent: 'text-[var(--color-error-text)]',
          },
        ]).map(({ id, label, shortcut, icon: Icon, onLaunch, accent }) => (
          <div
            key={id}
            className="inline-flex items-center gap-1 rounded-[var(--radius-md)] bg-[var(--color-bg-surface)] py-1 pl-2.5 pr-1 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)] transition-colors hover:ring-[var(--color-border-default)]"
          >
            <button
              type="button"
              onClick={onLaunch}
              className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--color-text-primary)]"
            >
              <Icon className={`h-3.5 w-3.5 ${accent}`} />
              <span>{label}</span>
              <Kbd>{shortcut}</Kbd>
            </button>
            {onOpenToolSettings && (
              <button
                type="button"
                onClick={() => onOpenToolSettings(id)}
                title={`${label} preferences`}
                aria-label={`${label} preferences`}
                data-testid={`tool-gear-${id}`}
                className="flex h-6.5 w-6.5 items-center justify-center rounded-[7px] text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
              >
                <Settings className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>

      {tab === 'history' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          {/* LEFT PANE: Structured CopyQ-grade Queue */}
          <div className="lg:col-span-5 flex flex-col overflow-hidden rounded-[18px] bg-[var(--color-bg-surface)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)]">
            {/* Search & Utility bar */}
            <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] p-3">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-muted)]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search history…"
                  aria-label="Filter clipboard items"
                  className="h-8.5 w-full rounded-[9px] bg-[var(--color-bg-subtle)] pl-8 pr-2.5 text-[12.5px] ring-1 ring-transparent focus:bg-[var(--color-bg-surface)] focus:ring-[var(--color-primary-border)] focus:outline-none"
                />
              </div>
              <select
                value={typeFilter}
                aria-label="Filter clipboard by type"
                onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                className="h-8.5 rounded-[9px] bg-[var(--color-bg-subtle)] px-2.5 text-[12px]"
              >
                <option value="all">All</option>
                <option value="favorites">Pinned</option>
                <option value="text">Text</option>
                <option value="code">Code</option>
                <option value="link">Links</option>
                <option value="color">Colors</option>
                <option value="image">Images</option>
              </select>
              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                title="Add new clipboard entry"
                aria-label="Add new clipboard entry"
                className={`flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-[9px] transition-colors ${
                  showAddForm ? 'bg-[var(--color-primary)] text-white' : 'bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                {showAddForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              </button>
            </div>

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
                className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/55 p-3"
              >
                <input
                  type="text"
                  autoFocus
                  value={newClipText}
                  onChange={(e) => setNewClipText(e.target.value)}
                  placeholder="Paste text, URL, code, or #hex…"
                  aria-label="New clipboard entry"
                  className="h-8.5 flex-1 min-w-[160px] rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-2.5 text-[12.5px] focus:border-[var(--color-primary)] focus:outline-none"
                />
                <select aria-label="Expiration TTL" value={ttlMinutes} onChange={(e) => setTtlMinutes(Number(e.target.value))} className="h-8.5 rounded-[8px] bg-[var(--color-bg-surface)] px-2 text-[12px]">
                  <option value={0}>Keep</option>
                  <option value={5}>5m</option>
                  <option value={60}>1h</option>
                </select>
                <Button type="submit" variant="primary" size="sm">Save</Button>
              </form>
            )}

            {/* Slim collection strip */}
            <div className="flex items-center gap-0.5 overflow-x-auto border-b border-[var(--color-border-subtle)] px-2.5 py-1.5">
              {COLLECTION_TABS.map((col) => {
                const active = collectionTab === col;
                return (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setCollectionTab(col)}
                    className={`shrink-0 rounded-[7px] px-2 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]'
                        : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    {col}
                  </button>
                );
              })}
            </div>

            {/* Selection / Batch toolbar */}
            {checkedIds.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--color-primary-border)] bg-[var(--color-primary-subtle)] px-3 py-2 text-[11.5px]">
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
            ) : (
              <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/35 px-3 py-1.5 text-[11px] text-[var(--color-text-muted)]">
                <button
                  type="button"
                  onClick={() => setCheckedIds(allFilteredChecked ? [] : filtered.map((i) => i.id))}
                  className="inline-flex items-center gap-1.5 font-medium hover:text-[var(--color-text-primary)]"
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  Select all ({filtered.length})
                </button>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={handleExportJson} title="Export JSON" className="hover:text-[var(--color-text-primary)] inline-flex items-center gap-1"><Download className="h-3 w-3" />Export</button>
                  <label title="Import JSON" className="cursor-pointer hover:text-[var(--color-text-primary)] inline-flex items-center gap-1">
                    <Upload className="h-3 w-3" />Import
                    <input type="file" accept="application/json" onChange={handleImportJson} className="hidden" />
                  </label>
                  <button type="button" onClick={() => void onClearClipboard(true)} className="hover:text-[var(--color-error-text)]">Clear</button>
                </div>
              </div>
            )}

            {/* Compact scannable queue */}
            {filtered.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={<Clipboard className="h-5 w-5" />} title="No entries" description="Click + above to add a note or adjust filters." />
              </div>
            ) : (
              <div className="max-h-[540px] divide-y divide-[var(--color-border-subtle)] overflow-y-auto">
                {filtered.map((item, idx) => {
                  const isSelected = selected?.id === item.id;
                  const isChecked = checkedIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`cv-row group relative flex items-start gap-2.5 px-3 py-2.5 transition-colors ${
                        isSelected
                          ? 'bg-[var(--color-primary-subtle)]/75'
                          : isChecked
                            ? 'bg-[var(--color-bg-subtle)]'
                            : 'hover:bg-[var(--color-bg-subtle)]/60'
                      }`}
                    >
                      {isSelected && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--color-primary)]"
                        />
                      )}
                      <div className="flex flex-col items-center gap-1 pt-0.5 shrink-0">
                        <label className="relative flex h-3.5 w-3.5 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => setCheckedIds((prev) => (e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)))}
                            aria-label={`Select ${item.id} for batch action`}
                            className="peer h-3.5 w-3.5 appearance-none rounded-[4px] border border-[var(--color-border-strong)] bg-[var(--color-bg-canvas)] transition-colors checked:border-[var(--color-primary)] checked:bg-[var(--color-primary)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--color-primary)]"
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
                        {idx < 9 && (
                          <span className="font-mono text-[9.5px] leading-none text-[var(--color-text-muted)]">{idx + 1}</span>
                        )}
                      </div>

                      <button type="button" onClick={() => { setSelectedId(item.id); setInspectorMode('preview'); }} className="flex-1 min-w-0 text-left">
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--color-text-muted)]">
                          {renderTypeBadge(item)}
                          <span className="truncate font-medium text-[var(--color-text-secondary)]">{item.sourceApp}</span>
                          {item.isPinned && <Pin className="h-3 w-3 shrink-0 text-[var(--color-primary)] fill-current" />}
                          {item.isFavorite && <Star className="h-3 w-3 shrink-0 text-amber-500 fill-amber-400" />}
                          {item.isSensitive && <AlertTriangle className="h-3 w-3 shrink-0 text-[var(--color-warning-text)]" />}
                        </div>
                        {item.imageDataUrl ? (
                          <div className="mt-1.5 flex items-center gap-2.5">
                            <img src={item.imageDataUrl} alt="Copied image preview" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-9 w-14 rounded-[5px] object-cover bg-[var(--color-bg-subtle)] ring-1 ring-[var(--color-border-subtle)]" />
                            <span className="truncate text-[12px] text-[var(--color-text-secondary)]">{item.textContent || 'Captured Image'}</span>
                          </div>
                        ) : (
                          <p className="mt-1 line-clamp-2 font-mono text-[12px] leading-snug text-[var(--color-text-primary)] break-all">
                            {item.textContent}
                          </p>
                        )}
                      </button>

                      {/* Quiet hover-reveal row actions */}
                      <div className={`flex items-center gap-0.5 shrink-0 transition-opacity ${isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}>
                        <button type="button" title="Queue in Paste Stack" aria-label={`Queue ${item.id} in Paste Stack`} onClick={() => handleAddToStack(item)} className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-primary-text)]"><Layers className="h-3.5 w-3.5" /></button>
                        <button type="button" aria-label={`Copy ${item.id}`} onClick={() => void handleCopyItem(item.textContent)} className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)]"><Copy className="h-3.5 w-3.5" /></button>
                        <button type="button" aria-label={`Pin ${item.id}`} onClick={() => void onUpdateClipboard(item.id, { isPinned: !item.isPinned })} className="rounded p-1 hover:bg-[var(--color-bg-surface)]"><Pin className={`h-3.5 w-3.5 ${item.isPinned ? 'text-[var(--color-primary)] fill-current' : 'text-[var(--color-text-muted)]'}`} /></button>
                        <button type="button" aria-label={`Delete ${item.id}`} onClick={() => void onDeleteClipboard(item.id)} className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quiet History Capacity Footer */}
            <div className="flex items-center justify-between border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/40 px-3.5 py-2 text-[11px] text-[var(--color-text-muted)]">
              <span className="font-mono tabular-nums">
                {items.length} / {settings.clipboard.maxItems} stored
              </span>
              <span>Pinned items protected</span>
            </div>
          </div>

          {/* RIGHT PANE: Calm Sticky Inspector / Paste Stack Switcher */}
          <div className="lg:col-span-7 lg:sticky lg:top-20 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 rounded-[10px] bg-[var(--color-bg-subtle)] p-1 ring-1 ring-[var(--color-border-subtle)]">
                <button
                  type="button"
                  onClick={() => setInspectorMode('preview')}
                  className={`rounded-[7px] px-3 py-1 text-[12px] font-medium transition-colors ${
                    inspectorMode === 'preview' ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorMode('stack')}
                  data-testid="toggle-paste-stack-btn"
                  className={`inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1 text-[12px] font-medium transition-colors ${
                    inspectorMode === 'stack' ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Paste Stack ({pasteStack.length})
                </button>
              </div>
              {selected && inspectorMode === 'preview' && (
                <button
                  type="button"
                  onClick={() => handleAddToStack(selected)}
                  className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add to Stack
                </button>
              )}
            </div>

            {inspectorMode === 'stack' ? (
              <PasteStackDrawer
                stack={pasteStack}
                mode={stackMode}
                onModeChange={setStackMode}
                onPasteNext={() => void handlePasteNextFromStack()}
                onMove={(from, to) => setPasteStack((prev) => movePasteStackItem(prev, from, to))}
                onToggleLock={(id) => setPasteStack((prev) => prev.map((item) => (item.id === id ? { ...item, lockedRepeat: !item.lockedRepeat } : item)))}
                onRemove={(id) => setPasteStack((prev) => prev.filter((item) => item.id !== id))}
                onClear={() => setPasteStack([])}
                onClose={() => setInspectorMode('preview')}
              />
            ) : selected ? (
              <ClipboardInspector selected={selected} onCopy={(t) => handleCopyItem(t)} onUpdateClipboard={onUpdateClipboard} onNotify={onNotify} />
            ) : (
              <div className="rounded-[18px] bg-[var(--color-bg-surface)] p-10 ring-1 ring-[var(--color-border-subtle)] text-center text-[13px] text-[var(--color-text-muted)]">
                Select an item from the queue to inspect, edit, or transform.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!snipTitle.trim() || !snipContent.trim()) return;
              void onCreateSnippet({ title: snipTitle.trim(), content: snipContent, shortcut: snipShortcut.trim() }).then(() => {
                setSnipTitle(''); setSnipContent(''); setSnipShortcut(''); onNotify('Saved snippet.');
              });
            }}
            className="lg:col-span-5 lg:sticky lg:top-20 space-y-4 rounded-[18px] bg-[var(--color-bg-surface)] p-6 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)]"
          >
            <h3 className="font-[var(--font-display)] text-[16px] font-semibold text-[var(--color-text-primary)]">New Snippet</h3>
            <label className="block space-y-1.5"><span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Title</span><input type="text" required value={snipTitle} onChange={(e) => setSnipTitle(e.target.value)} placeholder="e.g. Bug Reproduction Header" className="h-9.5 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] px-3 text-[13px] ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-surface)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none" /></label>
            <ShortcutRecorderInput
              label="Shortcut Key"
              description="Click and press a key combo to assign a snippet shortcut."
              value={snipShortcut}
              defaultValue=""
              testId="snippet-shortcut-recorder"
              onChange={(combo) => setSnipShortcut(combo)}
            />
            <div className="space-y-2">
              <label className="block space-y-1.5"><span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Template</span><textarea rows={5} required value={snipContent} onChange={(e) => setSnipContent(e.target.value)} placeholder="Use {{date}}, {{clipboard}}, {{name|Team}}, {{env:Staging|Production}}…" className="w-full rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-3 font-mono text-[12.5px] ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-surface)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none" /></label>
              <div className="flex flex-wrap items-center gap-1.5">
                {['{{date}}', '{{clipboard}}', '{{name|Team}}', '{{env:Staging|Production}}'].map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => setSnipContent((prev) => (prev ? `${prev} ${tok}` : tok))}
                    className="rounded-[6px] bg-[var(--color-bg-subtle)] px-2 py-1 font-mono text-[11px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)] hover:text-[var(--color-text-primary)]"
                  >
                    + {tok}
                  </button>
                ))}
              </div>
            </div>
            <Button type="submit" variant="primary" size="sm"><Plus className="h-4 w-4" />Save Snippet</Button>
          </form>

          <div className="lg:col-span-7 space-y-3.5">
            {snippets.map((snip) => {
              const hasForm = parseSnippetPlaceholders(snip.content).length > 0;
              return (
                <div key={snip.id} className="rounded-[18px] bg-[var(--color-bg-surface)] p-5 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)] space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h4 className="font-[var(--font-display)] text-[14.5px] font-semibold text-[var(--color-text-primary)]">{snip.title}</h4>
                      <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">
                        {snip.category}{snip.shortcut ? ` · ${snip.shortcut}` : ''}{hasForm ? ' · Interactive Form' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => handleSnippetCopyClick(snip)}>
                        <Copy className="h-3.5 w-3.5" />
                        {hasForm ? 'Fill & Copy' : 'Copy'}
                      </Button>
                      <button type="button" aria-label={`Delete snippet ${snip.title}`} onClick={() => void onDeleteSnippet(snip.id)} className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:text-[var(--color-error-text)]"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-3.5 font-mono text-[12.5px] leading-relaxed text-[var(--color-text-secondary)]">{snip.content}</pre>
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
