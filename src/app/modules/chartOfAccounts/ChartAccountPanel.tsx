/**
 * Side panel of an account of the Plano de contas (docs/REGRAS_PLANO_DE_CONTAS.md, section 7), in the manner of the
 * side panel of a CT2 document (the common DetailPane): the answer of the `chartAccount` query — the row of the
 * workbook, its line in the file, the chain of superior accounts (each opens), the accounts right below it, the CVD
 * records and the validations that name it.
 */
import { useEffect, useState } from 'react';
import { DetailPane } from '../../../components/DetailPane';
import { Icon, type IconName } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatDay, formatInteger } from '../../../shared/format';
import { CHART_CODE_FINDINGS, CHART_CVD_USE_LABELS, type ChartAccountDetail } from '../../../shared/modules/chartOfAccounts';
import type { WorkerClient } from '../../workerClient';
import styles from './ChartScreens.module.css';

const n = formatInteger;
const day = (d: number | null) => (d === null ? '—' : formatDay(d));

/** A label and its value in a block of the panel. */
function Fact({ label, children, tone }: { label: string; children: React.ReactNode; tone?: 'error' | 'mono' }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd className={cx(tone === 'error' && styles.fieldError, tone === 'mono' && styles.mono)}>{children}</dd>
    </div>
  );
}

function Block({ title, icon, children, wide = false }: { title: string; icon: IconName; children: React.ReactNode; wide?: boolean }) {
  return (
    <section className={cx(styles.detailBlock, wide && styles.detailWide)} aria-label={title}>
      <h3 className={styles.detailTitle}>
        <Icon name={icon} size={15} />
        {title}
      </h3>
      {children}
    </section>
  );
}

