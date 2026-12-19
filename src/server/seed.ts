import crypto from 'crypto';
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_APP_SETTINGS } from '../shared/contracts';
import { rebuildFtsIndex } from './db';
import { generateSampleDesktopPng, saveBinaryBufferAsset } from './storage';

export function ensureInitialSeed(db: DatabaseSync, dataDir: string): void {
  const settingsRow = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('app_settings') as
    | { value_json: string }
    | undefined;
  const now = new Date().toISOString();

  if (!settingsRow) {
    db.prepare('INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'app_settings',
      JSON.stringify(DEFAULT_APP_SETTINGS),
      now,
    );
  }

  const counts = db
    .prepare(
      'SELECT (SELECT COUNT(*) FROM captures) AS c_cnt, (SELECT COUNT(*) FROM clipboard_items) AS cb_cnt, (SELECT COUNT(*) FROM workflow_definitions) AS wf_cnt',
    )
    .get() as { c_cnt: number; cb_cnt: number; wf_cnt: number };

  if (counts.c_cnt > 0 || counts.cb_cnt > 0 || counts.wf_cnt > 0) {
    return;
  }

  const sampleScreens = [
    {
      id: 'cap-seed-1',
      title: 'API Gateway Latency & Error Dashboard',
      mode: 'region',
      filename: 'seed_api_gateway_dashboard.png',
      width: 960,
      height: 580,
      palette: {
        bg: [244, 246, 250] as [number, number, number],
        card: [255, 255, 255] as [number, number, number],
        accent: [37, 99, 235] as [number, number, number],
        bar: [226, 232, 240] as [number, number, number],
      },
      sourceApp: 'Chromium · Grafana Local',
      ocrText: 'API Gateway Latency P95 42ms Upstream 200 OK staging-eu-west token_preview',
      tags: ['bug-report', 'latency', 'api'],
      isFavorite: 1,
    },
    {
      id: 'cap-seed-2',
      title: 'Environment Config & Secret Review',
      mode: 'window',
      filename: 'seed_env_config_review.png',
      width: 920,
      height: 560,
      palette: {
        bg: [18, 22, 31] as [number, number, number],
        card: [30, 36, 48] as [number, number, number],
        accent: [59, 130, 246] as [number, number, number],
        bar: [15, 19, 26] as [number, number, number],
      },
      sourceApp: 'GNOME Terminal',
      ocrText: 'OMNICAPTURE_PORT=3000 SQLITE_WAL=enabled XDG_SESSION_TYPE=wayland',
      tags: ['terminal', 'wayland', 'config'],
      isFavorite: 0,
    },
    {
      id: 'cap-seed-3',
      title: 'Design Tokens & Contrast Verification',
      mode: 'monitor',
      filename: 'seed_design_tokens_spec.png',
      width: 960,
      height: 580,
      palette: {
        bg: [248, 250, 252] as [number, number, number],
        card: [241, 245, 249] as [number, number, number],
        accent: [15, 118, 110] as [number, number, number],
        bar: [226, 232, 240] as [number, number, number],
      },
      sourceApp: 'Figma Desktop / Browser',
      ocrText: 'Surface Contrast WCAG AA 4.5:1 Primary #2563EB Slate Neutral Grid',
      tags: ['design', 'accessibility'],
      isFavorite: 1,
    },
  ];

  const insertCapture = db.prepare(`
    INSERT INTO captures (
      id, title, mode, file_path, original_file_path, width, height, file_size_bytes,
      mime_type, checksum, source_app, ocr_text, annotations_json, has_redactions,
      is_favorite, is_trashed, tags_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let i = 0; i < sampleScreens.length; i++) {
    const s = sampleScreens[i];
    const pngBuf = generateSampleDesktopPng(s.width, s.height, s.palette);
    const saved = saveBinaryBufferAsset(dataDir, 'captures', s.filename, pngBuf);
    const ts = new Date(Date.now() - (i + 1) * 3600_000).toISOString();
    insertCapture.run(
      s.id,
      s.title,
      s.mode,
      saved.relativePath,
      saved.relativePath,
      s.width,
      s.height,
      saved.sizeBytes,
      'image/png',
      saved.checksum,
      s.sourceApp,
      s.ocrText,
      '[]',
      0,
      s.isFavorite,
      0,
      JSON.stringify(s.tags),
      ts,
      ts,
    );
  }

  const clipSeed = [
    {
      id: 'clip-seed-1',
      contentType: 'code',
      textContent: 'SELECT item_id, item_kind, title FROM library_fts WHERE library_fts MATCH ? ORDER BY rank LIMIT 50;',
      sourceApp: 'VS Code',
      collectionName: 'Code',
      isPinned: 1,
      isFavorite: 1,
      tags: ['sqlite', 'fts5'],
    },
    {
      id: 'clip-seed-2',
      contentType: 'link',
      textContent: 'https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.ScreenCast.html',
      sourceApp: 'Firefox',
      collectionName: 'Links',
      isPinned: 0,
      isFavorite: 1,
      tags: ['wayland', 'portal'],
    },
    {
      id: 'clip-seed-3',
      contentType: 'color',
      textContent: '#2563EB',
      sourceApp: 'Color Picker',
      collectionName: 'Design',
      isPinned: 0,
      isFavorite: 0,
      tags: ['token', 'primary'],
    },
    {
      id: 'clip-seed-4',
      contentType: 'text',
      textContent: 'Steps to reproduce:\n1. Open region selection overlay (Ctrl+Alt+X)\n2. Select Blur or Solid Redaction before saving\n3. Verify flattened PNG output contains no leaked pixels',
      sourceApp: 'Issue Tracker',
      collectionName: 'Work',
      isPinned: 1,
      isFavorite: 0,
      tags: ['qa', 'privacy'],
    },
  ];

  const insertClip = db.prepare(`
    INSERT INTO clipboard_items (
      id, content_type, text_content, html_content, image_data_url, source_app,
      collection_name, notes, expires_at, is_pinned, is_favorite, is_sensitive, sensitive_reason,
      is_trashed, tags_json, created_at, updated_at
    ) VALUES (?, ?, ?, NULL, NULL, ?, ?, '', NULL, ?, ?, 0, NULL, 0, ?, ?, ?)
  `);

  for (let i = 0; i < clipSeed.length; i++) {
    const c = clipSeed[i];
    const ts = new Date(Date.now() - (i + 1) * 1800_000).toISOString();
    insertClip.run(
      c.id,
      c.contentType,
      c.textContent,
      c.sourceApp,
      c.collectionName,
      c.isPinned,
      c.isFavorite,
      JSON.stringify(c.tags),
      ts,
      ts,
    );
  }

  const snippetSeed = [
    {
      id: 'snip-1',
      title: 'Linux Diagnostics Bug Header',
      content: 'OS: Ubuntu 24.04 LTS (GNOME Wayland)\nSession: {{session}}\nDate: {{date}}\nSteps:',
      shortcut: 'Alt+1',
      category: 'QA & Triage',
      tags: ['bug-report', 'linux'],
    },
    {
      id: 'snip-2',
      title: 'PR Review Checklist',
      content: '- Verified offline behavior\n- Checked Solid Redaction on exported PNG\n- Ran unit & browser checks',
      shortcut: 'Alt+2',
      category: 'Engineering',
      tags: ['review', 'checklist'],
    },
  ];

  const insertSnippet = db.prepare(
    'INSERT INTO snippets (id, title, content, shortcut, category, tags_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  for (const s of snippetSeed) {
    insertSnippet.run(s.id, s.title, s.content, s.shortcut, s.category, JSON.stringify(s.tags), now, now);
  }

  const collectionSeed = [
    { id: 'col-1', name: 'Bug Reports', description: 'Annotated captures and reproduction logs', color: '#DC2626' },
    { id: 'col-2', name: 'Documentation', description: 'Step guides, specs, and UI references', color: '#2563EB' },
    { id: 'col-3', name: 'Release Prep', description: 'Verified QA snapshots and sign-off items', color: '#16A34A' },
  ];
  const insertCollection = db.prepare(
    'INSERT INTO collections (id, name, description, color, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  for (const col of collectionSeed) {
    insertCollection.run(col.id, col.name, col.description, col.color, now);
  }

  db.prepare('INSERT INTO collection_items (collection_id, item_kind, item_id) VALUES (?, ?, ?)').run(
    'col-1',
    'capture',
    'cap-seed-1',
  );
  db.prepare('INSERT INTO collection_items (collection_id, item_kind, item_id) VALUES (?, ?, ?)').run(
    'col-2',
    'capture',
    'cap-seed-3',
  );

  const workflowSeed = [
    {
      id: 'wf-1',
      name: 'Bug Report Quick Pipeline',
      description: 'Save capture locally, copy composed image to clipboard, and tag for triage.',
      triggerMode: 'region',
      enabled: 1,
      stopOnError: 1,
      actions: ['save_library', 'copy_clipboard', 'auto_tag'],
      defaultTag: 'bug-report',
    },
    {
      id: 'wf-2',
      name: 'Privacy Review & Editor Launch',
      description: 'Save original safely and open Annotation Studio for final review.',
      triggerMode: 'window',
      enabled: 1,
      stopOnError: 1,
      actions: ['save_library', 'open_editor'],
      defaultTag: 'review',
    },
    {
      id: 'wf-3',
      name: 'Extract OCR Text & Pin',
      description: 'Index visible text locally and pin screenshot as a floating reference.',
      triggerMode: 'last_region',
      enabled: 1,
      stopOnError: 0,
      actions: ['save_library', 'run_ocr', 'pin_floating'],
      defaultTag: 'ocr-reference',
    },
  ];
  const insertWorkflow = db.prepare(`
    INSERT INTO workflow_definitions (
      id, name, description, trigger_mode, enabled, stop_on_error, actions_json, default_tag, last_run_at, run_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)
  `);
  for (const wf of workflowSeed) {
    insertWorkflow.run(
      wf.id,
      wf.name,
      wf.description,
      wf.triggerMode,
      wf.enabled,
      wf.stopOnError,
      JSON.stringify(wf.actions),
      wf.defaultTag,
      now,
    );
  }

  rebuildFtsIndex(db);
  void crypto;
}
