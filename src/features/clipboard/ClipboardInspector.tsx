import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Edit2,
  Layers,
  QrCode,
  StickyNote,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { ClipboardItem } from '../../shared/contracts';
import { transformClipboardText, type ClipboardTransformAction } from '../../shared/domainLogic';
import { inspectImageLocally } from '../../lib/ocrAndQr';
import { Button } from '../../components/ui/Primitives';

const TRANSFORMS: Array<[ClipboardTransformAction, string]> = [
  ['trim', 'Trim'],
  ['format_json', 'JSON'],
  ['uppercase', 'UPPER'],
  ['lowercase', 'lower'],
  ['url_encode', 'URL Encode'],
  ['url_decode', 'URL Decode'],
  ['sort_lines', 'Sort'],
  ['unique_lines', 'Dedupe'],
  ['split_lines', 'Split Lines'],
];

function formatCompactMeta(item: ClipboardItem): string {
  const parts: string[] = [];
  if (item.sourceApp && item.sourceApp !== 'System Clipboard') parts.push(item.sourceApp);
  try {
    parts.push(new Date(item.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  } catch {
    // ignore invalid date
  }
  if (item.expiresAt) {
    try {
      parts.push(`Expires ${new Date(item.expiresAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`);
    } catch {
      // ignore invalid date
    }
  }
  return parts.join(' · ');
}

export function ClipboardInspector({
  selected,
  stackCount = 0,
  onCopy,
  onUpdateClipboard,
  onDeleteClipboard,
  onAddToStack,
  onOpenStack,
  onNotify,
}: {
  selected: ClipboardItem;
  stackCount?: number;
  onCopy: (text: string, imageDataUrl?: string) => Promise<void>;
  onUpdateClipboard: (id: string, patch: Partial<ClipboardItem>) => Promise<void>;
  onDeleteClipboard?: (id: string) => Promise<void>;
  onAddToStack?: (item: ClipboardItem) => void;
  onOpenStack?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState(selected.notes || '');
  const [showNote, setShowNote] = useState(Boolean(selected.notes?.trim()));
  const [showTransforms, setShowTransforms] = useState(false);
  const [imageScanResult, setImageScanResult] = useState<{ qrPayload: string | null; colors: string[] } | null>(null);

  React.useEffect(() => {
    setEditing(false);
    setNoteDraft(selected.notes || '');
    setShowNote(Boolean(selected.notes?.trim()));
    setImageScanResult(null);
    setShowTransforms(false);
  }, [selected.id, selected.notes]);

  const handleTransform = async (action: ClipboardTransformAction) => {
    const res = transformClipboardText(selected.textContent, action);
    if (!res.ok) { onNotify(res.error); return; }
    await onUpdateClipboard(selected.id, { textContent: res.value });
    onNotify(`Applied ${action.replace('_', ' ')}.`);
  };

  const handleInspectImage = async () => {
    if (!selected.imageDataUrl) return;
    const report = await inspectImageLocally(selected.imageDataUrl, selected.textContent, selected.sourceApp);
    setImageScanResult({ qrPayload: report.qrPayload, colors: report.dominantColors });
    onNotify(report.qrPayload ? `Decoded QR: ${report.qrPayload}` : `Extracted ${report.dominantColors.length} palette colors.`);
  };

  const isCodeLike = selected.contentType === 'code' || selected.contentType === 'color';

  return (
    <div className="w-full h-fit rounded-[20px] bg-[var(--color-bg-surface)] p-7 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)] space-y-6">
      {/* Ultra-minimal header: quiet timestamp/source on left, 1 primary CTA + quiet icons on right */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          {selected.contentType === 'color' && (
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-[4px] ring-1 ring-[var(--color-border-strong)]"
              style={{ backgroundColor: selected.textContent.trim() }}
              aria-hidden="true"
            />
          )}
          <p className="truncate text-[12.5px] font-medium text-[var(--color-text-muted)]">
            {formatCompactMeta(selected)}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {selected.imageDataUrl && (
            <button
              type="button"
              onClick={() => void handleInspectImage()}
              title="Inspect QR & dominant colors"
              aria-label="Inspect QR and dominant colors"
              className="flex h-8.5 w-8.5 items-center justify-center rounded-[10px] text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              <QrCode className="h-4 w-4" />
            </button>
          )}
          {selected.contentType !== 'image' && (
            <button
              type="button"
              onClick={() => { setEditing(true); setEditDraft(selected.textContent); }}
              title="Edit entry"
              aria-label="Edit entry"
              className="flex h-8.5 w-8.5 items-center justify-center rounded-[10px] text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
            >
              <Edit2 className="h-4 w-4" />
            </button>
          )}
          {(onAddToStack || onOpenStack) && (
            <button
              type="button"
              data-testid="toggle-paste-stack-btn"
              onClick={() => {
                if (stackCount > 0 && onOpenStack) onOpenStack();
                else if (onAddToStack) onAddToStack(selected);
              }}
              title={stackCount > 0 ? `Open Paste Stack (${stackCount})` : 'Add to Paste Stack'}
              aria-label={stackCount > 0 ? `Open Paste Stack (${stackCount})` : 'Add to Paste Stack'}
              className={`inline-flex h-8.5 items-center gap-1.5 rounded-[10px] px-2 text-[12px] font-medium transition-colors ${
                stackCount > 0
                  ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] ring-1 ring-[var(--color-primary-border)]'
                  : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <Layers className="h-4 w-4" />
              {stackCount > 0 && <span className="font-mono text-[11px] tabular-nums">{stackCount}</span>}
            </button>
          )}
          {onDeleteClipboard && (
            <button
              type="button"
              onClick={() => void onDeleteClipboard(selected.id)}
              title="Delete entry"
              aria-label="Delete entry"
              className="flex h-8.5 w-8.5 items-center justify-center rounded-[10px] text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <Button variant="primary" size="sm" className="ml-1" onClick={() => void onCopy(selected.textContent, selected.imageDataUrl || undefined)}>
            <Copy className="h-3.5 w-3.5" />
            Copy
          </Button>
        </div>
      </div>

      {selected.isSensitive && (
        <div className="flex items-start gap-3 rounded-[12px] bg-[var(--color-warning-subtle)] px-4 py-3.5 text-[12.5px] text-[var(--color-warning-text)] ring-1 ring-[var(--color-warning-border)]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p>
            <span className="font-semibold">{selected.sensitiveReason}.</span> Excluded from search and exports.
          </p>
        </div>
      )}

      {/* Hero Preview Surface */}
      {selected.imageDataUrl ? (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-[14px] bg-[var(--color-bg-canvas)]/90 p-4 ring-1 ring-[var(--color-border-subtle)]">
            <img src={selected.imageDataUrl} alt="Clipboard image full preview" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="max-h-80 w-full rounded-[8px] object-contain" />
          </div>
          {imageScanResult && (
            <div className="rounded-[12px] bg-[var(--color-bg-canvas)]/80 p-4 text-[13px] ring-1 ring-[var(--color-border-subtle)] space-y-3">
              <p className="font-medium text-[var(--color-text-primary)]">
                QR Code: <span className="font-mono">{imageScanResult.qrPayload || 'None detected'}</span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {imageScanResult.colors.map((hex) => (
                  <button key={hex} type="button" onClick={() => void onCopy(hex)} className="inline-flex items-center gap-1.5 rounded-[8px] bg-[var(--color-bg-surface)] px-2.5 py-1 font-mono text-[12px] ring-1 ring-[var(--color-border-subtle)] hover:ring-[var(--color-border-strong)]">
                    <span className="h-3 w-3 rounded-[3px]" style={{ backgroundColor: hex }} />
                    {hex}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : editing ? (
        <div className="space-y-3">
          <textarea rows={8} value={editDraft} onChange={(e) => setEditDraft(e.target.value)} className="w-full rounded-[14px] bg-[var(--color-bg-canvas)] p-5 font-mono text-[13px] leading-relaxed ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/40" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={() => void onUpdateClipboard(selected.id, { textContent: editDraft }).then(() => { setEditing(false); onNotify('Updated entry.'); })}>
              <Check className="h-3.5 w-3.5" />
              Save
            </Button>
          </div>
        </div>
      ) : (
        <pre
          className={`max-h-[340px] min-h-[140px] overflow-auto whitespace-pre-wrap rounded-[14px] bg-[var(--color-bg-canvas)]/90 px-6 py-6 text-[14.5px] leading-[1.7] text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)] ${
            isCodeLike ? 'font-mono text-[13px] break-all' : 'font-sans break-words'
          }`}
        >
          {selected.textContent}
        </pre>
      )}

      {/* Quiet single-row metadata & progressive-disclosure toggles */}
      <div className="space-y-3 border-t border-[var(--color-border-subtle)] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            aria-label="Clipboard item collection"
            value={selected.collectionName}
            onChange={(e) => void onUpdateClipboard(selected.id, { collectionName: e.target.value })}
            className="h-8 rounded-full bg-[var(--color-bg-canvas)]/80 px-3 text-[12px] font-medium text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] focus:outline-none"
          >
            {['General', 'Work', 'Code', 'Links', 'Design', 'Images', 'Notes'].map((col) => (
              <option key={col} value={col}>{col}</option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowNote((v) => !v)}
              aria-expanded={showNote}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors ${
                showNote
                  ? 'bg-[var(--color-bg-subtle)] text-[var(--color-text-primary)]'
                  : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              <StickyNote className="h-3.5 w-3.5" />
              {selected.notes?.trim() ? 'Note' : '+ Note'}
            </button>
            {selected.contentType !== 'image' && (
              <button
                type="button"
                onClick={() => setShowTransforms((v) => !v)}
                aria-expanded={showTransforms}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors ${
                  showTransforms
                    ? 'bg-[var(--color-bg-subtle)] text-[var(--color-text-primary)]'
                    : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                }`}
              >
                <Wand2 className="h-3.5 w-3.5" />
                Transform
                <ChevronDown className={`h-3 w-3 transition-transform ${showTransforms ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {showNote && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  void onUpdateClipboard(selected.id, { notes: noteDraft }).then(() => onNotify('Saved note.'));
                }
              }}
              placeholder="Add context note…"
              aria-label="Clipboard item note"
              className="h-9 flex-1 rounded-[10px] bg-[var(--color-bg-canvas)]/80 px-3.5 text-[13px] ring-1 ring-[var(--color-border-subtle)] focus:ring-[var(--color-primary-border)] focus:outline-none"
            />
            <Button variant="secondary" size="sm" onClick={() => void onUpdateClipboard(selected.id, { notes: noteDraft }).then(() => onNotify('Saved note.'))}>
              Save
            </Button>
          </div>
        )}

        {showTransforms && selected.contentType !== 'image' && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {TRANSFORMS.map(([action, label]) => (
              <button
                key={action}
                type="button"
                onClick={() => void handleTransform(action)}
                className="rounded-full bg-[var(--color-bg-canvas)]/80 px-3 py-1.5 text-[11.5px] font-medium text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] transition-colors hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