/** The content of the panel, without effects (rendered by the tests as static markup). */
export function ChartAccountDetailView({ detail: d, titleId, onOpen }: { detail: ChartAccountDetail; titleId: string; onOpen: (index: number) => void }) {
  const errors = d.occurrences.filter((o) => o.severity === 'error').length;
  const alerts = d.occurrences.length - errors;
  const parent = d.path.length > 1 ? d.path[d.path.length - 2]! : null;
  const synthetic = d.type === 'Sintética';
  return (
    <>
      <header className={styles.detailHead}>
        <h2 id={titleId} className={styles.drawerTitle}>
          <span className={cx(styles.detailCode, styles.mono)}>{d.account}</span>
          {d.description || '(sem descrição)'}
        </h2>
        {d.complement && <p className={ui.muted}>{d.complement}</p>}
        <ul className={styles.badges} aria-label="Resumo da conta">
          <li className={cx(ui.pill, synthetic ? ui.info : ui.neutral)}>{d.type}</li>
          <li className={cx(ui.pill, ui.neutral)}>{d.level === null ? 'Sem nível' : `Nível ${d.level}`}</li>
          <li className={cx(ui.pill, d.blocked ? ui.error : ui.ok)}>{d.situation}</li>
          <li className={cx(ui.pill, ui.neutral)}>{d.balance}</li>
          {errors > 0 && <li className={cx(ui.pill, ui.error)}>{n(errors)} erro(s)</li>}
          {alerts > 0 && <li className={cx(ui.pill, ui.warn)}>{n(alerts)} alerta(s)</li>}
          {d.occurrences.length === 0 && <li className={cx(ui.pill, ui.ok)}>Sem erros ou alertas</li>}
        </ul>
      </header>

      <nav className={styles.detailPath} aria-label="Estrutura da conta">
        {d.path.length === 0 ? (
          <span className={styles.fieldError}>Cadeia de contas superiores interrompida (conta superior inexistente ou ciclo): veja a Análise.</span>
        ) : (
          <ol className={styles.path}>
            {d.path.map((p) => (
              <li key={p.index}>
                {p.index === d.index ? (
                  <strong className={styles.mono} aria-current="true">
                    {p.account}
                  </strong>
                ) : (
                  <button type="button" className={ui.link} title={p.description} onClick={() => onOpen(p.index)}>
                    <span className={styles.mono}>{p.account}</span>
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </nav>

      <div className={styles.detailGrid}>
        <Block title="Identificação" icon="hash">
          <dl className={styles.factList}>
            <Fact label="Conta" tone="mono">
              {d.account}
            </Fact>
            <Fact label="Conta superior" tone="mono">
              {parent ? (
                <button type="button" className={ui.link} onClick={() => onOpen(parent.index)} title={parent.description}>
                  {d.parent}
                </button>
              ) : (
                d.parent || '—'
              )}
            </Fact>
            <Fact label="Cód. reduzido" tone="mono">
              {d.reduced || '—'}
            </Fact>
            <Fact label="Dígito controle" tone="mono">
              {d.dc || '—'}
            </Fact>
            <Fact label="Linha do arquivo" tone="mono">
              {n(d.line)}
            </Fact>
          </dl>
        </Block>

        <Block title="Classificação" icon="layers">
          <dl className={styles.factList}>
            <Fact label="Tipo">{d.type}</Fact>
            <Fact label="Nível">{d.level === null ? 'sem nível' : d.level}</Fact>
            <Fact label="Natureza do saldo">{d.balance}</Fact>
            <Fact label="Natureza SPED">{d.sped || '—'}</Fact>
          </dl>
        </Block>

        <Block title="Situação e datas" icon="calendar">
          <dl className={styles.factList}>
            <Fact label="Situação" {...(d.blocked && { tone: 'error' as const })}>
              {d.situation}
            </Fact>
            <Fact label="Bloqueio início">{day(d.blockStart)}</Fact>
            <Fact label="Bloqueio fim">{day(d.blockEnd)}</Fact>
            <Fact label="Início existência">{day(d.existsFrom)}</Fact>
          </dl>
        </Block>

        <Block title="Controles de lançamento" icon="sliders">
          <ul className={styles.controls}>
            {d.controls.map((c) => {
              const yes = c.value === 'Sim';
              const no = c.value === 'Não';
              return (
                <li key={c.label}>
                  <span className={cx(styles.controlMark, yes && styles.controlYes)} aria-hidden="true">
                    <Icon name={yes ? 'check' : no ? 'x' : 'info'} size={13} strokeWidth={2.4} />
                  </span>
                  <span>{c.label}</span>
                  <strong>{c.value || '—'}</strong>
                </li>
              );
            })}
          </ul>
        </Block>

        <Block title="Plano referencial (ECD)" icon="flag" wide>
          {d.cvd.length === 0 ? (
            <p className={ui.muted}>Sem vínculo CVD para esta conta{synthetic ? '' : ' (alerta A02 para conta analítica)'}.</p>
          ) : (
            <div className={ui.scroll}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th className={styles.left}>Conta referencial</th>
                    <th className={styles.left}>Conta ref. superior</th>
                    <th>Cód. plano</th>
                    <th>Linha</th>
                    <th className={styles.left}>Uso</th>
                  </tr>
                </thead>
                <tbody>
                  {d.cvd.map((c) => (
                    <tr key={c.line}>
                      <td className={cx(styles.left, styles.mono)}>{c.refAccount || '—'}</td>
                      <td className={cx(styles.left, styles.mono)}>{c.refParent || '—'}</td>
                      <td className={styles.mono}>{c.planCode || '—'}</td>
                      <td>{n(c.line)}</td>
                      <td className={styles.left}>{CHART_CVD_USE_LABELS[c.use]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Block>

        <Block title="Erros e alertas" icon="alert" wide>
          {d.occurrences.length === 0 ? (
            <p className={ui.muted}>Nenhum erro ou alerta nesta conta.</p>
          ) : (
            <ul className={styles.issueList}>
              {d.occurrences.map((o, k) => (
                <li key={k} data-severity={o.severity}>
                  <span className={cx(ui.pill, o.severity === 'error' ? ui.error : ui.warn)}>{o.code}</span>
                  <span className={styles.issueText}>
                    <strong>{CHART_CODE_FINDINGS[o.code]}</strong>
                    <span>{o.text}</span>
                  </span>
                  <span className={styles.issueLine}>{o.line === null ? 'arquivo' : `linha ${n(o.line)}`}</span>
                </li>
              ))}
            </ul>
          )}
        </Block>

        {(d.children.length > 0 || d.descendants.total > 0) && (
          <Block title="Contas abaixo" icon="table" wide>
            <dl className={styles.counters}>
              <div>
                <dt>Todas</dt>
                <dd>{n(d.descendants.total)}</dd>
              </div>
              <div>
                <dt>Sintéticas</dt>
                <dd>{n(d.descendants.synthetic)}</dd>
              </div>
              <div>
                <dt>Analíticas</dt>
                <dd>{n(d.descendants.analytic)}</dd>
              </div>
              <div>
                <dt>Logo abaixo</dt>
                <dd>{n(d.children.length)}</dd>
              </div>
            </dl>
            <ul className={styles.childList}>
              {d.children.map((c) => (
                <li key={c.index}>
                  <button type="button" className={styles.childRow} onClick={() => onOpen(c.index)}>
                    <span className={styles.mono}>{c.account}</span>
                    <span className={styles.childName}>{c.description}</span>
                    <span className={cx(ui.pill, c.type === 'Sintética' ? ui.info : ui.neutral)}>{c.type}</span>
                    <Icon name="chevronRight" size={14} />
                  </button>
                </li>
              ))}
            </ul>
            {d.children.length < d.descendants.total && <p className={ui.muted}>Listadas as contas logo abaixo; "Ver a estrutura na tabela" mostra todas.</p>}
          </Block>
        )}
      </div>
    </>
  );
}

/** The detail of an account: asks the worker for it; a side panel over the screen (DetailPane, as the CT2 and the Conciliador). */
export function ChartAccountDialog({
  client,
  index,
  onClose,
  onTree,
}: {
  client: WorkerClient;
  index: number;
  onClose: () => void;
  onTree: (index: number, account: string) => void;
}) {
  const [shown, setShown] = useState(index);
  const [detail, setDetail] = useState<ChartAccountDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setShown(index), [index]);

  useEffect(() => {
    let current = true;
    setDetail(null);
    client
      .query({ type: 'chartAccount', index: shown })
      .then((answer) => current && (setDetail(answer.data), setError(null)))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [client, shown]);

  return (
    <DetailPane
      labelledBy="chart-account-title"
      kind="Conta"
      closeLabel="Fechar os detalhes da conta"
      onClose={onClose}
      bodyClassName={styles.drawerBody}
      actions={
        <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} disabled={!detail} onClick={() => detail && onTree(detail.index, detail.account)}>
          <Icon name="table" size={15} />
          Ver a estrutura na tabela
        </button>
      }
    >
      {error ? (
        <p className={cx(ui.alert, ui.error)} role="alert">
          <Icon name="xCircle" />
          <span>{error}</span>
        </p>
      ) : detail ? (
        <ChartAccountDetailView detail={detail} titleId="chart-account-title" onOpen={setShown} />
      ) : (
        <p className={ui.muted} id="chart-account-title">
          Carregando a conta…
        </p>
      )}
    </DetailPane>
  );
}
