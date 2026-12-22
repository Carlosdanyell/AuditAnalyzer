/**
 * Typed message protocol between the UI thread and the analysis worker
 * (docs/ARQUITETURA.md, section 3). The worker owns the data; the UI only
 * receives aggregates and pages of rows.
 *
 * Payload types marked "phase N" are placeholders and get their real shape in that phase.
 */
import type { PlatformConfig } from '../config/platform';
import type { ModuleId } from './modules';
import type {
  Justification,
  JustificationImportPreview,
  LogDocumentDetail,
  PanelData,
  PanelSettings,
  PipelineStage,
  Reconciliation,
  Summary,
  TableFilter,
  TableId,
} from './modules/cfgr700';
import type { TableFields } from './advancedFilter';
import type { Ct2AdvancedOn, Ct2DocumentDetail, Ct2Filter, Ct2Overview, Ct2PanelData, Ct2Reconciliation, Ct2Summary, Ct2TableFilter, Ct2TableId, Ct2TestsData } from './modules/ct2Integrity';
import type { ReconciliationAccountDetail, ReconciliationExportOptions, ReconciliationReconciliation, ReconciliationSummary, ReconciliationTableFilter, ReconciliationTableId } from './modules/reconciliation';
import type { ChartAccountDetail, ChartReconciliation, ChartSummary, ChartTableFilter, ChartTableId } from './modules/chartOfAccounts';

// Types of the CFGR700 module, kept importable from here (docs/MODULOS.md, section 3).
export { PIPELINE_STAGES } from './modules/cfgr700';
export type {
  PipelineStage,
  TableId,
  Category,
  OriginFilter,
  TableFilter,
  OriginCell,
  CategoryPanel,
  PeriodPanel,
  CompositionCell,
  CategoryComposition,
  Composition,
  Signal,
  DailyRow,
  PeriodPreset,
  PanelSettings,
  IdentificationHint,
  PhaseEvents,
  SegregatedPanel,
  PanelData,
  JustificationKind,
  JustificationStatus,
  JustificationCoverage,
  Justification,
  ImportedJustification,
  LoadedFileInfo,
  JustificationImportPreview,
  CoverageCount,
  ParameterPair,
  RowReconciliation,
  OperationCount,
  InvalidCounts,
  ValueCount,
  FileReconciliation,
  Reconciliation,
  ScopeStats,
  ScopeSummary,
  Summary,
} from './modules/cfgr700';

/** Tables of every module and their filters (each module reads the fields of its own; the Conciliador's under `conc`). */
export type AnyTableId = TableId | Ct2TableId | ReconciliationTableId | ChartTableId;
export type AnyTableFilter = TableFilter & Ct2TableFilter & { conc?: ReconciliationTableFilter; chart?: ChartTableFilter };

/** Reconciliation and summary of the module of the session (the CFGR700 ones carry no mark). */
export type ModuleReconciliation = Reconciliation | Ct2Reconciliation | ReconciliationReconciliation | ChartReconciliation;
export type ModuleSummary = Summary | Ct2Summary | ReconciliationSummary | ChartSummary;

/** The CFGR700 reconciliation and summary: the only ones without the `module` mark. */
export function isLogReconciliation(r: ModuleReconciliation): r is Reconciliation {
  return !('module' in r);
}

export function isLogSummary(s: ModuleSummary): s is Summary {
  return !('module' in s);
}

/** Processing stages of the modules ('sort': integrity of the CT2; 'transform': chart of accounts) plus the query/export stages. */
export type Stage = PipelineStage | 'sort' | 'transform' | 'panel' | 'page' | 'justifications' | 'export' | 'worker';

/** Event-date interval in day numbers (days since 2000-01-01, see shared/dates.ts), both ends included. */
export interface Period {
  startDay: number;
  endDay: number;
}

export interface Sort {
  column: string;
  direction: 'asc' | 'desc';
}

export interface ColumnSpec {
  id: string;
  header: string;
  /** money = integer cents; datetime = seconds and date = day number, both since 2000-01-01. */
  type: 'text' | 'int' | 'money' | 'datetime' | 'date';
  /** Suggested width in pixels. */
  width: number;
}

