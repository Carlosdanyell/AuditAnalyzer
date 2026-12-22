/**
 * "Exportar seleção" (22/12/2026): an Excel file with only the rows of the table on screen, under its filters and sort
 * (worker: selection.ts). A blocking check that failed asks for the confirmation, which goes into the file.
 */
import { useEffect, useState } from 'react';
import { useConfirm } from '../../../components/ConfirmDialog';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatInteger } from '../../../shared/format';
import type { CheckResult, ExportSelection } from '../../../shared/protocol';
import { CT2_MAX_EXPORT_ROWS } from '../../../shared/modules/ct2Integrity';
import { downloadBlob } from '../../download';
import { nowText } from '../../views/ExportView';
import type { WorkerClient } from '../../workerClient';

interface Props {
  client: WorkerClient;
  selection: ExportSelection;
  /** Rows of the table; null while it loads. */
  total: number | null;
  /** Blocking checks that failed in this analysis. */
  failures: readonly CheckResult[];
}

export function Ct2ExportSelection({ client, selection, total, failures }: Props) {
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const { ask, dialog } = useConfirm();
  // The message is about the selection it was given for.
  const key = JSON.stringify(selection);
  useEffect(() => setStatus(null), [key]);
  const tooLarge = total !== null && total > CT2_MAX_EXPORT_ROWS;

  async function run() {
    if (failures.length > 0) {
      const yes = await ask({
        title: 'Exportar com verificação que falhou?',
        text: `Falhou nesta análise: ${failures.map((f) => f.label).join('; ')}. A confirmação fica registrada no arquivo.`,
        confirm: 'Exportar mesmo assim',
      });
      if (!yes) return;
    }
    setRunning(true);
    setStatus(null);
    try {
      const answer = await client.query({ type: 'export', options: { scope: 0, language: 'pt', confirmFailures: failures.length > 0, generatedAt: nowText(), selection } });
      if (answer.type === 'exportBlocked') setStatus({ error: true, text: `Exportação bloqueada: ${answer.failures.map((f) => f.label).join('; ')}.` });
      else {
        downloadBlob(answer.blob, answer.fileName);
        setStatus({ error: false, text: `Baixado: ${answer.fileName}` });
      }
    } catch (e) {
      setStatus({ error: true, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      {status && (
        <span className={status.error ? ui.error : ui.muted} role={status.error ? 'alert' : 'status'}>
          {status.text}
        </span>
      )}
      <button
        type="button"
        className={cx(ui.btn, ui.secondary, ui.sm)}
        disabled={running || !total || tooLarge}
        title={tooLarge ? `Até ${formatInteger(CT2_MAX_EXPORT_ROWS)} linhas por arquivo: filtre mais a tabela` : 'Baixa um Excel só com as linhas desta tabela, com os filtros e a ordem da tela'}
        onClick={() => void run()}
      >
        {running ? <span className={ui.spinner} /> : <Icon name="download" size={15} />}
        {running ? 'Gerando…' : 'Exportar seleção'}
      </button>
      {dialog}
    </>
  );
}
