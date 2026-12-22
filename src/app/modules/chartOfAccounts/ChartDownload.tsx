/**
 * The button that generates and downloads the workbook of the Plano de contas, at the top of every view (21/12/2026):
 * nothing to choose, so no Exportação view. Generated again at each click, in well under a second. Absent with a blocking
 * error, which is explained on the Resultado.
 */
import { useEffect, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatBytes } from '../../../shared/format';
import { isChartSummary } from '../../../shared/modules/chartOfAccounts';
import { downloadBlob } from '../../download';
import type { TopActionProps } from '../../moduleViews';
import styles from './ChartScreens.module.css';

type Download = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; fileName: string; size: number } | { kind: 'error'; message: string };

const nowText = () => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }).format(Date.now()).replace(', ', ' ');

export function ChartDownload({ client, reconciliation, summary, analysisId }: TopActionProps) {
  const [download, setDownload] = useState<Download>({ kind: 'idle' });
  useEffect(() => setDownload({ kind: 'idle' }), [analysisId]);
  if (!summary || !isChartSummary(summary) || reconciliation.checks.some((c) => c.severity === 'error' && !c.passed)) return null;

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
    <>
      <span className={cx(styles.downloadStatus, download.kind === 'error' && styles.downloadError)} role="status">
        {download.kind === 'done' && `Baixada: ${download.fileName} (${formatBytes(download.size)})`}
        {download.kind === 'error' && `Não foi possível gerar a planilha: ${download.message}`}
      </span>
      <button
        type="button"
        className={cx(ui.btn, ui.primary)}
        onClick={() => void run()}
        disabled={download.kind === 'running'}
        title="Doc-01-Plano de Contas: o plano com a hierarquia agrupada por nível e a aba Integridade"
      >
        {download.kind === 'running' ? <span className={ui.spinner} /> : <Icon name="download" size={16} />}
        {download.kind === 'running' ? 'Gerando…' : 'Baixar planilha'}
      </button>
    </>
  );
}