export type Cell = string | number | null;

/**
 * Debit and credit of the rows of a table under its filters, by segment (values are never added across segments).
 * `distinctLines`: the rows repeat lines (one per finding), so the values are the ones of this many distinct lines.
 */
export interface TableTotals {
  segments: { label: string; debitCents: number; creditCents: number }[];
  distinctLines?: number;
}

/** A table as it is on screen, to export only its rows (CT2, 22/12/2026). */
export interface ExportSelection {
  table: AnyTableId;
  filter: AnyTableFilter;
  sort?: Sort;
}

export interface ExportOptions {
  scope: number;
  language: 'pt' | 'en';
  /** Export despite failing blocking checks; the confirmation is recorded in the workbook. */
  confirmFailures: boolean;
  /** Local date and time of the export (dd/mm/aaaa hh:mm:ss), shown in the workbook. */
  generatedAt: string;
  /** Conciliador: the justifications of the screen for the competence of the session (the other modules ignore it). */
  conc?: ReconciliationExportOptions;
  /** CT2: only the rows of this table, as values, instead of the whole workpaper. */
  selection?: ExportSelection;
}

/**
 * How an input file is stored: an .xlsx workbook, the XML Spreadsheet 2003 file the system writes, or that XML inside
 * a .zip (docs/REGRAS_CT2_INTEGRIDADE.md, section 2.1).
 */
export type InputFormat = 'xlsx' | 'xml' | 'xmlZip';

/** CRC32 and size of a ZIP entry, checked against the central directory. */
export interface EntryIntegrity {
  name: string;
  expectedCrc: number;
  actualCrc: number;
  expectedSize: number;
  actualSize: number;
  ok: boolean;
}

export interface Alert {
  level: 'warning' | 'info';
  message: string;
}

export interface CheckResult {
  id: string;
  label: string;
  passed: boolean;
  /** 'error' blocks the export; 'warning' is informative. */
  severity: 'error' | 'warning';
  message: string;
}

/** First rows of a sheet, as text (probe of the start screen, docs/MODULOS.md, section 3.1). */
export interface SheetSample {
  name: string;
  rows: { r: number; titles: string[] }[];
  /**
   * How the file was read (set by the probe). `text`: a plain-text spool of the system, as one sample without a name
   * whose rows are its first normalized lines (`r` = line number, the whole line in `titles[0]`). `pdf`: a PDF, as one
   * sample without a name whose rows are the lines of its first page in reading order.
   */
  format?: InputFormat | 'text' | 'pdf';
}

