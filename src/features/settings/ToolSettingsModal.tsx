import React, { useEffect, useState } from 'react';
import { Camera, Clipboard, Save, Video, X } from 'lucide-react';
import { DEFAULT_APP_SETTINGS, type AppSettings, type AspectPreset, type RecordingMode, type RecordingQuality } from '../../shared/contracts';
import { DEFAULT_RECORDING_SHORTCUTS } from '../../shared/shortcuts';
import { Button, Switch } from '../../components/ui/Primitives';
import { ShortcutRecorderInput } from '../../components/ui/ShortcutRecorderInput';

export type ToolSettingsKind = 'clipboard' | 'capture' | 'recording';

const MAX_ITEMS_PRESETS = [100, 250, 500, 1000, 2500];

export function ToolSettingsModal({
  tool,
  settings,
  onSave,
  onClose,
}: {
  tool: ToolSettingsKind;
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<AppSettings>(() => structuredClone(settings));
  const [excludedText, setExcludedText] = useState(() => settings.clipboard.excludedApps.join(', '));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-shortcut-recorder="true"][data-listening="true"]')) return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const next = structuredClone(draft);
      if (tool === 'clipboard') {
        next.clipboard.excludedApps = excludedText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
      await onSave(next);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const headerMeta = {
    clipboard: { title: 'Clipboard Preferences', subtitle: 'History limits, pinning safety, privacy filters, and shortcut.', icon: Clipboard },
    capture: { title: 'Screenshot Preferences', subtitle: 'Output format, capture behavior, overlay guides, and shortcuts.', icon: Camera },
    recording: { title: 'Recording Preferences', subtitle: 'Video quality, audio defaults, Auto-Zoom, and live tool shortcuts.', icon: Video },
  }[tool];
  const Icon = headerMeta.icon;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={headerMeta.title}
      data-testid={`tool-settings-modal-${tool}`}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[var(--color-overlay-scrim)] backdrop-blur-[4px] p-4"
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="modal-enter flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[20px] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-surface-lg)] ring-1 ring-[var(--color-border-default)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--color-border-subtle)] px-6 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--color-primary-subtle)] text-[var(--color-primary-text)]">
              <Icon className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-[var(--font-display)] text-[17px] font-semibold text-[var(--color-text-primary)]">
                {headerMeta.title}
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[var(--color-text-muted)]">{headerMeta.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferences"
            className="rounded-[8px] p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {tool === 'clipboard' && (
            <>
              <div className="space-y-3 rounded-[14px] bg-[var(--color-bg-subtle)]/55 p-4 ring-1 ring-[var(--color-border-subtle)]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-semibold text-[var(--color-text-primary)]">Max History Limit</p>
                    <p className="text-[11.5px] text-[var(--color-text-muted)]">Oldest unpinned items auto-prune beyond this count.</p>
                  </div>
                  <span className="font-mono text-[14px] font-semibold tabular-nums text-[var(--color-primary-text)]">
                    {draft.clipboard.maxItems}
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={5000}
                  step={50}
                  value={draft.clipboard.maxItems}
                  onChange={(e) => setDraft({ ...draft, clipboard: { ...draft.clipboard, maxItems: Number(e.target.value) } })}
                  className="w-full accent-[var(--color-primary)]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {MAX_ITEMS_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setDraft({ ...draft, clipboard: { ...draft.clipboard, maxItems: n } })}
                      className={`rounded-[7px] px-2.5 py-1 font-mono text-[11.5px] transition-colors ${
                        draft.clipboard.maxItems === n
                          ? 'bg-[var(--color-primary)] text-white'
                          : 'bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] ring-1 ring-[var(--color-border-subtle)] hover:text-[var(--color-text-primary)]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <ShortcutRecorderInput
                    label="Global Shortcut"
                    value={draft.hotkeys.clipboardPopover}
                    defaultValue={DEFAULT_APP_SETTINGS.hotkeys.clipboardPopover}
                    testId="tool-shortcut-clipboard"
                    onChange={(combo) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, clipboardPopover: combo } })}
                  />
                </div>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Retention (days)</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={draft.clipboard.retentionDays}
                    onChange={(e) => setDraft({ ...draft, clipboard: { ...draft.clipboard, retentionDays: Number(e.target.value) || 30 } })}
                    className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 font-mono text-[12.5px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Deduplicate window (sec)</span>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={Math.round(draft.clipboard.deduplicateWindowMs / 1000)}
                    onChange={(e) => setDraft({ ...draft, clipboard: { ...draft.clipboard, deduplicateWindowMs: (Number(e.target.value) || 0) * 1000 } })}
                    className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 font-mono text-[12.5px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Excluded apps</span>
                  <input
                    type="text"
                    value={excludedText}
                    onChange={(e) => setExcludedText(e.target.value)}
                    placeholder="1Password, Bitwarden"
                    className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 text-[12.5px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]"
                  />
                </label>
              </div>

              <div className="divide-y divide-[var(--color-border-subtle)] rounded-[14px] bg-[var(--color-bg-canvas)]/45 px-4 ring-1 ring-[var(--color-border-subtle)]">
                {[
                  { label: 'Clipboard monitoring', desc: 'Automatically track copied text, links, colors, and images.', checked: draft.clipboard.monitoringEnabled, set: (v: boolean) => setDraft({ ...draft, clipboard: { ...draft.clipboard, monitoringEnabled: v } }) },
                  { label: 'Auto-organize by type', desc: 'Route code, links, colors, and images into smart collections.', checked: draft.clipboard.autoOrganizeEnabled, set: (v: boolean) => setDraft({ ...draft, clipboard: { ...draft.clipboard, autoOrganizeEnabled: v } }) },
                  { label: 'Detect sensitive secrets', desc: 'Warn on API tokens and exclude them from search & exports.', checked: draft.clipboard.detectSensitiveContent, set: (v: boolean) => setDraft({ ...draft, clipboard: { ...draft.clipboard, detectSensitiveContent: v } }) },
                  { label: 'Paste as plain text by default', desc: 'Strip HTML formatting on copy/restore.', checked: draft.clipboard.pasteAsPlainTextDefault, set: (v: boolean) => setDraft({ ...draft, clipboard: { ...draft.clipboard, pasteAsPlainTextDefault: v } }) },
                  { label: 'Clear unpinned on quit', desc: 'Keep only pinned & favorite entries between sessions.', checked: draft.clipboard.clearOnQuit, set: (v: boolean) => setDraft({ ...draft, clipboard: { ...draft.clipboard, clearOnQuit: v } }) },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p className="text-[13px] font-medium text-[var(--color-text-primary)]">{row.label}</p>
                      <p className="text-[11.5px] text-[var(--color-text-muted)]">{row.desc}</p>
                    </div>
                    <Switch checked={row.checked} onCheckedChange={row.set} label={row.label} />
                  </div>
                ))}
              </div>
            </>
          )}

          {tool === 'capture' && (
            <>
              <div className="grid grid-cols-1 gap-3">
                <ShortcutRecorderInput
                  label="Region Shortcut"
                  value={draft.hotkeys.captureRegion}
                  defaultValue={DEFAULT_APP_SETTINGS.hotkeys.captureRegion}
                  testId="tool-shortcut-capture-region"
                  onChange={(combo) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, captureRegion: combo } })}
                />
                <ShortcutRecorderInput
                  label="Fullscreen Shortcut"
                  value={draft.hotkeys.captureFullscreen}
                  defaultValue={DEFAULT_APP_SETTINGS.hotkeys.captureFullscreen}
                  testId="tool-shortcut-capture-fullscreen"
                  onChange={(combo) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, captureFullscreen: combo } })}
                />
                <ShortcutRecorderInput
                  label="Last Region Shortcut"
                  value={draft.hotkeys.captureLastRegion}
                  defaultValue={DEFAULT_APP_SETTINGS.hotkeys.captureLastRegion}
                  testId="tool-shortcut-capture-last"
                  onChange={(combo) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, captureLastRegion: combo } })}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Format</span>
                  <select value={draft.capture.outputFormat} onChange={(e) => setDraft({ ...draft, capture: { ...draft.capture, outputFormat: e.target.value as 'png' | 'jpeg' | 'webp' } })} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 text-[13px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]">
                    <option value="png">PNG</option>
                    <option value="jpeg">JPEG</option>
                    <option value="webp">WebP</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Delay (sec)</span>
                  <input type="number" min={0} max={15} value={draft.capture.delaySeconds} onChange={(e) => setDraft({ ...draft, capture: { ...draft.capture, delaySeconds: Number(e.target.value) || 0 } })} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 font-mono text-[13px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]" />
                </label>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Aspect Preset</span>
                  <select value={draft.capture.aspectPreset} onChange={(e) => setDraft({ ...draft, capture: { ...draft.capture, aspectPreset: e.target.value as AspectPreset } })} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 text-[13px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]">
                    <option value="free">Free</option>
                    <option value="16:9">16:9</option>
                    <option value="4:3">4:3</option>
                    <option value="1:1">1:1</option>
                  </select>
                </label>
              </div>

              <div className="divide-y divide-[var(--color-border-subtle)] rounded-[14px] bg-[var(--color-bg-canvas)]/45 px-4 ring-1 ring-[var(--color-border-subtle)]">
                {[
                  { label: 'Copy to clipboard after capture', checked: draft.capture.copyAfterCapture, set: (v: boolean) => setDraft({ ...draft, capture: { ...draft.capture, copyAfterCapture: v } }) },
                  { label: 'Open Annotation Studio after capture', checked: draft.capture.openEditorAfterCapture, set: (v: boolean) => setDraft({ ...draft, capture: { ...draft.capture, openEditorAfterCapture: v } }) },
                  { label: 'Show floating thumbnail overlay', checked: draft.capture.thumbnailOverlayEnabled, set: (v: boolean) => setDraft({ ...draft, capture: { ...draft.capture, thumbnailOverlayEnabled: v } }) },
                  { label: 'Remember last selected region', checked: draft.capture.rememberLastRegion, set: (v: boolean) => setDraft({ ...draft, capture: { ...draft.capture, rememberLastRegion: v } }) },
                  { label: 'Show pixel magnifier loupe', checked: draft.capture.showMagnifier, set: (v: boolean) => setDraft({ ...draft, capture: { ...draft.capture, showMagnifier: v } }) },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-4 py-3">
                    <span className="text-[13px] font-medium text-[var(--color-text-primary)]">{row.label}</span>
                    <Switch checked={row.checked} onCheckedChange={row.set} label={row.label} />
                  </div>
                ))}
              </div>
            </>
          )}

          {tool === 'recording' && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <ShortcutRecorderInput
                    label="Recording Shortcut"
                    value={draft.hotkeys.startRecording}
                    defaultValue={DEFAULT_APP_SETTINGS.hotkeys.startRecording}
                    testId="tool-shortcut-recording-start"
                    onChange={(combo) => setDraft({ ...draft, hotkeys: { ...draft.hotkeys, startRecording: combo } })}
                  />
                </div>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Default Source</span>
                  <select value={draft.recording.defaultMode} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, defaultMode: e.target.value as RecordingMode } })} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 text-[13px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]">
                    <option value="screen">Screen</option>
                    <option value="window">Window</option>
                    <option value="region">Region</option>
                    <option value="screen_camera">Cam + Screen</option>
                    <option value="audio_only">Audio Only</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Quality</span>
                  <select value={draft.recording.qualityPreset} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, qualityPreset: e.target.value as RecordingQuality } })} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-3 text-[13px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]">
                    <option value="draft">Draft</option>
                    <option value="balanced">Balanced</option>
                    <option value="high">High</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)]">Frame Rate &amp; Countdown</span>
                  <div className="grid grid-cols-2 gap-2">
                    <select value={draft.recording.frameRate} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, frameRate: Number(e.target.value) } })} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-2.5 text-[12.5px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]">
                      <option value={24}>24 fps</option>
                      <option value={30}>30 fps</option>
                      <option value={60}>60 fps</option>
                    </select>
                    <input type="number" min={0} max={10} value={draft.recording.countdownSeconds} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, countdownSeconds: Number(e.target.value) || 0 } })} className="h-9 w-full rounded-[var(--radius-md)] bg-[var(--color-bg-canvas)]/85 px-2.5 font-mono text-[12.5px] ring-1 ring-[var(--color-border-default)] focus:outline-none focus:ring-[var(--color-focus-ring)]" title="Countdown seconds" />
                  </div>
                </label>
              </div>

              <div className="space-y-2.5 rounded-[14px] bg-[var(--color-bg-subtle)]/45 p-3.5 ring-1 ring-[var(--color-border-subtle)]">
                <div className="flex items-center justify-between gap-2 pb-1">
                  <p className="text-[12px] font-semibold text-[var(--color-text-primary)]">Live Recording Shortcuts</p>
                  <span className="text-[11px] text-[var(--color-text-muted)]">Press again to toggle off</span>
                </div>
                <div className="grid grid-cols-1 gap-3">
                  <ShortcutRecorderInput
                    label="Auto-Zoom"
                    description="Press once to follow cursor zoom, press again to disable."
                    value={draft.recording.autoZoomKey}
                    defaultValue={DEFAULT_RECORDING_SHORTCUTS.autoZoom}
                    testId="shortcut-recorder-zoom"
                    onChange={(combo) => setDraft({ ...draft, recording: { ...draft.recording, autoZoomKey: combo } })}
                  />
                  <ShortcutRecorderInput
                    label="Live Draw (Pen / Arrow)"
                    description="Cycle Pen, Arrow, and Off while recording."
                    value={draft.recording.liveDrawKey}
                    defaultValue={DEFAULT_RECORDING_SHORTCUTS.liveDraw}
                    testId="shortcut-recorder-draw"
                    onChange={(combo) => setDraft({ ...draft, recording: { ...draft.recording, liveDrawKey: combo } })}
                  />
                  <ShortcutRecorderInput
                    label="Spotlight"
                    description="Dedicated shortcut to toggle cursor Spotlight on or off."
                    value={draft.recording.spotlightKey}
                    defaultValue={DEFAULT_RECORDING_SHORTCUTS.spotlight}
                    testId="shortcut-recorder-spotlight"
                    onChange={(combo) => setDraft({ ...draft, recording: { ...draft.recording, spotlightKey: combo } })}
                  />
                  <ShortcutRecorderInput
                    label="Chapter Marker"
                    description="Drop a timestamp marker on the recording timeline."
                    value={draft.recording.chapterMarkerKey}
                    defaultValue={DEFAULT_RECORDING_SHORTCUTS.chapterMarker}
                    testId="shortcut-recorder-chapter"
                    onChange={(combo) => setDraft({ ...draft, recording: { ...draft.recording, chapterMarkerKey: combo } })}
                  />
                </div>
              </div>

              <div className="divide-y divide-[var(--color-border-subtle)] rounded-[14px] bg-[var(--color-bg-canvas)]/45 px-4 ring-1 ring-[var(--color-border-subtle)]">
                {[
                  { label: 'Smart Auto-Zoom enabled', checked: draft.recording.autoZoomEnabled, set: (v: boolean) => setDraft({ ...draft, recording: { ...draft.recording, autoZoomEnabled: v } }) },
                  { label: 'Record microphone by default', checked: draft.recording.recordMicrophone, set: (v: boolean) => setDraft({ ...draft, recording: { ...draft.recording, recordMicrophone: v } }) },
                  { label: 'Record system audio by default', checked: draft.recording.recordSystemAudio, set: (v: boolean) => setDraft({ ...draft, recording: { ...draft.recording, recordSystemAudio: v } }) },
                  { label: 'Show click highlights', checked: draft.recording.showClickHighlights, set: (v: boolean) => setDraft({ ...draft, recording: { ...draft.recording, showClickHighlights: v } }) },
                  { label: 'Suppress password keystrokes', checked: draft.recording.suppressSensitiveKeys, set: (v: boolean) => setDraft({ ...draft, recording: { ...draft.recording, suppressSensitiveKeys: v } }) },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-4 py-3">
                    <span className="text-[13px] font-medium text-[var(--color-text-primary)]">{row.label}</span>
                    <Switch checked={row.checked} onCheckedChange={row.set} label={row.label} />
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-subtle)]/40 px-6 py-3.5">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving…' : 'Save Preferences'}
          </Button>
        </div>
      </form>
    </div>
  );
}
