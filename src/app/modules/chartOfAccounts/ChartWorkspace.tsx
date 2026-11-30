/**
 * Workspace of the Plano de contas after the analysis (docs/REGRAS_PLANO_DE_CONTAS.md, section 7): import the CSV and
 * the workbook is ready. When nothing blocks, the workbook is generated and downloaded as soon as the analysis is on
 * screen (once per analysis), with a button on the Resumo to download it again; nothing to configure. A blocking
 * error leaves the workbook out, with the account and the line of each error. The Exportação keeps the optional
 * period MM.AAAA, which names the sheet and the file. Nothing of the analysis is kept on this computer: "Nova análise"
 * ends the worker and with it the data read.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatBytes, formatInteger } from '../../../shared/format';
import { isChartPeriod, isChartReconciliation, isChartSummary } from '../../../shared/modules/chartOfAccounts';
import { downloadBlob } from '../../download';
import { ExportView, type ExportContent } from '../../views/ExportView';
import type { WorkerClient } from '../../workerClient';
import type { WorkspaceProps } from '../workspace';
import { ChartSummaryView } from './ChartSummaryView';
import styles from './ChartScreens.module.css';

/** What the Exportação says about the workbook of the plan (section 6). */
export function chartExportContent(period: string | null): ExportContent {
  const suffix = period ? ` ${period}` : '';
  return {
    intro:
      'A planilha já foi gerada e baixada ao fim da leitura. Aqui ela pode ser gerada de novo com o período (opcional) no nome da aba e do arquivo: uma linha por conta, na ordem do arquivo, com as contas sintéticas destacadas e a estrutura agrupada por nível.',
    facts: (
      <>
        <li>
          <Icon name="calendar" size={16} />
          <span>
            <strong>Período:</strong> opcional (o CSV não traz data-base). Informado, entra no nome da aba e do arquivo.
          </span>
        </li>
        <li>
          <Icon name="layers" size={16} />
          <span>
            <strong>Estrutura de tópicos:</strong> os botões +/- ficam na linha da conta sintética, acima do grupo; recolha pelos números de nível à
            esquerda.
          </span>
        </li>
      </>
    ),
    sheets: [
      [`Doc-01-Plano de Contas${suffix}`, 'conta, descrição com recuo por nível, nível, tipo, natureza, conta superior, código reduzido, natureza SPED e situação', 'table'],
      ['Datas e controles', 'bloqueio início e fim, dígito, centro de custo, item e classe de valor (Sim/Não), início da existência', 'calendar'],
      ['Plano referencial (ECD)', 'conta referencial, conta referencial superior e código do plano, do vínculo CVD', 'flag'],
    ],
    tabs: [`Doc-01-Plano de Contas${suffix}`],
  };
}

type Delivery =
  | { kind: 'running' }
  | { kind: 'done'; blob: Blob; fileName: string }
  | { kind: 'error'; message: string }
  | { kind: 'blocked' };

const nowText = () => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }).format(Date.now()).replace(', ', ' ');

