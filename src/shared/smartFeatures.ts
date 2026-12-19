import type {
  CaptureMode,
  RecordingChapter,
  RecordingCutSegment,
  WorkflowCondition,
  WorkflowDefinition,
} from './contracts';

// ============================================================
// 1. Smart Snippet Forms (Dynamic Placeholders)
// ============================================================
export type SnippetPlaceholderKind = 'text' | 'multiline' | 'choice';

export interface SnippetPlaceholder {
  token: string;
  key: string;
  label: string;
  kind: SnippetPlaceholderKind;
  defaultValue: string;
  options: string[];
}

const BUILTIN_SNIPPET_KEYS = new Set(['date', 'time', 'datetime', 'session', 'clipboard']);

function toHumanLabel(raw: string): string {
  return raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function parseSnippetPlaceholders(template: string): SnippetPlaceholder[] {
  const seen = new Set<string>();
  const fields: SnippetPlaceholder[] = [];
  const regex = /\{\{([^{}]+)\}\}/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(template)) !== null) {
    const rawInner = match[1].trim();
    if (!rawInner) continue;
    const baseKey = rawInner.split(/[:|]/)[0].trim().toLowerCase();
    if (!baseKey || BUILTIN_SNIPPET_KEYS.has(baseKey) || seen.has(baseKey)) continue;
    seen.add(baseKey);

    if (rawInner.includes(':')) {
      const [keyPart, specPart] = rawInner.split(':', 2);
      const cleanKey = keyPart.trim();
      const spec = specPart.trim();
      if (spec.toLowerCase() === 'multiline' || spec.toLowerCase() === 'textarea') {
        fields.push({
          token: match[0],
          key: cleanKey,
          label: toHumanLabel(cleanKey),
          kind: 'multiline',
          defaultValue: '',
          options: [],
        });
      } else if (spec.includes('|')) {
        const opts = spec.split('|').map((s) => s.trim()).filter(Boolean);
        fields.push({
          token: match[0],
          key: cleanKey,
          label: toHumanLabel(cleanKey),
          kind: 'choice',
          defaultValue: opts[0] ?? '',
          options: opts,
        });
      } else {
        fields.push({
          token: match[0],
          key: cleanKey,
          label: toHumanLabel(cleanKey),
          kind: 'text',
          defaultValue: spec,
          options: [],
        });
      }
    } else if (rawInner.includes('|')) {
      const [keyPart, defPart] = rawInner.split('|', 2);
      const cleanKey = keyPart.trim();
      fields.push({
        token: match[0],
        key: cleanKey,
        label: toHumanLabel(cleanKey),
        kind: 'text',
        defaultValue: defPart.trim(),
        options: [],
      });
    } else {
      fields.push({
        token: match[0],
        key: rawInner,
        label: toHumanLabel(rawInner),
        kind: 'text',
        defaultValue: '',
        options: [],
      });
    }
  }
  return fields;
}

export function expandSmartSnippet(
  template: string,
  values: Record<string, string> = {},
  clipboardText = '',
  now: Date = new Date(),
): string {
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);
  return template.replace(/\{\{([^{}]+)\}\}/g, (_whole, innerRaw: string) => {
    const inner = innerRaw.trim();
    const key = inner.split(/[:|]/)[0].trim();
    const lower = key.toLowerCase();
    if (lower === 'date') return dateStr;
    if (lower === 'time') return timeStr;
    if (lower === 'datetime') return `${dateStr} ${timeStr}`;
    if (lower === 'session') return 'Wayland/X11 Local';
    if (lower === 'clipboard') return clipboardText;
    if (Object.prototype.hasOwnProperty.call(values, key)) return values[key];
    if (inner.includes('|') && !inner.includes(':')) return inner.split('|', 2)[1].trim();
    if (inner.includes(':')) {
      const spec = inner.split(':', 2)[1].trim();
      if (spec.includes('|')) return spec.split('|')[0].trim();
      if (spec.toLowerCase() !== 'multiline' && spec.toLowerCase() !== 'textarea') return spec;
    }
    return '';
  });
}

// ============================================================
// 2. Visual Paste Stack (Sequential Queue with Repeat/Cycle)
// ============================================================
export type PasteStackMode = 'consume' | 'repeat' | 'cycle';

export interface PasteStackEntry {
  id: string;
  clipboardId: string;
  label: string;
  textContent: string;
  imageDataUrl?: string;
  contentType: string;
  pasteCount: number;
  lockedRepeat: boolean;
}

export function consumePasteStackHead(
  stack: PasteStackEntry[],
  mode: PasteStackMode,
): { popped: PasteStackEntry | null; nextStack: PasteStackEntry[] } {
  if (stack.length === 0) return { popped: null, nextStack: [] };
  const head = stack[0];
  const updatedHead: PasteStackEntry = { ...head, pasteCount: head.pasteCount + 1 };

  // Per-item Repeat lock always keeps the head pinned until unlocked
  if (head.lockedRepeat || mode === 'repeat') {
    return { popped: updatedHead, nextStack: [updatedHead, ...stack.slice(1)] };
  }
  if (mode === 'cycle') {
    return { popped: updatedHead, nextStack: [...stack.slice(1), updatedHead] };
  }
  return { popped: updatedHead, nextStack: stack.slice(1) };
}

