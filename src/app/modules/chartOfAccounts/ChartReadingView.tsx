/**
 * Resultado of the Plano de contas (docs/REGRAS_PLANO_DE_CONTAS.md, section 7; 21/12/2026): the verdict of the reading,
 * the blocking errors and the alerts, each opened to list the accounts and the line of the file, the totals of the chart
 * (`children`) and, folded at the end, the file as read (SHA-256, encoding, lines, headers).
 */
import type { ReactNode } from 'react';
import { Icon } from '../../../components/Icon';
import { Alerts, RunStatus, type StatusTile } from '../../../components/ReconciliationParts';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatBytes, formatElapsed, formatInteger } from '../../../shared/format';
import type { ChartCode, ChartIssue, ChartReconciliation } from '../../../shared/modules/chartOfAccounts';
import styles from './ChartScreens.module.css';

const n = formatInteger;
const ENCODING_LABELS = { 'utf-8': 'UTF-8', 'windows-1252': 'ANSI (windows-1252)' } as const;

function IssueLine({ issue, onOpen }: { issue: ChartIssue; onOpen?: () => void }) {
  const state = issue.count === 0 ? 'pass' : issue.severity === 'error' ? 'fail' : 'warn';
  const head = (
    <>
      <span className={styles.code}>{issue.code}</span>
      <span className={styles.label}>{issue.label}</span>
      <span className={styles.count}>{issue.count === 0 ? '' : n(issue.count)}</span>
      <span className={styles.state}>{state === 'pass' ? 'OK' : state === 'fail' ? 'Erro' : 'Alerta'}</span>
    </>
  );
  if (issue.count === 0) {
    return (
      <li className={styles.issue} data-state={state}>
        <div className={styles.issueHead}>
          <Icon name="check" size={15} strokeWidth={2.4} />
          {head}
        </div>
      </li>
    );
  }
  return (
    <li>
      <details className={styles.issue} data-state={state} open={issue.severity === 'error'}>
        <summary>
          <Icon name="chevronRight" size={15} />
          {head}
        </summary>
        <div className={styles.occurrences}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th>Linha</th>
                <th className={styles.left}>Contas</th>
                <th className={styles.left}>Ocorrência</th>
              </tr>
            </thead>
            <tbody>
              {issue.occurrences.map((o, i) => (
                <tr key={i}>
                  <td className={styles.mono}>{o.line === null ? '—' : n(o.line)}</td>
                  <td className={cx(styles.left, styles.mono)}>{o.accounts.join(' · ') || '—'}</td>
                  <td className={cx(styles.left, styles.wrap)}>{o.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={styles.cut}>
          {issue.count > issue.occurrences.length && `Mostradas as primeiras ${n(issue.occurrences.length)} de ${n(issue.count)} ocorrências. `}
          {onOpen && (
            <button type="button" className={ui.link} onClick={onOpen}>
              Ver na tabela de ocorrências
            </button>
          )}
        </p>
      </details>
    </li>
  );
}

export function ChartReadingView({
  data,
  preview,
  onOpenCode,
  children,
}: {
  data: ChartReconciliation;
  preview: string | null;
  /** Opens the table of occurrences filtered by a validation. */
  onOpenCode?: (code: ChartCode) => void;
  /** The totals of the chart. */
  children?: ReactNode;
}) {
  const f = data.file;
  const errors = data.issues.filter((i) => i.severity === 'error');
  const alerts = data.issues.filter((i) => i.severity === 'warning');
  const blocking = errors.filter((i) => i.count > 0).length;
  const tiles: StatusTile[] = [
    { icon: 'file', label: 'Arquivo', value: f.name },
    { icon: 'layers', label: 'Contas (CT1)', value: n(f.ct1Records) },
    { icon: 'database', label: 'Registros CVD', value: n(f.cvdRecords) },
    { icon: 'sheet', label: 'Linhas do arquivo', value: n(f.lines) },
    { icon: 'clock', label: 'Processamento', value: formatElapsed(data.totalMs) },
  ];
  return (
    <div className={cx(styles.view, ui.stagger)}>
      {preview && (
        <p className={cx(ui.alert, ui.info)}>
          <Icon name="info" />
          <span>{preview}</span>
        </p>
      )}
      <RunStatus
        checks={data.checks}
        tiles={tiles}
        okText="arquivo lido por inteiro, nenhum erro bloqueante."
        failText="Há erro bloqueante: a planilha não é gerada enquanto o arquivo não for corrigido. Cada erro abaixo mostra a conta e a linha do arquivo; a tela Contas abre cada conta."
      >
        <Alerts alerts={data.alerts} />

        <section className={ui.card}>
          <div className={ui.cardHead}>
            <h2 className={ui.cardTitle}>
              <span className={ui.cardIcon}>
                <Icon name="reconciliation" />
              </span>
              Erros bloqueantes e alertas
            </h2>
            {blocking > 0 && <span className={ui.muted}>Planilha não gerada: há erro bloqueante</span>}
          </div>
          <div className={styles.sides}>
            <div>
              <h3 className={styles.subTitle}>Erros bloqueantes (impedem a planilha)</h3>
              <ul className={styles.board}>
                {errors.map((i) => (
                  <IssueLine key={i.code} issue={i} {...(onOpenCode && { onOpen: () => onOpenCode(i.code) })} />
                ))}
              </ul>
              {errors.length < 7 && <p className={ui.muted}>As demais verificações dependem do cabeçalho da CT1 com todos os campos usados.</p>}
            </div>
            <div>
              <h3 className={styles.subTitle}>Alertas (não impedem; ficam registrados aqui)</h3>
              <ul className={styles.board}>
                {alerts.map((i) => (
                  <IssueLine key={i.code} issue={i} {...(onOpenCode && { onOpen: () => onOpenCode(i.code) })} />
                ))}
              </ul>
            </div>
          </div>
        </section>
      </RunStatus>
      {children}
      <details className={cx(ui.card, styles.file)}>
        <summary>
        <Icon name="chevronRight" size={16} />
        <h2 className={ui.cardTitle}>Arquivo lido</h2>
        <span className={ui.muted}>SHA-256, codificação, linhas e cabeçalhos</span>
        </summary>
        <dl className={styles.facts}>
          <dt>Nome e tamanho</dt>
          <dd>
            {f.name} · {formatBytes(f.size)}
          </dd>
          <dt>SHA-256</dt>
          <dd className={styles.hash}>{f.sha256}</dd>
          <dt>Codificação</dt>
          <dd>{ENCODING_LABELS[f.encoding]}</dd>
          <dt>Linhas</dt>
          <dd>
            {n(f.lines)} no arquivo, {n(f.blankLines)} em branco, {n(f.ignoredLines)} fora das tabelas
          </dd>
          <dt>Linha de controle</dt>
          <dd>{f.controlTables.length > 0 ? f.controlTables.join(', ') : 'ausente'}</dd>
          <dt>Cabeçalho CT1</dt>
          <dd>{f.ct1HeaderLine !== null ? `linha ${n(f.ct1HeaderLine)}, ${n(f.ct1Columns)} colunas; ${n(f.ct1Records)} registros` : 'ausente'}</dd>
          <dt>Cabeçalho CVD</dt>
          <dd>{f.cvdHeaderLine !== null ? `linha ${n(f.cvdHeaderLine)}, ${n(f.cvdColumns)} colunas; ${n(f.cvdRecords)} registros` : 'ausente'}</dd>
        </dl>
        </details>
    </div>
  );
}
