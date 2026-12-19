import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, Copy, ExternalLink, Image as ImageIcon, Pencil, Pin, Search, Settings, Trash2, Type, X } from 'lucide-react';
import type { ClipboardItem } from '../../shared/contracts';
import { transformClipboardText, type ClipboardTransformAction } from '../../shared/domainLogic';

type FilterTab = 'all' | 'pinned' | 'images' | 'code';

export function QuickClipboardPopover({
  items,
  onClose,
  onCopy,
  onCopyText,
  onUpdateItem,
  onTogglePin,
  onDelete,
  onOpenFullManager,
  onOpenSettings,
  standalone = false,
}: {
  items: ClipboardItem[];
  onClose: () => void;
  onCopy: (item: ClipboardItem) => void;
  onCopyText?: (text: string) => void;
  onUpdateItem?: (id: string, textContent: string) => void;
  onTogglePin?: (item: ClipboardItem) => void;
  onDelete?: (item: ClipboardItem) => void;
  onOpenFullManager?: () => void;
  onOpenSettings?: () => void;
  standalone?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<FilterTab>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [transformHint, setTransformHint] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((item) => {
        if (tab === 'pinned' && !item.isPinned) return false;
        if (tab === 'images' && item.contentType !== 'image' && !item.imageDataUrl) return false;
        if (tab === 'code' && item.contentType !== 'code' && item.contentType !== 'link' && item.contentType !== 'html') return false;
        if (!q) return true;
        return item.textContent.toLowerCase().includes(q) || item.sourceApp.toLowerCase().includes(q);
      })
      .slice(0, 24);
  }, [items, query, tab]);

  const activeItem = filtered[activeIdx] ?? null;

  useEffect(() => {
    if (activeIdx >= filtered.length) {
      setActiveIdx(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, activeIdx]);

  useEffect(() => {
    rowRefs.current[activeIdx]?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const applyQuickTransform = (action: ClipboardTransformAction, label: string) => {
    if (!activeItem || activeItem.imageDataUrl) return;
    const res = transformClipboardText(activeItem.textContent, action);
    if (!res.ok) {
      setTransformHint(res.error);
      window.setTimeout(() => setTransformHint(null), 1800);
      return;
    }
    if (onCopyText) onCopyText(res.value);
    else onCopy({ ...activeItem, textContent: res.value });
    setTransformHint(`Copied (${label})`);
    window.setTimeout(() => setTransformHint(null), 1200);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editingId) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setEditingId(null);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'F2' && filtered[activeIdx] && !filtered[activeIdx].imageDataUrl && onUpdateItem) {
        // CopyQ parity: F2 opens inline clip editor
        e.preventDefault();
        setEditingId(filtered[activeIdx].id);
        setEditDraft(filtered[activeIdx].textContent);
      } else if (e.key === 'Enter' && e.shiftKey && filtered[activeIdx]) {
        // CopyQ parity: Shift+Enter copies as plain text
        e.preventDefault();
        const plain = filtered[activeIdx].textContent.replace(/<[^>]+>/g, '').replace(/\r\n/g, '\n');
        if (onCopyText) onCopyText(plain);
        else onCopy({ ...filtered[activeIdx], textContent: plain });
        onClose();
      } else if (e.key === 'Enter' && filtered[activeIdx]) {
        e.preventDefault();
        onCopy(filtered[activeIdx]);
        onClose();
      } else if (e.altKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (filtered[idx]) {
          e.preventDefault();
          onCopy(filtered[idx]);
          onClose();
        }
      } else if ((e.ctrlKey || e.metaKey || e.altKey) && e.key.toLowerCase() === 'p' && filtered[activeIdx] && onTogglePin) {
        // CopyQ parity: Ctrl+P / Alt+P pins/unpins highlighted clip
        e.preventDefault();
        onTogglePin(filtered[activeIdx]);
      } else if (e.key === 'Delete' && filtered[activeIdx] && onDelete && document.activeElement?.tagName !== 'INPUT') {
        // CopyQ parity: Delete removes highlighted clip when not typing in search box
        e.preventDefault();
        onDelete(filtered[activeIdx]);
      }
    };
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target || panelRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onOutside);
    };
  }, [editingId, filtered, activeIdx, onClose, onCopy, onCopyText, onUpdateItem, onTogglePin, onDelete]);

  const typeIcon = (item: ClipboardItem) => {
    if (item.contentType === 'image' || item.imageDataUrl) return <ImageIcon className="h-3.5 w-3.5 text-[var(--color-info-text)]" />;
    if (item.contentType === 'code' || item.contentType === 'link' || item.contentType === 'html') return <Code2 className="h-3.5 w-3.5 text-[var(--color-accent-text)]" />;
    return <Type className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />;
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-label="Quick Clipboard History Popover"
      data-testid="quick-clipboard-popover"
      className={
        standalone
          ? 'modal-enter flex h-full w-full flex-col overflow-hidden rounded-[16px] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-surface-lg)] ring-1 ring-[var(--color-border-default)]'
          : 'modal-enter fixed right-5 top-[68px] z-50 flex w-[400px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[16px] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-surface-lg)] ring-1 ring-[var(--color-border-default)]'
      }
    >
      {/* Search bar (CopyQ-style top bar, no dimming backdrop) */}
      <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] px-3.5 py-2.5">
        <Search className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]" />
        <input
          type="text"
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIdx(0);
          }}
          placeholder="Search clipboard… (Alt+1..9 to copy)"
          aria-label="Quick clipboard search"
          className="flex-1 bg-transparent text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] outline-none"
        />
        {onOpenSettings && (
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              onClose();
            }}
            title="Clipboard Preferences"
            aria-label="Clipboard Preferences"
            className="rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        )}
        {onOpenFullManager && (
          <button
            type="button"
            onClick={() => {
              onOpenFullManager();
              onClose();
            }}
            title="Open Full Clipboard Manager"
            aria-label="Open Full Clipboard Manager"
            className="rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close quick clipboard"
          className="rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Compact CopyQ filter strip */}
      <div className="flex items-center gap-1 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/55 px-2.5 py-1.5">
        {([
          ['all', 'All'],
          ['pinned', 'Pinned'],
          ['images', 'Images'],
          ['code', 'Code'],
        ] as Array<[FilterTab, string]>).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setActiveIdx(0);
            }}
            className={`rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
              tab === id
                ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-xs ring-1 ring-[var(--color-border-subtle)]'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
            }`}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto pr-1 font-mono text-[10.5px] tabular-nums text-[var(--color-text-muted)]">
          {filtered.length}
        </span>
      </div>

      {/* Scrollable clipboard queue */}
      <div className="max-h-[296px] overflow-y-auto divide-y divide-[var(--color-border-subtle)]">
        {filtered.length === 0 ? (
          <p className="px-5 py-8 text-center text-[12.5px] text-[var(--color-text-muted)]">
            No clipboard items match this filter.
          </p>
        ) : (
          filtered.map((item, idx) => (
            <div
              key={item.id}
              ref={(el) => { rowRefs.current[idx] = el; }}
              onMouseEnter={() => setActiveIdx(idx)}
              className={`group flex items-center gap-2.5 px-3 py-2 transition-colors ${
                idx === activeIdx ? 'bg-[var(--color-primary-subtle)]/80' : 'hover:bg-[var(--color-bg-subtle)]/70'
              }`}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-[var(--color-bg-subtle)] font-mono text-[10px] font-semibold tabular-nums text-[var(--color-text-muted)]">
                {idx < 9 ? idx + 1 : '·'}
              </span>

              <button
                type="button"
                onClick={() => {
                  onCopy(item);
                  onClose();
                }}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                {item.imageDataUrl ? (
                  <img
                    src={item.imageDataUrl}
                    alt=""
                    className="h-8 w-11 shrink-0 rounded-[5px] border border-[var(--color-border-subtle)] object-cover bg-[var(--color-bg-canvas)]"
                  />
                ) : (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--color-bg-canvas)] border border-[var(--color-border-subtle)]">
                    {typeIcon(item)}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[12px] text-[var(--color-text-primary)]">
                    {item.imageDataUrl ? item.textContent || 'Image capture' : item.textContent.replace(/\s+/g, ' ')}
                  </p>
                  <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--color-text-muted)]">
                    <span className="truncate">{item.sourceApp}</span>
                    {item.isPinned && <Pin className="h-2.5 w-2.5 shrink-0 text-[var(--color-primary)]" />}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-0.5 shrink-0 opacity-75 group-hover:opacity-100">
                {onUpdateItem && !item.imageDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(item.id);
                      setEditDraft(item.textContent);
                    }}
                    aria-label="Edit entry"
                    title="Edit (F2)"
                    className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-text-primary)]"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
                {onTogglePin && (
                  <button
                    type="button"
                    onClick={() => onTogglePin(item)}
                    aria-label={item.isPinned ? 'Unpin entry' : 'Pin entry'}
                    className={`rounded p-1 hover:bg-[var(--color-bg-surface)] ${
                      item.isPinned ? 'text-[var(--color-primary)]' : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    <Pin className="h-3 w-3" />
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    onClick={() => onDelete(item)}
                    aria-label="Delete clipboard entry"
                    className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onCopy(item);
                    onClose();
                  }}
                  aria-label="Copy entry"
                  className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] hover:text-[var(--color-primary)]"
                >
                  <Copy className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* CopyQ-style compact preview / inline editor & quick transforms */}
      {activeItem && (
        <div className="border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/55 px-3.5 py-2 space-y-2">
          {activeItem.imageDataUrl ? (
            <div className="flex items-center gap-2.5">
              <img
                src={activeItem.imageDataUrl}
                alt=""
                className="h-10 w-16 rounded-[6px] border border-[var(--color-border-subtle)] object-cover"
              />
              <span className="truncate text-[11.5px] text-[var(--color-text-secondary)]">
                {activeItem.textContent || 'Image entry'}
              </span>
            </div>
          ) : editingId === activeItem.id ? (
            <div className="space-y-1.5">
              <textarea
                rows={3}
                autoFocus
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    onUpdateItem?.(activeItem.id, editDraft);
                    setEditingId(null);
                  }
                }}
                aria-label="Edit clipboard text"
                className="w-full rounded-[7px] border border-[var(--color-primary-border)] bg-[var(--color-bg-surface)] p-2 font-mono text-[11px] text-[var(--color-text-primary)] outline-none"
              />
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="rounded-[6px] px-2 py-0.5 text-[10.5px] font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateItem?.(activeItem.id, editDraft);
                    setEditingId(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--color-primary)] px-2 py-0.5 text-[10.5px] font-semibold text-white"
                >
                  <Check className="h-2.5 w-2.5" />
                  Save
                </button>
              </div>
            </div>
          ) : (
            <>
              <pre className="line-clamp-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-snug text-[var(--color-text-secondary)]">
                {activeItem.textContent}
              </pre>
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  {([
                    ['uppercase', 'UPPER'],
                    ['lowercase', 'lower'],
                    ['trim', 'trim'],
                    ['format_json', 'JSON'],
                  ] as Array<[ClipboardTransformAction, string]>).map(([act, lbl]) => (
                    <button
                      key={act}
                      type="button"
                      onClick={() => applyQuickTransform(act, lbl)}
                      className="rounded-[5px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--color-text-secondary)] hover:border-[var(--color-primary-border)] hover:text-[var(--color-primary-text)]"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {transformHint && (
                  <span className="text-[10px] font-medium text-[var(--color-primary-text)] truncate">{transformHint}</span>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Subtle footer shortcut hint */}
      <div className="flex items-center justify-between border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-3.5 py-1.5 text-[10.5px] text-[var(--color-text-muted)]">
        <span>↑/↓ · Enter Copy · F2 Edit · Esc</span>
        <span className="font-mono">Alt+1–9</span>
      </div>
    </div>
  );
}
