/**
 * What the worker keeps after an ingestion: the analyses of each scope and what the panel and the tables
 * need to answer queries. Lives only in the worker's memory for the session (CLAUDE.md, restriction 4).
 */
import type { AnalyzerConfig } from '../config/schema';
import { INVALID_TIME, dayOfSeconds, parseDate } from '../shared/dates';
import type {
  CheckResult,
  ExportOptions,
  ImportedJustification,
  Justification,
  JustificationImportPreview,
  PanelData,
  PanelSettings,
  Period,
  Sort,
  TableFilter,
  TableId,
} from '../shared/protocol';
import { justificationKey, parseJsonImport } from '../shared/justifications';
import { deduceCoverage, readJustificationWorkbook } from './justifications/importWorkbook';
import { applySettings, normalizeSettings, settingsForEngine, settingsFromConfig } from '../shared/settings';
import { configDiff, configHash } from '../shared/configTools';
import { buildPanel, type PanelContext } from './engine/panel';
import { TableQueries } from './engine/tables';
import type { IngestionResult } from './ingest/pipeline';
import { normalizeLabel } from './ingest/parametros';
import { assertExportableDates, blockingFailures } from './export/common/guards';
import { buildPaperwork, type PaperworkOutput } from './export/paperwork';
import { APP_VERSION_LABEL } from '../shared/version';

/** Invariant 9: 01/01/1901 as an Excel serial; no exported date may be earlier (or an empty date written as 0). */

export class Session {
  private readonly tables = new Map<number, TableQueries>();
  private settings: PanelSettings;
  private readonly justifications = new Map<string, Justification>();
  readonly context: PanelContext;
  /** Last cutoff date shown per scope: written to the Rastreabilidade tab of the export (phase 5). */
  readonly usedCutoffs = new Map<number, number>();

  constructor(
    readonly result: IngestionResult,
    private readonly config: AnalyzerConfig,
  ) {
    const files = result.reconciliation.files;
    this.settings = settingsFromConfig(config);
    this.context = {
      sourceNames: files.map((f) => f.name),
      requestedIntervals: files.map((f) => {
        const answer = (label: string) =>
          f.parameters.find((p) => p.question !== null && normalizeLabel(p.label) === normalizeLabel(label))?.value ?? '';
        const start = parseDate(answer(config.parameterChecks.startDateQuestion));
        const end = parseDate(answer(config.parameterChecks.endDateQuestion));
        if (start !== INVALID_TIME && end !== INVALID_TIME && start <= end) return { startDay: start, endDay: end };
        if (f.firstEvent !== null && f.lastEvent !== null) {
          return { startDay: dayOfSeconds(f.firstEvent), endDay: dayOfSeconds(f.lastEvent) };
        }
        return null;
      }),
      justifications: this.justifications,
      justificationsLoaded: false,
      ...settingsForEngine(this.settings),
    };
  }

  /** Replaces or upserts justifications (kept even when the document is not in the current log). */
  setJustifications(items: Justification[], replace: boolean): { count: number; unknown: number } {
    if (replace) this.justifications.clear();
    for (const j of items) this.justifications.set(justificationKey(j.kind, j.documentKey), j);
    this.context.justificationsLoaded = [...this.justifications.values()].some((j) => j.text.trim() !== '');
    this.tables.clear();
    const known = this.knownDocuments();
    const unknown = [...this.justifications.values()].filter((j) => !known[j.kind].has(j.documentKey)).length;
    return { count: this.justifications.size, unknown };
  }

  /** Documents of the consolidated scope with a deletion / an effective change. */
  private knownDocuments() {
    const scope = this.result.analyses.at(-1)!;
    const known = { deletion: new Set<string>(), change: new Set<string>() };
    for (const d of scope.documents) {
      if (d.deletedLines > 0) known.deletion.add(d.key);
      if (d.changedLines > 0) known.change.add(d.key);
    }
    return known;
  }

