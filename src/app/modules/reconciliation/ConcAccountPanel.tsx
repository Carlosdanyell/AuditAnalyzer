/**
 * The account open on the reconciliation desk (docs/REGRAS_CONCILIADOR.md, section 9), from the answer of the `account`
 * query: support × book balance × difference, the reconciling items (the bridge, 7.5 or 8.4) with the entries of each,
 * what to look into (the findings of the account, each opening its entries), the settlement of the opening balance (F3)
 * and, folded, the criterion (verbas and signs; Padrão B: the report, its group total and the board by branch, 8.3).
 * The tool reconciles and does not write the workpaper (23/12/2026): no text of the criterion, no justification.
 */
import { useEffect, useState } from 'react';
import { ScrollBox } from '../../../components/ScrollBox';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { agree, count, formatCents, formatDay, formatInteger } from '../../../shared/format';
import {
  LEDGER_BALANCE_TYPE_LABELS,
  PROVISION_BRIDGE_LINE_LABELS,
  RECONCILIATION_SEVERITY_LABELS,
  SETTLEMENT_SITUATION_LABELS,
  SUGGESTED_SITUATION_LABELS,
  type ReconciliationAccountDetail,
  type ReconciliationAccountRow,
  type ReconciliationFinding,
  type ReconciliationLineView,
  type ReconciliationProvisionDetail,
} from '../../../shared/modules/reconciliation';
import type { WorkerClient } from '../../workerClient';
import { MODE_LABELS, SEVERITY_TONE, money } from './labels';
import styles from './ConcScreens.module.css';

const n = formatInteger;

/** Accessible name of the dialog. */
export const accountTitle = (d: Pick<ReconciliationAccountDetail['row'], 'account' | 'name'>) => `Conta ${d.account} · ${d.name}`;

