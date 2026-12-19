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
      className="modal-enter fixed z-40 w-80 overflow-hidden rounded-[18px] bg-gradient-to-b from-[#1f2430]/96 to-[#131720]/96 text-zinc-100 ring-1 ring-white/[0.12] shadow-[0_24px_56px_-14px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl"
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
        className="flex cursor-grab items-center justify-between border-b border-white/[0.08] bg-white/[0.04] px-3.5 py-2 text-xs active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 truncate font-medium text-zinc-100">
          <GripHorizontal className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
          <span className="truncate">{pinned.title}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onCopy(pinned.dataUrl)}
            aria-label="Copy pinned image"
            className="rounded-full p-1 text-zinc-300 transition-colors hover:bg-white/[0.12] hover:text-white"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Unpin floating screenshot"
            className="rounded-full p-1 text-zinc-300 transition-colors hover:bg-rose-500/20 hover:text-rose-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="bg-black/40 p-2.5">
        <img
          src={pinned.dataUrl}
          alt={pinned.title}
          referrerPolicy="no-referrer"
          className="max-h-56 w-full rounded-[10px] object-contain"
        />
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] bg-white/[0.03] px-3.5 py-2 text-[11px] text-zinc-400">
        <span className="inline-flex items-center gap-1">
          <PinOff className="h-3 w-3" />
          Opacity
        </span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] tabular-nums">{Math.round(opacity * 100)}%</span>
          <input
            type="range"
            min={0.35}
            max={1}
            step={0.05}
            value={opacity}
            aria-label="Floating pin opacity"
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="h-1 w-24 cursor-pointer accent-[var(--color-primary)]"
          />
        </div>
      </div>
    </div>
  );
}
