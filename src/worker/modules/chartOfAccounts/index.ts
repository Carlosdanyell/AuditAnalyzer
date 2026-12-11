/**
 * Plano de contas in the worker (docs/REGRAS_PLANO_DE_CONTAS.md): the ingestion reads, validates and transforms the CSV
 * (ingest.ts); the session keeps the rows of the workbook, serves the tables (tables.ts) and the side panel of an account
 * (detail.ts) and exports the workbook. A blocking validation that failed stops
 * the export with no way to confirm it (section 4.1: the workbook is not generated), unlike the invariants of the other
 * modules. No parameters: the workbook is a conversion and formatting of the file.
 */
import { readChartConfig } from '../../../config/chartOfAccountsSchema';
import { configHash } from '../../../shared/configTools';
import { APP_VERSION_LABEL } from '../../../shared/version';
import { assertExportableDates, blockingFailures } from '../../export/common/guards';
import type { ModuleSession, WorkerModule } from '../types';
import type { ChartTableId } from '../../../shared/modules/chartOfAccounts';
import { chartAccountDetail } from './detail';
import { ingestChart, type ChartIngested } from './ingest';
import { ChartTables } from './tables';
import { buildChartWorkbook } from './workbook';

export const chartOfAccountsWorker: WorkerModule = {
  configure(input) {
    const read = readChartConfig(input);
    if (!read.ok) throw new Error(read.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
    const config = read.config;
    return async (inputs, post, options) => {
      const state = await ingestChart(inputs, config, post, options);
      let tables: ChartTables | null = null;
      let lineToRecord: Map<number, number> | null = null;
      const session: ModuleSession & { readonly state: ChartIngested } = {
        state,
        page(_scope, table, filter, sort, offset, limit) {
          tables ??= new ChartTables(state);
          return tables.page(table as ChartTableId, filter, sort, offset, limit);
        },
        fields(table, column) {
          tables ??= new ChartTables(state);
          return tables.fields(table as ChartTableId, column);
        },
        chartAccount(index) {
          lineToRecord ??= new Map(state.lines.map((line, i) => [line, i]));
          return chartAccountDetail(state, index, lineToRecord);
        },
        // The common options of the export (scope, language, confirmation) do not apply: one workbook, in Portuguese; the
        // time of the export goes to the Integridade tab.
        async export(options, onProgress) {
          const failures = blockingFailures(state.reconciliation.checks);
          if (failures.length > 0 || !state.exportable) return { blocked: failures };
          const integrity = {
            reconciliation: state.reconciliation,
            summary: state.summary,
            appVersion: APP_VERSION_LABEL,
            generatedAt: options.generatedAt,
            configHash: await configHash(config),
          };
          const out = await buildChartWorkbook(state.rows, { sourceName: state.sourceName, integrity }, onProgress);
          assertExportableDates(out.minDateSerial, 'Plano de contas');
          return { blob: out.blob, fileName: out.fileName };
        },
      };
      return { reconciliation: state.reconciliation, summary: state.summary, checks: state.reconciliation.checks, session };
    };
  },
};
