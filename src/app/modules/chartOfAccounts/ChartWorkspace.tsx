/**
 * Workspace of the Plano de contas after the analysis (docs/REGRAS_PLANO_DE_CONTAS.md, section 7): a conversion of one
 * file, so two views (21/12/2026) — Resultado (the validation, then the totals) and Contas (the filters of the accounts
 * and the validations over the tables, with the side panel of an account). The workbook is downloaded by the button at
 * the top of every view (ChartDownload), absent with a blocking error. Nothing of the analysis is kept on this computer.
 */
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import {
  CHART_ACCOUNT_FILTERS,
  CHART_TABLES,
  isChartReconciliation,
  isChartSummary,
  type ChartCode,
  type ChartTableFilter,
  type ChartTableId,
} from '../../../shared/modules/chartOfAccounts';
import { AnalysisLayout, TestFilter, TestNote } from '../../../components/AnalysisLayout';
import { TablesView, type TableRequest } from '../../views/TablesView';
import { useAdvancedFilters } from '../../useAdvancedFilters';
import type { WorkspaceProps } from '../workspace';
import { ChartAccountDialog } from './ChartAccountPanel';
import { ChartFilterBar } from './ChartFilterBar';
import { chartAnalysisTests } from './analysisTests';
import { ChartPanelView } from './ChartPanelView';
import { ChartReadingView } from './ChartReadingView';

export function ChartWorkspace({
  viewClassName,
  client,
  module,
  view,
  onView,
  reconciliation: anyReconciliation,
  summary: anySummary,
  analysisId,
}: WorkspaceProps) {
  const [request, setRequest] = useState<TableRequest>({ table: 'chartAccounts', filter: {} });
  const [underLabel, setUnderLabel] = useState<string | null>(null);
  const [opened, setOpened] = useState<number | null>(null);
  /** The advanced filter of each table (11/12/2026). */
  const advanced = useAdvancedFilters<ChartTableId>(analysisId, tableLabel);

  // A new analysis starts the tables and the side panel over.
  useEffect(() => {
    setRequest({ table: 'chartAccounts', filter: {} });
    setOpened(null);
  }, [analysisId]);

  const summary = anySummary && isChartSummary(anySummary) ? anySummary : null;

  const openTable = useCallback(
    (table: ChartTableId, chart: ChartTableFilter, label?: string) => {
      setOpened(null);
      if (chart.under !== undefined) setUnderLabel(label ?? summary?.groups.find((g) => g.index === chart.under)?.account ?? null);
      setRequest({ table, filter: { chart } });
      onView('analysis');
    },
    [onView, summary],
  );

  if (!isChartReconciliation(anyReconciliation)) return null;
  const reconciliation = anyReconciliation;
  const blocking = reconciliation.checks.some((c) => c.severity === 'error' && !c.passed);

  return (
    <>
      <div className={viewClassName} key={view}>
        {content()}
      </div>
      {opened !== null && (
        <ChartAccountDialog
          client={client}
          index={opened}
          onClose={() => setOpened(null)}
          onTree={(index, account) => openTable('chartAccounts', { under: index }, account)}
        />
      )}
    </>
  );

  function content() {
    if (view === 'analysis') {
      const own = request.filter.chart ?? {};
      // The code chosen in the Teste filter is shown by the filter itself; the bar names the filters of the accounts.
      const selectedKey = request.table === 'chartIssues' && own.code ? own.code : null;
      const tests = chartAnalysisTests(reconciliation);
      const accountFilter = accountPart(own);
      const select = (key: string | null) =>
        setRequest((before) => ({
          table: 'chartIssues',
          filter: {
            chart: { ...accountPart(before.filter.chart ?? {}), ...(key !== null && { code: key as ChartCode }) },
            ...(before.filter.search && { search: before.filter.search }),
          },
        }));
      const table = request.table as ChartTableId;
      const ownAdvanced = advanced.of(table);
      const shown: TableRequest = ownAdvanced ? { ...request, filter: { ...request.filter, advanced: ownAdvanced } } : request;
      const tableOnly: ChartTableFilter = {
        ...(own.code !== undefined && { code: own.code }),
        ...(own.severity !== undefined && { severity: own.severity }),
        ...(own.cvdUse !== undefined && { cvdUse: own.cvdUse }),
      };
      return (
        <AnalysisLayout
          top={
            blocking ? (
              <p className={cx(ui.alert, ui.error)}>
                <Icon name="xCircle" />
                <span>Há erro bloqueante: a planilha não é gerada. Escolha o erro no filtro Teste para ver a conta e a linha de cada ocorrência.</span>
              </p>
            ) : null
          }
        >
          <ChartFilterBar
            filter={accountFilter}
            onChange={(next) => setRequest({ ...request, filter: { ...request.filter, chart: { ...next, ...tableOnly } } })}
            summary={summary}
            underLabel={underLabel}
            lead={
              <>
                <TestFilter tests={tests} selected={selectedKey} onSelect={select} />
                {advanced.button(table)}
              </>
            }
            otherFilter={selectedKey !== null || ownAdvanced !== undefined}
            search={{
              value: request.filter.search ?? '',
              onSearch: (text) =>
                setRequest((before) => {
                  const { search: _drop, ...rest } = before.filter;
                  void _drop;
                  return { ...before, filter: text.trim() ? { ...rest, search: text } : rest };
                }),
            }}
          />
          <TestNote test={tests.find((t) => t.key === selectedKey) ?? null} onClear={() => select(null)} />
          <TablesView
            fill
            client={client}
            scope={0}
            request={shown}
            // Another table keeps the filters of the accounts and the search; the filters of a table stay with it (its
            // advanced filter lives in the workspace, applied again when the table is opened).
            onRequest={(r) => {
              const { advanced: _drop, ...filter } = r.filter;
              void _drop;
              setRequest(
                r.table !== request.table
                  ? { ...r, filter: { chart: accountPart(request.filter.chart ?? {}), ...(request.filter.search && { search: request.filter.search }) } }
                  : { ...r, filter },
              );
            }}
            summary={ownAdvanced ? 'filtrado por filtro avançado' : null}
            tabs={CHART_TABLES}
            originFilters={false}
            search={false}
            emptyHint="Mude a busca, o teste ou tire um dos filtros."
            onRowClick={(_row, record) => record !== null && setOpened(record)}
          />
          {advanced.panel(client, 0, shown.filter)}
        </AnalysisLayout>
      );
    }
    return (
      <ChartReadingView data={reconciliation} preview={module.preview} onOpenCode={(code) => openTable('chartIssues', { code })}>
        {summary ? <ChartPanelView summary={summary} onOpenTable={(t, f) => openTable(t, f)} onOpenAccount={setOpened} /> : <p className={ui.muted}>Arquivo sem contas a mostrar.</p>}
      </ChartReadingView>
    );
  }
}

const tableLabel = (id: ChartTableId) => CHART_TABLES.find((t) => t.id === id)?.label ?? id;

/** The filters about the account of a row (they apply to every table), without those of one table. */
function accountPart(f: ChartTableFilter): ChartTableFilter {
  const out: ChartTableFilter = {};
  for (const k of CHART_ACCOUNT_FILTERS) if (f[k] !== undefined) (out as Record<string, unknown>)[k] = f[k];
  return out;
}
