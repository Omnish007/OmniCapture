import React, { useEffect, useState } from 'react';
import { Check, Copy, Loader2, ScanText, X } from 'lucide-react';
import { Button } from '../../components/ui/Primitives';

export interface OcrModalState {
  title: string;
  text: string;
  confidence?: number;
  wordsCount?: number;
  durationMs?: number;
  invertedDarkBg?: boolean;
  loading?: boolean;
  error?: string | null;
}

export function OcrResultModal({
  state,
  onCopy,
  onClose,
}: {
  state: OcrModalState;
  onCopy: (text: string) => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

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

  const handleCopy = () => {
    if (!state.text) return;
    onCopy(state.text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="OCR Extracted Text"
      data-testid="ocr-result-modal"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay-scrim)] backdrop-blur-[4px] p-4"
    >
      <div className="modal-enter w-full max-w-xl rounded-[20px] bg-[var(--color-bg-elevated)] ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-lg)] overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-6 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] shrink-0">
              <ScanText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate font-[var(--font-display)] text-[15px] font-semibold text-[var(--color-text-primary)]">
                Extracted Text
              </h3>
              <p className="truncate text-[12px] text-[var(--color-text-muted)]">{state.title}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close OCR dialog"
            onClick={onClose}
            className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {state.loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--color-primary)]" />
              <div className="space-y-1">
                <p className="text-[14px] font-medium text-[var(--color-text-primary)]">Reading text offline…</p>
                <p className="text-[12px] text-[var(--color-text-muted)]">
                  Upscaling, balancing contrast, and running local Tesseract 5 LSTM OCR.
                </p>
              </div>
            </div>
          ) : state.error ? (
            <div className="rounded-[var(--radius-md)] bg-[var(--color-error-subtle)] p-4 text-[13px] text-[var(--color-error-text)]">
              {state.error}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--color-text-muted)]">
                <span className="tabular-nums">
                  {state.wordsCount ?? 0} words
                  {typeof state.confidence === 'number' ? ` · ${state.confidence}% confidence` : ''}
                  {typeof state.durationMs === 'number' ? ` · ${(state.durationMs / 1000).toFixed(2)}s` : ''}
                </span>
                {state.invertedDarkBg && (
                  <span className="rounded-[6px] bg-[var(--color-bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)]">
                    Dark theme inverted for accuracy
                  </span>
                )}
              </div>

              <textarea
                readOnly
                value={state.text || 'No readable text detected in this capture.'}
                rows={10}
                aria-label="Extracted OCR text"
                className="w-full resize-y rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 p-4 font-mono text-[13px] leading-relaxed text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)] focus:outline-none focus:ring-[var(--color-focus-ring)]"
              />
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[var(--color-border-subtle)] px-6 py-3.5">
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
          <Button variant="primary" size="sm" disabled={state.loading || !state.text} onClick={handleCopy}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy Text'}
          </Button>
        </div>
      </div>
    </div>
  );
}
