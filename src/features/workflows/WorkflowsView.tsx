import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Copy,
  Edit3,
  History,
  Play,
  Plus,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import type {
  CaptureMode,
  CollectionItem,
  WorkflowActionType,
  WorkflowCondition,
  WorkflowDefinition,
  WorkflowRun,
} from '../../shared/contracts';
import { Button, SectionHeader, Switch } from '../../components/ui/Primitives';

const ACTION_LABELS: Record<WorkflowActionType, string> = {
  save_library: 'Save to Library',
  copy_clipboard: 'Copy to Clipboard',
  open_editor: 'Open Editor',
  run_ocr: 'Extract Text (OCR)',
  pin_floating: 'Pin on Screen',
  auto_tag: 'Apply Tag',
  route_collection: 'Route to Collection',
};

const FIELD_LABELS: Record<WorkflowCondition['field'], string> = {
  mode: 'Capture mode',
  sourceApp: 'Source app',
  ocrText: 'Extracted text',
  width: 'Width (px)',
};

export const WorkflowsView = React.memo(function WorkflowsView({
  workflows,
  workflowRuns,
  collections = [],
  onCreateWorkflow,
  onUpdateWorkflow,
  onDeleteWorkflow,
  onDuplicateWorkflow,
  onToggleWorkflow,
  onRunWorkflow,
}: {
  workflows: WorkflowDefinition[];
  workflowRuns: WorkflowRun[];
  collections?: CollectionItem[];
  onCreateWorkflow: (payload: Omit<WorkflowDefinition, 'id' | 'lastRunAt' | 'runCount' | 'createdAt'>) => Promise<void>;
  onUpdateWorkflow: (id: string, patch: Partial<WorkflowDefinition>) => Promise<void>;
  onDeleteWorkflow: (id: string) => Promise<void>;
  onDuplicateWorkflow: (id: string) => Promise<void>;
  onToggleWorkflow: (id: string, enabled: boolean) => Promise<void>;
  onRunWorkflow: (id: string) => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingEnabled, setEditingEnabled] = useState<boolean>(true);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [triggerMode, setTriggerMode] = useState<CaptureMode>('region');
  const [selectedActions, setSelectedActions] = useState<WorkflowActionType[]>(['save_library', 'copy_clipboard']);
  const [conditions, setConditions] = useState<WorkflowCondition[]>([]);
  const [targetCollectionId, setTargetCollectionId] = useState<string | null>(null);
  const [defaultTag, setDefaultTag] = useState('automated');
  const [stopOnError, setStopOnError] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  React.useEffect(() => {
    if (!confirmDeleteId) return;
    const t = window.setTimeout(() => setConfirmDeleteId(null), 3500);
    return () => window.clearTimeout(t);
  }, [confirmDeleteId]);

  const resetForm = () => {
    setEditingId(null);
    setEditingEnabled(true);
    setName('');
    setDescription('');
    setTriggerMode('region');
    setSelectedActions(['save_library', 'copy_clipboard']);
    setConditions([]);
    setTargetCollectionId(null);
    setDefaultTag('automated');
    setStopOnError(true);
  };

  const loadForEdit = (wf: WorkflowDefinition) => {
    setEditingId(wf.id);
    setEditingEnabled(wf.enabled);
    setName(wf.name);
    setDescription(wf.description);
    setTriggerMode(wf.triggerMode);
    setSelectedActions(wf.actions);
    setConditions(wf.conditions ?? []);
    setTargetCollectionId(wf.targetCollectionId ?? null);
    setDefaultTag(wf.defaultTag);
    setStopOnError(wf.stopOnError);
  };

  const toggleAction = (action: WorkflowActionType) => {
    setSelectedActions((prev) =>
      prev.includes(action) ? prev.filter((a) => a !== action) : [...prev, action],
    );
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= selectedActions.length) return;
    setSelectedActions((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const addCondition = () => {
    setConditions((prev) => [
      ...prev,
      { id: `cond-${Date.now()}`, field: 'ocrText', operator: 'contains', value: '' },
    ]);
  };

  const updateCondition = (id: string, patch: Partial<WorkflowCondition>) => {
    setConditions((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedActions.length === 0) return;
    const payload = {
      name: name.trim(),
      description: description.trim() || `Runs after ${triggerMode.replace('_', ' ')} capture`,
      triggerMode,
      enabled: editingId ? editingEnabled : true,
      stopOnError,
      actions: selectedActions,
      conditions: conditions.filter((c) => c.value.trim().length > 0),
      targetCollectionId: selectedActions.includes('route_collection') ? targetCollectionId : null,
      defaultTag: defaultTag.trim(),
    };

    if (editingId) {
      await onUpdateWorkflow(editingId, payload);
    } else {
      await onCreateWorkflow(payload);
    }
    resetForm();
  };

  const collectionName = (id: string | null) =>
    collections.find((c) => c.id === id)?.name ?? 'Collection';

  return (
    <div className="space-y-10">
      <SectionHeader
        title="Workflows"
        subtitle="Build conditional rules that extract text, apply tags, route captures to collections, and run steps in exact order."
      />

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 space-y-8">
          <div className="space-y-4">
            {workflows.map((wf) => (
              <div
                key={wf.id}
                className={`group rounded-[20px] bg-[var(--color-bg-surface)] p-7 shadow-[var(--shadow-surface-md)] space-y-5 transition-shadow ${
                  editingId === wf.id ? 'ring-2 ring-[var(--color-primary)]/50' : 'ring-1 ring-[var(--color-border-subtle)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] ring-1 ring-[var(--color-primary-border)]">
                      <Workflow className="h-[18px] w-[18px]" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-[var(--font-display)] text-[16px] font-semibold text-[var(--color-text-primary)] truncate">
                        {wf.name}
                      </h3>
                      <p className="mt-1 text-[13px] leading-relaxed text-[var(--color-text-secondary)]">{wf.description}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Switch
                      checked={wf.enabled}
                      onCheckedChange={(next) => void onToggleWorkflow(wf.id, next)}
                      label={`Enable workflow ${wf.name}`}
                    />
                    <div className="flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button type="button" title="Edit workflow" aria-label={`Edit ${wf.name}`} onClick={() => loadForEdit(wf)} className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]">
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" title="Duplicate workflow" aria-label={`Duplicate ${wf.name}`} onClick={() => void onDuplicateWorkflow(wf.id)} className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]">
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      {confirmDeleteId === wf.id ? (
                        <button
                          type="button"
                          aria-label={`Confirm delete ${wf.name}`}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteWorkflow(wf.id);
                          }}
                          className="whitespace-nowrap rounded-[var(--radius-sm)] bg-[var(--color-error-subtle)] px-2 py-1 text-[11px] font-semibold text-[var(--color-error-text)] hover:opacity-90"
                        >
                          Confirm?
                        </button>
                      ) : (
                        <button type="button" title="Delete workflow" aria-label={`Delete ${wf.name}`} onClick={() => setConfirmDeleteId(wf.id)} className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-error-subtle)] hover:text-[var(--color-error-text)]">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <Button variant="secondary" size="sm" className="whitespace-nowrap" onClick={() => void onRunWorkflow(wf.id)}>
                      <Play className="h-3.5 w-3.5" />
                      Run
                    </Button>
                  </div>
                </div>

                {/* Rule conditions summary */}
                {(wf.conditions?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                    <span className="font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[10px]">IF</span>
                    {wf.conditions.map((cond, idx) => (
                      <React.Fragment key={cond.id}>
                        {idx > 0 && <span className="text-[var(--color-text-muted)] text-[11px]">AND</span>}
                        <span className="rounded-[6px] bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] text-amber-800 dark:text-amber-300">
                          {FIELD_LABELS[cond.field]} {cond.operator === 'gte' ? '≥' : cond.operator} &ldquo;{cond.value}&rdquo;
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}

                {/* Pipeline action steps */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[12px]">
                  <span className="rounded-[7px] bg-[var(--color-primary-subtle)] px-2.5 py-1 font-semibold capitalize text-[var(--color-primary-text)] ring-1 ring-[var(--color-primary-border)]">
                    {wf.triggerMode.replace('_', ' ')}
                  </span>
                  {wf.actions.map((act, idx) => (
                    <React.Fragment key={`${act}-${idx}`}>
                      <ArrowRight className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                      <span className="rounded-[7px] bg-[var(--color-bg-subtle)] px-2.5 py-1 font-medium text-[var(--color-text-primary)] ring-1 ring-[var(--color-border-subtle)]">
                        {ACTION_LABELS[act]}
                        {act === 'route_collection' && wf.targetCollectionId ? `: ${collectionName(wf.targetCollectionId)}` : ''}
                      </span>
                    </React.Fragment>
                  ))}
                </div>

                <p className="text-[12px] tabular-nums text-[var(--color-text-muted)]">
                  {wf.runCount} {wf.runCount === 1 ? 'run' : 'runs'}
                  {wf.defaultTag ? ` · Tag: ${wf.defaultTag}` : ''}
                </p>
              </div>
            ))}
          </div>

          <section className="space-y-3 pt-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--color-text-muted)]" />
              <h2 className="font-[var(--font-display)] text-[16px] font-semibold text-[var(--color-text-primary)]">
                Recent Runs <span className="font-normal text-[var(--color-text-muted)]">({workflowRuns.length})</span>
              </h2>
            </div>
            {workflowRuns.length === 0 ? (
              <p className="text-[14px] text-[var(--color-text-muted)]">Run any workflow above to record its activity here.</p>
            ) : (
              <div className="space-y-1.5 rounded-[20px] bg-[var(--color-bg-surface)] p-2.5 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)]">
                {workflowRuns.slice(0, 8).map((run) => (
                  <div key={run.id} className="flex items-start justify-between gap-4 rounded-[13px] px-4 py-3.5 transition-colors hover:bg-[var(--color-bg-subtle)]/60">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--color-text-primary)]">
                        <CheckCircle2 className="h-4 w-4 text-[var(--color-success)] shrink-0" />
                        <span>{run.workflowName || run.workflowId}</span>
                      </p>
                      <p className="mt-1 pl-6 text-[12.5px] text-[var(--color-text-secondary)]">{run.summary}</p>
                    </div>
                    <span className="font-mono text-[11.5px] tabular-nums text-[var(--color-text-muted)] shrink-0">
                      {new Date(run.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Visual Conditional Rule Builder */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="lg:col-span-5 lg:sticky lg:top-20 space-y-6 rounded-[20px] bg-[var(--color-bg-surface)] p-7 ring-1 ring-[var(--color-border-subtle)] shadow-[var(--shadow-surface-md)]"
          data-testid="workflow-builder-form"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-[var(--font-display)] text-[17px] font-semibold tracking-[-0.015em] text-[var(--color-text-primary)]">
              {editingId ? 'Edit Workflow' : 'New Workflow'}
            </h3>
            {editingId && (
              <Button variant="ghost" size="sm" type="button" onClick={resetForm}>
                <X className="h-3.5 w-3.5" />
                Cancel
              </Button>
            )}
          </div>

          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Name</span>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Receipt Auto-Sort" className="h-10 w-full rounded-[11px] bg-[var(--color-bg-canvas)]/80 px-3.5 text-[13.5px] ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-canvas)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none" />
          </label>

          <div className="grid grid-cols-2 gap-3.5">
            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Trigger</span>
              <select value={triggerMode} onChange={(e) => setTriggerMode(e.target.value as CaptureMode)} className="h-10 w-full rounded-[11px] bg-[var(--color-bg-canvas)]/80 px-3 text-[13px] ring-1 ring-[var(--color-border-subtle)]">
                <option value="region">Region</option>
                <option value="window">Window</option>
                <option value="monitor">Monitor</option>
                <option value="fullscreen">Fullscreen</option>
                <option value="last_region">Last Region</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Default Tag</span>
              <input type="text" value={defaultTag} onChange={(e) => setDefaultTag(e.target.value)} className="h-10 w-full rounded-[11px] bg-[var(--color-bg-canvas)]/80 px-3.5 text-[13px] ring-1 ring-[var(--color-border-subtle)] focus:bg-[var(--color-bg-canvas)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none" />
            </label>
          </div>

          {/* Conditions */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <p className="text-[12.5px] font-medium text-[var(--color-text-secondary)]">Conditions (Optional)</p>
              <Button variant="ghost" size="sm" type="button" onClick={addCondition} data-testid="add-condition-btn">
                <Plus className="h-3.5 w-3.5" />
                Add Rule
              </Button>
            </div>
            {conditions.map((cond) => (
              <div key={cond.id} className="flex flex-wrap items-center gap-1.5 rounded-[12px] bg-[var(--color-bg-canvas)]/75 p-2.5 ring-1 ring-[var(--color-border-subtle)]">
                <select value={cond.field} onChange={(e) => updateCondition(cond.id, { field: e.target.value as WorkflowCondition['field'] })} className="h-8 rounded-[6px] bg-[var(--color-bg-surface)] px-2 text-[12px]">
                  <option value="ocrText">OCR Text</option>
                  <option value="sourceApp">Source App</option>
                  <option value="width">Width (px)</option>
                  <option value="mode">Mode</option>
                </select>
                <select value={cond.operator} onChange={(e) => updateCondition(cond.id, { operator: e.target.value as WorkflowCondition['operator'] })} className="h-8 rounded-[6px] bg-[var(--color-bg-surface)] px-2 text-[12px]">
                  <option value="contains">contains</option>
                  <option value="equals">equals</option>
                  <option value="gte">≥</option>
                </select>
                <input
                  type="text"
                  value={cond.value}
                  onChange={(e) => updateCondition(cond.id, { value: e.target.value })}
                  placeholder={cond.field === 'width' ? '1200' : 'invoice'}
                  className="h-8 min-w-[90px] flex-1 rounded-[6px] bg-[var(--color-bg-surface)] px-2.5 text-[12px]"
                />
                <button type="button" aria-label="Remove rule" onClick={() => setConditions((prev) => prev.filter((c) => c.id !== cond.id))} className="p-1 text-[var(--color-text-muted)] hover:text-[var(--color-error-text)]">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Step Selection + Ordering */}
          <div className="space-y-2.5 pt-1">
            <p className="text-[13px] font-medium text-[var(--color-text-secondary)]">Steps & Execution Order</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(Object.keys(ACTION_LABELS) as WorkflowActionType[]).map((action) => {
                const active = selectedActions.includes(action);
                return (
                  <button
                    key={action}
                    type="button"
                    onClick={() => toggleAction(action)}
                    className={`flex items-center gap-2 rounded-[10px] px-3 py-2.5 text-left text-[12px] font-medium transition-colors duration-100 ${
                      active
                        ? 'bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)] ring-1 ring-[var(--color-primary-border)]'
                        : 'bg-[var(--color-bg-canvas)]/75 text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[10px] ${active ? 'bg-[var(--color-primary)] text-white' : 'bg-[var(--color-bg-surface)] text-[var(--color-text-muted)] ring-1 ring-[var(--color-border-default)]'}`}>
                      {active ? '✓' : '+'}
                    </span>
                    <span className="truncate">{ACTION_LABELS[action]}</span>
                  </button>
                );
              })}
            </div>

            {selectedActions.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {selectedActions.map((act, idx) => (
                  <div key={act} className="flex items-center justify-between gap-2 rounded-[11px] bg-[var(--color-bg-canvas)]/75 px-3.5 py-2.5 text-[13px] ring-1 ring-[var(--color-border-subtle)]">
                    <span className="truncate font-medium text-[var(--color-text-primary)]">
                      <span className="mr-2 font-mono text-[11px] text-[var(--color-text-muted)]">{idx + 1}.</span>
                      {ACTION_LABELS[act]}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button type="button" disabled={idx === 0} aria-label="Move step up" onClick={() => moveStep(idx, -1)} className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] disabled:opacity-30"><ArrowUp className="h-3 w-3" /></button>
                      <button type="button" disabled={idx === selectedActions.length - 1} aria-label="Move step down" onClick={() => moveStep(idx, 1)} className="rounded p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-surface)] disabled:opacity-30"><ArrowDown className="h-3 w-3" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedActions.includes('route_collection') && collections.length > 0 && (
              <label className="block space-y-1.5 pt-1">
                <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Target Collection</span>
                <select value={targetCollectionId ?? ''} onChange={(e) => setTargetCollectionId(e.target.value || null)} className="h-9.5 w-full rounded-[11px] bg-[var(--color-bg-canvas)]/80 px-3 text-[13px] ring-1 ring-[var(--color-border-subtle)]">
                  <option value="">Choose collection…</option>
                  {collections.map((col) => <option key={col.id} value={col.id}>{col.name}</option>)}
                </select>
              </label>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-[var(--color-text-secondary)]">
            <input
              type="checkbox"
              checked={stopOnError}
              onChange={(e) => setStopOnError(e.target.checked)}
              className="h-4 w-4 appearance-none rounded-[4px] border border-[var(--color-border-strong)] bg-[var(--color-bg-canvas)] checked:border-[var(--color-primary)] checked:bg-[var(--color-primary)] checked:bg-[url('data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22none%22%20stroke%3D%22white%22%20stroke-width%3D%222.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M3.5%208.5L6.5%2011.5L12.5%204.5%22%2F%3E%3C%2Fsvg%3E')] checked:bg-center checked:bg-no-repeat transition-colors"
            />
            Stop pipeline if any step fails
          </label>

          <Button type="submit" variant="primary" data-testid="save-workflow-btn">
            <Plus className="h-4 w-4" />
            {editingId ? 'Save Changes' : 'Create Workflow'}
          </Button>
        </form>
      </div>
    </div>
  );
});
