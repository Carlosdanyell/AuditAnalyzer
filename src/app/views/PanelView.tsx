import { useEffect, useState, type ReactNode } from 'react';
import type {
  Category,
  CategoryPanel,
  IdentificationHint,
  OriginFilter,
  PanelData,
  PanelSettings,
  Period,
  PeriodPanel,
  TableFilter,
  TableId,
} from '../../shared/protocol';
import { ScrollBox } from '../../components/ScrollBox';
import { DateInput } from '../../components/DateInput';
import { count, formatCents, formatDay, formatInteger, weekdayName } from '../../shared/format';
import { PHASES, SEGREGATION_PT, balanceText, type Phase } from '../../shared/segregation';
import type { WorkerClient } from '../workerClient';
import { HolidaysEditor } from './HolidaysEditor';
import { ResultHighlights, ResultLevels, type ResultHighlight } from '../../components/AnalysisResult';
import { Icon, type IconName } from '../../components/Icon';
import { cfgr700AnalysisTests } from '../modules/cfgr700/analysisTests';
import { cx } from '../../components/cx';
import ui from '../../components/ui.module.css';
import styles from './PanelView.module.css';

/** Category order and series colors (the same in the tiles, the tables and the daily chart). */
const CATEGORIES: { id: Category; label: string; color: string; icon: IconName }[] = [
  { id: 'deleted', label: 'Excluídos', color: 'var(--series-deleted)', icon: 'trash' },
  { id: 'changed', label: 'Alterados', color: 'var(--series-changed)', icon: 'pen' },
  { id: 'unbalanced', label: 'Desbalanceados', color: 'var(--series-unbalanced)', icon: 'alert' },
  { id: 'posted', label: 'Postados', color: 'var(--series-posted)', icon: 'sheet' },
];

const n = formatInteger;
const samePeriod = (a: Period, b: Period) => a.startDay === b.startDay && a.endDay === b.endDay;

/**
 * The period of the panel: a preset (the user's too) or dates, with "Personalizado" once a date is typed. Shared by the
 * Visão geral and the list of the Análise of the CFGR700 (flow revision of 25/11/2026).
 */
/** `bar`: the three fields in one line, as a filter of the bar of the Análise (26/11/2026). */
export function PeriodFields({ data, onPeriod, bar = false }: { data: Pick<PanelData, 'presets' | 'period'>; onPeriod: (period: Period) => void; bar?: boolean }) {
  const [custom, setCustom] = useState(false);
  const matching = data.presets.find((p) => samePeriod(p.period, data.period))?.id;
  const preset = custom || !matching ? 'custom' : matching;
  const fields = (
    <>
      <label className={cx(ui.field, styles.periodField)}>
        Período
        <select
          className={ui.input}
          value={preset}
          onChange={(e) => {
            const p = data.presets.find((x) => x.id === e.target.value);
            setCustom(!p);
            if (p) onPeriod(p.period);
          }}
        >
          {data.presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} ({formatDay(p.period.startDay)} a {formatDay(p.period.endDay)})
            </option>
          ))}
          <option value="custom">Personalizado</option>
        </select>
      </label>
      <label className={ui.field}>
        De
        <DateInput
          className={ui.input}
          value={data.period.startDay}
          onCommit={(day) => {
            if (day !== null) {
              setCustom(true);
              onPeriod({ startDay: day, endDay: Math.max(day, data.period.endDay) });
            }
          }}
        />
      </label>
      <label className={ui.field}>
        Até
        <DateInput
          className={ui.input}
          value={data.period.endDay}
          onCommit={(day) => {
            if (day !== null) {
              setCustom(true);
              onPeriod({ startDay: Math.min(day, data.period.startDay), endDay: day });
            }
          }}
        />
      </label>
    </>
  );
  return bar ? (
    <span className={styles.periodBar} title="Pela data do evento; vale também para a Visão geral.">
      {fields}
    </span>
  ) : (
    fields
  );
}

const UNBALANCED = 'signal:unbalancedDocuments';

const highlight = (key: string, label: string, value: number, tone: 'error' | 'warning', description: string, open: () => void): ResultHighlight => ({
  key,
  label,
  value: formatInteger(value),
  tone: value > 0 ? tone : undefined,
  description,
  name: `${label}: ${count(value, 'documento', 'documentos')}`,
  onOpen: value > 0 ? open : null,
});

/**
 * The result of the analysis of the period (second flow revision of 26/11/2026), first after the period: the flags that
 * need action (the unbalanced documents and the pending justifications large, each opening its list) and the exceptions
 * of the posted phase (Alerta), the other flags and the segregated results (Informativo, folded). A flag with a table opens the Análise with exactly its rows; the others show their text.
 */
