/**
 * The filter bar of the Análise of the Plano de contas (docs/REGRAS_PLANO_DE_CONTAS.md, section 7), in the manner of the
 * CT2 bar: one line with the "Filtros" button (and the number of active filters), the Teste filter, each active filter a
 * removable chip, "Limpar filtros", the search and the download of the workbook. The button opens a panel with the
 * fields in four groups: hierarchy and account, classification, referential plan, controls and dates. Choices apply at
 * once; the typed fields (account prefix, structure) apply with Enter or "Aplicar". Esc closes the panel and gives the
 * focus back to the button. Every filter is about the account of a row, so it applies to the three tables.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { dayToInput, formatDay, inputToDay } from '../../../shared/format';
import { CHART_FLAG_LABELS, CHART_FLAGS, type ChartFlag, type ChartSummary, type ChartTableFilter } from '../../../shared/modules/chartOfAccounts';
import { SearchBox } from '../../views/TablesView';
import styles from './ChartScreens.module.css';

/** A chip of the bar: its label, its value and how to take it out of the filter. */
export interface ChartChip {
  key: string;
  label: string;
  text: string;
  remove: (f: ChartTableFilter) => ChartTableFilter;
}

const without = (f: ChartTableFilter, key: keyof ChartTableFilter): ChartTableFilter => {
  const next = { ...f };
  delete next[key];
  return next;
};

const withFlag = (f: ChartTableFilter, flag: ChartFlag, value: boolean | undefined): ChartTableFilter => {
  const flags = { ...f.flags };
  if (value === undefined) delete flags[flag];
  else flags[flag] = value;
  return Object.keys(flags).length === 0 ? without(f, 'flags') : { ...f, flags };
};

const ISSUES = { error: 'com erro', warning: 'com alerta', any: 'com erro ou alerta', none: 'sem erro nem alerta' } as const;
const KINDS = { synthetic: 'sintéticas', analytic: 'analíticas', other: 'tipo fora do domínio' } as const;

/** The chips of a filter, in the order of the panel. */
export function chartChips(f: ChartTableFilter, summary: ChartSummary | null, underLabel: string | null): ChartChip[] {
  const chips: ChartChip[] = [];
  const add = (key: keyof ChartTableFilter, label: string, text: string) => chips.push({ key, label, text, remove: (x) => without(x, key) });
  if (f.level !== undefined) add('level', 'Nível', String(f.level));
  if (f.noLevel) add('noLevel', 'Nível', 'sem nível');
  if (f.kind) add('kind', 'Tipo', KINDS[f.kind]);
  if (f.prefix) add('prefix', 'Conta começa com', f.prefix);
  if (f.structure) add('structure', 'Estrutura da conta', f.structure);
  if (f.under !== undefined) add('under', 'Estrutura da conta', underLabel ?? 'escolhida');
  if (f.balance) add('balance', 'Natureza do saldo', f.balance === 'debit' ? 'devedoras' : 'credoras');
  if (f.sped !== undefined) add('sped', 'Natureza SPED', summary?.sped.find((s) => s.code === f.sped)?.label ?? (f.sped || '(vazio)'));
  if (f.blocked !== undefined) add('blocked', 'Situação', f.blocked ? 'bloqueadas' : 'ativas');
  if (f.issues) add('issues', 'Erros e alertas', ISSUES[f.issues]);
  if (f.linked !== undefined) add('linked', 'Conta referencial', f.linked ? 'com' : 'sem');
  if (f.planCode !== undefined) add('planCode', 'Cód. plano ref.', f.planCode || '(vazio)');
  for (const flag of CHART_FLAGS) {
    const v = f.flags?.[flag];
    if (v !== undefined)
      chips.push({
        key: `flags.${flag}`,
        label: CHART_FLAG_LABELS[flag].label,
        text: v ? CHART_FLAG_LABELS[flag].yes : CHART_FLAG_LABELS[flag].no,
        remove: (x) => withFlag(x, flag, undefined),
      });
  }
  if (f.existsFrom) {
    const { from, to } = f.existsFrom;
    const text =
      from !== undefined && to !== undefined
        ? `${formatDay(from)} a ${formatDay(to)}`
        : from !== undefined
          ? `desde ${formatDay(from)}`
          : `até ${formatDay(to!)}`;
    add('existsFrom', 'Início existência', text);
  }
  return chips;
}

