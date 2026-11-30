/**
 * Side panel of an account of the Plano de contas (docs/REGRAS_PLANO_DE_CONTAS.md, section 7), in the manner of the
 * side panel of a CT2 document: a dialog over the screen with the answer of the `chartAccount` query — the row of the
 * workbook, its line in the file, the chain of superior accounts (each opens), the accounts right below it, the CVD
 * records and the validations that name it. Focus is trapped inside and given back to the element that opened it; Esc
 * closes.
 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { formatDay, formatInteger } from '../../../shared/format';
import { CHART_CVD_USE_LABELS, type ChartAccountDetail } from '../../../shared/modules/chartOfAccounts';
import type { WorkerClient } from '../../workerClient';
import styles from './ChartScreens.module.css';

const n = formatInteger;
const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
const day = (d: number | null) => (d === null ? '—' : formatDay(d));

/** The content of the panel, without effects (rendered by the tests as static markup). */
export function ChartAccountDetailView({ detail: d, titleId, onOpen }: { detail: ChartAccountDetail; titleId: string; onOpen: (index: number) => void }) {
  const facts: [string, string][] = [
    ['Linha do arquivo', n(d.line)],
    ['Nível', d.level === null ? 'sem nível' : String(d.level)],
    ['Tipo', d.type],
    ['Natureza do Saldo', d.balance],
    ['Conta Superior', d.parent || '—'],
    ['Cód. Reduzido', d.reduced || '—'],
    ['Natureza SPED', d.sped || '—'],
    ['Situação', d.situation],
    ['Bloqueio Início', day(d.blockStart)],
    ['Bloqueio Fim', day(d.blockEnd)],
    ['Início Existência', day(d.existsFrom)],
    ['Dígito Controle', d.dc || '—'],
    ...d.controls.map((c): [string, string] => [c.label, c.value || '—']),
  ];
  return (
    <>
      <div>
        <h2 id={titleId} className={styles.drawerTitle}>
          <span className={styles.mono}>{d.account}</span> · {d.description}
        </h2>
        {d.complement && <p className={ui.muted}>{d.complement}</p>}
      </div>

      <section aria-label="Estrutura">
        <h3 className={styles.subTitle}>Estrutura</h3>
        {d.path.length === 0 ? (
          <p className={ui.muted}>Cadeia de contas superiores interrompida (conta superior inexistente ou ciclo): veja os Achados.</p>
        ) : (
          <ol className={styles.path}>
            {d.path.map((p) => (
              <li key={p.index}>
                {p.index === d.index ? (
                  <strong className={styles.mono}>{p.account}</strong>
                ) : (
                  <button type="button" className={ui.link} title={p.description} onClick={() => onOpen(p.index)}>
                    {p.account}
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <dl className={styles.drawerFacts}>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={cx(label === 'Situação' && d.blocked && styles.fieldError)}>{value}</dd>
          </div>
        ))}
      </dl>

      <section aria-label="Vínculo com o plano referencial">
        <h3 className={styles.subTitle}>Plano referencial (CVD)</h3>
        {d.cvd.length === 0 ? (
          <p className={ui.muted}>Sem registro CVD para esta conta.</p>
        ) : (
          <div className={ui.scroll}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Linha</th>
                  <th className={styles.left}>Conta referencial</th>
                  <th className={styles.left}>Conta ref. superior</th>
                  <th>Cód. plano</th>
                  <th className={styles.left}>Uso</th>
                </tr>
              </thead>
              <tbody>
                {d.cvd.map((c) => (
                  <tr key={c.line}>
                    <td>{n(c.line)}</td>
                    <td className={cx(styles.left, styles.mono)}>{c.refAccount || '—'}</td>
                    <td className={cx(styles.left, styles.mono)}>{c.refParent || '—'}</td>
                    <td className={styles.mono}>{c.planCode || '—'}</td>
                    <td className={styles.left}>{CHART_CVD_USE_LABELS[c.use]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label="Erros e alertas da conta">
        <h3 className={styles.subTitle}>Erros e alertas</h3>
        {d.occurrences.length === 0 ? (
          <p className={ui.muted}>Nenhum erro ou alerta nesta conta.</p>
        ) : (
          <ul className={styles.samples}>
            {d.occurrences.map((o, k) => (
              <li key={k} className={styles.sample}>
                <span className={styles.sampleWhere}>
                  <span className={cx(ui.pill, o.severity === 'error' ? ui.error : ui.warn)}>{o.code}</span> {o.line === null ? 'arquivo' : `linha ${n(o.line)}`}
                </span>
                <span className={styles.sampleWhy}>{o.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {(d.children.length > 0 || d.descendants.total > 0) && (
        <section aria-label="Contas abaixo">
          <h3 className={styles.subTitle}>
            Contas abaixo: {n(d.descendants.total)} ({n(d.descendants.synthetic)} sintéticas, {n(d.descendants.analytic)} analíticas)
          </h3>
          <ul className={styles.samples}>
            {d.children.map((c) => (
              <li key={c.index}>
                <button type="button" className={styles.sample} onClick={() => onOpen(c.index)}>
                  <span className={styles.sampleWhere}>
                    {c.account} · {c.type}
                  </span>
                  <span className={styles.sampleWhy}>{c.description}</span>
                </button>
              </li>
            ))}
          </ul>
          {d.children.length < d.descendants.total && <p className={ui.muted}>Listadas as contas logo abaixo; "Ver a estrutura na tabela" mostra todas.</p>}
        </section>
      )}
    </>
  );
}

export function ChartAccountDialog({ client, index, onClose, onTree }: { client: WorkerClient; index: number; onClose: () => void; onTree: (index: number, account: string) => void }) {
  const [shown, setShown] = useState(index);
  const [detail, setDetail] = useState<ChartAccountDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => setShown(index), [index]);

  useEffect(() => {
    opener.current = document.activeElement;
    panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      const back = opener.current;
      if (back instanceof HTMLElement && back.isConnected) back.focus();
    };
  }, []);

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

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="chart-account-title" onKeyDown={onKeyDown}>
        <div className={styles.drawerBar}>
          <span className={ui.muted}>Conta</span>
          <span className={styles.drawerActions}>
            <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} disabled={!detail} onClick={() => detail && onTree(detail.index, detail.account)}>
              <Icon name="table" size={15} />
              Ver a estrutura na tabela
            </button>
            <button type="button" className={cx(ui.btn, ui.ghost, ui.sm, ui.iconBtn)} aria-label="Fechar os detalhes da conta" data-autofocus onClick={onClose}>
              <Icon name="x" size={16} />
            </button>
          </span>
        </div>
        <div className={styles.drawerBody}>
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
        </div>
      </div>
    </div>
  );
}
