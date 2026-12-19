import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, Edit2, QrCode, StickyNote } from 'lucide-react';
import type { ClipboardItem } from '../../shared/contracts';
import { transformClipboardText, type ClipboardTransformAction } from '../../shared/domainLogic';
import { inspectImageLocally } from '../../lib/ocrAndQr';
import { Button } from '../../components/ui/Primitives';

export function ClipboardInspector({
  selected,
  onCopy,
  onUpdateClipboard,
  onNotify,
}: {
  selected: ClipboardItem;
  onCopy: (text: string) => Promise<void>;
  onUpdateClipboard: (id: string, patch: Partial<ClipboardItem>) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState(selected.notes || '');
  const [imageScanResult, setImageScanResult] = useState<{ qrPayload: string | null; colors: string[] } | null>(null);

  React.useEffect(() => {
    setEditing(false);
    setNoteDraft(selected.notes || '');
    setImageScanResult(null);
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

  return (
    <div className="w-full h-fit rounded-[var(--radius-xl)] bg-[var(--color-bg-surface)] p-6 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-sm)] space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-4">
        <div className="min-w-0">
          <h3 className="font-[var(--font-display)] text-[17px] font-semibold capitalize text-[var(--color-text-primary)]">
            {selected.contentType} Preview
          </h3>
          <p className="mt-0.5 text-[13px] text-[var(--color-text-muted)]">
            {selected.sourceApp} · {selected.collectionName} · {new Date(selected.createdAt).toLocaleString()}
            {selected.expiresAt ? ` · Expires ${new Date(selected.expiresAt).toLocaleTimeString()}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {selected.imageDataUrl && (
            <Button variant="secondary" size="sm" onClick={() => void handleInspectImage()}>
              <QrCode className="h-3.5 w-3.5" />
              Inspect
            </Button>
          )}
          {selected.contentType !== 'image' && (
            <Button variant="ghost" size="sm" onClick={() => { setEditing(true); setEditDraft(selected.textContent); }}>
              <Edit2 className="h-3.5 w-3.5" />
              Edit
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={() => void onCopy(selected.textContent)}>
            <Copy className="h-3.5 w-3.5" />
            Copy
          </Button>
        </div>
      </div>

      {selected.isSensitive && (
        <div className="flex items-start gap-3 rounded-[var(--radius-md)] bg-[var(--color-warning-subtle)] p-4 text-[13px] text-[var(--color-warning-text)]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">{selected.sensitiveReason}</p>
            <p className="mt-0.5 opacity-90">Excluded from library search and exports for your privacy.</p>
          </div>
        </div>
      )}

      {selected.imageDataUrl ? (
        <div className="space-y-4">
          <img src={selected.imageDataUrl} alt="Clipboard image full preview" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="max-h-72 w-full rounded-[var(--radius-lg)] object-contain bg-[var(--color-bg-subtle)]" />
          {imageScanResult && (
            <div className="rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-4 text-[13px] space-y-3">
              <p className="font-medium text-[var(--color-text-primary)]">
                QR Code: <span className="font-mono">{imageScanResult.qrPayload || 'None detected'}</span>
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[var(--color-text-muted)]">Colors:</span>
                {imageScanResult.colors.map((hex) => (
                  <button key={hex} type="button" onClick={() => void onCopy(hex)} className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-bg-surface)] px-2.5 py-1 font-mono text-[12px] shadow-[var(--shadow-surface-sm)]">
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
          <textarea rows={7} value={editDraft} onChange={(e) => setEditDraft(e.target.value)} className="w-full rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] p-4 font-mono text-[13px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)]/30" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={() => void onUpdateClipboard(selected.id, { textContent: editDraft }).then(() => { setEditing(false); onNotify('Updated entry.'); })}>
              <Check className="h-3.5 w-3.5" />
              Save
            </Button>
          </div>
        </div>
      ) : (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-[var(--radius-lg)] bg-[var(--color-bg-subtle)] p-4 font-mono text-[13px] leading-relaxed text-[var(--color-text-primary)]">
          {selected.textContent}
        </pre>
      )}

      <div className="grid grid-cols-1 gap-3 border-t border-[var(--color-border-subtle)] pt-5 sm:grid-cols-12">
        <div className="sm:col-span-8 flex items-center gap-2">
          <StickyNote className="h-4 w-4 text-[var(--color-text-muted)] shrink-0" />
          <input type="text" value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} placeholder="Add context note…" aria-label="Clipboard item note" className="h-9 flex-1 rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] px-3 text-[13px]" />
          <Button variant="secondary" size="sm" onClick={() => void onUpdateClipboard(selected.id, { notes: noteDraft }).then(() => onNotify('Saved note.'))}>Save</Button>
        </div>
        <div className="sm:col-span-4">
          <select aria-label="Clipboard item collection" value={selected.collectionName} onChange={(e) => void onUpdateClipboard(selected.id, { collectionName: e.target.value })} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-subtle)] px-3 text-[13px]">
            {['General', 'Work', 'Code', 'Links', 'Design', 'Images', 'Notes'].map((col) => (
              <option key={col} value={col}>{col}</option>
            ))}
          </select>
        </div>
      </div>

      {selected.contentType !== 'image' && (
        <div className="border-t border-[var(--color-border-subtle)] pt-5 space-y-2.5">
          <p className="text-[12px] font-medium text-[var(--color-text-muted)]">Transform Text</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['trim', 'Trim'], ['format_json', 'Format JSON'], ['uppercase', 'UPPERCASE'],
                ['lowercase', 'lowercase'], ['url_encode', 'URL Encode'], ['url_decode', 'URL Decode'],
                ['sort_lines', 'Sort Lines'], ['unique_lines', 'Deduplicate'], ['split_lines', 'Split Lines'],
              ] as Array<[ClipboardTransformAction, string]>
            ).map(([action, label]) => (
              <button key={action} type="button" onClick={() => void handleTransform(action)} className="rounded-[var(--radius-sm)] bg-[var(--color-bg-subtle)] px-3 py-1.5 text-[12px] font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-muted)] hover:text-[var(--color-text-primary)]">
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
