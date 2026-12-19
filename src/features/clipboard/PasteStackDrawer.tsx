import React, { useEffect } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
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
  lastCopiedLabel,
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
  lastCopiedLabel?: string | null;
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
      className="w-full overflow-hidden rounded-[20px] ring-1 ring-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-surface-md)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <Layers className="h-4 w-4 text-[var(--color-primary-text)]" />
          <h3 className="font-[var(--font-display)] text-[15px] font-semibold text-[var(--color-text-primary)]">
            Paste Stack <span className="font-mono text-[12px] font-normal text-[var(--color-text-muted)]">({stack.length})</span>
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          {stack.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-error-text)]"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            aria-label="Close Paste Stack"
            onClick={onClose}
            className="rounded-[7px] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="p-6 space-y-4">
        {/* Mode switcher: Consume once vs Repeat same item vs Cycle list */}
        <div className="grid grid-cols-3 gap-1 rounded-[11px] bg-[var(--color-bg-canvas)]/85 p-1 text-[12.5px] ring-1 ring-[var(--color-border-subtle)]">
          {([
            ['consume', 'Consume'],
            ['repeat', 'Repeat'],
            ['cycle', 'Cycle'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onModeChange(key)}
              className={`rounded-[8px] py-1.5 font-medium transition-all ${
                mode === key
                  ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-xs)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <p className="text-[12px] leading-relaxed text-[var(--color-text-muted)]">
          {mode === 'consume'
            ? 'Copies the top item to your clipboard and pops it for the next paste.'
            : mode === 'repeat'
              ? 'Keeps the top item pinned so you can copy it repeatedly.'
              : 'Copies the top item and rotates it to the bottom for looping.'}
        </p>

        {lastCopiedLabel && (
          <div
            data-testid="paste-stack-last-copied"
            className="flex items-center gap-2 rounded-[11px] bg-[var(--color-success-subtle)] px-3.5 py-2.5 text-[12px] text-[var(--color-success-text)] ring-1 ring-[var(--color-success-border)]"
          >
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              On clipboard: <strong className="font-medium">{lastCopiedLabel}</strong>
            </span>
          </div>
        )}

        {stack.length === 0 ? (
          <div className="rounded-[14px] bg-[var(--color-bg-canvas)]/75 px-5 py-8 text-center text-[13px] text-[var(--color-text-muted)] ring-1 ring-dashed ring-[var(--color-border-subtle)]">
            {lastCopiedLabel
              ? 'All queued items copied. Hover any row and click the Stack icon to queue more.'
              : 'Hover any row and click the Stack icon to queue items here.'}
          </div>
        ) : (
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
            {stack.map((entry, idx) => (
              <div
                key={entry.id}
                className={`flex items-center gap-2.5 rounded-[12px] px-3.5 py-3 text-[12.5px] ${
                  idx === 0
                    ? 'bg-[var(--color-primary-subtle)] ring-1 ring-[var(--color-primary-border)]'
                    : 'bg-[var(--color-bg-canvas)]/75 ring-1 ring-[var(--color-border-subtle)]'
                }`}
              >
                <span className="font-mono text-[11px] font-semibold text-[var(--color-text-muted)] w-4 shrink-0">
                  {idx + 1}.
                </span>
                <div className="min-w-0 flex-1">
                  {entry.imageDataUrl ? (
                    <div className="flex items-center gap-2.5">
                      <img
                        src={entry.imageDataUrl}
                        alt=""
                        className="h-8 w-12 shrink-0 rounded-[6px] object-cover bg-[var(--color-bg-canvas)] ring-1 ring-[var(--color-border-subtle)]"
                      />
                      <span className="truncate text-[12.5px] text-[var(--color-text-primary)]">
                        {entry.textContent || 'Image'}
                      </span>
                    </div>
                  ) : (
                    <p
                      className={`truncate text-[13px] text-[var(--color-text-primary)] ${
                        entry.contentType === 'code' || entry.contentType === 'color' ? 'font-mono text-[12.5px]' : 'font-sans'
                      }`}
                    >
                      {entry.textContent}
                    </p>
                  )}
                  {(idx === 0 || entry.pasteCount > 0 || entry.lockedRepeat) && (
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
                      {idx === 0 && (
                        <span className="font-medium text-[var(--color-primary-text)]">Up next</span>
                      )}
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
                  )}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title={entry.lockedRepeat ? 'Unlock item' : 'Lock for repeated copying'}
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
