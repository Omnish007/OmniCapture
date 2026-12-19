import React, { useEffect } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ClipboardCopy,
  Layers,
  Lock,
  Repeat,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { PasteStackEntry, PasteStackMode } from '../../shared/smartFeatures';
import { Button } from '../../components/ui/Primitives';

export function PasteStackDrawer({
  stack,
  mode,
  onModeChange,
  onPasteNext,
  onMove,
  onToggleLock,
  onRemove,
  onClear,
  onClose,
}: {
  stack: PasteStackEntry[];
  mode: PasteStackMode;
  onModeChange: (mode: PasteStackMode) => void;
  onPasteNext: () => void;
  onMove: (fromIdx: number, toIdx: number) => void;
  onToggleLock: (id: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const head = stack[0] ?? null;

  return (
    <aside
      data-testid="paste-stack-drawer"
      aria-label="Visual Paste Stack"
      className="w-full overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-primary-border)]/50 bg-[var(--color-bg-surface)] shadow-[var(--shadow-surface-sm)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-primary-subtle)]/40 px-4 py-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[var(--color-primary-text)]" />
          <h3 className="font-[var(--font-display)] text-[14px] font-semibold text-[var(--color-text-primary)]">
            Paste Stack <span className="font-normal text-[var(--color-text-muted)]">({stack.length})</span>
          </h3>
        </div>
        <div className="flex items-center gap-1">
          {stack.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="rounded-[6px] px-2 py-1 text-[11px] font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-error-text)]"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            aria-label="Close Paste Stack"
            onClick={onClose}
            className="rounded-[6px] p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="p-3.5 space-y-3">
        {/* Mode switcher: Consume once vs Repeat same item vs Cycle list */}
        <div className="grid grid-cols-3 gap-1 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-1 text-[12px]">
          {([
            ['consume', 'Consume'],
            ['repeat', 'Repeat'],
            ['cycle', 'Cycle'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onModeChange(key)}
              className={`rounded-[var(--radius-sm)] py-1.5 font-medium transition-colors ${
                mode === key
                  ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-surface-sm)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <p className="text-[11px] text-[var(--color-text-muted)]">
          {mode === 'consume'
            ? 'Pops the top item after each paste unless locked.'
            : mode === 'repeat'
              ? 'Keeps the top item pinned so you can paste it repeatedly.'
              : 'Moves the top item to the bottom after pasting for looping.'}
        </p>

        {stack.length === 0 ? (
          <div className="rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] px-4 py-6 text-center text-[13px] text-[var(--color-text-muted)]">
            Queue items using the Stack button on any clipboard entry.
          </div>
        ) : (
          <div className="max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
            {stack.map((entry, idx) => (
              <div
                key={entry.id}
                className={`flex items-start gap-2 rounded-[var(--radius-md)] px-3 py-2.5 text-[12px] ${
                  idx === 0
                    ? 'bg-[var(--color-primary-subtle)] ring-1 ring-[var(--color-primary-border)]'
                    : 'bg-[var(--color-bg-subtle)]'
                }`}
              >
                <span className="mt-0.5 font-mono text-[11px] font-semibold text-[var(--color-text-muted)] w-4 shrink-0">
                  {idx + 1}.
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[12px] text-[var(--color-text-primary)]">{entry.textContent}</p>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
                    <span className="capitalize">{entry.contentType}</span>
                    {entry.pasteCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 font-mono tabular-nums text-[var(--color-primary-text)]">
                        <Repeat className="h-2.5 w-2.5" />
                        ×{entry.pasteCount}
                      </span>
                    )}
                    {entry.lockedRepeat && (
                      <span className="font-medium text-amber-600 dark:text-amber-400">Locked</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title={entry.lockedRepeat ? 'Unlock item' : 'Lock for repeated pasting'}
                    aria-label={entry.lockedRepeat ? 'Unlock repeat' : 'Lock repeat'}
                    onClick={() => onToggleLock(entry.id)}
                    className={`rounded p-1 hover:bg-[var(--color-bg-surface)] ${
                      entry.lockedRepeat ? 'text-amber-500' : 'text-[var(--color-text-muted)]'
                    }`}
                  >
                    {entry.lockedRepeat ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    aria-label="Move item up"
                    onClick={() => onMove(idx, idx - 1)}
                    className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === stack.length - 1}
                    aria-label="Move item down"
                    onClick={() => onMove(idx, idx + 1)}
                    className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Remove from stack"
                    onClick={() => onRemove(entry.id)}
                    className="rounded p-1 text-[var(--color-text-muted)] hover:text-[var(--color-error-text)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <Button
          variant="primary"
          className="w-full"
          disabled={!head}
          onClick={onPasteNext}
          data-testid="paste-stack-next-btn"
        >
          <ClipboardCopy className="h-4 w-4" />
          {head
            ? (head.lockedRepeat || mode === 'repeat' ? 'Copy Top (Keep Pinned)' : mode === 'cycle' ? 'Copy Top & Rotate' : 'Copy Top & Pop')
            : 'Stack Empty'}
        </Button>
      </div>
    </aside>
  );
}
