import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { FileDrop } from '../components/FileDrop';
import { ToolHome } from '../components/ToolHome';
import { StageProgress, type ProgressEvent } from '../components/StageProgress';
import { defaultConfig, type AnalyzerConfig } from '../config/schema';
import { isLogSummary, type Justification, type ModuleReconciliation, type ModuleSummary, type PanelSettings, type SheetSample, type WorkerEvent } from '../shared/protocol';
import { buildJsonExport, justificationKey } from '../shared/justifications';
import { loadJustifications, replaceJustifications, saveJustifications, saveMeta, type JustificationMeta } from './justificationStore';
import { buildBackup } from '../shared/backup';
import { APP_VERSION_LABEL } from '../shared/version';
import { applySettings, settingsFromConfig } from '../shared/settings';
import { canonicalJson, configDiff } from '../shared/configTools';
import { loadConfig, loadModuleConfig, saveConfig, saveModuleConfig } from './configStore';
import { platformConfigOf } from '../config/platform';
import { configViewOf, figuresOf, topActionOf, workspaceOf } from './moduleViews';
import { landingView, offered, viewOf } from './rail';
import type { View } from './modules/workspace';
import { useConfirm } from '../components/ConfirmDialog';
import { useHistory } from './useHistory';
import { GeneralConfigView } from './views/GeneralConfigView';
import type { RestoredBackup } from './views/BackupCard';
import { ConfigView } from './views/ConfigView';
import { count, formatBytes } from '../shared/format';
import { createAnalyzerWorker, WorkerClient } from './workerClient';
import { downloadBlob } from './download';
import { clearDrafts, draftCount } from './drafts';
import { Icon } from '../components/Icon';
import { cx } from '../components/cx';
import { applyTheme, loadTheme, saveTheme, type Theme } from './themeStore';
import { ZoomControl } from './ZoomControl';
import { MODULES, availableModule, resolveInitialModule, suggestModule } from '../modules/registry';
import type { AvailableModule } from '../modules/types';
import { DEFAULT_MODULE_ID, type ModuleId } from '../shared/modules';
import { loadLastModule, saveLastModule } from './moduleStore';
import ui from '../components/ui.module.css';
import styles from './App.module.css';

type WorkerError = Extract<WorkerEvent, { type: 'error' }>;

interface Run {
  fileNames: string[];
  startedAt: number;
  stageStartedAt: number;
  progress: ProgressEvent | null;
}

type Phase = 'select' | 'running' | 'done';
type Screen = 'home' | 'tool' | 'config';
/** A tab of the Configuração: a tool with rules of its own, or what is shared by all (holidays and backup). */
type ConfigTab = ModuleId | 'general';

/** Rows of each sheet read by the probe of the start screen (the header of every module is in the first 30). */
const PROBE_ROWS = 30;


const stamp = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'medium' });

const download = (text: string, fileName: string) => downloadBlob(new Blob([text], { type: 'application/json' }), fileName);

const draftText = () => (draftCount() === 1 ? 'Há uma justificativa digitada e não salva, que também será perdida.' : `Há ${draftCount()} justificativas digitadas e não salvas, que também serão perdidas.`);

const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;


/** Modules whose configuration is saved under its own key: all but the CFGR700, whose rules carry the platform holidays. */
const OWN_CONFIG_MODULES = MODULES.filter((m): m is AvailableModule => m.status === 'available' && m.config.saved && m.id !== DEFAULT_MODULE_ID);
/** Modules with a configuration on the Configuração screen, in the order of the start. */
const CONFIG_MODULES = MODULES.filter((m): m is AvailableModule => m.status === 'available' && m.config.saved);
/** How a backup reads back the configuration of each of those modules. */
const BACKUP_READERS = Object.fromEntries(OWN_CONFIG_MODULES.map((m) => [m.id, { label: m.title, read: m.config.read }]));

