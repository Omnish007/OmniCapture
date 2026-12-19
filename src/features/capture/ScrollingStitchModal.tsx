import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Layers, Plus, Save, Trash2, X } from 'lucide-react';
import { renderWorkspaceBackdropCanvas } from '../../lib/imageProcessor';
import { Button } from '../../components/ui/Primitives';

interface SegmentItem {
  id: string;
  label: string;
  canvas: HTMLCanvasElement;
}

export function ScrollingStitchModal({
  onClose,
  onSaveStitched,
  onNotify,
}: {
  onClose: () => void;
  onSaveStitched: (payload: { title: string; dataUrl: string; width: number; height: number }) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const [segments, setSegments] = useState<SegmentItem[]>(() => {
    const base = renderWorkspaceBackdropCanvas(860, 520);
    const seg1 = document.createElement('canvas');
    seg1.width = 760;
    seg1.height = 280;
    seg1.getContext('2d')?.drawImage(base, 48, 36, 760, 280, 0, 0, 760, 280);

    const seg2 = document.createElement('canvas');
    seg2.width = 760;
    seg2.height = 280;
    seg2.getContext('2d')?.drawImage(base, 48, 220, 760, 280, 0, 0, 760, 280);

    return [
      { id: 'seg-1', label: 'Segment 1 (Top Fold)', canvas: seg1 },
      { id: 'seg-2', label: 'Segment 2 (Scrolled Lower)', canvas: seg2 },
    ];
  });
  const [overlapPx, setOverlapPx] = useState(48);
  const [title, setTitle] = useState(`Scrolling_Stitch_${new Date().toISOString().slice(0, 10)}`);
  const [saving, setSaving] = useState(false);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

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

  useEffect(() => {
    const out = previewCanvasRef.current;
    if (!out || segments.length === 0) return;
    const width = Math.max(...segments.map((s) => s.canvas.width));
    const totalHeight = segments.reduce((sum, s, idx) => sum + s.canvas.height - (idx > 0 ? overlapPx : 0), 0);
    out.width = width;
    out.height = Math.max(120, totalHeight);
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, out.width, out.height);
    let y = 0;
    segments.forEach((seg, idx) => {
      const topTrim = idx > 0 ? Math.min(overlapPx, seg.canvas.height - 20) : 0;
      const drawH = seg.canvas.height - topTrim;
      ctx.drawImage(seg.canvas, 0, topTrim, seg.canvas.width, drawH, 0, y, seg.canvas.width, drawH);
      if (idx > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(out.width, y);
        ctx.stroke();
        ctx.restore();
      }
      y += drawH;
    });
  }, [segments, overlapPx]);

  const handleUploadSegment = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => onNotify(`Could not read "${file.name}".`);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => onNotify(`"${file.name}" is not a valid image.`);
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d')?.drawImage(img, 0, 0);
        setSegments((prev) => [...prev, { id: `seg-${Date.now()}`, label: file.name, canvas: c }]);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    const out = previewCanvasRef.current;
    if (!out) return;
    setSaving(true);
    try {
      // Redraw clean without dashed seam guide before exporting
      const clean = document.createElement('canvas');
      clean.width = out.width;
      clean.height = out.height;
      const ctx = clean.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, clean.width, clean.height);
        let y = 0;
        segments.forEach((seg, idx) => {
          const topTrim = idx > 0 ? Math.min(overlapPx, seg.canvas.height - 20) : 0;
          const drawH = seg.canvas.height - topTrim;
          ctx.drawImage(seg.canvas, 0, topTrim, seg.canvas.width, drawH, 0, y, seg.canvas.width, drawH);
          y += drawH;
        });
      }
      await onSaveStitched({
        title: title.trim() || 'Scrolling Capture Stitch',
        dataUrl: clean.toDataURL('image/png'),
        width: clean.width,
        height: clean.height,
      });
      onNotify('Saved stitched scrolling capture to SQLite library.');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-overlay-scrim)] backdrop-blur-[4px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scrolling Capture Stitcher"
      data-testid="scrolling-stitch-modal"
    >
      <div className="modal-enter flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-[20px] bg-[var(--color-bg-elevated)] ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-lg)]">
        <header className="flex items-center justify-between gap-4 border-b border-[var(--color-border-subtle)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] shrink-0">
              <Layers className="h-4 w-4" />
            </span>
            <h2 className="font-[var(--font-display)] text-[15.5px] font-semibold text-[var(--color-text-primary)]">
              Scrolling & Multi-Segment Stitcher
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close stitcher" className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-5 overflow-y-auto border-r border-[var(--color-border-subtle)] p-5 text-xs">
            <label className="block">
              <span className="text-[var(--color-text-secondary)]">Output Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1.5 h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 text-sm ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]"
              />
            </label>

            <label className="block">
              <span className="flex justify-between text-[var(--color-text-secondary)]">
                <span>Seam Overlap Trim</span>
                <span className="font-mono tabular-nums">{overlapPx}px</span>
              </span>
              <input
                type="range"
                min={0}
                max={160}
                step={4}
                value={overlapPx}
                onChange={(e) => setOverlapPx(Number(e.target.value))}
                className="mt-1 w-full accent-[var(--color-primary)]"
              />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--color-text-secondary)]">Segments ({segments.length})</span>
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--color-border-default)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--color-bg-subtle)]">
                  <Plus className="h-3 w-3" />
                  Add Image
                  <input type="file" accept="image/*" onChange={handleUploadSegment} className="hidden" />
                </label>
              </div>
              {segments.map((seg) => (
                <div key={seg.id} className="flex items-center justify-between rounded-[var(--radius-sm)] bg-[var(--color-bg-canvas)]/80 px-3 py-2 ring-1 ring-[var(--color-border-subtle)]">
                  <span className="truncate font-medium">{seg.label} ({seg.canvas.width}×{seg.canvas.height})</span>
                  {segments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSegments((prev) => prev.filter((s) => s.id !== seg.id))}
                      aria-label={`Remove ${seg.label}`}
                      className="text-[var(--color-text-muted)] hover:text-[var(--color-error-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-warning-border)] bg-[var(--color-warning-subtle)] p-2.5 text-[11px] text-[var(--color-warning-text)]">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>Sticky headers or animated page sections may cause seam alignment drift — inspect dashed orange seam lines before saving.</span>
            </div>
          </div>

          <div className="lg:col-span-8 overflow-auto bg-[var(--color-bg-canvas)]/75 p-6 flex justify-center">
            <canvas ref={previewCanvasRef} className="max-w-full rounded-[var(--radius-md)] ring-1 ring-[var(--color-border-default)] shadow-[var(--shadow-surface-md)]" />
          </div>
        </div>

        <footer className="flex items-center justify-end gap-2.5 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/35 px-6 py-3.5">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" disabled={saving || segments.length === 0} onClick={() => void handleSave()}>
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Stitching…' : 'Save Stitched Capture'}
          </Button>
        </footer>
      </div>
    </div>
  );
}
