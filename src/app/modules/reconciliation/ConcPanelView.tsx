/**
 * Contas of the Conciliador (docs/REGRAS_CONCILIADOR.md, section 9): one row per account of the profile — tick mark,
 * account, name, pattern, expected, ledger balance (real, pre-entry, combined), difference, suggested situation and
 * settlement of the opening balance. Each number opens the table behind it (its sum is that number): the expected the
 * Folha of the account, the balances the Razão from the opening of the competence, the settlement its lines; the
 * difference opens the side panel with the bridge. No filter by value: a difference of R$ 0,01 shows like any other.
 * The justification of an account is written in its side panel; the last column says whether it has one (21/12/2026).
 * Under the accounts (26/11/2026), the findings by severity: each code opens the Tabelas with Achados filtered by it.
 */
import { ScrollBox } from '../../../components/ScrollBox';
import { ResultLevels } from '../../../components/AnalysisResult';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { count, formatDay, formatInteger } from '../../../shared/format';
import {
  LEDGER_BALANCE_TYPE_LABELS,
  SETTLEMENT_SITUATION_LABELS,
  SUGGESTED_SITUATION_LABELS,
  type ReconciliationAccountRow,
  type ReconciliationSummary,
  type ReconciliationTableFilter,
  type ReconciliationTableId,
} from '../../../shared/modules/reconciliation';
import { reconciliationJustificationKey, type ReconciliationJustification } from '../../reconciliationJustificationStore';
import { concAnalysisTests } from './analysisTests';
import { justificationState, type JustificationState } from './ConcJustification';
import { competenceText, money } from './labels';
import { More } from '../../../components/More';
import styles from './ConcScreens.module.css';

export type OpenTable = (table: ReconciliationTableId, conc: ReconciliationTableFilter) => void;

const n = formatInteger;

/** Tone of the suggested situation: green without difference (a mark names the alerts to check), amber with one; red only for an integration error (the red marks findings). */
const SITUATION_TONE = { noDifference: ui.ok, noDifferenceCheckAlerts: ui.ok, differenceExplained: ui.warn, differenceToCheck: ui.warn, integrationError: ui.error } as const;

export function BlockingNotice({ blocking }: { blocking: number }) {
  if (blocking === 0) return null;
  return (
    <p className={cx(ui.alert, ui.error, styles.banner)} role="alert">
      <Icon name="xCircle" />
      <span>
        {count(blocking, 'verificação bloqueante falhou', 'verificações bloqueantes falharam')} na leitura: confira a Leitura antes de usar estes números. A planilha exigirá confirmação explícita.
      </span>
    </p>
  );
}

function Amount({ value, label, onClick }: { value: number | null; label: string; onClick?: () => void }) {
  if (value === null) return <span className={ui.muted}>—</span>;
  if (!onClick) return <span className={styles.mono}>{money(value)}</span>;
  return (
    <button type="button" className={cx(ui.numLink, styles.mono)} aria-label={`${label}: ${money(value)}`} onClick={onClick}>
      {money(value)}
    </button>
  );
}

/** Decision of 11/12/2026: one account at a time; an account of the profile without a ledger in the session is not listed. */
const inSession = (a: ReconciliationSummary['accounts'][number]) => a.status !== 'notInLedger';

