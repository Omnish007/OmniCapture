import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Flashlight, MoveUpRight, Pen, ZoomIn, ZoomOut } from 'lucide-react';
import { splitShortcutParts } from '../../shared/shortcuts';

export interface RecordingToggleFeedback {
  id: number;
  feature: 'zoom' | 'spotlight' | 'pen' | 'arrow' | 'draw_off' | 'chapter';
  label: string;
  stateLabel: string;
  active: boolean;
  shortcut?: string;
}

const DURATION_MS = 2600;

export function RecordingToggleHud({ feedback }: { feedback: RecordingToggleFeedback | null }) {
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState<RecordingToggleFeedback | null>(null);

  useEffect(() => {
    if (!feedback) return;
    setRendered(feedback);
    setVisible(true);
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, DURATION_MS);
    return () => window.clearTimeout(hideTimer);
  }, [feedback?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rendered) return null;

  const iconMeta = (() => {
    switch (rendered.feature) {
      case 'zoom':
        return rendered.active
          ? { Icon: ZoomIn, box: 'bg-blue-500/20 text-blue-300 ring-blue-400/30', badge: 'bg-blue-500 text-white', bar: 'bg-blue-400' }
          : { Icon: ZoomOut, box: 'bg-zinc-800 text-zinc-400 ring-white/10', badge: 'bg-zinc-800 text-zinc-300', bar: 'bg-zinc-500' };
      case 'spotlight':
        return { Icon: Flashlight, box: 'bg-amber-500/20 text-amber-300 ring-amber-400/30', badge: 'bg-amber-500 text-zinc-950', bar: 'bg-amber-400' };
      case 'pen':
        return { Icon: Pen, box: 'bg-amber-500/20 text-amber-300 ring-amber-400/30', badge: 'bg-amber-500 text-zinc-950', bar: 'bg-amber-400' };
      case 'arrow':
        return { Icon: MoveUpRight, box: 'bg-sky-500/20 text-sky-300 ring-sky-400/30', badge: 'bg-sky-500 text-zinc-950', bar: 'bg-sky-400' };
      case 'chapter':
        return { Icon: BookmarkPlus, box: 'bg-emerald-500/20 text-emerald-300 ring-emerald-400/30', badge: 'bg-emerald-500 text-zinc-950', bar: 'bg-emerald-400' };
      default:
        return { Icon: Pen, box: 'bg-zinc-800 text-zinc-400 ring-white/10', badge: 'bg-zinc-800 text-zinc-300', bar: 'bg-zinc-500' };
    }
  })();

  const Icon = iconMeta.Icon;
  const parts = rendered.shortcut ? splitShortcutParts(rendered.shortcut) : [];

  return (
    <div
      key={rendered.id}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-hidden={!visible}
      data-testid="recording-toggle-hud"
      data-visible={visible ? 'true' : 'false'}
      className={`pointer-events-none fixed right-5 top-[74px] z-[80] select-none overflow-hidden rounded-[13px] bg-zinc-950 text-white shadow-[0_18px_40px_-14px_rgba(0,0,0,0.62)] ring-1 ring-white/14 transition-[opacity,transform] duration-200 ease-out ${
        visible ? 'translate-y-0 scale-100 opacity-100' : '-translate-y-1.5 scale-[0.97] opacity-0'
      }`}
    >
      <div className="flex items-center gap-2.5 px-3 py-2">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] ring-1 ${iconMeta.box}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>

        <div className="flex items-center gap-2 pr-0.5">
          <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-zinc-100 whitespace-nowrap">
            {rendered.label}
          </span>
          <span className={`inline-flex items-center rounded-[6px] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.04em] whitespace-nowrap ${iconMeta.badge}`}>
            {rendered.stateLabel}
          </span>
        </div>

        {parts.length > 0 && (
          <span className="ml-0.5 hidden sm:inline-flex items-center gap-0.5 border-l border-white/10 pl-2">
            {parts.map((part, idx) => (
              <React.Fragment key={`${part}-${idx}`}>
                {idx > 0 && <span className="text-[9px] text-zinc-500">+</span>}
                <kbd className="rounded-[4px] bg-white/10 px-1 py-0.5 font-mono text-[9.5px] font-medium text-zinc-200">
                  {part}
                </kbd>
              </React.Fragment>
            ))}
          </span>
        )}
      </div>

      {/* Smooth 2.6s auto-dismiss indicator bar */}
      <div className="h-[2px] w-full bg-white/8">
        <div
          className={`h-full origin-left ${iconMeta.bar}`}
          style={{
            animation: `hudDrain ${DURATION_MS}ms linear forwards`,
          }}
        />
      </div>
    </div>
  );
}
