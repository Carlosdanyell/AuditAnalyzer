/**
 * Side panel of an account of the Plano de contas (docs/REGRAS_PLANO_DE_CONTAS.md, section 7), in the manner of the
 * side panel of a CT2 document (the common DetailPane): the answer of the `chartAccount` query — the row of the
 * workbook, its line in the file, the chain of superior accounts (each opens), the accounts right below it, the CVD
 * records and the validations that name it.
 */
import { useEffect, useState } from 'react';
import { ScrollBox } from '../../../components/ScrollBox';
import { DetailPane } from '../../../components/DetailPane';
import { Counters, DetailBlock, DetailGrid, DetailHeader, Fact, FactList, IssueList, type DetailTone } from '../../../components/DetailParts';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { count, formatDay, formatInteger } from '../../../shared/format';
import { CHART_CODE_FINDINGS, CHART_CVD_USE_LABELS, type ChartAccountDetail } from '../../../shared/modules/chartOfAccounts';
import type { WorkerClient } from '../../workerClient';
import styles from './ChartScreens.module.css';

const n = formatInteger;
const day = (d: number | null) => (d === null ? '—' : formatDay(d));

/** The content of the panel, without effects (rendered by the tests as static markup), on the common DetailParts. */
export function ChartAccountDetailView({ detail: d, titleId, onOpen }: { detail: ChartAccountDetail; titleId: string; onOpen: (index: number) => void }) {
  const errors = d.occurrences.filter((o) => o.severity === 'error').length;
  const alerts = d.occurrences.length - errors;
  const parent = d.path.length > 1 ? d.path[d.path.length - 2]! : null;
  const synthetic = d.type === 'Sintética';
  const badges: { label: string; tone: DetailTone }[] = [
    { label: d.type, tone: synthetic ? 'info' : 'neutral' },
    { label: d.level === null ? 'Sem nível' : `Nível ${d.level}`, tone: 'neutral' },
    { label: d.situation, tone: d.blocked ? 'error' : 'ok' },
    { label: d.balance, tone: 'neutral' },
    ...(errors > 0 ? [{ label: count(errors, 'erro', 'erros'), tone: 'error' as const }] : []),
    ...(alerts > 0 ? [{ label: count(alerts, 'alerta', 'alertas'), tone: 'warn' as const }] : []),
    ...(d.occurrences.length === 0 ? [{ label: 'Sem erros ou alertas', tone: 'ok' as const }] : []),
  ];
  return (
    <>
      <DetailHeader
        titleId={titleId}
        title={
          <>
            <span className={ui.srOnly}>{d.account} · </span>
            {d.description || '(sem descrição)'}
          </>
        }
        kicker={d.account}
        note={d.complement || undefined}
        badges={badges}
      >
        <nav className={styles.detailPath} aria-label="Estrutura da conta">
          {d.path.length === 0 ? (
            <span className={styles.fieldError}>Cadeia de contas superiores interrompida (conta superior inexistente ou ciclo): veja a tabela Ocorrências.</span>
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
      </DetailHeader>

      <DetailGrid>
        <DetailBlock title="Identificação" icon="hash">
          <FactList>
            <Fact label="Conta" mono>
              {d.account}
            </Fact>
            <Fact label="Conta superior" mono>
              {parent ? (
                <button type="button" className={ui.link} onClick={() => onOpen(parent.index)} title={parent.description}>
                  {d.parent}
                </button>
              ) : (
                d.parent || '—'
              )}
            </Fact>
            <Fact label="Cód. reduzido" mono>
              {d.reduced || '—'}
            </Fact>
            <Fact label="Dígito controle" mono>
              {d.dc || '—'}
            </Fact>
            <Fact label="Linha do arquivo" mono>
              {n(d.line)}
            </Fact>
          </FactList>
        </DetailBlock>

        <DetailBlock title="Classificação" icon="layers">
          <FactList>
            <Fact label="Tipo">{d.type}</Fact>
            <Fact label="Nível">{d.level === null ? 'sem nível' : d.level}</Fact>
            <Fact label="Natureza do saldo">{d.balance}</Fact>
            <Fact label="Natureza SPED">{d.sped || '—'}</Fact>
          </FactList>
        </DetailBlock>

        <DetailBlock title="Situação e datas" icon="calendar">
          <FactList>
            <Fact label="Situação" {...(d.blocked && { tone: 'error' as const })}>
              {d.situation}
            </Fact>
            <Fact label="Bloqueio início">{day(d.blockStart)}</Fact>
            <Fact label="Bloqueio fim">{day(d.blockEnd)}</Fact>
            <Fact label="Início existência">{day(d.existsFrom)}</Fact>
          </FactList>
        </DetailBlock>

        <DetailBlock title="Controles de lançamento" icon="sliders">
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
        </DetailBlock>

        <DetailBlock title="Plano referencial (ECD)" icon="flag" wide>
          {d.cvd.length === 0 ? (
            <p className={ui.muted}>Sem vínculo CVD para esta conta{synthetic ? '' : ' (alerta A02 para conta analítica)'}.</p>
          ) : (
            <ScrollBox>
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
            </ScrollBox>
          )}
        </DetailBlock>

        <DetailBlock title="Erros e alertas" icon="alert" wide>
          <IssueList
            empty="Nenhum erro ou alerta nesta conta."
            items={d.occurrences.map((o, k) => ({
              key: `${o.code}-${k}`,
              code: o.code,
              tone: o.severity === 'error' ? 'error' : 'warn',
              title: CHART_CODE_FINDINGS[o.code],
              text: o.text,
              where: o.line === null ? 'arquivo' : `linha ${n(o.line)}`,
            }))}
          />
        </DetailBlock>

        {(d.children.length > 0 || d.descendants.total > 0) && (
          <DetailBlock title="Contas abaixo" icon="table" wide>
            <Counters
              items={[
                { label: 'Todas', value: n(d.descendants.total) },
                { label: 'Sintéticas', value: n(d.descendants.synthetic) },
                { label: 'Analíticas', value: n(d.descendants.analytic) },
                { label: 'Logo abaixo', value: n(d.children.length) },
              ]}
            />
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
          </DetailBlock>
        )}
      </DetailGrid>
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
