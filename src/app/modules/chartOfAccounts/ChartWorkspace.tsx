/**
 * Workspace of the Plano de contas after the analysis (docs/REGRAS_PLANO_DE_CONTAS.md, section 7), with the views of
 * the platform as the CT2 and the Conciliador (flow revision of 25/11/2026): Leitura (the reading and its validations),
 * Visão geral (key figures, accounts by level and by SPED nature, largest groups) and Análise (the validations as the
 * Teste filter over the tables Plano de contas, Vínculos CVD and Ocorrências), and the side panel of an account. The
 * workbook is downloaded from the Leitura and the Visão geral by a button, whenever the user wants; no parameters and
 * no Exportação view (a conversion and formatting of the file).
 * A blocking error leaves the button out. Nothing of the analysis is kept on this computer.
 */
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatBytes, formatInteger } from '../../../shared/format';
import {
  CHART_CODE_FINDINGS,
  CHART_CVD_USE_LABELS,
  CHART_TABLES,
  isChartReconciliation,
  isChartSummary,
  type ChartCode,
  type ChartSummary,
  type ChartTableFilter,
  type ChartTableId,
} from '../../../shared/modules/chartOfAccounts';
import { downloadBlob } from '../../download';
import type { WorkerClient } from '../../workerClient';
import { AnalysisLayout, TestFilter, TestNote } from '../../../components/AnalysisLayout';
import { TablesView, type TableRequest } from '../../views/TablesView';
import type { WorkspaceProps } from '../workspace';
import { ChartAccountDialog } from './ChartAccountPanel';
import { chartAnalysisTests } from './analysisTests';
import { ChartPanelView } from './ChartPanelView';
import { ChartReadingView } from './ChartReadingView';
import styles from './ChartScreens.module.css';

type Download = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; fileName: string; size: number } | { kind: 'error'; message: string };

const nowText = () => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }).format(Date.now()).replace(', ', ' ');

/** The card with the button that downloads the workbook (generated again at each click, in well under a second). */
function WorkbookCard({ client, analysisId }: { client: WorkerClient; analysisId: number }) {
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
            <p className={ui.sub}>Pronta para baixar: uma linha por conta, com a hierarquia agrupada por nível. Gerada neste computador.</p>
          )}
        </div>
        <button type="button" className={cx(ui.btn, ui.primary)} onClick={() => void run()} disabled={download.kind === 'running'}>
          {download.kind === 'running' ? <span className={ui.spinner} /> : <Icon name="download" size={16} />}
          {download.kind === 'running' ? 'Gerando…' : download.kind === 'done' ? 'Baixar novamente' : 'Baixar planilha'}
        </button>
      </div>
    </section>
  );
}

/** Text of each part of a table filter, for its chip. */
function filterParts(f: ChartTableFilter, summary: ChartSummary | null, underLabel: string | null): { key: keyof ChartTableFilter; label: string }[] {
  const parts: { key: keyof ChartTableFilter; label: string }[] = [];
  if (f.level !== undefined) parts.push({ key: 'level', label: `nível ${f.level}` });
  if (f.noLevel) parts.push({ key: 'noLevel', label: 'sem nível' });
  if (f.kind) parts.push({ key: 'kind', label: { synthetic: 'sintéticas', analytic: 'analíticas', other: 'tipo fora do domínio' }[f.kind] });
  if (f.sped !== undefined) parts.push({ key: 'sped', label: summary?.sped.find((s) => s.code === f.sped)?.label ?? `natureza SPED ${f.sped || '(vazio)'}` });
  if (f.blocked !== undefined) parts.push({ key: 'blocked', label: f.blocked ? 'bloqueadas' : 'ativas' });
  if (f.linked !== undefined) parts.push({ key: 'linked', label: f.linked ? 'com conta referencial' : 'sem conta referencial' });
  if (f.under !== undefined) parts.push({ key: 'under', label: `estrutura da conta ${underLabel ?? ''}`.trim() });
  if (f.code) parts.push({ key: 'code', label: `${f.code} · ${CHART_CODE_FINDINGS[f.code]}` });
  if (f.severity) parts.push({ key: 'severity', label: f.severity === 'error' ? 'erros' : 'alertas' });
  if (f.cvdUse) parts.push({ key: 'cvdUse', label: CHART_CVD_USE_LABELS[f.cvdUse] });
  return parts;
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
      // The code chosen in the Teste filter is shown by the filter itself; the chips name the rest.
      const selectedKey = request.table === 'chartIssues' && own.code ? own.code : null;
      const parts = filterParts(own, summary, underLabel).filter((p) => !(selectedKey && p.key === 'code'));
      const tests = chartAnalysisTests(reconciliation);
      const select = (key: string | null) =>
        setRequest((before) => ({
          table: 'chartIssues',
          filter: { ...(key !== null && { chart: { code: key as ChartCode } }), ...(before.filter.search && { search: before.filter.search }) },
        }));
      const drop = (key: keyof ChartTableFilter) => {
        const next = { ...own };
        delete next[key];
        setRequest({ ...request, filter: { ...request.filter, chart: next } });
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
          <TablesView
            fill
            client={client}
            scope={0}
            request={request}
            onRequest={(r) => setRequest(r.table !== request.table ? { ...r, filter: r.filter.search ? { search: r.filter.search } : {} } : r)}
            tabs={CHART_TABLES}
            originFilters={false}
            summary={parts.length > 0 ? `filtrado por ${parts.map((p) => p.label).join(', ')}` : null}
            emptyHint="Mude a busca, o teste ou tire um dos filtros."
            onRowClick={(_row, record) => record !== null && setOpened(record)}
            lead={<TestFilter tests={tests} selected={selectedKey} onSelect={select} />}
            note={<TestNote test={tests.find((t) => t.key === selectedKey) ?? null} onClear={() => select(null)} />}
            toolbar={parts.map((p) => (
              <span key={p.key} className={styles.chip}>
                <Icon name="filter" size={13} />
                {p.label}
                <button type="button" aria-label={`Remover o filtro ${p.label}`} onClick={() => drop(p.key)}>
                  <Icon name="x" size={13} strokeWidth={2.4} />
                </button>
              </span>
            ))}
          />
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
