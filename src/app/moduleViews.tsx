/**
 * Screens of the modules that need React (src/modules has none), found by the descriptor of the module, never by its
 * id (docs/MODULOS.md, section 1): the workspace after the analysis, its key figures and the configuration saved apart
 * from the CFGR700.
 */
import type { ComponentType } from 'react';
import { cfgr700Module } from '../modules/cfgr700/module';
import { ct2IntegrityModule } from '../modules/ct2Integrity/module';
import { reconciliationModule } from '../modules/reconciliation/module';
import { chartOfAccountsModule } from '../modules/chartOfAccounts/module';
import type { AvailableModule } from '../modules/types';
import type { ModuleReconciliation, ModuleSummary } from '../shared/protocol';
import type { WorkerClient } from './workerClient';
import { Cfgr700Workspace } from './modules/cfgr700/Cfgr700Workspace';
import { cfgr700Figures } from './modules/cfgr700/figures';
import { Ct2Workspace } from './modules/ct2Integrity/Ct2Workspace';
import { ct2Figures } from './modules/ct2Integrity/figures';
import { ReconciliationWorkspace } from './modules/reconciliation/ReconciliationWorkspace';
import { reconciliationFigures } from './modules/reconciliation/figures';
import { ChartDownload } from './modules/chartOfAccounts/ChartDownload';
import { ChartWorkspace } from './modules/chartOfAccounts/ChartWorkspace';
import { chartFigures } from './modules/chartOfAccounts/figures';
import type { KeyFigures, WorkspaceProps } from './modules/workspace';
import { Ct2ConfigView } from './views/Ct2ConfigView';
import { ReconciliationConfigView } from './views/ReconciliationConfigView';

const WORKSPACES = new Map<AvailableModule, ComponentType<WorkspaceProps>>([
  [cfgr700Module as unknown as AvailableModule, Cfgr700Workspace],
  [ct2IntegrityModule as unknown as AvailableModule, Ct2Workspace],
  [reconciliationModule as unknown as AvailableModule, ReconciliationWorkspace],
  [chartOfAccountsModule as unknown as AvailableModule, ChartWorkspace],
]);

/** The workspace of a module after the analysis. */
export function workspaceOf(module: AvailableModule): ComponentType<WorkspaceProps> {
  const workspace = WORKSPACES.get(module);
  if (!workspace) throw new Error(`Módulo sem área de trabalho: ${module.title}`);
  return workspace;
}

const FIGURES = new Map<AvailableModule, KeyFigures>([
  [cfgr700Module as unknown as AvailableModule, cfgr700Figures],
  [ct2IntegrityModule as unknown as AvailableModule, ct2Figures],
  [reconciliationModule as unknown as AvailableModule, reconciliationFigures],
  [chartOfAccountsModule as unknown as AvailableModule, chartFigures],
]);

/** The key figures of a module for the strip under the header; none for a module without them. */
export function figuresOf(module: AvailableModule): KeyFigures {
  return FIGURES.get(module) ?? (() => []);
}

/** What the Configuração screen of a module receives. */
export interface ModuleConfigViewProps<C> {
  config: C;
  onSave: (config: C) => Promise<boolean>;
  /** Platform holidays. */
  holidays: readonly string[];
  analysisLoaded: boolean;
  needsReprocess: boolean;
  canReprocess: boolean;
  onReprocess: () => void;
  onClose: () => void;
  /** Whether the draft has something not saved, so leaving the screen asks first. */
  onDirty: (dirty: boolean) => void;
}

type AnyConfigView = ComponentType<ModuleConfigViewProps<unknown>>;

/** A module and its configuration screen, typed together. */
const entry = <C,>(module: AvailableModule<C>, view: ComponentType<ModuleConfigViewProps<C>>) =>
  [module as unknown as AvailableModule, view as unknown as AnyConfigView] as const;

const CONFIG_VIEWS = new Map<AvailableModule, AnyConfigView>([entry(ct2IntegrityModule, Ct2ConfigView), entry(reconciliationModule, ReconciliationConfigView)]);

/** The configuration screen of a module saved apart from the CFGR700 one; null when it has none. */
export function configViewOf(module: AvailableModule): AnyConfigView | null {
  return CONFIG_VIEWS.get(module) ?? null;
}

/** What the action of a tool at the top of the screen receives. */
export interface TopActionProps {
  client: WorkerClient;
  reconciliation: ModuleReconciliation;
  summary: ModuleSummary | null;
  /** Changes with each new analysis. */
  analysisId: number;
}

const TOP_ACTIONS = new Map<AvailableModule, ComponentType<TopActionProps>>([[chartOfAccountsModule as unknown as AvailableModule, ChartDownload]]);

/** The action of a tool that generates its workbook at once, without an Exportação view; null for the others. */
export function topActionOf(module: AvailableModule): ComponentType<TopActionProps> | null {
  return TOP_ACTIONS.get(module) ?? null;
}
