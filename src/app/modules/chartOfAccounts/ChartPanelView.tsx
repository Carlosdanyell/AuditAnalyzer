/**
 * Visão geral of the Plano de contas (docs/REGRAS_PLANO_DE_CONTAS.md, section 7), in the manner of the CT2 one: the key
 * figures, the accounts by level and by SPED nature (synthetic × analytic) and the largest groups of the first two
 * levels. Every number opens the table with exactly those accounts; a group opens its account in the side panel.
 * Everything comes from the summary of the analysis (no query).
 */
import { cx } from '../../../components/cx';
import { Icon } from '../../../components/Icon';
import ui from '../../../components/ui.module.css';
import { formatInteger } from '../../../shared/format';
import type { ChartSummary, ChartTableFilter, ChartTableId } from '../../../shared/modules/chartOfAccounts';
import styles from './ChartScreens.module.css';

const n = formatInteger;

interface Props {
  summary: ChartSummary;
  onOpenTable: (table: ChartTableId, filter: ChartTableFilter) => void;
  onOpenAccount: (index: number) => void;
}

function Stat({ label, value, onOpen }: { label: string; value: number; onOpen?: () => void }) {
  return (
    <div className={styles.stat}>
      <dt>{label}</dt>
      <dd>
        {onOpen && value > 0 ? (
          <button type="button" className={ui.numLink} onClick={onOpen} aria-label={`${label}: ${n(value)}`}>
            {n(value)}
          </button>
        ) : (
          n(value)
        )}
      </dd>
    </div>
  );
}

function KindLegend() {
  return (
    <ul className={styles.legend} aria-label="Legenda: tipo da conta">
      <li>
        <span className={styles.swatch} data-kind="synthetic" aria-hidden="true" />
        Sintéticas
      </li>
      <li>
        <span className={styles.swatch} data-kind="analytic" aria-hidden="true" />
        Analíticas
      </li>
    </ul>
  );
}