/** Single choice shown as toggles: a click on the active one takes it off. */
function Toggles<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly [T, string][];
  value: T | undefined;
  onChange: (v: T | undefined) => void;
}) {
  const id = useId();
  return (
    <div className={styles.filterField} role="group" aria-labelledby={id}>
      <span id={id}>{label}</span>
      <span className={styles.toggles}>
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            className={cx(styles.toggle, value === v && styles.toggleOn)}
            aria-pressed={value === v}
            onClick={() => onChange(value === v ? undefined : v)}
          >
            {text}
          </button>
        ))}
      </span>
    </div>
  );
}

function YesNo({
  label,
  value,
  yes,
  no,
  onChange,
}: {
  label: string;
  value: boolean | undefined;
  yes: string;
  no: string;
  onChange: (v: boolean | undefined) => void;
}) {
  return (
    <label className={styles.filterField}>
      {label}
      <select
        className={ui.input}
        value={value === undefined ? '' : value ? 'y' : 'n'}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value === 'y')}
      >
        <option value="">Todas</option>
        <option value="y">{yes[0]!.toUpperCase() + yes.slice(1)}</option>
        <option value="n">{no[0]!.toUpperCase() + no.slice(1)}</option>
      </select>
    </label>
  );
}

interface Props {
  filter: ChartTableFilter;
  onChange: (filter: ChartTableFilter) => void;
  summary: ChartSummary | null;
  /** Account code of an `under` filter set from the side panel or the Visão geral. */
  underLabel: string | null;
  /** After the "Filtros" button (the Teste filter). */
  lead?: ReactNode;
  /** The chip of the Teste filter is shown by it: no "Nenhum filtro" sentence. */
  otherFilter?: boolean;
  search: { value: string; onSearch: (text: string) => void };
  /** At the end of the line (the download of the workbook). */
  tools?: ReactNode;
}

