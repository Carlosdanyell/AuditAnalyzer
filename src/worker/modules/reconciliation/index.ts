/**
 * Conciliador in the worker (docs/REGRAS_CONCILIADOR.md, sections 2 and 9). The ingestion (ingest.ts) reads and
 * classifies the files, runs the invariants and the engine of the payroll profile; the session keeps the readings and
 * the analysis in the worker's memory and answers the tables and the side panel of an account. The main thread
 * receives only the reconciliation, the summary (the rows of the desk and the findings) and pages. The export writes the
 * differences of the session (export.ts, section 10).
 */
import { readReconciliationConfig } from '../../../config/reconciliationSchema';
import { configHash } from '../../../shared/configTools';
import type { ReconciliationTableId } from '../../../shared/modules/reconciliation';
import { APP_VERSION_LABEL } from '../../../shared/version';
import { assertExportableDates, blockingFailures } from '../../export/common/guards';
import type { ModuleSession, WorkerModule } from '../types';
import { ingestReconciliation, type ReconciliationIngested } from './ingest';
import { accountDetail } from './panel';
import { ReconciliationTables } from './tables';
import { buildReconciliationExport } from './export';

export const reconciliationWorker: WorkerModule = {
  configure(input) {
    const read = readReconciliationConfig(input);
    if (!read.ok) throw new Error(read.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
    const config = read.config;
    return async (inputs, post, options) => {
      const state = await ingestReconciliation(inputs, config, post, options);
      let tables: ReconciliationTables | null = null;
      const batchLabels = new Map(state.profile.ledger.batchClasses.map((c) => [c.id as string, c.label]));
      const session: ModuleSession & { readonly state: ReconciliationIngested } = {
        state,
        page(_scope, table, filter, sort, offset, limit) {
          tables ??= new ReconciliationTables(
            state.analysis,
            state.payroll.report,
            state.summary,
            state.ledgers.map((l) => l.name),
            batchLabels,
            Object.fromEntries(Object.entries(state.provisions).map(([k, v]) => [k, v.report])),
          );
          return tables.page(table as ReconciliationTableId, filter, sort, offset, limit);
        },
        account(index) {
          return accountDetail(state.analysis, state.profile, index);
        },
        // Blocking checks that failed stop the export unless confirmed; the confirmation goes into the workbook.
        async export(exportOptions, onProgress) {
          const failures = blockingFailures(state.reconciliation.checks);
          if (failures.length > 0 && !exportOptions.confirmFailures) return { blocked: failures };
          const out = await buildReconciliationExport(
            { state, generatedAt: exportOptions.generatedAt, appVersion: APP_VERSION_LABEL, configHash: await configHash(config), confirmedFailures: failures },
            onProgress,
          );
          assertExportableDates(out.minDateSerial, 'Planilha do Conciliador');
          return out;
        },
      };
      return { reconciliation: state.reconciliation, summary: state.summary, checks: state.reconciliation.checks, session };
    };
  },
};
