import { useEffect } from 'react';
import type { AppSettings, Rect } from '../../shared/contracts';
import type { OverlayCommitPayload } from './RegionCaptureOverlay';
import type { OverlayTool } from './overlayHelpers';

export function useOverlayHotkeys(params: {
  hasPendingText: boolean;
  hasDraftOrDrag: boolean;
  activeTool: OverlayTool;
  hasSelectedItem: boolean;
  selection: Rect | null;
  privacyVisible: AppSettings['editor']['overlayPrivacyToolsVisible'];
  onCancelPendingText: () => void;
  onCancelDraftOrDrag: () => void;
  onSetActiveTool: (t: OverlayTool) => void;
  onSetStatusNotice: (msg: string) => void;
  onCancelOverlay: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onCommitAction: (action: OverlayCommitPayload['action']) => Promise<void>;
  onNudgeSelection?: (dx: number, dy: number) => void;
  onResizeSelectionDelta?: (dw: number, dh: number) => void;
  onToggleToolbar?: () => void;
  onSetToolSizeDigit?: (digit: number) => void;
}): void {
  const {
    hasPendingText, hasDraftOrDrag, activeTool, hasSelectedItem, selection,
    privacyVisible, onCancelPendingText, onCancelDraftOrDrag, onSetActiveTool,
    onSetStatusNotice, onCancelOverlay, onUndo, onRedo, onDeleteSelected, onCommitAction,
    onNudgeSelection, onResizeSelectionDelta, onToggleToolbar, onSetToolSizeDigit,
  } = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (hasPendingText) { onCancelPendingText(); return; }
        if (hasDraftOrDrag) { onCancelDraftOrDrag(); return; }
        if (activeTool !== 'select') { onSetActiveTool('select'); onSetStatusNotice('Returned to move/resize selection mode.'); return; }
        onCancelOverlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) onRedo(); else onUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selection && selection.width >= 8) {
        e.preventDefault();
        void onCommitAction('copy');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && selection && selection.width >= 8) {
        e.preventDefault();
        void onCommitAction(window.omniDesktop?.saveCaptureFile ? 'save_file' : 'save');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && hasSelectedItem) {
        e.preventDefault();
        onDeleteSelected();
      } else if (e.key === 'Enter' && selection && selection.width >= 8) {
        e.preventDefault();
        void onCommitAction('save');
      } else if (e.key === ' ' && selection && selection.width >= 8 && onToggleToolbar) {
        e.preventDefault();
        onToggleToolbar();
      } else if (
        selection &&
        selection.width >= 8 &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown')
      ) {
        // Flameshot parity: Arrow keys nudge 1px (Shift+Arrow 10px); Ctrl+Arrow resizes.
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        if ((e.ctrlKey || e.metaKey) && onResizeSelectionDelta) {
          onResizeSelectionDelta(dx, dy);
        } else if (onNudgeSelection) {
          onNudgeSelection(dx, dy);
        }
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (/^[1-9]$/.test(e.key) && onSetToolSizeDigit) {
          e.preventDefault();
          onSetToolSizeDigit(Number(e.key));
          return;
        }
        if (e.key === 'B' && e.shiftKey && privacyVisible.pixelate) { e.preventDefault(); onSetActiveTool('pixelate'); }
        else if (lower === 'b' && !e.shiftKey && privacyVisible.blur) { e.preventDefault(); onSetActiveTool('blur'); }
        else if (e.key === 'R' && e.shiftKey && privacyVisible.redact) { e.preventDefault(); onSetActiveTool('redact'); }
        else if (lower === 'v') { e.preventDefault(); onSetActiveTool('select'); }
        else if (lower === 'a') { e.preventDefault(); onSetActiveTool('arrow'); }
        else if (lower === 'l') { e.preventDefault(); onSetActiveTool('line'); }
        else if (lower === 'r' && !e.shiftKey) { e.preventDefault(); onSetActiveTool('rect'); }
        else if (lower === 'o') { e.preventDefault(); onSetActiveTool('ellipse'); }
        else if (lower === 'p') { e.preventDefault(); onSetActiveTool('pen'); }
        else if (lower === 'h') { e.preventDefault(); onSetActiveTool('highlighter'); }
        else if (lower === 't') { e.preventDefault(); onSetActiveTool('text'); }
        else if (lower === 'n') { e.preventDefault(); onSetActiveTool('step'); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    hasPendingText, hasDraftOrDrag, activeTool, hasSelectedItem, selection,
    privacyVisible, onCancelPendingText, onCancelDraftOrDrag, onSetActiveTool,
    onSetStatusNotice, onCancelOverlay, onUndo, onRedo, onDeleteSelected, onCommitAction,
    onNudgeSelection, onResizeSelectionDelta, onToggleToolbar, onSetToolSizeDigit,
  ]);
}