/** One bar per item, split into synthetic and analytic; the width is relative to the largest total. */
function KindBars({ items }: { items: { key: string; label: string; total: number; synthetic: number; analytic: number; name: string; open: () => void }[] }) {
  const max = items.reduce((m, i) => Math.max(m, i.total), 0) || 1;
  return (
    <ul className={styles.bars}>
      {items.map((i) => {
        const other = i.total - i.synthetic - i.analytic;
        return (
          <li key={i.key}>
            <button type="button" className={styles.bar} aria-label={i.name} onClick={i.open}>
              <span className={styles.barLabel} title={i.label}>
                {i.label}
              </span>
              <span className={styles.barTrack} aria-hidden="true">
                {i.synthetic > 0 && <span className={styles.barPart} data-kind="synthetic" style={{ width: `${(i.synthetic / max) * 100}%` }} />}
                {i.analytic > 0 && <span className={styles.barPart} data-kind="analytic" style={{ width: `${(i.analytic / max) * 100}%` }} />}
                {other > 0 && <span className={styles.barPart} data-kind="other" style={{ width: `${(other / max) * 100}%` }} />}
              </span>
              <span className={styles.barValue}>
                {n(i.total)} ({n(i.synthetic)} / {n(i.analytic)})
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function ChartPanelView({ summary: s, onOpenTable, onOpenAccount }: Props) {
  const accounts = (filter: ChartTableFilter) => () => onOpenTable('chartAccounts', filter);
  return (
    <div className={cx(styles.view, ui.stagger)}>
      <section className={ui.card} aria-labelledby="chart-indicators">
        <h2 className={ui.cardTitle} id="chart-indicators">
          <span className={ui.cardIcon}>
            <Icon name="panel" />
          </span>
          Indicadores do plano
        </h2>
        <dl className={styles.stats}>
          <Stat label="Contas (CT1)" value={s.accounts} onOpen={accounts({})} />
          <Stat label="Sintéticas" value={s.synthetic} onOpen={accounts({ kind: 'synthetic' })} />
          <Stat label="Analíticas" value={s.analytic} onOpen={accounts({ kind: 'analytic' })} />
          {s.otherClass > 0 && <Stat label="Tipo fora do domínio" value={s.otherClass} onOpen={accounts({ kind: 'other' })} />}
          <Stat label="Bloqueadas" value={s.blocked} onOpen={accounts({ blocked: true })} />
          <Stat label="Ativas" value={s.active} onOpen={accounts({ blocked: false })} />
          <Stat label="Com conta referencial" value={s.withReference} onOpen={accounts({ linked: true })} />
          <Stat label="Sem conta referencial" value={s.accounts - s.withReference} onOpen={accounts({ linked: false })} />
          <Stat label="Registros CVD" value={s.cvdRecords} onOpen={() => onOpenTable('chartCvd', {})} />
          <Stat label="Devedoras" value={s.debit} />
          <Stat label="Credoras" value={s.credit} />
          <Stat label="Com descrição complementar" value={s.withComplement} />
        </dl>
      </section>

      <div className={styles.sides}>
        <section className={ui.card} aria-labelledby="chart-levels">
          <div className={ui.cardHead}>
            <h2 className={ui.cardTitle} id="chart-levels">
              <span className={ui.cardIcon}>
                <Icon name="layers" />
              </span>
              Contas por nível
            </h2>
          </div>
          <KindLegend />
          <KindBars
            items={[
              ...s.levels.map((l) => ({
                key: String(l.level),
                label: `Nível ${l.level}`,
                total: l.total,
                synthetic: l.synthetic,
                analytic: l.analytic,
                name: `Nível ${l.level}: ${n(l.total)} contas`,
                open: accounts({ level: l.level }),
              })),
              ...(s.withoutLevel > 0
                ? [
                    {
                      key: 'none',
                      label: 'Sem nível (E05/E06)',
                      total: s.withoutLevel,
                      synthetic: 0,
                      analytic: 0,
                      name: `Sem nível: ${n(s.withoutLevel)} contas`,
                      open: accounts({ noLevel: true }),
                    },
                  ]
                : []),
            ]}
          />
          <p className={ui.muted}>Nível = profundidade na cadeia de contas superiores (CT1_CTASUP). Clique numa barra para ver as contas.</p>
        </section>

        <section className={ui.card} aria-labelledby="chart-sped">
          <div className={ui.cardHead}>
            <h2 className={ui.cardTitle} id="chart-sped">
              <span className={ui.cardIcon}>
                <Icon name="table" />
              </span>
              Natureza SPED
            </h2>
          </div>
          <KindLegend />
          <KindBars
            items={s.sped.map((x) => ({
              key: x.code,
              label: x.label,
              total: x.count,
              synthetic: x.synthetic,
              analytic: x.analytic,
              name: `${x.label}: ${n(x.count)} contas`,
              open: accounts({ sped: x.code }),
            }))}
          />
        </section>
      </div>

      {s.groups.length > 0 && (
        <section className={ui.card} aria-labelledby="chart-groups">
          <div className={ui.cardHead}>
            <h2 className={ui.cardTitle} id="chart-groups">
              <span className={ui.cardIcon}>
                <Icon name="layers" />
              </span>
              Maiores grupos (níveis 1 e 2)
            </h2>
          </div>
          <div className={ui.scroll}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={styles.left}>Conta</th>
                  <th className={styles.left}>Descrição</th>
                  <th>Nível</th>
                  <th>Contas na estrutura</th>
                  <th>Analíticas abaixo</th>
                </tr>
              </thead>
              <tbody>
                {s.groups.map((g) => (
                  <tr key={g.index}>
                    <td className={cx(styles.left, styles.mono)}>
                      <button type="button" className={ui.numLink} onClick={() => onOpenAccount(g.index)} aria-label={`Abrir a conta ${g.account}`}>
                        {g.account}
                      </button>
                    </td>
                    <td className={styles.left}>{g.description}</td>
                    <td>{g.level}</td>
                    <td>
                      <button
                        type="button"
                        className={ui.numLink}
                        onClick={accounts({ under: g.index })}
                        aria-label={`Contas da estrutura de ${g.account}: ${n(g.descendants + 1)}`}
                      >
                        {n(g.descendants + 1)}
                      </button>
                    </td>
                    <td>{n(g.analytic)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