export function ConcPanelView({
  summary,
  justifications,
  onOpenTable,
  onOpenAccount,
}: {
  summary: ReconciliationSummary;
  justifications: ReadonlyMap<string, ReconciliationJustification>;
  onOpenTable: OpenTable;
  onOpenAccount: (index: number) => void;
}) {
  const preEntry = summary.accounts.some((a) => a.balancePreEntry !== null);
  return (
    <div className={styles.view}>
      <BlockingNotice blocking={summary.blocking} />
      <section className={ui.card} aria-labelledby="conc-accounts">
        <div className={ui.cardHead}>
          <h2 className={ui.cardTitle} id="conc-accounts">
            <span className={ui.cardIcon}>
              <Icon name="reconcile" />
            </span>
            Contas do perfil · competência {competenceText(summary.period)}
          </h2>
          <span className={ui.muted}>
            Folha: {summary.scopeLabel} · {formatDay(summary.competence.first)} a {formatDay(summary.competence.last)}
          </span>
        </div>
        <More>
          Valores na natureza de cada conta. Diferença = esperado − saldo contábil (suporte − contábil); qualquer diferença aparece, a partir de R$ 0,01. Cada número abre a
          tabela que o compõe; a diferença abre a conta, com a ponte e a justificativa.
        </More>
        <ScrollBox>
          <table className={cx(ui.table, styles.accounts)} aria-label="Contas do perfil">
            <thead>
              <tr>
                <th>Tick mark</th>
                <th>Conta</th>
                <th>Nome</th>
                <th>Padrão</th>
                <th>Esperado</th>
                <th>Saldo real (1)</th>
                {preEntry && <th>Saldo pré-lançamento (9)</th>}
                <th>Saldo contábil</th>
                <th>Diferença</th>
                <th>Situação sugerida</th>
                <th>Baixa do saldo anterior</th>
                <th>Achados</th>
                <th>Justificativa</th>
              </tr>
            </thead>
            <tbody>
              {summary.accounts.filter(inSession).map((a) => (
                <AccountRow key={a.index} row={a} preEntry={preEntry} justification={justificationState(summary, a.account, justifications)} status={justifications.get(reconciliationJustificationKey(summary.period, a.account))?.status ?? null} onOpenTable={onOpenTable} onOpenAccount={onOpenAccount} />
              ))}
            </tbody>
          </table>
        </ScrollBox>
        {summary.notLoaded.length > 0 && (
          <p className={ui.note}>
            {summary.notLoaded.length === 1 ? 'Conta do perfil sem razão nesta sessão, fora desta conciliação' : `${summary.notLoaded.length} contas do perfil sem razão nesta sessão, fora desta conciliação`}:{' '}
            {summary.notLoaded.join(', ')}.
          </p>
        )}
        {summary.workpaperStatuses.length > 0 && <p className={ui.note}>A situação do seu papel de trabalho é escolhida no detalhe da conta, com a justificativa; a situação sugerida é só uma indicação.</p>}
      </section>
      <Findings summary={summary} onOpenTable={onOpenTable} />
    </div>
  );
}

/** The findings of the competence by severity (26/11/2026): each code opens Achados with exactly its occurrences. */
function Findings({ summary, onOpenTable }: { summary: ReconciliationSummary; onOpenTable: OpenTable }) {
  const tests = concAnalysisTests(summary);
  const found = tests.filter((t) => t.count > 0).length;
  return (
    <section className={ui.card} aria-labelledby="conc-findings">
      <div className={ui.cardHead}>
        <h2 className={ui.cardTitle} id="conc-findings">
          <span className={ui.cardIcon}>
            <Icon name="flag" />
          </span>
          Achados por gravidade
        </h2>
        <span className={ui.muted}>
          {count(found, 'código', 'códigos')} com ocorrência · {n(tests.length - found)} sem ocorrência
        </span>
      </div>
      <ResultLevels items={tests.map((t) => ({ ...t, onOpen: () => onOpenTable('concFindings', { code: t.key }) }))} empty="Nenhum erro ou alerta na competência." />
    </section>
  );
}

