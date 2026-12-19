import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, FormInput, X } from 'lucide-react';
import type { SnippetItem } from '../../shared/contracts';
import { expandSmartSnippet, parseSnippetPlaceholders } from '../../shared/smartFeatures';
import { Button } from '../../components/ui/Primitives';

export function SnippetFormModal({
  snippet,
  latestClipboardText = '',
  onCopyExpanded,
  onClose,
}: {
  snippet: SnippetItem;
  latestClipboardText?: string;
  onCopyExpanded: (text: string) => void;
  onClose: () => void;
}) {
  const fields = useMemo(() => parseSnippetPlaceholders(snippet.content), [snippet.content]);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const f of parseSnippetPlaceholders(snippet.content)) {
      initial[f.key] = f.defaultValue;
    }
    return initial;
  });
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

  const previewText = useMemo(
    () => expandSmartSnippet(snippet.content, values, latestClipboardText),
    [snippet.content, values, latestClipboardText],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCopyExpanded(previewText);
    setCopied(true);
    window.setTimeout(() => onClose(), 280);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Fill snippet ${snippet.title}`}
      data-testid="snippet-form-modal"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay-scrim)] backdrop-blur-[4px] p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="modal-enter w-full max-w-xl rounded-[20px] bg-[var(--color-bg-elevated)] ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-lg)] overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] px-6 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] shrink-0">
              <FormInput className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate font-[var(--font-display)] text-[15px] font-semibold text-[var(--color-text-primary)]">
                {snippet.title}
              </h3>
              <p className="text-[12px] text-[var(--color-text-muted)]">Fill in fields below to expand and copy.</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close snippet form"
            onClick={onClose}
            className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          <div className="space-y-3.5">
            {fields.map((field, idx) => (
              <label key={field.key} className="block space-y-1.5">
                <span className="text-[13px] font-medium text-[var(--color-text-secondary)]">{field.label}</span>
                {field.kind === 'choice' ? (
                  <select
                    value={values[field.key] ?? ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="h-10 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 text-[14px] text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]"
                  >
                    {field.options.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                ) : field.kind === 'multiline' ? (
                  <textarea
                    rows={3}
                    autoFocus={idx === 0}
                    value={values[field.key] ?? ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    placeholder={`Enter ${field.label.toLowerCase()}…`}
                    className="w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 p-3 text-[14px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]"
                  />
                ) : (
                  <input
                    type="text"
                    autoFocus={idx === 0}
                    value={values[field.key] ?? ''}
                    onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    placeholder={field.defaultValue || `Enter ${field.label.toLowerCase()}…`}
                    className="h-10 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3.5 text-[14px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]"
                  />
                )}
              </label>
            ))}
          </div>

          <div className="space-y-1.5 border-t border-[var(--color-border-subtle)] pt-4">
            <p className="text-[12px] font-medium text-[var(--color-text-muted)]">Live Preview</p>
            <pre className="whitespace-pre-wrap rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 p-3.5 font-mono text-[12px] leading-relaxed text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)]">
              {previewText}
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[var(--color-border-subtle)] px-6 py-3.5">
          <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" type="submit" data-testid="snippet-form-copy-btn">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy Expanded'}
          </Button>
        </div>
      </form>
    </div>
  );
}