function Result({
  data,
  range,
  balanceType,
  onOpenTable,
  onOpenJustifications,
}: {
  data: PanelData;
  range: string;
  balanceType: BalanceType;
  onOpenTable: OpenTable;
  onOpenJustifications: OpenTable;
}) {
  const tests = cfgr700AnalysisTests(data, balanceType);
  const found = tests.filter((t) => t.count > 0).length;
  // The three figures of the highlight, each the total of the list it opens (the tests below keep the others).
  const unbalanced = tests.find((t) => t.key === UNBALANCED);
  const highlights: ResultHighlight[] = [
    ...(unbalanced?.request
      ? [highlight(unbalanced.key, unbalanced.label, unbalanced.count, 'error', unbalanced.description, () => onOpenTable(unbalanced.request!.table, unbalanced.request!.filter))]
      : []),
    highlight('deleted', 'Exclusões sem justificativa', data.coverage.deleted.pending, 'warning', 'Documentos excluídos no período ainda sem justificativa.', () =>
      onOpenJustifications('deletionJustifications', { category: 'deleted', period: data.period, status: 'pending' }),
    ),
    highlight('changed', 'Alterações sem justificativa', data.coverage.changed.pending, 'warning', 'Documentos alterados no período ainda sem justificativa.', () =>
      onOpenJustifications('changeJustifications', { category: 'changed', period: data.period, status: 'pending' }),
    ),
  ];
  const others = tests.filter((t) => t.key !== UNBALANCED);
  return (
    <section className={cx(ui.card, styles.result)} aria-labelledby="cfgr700-result">
      <div className={ui.cardHead}>
        <div>
          <h2 className={ui.cardTitle} id="cfgr700-result">
            <span className={ui.cardIcon}>
              <Icon name="flag" />
            </span>
            Resultado da análise
          </h2>
          <p className={ui.sub}>{range}</p>
        </div>
        <span className={ui.muted}>
          {formatInteger(found)} com ocorrência · {formatInteger(tests.length - found)} sem ocorrência
        </span>
      </div>
      <ResultHighlights label="O que ver primeiro" items={highlights} />
      <ResultLevels
        items={others.map((t) => ({ ...t, onOpen: t.request ? () => onOpenTable(t.request!.table, t.request!.filter) : null }))}
        empty="Nenhuma sinalização que exija ação e nenhuma exceção da fase postada no período."
      />
    </section>
  );
}

export interface OpenTable {
  (table: TableId, filter: TableFilter): void;
}

/** Geral = overall analysis (sections 4–12); Segregado = the same numbers split by balance type (section 13). */
export type PanelMode = 'general' | 'segregated';

type BalanceType = { field: string; expectedFrom: string; expectedTo: string };

interface PanelViewProps {
  client: WorkerClient;
  scope: number;
  onOpenTable: OpenTable;
  /** Saves the user's presets and holidays; resolves with whether they were saved on this computer. */
  onSettingsChange: (settings: PanelSettings) => Promise<boolean>;
  onOpenJustifications: OpenTable;
  /** Changing it reloads the panel (e.g. after a justification is saved). */
  refreshKey?: number;
  /** Switches the scope keeping the period given (the workspace carries it). */
  onScopeChange?: (scope: number, keep: Period) => void;
  /** The period and the cutoff day chosen (null = the default of the worker); kept by the workspace, shared with the Análise. */
  period: Period | null;
  onPeriod: (period: Period) => void;
  cutoffDay: number | null;
  onCutoff: (day: number) => void;
  /** Audited table (configuration), named in the guidance texts. */
  table?: string;
  /** Configured balance types (section 13), shown in the phase names. */
  balanceType?: BalanceType;
  mode?: PanelMode;
  onModeChange?: (mode: PanelMode) => void;
}

