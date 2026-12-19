import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Edit3, Pin, ScanText, Trash2, X } from 'lucide-react';
import type { CaptureItem } from '../../shared/contracts';

export function CaptureToastThumbnail({
  capture,
  durationSeconds,
  onCopy,
  onEdit,
  onPin,
  onOcr,
  onDelete,
  onClose,
}: {
  capture: CaptureItem;
  durationSeconds: number;
  onCopy: (cap: CaptureItem) => void;
  onEdit: (cap: CaptureItem) => void;
  onPin: (cap: CaptureItem) => void;
  onOcr: (cap: CaptureItem) => void;
  onDelete: (cap: CaptureItem) => void;
  onClose: () => void;
}) {
  const [exiting, setExiting] = useState(false);
  const [hovered, setHovered] = useState(false);
  const totalMs = Math.max(2, durationSeconds) * 1000;
  const remainingRef = useRef(totalMs);
  const startedAtRef = useRef<number>(Date.now());
  const exitingRef = useRef(false);

  const dismiss = useCallback(() => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setExiting(true);
    window.setTimeout(() => onClose(), 160);
  }, [onClose]);

  useEffect(() => {
    setExiting(false);
    exitingRef.current = false;
    remainingRef.current = totalMs;
    startedAtRef.current = Date.now();
  }, [capture.id, totalMs]);

  useEffect(() => {
    if (hovered || exiting) return;
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      remainingRef.current = 0;
      dismiss();
    }, Math.max(50, remainingRef.current));
    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [hovered, exiting, dismiss, capture.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismiss();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dismiss]);

  return (
    <aside
      data-testid="capture-toast-thumbnail"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-label="Recent capture quick actions"
      className={`fixed bottom-5 right-5 z-50 w-[296px] overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-surface-lg)] ${
        exiting ? 'thumb-overlay-exit' : 'thumb-overlay-enter'
      }`}
    >
      <div className="relative aspect-[16/10] bg-[var(--color-bg-subtle)] overflow-hidden group">
        <button
          type="button"
          onClick={() => { dismiss(); onEdit(capture); }}
          className="block h-full w-full"
          title="Open in Annotation Studio"
        >
          <img
            src={`/api/assets/${capture.filePath}?t=${encodeURIComponent(capture.updatedAt)}`}
            alt={capture.title}
            className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
          />
        </button>

        <button
          type="button"
          aria-label="Dismiss thumbnail"
          onClick={dismiss}
          className="absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-950/78 text-white ring-1 ring-white/20 backdrop-blur-md hover:bg-zinc-950 transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="px-3.5 py-2.5 space-y-2.5">
        <div className="min-w-0">
          <p className="truncate font-[var(--font-display)] text-[13px] font-semibold text-[var(--color-text-primary)]">
            {capture.title}
          </p>
          <p className="text-[11px] tabular-nums text-[var(--color-text-muted)]">
            {capture.width}×{capture.height} · {hovered ? 'Paused' : `${Math.max(2, durationSeconds)}s`}
          </p>
        </div>

        <div className="grid grid-cols-5 gap-1">
          <button
            type="button"
            title="Copy image"
            onClick={() => { onCopy(capture); dismiss(); }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-[var(--radius-sm)] py-1.5 text-[11px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] transition-colors"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Copy</span>
          </button>
          <button
            type="button"
            title="Edit & annotate"
            onClick={() => { dismiss(); onEdit(capture); }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-[var(--radius-sm)] py-1.5 text-[11px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] transition-colors"
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            title="Pin floating window"
            onClick={() => { onPin(capture); dismiss(); }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-[var(--radius-sm)] py-1.5 text-[11px] font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)] transition-colors"
          >
            <Pin className="h-3.5 w-3.5" />
            <span>Pin</span>
          </button>
          <button
            type="button"
            title="Extract OCR text"
            onClick={() => { onOcr(capture); dismiss(); }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-[var(--radius-sm)] py-1.5 text-[11px] font-medium text-[var(--color-primary-text)] hover:bg-[var(--color-primary-subtle)] transition-colors"
          >
            <ScanText className="h-3.5 w-3.5" />
            <span>OCR</span>
          </button>
          <button
            type="button"
            title="Move to trash"
            onClick={() => { onDelete(capture); dismiss(); }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-[var(--radius-sm)] py-1.5 text-[11px] font-medium text-[var(--color-error-text)] hover:bg-[var(--color-error-subtle)] transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Trash</span>
          </button>
        </div>
      </div>

      <div className="h-[2.5px] w-full bg-[var(--color-bg-subtle)] overflow-hidden">
        <div
          key={capture.id}
          className="h-full w-full origin-left bg-[var(--color-primary)]"
          style={{
            animation: `hudDrain ${totalMs}ms linear forwards`,
            animationPlayState: hovered || exiting ? 'paused' : 'running',
          }}
        />
      </div>
    </aside>
  );
}
