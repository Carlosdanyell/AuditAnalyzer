/**
 * Workspace of the Conciliador after the analysis (docs/REGRAS_CONCILIADOR.md, section 9; its own flow since 23/12/2026):
 * two views. Arquivos is the reading — every file, its checks and the invariants — with the files of the session to
 * replace, add or remove. Conciliação is the desk (ConcDeskView): the accounts on the left, the account open in the
 * centre and, under it, the rows of that account. The export of the differences is a button on the desk. The shell
 * (App.tsx) owns the files, the processing and the view chosen; the account open survives a new analysis of the same
 * accounts (a file replaced after a correction), by its code, in memory only.
 */
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import {
  RECONCILIATION_SEVERITY_LABELS,
  isReconciliationReconciliation,
  isReconciliationSummary,
  type ReconciliationAccountRow,
  type ReconciliationFinding,
  type ReconciliationSummary,
  type ReconciliationTableFilter,
  type ReconciliationTableId,
} from '../../../shared/modules/reconciliation';
import { TablesView, type TableRequest } from '../../views/TablesView';
import type { WorkspaceProps } from '../workspace';
import { ConcAccountDetailView, useAccountDetail, type OnFinding } from './ConcAccountPanel';
import { AccountList, BlockingNotice, ExportDifferences, deskAccounts, inSession } from './ConcDeskView';
import { ConcFiles } from './ConcFiles';
import { ConcReconciliationView } from './ConcReconciliationView';
import { findingTitle } from './labels';
import styles from './ConcScreens.module.css';

/** Text of the chip of the filter that opened a table. */
export function concFilterText(filter: ReconciliationTableFilter, summary: ReconciliationSummary): string {
  const parts: string[] = [];
  const account = filter.account !== undefined ? summary.accounts[filter.account] : undefined;
  if (account) parts.push(`conta ${account.account}`);
  if (filter.finding !== undefined) {
    const f = summary.findings[filter.finding];
    if (f) parts.push(`${f.code} da conta ${f.account}`);
  }
  if (filter.part === 'balance') parts.push('do saldo inicial da competência ao saldo contábil');
  if (filter.part === 'after') parts.push('depois da competência');
  if (filter.part === 'before') parts.push('antes da competência');
  if (filter.balanceType) parts.push(filter.balanceType === '1' ? 'real (1)' : 'pré-lançamento (9)');
  if (filter.parcel) parts.push(`item ${filter.parcel}`);
  if (filter.report) parts.push(filter.report === 'vacation' ? 'GPER070' : 'GPER090');
  if (filter.settled) parts.push('baixa do saldo anterior');
  if (filter.checked) parts.push('integração conferida com a folha');
  if (filter.keyStatus) parts.push({ equal: 'confere', different: 'diverge', missing: 'sem integração', zero: 'zero na folha', divergent: 'só divergentes' }[filter.keyStatus]);
  if (filter.severity) parts.push(RECONCILIATION_SEVERITY_LABELS[filter.severity]);
  if (filter.code) parts.push(`${filter.code} · ${findingTitle(filter.code)}`);
  return parts.join(' · ');
}

/** The tables under the account open, by what they show of it. */
export function deskTabs(row: Pick<ReconciliationAccountRow, 'mode'> | undefined): { id: ReconciliationTableId; label: string }[] {
  return [
    { id: 'concIntegration', label: 'Conferência por chave' },
    { id: 'concLedger', label: 'Lançamentos' },
    { id: row?.mode === 'provision' ? 'concProvisions' : 'concPayroll', label: 'Suporte' },
    { id: 'concFindings', label: 'Achados' },
  ];
}

/** Findings of a key whose two sides differ (Diverge or Sem integração). */
const DIVERGENT_CODES = new Set(['F1a', 'F1c', 'B1a']);

/** Whether an account has a key whose sides differ (then its keys open on the divergent ones only). */
export const hasDivergentKeys = (summary: ReconciliationSummary | null, account: number) => !!summary?.findings.some((f) => f.accountIndex === account && DIVERGENT_CODES.has(f.code));