/** Generates the workbook without a period (the worker refuses it while a blocking error is there). */
async function generate(client: WorkerClient): Promise<Delivery> {
  try {
    const answer = await client.query({ type: 'export', options: { scope: 0, language: 'pt', confirmFailures: false, generatedAt: nowText(), chart: { period: null } } });
    if (answer.type === 'exportBlocked') return { kind: 'blocked' };
    return { kind: 'done', blob: answer.blob, fileName: answer.fileName };
  } catch (e) {
    return { kind: 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

function WorkbookCard({ delivery, onDownload, onRetry }: { delivery: Delivery; onDownload: () => void; onRetry: () => void }) {
  if (delivery.kind === 'blocked') return null;
  if (delivery.kind === 'running') {
    return (
      <p className={cx(ui.alert, ui.info)} role="status">
        <span className={ui.spinner} />
        <span>Gerando a planilha…</span>
      </p>
    );
  }
  if (delivery.kind === 'error') {
    return (
      <div className={cx(ui.alert, ui.error, styles.next)} role="alert">
        <Icon name="xCircle" />
        <span>Não foi possível gerar a planilha: {delivery.message}</span>
        <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} onClick={onRetry}>
          Tentar de novo
        </button>
      </div>
    );
  }
  return (
    <div className={cx(ui.alert, ui.ok, styles.next)} role="status">
      <Icon name="checkCircle" />
      <span>
        Planilha pronta e baixada: <strong>{delivery.fileName}</strong> ({formatBytes(delivery.blob.size)}). Se o navegador perguntar onde salvar, escolha a
        pasta.
      </span>
      <button type="button" className={cx(ui.btn, ui.primary, ui.sm)} onClick={onDownload}>
        <Icon name="download" size={15} />
        Baixar novamente
      </button>
    </div>
  );
}

export function ChartWorkspace({ viewClassName, client, module, view, reconciliation: anyReconciliation, summary: anySummary, analysisId }: WorkspaceProps) {
  const [period, setPeriod] = useState('');
  const [delivery, setDelivery] = useState<Delivery>({ kind: 'running' });
  /** The analysis whose workbook was already generated (once per analysis, also under StrictMode). */
  const delivered = useRef<number | null>(null);

  const reconciliation = isChartReconciliation(anyReconciliation) ? anyReconciliation : null;
  const summary = anySummary && isChartSummary(anySummary) ? anySummary : null;
  const blocking = reconciliation ? reconciliation.checks.filter((c) => c.severity === 'error' && !c.passed) : [];
  const ready = reconciliation !== null && summary !== null && blocking.length === 0;

  const run = useCallback(
    (download: boolean) => {
      setDelivery({ kind: 'running' });
      void generate(client).then((d) => {
        setDelivery(d);
        if (download && d.kind === 'done') downloadBlob(d.blob, d.fileName);
      });
    },
    [client],
  );

  // A new analysis: no period, and the workbook generated and downloaded right away when nothing blocks.
  useEffect(() => {
    setPeriod('');
    if (delivered.current === analysisId) return;
    delivered.current = analysisId;
    if (ready) run(true);
    else setDelivery({ kind: 'blocked' });
    // Only a new analysis triggers the automatic export.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisId]);

  if (!reconciliation) return null;
  const typed = period.trim();
  const periodValid = typed === '' || isChartPeriod(typed);

  return (
    <div className={viewClassName} key={view}>
      {view === 'export' ? (
        <ExportView
          client={client}
          scopes={null}
          scope={0}
          onScopeChange={() => {}}
          failures={[]}
          content={chartExportContent(periodValid && typed !== '' ? typed : null)}
          languageChoice={false}
          unavailable={
            blocking.length > 0
              ? `A planilha não é gerada com erro bloqueante: ${formatInteger(blocking.length)} verificação(ões) falhou(aram) (${blocking.map((c) => c.id).join(', ')}). Corrija o arquivo e carregue-o de novo; a conta e a linha de cada erro estão no Resumo.`
              : !summary
                ? 'Análise sem resumo: não há o que exportar.'
                : !periodValid
                  ? 'Informe o período no formato MM.AAAA (ex.: 11.2026) ou deixe o campo em branco.'
                  : null
          }
          extraOptions={{ chart: { period: typed === '' ? null : typed } }}
          options={
            <label className={ui.field}>
              Período (MM.AAAA, opcional)
              <input
                className={ui.input}
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                placeholder="ex.: 11.2026"
                inputMode="numeric"
                maxLength={7}
                aria-invalid={!periodValid}
                aria-describedby={periodValid ? undefined : 'chart-period-error'}
              />
              {!periodValid && (
                <span id="chart-period-error" className={styles.fieldError}>
                  Use MM.AAAA, com o mês de 01 a 12.
                </span>
              )}
            </label>
          }
        />
      ) : (
        <ChartSummaryView
          data={reconciliation}
          summary={summary}
          preview={module.preview}
          workbook={
            <WorkbookCard delivery={delivery} onDownload={() => delivery.kind === 'done' && downloadBlob(delivery.blob, delivery.fileName)} onRetry={() => run(true)} />
          }
        />
      )}
    </div>
  );
}
