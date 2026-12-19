import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeKeptSegments,
  consumePasteStackHead,
  evaluateWorkflowCondition,
  expandSmartSnippet,
  findMatchingWorkflow,
  findNextPlaybackTimeMs,
  formatChaptersMarkdown,
  movePasteStackItem,
  normalizeCutSegments,
  parseSnippetPlaceholders,
  type PasteStackEntry,
} from './smartFeatures';
import type { WorkflowDefinition } from './contracts';

describe('Smart Snippet Forms', () => {
  it('parses text, default, choice, and multiline placeholders while skipping built-ins', () => {
    const template =
      'Date: {{date}}\nEnv: {{env:Staging|Production|Local}}\nOwner: {{owner|Alex}}\nClip: {{clipboard}}\nNotes: {{notes:multiline}}';
    const fields = parseSnippetPlaceholders(template);
    assert.equal(fields.length, 3);
    assert.deepEqual(fields.map((f) => f.key), ['env', 'owner', 'notes']);
    assert.equal(fields[0].kind, 'choice');
    assert.deepEqual(fields[0].options, ['Staging', 'Production', 'Local']);
    assert.equal(fields[1].defaultValue, 'Alex');
    assert.equal(fields[2].kind, 'multiline');
  });

  it('expands custom values, defaults, date, and clipboard text cleanly', () => {
    const fixedDate = new Date('2026-12-18T14:30:00.000Z');
    const out = expandSmartSnippet(
      '[{{date}}] {{env:Staging|Production}} - {{owner|Team}}: {{clipboard}}',
      { owner: 'Sam', env: 'Production' },
      'ERR_TIMEOUT',
      fixedDate,
    );
    assert.equal(out, '[2026-12-18] Production - Sam: ERR_TIMEOUT');
  });
});

describe('Visual Paste Stack', () => {
  const sample: PasteStackEntry[] = [
    { id: '1', clipboardId: 'c1', label: 'A', textContent: 'alpha', contentType: 'text', pasteCount: 0, lockedRepeat: false },
    { id: '2', clipboardId: 'c2', label: 'B', textContent: 'beta', contentType: 'text', pasteCount: 0, lockedRepeat: false },
  ];

  it('consumes head in consume mode', () => {
    const res = consumePasteStackHead(sample, 'consume');
    assert.equal(res.popped?.textContent, 'alpha');
    assert.equal(res.popped?.pasteCount, 1);
    assert.equal(res.nextStack.length, 1);
    assert.equal(res.nextStack[0].textContent, 'beta');
  });

  it('keeps head pinned in repeat mode or when lockedRepeat is true', () => {
    const res1 = consumePasteStackHead(sample, 'repeat');
    assert.equal(res1.nextStack.length, 2);
    assert.equal(res1.nextStack[0].textContent, 'alpha');
    assert.equal(res1.nextStack[0].pasteCount, 1);

    const locked: PasteStackEntry[] = [{ ...sample[0], lockedRepeat: true }, sample[1]];
    const res2 = consumePasteStackHead(locked, 'consume');
    assert.equal(res2.nextStack.length, 2);
    assert.equal(res2.nextStack[0].textContent, 'alpha');
    assert.equal(res2.nextStack[0].pasteCount, 1);
  });

  it('rotates head to tail in cycle mode and reorders cleanly', () => {
    const cycled = consumePasteStackHead(sample, 'cycle');
    assert.deepEqual(cycled.nextStack.map((i) => i.textContent), ['beta', 'alpha']);
    const moved = movePasteStackItem(sample, 1, 0);
    assert.deepEqual(moved.map((i) => i.textContent), ['beta', 'alpha']);
  });
});

describe('Multi-Cut Timeline & Chapters', () => {
  it('merges overlapping cuts and computes kept playback segments', () => {
    const cuts = normalizeCutSegments(
      [
        { id: 'a', startMs: 2000, endMs: 5000 },
        { id: 'b', startMs: 4000, endMs: 7000 },
      ],
      10000,
    );
    assert.equal(cuts.length, 1);
    assert.equal(cuts[0].startMs, 2000);
    assert.equal(cuts[0].endMs, 7000);

    const kept = computeKeptSegments(500, 9500, cuts, 10000);
    assert.deepEqual(kept, [
      { startMs: 500, endMs: 2000 },
      { startMs: 7000, endMs: 9500 },
    ]);

    assert.deepEqual(findNextPlaybackTimeMs(3000, kept), { nextMs: 7000, ended: false });
    assert.deepEqual(findNextPlaybackTimeMs(1000, kept), { nextMs: null, ended: false });
    assert.deepEqual(findNextPlaybackTimeMs(9600, kept), { nextMs: 500, ended: true });
  });

  it('formats sorted chapters as Markdown', () => {
    const md = formatChaptersMarkdown([
      { id: 'c2', timeMs: 65000, title: 'Outro', note: 'Summary' },
      { id: 'c1', timeMs: 0, title: 'Intro', note: '' },
    ]);
    assert.equal(md, '00:00 Intro\n01:05 Outro — Summary');
  });
});

describe('Conditional Workflow Evaluator', () => {
  const wf: WorkflowDefinition = {
    id: 'wf-1',
    name: 'Invoice Router',
    description: '',
    triggerMode: 'region',
    enabled: true,
    stopOnError: true,
    actions: ['run_ocr', 'route_collection'],
    conditions: [
      { id: '1', field: 'ocrText', operator: 'contains', value: 'invoice' },
      { id: '2', field: 'width', operator: 'gte', value: '800' },
    ],
    targetCollectionId: 'col-1',
    defaultTag: 'finance',
    lastRunAt: null,
    runCount: 0,
    createdAt: '2026-12-18T00:00:00.000Z',
  };

  it('matches only when all conditions pass', () => {
    assert.equal(evaluateWorkflowCondition(wf.conditions[0], { mode: 'region', sourceApp: 'Chrome', ocrText: 'Total Invoice #42', width: 1000 }), true);
    assert.equal(
      findMatchingWorkflow([wf], { mode: 'region', sourceApp: 'Chrome', ocrText: 'Total Invoice #42', width: 1000 })?.id,
      'wf-1',
    );
    assert.equal(
      findMatchingWorkflow([wf], { mode: 'region', sourceApp: 'Chrome', ocrText: 'Total Invoice #42', width: 640 }),
      undefined,
    );
  });
});
