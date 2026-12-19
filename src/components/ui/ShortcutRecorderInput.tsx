import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';
import {
  formatShortcutFromEvent,
  isBareSingleKeyShortcut,
  splitShortcutParts,
} from '../../shared/shortcuts';

export function ShortcutRecorderInput({
  label,
  description,
  value,
  defaultValue,
  onChange,
  conflictMessage,
  hideLabel = false,
  testId,
}: {
  label: string;
  description?: string;
  value: string;
  defaultValue?: string;
  onChange: (nextCombo: string) => void;
  conflictMessage?: string;
  hideLabel?: boolean;
  testId?: string;
}) {
  const [listening, setListening] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!listening) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setListening(false);
        return;
      }
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        onChange('');
        setListening(false);
        return;
      }

      const combo = formatShortcutFromEvent(e);
      if (combo) {
        onChange(combo);
        setListening(false);
      }
    };

    const onPointerDown = (e: MouseEvent) => {
      if (!buttonRef.current?.contains(e.target as Node)) {
        setListening(false);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [listening, onChange]);

  const parts = splitShortcutParts(value);
  const bareKeyWarning = value.trim().length > 0 && isBareSingleKeyShortcut(value);
  const hasValue = value.trim().length > 0;
  const canReset = Boolean(defaultValue !== undefined && value !== defaultValue);

  return (
    <div className="space-y-1.5" data-shortcut-recorder="true" data-listening={listening ? 'true' : 'false'}>
      {!hideLabel && (
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">{label}</span>
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <button
          ref={buttonRef}
          type="button"
          data-testid={testId}
          aria-label={`${label}: ${hasValue ? value : 'Unassigned'}. Click and press keys to record a shortcut.`}
          aria-pressed={listening}
          onClick={() => setListening((v) => !v)}
          className={`group flex min-h-9 flex-1 min-w-0 items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-1.5 text-left transition-[border-color,box-shadow,background-color] duration-120 ${
            listening
              ? 'border-[var(--color-primary)] bg-[var(--color-primary-subtle)] ring-2 ring-[var(--color-primary)]/25'
              : conflictMessage
                ? 'border-[var(--color-error)]/70 bg-[var(--color-error-subtle)]/30'
                : bareKeyWarning
                  ? 'border-amber-500/60 bg-[var(--color-bg-canvas)] hover:border-amber-500'
                  : 'border-[var(--color-border-default)] bg-[var(--color-bg-canvas)] hover:border-[var(--color-border-strong)] hover:bg-[var(--color-bg-subtle)]/50'
          }`}
        >
          {listening ? (
            <span className="text-[12px] font-medium text-[var(--color-primary-text)] truncate">
              Press any key combo…
            </span>
          ) : (
            <span className="inline-flex flex-nowrap items-center gap-1 min-w-0 whitespace-nowrap overflow-hidden">
              {parts.length > 0 ? (
                parts.map((part, idx) => (
                  <React.Fragment key={`${part}-${idx}`}>
                    {idx > 0 && <span className="text-[10px] text-[var(--color-text-muted)]">+</span>}
                    <kbd className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center whitespace-nowrap rounded-[5px] bg-[var(--color-bg-surface)] px-1.5 font-mono text-[11px] font-semibold text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-default)] shadow-[0_1px_0_rgba(15,23,42,0.12)]">
                      {part}
                    </kbd>
                  </React.Fragment>
                ))
              ) : (
                <span className="text-[12px] italic text-[var(--color-text-muted)]">Unassigned</span>
              )}
            </span>
          )}
          <span className="shrink-0 text-[10.5px] font-medium text-[var(--color-text-muted)] group-hover:text-[var(--color-text-secondary)]">
            {listening ? 'Esc' : hasValue ? 'Edit' : 'Set'}
          </span>
        </button>

        {hasValue && (
          <button
            type="button"
            data-testid={testId ? `${testId}-clear` : undefined}
            onClick={() => {
              setListening(false);
              onChange('');
            }}
            title={`Clear ${label} shortcut`}
            aria-label={`Clear ${label} shortcut`}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-2 text-[11px] font-medium text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-border-default)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        )}

        {canReset && defaultValue !== undefined && (
          <button
            type="button"
            data-testid={testId ? `${testId}-reset` : undefined}
            onClick={() => {
              setListening(false);
              onChange(defaultValue);
            }}
            title={defaultValue ? `Reset to ${defaultValue}` : 'Reset to unassigned'}
            aria-label={`Reset ${label} shortcut to ${defaultValue || 'unassigned'}`}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-[var(--radius-md)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-2 text-[11px] font-medium text-[var(--color-text-muted)] transition-colors hover:border-[var(--color-primary-border)] hover:bg-[var(--color-primary-subtle)] hover:text-[var(--color-primary-text)]"
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        )}
      </div>

      {listening && (
        <p className="text-[11px] leading-snug text-[var(--color-primary-text)]">
          Press the desired key combination · Backspace clears · Esc cancels
        </p>
      )}
      {!listening && conflictMessage && (
        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-[var(--color-error-text)]">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{conflictMessage}</span>
        </p>
      )}
      {!listening && !conflictMessage && bareKeyWarning && (
        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-amber-600 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>Add Alt/Ctrl/Shift so typing won&apos;t accidentally trigger this.</span>
        </p>
      )}
      {!listening && !conflictMessage && !bareKeyWarning && description && (
        <p className="text-[11px] leading-snug text-[var(--color-text-muted)]">{description}</p>
      )}
    </div>
  );
}