  /** Reads a previous export or a JSON file and deduces the coverage of its justifications. */
  async previewImport(file: Blob & { name?: string }): Promise<JustificationImportPreview> {
    const files = this.result.reconciliation.files;
    const loadedFiles = files.map((f) => ({ name: f.name, firstEvent: f.firstEvent, lastEvent: f.lastEvent }));
    const isJson = (file.name ?? '').toLowerCase().endsWith('.json');
    let items: ImportedJustification[];
    let coverage: JustificationImportPreview['coverage'];
    if (isJson) {
      items = parseJsonImport(await file.text());
      coverage = { method: 'json', files: [], lastEvent: null };
    } else {
      const book = await readJustificationWorkbook(file);
      items = book.items;
      const deduced = deduceCoverage(book, loadedFiles);
      // Exported by the tool: each justification brings its coverage; the deduced one is for new texts.
      coverage = items.some((i) => i.coverage) ? { ...deduced, method: 'ferramenta' } : deduced;
    }
    const known = this.knownDocuments();
    const unknownKeys = items.filter((i) => !known[i.kind].has(i.documentKey)).length;
    return { items, coverage, loadedFiles, unknownKeys };
  }

  /** Applies new presets and holidays to the session; returns them normalized. */
  updateSettings(input: PanelSettings): PanelSettings {
    this.settings = normalizeSettings(input);
    Object.assign(this.context, settingsForEngine(this.settings));
    return this.settings;
  }

  private scope(index: number) {
    const scope = this.result.analyses[index];
    if (!scope) throw new RangeError(`Escopo inexistente: ${index}.`);
    return scope;
  }

  panel(scopeIndex: number, period: Period | null, cutoffDay: number | null): PanelData {
    const last = this.result.analyses.length - 1;
    // A file scope can point to the consolidated one, which identifies records inserted in another loaded file.
    const consolidated = last > 0 && scopeIndex !== last ? { index: last, scope: this.result.analyses[last]! } : undefined;
    const data = buildPanel(this.scope(scopeIndex), scopeIndex, { period, cutoffDay }, this.context, consolidated);
    this.usedCutoffs.set(scopeIndex, data.cutoffDay);
    return { ...data, settings: this.settings };
  }

  private queries(scopeIndex: number): TableQueries {
    let queries = this.tables.get(scopeIndex);
    if (!queries) {
      queries = new TableQueries(this.scope(scopeIndex), this.context.sourceNames, (kind, key) =>
        this.justifications.get(justificationKey(kind, key)),
      );
      this.tables.set(scopeIndex, queries);
    }
    return queries;
  }

  page(scopeIndex: number, table: TableId, filter: TableFilter | undefined, sort: Sort | undefined, offset: number, limit: number) {
    return this.queries(scopeIndex).page(table, filter, sort, Math.max(0, offset), Math.min(Math.max(0, limit), 2000));
  }

  /** The columns of a table for the advanced filter and the distinct values of one of them. */
  fields(scopeIndex: number, table: TableId, column?: string) {
    return this.queries(scopeIndex).fields(table, column);
  }

  /** A document of a scope in detail (side panel of the Análise). */
  document(scopeIndex: number, index: number) {
    return this.queries(scopeIndex).document(index);
  }

  /**
   * Builds the workpaper of a scope (docs/ARQUITETURA.md, section 5). Failing blocking checks stop the export
   * unless the user confirmed; the confirmation is then written to the Resumo banner and the Rastreabilidade tab.
   */
  async export(
    options: ExportOptions,
    onProgress: (done: number, total: number) => void = () => {},
  ): Promise<PaperworkOutput | { blocked: CheckResult[] }> {
    const failures = blockingFailures(this.result.reconciliation.checks);
    if (failures.length > 0 && !options.confirmFailures) return { blocked: failures };
    this.scope(options.scope);
    // The configuration of the analysis with the presets and holidays changed during the session.
    const config = applySettings(this.config, this.settings);
    const out = await buildPaperwork(
      {
        result: this.result,
        config,
        scopeIndex: options.scope,
        context: this.context,
        cutoffDay: this.usedCutoffs.get(options.scope) ?? null,
        language: options.language,
        generatedAt: options.generatedAt,
        appVersion: APP_VERSION_LABEL,
        configHash: await configHash(config),
        configDifferences: configDiff(config),
        confirmedFailures: failures,
      },
      onProgress,
    );
    assertExportableDates(out.minDateSerial, 'Invariante 9');
    return out;
  }
}
