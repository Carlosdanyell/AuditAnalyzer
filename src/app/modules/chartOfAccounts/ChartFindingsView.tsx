/**
 * Achados of the Plano de contas (docs/REGRAS_PLANO_DE_CONTAS.md, section 4), in the manner of the CT2 Achados: the
 * blocking errors and the alerts with occurrences, one block per validation with its count (which opens the
 * Ocorrências table with exactly those rows) and its first occurrences, each opening its account in the side panel;
 * the validations without occurrence folded. The first occurrences come from the Ocorrências table of the worker.
 */
import { useEffect, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatInteger } from '../../../shared/format';
import { CHART_CODES_WITHOUT_ACCOUNTS, CHART_CODE_FINDINGS, type ChartCode, type ChartIssue, type ChartReconciliation, type ChartTableFilter, type ChartTableId } from '../../../shared/modules/chartOfAccounts';
import type { WorkerClient } from '../../workerClient';
import styles from './ChartScreens.module.css';

const n = formatInteger;
/** Occurrences listed in each block; the count opens all of them. */
const SAMPLES = 8;

interface Sample {
  line: number | null;
  accounts: string;
  text: string;
  record: number | null;
}

interface Props {
  client: WorkerClient;
  data: ChartReconciliation;
  analysisId: number;
  onOpenTable: (table: ChartTableId, filter: ChartTableFilter) => void;
  onOpenAccount: (index: number) => void;
}

export function ChartFindingsView({ client, data, analysisId, onOpenTable, onOpenAccount }: Props) {
  const [samples, setSamples] = useState<Partial<Record<ChartCode, Sample[]>>>({});
  const open = data.issues.filter((i) => i.count > 0);
  const errors = open.filter((i) => i.severity === 'error');
  const alerts = open.filter((i) => i.severity === 'warning');
  const quiet = data.issues.filter((i) => i.count === 0);

  useEffect(() => {
    let current = true;
    void Promise.all(
      data.issues
        .filter((i) => i.count > 0)
        .map((i) =>
          client.query({ type: 'page', scope: 0, table: 'chartIssues', filter: { chart: { code: i.code } }, offset: 0, limit: SAMPLES }).then((p) => {
            const at = (id: string) => p.columns.findIndex((c) => c.id === id);
            const rows: Sample[] = p.rows.map((r, k) => ({
              line: (r[at('line')] as number | null) ?? null,
              accounts: String(r[at('accounts')] ?? ''),
              text: String(r[at('text')] ?? ''),
              record: p.documents?.[k] ?? null,
            }));
            return [i.code, rows] as const;
          }),
        ),
    )
      .then((entries) => current && setSamples(Object.fromEntries(entries)))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [client, data, analysisId]);

  return (
    <div className={cx(styles.view, ui.stagger)}>
      <Group
        title="Erros bloqueantes (impedem a planilha)"
        icon="xCircle"
        issues={errors}
        empty="Nenhum erro bloqueante: a planilha pode ser baixada."
        samples={samples}
        onOpenTable={onOpenTable}
        onOpenAccount={onOpenAccount}
      />
      <Group
        title="Alertas (não impedem a planilha)"
        icon="alert"
        issues={alerts}
        empty="Nenhum alerta."
        samples={samples}
        onOpenTable={onOpenTable}
        onOpenAccount={onOpenAccount}
      />
      <details className={cx(ui.card, styles.fold)}>
        <summary>
          <Icon name="chevronRight" size={16} />
          <span className={ui.cardTitle}>
            <span className={ui.cardIcon}>
              <Icon name="check" />
            </span>
            Verificações sem ocorrência
          </span>
          <span className={ui.muted}>{n(quiet.length)}</span>
        </summary>
        <ul className={styles.quiet}>
          {quiet.map((i) => (
            <li key={i.code}>
              <span className={styles.mono}>{i.code}</span>
              <span>{i.label}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Group({
  title,
  icon,
  issues,
  empty,
  samples,
  onOpenTable,
  onOpenAccount,
}: {
  title: string;
  icon: 'xCircle' | 'alert';
  issues: ChartIssue[];
  empty: string;
  samples: Partial<Record<ChartCode, Sample[]>>;
  onOpenTable: Props['onOpenTable'];
  onOpenAccount: Props['onOpenAccount'];
}) {
  return (
    <section className={ui.card} aria-label={title}>
      <h2 className={ui.cardTitle}>
        <span className={ui.cardIcon}>
          <Icon name={icon} />
        </span>
        {title}
      </h2>
      {issues.length === 0 ? (
        <p className={ui.muted}>{empty}</p>
      ) : (
        <div className={styles.blocks}>
          {issues.map((i) => {
            const list = samples[i.code];
            return (
              <article key={i.code} className={styles.block} aria-label={`${i.code} ${CHART_CODE_FINDINGS[i.code]}`}>
                <div className={styles.blockHead}>
                  <h3 className={styles.blockTitle}>
                    <code>{i.code}</code> {CHART_CODE_FINDINGS[i.code]}
                  </h3>
                  <span className={cx(ui.pill, i.severity === 'error' ? ui.error : ui.warn)}>{i.severity === 'error' ? 'Erro' : 'Alerta'}</span>
                  <button type="button" className={ui.numLink} aria-label={`${i.code}: ${n(i.count)} ocorrência(s)`} onClick={() => onOpenTable('chartIssues', { code: i.code })}>
                    {n(i.count)} ocorrência(s)
                  </button>
                  {!CHART_CODES_WITHOUT_ACCOUNTS.includes(i.code) && (
                    <button type="button" className={ui.link} onClick={() => onOpenTable('chartAccounts', { code: i.code })}>
                      Ver as contas no plano
                    </button>
                  )}
                </div>
                {list === undefined ? (
                  <p className={ui.muted}>Carregando…</p>
                ) : (
                  <ul className={styles.samples}>
                    {list.map((s, k) => {
                      const where = `${s.line === null ? 'arquivo' : `linha ${n(s.line)}`}${s.accounts ? ` · ${s.accounts}` : ''}`;
                      return (
                        <li key={k}>
                          {s.record !== null ? (
                            <button type="button" className={styles.sample} onClick={() => onOpenAccount(s.record!)}>
                              <span className={styles.sampleWhere}>{where}</span>
                              <span className={styles.sampleWhy}>{s.text}</span>
                            </button>
                          ) : (
                            <div className={styles.sample}>
                              <span className={styles.sampleWhere}>{where}</span>
                              <span className={styles.sampleWhy}>{s.text}</span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {i.count > SAMPLES && <p className={ui.muted}>Mostradas as {SAMPLES} primeiras; o número abre todas na tabela de ocorrências.</p>}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