export function App() {
  const clientRef = useRef<WorkerClient | null>(null);
  // Analysis module (docs/MODULOS.md): chosen on the start screen; the last one used is restored at startup.
  const [moduleId, setModuleId] = useState<ModuleId>(DEFAULT_MODULE_ID);
  const moduleChosen = useRef(false);
  const analyzedModule = useRef<ModuleId>(DEFAULT_MODULE_ID);
  const [files, setFiles] = useState<File[]>([]);
  /** First rows of each file listed, by fileKey (undefined while probing, null when unreadable). */
  const [samples, setSamples] = useState<ReadonlyMap<string, SheetSample[] | null>>(new Map());
  /** Sheet chosen for a file with several sheets, by fileKey; absent = the analysis chooses (docs/INTERFACE.md, item 1). */
  const [sheetChoice, setSheetChoice] = useState<ReadonlyMap<string, string>>(new Map());
  const [phase, setPhase] = useState<Phase>('select');
  const [run, setRun] = useState<Run | null>(null);
  const [now, setNow] = useState(0);
  const [reconciliation, setReconciliation] = useState<ModuleReconciliation | null>(null);
  const [summary, setSummary] = useState<ModuleSummary | null>(null);
  const [error, setError] = useState<WorkerError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<View>('reading');
  const [scope, setScope] = useState(0);
  /** Changes with each new analysis (the workspace of the module starts its tables over). */
  const [analysisId, setAnalysisId] = useState(0);
  // Configuration saved on this computer (IndexedDB) and the one used by the analysis on screen.
  const [config, setConfig] = useState<AnalyzerConfig>(defaultConfig);
  const configRef = useRef(config);
  const [configNotice, setConfigNotice] = useState<string | null>(null);
  const [analyzedConfig, setAnalyzedConfig] = useState<AnalyzerConfig | null>(null);
  // Configurations of the other modules saved on this computer (own keys), and the one of the analysis on screen with
  // the platform holidays it used.
  const [moduleConfigs, setModuleConfigs] = useState<Partial<Record<ModuleId, unknown>>>({});
  const moduleConfigsRef = useRef(moduleConfigs);
  const [analyzedModuleConfig, setAnalyzedModuleConfig] = useState<{ config: unknown; holidays: readonly string[] } | null>(null);
  /** The tab of the Configuração screen. */
  const [configTab, setConfigTab] = useState<ConfigTab>(DEFAULT_MODULE_ID);
  /** The configuration on screen has a draft not saved; read when the user leaves the screen. */
  const configDirty = useRef(false);
  const onConfigDirty = useCallback((dirty: boolean) => void (configDirty.current = dirty), []);
  const { ask, dialog } = useConfirm();
  /** The menu of the narrow screen, open. */
  const [menuOpen, setMenuOpen] = useState(false);
  /** Changes when a backup is restored, so the configuration screens start over from what was restored. */
  const [configVersion, setConfigVersion] = useState(0);
  // Platform start (tool cards), the workspace of the open tool, or the configuration.
  const [screen, setScreen] = useState<Screen>('home');
  const [lastUsed, setLastUsed] = useState<ModuleId | null>(null);
  /** The screen the configuration goes back to. */
  const [configFrom, setConfigFrom] = useState<Screen>('home');
  const reconciliationRef = useRef<ModuleReconciliation | null>(null);
  const [justifications, setJustifications] = useState<Map<string, Justification>>(new Map());
  const justificationsRef = useRef(justifications);
  const [meta, setMeta] = useState<JustificationMeta>({ lastExportAt: null, lastChangeAt: null });
  const [unknownCount, setUnknownCount] = useState(0);
  const [justRefresh, setJustRefresh] = useState(0);
  const [theme, setTheme] = useState<Theme>('light');

  // Whichever way the screen changed, the menu of the narrow screen closes.
  useEffect(() => setMenuOpen(false), [screen, view, moduleId]);

  useEffect(() => {
    void loadTheme().then((saved) => applyTheme(saved, () => setTheme(saved)));
  }, []);

  function toggleTheme(next: Theme, origin: { x: number; y: number }) {
    if (next === theme) return;
    applyTheme(next, () => flushSync(() => setTheme(next)), origin);
    void saveTheme(next);
  }

  // Justifications saved on this computer (IndexedDB).
  useEffect(() => {
    void loadJustifications().then((stored) => {
      if (!stored) return;
      const map = new Map(stored.items.map((j) => [justificationKey(j.kind, j.documentKey), j]));
      justificationsRef.current = map;
      setJustifications(map);
      setMeta(stored.meta);
    });
  }, []);

  const sendJustifications = useCallback(async (items: Justification[], replace: boolean) => {
    // Without an analysis that takes justifications (none loaded, or another module), the worker answers that it
    // has none: the justifications are already saved and go to the next analysis.
    const answer = await clientRef.current?.query({ type: 'setJustifications', items, replace }).catch(() => undefined);
    if (answer) setUnknownCount(answer.unknown);
    setJustRefresh((v) => v + 1);
  }, []);

  const saveItems = useCallback(
    async (items: Justification[]): Promise<boolean> => {
      const map = new Map(justificationsRef.current);
      for (const j of items) map.set(justificationKey(j.kind, j.documentKey), j);
      justificationsRef.current = map;
      setJustifications(map);
      const nextMeta = { ...meta, lastChangeAt: Date.now() };
      setMeta(nextMeta);
      const saved = await saveJustifications(items, nextMeta);
      await sendJustifications(items, false);
      return saved;
    },
    [meta, sendJustifications],
  );

  const replaceAll = useCallback(
    async (items: Justification[]): Promise<boolean> => {
      const map = new Map(items.map((j) => [justificationKey(j.kind, j.documentKey), j]));
      justificationsRef.current = map;
      setJustifications(map);
      const nextMeta = { ...meta, lastChangeAt: Date.now() };
      setMeta(nextMeta);
      const saved = await replaceJustifications(items, nextMeta);
      await sendJustifications(items, true);
      return saved;
    },
    [meta, sendJustifications],
  );

  const exportJson = useCallback(() => {
    const items = [...justificationsRef.current.values()];
    if (items.length === 0) return null;
    const now = Date.now();
    const fileName = `justificativas-${stamp.format(now).slice(0, 10)}.json`;
    download(buildJsonExport(items, stamp.format(now)), fileName);
    const nextMeta = { ...meta, lastExportAt: now };
    setMeta(nextMeta);
    void saveMeta(nextMeta);
    return { fileName, count: items.length };
  }, [meta]);

  useEffect(() => {
    void loadLastModule().then((stored) => {
      // Marks the card of the tool used last; never overrides a tool opened before IndexedDB answered.
      const resolved = resolveInitialModule(stored);
      if (resolved === stored) setLastUsed(resolved);
      if (!moduleChosen.current) setModuleId(resolveInitialModule(stored));
    });
  }, []);

  useEffect(() => {
    void loadConfig().then(({ config: loaded, notice: problem }) => {
      configRef.current = loaded;
      setConfig(loaded);
      setConfigNotice((current) => current ?? problem);
    });
    for (const m of OWN_CONFIG_MODULES) {
      void loadModuleConfig(m.id, m.config).then(({ config: loaded, notice: problem }) => {
        moduleConfigsRef.current = { ...moduleConfigsRef.current, [m.id]: loaded };
        setModuleConfigs(moduleConfigsRef.current);
        if (problem) setConfigNotice((current) => current ?? `${m.title}: ${problem}`);
      });
    }
  }, []);

  /** Saves the configuration of a module other than the CFGR700 (it applies to the next analysis). */
  const applyModuleConfig = useCallback(async (id: ModuleId, next: unknown): Promise<boolean> => {
    moduleConfigsRef.current = { ...moduleConfigsRef.current, [id]: next };
    setModuleConfigs(moduleConfigsRef.current);
    return saveModuleConfig(id, next);
  }, []);

  /** Saves the configuration; presets and holidays also apply at once to the analysis on screen. */
  const applyConfig = useCallback(async (next: AnalyzerConfig): Promise<boolean> => {
    configRef.current = next;
    setConfig(next);
    const settings = settingsFromConfig(next);
    setAnalyzedConfig((current) => current && applySettings(current, settings));
    const saved = await saveConfig(next);
    await clientRef.current?.query({ type: 'settings', settings }).catch(() => undefined);
    return saved;
  }, []);

  // Presets and holidays edited in the panel are part of the configuration.
  const changeSettings = useCallback((next: PanelSettings) => applyConfig(applySettings(configRef.current, next)), [applyConfig]);

  /** One file with the configuration and the justifications; counts as a copy of the justifications. */
  const createBackup = useCallback(() => {
    const now = Date.now();
    const items = [...justificationsRef.current.values()];
    download(
      buildBackup(configRef.current, items, stamp.format(now), moduleConfigsRef.current),
      `copia-de-seguranca-auditanalyzer-${stamp.format(now).slice(0, 10)}.json`,
    );
    const nextMeta = { ...meta, lastExportAt: now };
    setMeta(nextMeta);
    void saveMeta(nextMeta);
    return items.length;
  }, [meta]);

  /** Replaces the configurations in a backup and every justification by those of the backup. */
  const restoreBackup = useCallback(
    async ({ config: restored, modules, justifications: items }: RestoredBackup): Promise<boolean> => {
      let savedConfig = await applyConfig(restored);
      for (const [id, moduleConfig] of Object.entries(modules)) savedConfig = (await applyModuleConfig(id as ModuleId, moduleConfig)) && savedConfig;
      setConfigVersion((n) => n + 1);
      const map = new Map(items.map((j) => [justificationKey(j.kind, j.documentKey), j]));
      justificationsRef.current = map;
      setJustifications(map);
      const now = Date.now();
      const nextMeta = { lastExportAt: now, lastChangeAt: now };
      setMeta(nextMeta);
      const savedItems = await replaceJustifications(items, nextMeta);
      await sendJustifications(items, true);
      return savedConfig && savedItems;
    },
    [applyConfig, applyModuleConfig, sendJustifications],
  );


  /** The analysis reapplied by a module (new parameters): its checks and summary on screen. */
  const onAnalyzed = useCallback((next: ModuleReconciliation, nextSummary: ModuleSummary) => {
    setReconciliation(next);
    setSummary(nextSummary);
  }, []);

  function client(): WorkerClient {
    if (!clientRef.current) {
      const created = new WorkerClient(createAnalyzerWorker);
      created.subscribe((event) => {
        switch (event.type) {
          case 'progress':
            setRun((current) => {
              if (!current) return current;
              const changed =
                current.progress?.stage !== event.stage || current.progress?.fileIndex !== event.fileIndex;
              return { ...current, progress: event, stageStartedAt: changed ? performance.now() : current.stageStartedAt };
            });
            break;
          case 'reconciliation':
            reconciliationRef.current = event.data;
            setReconciliation(event.data);
            break;
          case 'ready': {
            const analyzed = availableModule(analyzedModule.current);
            if (offered(analyzed, 'justifications')) {
              void sendJustifications([...justificationsRef.current.values()], true);
            }
            // Presets and holidays saved while the files were being read reach the new analysis too (CFGR700).
            if (analyzed.config.saved && analyzed.id === DEFAULT_MODULE_ID) {
              void clientRef.current?.query({ type: 'settings', settings: settingsFromConfig(configRef.current) }).catch(() => undefined);
            }
            setSummary(event.summary);
            setScope(isLogSummary(event.summary) ? Math.max(0, event.summary.scopes.length - 1) : 0);
            // The first result; the reading only when something in it asks to be looked at (21/12/2026).
            setView(landingView(analyzed, reconciliationRef.current));
            setAnalysisId((n) => n + 1);
            setPhase('done');
            break;
          }
          case 'error':
            setError(event);
            setPhase('select');
            break;
        }
      });
      clientRef.current = created;
    }
    return clientRef.current;
  }

  useEffect(
    () => () => {
      clientRef.current?.dispose();
      clientRef.current = null;
    },
    [],
  );

  // Each view starts at the top of the page (the scroll of the previous one does not carry over).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view, screen, phase]);

  // Clock for elapsed time and speed while processing.
  useEffect(() => {
    if (phase !== 'running') return;
    setNow(performance.now());
    const id = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(id);
  }, [phase]);

  /** The configuration an analysis runs with: the one saved on this computer, or the defaults of the module. */
  function configOf(m: AvailableModule): unknown {
    if (!m.config.saved) return m.config.defaults();
    return m.id === DEFAULT_MODULE_ID ? configRef.current : (moduleConfigsRef.current[m.id] ?? m.config.defaults());
  }

  function addFiles(added: File[]) {
    moduleChosen.current = true;
    setError(null);
    setNotice(null);
    setFiles((current) => {
      const seen = new Set(current.map(fileKey));
      return [...current, ...added.filter((f) => !seen.has(fileKey(f)))];
    });
  }

  // The first rows of each file listed, to warn about a file of another analysis (never blocks). A probe cut short
  // by Cancelar or Nova análise (the worker is ended) is asked again when the start screen comes back.
  const probing = useRef(new Set<string>());
  const retried = useRef(new Set<string>());
  const [probeRound, setProbeRound] = useState(0);
  useEffect(() => {
    if (phase !== 'select') return;
    const pending = files.filter((f) => !samples.has(fileKey(f)) && !probing.current.has(fileKey(f)));
    if (pending.length === 0) return;
    const keys = pending.map(fileKey);
    keys.forEach((k) => probing.current.add(k));
    // Released before the next state change, so the effect it triggers sees these files as not being probed.
    const release = () => keys.forEach((k) => probing.current.delete(k));
    void client()
      .query({ type: 'probe', files: pending, rows: PROBE_ROWS })
      .then((answer) => {
        release();
        setSamples((current) => {
          const next = new Map(current);
          keys.forEach((k, i) => next.set(k, answer.files[i] ?? null));
          return next;
        });
      })
      .catch(() => {
        release();
        // Asked again once (cut short by Cancelar or Nova análise); a worker that cannot start is not retried.
        const retry = keys.filter((k) => !retried.current.has(k));
        retry.forEach((k) => retried.current.add(k));
        if (retry.length > 0) setProbeRound((n) => n + 1);
        else setSamples((current) => new Map([...current, ...keys.map((k) => [k, null] as const)]));
      });
    // client() creates the worker once and returns the same client afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, samples, phase, probeRound]);

  /**
   * Goes on with `action` after asking about what it would lose: the draft of the configuration on screen and, when the
   * action ends the analysis (`ends`), the analysis itself.
   */
  async function leaving(action: () => void, ends?: { title: string; confirm: string; keepsFiles?: boolean; dropsDrafts?: boolean }) {
    if (screen === 'config' && configDirty.current) {
      const yes = await ask({
        title: 'Sair sem salvar a configuração?',
        text: 'As alterações desta tela ainda não foram salvas e serão perdidas.',
        confirm: 'Sair sem salvar',
        cancel: 'Continuar editando',
      });
      if (!yes) return false;
      configDirty.current = false;
    }
    if (ends && phase !== 'select') {
      const tool = availableModule(moduleId).title;
      const what = phase === 'running' ? `O processamento em andamento em ${tool} será cancelado` : `O resultado da análise aberta em ${tool} será descartado`;
      const yes = await ask({
        title: ends.title,
        text:
          `${what}${ends.keepsFiles ? '; os arquivos continuam na lista' : ', com a lista de arquivos'}. ` +
          (ends.dropsDrafts && draftCount() > 0 ? `${draftText()} ` : '') +
          'O que foi salvo neste computador (configuração e justificativas) permanece.',
        confirm: ends.confirm,
      });
      if (!yes) return false;
    }
    action();
    return true;
  }

  const go = (next: Screen, nextView?: View) =>
    void leaving(() => {
      setScreen(next);
      if (nextView) setView(nextView);
    });

  // The Back and Forward buttons of the browser walk through the screens of the app (nothing of the analysis is kept in
  // the history: only the names of the screen and of the view).
  useHistory({ screen, view: phase === 'done' ? view : null, tool: moduleId }, (place) =>
    leaving(() => {
      // Another tool was open then: its analysis no longer exists, so the list of tools comes instead.
      setScreen(place.screen === 'tool' && place.tool !== moduleId ? 'home' : place.screen);
      if (place.screen === 'tool' && place.view && offered(availableModule(moduleId), place.view)) setView(place.view);
    }),
  );

  // Closing or reloading the page with an analysis or a draft open: the browser asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (phase === 'select' && !configDirty.current && draftCount() === 0) return;
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [phase]);

  /** Runs the analysis of `list` (the files listed, or the new list of the workspace: a file replaced, added or removed). */
  function analyze(list: File[] = files) {
    const started = performance.now();
    setError(null);
    setNotice(null);
    reconciliationRef.current = null;
    setReconciliation(null);
    setSummary(null);
    setRun({ fileNames: list.map((f) => f.name), startedAt: started, stageStartedAt: started, progress: null });
    setPhase('running');
    // Only a saved configuration can change after the analysis (and call for reprocessing).
    const own = current.config.saved && current.id !== DEFAULT_MODULE_ID;
    const holidays = configRef.current.calendar.holidays;
    setAnalyzedConfig(current.config.saved && !own ? configRef.current : null);
    setAnalyzedModuleConfig(own ? { config: configOf(current), holidays } : null);
    analyzedModule.current = moduleId;
    const sheets = list.map((f) => sheetChoice.get(fileKey(f)) ?? null);
    client().send({ type: 'ingest', module: moduleId, files: list, sheets, config: configOf(current), platform: platformConfigOf(holidays) });
    void saveLastModule(moduleId);
    setLastUsed(moduleId);
  }

  function cancel() {
    clientRef.current?.cancel();
    setPhase('select');
    setRun(null);
    setNotice('Processamento cancelado. Os dados lidos até aqui foram descartados.');
  }

  function newAnalysis() {
    clientRef.current?.cancel();
    setReconciliation(null);
    setSummary(null);
    setRun(null);
    setPhase('select');
  }

  // Rules changed after the analysis on screen (presets and holidays apply without reprocessing).
  // The other modules use the platform holidays only when reading the files: a change also calls for reprocessing.
  const needsReprocess =
    phase === 'done' &&
    ((analyzedConfig !== null && configDiff(config, analyzedConfig).length > 0) ||
      (analyzedModuleConfig !== null &&
        (canonicalJson(moduleConfigs[analyzedModule.current]) !== canonicalJson(analyzedModuleConfig.config) ||
          canonicalJson(config.calendar.holidays) !== canonicalJson(analyzedModuleConfig.holidays))));

  function reprocess() {
    setScreen('tool');
    analyze();
  }

  function endSession() {
    clientRef.current?.cancel();
    setFiles([]);
    // The first rows of the files probed are data of the files too.
    setSamples(new Map());
    setSheetChoice(new Map());
    setRun(null);
    setReconciliation(null);
    setSummary(null);
    setPhase('select');
    setError(null);
    setNotice(null);
  }

  /**
   * Opens the workspace of a tool from the start of the platform. The analysis loaded in another tool ends (the worker
   * keeps one at a time); the same tool comes back as it was.
   */
  function openTool(id: ModuleId) {
    const other = id !== moduleId;
    void leaving(
      () => {
        moduleChosen.current = true;
        if (other) {
          if (files.length > 0 || phase !== 'select') endSession();
          setModuleId(id);
        }
        setError(null);
        setNotice(null);
        setScreen('tool');
      },
      other ? { title: `Abrir ${availableModule(id).title}?`, confirm: 'Descartar e abrir' } : undefined,
    );
  }

  /** The analysis a listed file belongs to (wrong-file notice): the files stay listed. */
  function switchKeepingFiles(id: ModuleId) {
    moduleChosen.current = true;
    setModuleId(id);
    setError(null);
    setNotice(null);
  }

  function toggleConfig() {
    if (screen === 'config') {
      go(configFrom);
      return;
    }
    setConfigFrom(screen);
    // From the start of the platform without a tool in use, the rules of the tool used last are the likely ones.
    setConfigTab(CONFIG_MODULES.some((m) => m.id === moduleId) ? moduleId : 'general');
    setScreen('config');
  }

  /** The configuration screen of the module chosen on the Configuração screen. */
  function renderConfigView() {
    if (configTab === 'general') {
      return (
        <GeneralConfigView
          withoutConfig={configTool && !current.config.saved ? current.title : null}
          holidays={config.calendar.holidays}
          onHolidays={(holidays) => applyConfig({ ...configRef.current, calendar: { ...configRef.current.calendar, holidays } })}
          backup={{ readers: BACKUP_READERS, onCreate: createBackup, onRestore: restoreBackup }}
          onClose={toggleConfig}
        />
      );
    }
    const m = availableModule(configTab);
    const loaded = phase === 'done' && analyzedModule.current === m.id;
    const common = {
      analysisLoaded: loaded,
      needsReprocess: loaded && needsReprocess,
      canReprocess: files.length > 0 && phase !== 'running' && moduleId === m.id,
      onReprocess: () => void leaving(reprocess),
      onClose: toggleConfig,
      onDirty: onConfigDirty,
    };
    const View = configViewOf(m);
    if (View === null) return <ConfigView key={`${configTab}-${configVersion}`} config={config} onSave={applyConfig} {...common} />;
    return (
      <View
        key={`${configTab}-${configVersion}`}
        config={moduleConfigs[m.id] ?? m.config.defaults()}
        onSave={(next) => applyModuleConfig(m.id, next)}
        holidays={config.calendar.holidays}
        {...common}
      />
    );
  }

  function moveFile(index: number, delta: -1 | 1) {
    setFiles((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
  }

  const current = availableModule(moduleId);
  /** Sheets of a file read by the probe (several = a sheet can be chosen). */
  const sheetsOf = (f: File): SheetSample[] => samples.get(fileKey(f)) ?? [];
  /** Sheets that look like the extraction of this analysis, when the choice is left automatic and there are several. */
  const ambiguousSheets = (f: File): string[] => {
    if (sheetChoice.has(fileKey(f))) return [];
    const matching = sheetsOf(f).filter((s) => current.detect([s], configOf(current)) === 'match');
    return matching.length > 1 ? matching.map((s) => s.name) : [];
  };
  const chooseSheet = (f: File, sheet: string) =>
    setSheetChoice((choices) => {
      const next = new Map(choices);
      if (sheet === '') next.delete(fileKey(f));
      else next.set(fileKey(f), sheet);
      return next;
    });
  const done = phase === 'done' && reconciliation !== null;
  const currentView = viewOf(current, view);
  const blocking = reconciliation?.checks.filter((c) => c.severity === 'error' && !c.passed).length ?? 0;
  const inTool = screen === 'tool';
  /** The Análise fills the screen: the table takes the height left (docs/INTERFACE.md, item 4a; 26/11/2026). */
  const fill = inTool && done && view === 'analysis' && offered(current, view);
  /** The tool the configuration was opened from: it stays in the rail and in the trail (21/12/2026). */
  const configTool = screen === 'config' && configFrom === 'tool';
  const title = screen === 'home' ? 'Ferramentas' : screen === 'config' ? 'Configuração' : phase === 'running' ? 'Processamento' : done ? currentView.label : current.start.heading;
  const fileSummary = files.length === 0 ? null : `${count(files.length, 'arquivo', 'arquivos')} com ${formatBytes(files.reduce((sum, f) => sum + f.size, 0))}`;
  const status = phase === 'running' ? 'Processando…' : done ? 'Análise pronta' : files.length > 0 ? 'Arquivos carregados' : null;

  // The views follow the payload of the analysis: CFGR700 (unmarked) or CT2 integrity.
  const logSummary = summary && isLogSummary(summary) ? summary : null;
  // Asked only with an analysis on screen: a module still without its views (in preview) can be opened and configured.
  const Workspace = done ? workspaceOf(current) : null;
  /** What the module still needs from its configuration before Analisar (e.g. the profile of the Conciliador). */
  const notReady = current.notReady?.(configOf(current)) ?? null;
  const figures = done && reconciliation ? figuresOf(current)(reconciliation, summary, scope) : [];
  const suggestion = phase === 'select' ? suggestModule(current, files.map((f) => samples.get(fileKey(f))), configOf) : null;
  const TopAction = topActionOf(current);
  const showScope = inTool && done && view !== 'export' && logSummary !== null && logSummary.scopes.length > 1;
  const openSession = done || phase === 'running' || files.length > 0 ? { id: moduleId, label: done ? 'Análise aberta' : phase === 'running' ? 'Processando' : 'Arquivos carregados' } : null;

  return (
    <div className={styles.shell}>
      <a
        className={styles.skip}
        href="#conteudo"
        onClick={(e) => {
          // The focus moves without a new address (the history is of the screens).
          e.preventDefault();
          document.getElementById('conteudo')?.focus();
        }}
      >
        Ir para o conteúdo
      </a>
      <aside className={styles.rail} data-open={menuOpen ? '' : undefined}>
        <div className={styles.brand} title="AuditAnalyzer">
          <svg className={styles.logo} viewBox="0 0 48 48" aria-hidden="true">
            <path d="M12 15h24M12 23h15M12 31h9" />
            <path className={styles.logoMark} d="M26.5 31.5l4.5 4.5 8-10" />
          </svg>
          <span className={styles.brandName}>AuditAnalyzer</span>
        </div>
        <button type="button" className={styles.menuButton} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          <Icon name={menuOpen ? 'x' : 'menu'} />
          Menu
        </button>

        <div className={styles.railGroup}>
          <button type="button" className={cx(styles.railItem, screen === 'home' && styles.railActive)} aria-current={screen === 'home' ? 'page' : undefined} onClick={() => go('home')}>
            <Icon name="layers" />
            Ferramentas
          </button>
        </div>

        {(inTool || openSession || configTool) && (
          <div className={styles.tool}>
            <button type="button" className={styles.toolHead} title={current.title} onClick={() => openTool(moduleId)}>
              <span className={styles.toolCode} data-state={status ? (phase === 'select' ? 'ready' : phase) : undefined}>
                {current.shortTitle}
              </span>
              {status && <span className={styles.toolStatus}>{status}</span>}
            </button>
            {done && (
              <nav className={styles.railGroup} aria-label="Visões">
                {current.views.map((v) => {
                  const active = inTool && v.id === view;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className={cx(styles.railItem, active && styles.railActive)}
                      aria-current={active ? 'page' : undefined}
                      title={v.description}
                      onClick={() => go('tool', v.id)}
                    >
                      <Icon name={v.icon} />
                      {v.label}
                      {v.id === 'reading' && blocking > 0 && (
                        <span className={styles.railCount} title={count(blocking, 'verificação bloqueante', 'verificações bloqueantes')}>
                          {blocking}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            )}
          </div>
        )}

        <div className={cx(styles.railGroup, styles.railFoot)}>
          <button type="button" className={cx(styles.railItem, screen === 'config' && styles.railActive)} aria-pressed={screen === 'config'} onClick={toggleConfig}>
            <Icon name="sliders" />
            Configuração
          </button>
          <a className={styles.railItem} href={`${import.meta.env.BASE_URL}ajuda.html`} target="_blank" rel="noopener">
            <Icon name="help" />
            Ajuda
          </a>
          <button type="button" className={cx(styles.railItem, styles.railDanger)} onClick={() => void leaving(() => (clearDrafts(), endSession()), { title: 'Encerrar a sessão?', confirm: 'Encerrar sessão', dropsDrafts: true })}>
            <Icon name="power" />
            Encerrar sessão
          </button>
        </div>
      </aside>

      <div className={styles.content} data-fill={fill ? '' : undefined}>
        <header className={styles.topbar}>
          <div className={styles.heading} key={`${screen}-${phase}-${view}-${moduleId}`}>
            {screen !== 'home' && (
              <nav className={styles.crumbs} aria-label="Trilha">
                <button type="button" onClick={() => go('home')}>
                  Ferramentas
                </button>
                {configTool && (
                  <>
                    <Icon name="chevronRight" size={13} />
                    <button type="button" onClick={() => go('tool')}>
                      {current.title}
                    </button>
                  </>
                )}
                {screen === 'tool' && (
                  <>
                    <Icon name="chevronRight" size={13} />
                    <span>{current.title}</span>
                    {fileSummary && done && <span className={styles.crumbMeta}>{fileSummary}</span>}
                  </>
                )}
              </nav>
            )}
            <h1>{title}</h1>
          </div>
          {inTool && done && (
            <div className={styles.topActions}>
              {showScope && (
                <label className={styles.scope}>
                  Escopo
                  <select className={ui.input} value={scope} onChange={(e) => setScope(Number(e.target.value))}>
                    {logSummary!.scopes.map((s, i) => (
                      <option key={s.label} value={i}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                className={cx(ui.btn, ui.secondary)}
                onClick={() => void leaving(newAnalysis, { title: 'Começar uma nova análise?', confirm: 'Nova análise', keepsFiles: true })}
              >
                <Icon name="refresh" size={16} />
                Nova análise
              </button>
              {TopAction && reconciliation && <TopAction client={client()} reconciliation={reconciliation} summary={summary} analysisId={analysisId} />}
              {view !== 'export' && offered(current, 'export') && (
                <button type="button" className={cx(ui.btn, ui.primary)} onClick={() => setView('export')}>
                  <Icon name="download" size={16} />
                  Exportar planilha
                </button>
              )}
            </div>
          )}
        </header>

        {inTool && done && reconciliation && figures.length > 0 && (
          <section aria-label="Resumo da análise">
            <dl className={styles.figures} aria-label="Indicadores da análise" tabIndex={0}>
              {figures.map((f) => (
                <div key={f.label} className={styles.figure} data-tone={f.tone}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <main id="conteudo" tabIndex={-1} className={styles.main} data-fill={fill ? '' : undefined} data-wide={inTool && done && currentView.wide ? '' : undefined}>
          {configNotice && (
            <p className={cx(ui.alert, ui.error)} role="alert">
              <Icon name="alert" />
              <span>{configNotice}</span>
            </p>
          )}

          {inTool && done && needsReprocess && (
            <div className={cx(ui.alert, ui.warn, styles.reprocess)} role="status">
              <Icon name="refresh" />
              <span>A configuração mudou depois desta análise; os números na tela ainda usam a configuração anterior.</span>
              <button type="button" className={cx(ui.btn, ui.primary, ui.sm)} onClick={reprocess} disabled={files.length === 0}>
                Reprocessar com a nova configuração
              </button>
            </div>
          )}

          {screen === 'home' && (
            <div className={ui.enter}>
              <ToolHome modules={MODULES} lastUsed={lastUsed} open={openSession} onOpen={openTool} helpBase={import.meta.env.BASE_URL} />
            </div>
          )}

          {screen === 'config' && (
            <div className={cx(styles.config, ui.enter)}>
              <div className={styles.configTabs} role="tablist" aria-label="Configuração de cada análise">
                  {[...CONFIG_MODULES, { id: 'general' as const, title: 'Geral' }].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={configTab === m.id}
                      className={cx(styles.configTab, configTab === m.id && styles.configTabActive)}
                      onClick={() => configTab !== m.id && void leaving(() => setConfigTab(m.id))}
                    >
                      {m.title}
                    </button>
                  ))}
              </div>
              {renderConfigView()}
            </div>
          )}

          {inTool && phase === 'select' && (
            <div className={cx(styles.start, ui.enter)}>
              <section className={cx(ui.card, styles.upload)} aria-labelledby="upload-title">
                <div>
                  <h2 id="upload-title" className={styles.uploadTitle}>
                    {current.start.uploadTitle}
                  </h2>
                  <p className={ui.sub}>{current.start.uploadDescription}</p>
                </div>

                {current.preview && (
                  <p className={cx(ui.alert, ui.info)}>
                    <Icon name="info" />
                    <span>{current.preview}</span>
                  </p>
                )}

                <FileDrop
                  onFiles={addFiles}
                  title={current.start.dropTitle}
                  extensions={current.accepts.extensions}
                  {...(current.accepts.extensions === 'any' && { hint: current.accepts.hint })}
                  multiple={current.accepts.maxFiles > 1}
                />

                {files.length > 0 && (
                  <ol className={styles.fileList}>
                    {files.map((file, index) => {
                      const sheets = sheetsOf(file);
                      const ambiguous = ambiguousSheets(file);
                      return (
                        <li key={fileKey(file)}>
                          <span className={styles.fileIndex}>{index + 1}</span>
                          <span className={styles.fileMeta}>
                            <span className={styles.fileName}>{file.name}</span>
                            <span className={styles.fileSize}>{formatBytes(file.size)}</span>
                          </span>
                          {sheets.length > 1 && (
                            <label className={styles.fileSheet}>
                              <span aria-hidden="true">Aba</span>
                              <select
                                className={ui.input}
                                aria-label={`Aba de ${file.name}`}
                                value={sheetChoice.get(fileKey(file)) ?? ''}
                                onChange={(e) => chooseSheet(file, e.target.value)}
                              >
                                <option value="">Automática</option>
                                {sheets.map((sheet) => (
                                  <option key={sheet.name} value={sheet.name}>
                                    {sheet.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          <span className={styles.fileActions}>
                            {files.length > 1 && (
                              <>
                                <button
                                  type="button"
                                  className={cx(ui.btn, ui.ghost, ui.iconBtn)}
                                  onClick={() => moveFile(index, -1)}
                                  disabled={index === 0}
                                  aria-label={`Mover ${file.name} para cima`}
                                  title="Mover para cima"
                                >
                                  <Icon name="arrowUp" size={16} />
                                </button>
                                <button
                                  type="button"
                                  className={cx(ui.btn, ui.ghost, ui.iconBtn)}
                                  onClick={() => moveFile(index, 1)}
                                  disabled={index === files.length - 1}
                                  aria-label={`Mover ${file.name} para baixo`}
                                  title="Mover para baixo"
                                >
                                  <Icon name="arrowDown" size={16} />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className={cx(ui.btn, ui.ghost, ui.iconBtn, styles.remove)}
                              onClick={() => setFiles((current) => current.filter((f) => f !== file))}
                              aria-label={`Remover ${file.name}`}
                              title="Remover"
                            >
                              <Icon name="trash" size={16} />
                            </button>
                          </span>
                          {ambiguous.length > 0 && (
                            <p className={styles.fileHint} role="status">
                              <Icon name="alert" size={14} />
                              Mais de uma aba parece ser desta análise ({ambiguous.join(', ')}). Escolha a aba a analisar.
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}

                {suggestion && (
                  <div className={cx(ui.alert, ui.warn)} role="status">
                    <Icon name="alert" />
                    <span>
                      {suggestion.files.length === 1 ? 'Este arquivo parece ser' : 'Estes arquivos parecem ser'} {suggestion.module.title}:{' '}
                      {suggestion.files.map((i) => files[i]!.name).join(', ')}. Trocar de análise? A lista de arquivos é mantida.
                    </span>
                    <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} onClick={() => switchKeepingFiles(suggestion.module.id)}>
                      Mudar para {suggestion.module.title}
                    </button>
                  </div>
                )}

                <div className={styles.uploadFooter}>
                  <span className={ui.muted}>{fileSummary ?? 'Nenhum arquivo selecionado'}</span>
                  <span className={styles.analyzeGroup}>
                    {notReady && (
                      <span id="analyze-hint" className={styles.analyzeHint}>
                        <Icon name="info" size={15} />
                        <button type="button" className={ui.link} onClick={toggleConfig}>
                          {notReady}
                        </button>
                      </span>
                    )}
                    <button
                      type="button"
                      className={cx(ui.btn, ui.primary, ui.lg)}
                      disabled={notReady !== null || files.length === 0 || files.some((f) => ambiguousSheets(f).length > 0)}
                      aria-describedby={notReady ? 'analyze-hint' : undefined}
                      onClick={() => analyze()}
                    >
                      Analisar
                      <Icon name="arrowRight" size={18} />
                    </button>
                  </span>
                </div>

                {notice && (
                  <p className={cx(ui.alert, ui.info)}>
                    <Icon name="info" />
                    <span>{notice}</span>
                  </p>
                )}
                {error && (
                  <div className={cx(ui.alert, ui.error)} role="alert">
                    <Icon name="xCircle" />
                    <div>
                      <strong>{error.message}</strong>
                      {error.detail && (
                        <details>
                          <summary>Detalhe técnico</summary>
                          <code>{error.detail}</code>
                        </details>
                      )}
                    </div>
                  </div>
                )}
              </section>

              <ol className={styles.steps} aria-label="Como funciona">
                {current.start.guide.map((step, i) => (
                  <li key={step.title}>
                    <span className={styles.stepIndex}>{i + 1}</span>
                    <span>
                      <strong>{step.title}</strong> {step.text}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {inTool && phase === 'running' && run && (
            <div className={ui.enter}>
              <StageProgress
                fileNames={run.fileNames}
                progress={run.progress}
                startedAt={run.startedAt}
                stageStartedAt={run.stageStartedAt}
                now={Math.max(now, run.startedAt)}
                onCancel={cancel}
                steps={current.progress}
              />
            </div>
          )}

          {inTool && done && reconciliation && Workspace && (
            // The workspace keeps its state (tables, panel mode, segment) across views; it animates each view itself.
            <Workspace
              viewClassName={styles.view}
              client={client()}
              module={current}
              view={currentView.id}
              onView={setView}
              reconciliation={reconciliation}
              summary={summary}
              analysisId={analysisId}
              onAnalyzed={onAnalyzed}
              files={{
                list: files,
                onReplace: (next) => {
                  setFiles(next);
                  analyze(next);
                },
              }}
              cfgr700={{
                config: analyzedConfig ?? config,
                scope,
                onScopeChange: setScope,
                onSettingsChange: changeSettings,
                justifications,
                meta,
                unknownCount,
                justificationsVersion: justRefresh,
                onSaveJustifications: saveItems,
                onReplaceJustifications: replaceAll,
                onExportJustifications: exportJson,
              }}
            />
          )}
        </main>

        <footer className={styles.statusbar}>
          <p className={styles.privacy}>
            <Icon name="shield" size={14} />
            <span>Os arquivos são processados neste computador e não são enviados para nenhum servidor.</span>
          </p>
          <span className={styles.credits}>
            <span>AuditAnalyzer {APP_VERSION_LABEL}</span>
            <span>Desenvolvido por Carlos Danyell</span>
          </span>
          <ZoomControl />
          <button
            type="button"
            className={styles.themeToggle}
            aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              toggleTheme(theme === 'dark' ? 'light' : 'dark', { x: r.left + r.width / 2, y: r.top + r.height / 2 });
            }}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
            {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
          </button>
        </footer>
      </div>
      {dialog}
    </div>
  );
}