export type Command =
  /** `module` absent = DEFAULT_MODULE_ID; the other commands follow the module of the session. */
  /**
   * `config`: the configuration of the module, validated by the worker. `platform`: the configuration shared by the
   * modules (holidays); absent = no holidays.
   */
  /** `sheets`: the sheet chosen for each file, in the order of `files`; null or absent = the module chooses. */
  | { type: 'ingest'; module?: ModuleId; files: File[]; sheets?: (string | null)[]; config: unknown; platform?: PlatformConfig }
  | { type: 'cancel' }
  /** First `rows` rows of every sheet of each file, to warn about a file of another analysis. Never answers an error. */
  | { type: 'probe'; requestId: number; files: File[]; rows: number }
  | { type: 'settings'; requestId: number; settings: PanelSettings }
  /** `period` null = full log; `cutoffDay` null = default cutoff. */
  | { type: 'panel'; requestId: number; scope: number; period: Period | null; cutoffDay: number | null }
  | {
      type: 'page';
      requestId: number;
      scope: number;
      table: AnyTableId;
      filter?: AnyTableFilter;
      sort?: Sort;
      offset: number;
      limit: number;
    }
  /** replace = the list is the complete set; otherwise the items are upserted. */
  | { type: 'setJustifications'; requestId: number; items: Justification[]; replace: boolean }
  | { type: 'importJustifications'; requestId: number; file: File }
  | { type: 'export'; requestId: number; options: ExportOptions }
  /** Panel of a module under the common filter (CT2: segment = balance type + currency, origin, routine, batch, day). */
  | { type: 'segmentPanel'; requestId: number; filter: Ct2Filter }
  /** Composition of the extraction under the common filter (CT2, Painel). */
  | { type: 'overview'; requestId: number; filter: Ct2Filter }
  /** The tests with their rows in each table under the common filter (CT2, Análise: the list and the Teste filter). */
  | { type: 'tests'; requestId: number; filter: Ct2Filter; advanced?: Ct2AdvancedOn[] }
  /** The columns of a table for the advanced filter and, with `column`, the distinct values of that column. */
  | { type: 'fields'; requestId: number; table: AnyTableId; column?: string; scope?: number }
  /** Every line of a document block's key, in each segment (CT2, side panel). */
  | { type: 'document'; requestId: number; index: number }
  /** A document of the log in detail (CFGR700, side panel): values, history, lines and its justifications. */
  | { type: 'logDocument'; requestId: number; scope: number; index: number }
  /** Reapplies the analysis with the parameters informed (validated by the module), without reading the files again. */
  | { type: 'analyze'; requestId: number; parameters: unknown }
  /** An account of the profile in detail (Conciliador, side panel): criterion, bridge, settlement, text of the criterion. */
  | { type: 'account'; requestId: number; index: number }
  /** An account of the chart of accounts in detail (Plano de contas, side panel): path, children, CVD, occurrences. */
  | { type: 'chartAccount'; requestId: number; index: number };

export type WorkerEvent =
  | {
      type: 'progress';
      stage: Stage;
      fileIndex?: number;
      done: number;
      total: number;
      unit: 'bytes' | 'rows' | 'steps';
      /** Rows read so far in the current file (rows stage). */
      rows?: number;
      message: string;
    }
  | { type: 'reconciliation'; data: ModuleReconciliation }
  | { type: 'ready'; summary: ModuleSummary; checks: CheckResult[] }
  | { type: 'panel'; requestId: number; data: PanelData }
  | { type: 'settings'; requestId: number; settings: PanelSettings }
  /** unknown = justifications whose document (of that kind) is not in the current log (kept, not discarded). */
  | { type: 'justificationsSet'; requestId: number; count: number; unknown: number }
  | { type: 'justificationImport'; requestId: number; preview: JustificationImportPreview }
  /** `documents`: CT2, the document block of each row (null for a batch or a day), to open its side panel. */
  | { type: 'page'; requestId: number; table: AnyTableId; columns: ColumnSpec[]; rows: Cell[][]; offset: number; total: number; documents?: (number | null)[]; totals?: TableTotals }
  | { type: 'segmentPanel'; requestId: number; data: Ct2PanelData }
  | { type: 'overview'; requestId: number; data: Ct2Overview }
  | { type: 'tests'; requestId: number; data: Ct2TestsData }
  | { type: 'fields'; requestId: number; data: TableFields }
  | { type: 'document'; requestId: number; data: Ct2DocumentDetail }
  | { type: 'logDocument'; requestId: number; data: LogDocumentDetail }
  | { type: 'account'; requestId: number; data: ReconciliationAccountDetail }
  | { type: 'chartAccount'; requestId: number; data: ChartAccountDetail }
  | { type: 'exported'; requestId: number; blob: Blob; fileName: string }
  /** The analysis reapplied: the new summary and checks (also inside the reconciliation). */
  | { type: 'analyzed'; requestId: number; summary: ModuleSummary; checks: CheckResult[]; reconciliation: ModuleReconciliation }
  /** One entry per file probed: its sheets, or null when it could not be read. */
  | { type: 'probe'; requestId: number; files: (SheetSample[] | null)[] }
  /** Failing blocking checks: the export needs the user's explicit confirmation. */
  | { type: 'exportBlocked'; requestId: number; failures: CheckResult[] }
  | { type: 'error'; stage: Stage; message: string; detail?: string; requestId?: number };
