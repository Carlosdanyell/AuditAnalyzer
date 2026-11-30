/**
 * Plano de contas in the worker (docs/REGRAS_PLANO_DE_CONTAS.md): the ingestion reads, validates and transforms the CSV
 * (ingest.ts); the session keeps only the rows of the workbook and exports it. A blocking validation that failed stops
 * the export with no way to confirm it (section 4.1: the workbook is not generated), unlike the invariants of the other
 * modules. No parameters: the workbook is a conversion and formatting of the file.
 */
import { readChartConfig } from '../../../config/chartOfAccountsSchema';
import { assertExportableDates, blockingFailures } from '../../export/common/guards';
import type { ModuleSession, WorkerModule } from '../types';
import { ingestChart, type ChartIngested } from './ingest';
import { buildChartWorkbook } from './workbook';

export const chartOfAccountsWorker: WorkerModule = {
  configure(input) {
    const read = readChartConfig(input);
    if (!read.ok) throw new Error(read.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
    const config = read.config;
    return async (inputs, post, options) => {
      const state = await ingestChart(inputs, config, post, options);
      const session: ModuleSession & { readonly state: ChartIngested } = {
        state,
        // The common options of the export (scope, language, confirmation) do not apply: one workbook, in Portuguese.
        async export(_options, onProgress) {
          const failures = blockingFailures(state.reconciliation.checks);
          if (failures.length > 0 || !state.rows) return { blocked: failures };
          const out = await buildChartWorkbook(state.rows, { sourceName: state.sourceName }, onProgress);
          assertExportableDates(out.minDateSerial, 'Plano de contas');
          return { blob: out.blob, fileName: out.fileName };
        },
      };
      return { reconciliation: state.reconciliation, summary: state.summary, checks: state.reconciliation.checks, session };
    };
  },
};