export function PanelView({
  client,
  scope,
  onOpenTable,
  onSettingsChange,
  onOpenJustifications,
  refreshKey = 0,
  onScopeChange,
  table = 'CT2',
  balanceType = { field: 'CT2_TPSALD', expectedFrom: '9', expectedTo: '1' },
  mode: modeProp,
  onModeChange,
  period,
  onPeriod,
  cutoffDay,
  onCutoff,
}: PanelViewProps) {
  const [ownMode, setOwnMode] = useState<PanelMode>('general');
  const mode = modeProp ?? ownMode;
  const setMode = (m: PanelMode) => (onModeChange ? onModeChange(m) : setOwnMode(m));
  const [data, setData] = useState<PanelData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true);
    client
      .query({ type: 'panel', scope, period, cutoffDay })
      .then((answer) => {
        if (!current) return;
        setData(answer.data);
        setError(null);
      })
      .catch((e: Error) => current && setError(e.message))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [client, scope, period, cutoffDay, version, refreshKey]);

  async function changeSettings(settings: PanelSettings): Promise<boolean> {
    const saved = await onSettingsChange(settings);
    setVersion((v) => v + 1);
    return saved;
  }

  if (error)
    return (
      <p className={cx(ui.alert, ui.error)} role="alert">
        <Icon name="xCircle" />
        <span>{error}</span>
      </p>
    );
  if (!data)
    return (
      <p className={cx(ui.alert, ui.info)}>
        <span className={ui.spinner} />
        <span>Carregando a visão geral…</span>
      </p>
    );

  const open = (table: TableId, category: Category, origin?: OriginFilter) =>
    onOpenTable(table, { category, period: data.period, ...(origin && { origin }) });
  const range = `${formatDay(data.period.startDay)} a ${formatDay(data.period.endDay)}`;

  return (
    <div className={cx(styles.view, loading && styles.loading)}>
      <section className={cx(ui.card, styles.controls)} aria-label="Filtros da visão geral">
        <div className={styles.filters}>
          <PeriodFields data={data} onPeriod={onPeriod} />
          <label className={ui.field}>
            Data de corte (competência)
            <DateInput
              className={ui.input}
              value={data.cutoffDay}
              onCommit={(day) => {
                if (day !== null) onCutoff(day);
              }}
            />
          </label>
          <div className={styles.modeField}>
            <span id="panel-mode">Análise</span>
            <div className={ui.segmented} role="radiogroup" aria-labelledby="panel-mode">
              {(
                [
                  ['general', 'Geral'],
                  ['segregated', 'Segregado'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={mode === id}
                  className={mode === id ? ui.segmentActive : ui.segment}
                  onClick={() => setMode(id)}
                  title={id === 'general' ? 'Análise geral (seções 4 a 12)' : 'Os mesmos números separados pelo tipo de saldo no momento de cada evento'}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {loading && (
            <span className={cx(ui.pill, ui.info, styles.updating)}>
              <span className={ui.spinner} />
              Atualizando
            </span>
          )}
        </div>
        <p className={ui.note}>
          <Icon name="filter" size={13} /> Filtro pela data do evento (inclusão, alteração ou exclusão), não pela data contábil.
        </p>
        <Settings data={data} onChange={changeSettings} />
      </section>

      <Result data={data} range={range} balanceType={balanceType} onOpenTable={onOpenTable} onOpenJustifications={onOpenJustifications} />

      {mode === 'segregated' ? (
        <Segregated data={data} range={range} table={table} balanceType={balanceType} onOpenTable={onOpenTable} />
      ) : (
      <section className={ui.card}>
        <div className={ui.cardHead}>
          <div>
            <h2 className={ui.cardTitle}>Categorias por origem</h2>
            <p className={ui.sub}>{range}</p>
          </div>
          <span className={cx(ui.pill, ui.info)}>
            <Icon name="arrowRight" size={13} />
            Clique num número para abrir a tabela
          </span>
        </div>
        <ScrollBox>
          <table className={cx(ui.table, styles.matrix)}>
            <thead>
              <tr>
                <th rowSpan={2}>
              <span className={ui.srOnly}>Categoria</span>
            </th>
                <th colSpan={3} className={styles.group}>
                  Manual
                </th>
                <th colSpan={3} className={styles.group}>
                  Automático
                </th>
                <th rowSpan={2}>Documentos mistos</th>
                <th rowSpan={2} className={styles.totalCol}>
                  Total de documentos
                </th>
                <th rowSpan={2}>Não identificados</th>
              </tr>
              <tr>
                <th>Lançamentos</th>
                <th>Documentos</th>
                <th>Valor debitado</th>
                <th>Lançamentos</th>
                <th>Documentos</th>
                <th>Valor debitado</th>
              </tr>
            </thead>
            <tbody>
              {CATEGORIES.map(({ id, label, color }) => {
                const c = data.panel[id];
                const lines = id === 'deleted' ? 'deletions' : 'baseRows';
                const docs = id === 'unbalanced' ? 'unbalanced' : 'documents';
                return (
                  <tr key={id}>
                    <th scope="row">
                      <span className={styles.dot} style={{ background: color }} aria-hidden="true" />
                      {label}
                    </th>
                    <Num value={c.manual.lines} onClick={() => open(lines, id, 'manual')} />
                    <Num value={c.manual.documents} onClick={() => open(docs, id, 'manual')} />
                    <td className={styles.money}>{formatCents(c.manual.debitCents)}</td>
                    <Num value={c.automatic.lines} onClick={() => open(lines, id, 'automatic')} />
                    <Num value={c.automatic.documents} onClick={() => open(docs, id, 'automatic')} />
                    <td className={styles.money}>{formatCents(c.automatic.debitCents)}</td>
                    <Num value={c.mixedDocuments} onClick={() => open(docs, id, 'mixed')} />
                    <Num value={c.totalDocuments} onClick={() => open(docs, id)} strong />
                    <Num value={c.unidentifiedLines} onClick={() => open('baseRows', id, 'unidentified')} />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollBox>
        <p className={ui.note}>
          Documentos são contados no período do primeiro evento; alterações, pela data de cada arquivo.
        </p>
      </section>
      )}

      <div className={styles.split}>
        <section className={ui.card}>
          <h2 className={ui.cardTitle}>Cobertura das justificativas</h2>
          <Coverage data={data} onOpen={onOpenJustifications} />
        </section>

        {data.identification && (
          <section className={ui.card}>
            <h2 className={ui.cardTitle}>Registros alterados sem documento</h2>
            <IdentificationNote
              hint={data.identification}
              table={table}
              onShowRecords={() => open('baseRows', 'changed', 'unidentified')}
              onShowConsolidated={onScopeChange && data.identification.recoverable ? () => onScopeChange(data.identification!.recoverable!.scope, data.period) : undefined}
            />
          </section>
        )}
      </div>

      <section className={ui.card}>
        <div className={ui.cardHead}>
          <div>
            <h2 className={ui.cardTitle}>Movimento diário</h2>
            <p className={ui.sub}>Lançamentos por dia do evento, no log completo</p>
          </div>
        </div>
        <Daily data={data} />
      </section>

      <details className={cx(ui.card, styles.fold)}>
        <summary>
          <Icon name="chevronRight" size={18} />
          <h2 className={ui.cardTitle}>Período × demais dias × log completo</h2>
        </summary>
        <Comparison data={data} />
      </details>

      <details className={cx(ui.card, styles.fold)} open={!data.compositionMatches}>
        <summary>
          <Icon name="chevronRight" size={18} />
          <h2 className={ui.cardTitle}>
            Composição por data contábil
            <span className={cx(ui.pill, data.compositionMatches ? ui.ok : ui.error)}>
              <Icon name={data.compositionMatches ? 'check' : 'x'} size={13} strokeWidth={2.6} />
              {data.compositionMatches ? 'fecha com as categorias' : 'não fecha com as categorias'}
            </span>
          </h2>
          <span className={ui.sub}>Corte em {formatDay(data.cutoffDay)}</span>
        </summary>
        <Composition data={data} />
        <p className={ui.note}>
          Data de corte usada: {formatDay(data.cutoffDay)} (padrão: último dia do mês do primeiro evento; editável acima). Este valor é
          registrado na aba Rastreabilidade da exportação.
        </p>
      </details>
    </div>
  );
}

/** What to do about changed records without a document (docs/REGRAS_CFGR700.md, section 10). */
function IdentificationNote({
  hint,
  table,
  onShowRecords,
  onShowConsolidated,
}: {
  hint: IdentificationHint;
  table: string;
  onShowRecords: () => void;
  onShowConsolidated: (() => void) | undefined;
}) {
  const why =
    'O relatório traz só o campo alterado ("Exclui campos não alterados = Sim"); a data, o lote e o documento vêm da inclusão do lançamento.';
  const rec = hint.recoverable;
  const rest = hint.records - (rec?.records ?? 0);
  return (
    <div className={styles.hint} role="note">
      <span className={styles.hintIcon} aria-hidden="true">
        <Icon name="search" size={18} />
      </span>
      <div className={styles.hintBody}>
        <p>
          <strong>{count(hint.records, 'registro alterado', 'registros alterados')} no período sem documento identificado.</strong> {why}
        </p>
        {rec && rec.records > 0 && (
          <p>
            {n(rec.records)} deles ({count(rec.documents, 'documento', 'documentos')}) são identificados no escopo Consolidado, porque a inclusão está em outro
            arquivo carregado.
          </p>
        )}
        {hint.loadedFiles === 1 ? (
          <p>
            A inclusão desses lançamentos não está neste arquivo. Para identificar os documentos, faça uma <strong>Nova análise</strong>{' '}
            carregando também a extração anterior (a que contém a inclusão), ou consulte a {table} pelo Recno.
          </p>
        ) : (
          rest > 0 && (
            <p>
              {rec ? `Os demais ${n(rest)}` : 'Eles'} foram lançados antes do início das extrações carregadas: a inclusão não está em nenhum
              arquivo. Carregue também uma extração anterior ou consulte a {table} pelo Recno.
            </p>
          )
        )}
        <div className={styles.hintActions}>
          {rec && rec.records > 0 && onShowConsolidated && (
            <button type="button" className={cx(ui.btn, ui.primary, ui.sm)} onClick={onShowConsolidated}>
              Ver no Consolidado (mesmo período)
            </button>
          )}
          <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} onClick={onShowRecords}>
            Ver os registros sem documento na base de linhas
          </button>
        </div>
      </div>
    </div>
  );
}

/** A count that opens the table with exactly those rows; zero is plain text. */
function NumLink({ value, onClick, strong }: { value: number; onClick: () => void; strong?: boolean | undefined }) {
  return value === 0 ? (
    <span className={ui.zero}>0</span>
  ) : (
    <button type="button" className={cx(ui.numLink, strong && styles.strong)} onClick={onClick}>
      {n(value)}
    </button>
  );
}

function Num({ value, onClick, strong }: { value: number; onClick: () => void; strong?: boolean }) {
  return (
    <td className={strong ? styles.totalCol : undefined}>
      <NumLink value={value} onClick={onClick} strong={strong} />
    </td>
  );
}

const lines = (c: CategoryPanel) => c.manual.lines + c.automatic.lines + c.unidentifiedLines;
const value = (c: CategoryPanel) => c.manual.debitCents + c.automatic.debitCents;

function CategoryHead({ id, label }: { id: Category; label: string }) {
  const color = CATEGORIES.find((c) => c.id === id)!.color;
  return (
    <th scope="row">
      <span className={styles.dot} style={{ background: color }} aria-hidden="true" />
      {label}
    </th>
  );
}

function Comparison({ data }: { data: PanelData }) {
  const cols: [string, PeriodPanel][] = [
    ['Período', data.panel],
    ['Demais dias', data.otherDays],
    ['Log completo', data.full],
  ];
  return (
    <ScrollBox>
      <table className={cx(ui.table, styles.matrix)}>
        <thead>
          <tr>
            <th rowSpan={2}>
              <span className={ui.srOnly}>Categoria</span>
            </th>
            {cols.map(([label]) => (
              <th key={label} colSpan={3} className={styles.group}>
                {label}
              </th>
            ))}
          </tr>
          <tr>
            {cols.map(([label]) => [
              <th key={`${label}-l`}>Lançamentos</th>,
              <th key={`${label}-d`}>Documentos</th>,
              <th key={`${label}-v`}>Valor debitado</th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {CATEGORIES.map(({ id, label }) => (
            <tr key={id}>
              <CategoryHead id={id} label={label} />
              {cols.map(([col, p]) => [
                <td key={`${col}-l`} className={styles.groupStart}>
                  {n(lines(p[id]))}
                </td>,
                <td key={`${col}-d`}>{n(p[id].totalDocuments)}</td>,
                <td key={`${col}-v`} className={styles.money}>
                  {formatCents(value(p[id]))}
                </td>,
              ])}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}

function Composition({ data }: { data: PanelData }) {
  const unreadable = CATEGORIES.some(({ id }) => data.composition[id].unreadableDate.lines > 0);
  const buckets: [string, 'upToCutoff' | 'afterCutoff' | 'unreadableDate'][] = [
    [`Até ${formatDay(data.cutoffDay)}`, 'upToCutoff'],
    [`Após ${formatDay(data.cutoffDay)}`, 'afterCutoff'],
    ...(unreadable ? ([['Data contábil ilegível', 'unreadableDate']] as [string, 'unreadableDate'][]) : []),
  ];
  return (
    <ScrollBox>
      <table className={cx(ui.table, styles.matrix)}>
        <thead>
          <tr>
            <th rowSpan={2}>
              <span className={ui.srOnly}>Categoria</span>
            </th>
            {buckets.map(([label]) => (
              <th key={label} colSpan={3} className={styles.group}>
                {label}
              </th>
            ))}
            <th rowSpan={2}>Sem identificação</th>
          </tr>
          <tr>
            {buckets.map(([label]) => [
              <th key={`${label}-l`}>Lançamentos</th>,
              <th key={`${label}-d`}>Documentos</th>,
              <th key={`${label}-v`}>Valor debitado</th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {CATEGORIES.map(({ id, label }) => {
            const c = data.composition[id];
            return (
              <tr key={id}>
                <CategoryHead id={id} label={label} />
                {buckets.map(([b, key]) => [
                  <td key={`${b}-l`} className={styles.groupStart}>
                    {n(c[key].lines)}
                  </td>,
                  <td key={`${b}-d`}>{n(c[key].documents)}</td>,
                  <td key={`${b}-v`} className={styles.money}>
                    {formatCents(c[key].debitCents)}
                  </td>,
                ])}
                <td>{n(c.unidentifiedLines)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollBox>
  );
}

const SERIES: { key: 'posted' | 'deleted' | 'changed'; label: string; color: string }[] = [
  { key: 'posted', label: 'Postados', color: 'var(--series-posted)' },
  { key: 'deleted', label: 'Excluídos', color: 'var(--series-deleted)' },
  { key: 'changed', label: 'Alterados', color: 'var(--series-changed)' },
];

/** Round axis maximum (1, 2 or 5 × 10^k) and its ticks. */
function axis(max: number): number[] {
  const rough = Math.max(1, max) / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= rough)!;
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let t = 0; t <= top + step / 2; t += step) ticks.push(Math.round(t));
  return ticks;
}

function Daily({ data }: { data: PanelData }) {
  const [hover, setHover] = useState<number | null>(null);
  const inPeriod = (day: number) => day >= data.period.startDay && day <= data.period.endDay;
  const totals = data.daily.map((d) => d.posted + d.deleted + d.changed);
  const ticks = axis(Math.max(0, ...totals));
  const top = ticks[ticks.length - 1]!;
  const every = Math.max(1, Math.ceil(data.daily.length / 16));
  const active = hover === null ? null : data.daily[hover];

  if (data.daily.length === 0) return <p className={ui.note}>Nenhum evento no log.</p>;

  return (
    <div className={styles.daily}>
      <div className={styles.legend}>
        {SERIES.map((s) => (
          <span key={s.key}>
            <i style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        <span>
          <i className={styles.periodSwatch} />
          Período selecionado
        </span>
      </div>

      <div className={styles.chart}>
        <div className={styles.yAxis} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ bottom: `${(t / top) * 100}%` }}>
              {n(t)}
            </span>
          ))}
        </div>
        <div
          className={styles.plot}
          onPointerLeave={() => setHover(null)}
          tabIndex={0}
          role="group"
          aria-label="Gráfico do movimento diário. Use as setas para percorrer os dias."
          onFocus={(e) => e.target === e.currentTarget && hover === null && setHover(data.daily.length - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            const last = data.daily.length - 1;
            const next =
              e.key === 'ArrowLeft' ? Math.max(0, (hover ?? 0) - 1)
              : e.key === 'ArrowRight' ? Math.min(last, (hover ?? -1) + 1)
              : e.key === 'Home' ? 0
              : e.key === 'End' ? last
              : null;
            if (next === null) return;
            e.preventDefault();
            setHover(next);
          }}
        >
          {ticks.map((t) => (
            <span key={t} className={styles.gridline} style={{ bottom: `${(t / top) * 100}%` }} aria-hidden="true" />
          ))}
          {data.daily.map((d, i) => {
            const weekend = ['sáb', 'dom'].includes(weekdayName(d.day));
            const total = totals[i]!;
            return (
              <div
                key={d.day}
                className={cx(styles.column, inPeriod(d.day) && styles.columnInPeriod, hover === i && styles.columnHover)}
                onPointerEnter={() => setHover(i)}
                aria-hidden="true"
              >
                <span className={styles.stack} style={{ height: `${(total / top) * 100}%`, animationDelay: `${Math.min(i * 14, 420)}ms` }}>
                  {SERIES.map((s) =>
                    d[s.key] > 0 ? <span key={s.key} style={{ flexGrow: d[s.key], background: s.color }} /> : null,
                  )}
                </span>
                <span className={cx(styles.xLabel, weekend && styles.weekendLabel)} aria-hidden="true">
                  {i % every === 0 ? formatDay(d.day).slice(0, 5) : ''}
                </span>
              </div>
            );
          })}
          <span className={ui.srOnly} aria-live="polite">
            {active
              ? `${formatDay(active.day)} (${weekdayName(active.day)}): ${n(active.posted)} postados, ${n(active.deleted)} excluídos, ${n(active.changed)} alterados, ${n(active.events)} eventos`
              : ''}
          </span>
          {active && hover !== null && (
            <div
              className={styles.tooltip}
              style={{ left: `${((hover + 0.5) / data.daily.length) * 100}%` }}
              data-side={hover >= data.daily.length / 2 ? 'left' : 'right'}
              aria-hidden="true"
            >
              <strong>
                {formatDay(active.day)} <span>{weekdayName(active.day)}</span>
              </strong>
              {SERIES.map((s) => (
                <span key={s.key} className={styles.tipRow}>
                  <i style={{ background: s.color }} />
                  <b>{n(active[s.key])}</b> {s.label.toLowerCase()}
                </span>
              ))}
              <span className={styles.tipRow}>
                <i className={styles.tipEvents} />
                <b>{n(active.events)}</b> eventos
              </span>
            </div>
          )}
        </div>
      </div>

      <details className={styles.tableToggle}>
        <summary>
          <Icon name="table" size={15} />
          Ver como tabela
        </summary>
        <ScrollBox>
          <table className={cx(ui.table, styles.dailyTable)}>
            <thead>
              <tr>
                <th>Dia</th>
                <th>Postados</th>
                <th>Excluídos</th>
                <th>Alterados</th>
                <th>Eventos</th>
              </tr>
            </thead>
            <tbody>
              {data.daily.map((d) => {
                const weekend = ['sáb', 'dom'].includes(weekdayName(d.day));
                return (
                  <tr key={d.day} className={cx(inPeriod(d.day) && styles.inPeriod, weekend && styles.weekend)}>
                    <th scope="row">
                      {formatDay(d.day)} <span className={ui.muted}>{weekdayName(d.day)}</span>
                    </th>
                    <td>{n(d.posted)}</td>
                    <td>{n(d.deleted)}</td>
                    <td>{n(d.changed)}</td>
                    <td>{n(d.events)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollBox>
        <p className={ui.note}>Linhas destacadas: dias dentro do período selecionado.</p>
      </details>
    </div>
  );
}

function Settings({ data, onChange }: { data: PanelData; onChange: (s: PanelSettings) => Promise<boolean> }) {
  const [label, setLabel] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const { periodPresets, holidays } = data.settings;

  async function save(next: PanelSettings, done: string) {
    const saved = await onChange(next);
    setStatus(saved ? done : 'Não foi possível salvar neste computador; vale apenas nesta sessão.');
  }

  return (
    <details className={styles.settings}>
      <summary>
        <Icon name="chevronRight" size={15} />
        Atalhos e feriados ({count(periodPresets.length, 'atalho', 'atalhos')}, {count(holidays.length, 'feriado', 'feriados')})
      </summary>
      <div className={styles.settingsBody}>
        <div>
          <h3>
            <Icon name="calendar" size={15} /> Atalhos próprios
          </h3>
          <form
            className={styles.inline}
            onSubmit={(e) => {
              e.preventDefault();
              if (!label.trim()) return;
              void save(
                {
                  holidays,
                  periodPresets: [
                    ...periodPresets,
                    { label: label.trim(), start: formatDay(data.period.startDay), end: formatDay(data.period.endDay) },
                  ],
                },
                'Atalho salvo neste computador.',
              );
              setLabel('');
            }}
          >
            <input className={ui.input} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Nome do atalho" aria-label="Nome do atalho" />
            <button type="submit" className={cx(ui.btn, ui.secondary, ui.sm)} disabled={!label.trim()}>
              Salvar o período atual ({formatDay(data.period.startDay)} a {formatDay(data.period.endDay)})
            </button>
          </form>
          {periodPresets.length > 0 && (
            <ul className={styles.items}>
              {periodPresets.map((p, i) => (
                <li key={`${p.label}-${i}`}>
                  <span>
                    {p.label} <span className={ui.muted}>({p.start} a {p.end})</span>
                  </span>
                  <button
                    type="button"
                    className={cx(ui.btn, ui.ghost, ui.sm, styles.removeItem)}
                    aria-label={`Remover o atalho ${p.label}`}
                    onClick={() => void save({ holidays, periodPresets: periodPresets.filter((_, j) => j !== i) }, 'Atalho removido.')}
                  >
                    Remover
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3>
            <Icon name="flag" size={15} /> Feriados
          </h3>
          <HolidaysEditor holidays={holidays} onChange={(next) => onChange({ periodPresets, holidays: next })} />
          <p className={ui.note}>
            Valem para todas as análises, como na aba Geral da Configuração. Nos alertas de cobertura da reconciliação, passam a valer na próxima
            análise.
          </p>
        </div>
        {status && (
          <p className={cx(ui.alert, ui.info, styles.settingsStatus)}>
            <Icon name="check" size={16} />
            {status}
          </p>
        )}
      </div>
    </details>
  );
}

function Coverage({ data, onOpen }: { data: PanelData; onOpen: OpenTable }) {
  const rows: { id: 'deleted' | 'changed'; label: string; table: TableId; color: string }[] = [
    { id: 'deleted', label: 'Excluídos', table: 'deletionJustifications', color: 'var(--series-deleted)' },
    { id: 'changed', label: 'Alterados', table: 'changeJustifications', color: 'var(--series-changed)' },
  ];
  const r = 30;
  const length = 2 * Math.PI * r;
  return (
    <>
      <div className={styles.coverage}>
        {rows.map(({ id, label, table, color }) => {
          const c = data.coverage[id];
          const share = c.total === 0 ? 0 : c.justified / c.total;
          const open = (status?: 'pending' | 'justified' | 'moved') =>
            onOpen(table, { category: id, period: data.period, ...(status && { status }) });
          const stats: { label: string; value: number; status?: 'pending' | 'justified' | 'moved' }[] = [
            { label: 'Documentos no período', value: c.total },
            { label: 'Justificados', value: c.justified, status: 'justified' },
            { label: 'Movimentados após a justificativa', value: c.moved, status: 'moved' },
            { label: 'Pendentes', value: c.pending, status: 'pending' },
          ];
          return (
            <div key={id} className={styles.coverageItem}>
              <div className={styles.coverageTop}>
                <span className={styles.ringBox}>
                  <svg viewBox="0 0 76 76" className={styles.ring} aria-hidden="true">
                    <circle cx="38" cy="38" r={r} />
                    {share > 0 && <circle cx="38" cy="38" r={r} style={{ stroke: color }} strokeDasharray={`${length * share} ${length}`} />}
                  </svg>
                  <span className={styles.ringValue}>{c.total === 0 ? '—' : `${Math.round(share * 100)}%`}</span>
                </span>
                <span className={styles.ringLabel}>
                  <strong>
                    <span className={styles.dot} style={{ background: color }} aria-hidden="true" />
                    {label}
                  </strong>
                  Cobertura: {c.total === 0 ? 'sem documentos no período' : `${n(c.justified)} de ${count(c.total, 'justificado', 'justificados')}`}
                </span>
              </div>
              <dl className={styles.coverageStats}>
                {stats.map((st) => (
                  <div key={st.label} className={st.status === 'pending' && st.value > 0 ? styles.pending : undefined}>
                    <dt>{st.label}</dt>
                    <dd>
                      <NumLink value={st.value} onClick={() => open(st.status)} />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
      <p className={ui.note}>
        Documentos distintos do período (a mesma regra de alocação das categorias). Movimentado após a justificativa = o documento teve
        exclusão ou alteração num arquivo que a justificativa não cobre; conta como pendente até a confirmação.
      </p>
    </>
  );
}

// ── Segregated analysis by balance type (docs/REGRAS_CFGR700.md, section 13) ──

const OPERATIONS = [
  ['insert', 'Inclusão'],
  ['update', 'Alteração'],
  ['delete', 'Exclusão'],
  ['restore', 'Recuperação'],
] as const;

function Segregated({
  data,
  range,
  table,
  balanceType,
  onOpenTable,
}: {
  data: PanelData;
  range: string;
  table: string;
  balanceType: BalanceType;
  onOpenTable: OpenTable;
}) {
  const s = data.segregated;
  const t = (template: string) => balanceText(template, balanceType);
  const phaseLabel = (ph: Phase) => t(SEGREGATION_PT.phases[ph]);
  const period = data.period;
  const events = (filter: TableFilter) => onOpenTable('segregation', { period, ...filter });
  const openCategory = (tableId: TableId, category: Category, phase: Phase | null, origin?: OriginFilter) =>
    onOpenTable(tableId, { category, period, ...(phase && { phase }), ...(origin && { origin }) });
  const undetermined = s.events.undetermined.total;
  const eventTotal = PHASES.reduce((n, ph) => n + s.events[ph].total, 0);
  const posted = t('Postado ({to})');

  return (
    <>
      <section className={ui.card}>
        <div className={ui.cardHead}>
          <div>
            <h2 className={ui.cardTitle}>Categorias por fase</h2>
            <p className={ui.sub}>{range} · tipo de saldo do registro no momento do evento</p>
          </div>
          <span className={cx(ui.pill, ui.info)}>
            <Icon name="arrowRight" size={13} />
            Clique num número para abrir a tabela
          </span>
        </div>
        <ScrollBox>
          <table className={cx(ui.table, styles.matrix)} aria-label="Categorias por fase">
            <thead>
              <tr>
                <th rowSpan={2}>
              <span className={ui.srOnly}>Categoria</span>
            </th>
                <th colSpan={3} className={styles.group}>
                  Manual
                </th>
                <th colSpan={3} className={styles.group}>
                  Automático
                </th>
                <th rowSpan={2}>Documentos mistos</th>
                <th rowSpan={2} className={styles.totalCol}>
                  Total de documentos
                </th>
                <th rowSpan={2}>Não identificados</th>
              </tr>
              <tr>
                <th>Lançamentos</th>
                <th>Documentos</th>
                <th>Valor debitado</th>
                <th>Lançamentos</th>
                <th>Documentos</th>
                <th>Valor debitado</th>
              </tr>
            </thead>
            {CATEGORIES.map(({ id, label, color }) => {
              const lines = id === 'deleted' ? 'deletions' : 'baseRows';
              const docs = id === 'unbalanced' ? 'unbalanced' : 'documents';
              const row = (key: string, head: ReactNode, c: CategoryPanel, phase: Phase | null, total = false) => (
                <tr key={key} className={total ? styles.phaseTotal : undefined}>
                  {head}
                  <Num value={c.manual.lines} onClick={() => openCategory(lines, id, phase, 'manual')} />
                  <Num value={c.manual.documents} onClick={() => openCategory(docs, id, phase, 'manual')} />
                  <td className={styles.money}>{formatCents(c.manual.debitCents)}</td>
                  <Num value={c.automatic.lines} onClick={() => openCategory(lines, id, phase, 'automatic')} />
                  <Num value={c.automatic.documents} onClick={() => openCategory(docs, id, phase, 'automatic')} />
                  <td className={styles.money}>{formatCents(c.automatic.debitCents)}</td>
                  <Num value={c.mixedDocuments} onClick={() => openCategory(docs, id, phase, 'mixed')} />
                  <Num value={c.totalDocuments} onClick={() => openCategory(docs, id, phase)} strong />
                  <Num value={c.unidentifiedLines} onClick={() => openCategory('baseRows', id, phase, 'unidentified')} />
                </tr>
              );
              return (
                <tbody key={id} className={styles.phaseGroup}>
                  <tr className={styles.phaseCategory}>
                    <th scope="rowgroup" colSpan={10}>
                      <span className={styles.dot} style={{ background: color }} aria-hidden="true" />
                      {label}
                    </th>
                  </tr>
                  {PHASES.map((ph) =>
                    row(
                      ph,
                      <th scope="row" className={cx(styles.phaseName, ph === 'posted' && styles.phasePosted)}>
                        {phaseLabel(ph)}
                      </th>,
                      s.byPhase[ph][id],
                      ph,
                    ),
                  )}
                  {row('total', <th scope="row" title="Igual ao modo Geral">Total = Geral</th>, data.panel[id], null, true)}
                </tbody>
              );
            })}
          </table>
        </ScrollBox>
        <p className={ui.note}>
          Cada lançamento e cada documento da categoria fica numa única fase: a de maior precedência entre os eventos que o colocam na
          categoria ({posted} &gt; outro tipo de saldo &gt; efetivação &gt; não determinado &gt; pré-lançamento). A soma das fases é igual ao
          modo Geral.
        </p>
      </section>

      <div className={styles.split}>
        <section className={ui.card}>
          <div className={ui.cardHead}>
            <div>
              <h2 className={ui.cardTitle}>Eventos por fase e operação</h2>
              <p className={ui.sub}>
                {range} · {count(eventTotal, 'evento', 'eventos')}
              </p>
            </div>
          </div>
          <ScrollBox>
            <table className={cx(ui.table, styles.matrix)} aria-label="Eventos por fase e operação">
              <thead>
                <tr>
                  <th>
                    <span className={ui.srOnly}>Fase</span>
                  </th>
                  {OPERATIONS.map(([, label]) => (
                    <th key={label}>{label}</th>
                  ))}
                  <th className={styles.totalCol}>Total</th>
                </tr>
              </thead>
              <tbody>
                {PHASES.map((ph) => (
                  <tr key={ph}>
                    <th scope="row" className={cx(styles.phaseName, ph === 'posted' && styles.phasePosted)}>
                      {phaseLabel(ph)}
                    </th>
                    {OPERATIONS.map(([op]) => (
                      <Num key={op} value={s.events[ph][op]} onClick={() => events({ phase: ph, operation: op })} />
                    ))}
                    <Num value={s.events[ph].total} onClick={() => events({ phase: ph })} strong />
                  </tr>
                ))}
                <tr className={styles.phaseTotal}>
                  <th scope="row">Total</th>
                  {OPERATIONS.map(([op]) => (
                    <Num key={op} value={PHASES.reduce((x, ph) => x + s.events[ph][op], 0)} onClick={() => events({ operation: op })} />
                  ))}
                  <Num value={eventTotal} onClick={() => events({})} strong />
                </tr>
              </tbody>
            </table>
          </ScrollBox>
        </section>

        <section className={ui.card}>
          <h2 className={ui.cardTitle}>Segregação de funções</h2>
          <p className={ui.sub}>Documentos: mesmo usuário na inclusão e na efetivação</p>
          <dl className={styles.sameUser}>
            <div>
              <dt>Sim</dt>
              <dd>{n(s.sameUser.yes)}</dd>
            </div>
            <div>
              <dt>Não</dt>
              <dd>{n(s.sameUser.no)}</dd>
            </div>
            <div>
              <dt>Não avaliável</dt>
              <dd>{n(s.sameUser.notEvaluable)}</dd>
            </div>
          </dl>
          <p className={ui.note}>
            Sim e Não pela data da primeira efetivação no período. Não avaliável (no escopo inteiro): a inclusão ou a efetivação não está no
            log carregado, ou o usuário não foi gravado. Detalhe por documento na planilha exportada (aba Documentos).
          </p>
        </section>
      </div>

      {undetermined > 0 && (
        <div className={styles.hint} role="note">
          <span className={styles.hintIcon} aria-hidden="true">
            <Icon name="search" size={18} />
          </span>
          <div className={styles.hintBody}>
            <p>
              <strong>{count(undetermined, 'evento', 'eventos')} do período com tipo de saldo não determinado.</strong> O registro foi lançado antes do período
              carregado, a alteração não traz o {balanceType.field} e não há efetivação posterior: o tipo de
              saldo não é presumido.
            </p>
            <p>
              Para eliminar esses casos, extraia o CFGR700 com <strong>"Exclui campos não alterados = Não"</strong> ou consulte a {table} pelo
              Recno.
            </p>
            <div className={styles.hintActions}>
              <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} onClick={() => events({ phase: 'undetermined' })}>
                Ver os eventos não determinados
              </button>
            </div>
          </div>
        </div>
      )}

      <section className={cx(ui.card, styles.limitations)} aria-label="Limitações da análise segregada">
        <h2 className={ui.cardTitle}>Limitações da análise segregada</h2>
        <p>{SEGREGATION_PT.limitations}</p>
      </section>
    </>
  );
}