/**
 * What a table of the desk shows first for an account: the keys (only the divergent ones when there are any), the
 * entries of the competence, the criterion.
 */
export function deskFilter(table: ReconciliationTableId, account: number, divergent = true): ReconciliationTableFilter {
  if (table === 'concIntegration') return divergent ? { account, keyStatus: 'divergent' } : { account };
  if (table === 'concPayroll') return { account, criterion: true };
  return { account };
}

/** The account open on the desk, kept across analyses of this session by its code (memory only). */
let lastAccount: string | null = null;

function initialAccount(summary: ReconciliationSummary | null): number | null {
  if (!summary) return null;
  const kept = summary.accounts.find((a) => inSession(a) && a.account === lastAccount);
  return (kept ?? deskAccounts(summary, 'all')[0])?.index ?? null;
}

export function ReconciliationWorkspace({ viewClassName, client, view, onView, reconciliation: anyReconciliation, summary: anySummary, analysisId, files }: WorkspaceProps) {
  const summary = anySummary && isReconciliationSummary(anySummary) ? anySummary : null;
  const [selected, setSelected] = useState<number | null>(() => initialAccount(summary));
  const tableFor = (index: number | null, table: ReconciliationTableId = 'concIntegration'): TableRequest => ({ table, filter: index === null ? {} : { conc: deskFilter(table, index, hasDivergentKeys(summary, index)) } });
  const [request, setRequest] = useState<TableRequest>(() => tableFor(selected));

  // A new analysis opens the same account when it is still there, otherwise the first of the list.
  useEffect(() => {
    const index = initialAccount(summary);
    setSelected(index);
    setRequest(tableFor(index));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysisId]);

  const row = selected === null ? undefined : summary?.accounts[selected];
  const { detail, error } = useAccountDetail(client, row);

  const select = useCallback(
    (index: number) => {
      setSelected(index);
      setRequest({ table: 'concIntegration', filter: { conc: deskFilter('concIntegration', index, hasDivergentKeys(summary, index)) } });
    },
    [summary],
  );
  useEffect(() => {
    if (row) lastAccount = row.account;
  }, [row]);

  if (!isReconciliationReconciliation(anyReconciliation)) return null;
  const reconciliation = anyReconciliation;
  const failures = reconciliation.checks.filter((c) => c.severity === 'error' && !c.passed);
  const filesBar = <ConcFiles data={reconciliation} files={files.list} onReplace={files.onReplace} onOpenReading={() => onView('reading')} />;

  if (view === 'reading' || !summary) {
    return (
      <div className={viewClassName} key={view}>
        <div className={styles.view}>
          {filesBar}
          <ConcReconciliationView data={reconciliation} summary={summary} preview={null} />
          {!summary && <p className={ui.muted}>Análise sem resumo.</p>}
        </div>
      </div>
    );
  }

  const conc = request.filter.conc ?? {};
  const openTable = (table: ReconciliationTableId, filter: ReconciliationTableFilter) => setRequest((before) => ({ table, filter: { conc: filter, ...(before.filter.search && { search: before.filter.search }) } }));
  const onFinding: OnFinding = (f: ReconciliationFinding, what) => {
    if (what === 'integration' && f.accountIndex !== null) return openTable('concIntegration', { account: f.accountIndex, keyStatus: 'missing' });
    const position = summary.findings.findIndex((x) => x.code === f.code && x.accountIndex === f.accountIndex && x.branch === f.branch && x.verba === f.verba && x.message === f.message);
    if (position >= 0) openTable('concLedger', { finding: position });
  };
  const onRequest = (next: TableRequest) => {
    // A tab opened with no filter shows the account open.
    if (next.table !== request.table && selected !== null && !next.filter.conc) return setRequest({ ...next, filter: { ...next.filter, conc: deskFilter(next.table as ReconciliationTableId, selected, hasDivergentKeys(summary, selected)) } });
    setRequest(next);
  };
  const base = selected === null ? null : deskFilter(request.table as ReconciliationTableId, selected, hasDivergentKeys(summary, selected));
  const chip = base && JSON.stringify(conc) !== JSON.stringify(base) ? concFilterText(conc, summary) : '';
  const toolbar = (
    <>
      {request.table === 'concIntegration' && selected !== null && (
        <span className={ui.segmented} role="group" aria-label="Chaves mostradas">
          {(
            [
              ['divergent', 'Só divergentes'],
              ['all', 'Todas as chaves'],
            ] as const
          ).map(([id, label]) => {
            const active = id === 'divergent' ? conc.keyStatus === 'divergent' : conc.keyStatus === undefined;
            return (
              <button key={id} type="button" className={cx(ui.segment, active && ui.segmentActive)} aria-pressed={active} onClick={() => openTable('concIntegration', id === 'divergent' ? { account: selected, keyStatus: 'divergent' } : { account: selected })}>
                {label}
              </button>
            );
          })}
        </span>
      )}
      {chip && (
        <span className={styles.chip}>
          <Icon name="filter" size={13} />
          {chip}
          <button type="button" aria-label="Voltar à conta aberta" onClick={() => base && openTable(request.table as ReconciliationTableId, base)}>
            <Icon name="x" size={13} strokeWidth={2.4} />
          </button>
        </span>
      )}
    </>
  );

  return (
    <div className={viewClassName} key={view}>
      <div className={styles.desk}>
        <ConcFiles data={reconciliation} files={files.list} onReplace={files.onReplace} onOpenReading={() => onView('reading')} actions={<ExportDifferences client={client} failures={failures} />} />
        <BlockingNotice blocking={summary.blocking} />
        <div className={styles.deskBody}>
          <AccountList summary={summary} selected={selected} onSelect={select} />
          <div className={styles.deskMain}>
            {!row ? (
              <p className={ui.muted}>Nenhuma conta do perfil tem razão nesta sessão. Adicione o razão da conta que vai conciliar.</p>
            ) : row.status !== 'analyzed' ? (
              <section className={ui.card}>
                <h2 className={styles.drawerTitle}>
                  Conta {row.account} · {row.name}
                </h2>
                <p className={cx(ui.alert, ui.info)}>
                  <Icon name="info" />
                  <span>Conta não analisada nesta sessão: {row.reason}</span>
                </p>
              </section>
            ) : error ? (
              <p className={cx(ui.alert, ui.error)} role="alert">
                <Icon name="xCircle" />
                <span>{error}</span>
              </p>
            ) : detail ? (
              <section className={cx(ui.card, styles.accountCard)} aria-labelledby="conc-account-title">
                <ConcAccountDetailView
                  detail={detail}
                  titleId="conc-account-title"
                  onFinding={onFinding}
                  onOpenSide={(side) =>
                    side === 'ledger' ? openTable('concLedger', { account: row.index, part: 'balance' }) : openTable(row.mode === 'provision' ? 'concProvisions' : 'concPayroll', deskFilter(row.mode === 'provision' ? 'concProvisions' : 'concPayroll', row.index))
                  }
                />
              </section>
            ) : (
              <p className={ui.muted}>Carregando a conta…</p>
            )}
            {row && row.status === 'analyzed' && (
              <section className={cx(ui.card, styles.deskTable)} aria-label="Linhas da conta">
                <TablesView
                  client={client}
                  scope={0}
                  request={request}
                  onRequest={onRequest}
                  tabs={deskTabs(row)}
                  originFilters={false}
                  emptyHint={request.table === 'concIntegration' && conc.keyStatus === 'divergent' ? 'Nenhuma chave divergente nesta conta. Veja todas as chaves.' : 'Ajuste a busca ou volte à conta aberta.'}
                  toolbar={toolbar}
                  panelChip={false}
                  fit
                />
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