function LinesTable({ lines, caption }: { lines: readonly ReconciliationLineView[]; caption?: string }) {
  return (
    <ScrollBox>
      <table className={cx(ui.table, styles.lines)}>
        {caption && <caption className={styles.caption}>{caption}</caption>}
        <thead>
          <tr>
            <th>Data</th>
            <th>Lote/Sub/Doc/Linha</th>
            <th>Tipo de saldo</th>
            <th>Filial CTB</th>
            <th>Verba</th>
            <th>Histórico</th>
            <th>Valor na natureza</th>
            <th>Baixa do saldo anterior?</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.index}>
              <td>{formatDay(l.date)}</td>
              <td className={styles.mono}>{l.key}</td>
              <td className={styles.left}>{LEDGER_BALANCE_TYPE_LABELS[l.balanceType]}</td>
              <td>{l.branch}</td>
              <td className={styles.mono}>{l.verba ?? ''}</td>
              <td className={cx(styles.left, styles.historyCell)}>{l.history}</td>
              <td className={styles.mono}>{formatCents(l.amount)}</td>
              <td>{l.settled ? 'Sim' : 'Não'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}

/** Padrão B (8.3): the report and its column, the lists of verbas, the group total and the board by branch × line. */
function ProvisionCriterion({ provision: p }: { provision: ReconciliationProvisionDetail }) {
  const g = p.group;
  const groupRows: [string, number][] = [
    ['Saldo anterior', g.opening],
    ['(+) Provisão do mês', g.accrual],
    ['(−) Baixa por férias', g.vacationRelease],
    ['(−) Baixa por rescisão', g.terminationRelease],
    ['(+) Transferência de entrada', g.transferIn],
    ['(−) Transferência de saída', g.transferOut],
  ];
  return (
    <section aria-labelledby="conc-criterion">
      <h3 className={styles.subTitle} id="conc-criterion">
        Critério: {p.report}, coluna {p.column} (total do grupo de empresas)
      </h3>
      <ScrollBox>
        <table className={ui.table}>
          <tbody>
            {groupRows.map(([label, value]) => (
              <tr key={label}>
                <th scope="row" className={styles.left}>
                  {label}
                </th>
                <td className={styles.mono}>{formatCents(value)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className={styles.left}>
                (=) Saldo atual (esperado)
              </th>
              <td className={styles.mono}>{formatCents(g.current)}</td>
            </tr>
          </tfoot>
        </table>
      </ScrollBox>
      <p className={ui.muted}>
        {p.verbas.map((v) => `${PROVISION_BRIDGE_LINE_LABELS[v.line]}: ${v.codes.length ? v.codes.join(', ') : 'nenhuma verba'}`).join(' · ')}. Estorno da provisão marcado no histórico por "{p.reversalMarker.trim()}".
      </p>
      <h3 className={styles.subTitle} id="conc-provision-branches">
        Quadro por filial: relatório × razão (B1a)
      </h3>
      <ScrollBox>
        <table className={ui.table} aria-labelledby="conc-provision-branches">
          <thead>
            <tr>
              <th>Filial</th>
              <th>Linha da ponte</th>
              <th>Relatório</th>
              <th>Razão (integração)</th>
              <th>Diferença (razão − relatório)</th>
              <th>Lançamentos</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {p.keys.map((k) => (
              <tr key={`${k.branch}|${k.line}`}>
                <th scope="row">{k.branch}</th>
                <td className={styles.left}>{PROVISION_BRIDGE_LINE_LABELS[k.line]}</td>
                <td className={styles.mono}>{formatCents(k.report)}</td>
                <td className={styles.mono}>{formatCents(k.ledger)}</td>
                <td className={styles.mono}>{formatCents(k.difference)}</td>
                <td>{n(k.lines)}</td>
                <td>
                  <span className={cx(ui.pill, k.equal ? ui.ok : ui.error)}>{k.equal ? 'Confere' : 'Diverge'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollBox>
      <p className={ui.muted}>O saldo é comparado só no total do grupo: as transferências entre filiais mudam o saldo de cada filial sem lançamento contábil.</p>
    </section>
  );
}

/** What a finding of the account opens: its lines in the Razão, or (F1c) the keys without integration. */
export type OnFinding = (finding: ReconciliationFinding, what: 'lines' | 'integration') => void;

/** Tone of the status of an account: green without difference, amber with one, red for an integration error. */
export const SITUATION_TONE = { noDifference: 'ok', noDifferenceCheckAlerts: 'ok', differenceExplained: 'warn', differenceToCheck: 'warn', integrationError: 'error' } as const;

/** Where a figure of the account opens its rows: the support (payroll or provision report) or the ledger. */
export type OnOpenSide = (side: 'support' | 'ledger') => void;

/** The account on the desk, without effects (rendered by the tests as static markup). */
export function ConcAccountDetailView({ detail, titleId, onFinding, onOpenSide }: { detail: ReconciliationAccountDetail; titleId: string; onFinding?: OnFinding; onOpenSide?: OnOpenSide }) {
  const { row, criterion, bridge, settlement } = detail;
  const main = detail.findings.filter((f) => f.severity !== 'info');
  const info = detail.findings.filter((f) => f.severity === 'info');
  const support = detail.provision ? `${detail.provision.report}, coluna ${detail.provision.column} (grupo)` : row.mode === 'netPay' ? 'GPER040, verba do líquido' : `GPER040, ${criterion.verbas.length === 1 ? '1 verba' : `${criterion.verbas.length} verbas`}`;
  const figure = (label: string, value: number | null, hint: string, side?: 'support' | 'ledger') => (
    <div className={styles.figure}>
      <dt>{label}</dt>
      <dd>
        {side && onOpenSide ? (
          <button type="button" className={cx(ui.numLink, styles.figureValue)} aria-label={`${label}: ${money(value)}`} onClick={() => onOpenSide(side)}>
            {money(value)}
          </button>
        ) : (
          <span className={styles.figureValue}>{money(value)}</span>
        )}
        <small className={ui.muted}>{hint}</small>
      </dd>
    </div>
  );
  return (
    <>
      <div className={styles.accountHead}>
        <h2 id={titleId} className={styles.drawerTitle}>
          {accountTitle(row)}
        </h2>
        {row.situation && <span className={cx(ui.pill, ui[SITUATION_TONE[row.situation]])}>{SUGGESTED_SITUATION_LABELS[row.situation]}</span>}
      </div>
      <p className={ui.muted}>
        {MODE_LABELS[row.mode]} · natureza {row.naturalSide === 'C' ? 'credora (C)' : 'devedora (D)'} · tick mark <span className={styles.mono}>{row.tickMark}</span>
      </p>
      <dl className={styles.figures} aria-label="Suporte, contábil e diferença">
        {figure('Suporte', row.expected, support, 'support')}
        {figure('Contábil', row.balance, row.missingType ? `saldo final, sem ${LEDGER_BALANCE_TYPE_LABELS[row.missingType]}` : 'saldo final da competência', 'ledger')}
        <div className={cx(styles.figure, row.difference !== 0 && styles.figureAlert)}>
          <dt>Diferença</dt>
          <dd>
            <span className={styles.figureValue}>{money(row.difference)}</span>
            <small className={ui.muted}>suporte − contábil</small>
          </dd>
        </div>
      </dl>

      {bridge && (
        <section aria-labelledby="conc-bridge">
          <h3 className={styles.subTitle} id="conc-bridge">
            Itens de conciliação: do suporte ao saldo contábil{' '}
            <span className={cx(ui.pill, bridge.closes ? ui.ok : ui.error)}>{bridge.closes ? 'A ponte fecha' : 'A ponte não fecha'}</span>
          </h3>
          <div className={styles.blocks}>
            {bridge.parcels.map((p) => (
              <details key={p.id} className={cx(styles.parcel, p.amount === 0 && styles.parcelZero)}>
                <summary>
                  <span className={styles.parcelLabel}>{p.label}</span>
                  <span className={ui.muted}>{p.lineCount > 0 ? count(p.lineCount, 'lançamento', 'lançamentos') : ''}</span>
                  <span className={styles.mono}>{formatCents(p.amount)}</span>
                </summary>
                {p.base !== 0 && <p className={ui.muted}>Parte fixa: {formatCents(p.base)}{p.lineCount > 0 ? `; lançamentos: ${formatCents(p.amount - p.base)}` : ''}.</p>}
                {Object.keys(p.byType).length > 1 && (
                  <p className={ui.muted}>
                    {(['1', '9'] as const)
                      .filter((t) => p.byType[t] !== undefined)
                      .map((t) => `${LEDGER_BALANCE_TYPE_LABELS[t]}: ${formatCents(p.byType[t]!)}`)
                      .join(' · ')}
                  </p>
                )}
                {p.lines.length > 0 && <LinesTable lines={p.lines} />}
                {p.lineCount > p.lines.length && (
                  <p className={ui.muted}>
                    Mostrados os {n(p.lines.length)} primeiros de {n(p.lineCount)} lançamentos; a tabela Razão tem todos.
                  </p>
                )}
              </details>
            ))}
          </div>
          <p className={styles.bridgeSum}>
            <span>(=) Saldo contábil{bridge.closes ? '' : `: ${formatCents(bridge.ledgerBalance)}; soma dos itens`}</span>
            <span className={styles.mono}>{formatCents(bridge.total)}</span>
          </p>
        </section>
      )}

      {detail.findings.length > 0 && (
        <section aria-labelledby="conc-account-findings">
          <h3 className={styles.subTitle} id="conc-account-findings">
            Itens a investigar
          </h3>
          {main.length > 0 ? (
            <ul className={styles.samples}>
              {main.map((f, i) => (
                <li key={i}>
                  <span className={cx(ui.pill, ui[SEVERITY_TONE[f.severity]])}>
                    {f.code} · {RECONCILIATION_SEVERITY_LABELS[f.severity]}
                  </span>
                  <span className={styles.sampleWhy}>{agree(f.message)}</span>
                  {onFinding && f.lines > 0 && (
                    <button type="button" className={ui.link} onClick={() => onFinding(f, 'lines')}>
                      Ver {f.lines === 1 ? 'a linha' : `as ${formatInteger(f.lines)} linhas`} no razão
                    </button>
                  )}
                  {onFinding && f.code === 'F1c' && f.accountIndex !== null && (
                    <button type="button" className={ui.link} onClick={() => onFinding(f, 'integration')}>
                      Ver na tabela de integração
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className={ui.muted}>Nenhum erro ou alerta na conta.</p>
          )}
          {info.length > 0 && (
            <details className={styles.fold}>
              <summary>{info.length === 1 ? '1 informativo' : `${info.length} informativos`}</summary>
              <ul className={styles.samples}>
                {info.map((f, i) => (
                  <li key={i}>
                    <span className={cx(ui.pill, ui[SEVERITY_TONE[f.severity]])}>
                      {f.code} · {RECONCILIATION_SEVERITY_LABELS[f.severity]}
                    </span>
                    <span className={styles.sampleWhy}>{agree(f.message)}</span>
                    {onFinding && f.lines > 0 && (
                      <button type="button" className={ui.link} onClick={() => onFinding(f, 'lines')}>
                        Ver {f.lines === 1 ? 'a linha' : `as ${formatInteger(f.lines)} linhas`} no razão
                      </button>
                    )}
                    {onFinding && f.code === 'F1c' && f.accountIndex !== null && (
                      <button type="button" className={ui.link} onClick={() => onFinding(f, 'integration')}>
                        Ver na tabela de integração
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {settlement && (
        <section aria-labelledby="conc-settlement">
          <h3 className={styles.subTitle} id="conc-settlement">
            Baixa do saldo anterior (F3): {SETTLEMENT_SITUATION_LABELS[settlement.situation]}
          </h3>
          <p className={ui.muted}>
            Saldo inicial da competência {formatCents(settlement.target)}
            {settlement.settled.length > 0 ? `, baixado em ${count(settlement.settled.length, 'lançamento', 'lançamentos')} (${formatCents(settlement.settledAmount)})` : ''}; combinação exata entre{' '}
            {count(settlement.candidates, 'lançamento candidato', 'lançamentos candidatos')}.
          </p>
          {settlement.settled.length > 0 && (
            <details className={styles.fold}>
              <summary>Lançamentos da baixa ({n(settlement.settled.length)})</summary>
              <LinesTable lines={settlement.settled} />
            </details>
          )}
          {settlement.runnerUp && (
            <details className={styles.fold}>
              <summary>Outra combinação empatada, não escolhida ({n(settlement.runnerUp.length)})</summary>
              <LinesTable lines={settlement.runnerUp} />
            </details>
          )}
        </section>
      )}

      <details className={styles.criterionFold}>
        <summary>Critério da conta: {detail.provision ? `${detail.provision.report}, coluna ${detail.provision.column}` : `verbas da folha (${criterion.scopeLabel})`}</summary>
      {detail.provision ? (
        <ProvisionCriterion provision={detail.provision} />
      ) : (
        <section aria-labelledby="conc-criterion">
          <h3 className={styles.subTitle} id="conc-criterion">
            Critério: verbas da folha ({criterion.scopeLabel})
          </h3>
          <ScrollBox>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Verba</th>
                  <th>Descrição</th>
                  <th>Coluna na folha</th>
                  <th>Coluna do perfil</th>
                  <th>Sinal</th>
                  <th>Valor no escopo</th>
                  <th>Contribuição</th>
                </tr>
              </thead>
              <tbody>
                {criterion.verbas.map((v) => (
                  <tr key={v.code}>
                    <th scope="row" className={styles.mono}>
                      {v.code}
                    </th>
                    <td className={styles.left}>{v.description}</td>
                    <td>{v.column ?? '—'}</td>
                    <td>
                      {v.configuredColumn ?? '—'} {!v.columnMatches && <span className={cx(ui.pill, ui.warn)}>difere</span>}
                    </td>
                    <td>{v.sign === 1 ? '+' : '−'}</td>
                    <td className={styles.mono}>{formatCents(v.amount)}</td>
                    <td className={styles.mono}>{formatCents(v.contribution)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={6} className={styles.left}>
                    (=) Esperado
                  </th>
                  <td className={styles.mono}>{money(row.expected)}</td>
                </tr>
              </tfoot>
            </table>
          </ScrollBox>
          {criterion.mode === 'netPay' && <p className={ui.muted}>Conta de contrapartida geral: uma linha de integração para cada verba de provento (P) e de desconto (D); esperado = verba do líquido.</p>}
          {criterion.settlementVerbas.length > 0 && <p className={ui.muted}>Verbas da baixa do saldo anterior: {criterion.settlementVerbas.join(', ')}.</p>}
        </section>
      )}
      </details>

    </>
  );
}

/** The detail of an account, asked to the worker when the account changes (null while it comes, or not analyzed). */
export function useAccountDetail(client: WorkerClient, row: ReconciliationAccountRow | undefined): { detail: ReconciliationAccountDetail | null; error: string | null } {
  const index = row?.index ?? null;
  const analyzed = row?.status === 'analyzed';
  const [detail, setDetail] = useState<ReconciliationAccountDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    setDetail(null);
    setError(null);
    if (index === null || !analyzed) return;
    client
      .query({ type: 'account', index })
      .then((answer) => current && setDetail(answer.data))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [client, index, analyzed]);
  return { detail, error };
}
