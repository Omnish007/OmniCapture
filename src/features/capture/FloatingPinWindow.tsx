import React, { useState } from 'react';
import { Copy, GripHorizontal, PinOff, X } from 'lucide-react';

export interface PinnedScreenshot {
  id: string;
  title: string;
  dataUrl: string;
  width: number;
  height: number;
}

export function FloatingPinWindow({
  pinned,
  defaultOpacity = 0.96,
  onClose,
  onCopy,
}: {
  pinned: PinnedScreenshot;
  defaultOpacity?: number;
  onClose: () => void;
  onCopy: (dataUrl: string) => void;
}) {
  const [opacity, setOpacity] = useState(defaultOpacity);
  const [pos, setPos] = useState({ x: 36, y: 88 });
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number } | null>(null);

  return (
    <div
      style={{ left: pos.x, top: pos.y, opacity }}
      data-testid="floating-pin-window"
      className="fixed z-40 w-80 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-surface-lg)]"
    >
      <div
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setDragOrigin({ x: e.clientX - pos.x, y: e.clientY - pos.y });
        }}
        onPointerMove={(e) => {
          if (!dragOrigin) return;
          setPos({ x: Math.max(8, e.clientX - dragOrigin.x), y: Math.max(8, e.clientY - dragOrigin.y) });
        }}
        onPointerUp={() => setDragOrigin(null)}
        onPointerCancel={() => setDragOrigin(null)}
        className="flex cursor-grab items-center justify-between border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)] px-2.5 py-1.5 text-xs active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 truncate font-medium text-[var(--color-text-primary)]">
          <GripHorizontal className="h-3.5 w-3.5 text-[var(--color-text-muted)] shrink-0" />
          <span className="truncate">{pinned.title}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onCopy(pinned.dataUrl)}
            aria-label="Copy pinned image"
            className="rounded p-1 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)]"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Unpin floating screenshot"
            className="rounded p-1 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="bg-[var(--color-bg-canvas)] p-2">
        <img
          src={pinned.dataUrl}
          alt={pinned.title}
          referrerPolicy="no-referrer"
          className="max-h-56 w-full rounded-[var(--radius-sm)] object-contain"
        />
      </div>
      <div className="flex items-center justify-between border-t border-[var(--color-border-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--color-text-muted)]">
        <span className="inline-flex items-center gap-1">
          <PinOff className="h-3 w-3" />
          Opacity
        </span>
        <input
          type="range"
          min={0.35}
          max={1}
          step={0.05}
          value={opacity}
          aria-label="Floating pin opacity"
          onChange={(e) => setOpacity(Number(e.target.value))}
          className="w-28 accent-[var(--color-primary)]"
        />
      </div>
    </div>
  );
}