export function ChartFilterBar({ filter, onChange, summary, underLabel, lead, otherFilter = false, search, tools }: Props) {
  const chips = chartChips(filter, summary, underLabel);
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState({ prefix: filter.prefix ?? '', structure: filter.structure ?? '' });
  const panelId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLFormElement>(null);
  // A chip removed or a filter set elsewhere: the typed fields follow the filter.
  useEffect(() => setDrafts({ prefix: filter.prefix ?? '', structure: filter.structure ?? '' }), [filter.prefix, filter.structure]);
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('select, input, button')?.focus();
  }, [open]);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const set = <K extends keyof ChartTableFilter>(key: K, value: ChartTableFilter[K] | undefined) =>
    onChange(value === undefined ? without(filter, key) : { ...filter, [key]: value });
  const apply = () => {
    let next = filter;
    const prefix = drafts.prefix.trim();
    const structure = drafts.structure.trim();
    next = prefix ? { ...next, prefix } : without(next, 'prefix');
    next = structure ? { ...without(next, 'under'), structure } : without(next, 'structure');
    onChange(next);
  };
  const exists = filter.existsFrom ?? {};
  const setExists = (from: string, to: string) => {
    const f = from ? inputToDay(from) : null;
    const t = to ? inputToDay(to) : null;
    set('existsFrom', f === null && t === null ? undefined : { ...(f !== null && { from: f }), ...(t !== null && { to: t }) });
  };
  const levelValue = filter.noLevel ? 'none' : filter.level !== undefined ? String(filter.level) : '';

  return (
    <section className={styles.filterBar} aria-label="Filtros">
      <div className={styles.filterLine}>
        <button
          ref={button}
          type="button"
          className={cx(styles.filterButton, open && styles.filterButtonOpen)}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(!open)}
        >
          <Icon name="filter" size={15} />
          Filtros
          {chips.length > 0 && <span className={styles.filterCount}>{chips.length}</span>}
          <Icon name="chevronDown" size={14} className={styles.filterChevron} />
        </button>
        {lead}
        <div className={styles.chips}>
          {chips.length === 0 && !otherFilter && <span className={styles.noFilter}>Nenhum filtro: o plano inteiro.</span>}
          {chips.map((c) => (
            <span key={c.key} className={styles.chip}>
              <span className={styles.chipLabel}>{c.label}</span>
              {c.text}
              <button type="button" aria-label={`Remover filtro ${c.label}`} onClick={() => onChange(c.remove(filter))}>
                <Icon name="x" size={13} strokeWidth={2.4} />
              </button>
            </span>
          ))}
          {chips.length > 0 && (
            <button type="button" className={cx(ui.link, styles.clear)} onClick={() => onChange(chips.reduce((f, c) => c.remove(f), filter))}>
              Limpar filtros
            </button>
          )}
        </div>
        <SearchBox className={styles.barSearch} value={search.value} onSearch={search.onSearch} placeholder="Buscar conta, descrição, conta referencial…" />
        {tools}
      </div>

      {open && (
        <form
          ref={panel}
          id={panelId}
          className={styles.filterPanel}
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              close();
            }
          }}
        >
          <div className={styles.filterGroups}>
            <fieldset className={styles.filterGroup}>
              <legend>Hierarquia e conta</legend>
              <label className={styles.filterField}>
                Nível
                <select
                  className={ui.input}
                  value={levelValue}
                  onChange={(e) => {
                    const v = e.target.value;
                    const base = without(without(filter, 'level'), 'noLevel');
                    onChange(v === '' ? base : v === 'none' ? { ...base, noLevel: true } : { ...base, level: Number(v) });
                  }}
                >
                  <option value="">Todos os níveis</option>
                  {summary?.levels.map((l) => (
                    <option key={l.level} value={l.level}>
                      Nível {l.level} ({l.total})
                    </option>
                  ))}
                  {(summary?.withoutLevel ?? 0) > 0 && <option value="none">Sem nível (E05/E06)</option>}
                </select>
              </label>
              <Toggles
                label="Tipo"
                options={[
                  ['synthetic', 'Sintéticas'],
                  ['analytic', 'Analíticas'],
                  ...((summary?.otherClass ?? 0) > 0 ? ([['other', 'Fora do domínio']] as [ChartTableFilter['kind'] & string, string][]) : []),
                ]}
                value={filter.kind}
                onChange={(v) => set('kind', v)}
              />
              <div className={styles.pair}>
                <label className={styles.filterField}>
                  Conta começa com
                  <input
                    className={cx(ui.input, styles.code)}
                    value={drafts.prefix}
                    onChange={(e) => setDrafts({ ...drafts, prefix: e.target.value })}
                    spellCheck={false}
                    placeholder="ex.: 111"
                  />
                </label>
                <label className={styles.filterField}>
                  Estrutura da conta
                  <input
                    className={cx(ui.input, styles.code)}
                    value={drafts.structure}
                    onChange={(e) => setDrafts({ ...drafts, structure: e.target.value })}
                    spellCheck={false}
                    placeholder="conta e tudo abaixo"
                  />
                </label>
              </div>
            </fieldset>

            <fieldset className={styles.filterGroup}>
              <legend>Classificação</legend>
              <Toggles
                label="Natureza do saldo"
                options={[
                  ['debit', 'Devedoras'],
                  ['credit', 'Credoras'],
                ]}
                value={filter.balance}
                onChange={(v) => set('balance', v)}
              />
              <label className={styles.filterField}>
                Natureza SPED
                <select
                  className={ui.input}
                  value={filter.sped ?? '\u0000'}
                  onChange={(e) => set('sped', e.target.value === '\u0000' ? undefined : e.target.value)}
                >
                  <option value={'\u0000'}>Todas as naturezas</option>
                  {summary?.sped.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.label} ({s.count})
                    </option>
                  ))}
                </select>
              </label>
              <Toggles
                label="Situação"
                options={[
                  ['active', 'Ativas'],
                  ['blocked', 'Bloqueadas'],
                ]}
                value={filter.blocked === undefined ? undefined : filter.blocked ? 'blocked' : 'active'}
                onChange={(v) => set('blocked', v === undefined ? undefined : v === 'blocked')}
              />
              <label className={styles.filterField}>
                Erros e alertas
                <select
                  className={ui.input}
                  value={filter.issues ?? ''}
                  onChange={(e) => set('issues', e.target.value === '' ? undefined : (e.target.value as NonNullable<ChartTableFilter['issues']>))}
                >
                  <option value="">Todas as contas</option>
                  <option value="error">Com erro bloqueante</option>
                  <option value="warning">Com alerta</option>
                  <option value="any">Com erro ou alerta</option>
                  <option value="none">Sem erro nem alerta</option>
                </select>
              </label>
            </fieldset>

            <fieldset className={styles.filterGroup}>
              <legend>Plano referencial (ECD)</legend>
              <Toggles
                label="Conta referencial"
                options={[
                  ['yes', 'Com vínculo'],
                  ['no', 'Sem vínculo'],
                ]}
                value={filter.linked === undefined ? undefined : filter.linked ? 'yes' : 'no'}
                onChange={(v) => set('linked', v === undefined ? undefined : v === 'yes')}
              />
              <label className={styles.filterField}>
                Cód. plano ref.
                <select
                  className={ui.input}
                  value={filter.planCode ?? '\u0000'}
                  onChange={(e) => set('planCode', e.target.value === '\u0000' ? undefined : e.target.value)}
                >
                  <option value={'\u0000'}>Todos os códigos</option>
                  {summary?.planCodes.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} ({p.count})
                    </option>
                  ))}
                </select>
              </label>
            </fieldset>

            <fieldset className={styles.filterGroup}>
              <legend>Controles e datas</legend>
              <div className={styles.pair}>
                {(['acceptsCostCenter', 'costCenterRequired', 'acceptsItem', 'itemRequired', 'acceptsValueClass'] as const).map((flag) => (
                  <YesNo
                    key={flag}
                    label={CHART_FLAG_LABELS[flag].label}
                    yes="Sim"
                    no="Não"
                    value={filter.flags?.[flag]}
                    onChange={(v) => onChange(withFlag(filter, flag, v))}
                  />
                ))}
                {(['blockStart', 'blockEnd', 'complement'] as const).map((flag) => (
                  <YesNo
                    key={flag}
                    label={CHART_FLAG_LABELS[flag].label}
                    yes={CHART_FLAG_LABELS[flag].yes}
                    no={CHART_FLAG_LABELS[flag].no}
                    value={filter.flags?.[flag]}
                    onChange={(v) => onChange(withFlag(filter, flag, v))}
                  />
                ))}
              </div>
              <div className={styles.pair}>
                <label className={styles.filterField}>
                  Início existência: de
                  <input
                    type="date"
                    className={ui.input}
                    value={exists.from === undefined ? '' : dayToInput(exists.from)}
                    onChange={(e) => setExists(e.target.value, exists.to === undefined ? '' : dayToInput(exists.to))}
                  />
                </label>
                <label className={styles.filterField}>
                  até
                  <input
                    type="date"
                    className={ui.input}
                    value={exists.to === undefined ? '' : dayToInput(exists.to)}
                    onChange={(e) => setExists(exists.from === undefined ? '' : dayToInput(exists.from), e.target.value)}
                  />
                </label>
              </div>
            </fieldset>
          </div>

          <div className={styles.panelFoot}>
            <p className={ui.note}>As escolhas valem na hora para as três tabelas; conta e estrutura, com Enter ou Aplicar.</p>
            <span className={styles.panelActions}>
              <button type="button" className={cx(ui.btn, ui.ghost, ui.sm)} onClick={close}>
                Fechar
              </button>
              <button type="submit" className={cx(ui.btn, ui.secondary, ui.sm)}>
                Aplicar
              </button>
            </span>
          </div>
        </form>
      )}
    </section>
  );
}
