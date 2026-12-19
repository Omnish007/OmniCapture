import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type CaptureItem,
  type ClipboardItem,
  type CollectionItem,
  type RecordingItem,
  type SnippetItem,
  type WorkflowDefinition,
  type WorkflowRun,
} from '../../shared/contracts';
import {
  api,
  type BackupEntry,
  type DiagnosticsReport,
  type SearchHit,
} from '../../lib/api';

export type NavTab =
  | 'overview'
  | 'captures'
  | 'recordings'
  | 'clipboard'
  | 'snippets'
  | 'collections'
  | 'workflows'
  | 'settings';

export function useWorkspaceData() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [trashedCaptures, setTrashedCaptures] = useState<CaptureItem[]>([]);
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [clipboard, setClipboard] = useState<ClipboardItem[]>([]);
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([]);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRun[]>([]);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const initializedTabRef = useRef(false);

  // Refs keep optimistic mutation callbacks referentially stable so memoized views skip pointless re-renders
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const capturesRef = useRef(captures);
  capturesRef.current = captures;
  const trashedRef = useRef(trashedCaptures);
  trashedRef.current = trashedCaptures;
  const clipboardRef = useRef(clipboard);
  clipboardRef.current = clipboard;

  const notify = useCallback((msg: string) => setToast(msg), []);
  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const refreshDiagnostics = useCallback(async () => {
    try {
      setDiagnostics(await api.getDiagnostics());
    } catch {
      // Ignore background diagnostics failure
    }
  }, []);

  // Fast core boot — defer secondary lists (trash, workflow runs, backups) off the critical startup path
  const loadAll = useCallback(async () => {
    try {
      const [s, cap, rec, cb, sn, col, wf] = await Promise.all([
        api.getSettings(),
        api.listCaptures(false),
        api.listRecordings(false),
        api.listClipboard(),
        api.listSnippets(),
        api.listCollections(),
        api.listWorkflows(),
      ]);
      setSettings(s);
      if (!initializedTabRef.current) {
        initializedTabRef.current = true;
        setActiveTab(s.general.defaultLandingPage || 'overview');
      }
      setCaptures(cap);
      setRecordings(rec);
      setClipboard(cb);
      setSnippets(sn);
      setCollections(col);
      setWorkflows(wf);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load workspace data.');
    } finally {
      setLoading(false);
    }
    // Load secondary tabs lazily after first paint
    void Promise.all([
      api.listCaptures(true).then(setTrashedCaptures).catch(() => {}),
      api.listWorkflowRuns().then(setWorkflowRuns).catch(() => {}),
      api.listBackups().then(setBackups).catch(() => {}),
    ]);
  }, [notify]);

  const refreshCaptures = useCallback(async () => {
    try {
      const [cap, trashed] = await Promise.all([api.listCaptures(false), api.listCaptures(true)]);
      setCaptures(cap);
      setTrashedCaptures(trashed);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh captures.');
    }
  }, [notify]);

  const refreshRecordings = useCallback(async () => {
    try {
      setRecordings(await api.listRecordings(false));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh recordings.');
    }
  }, [notify]);

  const refreshClipboard = useCallback(async () => {
    try {
      setClipboard(await api.listClipboard());
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh clipboard.');
    }
  }, [notify]);

  const refreshSnippets = useCallback(async () => {
    try {
      setSnippets(await api.listSnippets());
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh snippets.');
    }
  }, [notify]);

  const refreshCollections = useCallback(async () => {
    try {
      setCollections(await api.listCollections());
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh collections.');
    }
  }, [notify]);

  const refreshWorkflows = useCallback(async () => {
    try {
      const [wf, runs] = await Promise.all([api.listWorkflows(), api.listWorkflowRuns()]);
      setWorkflows(wf);
      setWorkflowRuns(runs);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh workflows.');
    }
  }, [notify]);

  const refreshBackups = useCallback(async () => {
    try {
      setBackups(await api.listBackups());
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh backups.');
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Refresh diagnostics and tab-local secondary lists lazily when visiting those tabs
  useEffect(() => {
    if (activeTab === 'settings') {
      void refreshDiagnostics();
      void refreshBackups();
    } else if (activeTab === 'workflows') {
      void api.listWorkflowRuns().then(setWorkflowRuns).catch(() => {});
    }
  }, [activeTab, refreshDiagnostics, refreshBackups]);

  useEffect(() => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const useDark = settings.general.theme === 'dark' || (settings.general.theme === 'system' && prefersDark);
    root.classList.toggle('dark', useDark);
    root.classList.toggle('reduce-motion', settings.general.reduceMotion);
  }, [settings.general.theme, settings.general.reduceMotion]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api
        .searchLibrary(q)
        .then((hits) => {
          if (!cancelled) setSearchHits(hits);
        })
        .catch(() => {
          if (!cancelled) setSearchHits([]);
        });
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  useEffect(() => {
    const onCopy = () => {
      if (!settingsRef.current.clipboard.monitoringEnabled) return;
      const sel = window.getSelection()?.toString() ?? '';
      if (!sel.trim()) return;
      void api
        .addClipboardItem({ textContent: sel, sourceApp: 'OmniCapture Workspace' })
        .then((res) => {
          if (res.deduplicated || res.skipped || !res.id) return;
          setClipboard((prev) => {
            if (prev.some((item) => item.id === res.id)) return prev;
            return [res, ...prev].slice(0, 300);
          });
        })
        .catch(() => {});
    };
    window.addEventListener('copy', onCopy);
    return () => window.removeEventListener('copy', onCopy);
  }, []);

  // Instant 0ms Optimistic Mutators (stable callback identity)
  const handleSaveSettings = useCallback(
    async (next: AppSettings) => {
      const prev = settingsRef.current;
      setSettings(next);
      notify('Settings saved.');
      try {
        const saved = await api.saveSettings(next);
        setSettings(saved);
      } catch (err) {
        setSettings(prev);
        notify(err instanceof Error ? err.message : 'Failed to save settings.');
      }
    },
    [notify],
  );

  const optimisticUpdateCapture = useCallback(
    async (id: string, patch: Record<string, unknown>) => {
      const prevCaptures = capturesRef.current;
      const prevTrashed = trashedRef.current;

      setCaptures((prev) => {
        if (patch.isTrashed === true) return prev.filter((c) => c.id !== id);
        return prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
      });
      if (patch.isTrashed === false) {
        const restored = prevTrashed.find((c) => c.id === id);
        if (restored) {
          setTrashedCaptures((prev) => prev.filter((c) => c.id !== id));
          setCaptures((prev) => [{ ...restored, isTrashed: false }, ...prev]);
        }
      }

      try {
        const updated = await api.updateCapture(id, patch);
        if (updated.isTrashed) {
          setCaptures((prev) => prev.filter((c) => c.id !== id));
          setTrashedCaptures((prev) => {
            const exists = prev.some((c) => c.id === id);
            return exists ? prev.map((c) => (c.id === id ? updated : c)) : [updated, ...prev];
          });
        } else {
          setTrashedCaptures((prev) => prev.filter((c) => c.id !== id));
          setCaptures((prev) => {
            const exists = prev.some((c) => c.id === id);
            return exists ? prev.map((c) => (c.id === id ? updated : c)) : [updated, ...prev];
          });
        }
      } catch (err) {
        setCaptures(prevCaptures);
        setTrashedCaptures(prevTrashed);
        notify(err instanceof Error ? err.message : 'Failed to update capture.');
      }
    },
    [notify],
  );

  const optimisticDeleteCapture = useCallback(
    async (id: string, permanent = false) => {
      const prevCaptures = capturesRef.current;
      const prevTrashed = trashedRef.current;

      if (permanent) {
        setTrashedCaptures((prev) => prev.filter((c) => c.id !== id));
        notify('Permanently erased capture.');
      } else {
        const target = prevCaptures.find((c) => c.id === id);
        setCaptures((prev) => prev.filter((c) => c.id !== id));
        if (target) setTrashedCaptures((prev) => [{ ...target, isTrashed: true }, ...prev]);
        notify('Moved capture to trash.');
      }

      try {
        await api.deleteCapture(id, permanent);
      } catch (err) {
        setCaptures(prevCaptures);
        setTrashedCaptures(prevTrashed);
        notify(err instanceof Error ? err.message : 'Failed to delete capture.');
      }
    },
    [notify],
  );

  const optimisticUpdateClipboard = useCallback(
    async (id: string, patch: Partial<ClipboardItem>) => {
      const prevClipboard = clipboardRef.current;
      setClipboard((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      try {
        const updated = await api.updateClipboardItem(id, patch);
        setClipboard((prev) => prev.map((c) => (c.id === id ? updated : c)));
      } catch (err) {
        setClipboard(prevClipboard);
        notify(err instanceof Error ? err.message : 'Failed to update clipboard item.');
      }
    },
    [notify],
  );

  const optimisticDeleteClipboard = useCallback(
    async (id: string) => {
      const prevClipboard = clipboardRef.current;
      setClipboard((prev) => prev.filter((c) => c.id !== id));
      try {
        await api.deleteClipboardItem(id);
      } catch (err) {
        setClipboard(prevClipboard);
        notify(err instanceof Error ? err.message : 'Failed to delete clipboard item.');
      }
    },
    [notify],
  );

  return {
    activeTab,
    setActiveTab,
    settings,
    setSettings,
    captures,
    trashedCaptures,
    recordings,
    clipboard,
    snippets,
    collections,
    workflows,
    workflowRuns,
    backups,
    diagnostics,
    loading,
    toast,
    notify,
    clearToast,
    searchQuery,
    setSearchQuery,
    searchHits,
    loadAll,
    refreshCaptures,
    refreshRecordings,
    refreshClipboard,
    refreshSnippets,
    refreshCollections,
    refreshWorkflows,
    refreshBackups,
    refreshDiagnostics,
    handleSaveSettings,
    optimisticUpdateCapture,
    optimisticDeleteCapture,
    optimisticUpdateClipboard,
    optimisticDeleteClipboard,
  };
}
