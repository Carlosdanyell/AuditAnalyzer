/**
 * Workspace of the Plano de contas after the analysis (docs/REGRAS_PLANO_DE_CONTAS.md, section 7): one screen, the
 * Resumo, with the button that downloads the workbook whenever the user wants. No parameters and no Exportação view:
 * the workbook is a conversion and formatting of the file. A blocking error leaves the button out, with the account and
 * the line of each error. Nothing of the analysis is kept on this computer: "Nova análise" ends the worker and with it
 * the data read; the workbook is generated again at each download (well under a second).
 */
import { useEffect, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatBytes } from '../../../shared/format';
import { isChartReconciliation, isChartSummary } from '../../../shared/modules/chartOfAccounts';
import { downloadBlob } from '../../download';
import type { WorkspaceProps } from '../workspace';
import { ChartSummaryView } from './ChartSummaryView';
import styles from './ChartScreens.module.css';

type Download = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; fileName: string; size: number } | { kind: 'error'; message: string };

const nowText = () => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }).format(Date.now()).replace(', ', ' ');

export function ChartWorkspace({ viewClassName, client, module, view, reconciliation: anyReconciliation, summary: anySummary, analysisId }: WorkspaceProps) {
  const [download, setDownload] = useState<Download>({ kind: 'idle' });

  // A new analysis starts without a download.
  useEffect(() => setDownload({ kind: 'idle' }), [analysisId]);

  if (!isChartReconciliation(anyReconciliation)) return null;
  const reconciliation = anyReconciliation;
  const summary = anySummary && isChartSummary(anySummary) ? anySummary : null;
  const blocking = reconciliation.checks.some((c) => c.severity === 'error' && !c.passed);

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

  const card =
    blocking || !summary ? null : (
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

  return (
    <div className={viewClassName} key={view}>
      <ChartSummaryView data={reconciliation} summary={summary} preview={module.preview} workbook={card} />
    </div>
  );
}
