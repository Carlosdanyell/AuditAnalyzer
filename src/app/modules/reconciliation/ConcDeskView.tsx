/**
 * The reconciliation desk of the Conciliador (docs/REGRAS_CONCILIADOR.md, section 9; layout of 23/12/2026, its own flow,
 * not the one of the other tools): on top, the competence, the files of the session (replace, add or remove one and the
 * analysis runs again) and the export of the differences; on the left, the accounts of the session with their status
 * and difference; in the centre, the account open — support × book balance × difference, the reconciling items, what to
 * look into — and under it the rows of that account: the keys compared (divergent ones first), the entries, the support
 * and the findings. One account at a time, as the user reconciles (decision of 11/12/2026). The parts that do not depend
 * on the payroll (the list, the figures, the items, the table) take any profile of support × ledger.
 */
import { useMemo, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { count, formatDay } from '../../../shared/format';
import {
  SUGGESTED_SITUATION_LABELS,
  type ReconciliationAccountRow,
  type ReconciliationReconciliation,
  type ReconciliationSummary,
} from '../../../shared/modules/reconciliation';
import type { CheckResult } from '../../../shared/protocol';
import { downloadBlob } from '../../download';
import { nowText } from '../../views/ExportView';
import type { WorkerClient } from '../../workerClient';
import { SITUATION_TONE } from './ConcAccountPanel';
import { competenceText, money } from './labels';
import styles from './ConcScreens.module.css';

export function BlockingNotice({ blocking }: { blocking: number }) {
  if (blocking === 0) return null;
  return (
    <p className={cx(ui.alert, ui.error, styles.banner)} role="alert">
      <Icon name="xCircle" />
      <span>
        {count(blocking, 'verificação bloqueante falhou', 'verificações bloqueantes falharam')} na leitura: confira os Arquivos antes de usar estes números. A exportação exigirá confirmação explícita.
      </span>
    </p>
  );
}

/** Decision of 11/12/2026: an account of the profile without a ledger in the session is not listed. */
export const inSession = (a: ReconciliationAccountRow) => a.status !== 'notInLedger';

export type AccountFilter = 'all' | 'difference' | 'error';

/** Rank of an account on the list: integration errors, then differences (largest first), then the others; the profile order breaks ties. */
function rank(a: ReconciliationAccountRow): [number, number] {
  if (a.status !== 'analyzed') return [3, 0];
  if (a.situation === 'integrationError') return [0, -Math.abs(a.difference ?? 0)];
  if ((a.difference ?? 0) !== 0) return [1, -Math.abs(a.difference ?? 0)];
  return [2, 0];
}

/** The accounts of the session in the order of the list and the filter chosen (pure, tested). */
export function deskAccounts(summary: ReconciliationSummary, filter: AccountFilter): ReconciliationAccountRow[] {
  return summary.accounts
    .filter(inSession)
    .filter((a) => filter === 'all' || (filter === 'error' ? a.situation === 'integrationError' || a.findings.error > 0 : a.status === 'analyzed' && (a.difference ?? 0) !== 0))
    .map((a) => ({ a, r: rank(a) }))
    .sort((x, y) => x.r[0] - y.r[0] || x.r[1] - y.r[1] || x.a.index - y.a.index)
    .map((x) => x.a);
}

/** The list of accounts on the left of the desk. */
export function AccountList({ summary, selected, onSelect }: { summary: ReconciliationSummary; selected: number | null; onSelect: (index: number) => void }) {
  const [filter, setFilter] = useState<AccountFilter>('all');
  const all = summary.accounts.filter(inSession);
  const counts: Record<AccountFilter, number> = {
    all: all.length,
    difference: deskAccounts(summary, 'difference').length,
    error: deskAccounts(summary, 'error').length,
  };
  const shown = deskAccounts(summary, filter);
  const labels: Record<AccountFilter, string> = { all: 'Todas', difference: 'Com diferença', error: 'Com erro' };
  return (
    <nav className={styles.accountList} aria-label="Contas da conciliação">
      <div className={styles.listFilter} role="group" aria-label="Filtrar as contas">
        {(['all', 'difference', 'error'] as const).map((f) => (
          <button key={f} type="button" className={cx(styles.listChip, filter === f && styles.listChipActive)} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {labels[f]} <span className={styles.mono}>{counts[f]}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className={ui.muted}>Nenhuma conta neste filtro.</p>
      ) : (
        <ul className={styles.accountItems}>
          {shown.map((a) => (
            <li key={a.index}>
              <button type="button" className={cx(styles.accountItem, a.index === selected && styles.accountItemActive)} aria-current={a.index === selected ? 'true' : undefined} onClick={() => onSelect(a.index)}>
                <span className={styles.accountCode}>{a.account}</span>
                <span className={styles.accountName}>{a.name}</span>
                {a.status === 'analyzed' ? (
                  <>
                    {a.situation && <span className={cx(ui.pill, ui[SITUATION_TONE[a.situation]], styles.accountPill)}>{SUGGESTED_SITUATION_LABELS[a.situation]}</span>}
                    <span className={cx(styles.accountDiff, (a.difference ?? 0) !== 0 && styles.accountDiffOn)}>{money(a.difference)}</span>
                  </>
                ) : (
                  <span className={cx(ui.pill, ui.neutral, styles.accountPill)}>Não analisada</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {summary.notLoaded.length > 0 && (
        <p className={ui.note}>
          {summary.notLoaded.length === 1 ? 'Conta do perfil sem razão nesta sessão' : `${summary.notLoaded.length} contas do perfil sem razão nesta sessão`}: {summary.notLoaded.join(', ')}.
        </p>
      )}
    </nav>
  );
}

type ExportStatus = { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; fileName: string } | { kind: 'error'; message: string };

/** Exportar diferenças: a simple Excel of the session; blocking failures need the explicit confirmation, recorded in it. */
export function ExportDifferences({ client, failures }: { client: WorkerClient; failures: readonly CheckResult[] }) {
  const [status, setStatus] = useState<ExportStatus>({ kind: 'idle' });
  const [confirm, setConfirm] = useState(false);
  const blocked = failures.length > 0 && !confirm;
  async function run() {
    setStatus({ kind: 'running' });
    try {
      const answer = await client.query({ type: 'export', options: { scope: 0, language: 'pt', confirmFailures: confirm, generatedAt: nowText() } });
      if (answer.type === 'exportBlocked') {
        setStatus({ kind: 'error', message: `Exportação bloqueada: ${answer.failures.map((f) => f.label).join('; ')}.` });
        return;
      }
      downloadBlob(answer.blob, answer.fileName);
      setStatus({ kind: 'done', fileName: answer.fileName });
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }
  return (
    <div className={styles.export}>
      {failures.length > 0 && (
        <label className={styles.exportConfirm}>
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
          Exportar mesmo com {count(failures.length, 'verificação bloqueante', 'verificações bloqueantes')} falhando
        </label>
      )}
      <button type="button" className={cx(ui.btn, ui.primary, ui.sm)} disabled={blocked || status.kind === 'running'} onClick={() => void run()} title="Excel com as contas, os itens de conciliação, as chaves divergentes, os lançamentos a investigar e os arquivos">
        <Icon name="download" size={15} />
        {status.kind === 'running' ? 'Gerando…' : 'Exportar diferenças'}
      </button>
      <span className={styles.exportStatus} aria-live="polite">
        {status.kind === 'done' && `Salvo: ${status.fileName}`}
        {status.kind === 'error' && <span className={styles.exportError}>{status.message}</span>}
      </span>
    </div>
  );
}

/** The header of the desk: the competence of the payroll and its days, and the scope of the support. */
export function DeskTitle({ data, summary }: { data: ReconciliationReconciliation; summary: ReconciliationSummary }) {
  const days = useMemo(() => `${formatDay(summary.competence.first)} a ${formatDay(summary.competence.last)}`, [summary]);
  return (
    <div className={styles.deskTitle}>
      <h2 className={styles.deskHeading}>Conciliação da folha · competência {competenceText(summary.period)}</h2>
      <span className={ui.muted}>
        {days} · folha {summary.scopeLabel} · {count(data.files.length, 'arquivo', 'arquivos')}
      </span>
    </div>
  );
}
