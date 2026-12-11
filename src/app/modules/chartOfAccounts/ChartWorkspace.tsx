/**
 * Workspace of the Plano de contas after the analysis (docs/REGRAS_PLANO_DE_CONTAS.md, section 7), with the views of
 * the platform as the CT2 and the Conciliador (flow revision of 25/11/2026): Leitura (the reading and its validations),
 * Visão geral (key figures, accounts by level and by SPED nature, largest groups) and Análise (the validations as the
 * Teste filter and the complete filters of the accounts over the tables Plano de contas, Vínculos CVD and Ocorrências),
 * and the side panel of an account. The workbook is downloaded from the Leitura, the Visão geral and the bar of the
 * Análise by a button, whenever the user wants; no parameters and no Exportação view (a conversion and formatting of
 * the file).
 * A blocking error leaves the button out. Nothing of the analysis is kept on this computer.
 */
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatBytes, formatInteger } from '../../../shared/format';
import {
  CHART_ACCOUNT_FILTERS,
  CHART_TABLES,
  isChartReconciliation,
  isChartSummary,
  type ChartCode,
  type ChartTableFilter,
  type ChartTableId,
} from '../../../shared/modules/chartOfAccounts';
import { downloadBlob } from '../../download';
import type { WorkerClient } from '../../workerClient';
import { AnalysisLayout, TestFilter, TestNote } from '../../../components/AnalysisLayout';
import { TablesView, type TableRequest } from '../../views/TablesView';
import { useAdvancedFilters } from '../../useAdvancedFilters';
import type { WorkspaceProps } from '../workspace';
import { ChartAccountDialog } from './ChartAccountPanel';
import { ChartFilterBar } from './ChartFilterBar';
import { chartAnalysisTests } from './analysisTests';
import { ChartPanelView } from './ChartPanelView';
import { ChartReadingView } from './ChartReadingView';
import styles from './ChartScreens.module.css';

type Download = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; fileName: string; size: number } | { kind: 'error'; message: string };

const nowText = () => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }).format(Date.now()).replace(', ', ' ');

/** The download of the workbook (generated again at each click, in well under a second), shared by the card and the button. */
function useWorkbookDownload(client: WorkerClient, analysisId: number) {
  const [download, setDownload] = useState<Download>({ kind: 'idle' });
  useEffect(() => setDownload({ kind: 'idle' }), [analysisId]);
  async function run() {
    setDownload({ kind: 'running' });
    try {
      const answer = await client.query({ type: 'export', options: { scope: 0, language: 'pt', confirmFailures: false, generatedAt: nowText() } });
      if (answer.type === 'exportBlocked') {
        setDownload({ kind: 'error', message: 'há erro bloqueante no arquivo.' });
        return;
      }
      downloadBlob(answer.blob, answer.fileName);
      setDownload({ kind: 'done', fileName: answer.fileName, size: answer.blob.size });
    } catch (e) {
      setDownload({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }
  return { download, run: () => void run() };
}

/** The card with the button that downloads the workbook (Leitura and Visão geral). */
function WorkbookCard({ client, analysisId }: { client: WorkerClient; analysisId: number }) {
  const { download, run } = useWorkbookDownload(client, analysisId);
  return (
    <section className={ui.card} aria-labelledby="chart-download">
      <div className={styles.download}>
        <span className={styles.downloadIcon} aria-hidden="true">
          <Icon name="sheet" size={24} />
        </span>
        <div className={styles.downloadText}>
          <h2 id="chart-download" className={ui.cardTitle}>
            Planilha Doc-01-Plano de Contas
          </h2>
          {download.kind === 'done' ? (
            <p className={ui.sub} role="status">
              Baixada: <strong>{download.fileName}</strong> ({formatBytes(download.size)}). Se o navegador perguntar onde salvar, escolha a pasta.
            </p>
          ) : download.kind === 'error' ? (
            <p className={styles.fieldError} role="alert">
              Não foi possível gerar a planilha: {download.message}
            </p>
          ) : (
            <p className={ui.sub}>Pronta para baixar: o plano com a hierarquia agrupada por nível e a aba Integridade. Gerada neste computador.</p>
          )}
        </div>
        <button type="button" className={cx(ui.btn, ui.primary)} onClick={run} disabled={download.kind === 'running'}>
          {download.kind === 'running' ? <span className={ui.spinner} /> : <Icon name="download" size={16} />}
          {download.kind === 'running' ? 'Gerando…' : download.kind === 'done' ? 'Baixar novamente' : 'Baixar planilha'}
        </button>
      </div>
    </section>
  );
}

/** The compact button of the bar of the Análise; the result goes to its title and to a screen reader. */
function DownloadButton({ client, analysisId }: { client: WorkerClient; analysisId: number }) {
  const { download, run } = useWorkbookDownload(client, analysisId);
  const title =
    download.kind === 'done'
      ? `Baixada: ${download.fileName} (${formatBytes(download.size)})`
      : download.kind === 'error'
        ? `Não foi possível gerar a planilha: ${download.message}`
        : 'Baixar a planilha Doc-01-Plano de Contas (com a aba Integridade)';
  return (
    <>
      <button type="button" className={cx(ui.btn, ui.primary, ui.sm)} onClick={run} disabled={download.kind === 'running'} title={title}>
        {download.kind === 'running' ? <span className={ui.spinner} /> : <Icon name={download.kind === 'done' ? 'check' : 'download'} size={15} />}
        {download.kind === 'running' ? 'Gerando…' : download.kind === 'done' ? 'Baixada' : 'Baixar planilha'}
      </button>
      <span className={ui.srOnly} role="status">
        {download.kind === 'done' || download.kind === 'error' ? title : ''}
      </span>
    </>
  );
}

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
  const card = blocking || !summary ? null : <WorkbookCard client={client} analysisId={analysisId} />;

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
    if (summary && view === 'overview') {
      return (
        <div className={cx(styles.view, ui.stagger)}>
          {card}
          <ChartPanelView summary={summary} onOpenTable={(t, f) => openTable(t, f)} onOpenAccount={setOpened} />
        </div>
      );
    }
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
            tools={blocking || !summary ? null : <DownloadButton client={client} analysisId={analysisId} />}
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
      <>
        <ChartReadingView data={reconciliation} preview={module.preview} workbook={card} />
        {view !== 'reading' && !summary && <p className={ui.muted}>Análise sem resumo.</p>}
        {blocking && (
          <p className={ui.muted}>
            {formatInteger(reconciliation.issues.filter((i) => i.severity === 'error').reduce((s, i) => s + i.count, 0))} ocorrência(s) de erro bloqueante: veja
            a Análise.
          </p>
        )}
      </>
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
