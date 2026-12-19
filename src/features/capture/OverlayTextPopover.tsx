import React, { useEffect, useRef } from 'react';

export function OverlayTextPopover({
  pendingText,
  viewport,
  color = '#2563EB',
  onChange,
  onCommit,
  onCancel,
}: {
  pendingText: { x: number; y: number; value: string };
  viewport: { width: number; height: number };
  color?: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    inputRef.current?.focus();
    let active = true;
    const onPointerDown = (e: PointerEvent) => {
      if (!active) return;
      const target = e.target as Node | null;
      if (target && !ref.current?.contains(target)) onCancelRef.current();
    };
    // Arm on next tick so the opening canvas pointerdown never immediately cancels the popover
    const raf = requestAnimationFrame(() => {
      if (active) document.addEventListener('pointerdown', onPointerDown);
    });
    return () => {
      active = false;
      cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  const left = Math.max(8, Math.min(Math.max(8, viewport.width - 280), pendingText.x));
  const top = Math.max(8, Math.min(Math.max(8, viewport.height - 60), pendingText.y));

  return (
    <div
      ref={ref}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ left, top }}
      data-testid="overlay-text-popover"
      className="overlay-drop-enter fixed z-50 flex items-center gap-1.5 rounded-[12px] border border-slate-900/12 dark:border-white/15 bg-white/[0.98] dark:bg-zinc-900/[0.98] p-1.5 shadow-[0_14px_34px_-8px_rgba(15,23,42,0.34)]"
    >
      <span
        className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-900/15 dark:border-white/25 ml-1"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        autoFocus
        type="text"
        value={pendingText.value}
        placeholder="Label text…"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            onCommit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        className="h-7 w-44 rounded-[8px] border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-white/8 px-2.5 text-xs text-slate-900 dark:text-white outline-none focus:border-blue-500"
      />
      <button
        type="button"
        onClick={onCommit}
        className="rounded-[8px] bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
      >
        Add
      </button>
    </div>
  );
}