export function movePasteStackItem(
  stack: PasteStackEntry[],
  fromIdx: number,
  toIdx: number,
): PasteStackEntry[] {
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= stack.length || toIdx >= stack.length || fromIdx === toIdx) {
    return stack;
  }
  const copy = [...stack];
  const [item] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, item);
  return copy;
}

// ============================================================
// 3. Multi-Cut Timeline Segments & Chapter Markdown Export
// ============================================================
export interface TimeSegment {
  startMs: number;
  endMs: number;
}

export function normalizeCutSegments(cuts: RecordingCutSegment[], durationMs: number): RecordingCutSegment[] {
  if (durationMs <= 0) return [];
  const valid = cuts
    .map((c) => ({
      ...c,
      startMs: Math.max(0, Math.min(durationMs, Math.round(c.startMs))),
      endMs: Math.max(0, Math.min(durationMs, Math.round(c.endMs))),
    }))
    .filter((c) => c.endMs - c.startMs >= 150)
    .sort((a, b) => a.startMs - b.startMs);

  const merged: RecordingCutSegment[] = [];
  for (const seg of valid) {
    const prev = merged[merged.length - 1];
    if (prev && seg.startMs <= prev.endMs) {
      prev.endMs = Math.max(prev.endMs, seg.endMs);
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

export function computeKeptSegments(
  trimStartMs: number,
  trimEndMs: number,
  cuts: RecordingCutSegment[],
  durationMs: number,
): TimeSegment[] {
  const safeStart = Math.max(0, Math.min(durationMs, trimStartMs));
  const safeEnd = trimEndMs > safeStart ? Math.min(durationMs, trimEndMs) : durationMs;
  if (safeEnd <= safeStart) return [];

  const mergedCuts = normalizeCutSegments(cuts, durationMs);
  const kept: TimeSegment[] = [];
  let cursor = safeStart;

  for (const cut of mergedCuts) {
    if (cut.endMs <= cursor || cut.startMs >= safeEnd) continue;
    if (cut.startMs > cursor) {
      kept.push({ startMs: cursor, endMs: Math.min(cut.startMs, safeEnd) });
    }
    cursor = Math.max(cursor, cut.endMs);
  }
  if (cursor < safeEnd) {
    kept.push({ startMs: cursor, endMs: safeEnd });
  }
  return kept.filter((s) => s.endMs - s.startMs >= 100);
}

export function findNextPlaybackTimeMs(currentMs: number, kept: TimeSegment[]): { nextMs: number | null; ended: boolean } {
  if (kept.length === 0) return { nextMs: null, ended: true };
  for (const seg of kept) {
    if (currentMs >= seg.startMs && currentMs < seg.endMs - 40) return { nextMs: null, ended: false };
    if (currentMs < seg.startMs) return { nextMs: seg.startMs, ended: false };
  }
  return { nextMs: kept[0].startMs, ended: true };
}

export function formatChaptersMarkdown(chapters: RecordingChapter[]): string {
  const sorted = [...chapters].sort((a, b) => a.timeMs - b.timeMs);
  return sorted
    .map((ch) => {
      const totalSec = Math.floor(ch.timeMs / 1000);
      const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const secs = String(totalSec % 60).padStart(2, '0');
      return ch.note.trim() ? `${mins}:${secs} ${ch.title} — ${ch.note.trim()}` : `${mins}:${secs} ${ch.title}`;
    })
    .join('\n');
}

// ============================================================
// 4. Conditional Workflow Evaluator
// ============================================================
export interface WorkflowEvalContext {
  mode: CaptureMode;
  sourceApp: string;
  ocrText: string;
  width: number;
}

export function evaluateWorkflowCondition(condition: WorkflowCondition, ctx: WorkflowEvalContext): boolean {
  const rawVal = condition.value.trim();
  if (!rawVal) return true;

  if (condition.field === 'width') {
    const target = Number(rawVal);
    if (Number.isNaN(target)) return true;
    return condition.operator === 'equals' ? ctx.width === target : ctx.width >= target;
  }

  const hay =
    condition.field === 'mode'
      ? ctx.mode.toLowerCase()
      : condition.field === 'sourceApp'
        ? ctx.sourceApp.toLowerCase()
        : ctx.ocrText.toLowerCase();
  const needle = rawVal.toLowerCase();

  if (condition.operator === 'equals') return hay === needle;
  return hay.includes(needle);
}

export function findMatchingWorkflow(
  workflows: WorkflowDefinition[],
  ctx: WorkflowEvalContext,
): WorkflowDefinition | undefined {
  return workflows.find((wf) => {
    if (!wf.enabled || wf.triggerMode !== ctx.mode) return false;
    if (!wf.conditions || wf.conditions.length === 0) return true;
    return wf.conditions.every((cond) => evaluateWorkflowCondition(cond, ctx));
  });
}