function AccountRow({
  row: a,
  preEntry,
  justification,
  status,
  onOpenTable,
  onOpenAccount,
}: {
  row: ReconciliationAccountRow;
  preEntry: boolean;
  justification: JustificationState;
  /** Situation of the workpaper chosen by the user. */
  status: string | null;
  onOpenTable: OpenTable;
  onOpenAccount: (index: number) => void;
}) {
  const justify = (
    <td className={styles.left}>
      {justification === 'saved' && <span className={cx(ui.pill, ui.ok)}>{status ?? 'Justificada'}</span>}
      {justification === 'draft' && <span className={cx(ui.pill, ui.warn)}>Não salva</span>}{' '}
      <button type="button" className={ui.link} aria-label={`${justification === 'none' ? 'Justificar' : 'Editar'} a conta ${a.account}`} onClick={() => onOpenAccount(a.index)}>
        {justification === 'none' ? 'Justificar' : 'Editar'}
      </button>
    </td>
  );
  const head = (
    <>
      <td className={styles.mono}>{a.tickMark}</td>
      <th scope="row" className={styles.left}>
        {a.status === 'analyzed' ? (
          <button type="button" className={cx(ui.numLink, styles.mono)} aria-label={`Abrir a conta ${a.account}`} onClick={() => onOpenAccount(a.index)}>
            {a.account}
          </button>
        ) : (
          <span className={styles.mono}>{a.account}</span>
        )}
      </th>
      <td className={styles.left}>{a.name}</td>
      <td>{a.pattern}</td>
    </>
  );
  if (a.status !== 'analyzed') {
    return (
      <tr>
        {head}
        <td colSpan={preEntry ? 8 : 7} className={cx(styles.left, styles.reason)}>
          {a.reason}
        </td>
        {justify}
      </tr>
    );
  }
  const of = `da conta ${a.account}`;
  const total = a.findings.error + a.findings.warning + a.findings.info;
  return (
    <tr>
      {head}
      <td>
        <Amount value={a.expected} label={`Esperado ${of}`} onClick={() => (a.mode === 'provision' ? onOpenTable('concProvisions', { account: a.index }) : onOpenTable('concPayroll', { account: a.index, criterion: true }))} />
      </td>
      <td>
        <Amount value={a.balanceReal} label={`Saldo real ${of}`} onClick={() => onOpenTable('concLedger', { account: a.index, part: 'balance', balanceType: '1' })} />
      </td>
      {preEntry && (
        <td>
          <Amount value={a.balancePreEntry} label={`Saldo em pré-lançamento ${of}`} onClick={() => onOpenTable('concLedger', { account: a.index, part: 'balance', balanceType: '9' })} />
        </td>
      )}
      <td>
        <Amount value={a.balance} label={`Saldo contábil ${of}`} onClick={() => onOpenTable('concLedger', { account: a.index, part: 'balance' })} />
        {a.missingType && <small className={ui.muted}> sem {LEDGER_BALANCE_TYPE_LABELS[a.missingType]}</small>}
      </td>
      <td>
        <Amount value={a.difference} label={`Diferença ${of}`} onClick={() => onOpenAccount(a.index)} />
      </td>
      <td className={styles.left}>{a.situation && <span className={cx(ui.pill, SITUATION_TONE[a.situation])}>{a.situation === 'noDifferenceCheckAlerts' && <Icon name="alert" size={13} />}{SUGGESTED_SITUATION_LABELS[a.situation]}</span>}</td>
      <td className={styles.left}>
        {a.settlement && (
          <>
            {SETTLEMENT_SITUATION_LABELS[a.settlement.situation]}
            {a.settlement.lines > 0 && (
              <>
                {' · '}
                <button type="button" className={cx(ui.numLink, styles.mono)} aria-label={`Baixa do saldo anterior ${of}: ${money(a.settlement.amount)} em ${count(a.settlement.lines, 'lançamento', 'lançamentos')}`} onClick={() => onOpenTable('concLedger', { account: a.index, settled: true })}>
                  {money(a.settlement.amount)}
                </button>
              </>
            )}
          </>
        )}
      </td>
      <td>
        {total === 0 ? (
          <span className={ui.muted}>nenhum</span>
        ) : (
          <button type="button" className={ui.numLink} aria-label={`Achados ${of}: ${total}`} onClick={() => onOpenTable('concFindings', { account: a.index })}>
            <span className={styles.counts}>
              {a.findings.error > 0 && <span className={cx(ui.pill, ui.error)}>{count(a.findings.error, 'erro', 'erros')}</span>}
              {a.findings.warning > 0 && <span className={cx(ui.pill, ui.warn)}>{count(a.findings.warning, 'alerta', 'alertas')}</span>}
              {a.findings.info > 0 && <span className={cx(ui.pill, ui.neutral)}>{n(a.findings.info)} info</span>}
            </span>
          </button>
        )}
      </td>
      {justify}
    </tr>
  );
}
