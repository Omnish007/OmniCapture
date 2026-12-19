import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { DEFAULT_APP_SETTINGS, type AppSettings, type AspectPreset } from '../../shared/contracts';
import { validateHotkeyConflicts } from '../../shared/domainLogic';
import { DEFAULT_RECORDING_SHORTCUTS } from '../../shared/shortcuts';
import { Switch } from '../../components/ui/Primitives';
import { ShortcutRecorderInput } from '../../components/ui/ShortcutRecorderInput';

export type SettingsSectionId =
  | 'general' | 'capture' | 'editor' | 'recording' | 'clipboard'
  | 'storage' | 'hotkeys' | 'workflows' | 'privacy' | 'diagnostics';

function SettingRow({ label, description, control }: { label: string; description: string; control: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-8 py-5 border-b border-[var(--color-border-subtle)] last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium text-[var(--color-text-primary)]">{label}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-[var(--color-text-secondary)]">{description}</p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

const controlClass = 'h-9.5 rounded-[11px] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)]/85 px-3 text-[13px] text-[var(--color-text-primary)] focus:bg-[var(--color-bg-canvas)] focus:ring-2 focus:ring-[var(--color-primary)]/30 focus:outline-none';
const selectClass = `${controlClass} w-48`;

export function SettingsCoreSections({
  section,
  settings,
  update,
}: {
  section: Exclude<SettingsSectionId, 'diagnostics'>;
  settings: AppSettings;
  update: (mutator: (draft: AppSettings) => AppSettings) => void;
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const conflicts = validateHotkeyConflicts(settings.hotkeys, {
    autoZoom: settings.recording.autoZoomKey,
    liveDraw: settings.recording.liveDrawKey,
    spotlight: settings.recording.spotlightKey,
    chapterMarker: settings.recording.chapterMarkerKey,
  });
  const getConflictForKey = (combo: string) => {
    const normalized = combo.trim().toLowerCase();
    if (!normalized) return undefined;
    const match = conflicts.find((c) => c.combo.trim().toLowerCase() === normalized);
    return match ? `Conflicts with ${match.actions.join(', ')}` : undefined;
  };

  if (section === 'general') {
    return (
      <div>
        <h2 className="mb-3 font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">General</h2>
        <SettingRow label="Appearance" description="Choose Light, Dark, or follow your system preference." control={
          <select aria-label="Application theme" value={settings.general.theme} onChange={(e) => update((d) => { d.general.theme = e.target.value as AppSettings['general']['theme']; return d; })} className={selectClass}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="system">System</option>
          </select>
        } />
        <SettingRow label="Start page" description="Choose which workspace view opens first." control={
          <select aria-label="Default landing page" value={settings.general.defaultLandingPage} onChange={(e) => update((d) => { d.general.defaultLandingPage = e.target.value as AppSettings['general']['defaultLandingPage']; return d; })} className={selectClass}>
            <option value="overview">Overview</option>
            <option value="captures">Captures</option>
            <option value="recordings">Recordings</option>
            <option value="clipboard">Clipboard</option>
            <option value="workflows">Workflows</option>
          </select>
        } />
        <SettingRow label="Top panel menu" description="Show quick capture and clipboard actions in the desktop top panel." control={<Switch checked={settings.general.showTrayIcon} label="Show top-panel quick menu" onCheckedChange={(v) => update((d) => { d.general.showTrayIcon = v; return d; })} />} />
        <SettingRow label="Launch at login" description="Start automatically when you sign in to your desktop." control={<Switch checked={settings.general.launchAtLogin} label="Launch at login" onCheckedChange={(v) => update((d) => { d.general.launchAtLogin = v; return d; })} />} />
        <SettingRow label="Start minimized" description="Open quietly into the top panel without stealing focus." control={<Switch checked={settings.general.startMinimized} label="Start minimized" onCheckedChange={(v) => update((d) => { d.general.startMinimized = v; return d; })} />} />
        <SettingRow label="Close window to tray" description="Keep clipboard history active after closing the main window." control={<Switch checked={settings.general.closeToTray} label="Close to tray" onCheckedChange={(v) => update((d) => { d.general.closeToTray = v; return d; })} />} />
        <SettingRow label="Confirm quit while recording" description="Warn before closing while a recording is in progress." control={<Switch checked={settings.general.confirmQuitWhileRecording} label="Confirm quit while recording" onCheckedChange={(v) => update((d) => { d.general.confirmQuitWhileRecording = v; return d; })} />} />
        <SettingRow label="Reduce motion" description="Tone down transitions across panels and overlays." control={<Switch checked={settings.general.reduceMotion} label="Reduce motion" onCheckedChange={(v) => update((d) => { d.general.reduceMotion = v; return d; })} />} />
      </div>
    );
  }

  if (section === 'capture') {
    return (
      <div>
        <h2 className="mb-3 font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">Capture</h2>
        <SettingRow label="Default capture mode" description="Used when launching a quick capture." control={
          <select value={settings.capture.defaultMode} onChange={(e) => update((d) => { d.capture.defaultMode = e.target.value as AppSettings['capture']['defaultMode']; return d; })} className={selectClass}>
            <option value="region">Region</option>
            <option value="window">Window</option>
            <option value="monitor">Monitor</option>
            <option value="fullscreen">Fullscreen</option>
            <option value="last_region">Last Region</option>
          </select>
        } />
        <SettingRow label="Aspect ratio" description="Lock region selections to a preset ratio or keep them freeform." control={
          <select value={settings.capture.aspectPreset} onChange={(e) => update((d) => { d.capture.aspectPreset = e.target.value as AspectPreset; return d; })} className={selectClass}>
            <option value="free">Freeform</option>
            <option value="16:9">16:9 Widescreen</option>
            <option value="4:3">4:3 Standard</option>
            <option value="1:1">1:1 Square</option>
            <option value="800x600">Fixed 800×600</option>
          </select>
        } />
        <SettingRow label="Image format" description="PNG saves are losslessly auto-optimized (WebP lossless or PNG-9, smallest kept) for crisp text with minimal storage." control={
          <select aria-label="Default screenshot output format" value={settings.capture.outputFormat} onChange={(e) => update((d) => { d.capture.outputFormat = e.target.value as AppSettings['capture']['outputFormat']; return d; })} className={selectClass}>
            <option value="png">PNG (Lossless)</option>
            <option value="jpeg">JPEG</option>
            <option value="webp">WebP</option>
          </select>
        } />
        <SettingRow label="Filename template" description="Supports {date}, {time}, and {mode} placeholders." control={<input type="text" aria-label="Capture filename template" value={settings.capture.filenameTemplate} onChange={(e) => update((d) => { d.capture.filenameTemplate = e.target.value; return d; })} className={`${controlClass} w-64 font-mono`} />} />
        <SettingRow label="Countdown delay (s)" description="Optional delay before the selection overlay appears." control={<input type="number" min={0} max={15} value={settings.capture.delaySeconds} onChange={(e) => update((d) => { d.capture.delaySeconds = Math.max(0, Math.min(15, Number(e.target.value))); return d; })} className={`${controlClass} w-24 font-mono`} />} />
        <SettingRow label="6x magnifier loupe" description="Show zoomed pixel precision near your cursor." control={<Switch checked={settings.capture.showMagnifier} label="Show 6x magnifier loupe" onCheckedChange={(v) => update((d) => { d.capture.showMagnifier = v; return d; })} />} />
        <SettingRow label="Coordinates & color picker" description="Display dimensions and sampled HEX color while dragging." control={<Switch checked={settings.capture.showCoordinates} label="Show coordinates" onCheckedChange={(v) => update((d) => { d.capture.showCoordinates = v; return d; })} />} />
        <SettingRow label="Floating quick-action thumbnail" description="Show a bouncy corner preview after capture with Copy, Edit, Pin, OCR, and Trash actions." control={<Switch checked={settings.capture.thumbnailOverlayEnabled} label="Show floating capture thumbnail" onCheckedChange={(v) => update((d) => { d.capture.thumbnailOverlayEnabled = v; return d; })} />} />
        {settings.capture.thumbnailOverlayEnabled && (
          <SettingRow label="Thumbnail display duration (s)" description="Hovering the preview pauses auto-dismiss until you move away." control={<input type="number" min={2} max={20} value={settings.capture.thumbnailOverlaySeconds} onChange={(e) => update((d) => { d.capture.thumbnailOverlaySeconds = Math.max(2, Math.min(20, Number(e.target.value))); return d; })} className={`${controlClass} w-24 font-mono`} />} />
        )}
        <button type="button" onClick={() => setShowAdvanced(!showAdvanced)} className="mt-4 text-[13px] font-medium text-[var(--color-primary-text)] hover:underline">
          {showAdvanced ? 'Hide advanced options' : 'Show advanced options'}
        </button>
        {showAdvanced && (
          <div className="mt-3 border-t border-[var(--color-border-subtle)] pt-2">
            <SettingRow label="Remember last region" description="Reuse your previous box in Last Region mode." control={<Switch checked={settings.capture.rememberLastRegion} label="Remember last region" onCheckedChange={(v) => update((d) => { d.capture.rememberLastRegion = v; return d; })} />} />
            <SettingRow label="Copy after capture" description="Automatically add new captures to clipboard history." control={<Switch checked={settings.capture.copyAfterCapture} label="Copy after capture" onCheckedChange={(v) => update((d) => { d.capture.copyAfterCapture = v; return d; })} />} />
            <SettingRow label="Include cursor" description="Include pointer when supported by your display server." control={<Switch checked={settings.capture.includeCursor} label="Include cursor" onCheckedChange={(v) => update((d) => { d.capture.includeCursor = v; return d; })} />} />
            <SettingRow label="Overlay dimming" description="Adjust backdrop opacity outside the selected region." control={<input type="range" min={0.2} max={0.85} step={0.05} value={settings.capture.overlayScrimOpacity} onChange={(e) => update((d) => { d.capture.overlayScrimOpacity = Number(e.target.value); return d; })} className="w-32 accent-[var(--color-primary)]" />} />
          </div>
        )}
      </div>
    );
  }

  if (section === 'editor') {
    return (
      <div>
        <h2 className="mb-3 font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">Annotation & Redaction</h2>
        <SettingRow label="Live Blur tool" description="Show Blur (B) right inside the region-selection toolbar." control={<Switch checked={settings.editor.overlayPrivacyToolsVisible.blur} label="Show Blur in region overlay" onCheckedChange={(v) => update((d) => { d.editor.overlayPrivacyToolsVisible.blur = v; return d; })} />} />
        <SettingRow label="Live Pixelate tool" description="Show Pixelate (Shift+B) right inside the selection toolbar." control={<Switch checked={settings.editor.overlayPrivacyToolsVisible.pixelate} label="Show Pixelate in region overlay" onCheckedChange={(v) => update((d) => { d.editor.overlayPrivacyToolsVisible.pixelate = v; return d; })} />} />
        <SettingRow label="Solid Redaction tool" description="Show opaque Redact (Shift+R) for irreversible secret masking." control={<Switch checked={settings.editor.overlayPrivacyToolsVisible.redact} label="Show Solid Redaction in region overlay" onCheckedChange={(v) => update((d) => { d.editor.overlayPrivacyToolsVisible.redact = v; return d; })} />} />
        <SettingRow label="Default blur radius (px)" description="Initial blur strength when masking regions." control={<input type="number" min={4} max={36} value={settings.editor.blurRadius} onChange={(e) => update((d) => { d.editor.blurRadius = Math.max(4, Math.min(36, Number(e.target.value))); return d; })} className={`${controlClass} w-24 font-mono`} />} />
        <SettingRow label="Blur edge feather (px)" description="Softness around drawn blur rectangles." control={<input type="number" min={0} max={12} value={settings.editor.blurFeather} onChange={(e) => update((d) => { d.editor.blurFeather = Math.max(0, Math.min(12, Number(e.target.value))); return d; })} className={`${controlClass} w-24 font-mono`} />} />
        <SettingRow label="Pixelate block size (px)" description="Larger blocks provide stronger anonymization." control={<input type="number" min={6} max={40} value={settings.editor.pixelSize} onChange={(e) => update((d) => { d.editor.pixelSize = Math.max(6, Math.min(40, Number(e.target.value))); return d; })} className={`${controlClass} w-24 font-mono`} />} />
        <SettingRow label="Keep privacy tool active" description="Draw multiple redaction masks in sequence without re-selecting." control={<Switch checked={settings.editor.keepPrivacyToolActive} label="Keep privacy tool active" onCheckedChange={(v) => update((d) => { d.editor.keepPrivacyToolActive = v; return d; })} />} />
        <SettingRow label="Keep unedited original" description="Store the original frame locally alongside non-destructive edits." control={<Switch checked={settings.editor.preserveOriginal} label="Preserve original" onCheckedChange={(v) => update((d) => { d.editor.preserveOriginal = v; return d; })} />} />
      </div>
    );
  }

  if (section === 'recording') {
    return (
      <div>
        <h2 className="mb-3 font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">Recording</h2>
        <SettingRow label="Default quality" description="Smart adaptive bitrates (AV1 / VP9 + Opus 48 kbps) tuned for crisp screen text with minimal file size." control={
          <select value={settings.recording.qualityPreset} onChange={(e) => update((d) => { d.recording.qualityPreset = e.target.value as AppSettings['recording']['qualityPreset']; return d; })} className={selectClass}>
            <option value="draft">Draft</option><option value="balanced">Balanced</option><option value="high">High</option>
          </select>
        } />
        <SettingRow label="Frame rate" description="Frames captured per second for screen recordings." control={
          <select value={settings.recording.frameRate} onChange={(e) => update((d) => { d.recording.frameRate = Number(e.target.value); return d; })} className={`${selectClass} font-mono`}>
            <option value={24}>24 fps</option><option value={30}>30 fps</option><option value={60}>60 fps</option>
          </select>
        } />
        <SettingRow label="GIF export limits" description="Frame rate and maximum clip length for GIF exports." control={
          <div className="flex items-center gap-2 font-mono text-[13px] text-[var(--color-text-secondary)]">
            <input type="number" min={5} max={24} value={settings.recording.gifFps} onChange={(e) => update((d) => { d.recording.gifFps = Math.max(5, Math.min(24, Number(e.target.value))); return d; })} className={`${controlClass} w-16 px-2.5`} />
            <span>fps</span>
            <input type="number" min={3} max={60} value={settings.recording.gifMaxDurationSec} onChange={(e) => update((d) => { d.recording.gifMaxDurationSec = Math.max(3, Math.min(60, Number(e.target.value))); return d; })} className={`${controlClass} w-16 px-2.5`} />
            <span>s</span>
          </div>
        } />
        <SettingRow label="Mirror webcam preview" description="Flip the camera bubble horizontally for natural framing." control={<Switch checked={settings.recording.mirrorWebcam} label="Mirror webcam" onCheckedChange={(v) => update((d) => { d.recording.mirrorWebcam = v; return d; })} />} />
        <SettingRow label="Hide password keystrokes" description="Never display sensitive fields when keystroke overlay is active." control={<Switch checked={settings.recording.suppressSensitiveKeys} label="Suppress sensitive keys" onCheckedChange={(v) => update((d) => { d.recording.suppressSensitiveKeys = v; return d; })} />} />
        <SettingRow label="Hotkey Auto-Zoom & Follow Cursor" description="Only zooms smoothly when you press your assigned hotkey during recording." control={<Switch checked={settings.recording.autoZoomEnabled} label="Enable hotkey auto-zoom" onCheckedChange={(v) => update((d) => { d.recording.autoZoomEnabled = v; return d; })} />} />
        {settings.recording.autoZoomEnabled && (
          <>
            <SettingRow
              label="Auto-Zoom shortcut"
              description="Press once to zoom in following the cursor, press again to zoom out."
              control={
                <div className="w-full sm:w-[340px] lg:w-[360px]">
                  <ShortcutRecorderInput
                    label="Toggle Auto-Zoom"
                    value={settings.recording.autoZoomKey}
                    defaultValue={DEFAULT_RECORDING_SHORTCUTS.autoZoom}
                    testId="settings-shortcut-zoom"
                    onChange={(combo) => update((d) => { d.recording.autoZoomKey = combo; return d; })}
                  />
                </div>
              }
            />
            <SettingRow label="Auto-Zoom magnification" description="Zoom factor when Auto-Zoom is toggled on." control={
              <div className="flex items-center gap-2 font-mono text-[13px] text-[var(--color-text-secondary)]">
                <input type="range" min={1.25} max={2.5} step={0.05} value={settings.recording.autoZoomLevel} onChange={(e) => update((d) => { d.recording.autoZoomLevel = Number(e.target.value); return d; })} className="w-28 accent-[var(--color-primary)]" />
                <span className="w-10 text-right tabular-nums">{settings.recording.autoZoomLevel.toFixed(2)}×</span>
              </div>
            } />
          </>
        )}
        <SettingRow
          label="Live drawing shortcut"
          description="Cycle Pen, Arrow, and Off while recording without interrupting typing."
          control={
            <div className="w-full sm:w-[340px] lg:w-[360px]">
              <ShortcutRecorderInput
                label="Live Draw (Pen / Arrow)"
                hideLabel
                value={settings.recording.liveDrawKey}
                defaultValue={DEFAULT_RECORDING_SHORTCUTS.liveDraw}
                conflictMessage={getConflictForKey(settings.recording.liveDrawKey)}
                testId="settings-shortcut-draw"
                onChange={(combo) => update((d) => { d.recording.liveDrawKey = combo; return d; })}
              />
            </div>
          }
        />
        <SettingRow
          label="Spotlight shortcut"
          description="Separate key to toggle cursor Spotlight on or off during recording."
          control={
            <div className="w-full sm:w-[340px] lg:w-[360px]">
              <ShortcutRecorderInput
                label="Toggle Spotlight"
                hideLabel
                value={settings.recording.spotlightKey}
                defaultValue={DEFAULT_RECORDING_SHORTCUTS.spotlight}
                conflictMessage={getConflictForKey(settings.recording.spotlightKey)}
                testId="settings-shortcut-spotlight"
                onChange={(combo) => update((d) => { d.recording.spotlightKey = combo; return d; })}
              />
            </div>
          }
        />
        <SettingRow
          label="Chapter marker shortcut"
          description="Drop a named chapter marker on the timeline while recording."
          control={
            <div className="w-full sm:w-[340px] lg:w-[360px]">
              <ShortcutRecorderInput
                label="Drop Chapter Marker"
                hideLabel
                value={settings.recording.chapterMarkerKey}
                defaultValue={DEFAULT_RECORDING_SHORTCUTS.chapterMarker}
                conflictMessage={getConflictForKey(settings.recording.chapterMarkerKey)}
                testId="settings-shortcut-chapter"
                onChange={(combo) => update((d) => { d.recording.chapterMarkerKey = combo; return d; })}
              />
            </div>
          }
        />
      </div>
    );
  }

  if (section === 'clipboard') {
    return (
      <div>
        <h2 className="mb-3 font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">Clipboard</h2>
        <SettingRow label="Track clipboard history" description="Automatically save copied text and images locally." control={<Switch checked={settings.clipboard.monitoringEnabled} label="Clipboard monitoring enabled" onCheckedChange={(v) => update((d) => { d.clipboard.monitoringEnabled = v; return d; })} />} />
        <SettingRow label="Auto-categorize entries" description="Sort incoming clips into Code, Links, and Design automatically." control={<Switch checked={settings.clipboard.autoOrganizeEnabled} label="Auto-organize clipboard" onCheckedChange={(v) => update((d) => { d.clipboard.autoOrganizeEnabled = v; return d; })} />} />
        <SettingRow label="Flag sensitive secrets" description="Detect API keys and tokens and exclude them from search and exports." control={<Switch checked={settings.clipboard.detectSensitiveContent} label="Detect sensitive content" onCheckedChange={(v) => update((d) => { d.clipboard.detectSensitiveContent = v; return d; })} />} />
        <SettingRow label="Monitor X11 PRIMARY selection" description="Off by default so highlighted text is not saved unexpectedly." control={<Switch checked={settings.clipboard.monitorPrimarySelection} label="Monitor PRIMARY selection" onCheckedChange={(v) => update((d) => { d.clipboard.monitorPrimarySelection = v; return d; })} />} />
        <SettingRow label="Excluded apps" description="Comma-separated app names ignored by clipboard capture." control={<input type="text" value={settings.clipboard.excludedApps.join(', ')} onChange={(e) => update((d) => { d.clipboard.excludedApps = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); return d; })} className={`${controlClass} w-72`} />} />
      </div>
    );
  }

  if (section === 'storage') {
    return (
      <div>
        <h2 className="mb-3 font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">Storage</h2>
        <SettingRow label="Local data folder" description="Where screenshots, recordings, and backups are saved on disk." control={<span className="font-mono text-[13px] text-[var(--color-text-secondary)]">{settings.storage.dataDirectory}</span>} />
        <SettingRow label="Trash retention (days)" description="Keep deleted items recoverable before permanent cleanup." control={<input type="number" min={1} max={90} value={settings.storage.trashRetentionDays} onChange={(e) => update((d) => { d.storage.trashRetentionDays = Math.max(1, Math.min(90, Number(e.target.value))); return d; })} className={`${controlClass} w-24 font-mono`} />} />
        <SettingRow label="Library quota (MB)" description="Soft storage target displayed in Diagnostics." control={<input type="number" min={256} max={50000} step={256} value={settings.storage.maxLibrarySizeMb} onChange={(e) => update((d) => { d.storage.maxLibrarySizeMb = Math.max(256, Number(e.target.value)); return d; })} className={`${controlClass} w-28 font-mono`} />} />
      </div>
    );
  }

  if (section === 'hotkeys') {
    const hotkeyMeta: Record<keyof AppSettings['hotkeys'], { label: string; desc: string }> = {
      captureRegion: { label: 'Capture Region', desc: 'Open interactive region capture overlay with live blur/redact.' },
      captureFullscreen: { label: 'Capture Fullscreen', desc: 'Capture the entire display immediately.' },
      captureLastRegion: { label: 'Recapture Last Region', desc: 'Repeat your most recently captured bounding box.' },
      startRecording: { label: 'Quick Recorder', desc: 'Open the floating screen/audio quick recorder.' },
      clipboardPopover: { label: 'Clipboard Popover', desc: 'Toggle the quick clipboard history switcher.' },
      quickLauncher: { label: 'Command Palette', desc: 'Open quick actions launcher anywhere in the workspace.' },
      overlayBlur: { label: 'Live Blur Tool', desc: 'Toggle Blur mask inside the region capture overlay.' },
      overlayPixelate: { label: 'Live Pixelate Tool', desc: 'Toggle Pixelate mask inside the region capture overlay.' },
      overlayRedact: { label: 'Live Redact Tool', desc: 'Toggle solid Redact mask inside the region capture overlay.' },
    };

    return (
      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">Shortcuts</h2>
          <span className="text-[12px] text-[var(--color-text-muted)]">Click any field and press your key combo · Clear unassigns · Reset restores default</span>
        </div>
        {conflicts.length > 0 && (
          <div className="mb-4 flex items-center gap-2.5 rounded-[var(--radius-md)] bg-[var(--color-warning-subtle)] p-3.5 text-[13px] text-[var(--color-warning-text)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Conflict detected: {conflicts.map((c) => `${c.combo} (${c.actions.join(', ')})`).join('; ')}</span>
          </div>
        )}
        {(Object.entries(settings.hotkeys) as Array<[keyof AppSettings['hotkeys'], string]>).map(([key, value]) => (
          <SettingRow
            key={key}
            label={hotkeyMeta[key].label}
            description={hotkeyMeta[key].desc}
            control={
              <div className="w-full sm:w-[340px] lg:w-[360px]">
                <ShortcutRecorderInput
                  label={hotkeyMeta[key].label}
                  hideLabel
                  value={value}
                  defaultValue={DEFAULT_APP_SETTINGS.hotkeys[key]}
                  conflictMessage={getConflictForKey(value)}
                  testId={`settings-hotkey-${key}`}
                  onChange={(combo) => update((d) => { d.hotkeys[key] = combo; return d; })}
                />
              </div>
            }
          />
        ))}
        <div className="mt-5 border-t border-[var(--color-border-subtle)] pt-4">
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--color-text-muted)]">Recording Keys</p>
          <SettingRow
            label="Live Draw (Pen / Arrow)"
            description="Separate from Spotlight so one key never does two jobs."
            control={
              <div className="w-full sm:w-[340px] lg:w-[360px]">
                <ShortcutRecorderInput
                  label="Live Draw (Pen / Arrow)"
                  hideLabel
                  value={settings.recording.liveDrawKey}
                  defaultValue={DEFAULT_RECORDING_SHORTCUTS.liveDraw}
                  conflictMessage={getConflictForKey(settings.recording.liveDrawKey)}
                  onChange={(combo) => update((d) => { d.recording.liveDrawKey = combo; return d; })}
                />
              </div>
            }
          />
          <SettingRow
            label="Spotlight Toggle"
            description="Dedicated shortcut to toggle Spotlight focus beam while recording."
            control={
              <div className="w-full sm:w-[340px] lg:w-[360px]">
                <ShortcutRecorderInput
                  label="Spotlight Toggle"
                  hideLabel
                  value={settings.recording.spotlightKey}
                  defaultValue={DEFAULT_RECORDING_SHORTCUTS.spotlight}
                  conflictMessage={getConflictForKey(settings.recording.spotlightKey)}
                  onChange={(combo) => update((d) => { d.recording.spotlightKey = combo; return d; })}
                />
              </div>
            }
          />
        </div>
      </div>
    );
  }

  if (section === 'workflows') {
    return (
      <div>
        <h2 className="mb-3 font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">Workflows</h2>
        <SettingRow label="Auto-run matching workflow" description="Automatically trigger the first enabled workflow matching each capture mode." control={<Switch checked={settings.workflows.autoRunMatchingWorkflow} label="Auto-run matching workflow" onCheckedChange={(v) => update((d) => { d.workflows.autoRunMatchingWorkflow = v; return d; })} />} />
        <SettingRow label="Stop on error" description="Halt remaining steps if an action fails." control={<Switch checked={settings.workflows.defaultStopOnError} label="Default stop on error" onCheckedChange={(v) => update((d) => { d.workflows.defaultStopOnError = v; return d; })} />} />
        <SettingRow label="Allow custom local scripts" description="Require explicit opt-in before running external shell commands." control={<Switch checked={settings.workflows.allowCustomScripts} label="Allow custom scripts" onCheckedChange={(v) => update((d) => { d.workflows.allowCustomScripts = v; return d; })} />} />
      </div>
    );
  }

  return (
    <div>
      <h2 className="mb-3 font-[var(--font-display)] text-[19px] font-semibold tracking-[-0.015em]">Privacy</h2>
      <SettingRow label="Local-only mode" description="Keep captures, redactions, clipboard history, and search strictly on this device." control={<Switch checked={settings.privacy.offlineOnlyMode} label="Offline local-only mode" onCheckedChange={(v) => update((d) => { d.privacy.offlineOnlyMode = v; return d; })} />} />
      <SettingRow label="Strip metadata on export" description="Remove EXIF and ancillary metadata when exporting images." control={<Switch checked={settings.privacy.stripMetadataOnExport} label="Strip metadata on export" onCheckedChange={(v) => update((d) => { d.privacy.stripMetadataOnExport = v; return d; })} />} />
      <SettingRow label="Warn on unredacted originals" description="Show a gentle reminder before sharing projects that retain an original copy." control={<Switch checked={settings.privacy.warnOnUnredactedProject} label="Warn on unredacted project" onCheckedChange={(v) => update((d) => { d.privacy.warnOnUnredactedProject = v; return d; })} />} />
    </div>
  );
}
