/**
 * The advanced filter of a table (11/12/2026; docs/INTERFACE.md, item 4d): a side panel apart from the table, as the
 * filter of the system's browse — conditions "Coluna, Operador, Valor" in groups, E or OU inside each group and between
 * the groups (one level of parentheses), the expression in words, the rows that pass before applying (the worker counts
 * them with the other filters of the table) and the saved filters of the table. Esc, the backdrop or "Cancelar" close it
 * without applying; "Aplicar filtro" applies and closes.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { draftOf, emptyCondition, filterOfDraft, type ConditionDraft, type FilterDraft, type GroupDraft } from '../app/advancedFilterDraft';
import { headersOf, loadSavedFilters, restoreSavedFilter, storeSavedFilters, withSavedFilter, type SavedFilter, SAVED_FILTER_NAME_MAX } from '../app/savedFiltersStore';
import type { WorkerClient } from '../app/workerClient';
import { JOIN_LABEL, OPERATOR_LABEL, conditionCount, describeAdvancedFilter, needsNoValue, operatorsFor, type AdvancedFilter, type FilterJoin, type TableFields } from '../shared/advancedFilter';
import { count, formatInteger } from '../shared/format';
import type { AnyTableFilter, AnyTableId, ColumnSpec } from '../shared/protocol';
import { DateInput } from './DateInput';
import { DetailPane } from './DetailPane';
import { Icon } from './Icon';
import { More } from './More';
import { cx } from './cx';
import ui from './ui.module.css';
import styles from './AdvancedFilterPanel.module.css';

interface Props {
  client: WorkerClient;
  scope: number;
  table: AnyTableId;
  /** Name of the table on screen ("Base", "Documentos"). */
  tableLabel: string;
  /** The filter of the table without the advanced one: the rows counted before applying follow it. */
  base: AnyTableFilter;
  value: AdvancedFilter | null;
  /** The filter and its expression in words; null = no condition (the filter is removed). */
  onApply: (applied: { filter: AdvancedFilter; text: string } | null) => void;
  onClose: () => void;
}

type Values = TableFields['values'];

const nowText = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

function JoinSwitch({ label, value, onChange }: { label: string; value: FilterJoin; onChange: (join: FilterJoin) => void }) {
  return (
    <span className={ui.segmented} role="group" aria-label={label}>
      {(['and', 'or'] as const).map((j) => (
        <button key={j} type="button" className={j === value ? ui.segmentActive : ui.segment} aria-pressed={j === value} onClick={() => onChange(j)}>
          {JOIN_LABEL[j]}
        </button>
      ))}
    </span>
  );
}

export function AdvancedFilterPanel({ client, scope, table, tableLabel, base, value, onApply, onClose }: Props) {
  const titleId = useId();
  const formId = useId();
  const keyRef = useRef(0);
  const nextKey = () => ++keyRef.current;
  const [columns, setColumns] = useState<ColumnSpec[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<FilterDraft | null>(null);
  const [values, setValues] = useState<Record<string, Values | 'loading'>>({});
  const [counts, setCounts] = useState<{ all: number | null; passing: number | null; error: string | null; busy: boolean }>({ all: null, passing: null, error: null, busy: false });
  const [saved, setSaved] = useState<SavedFilter[]>([]);
  const [saveName, setSaveName] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // The columns of the table, then the draft of the filter in force (or one empty condition).
  useEffect(() => {
    let current = true;
    client
      .query({ type: 'fields', table, scope })
      .then((answer) => {
        if (!current) return;
        setColumns(answer.data.columns);
        const start = value && conditionCount(value) > 0 ? draftOf(value, answer.data.columns) : { join: 'and' as const, groups: [{ key: 0, join: 'and' as const, conditions: [emptyCondition(0)] }] };
        keyRef.current = 1000;
        setDraft(start);
        // The lists of the text columns already in the filter (to show the values of "na lista").
        for (const g of value?.groups ?? []) for (const c of g.conditions) askValues(c.column, answer.data.columns);
      })
      .catch((e: Error) => current && setLoadError(e.message));
    void loadSavedFilters().then((list) => current && setSaved(list));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, table, scope]);

  const parsed = useMemo(() => (draft && columns ? filterOfDraft(draft, columns) : null), [draft, columns]);
  const conditions = parsed ? conditionCount(parsed.filter) : 0;
  const ready = !!parsed && parsed.errors.length === 0;
  const baseKey = JSON.stringify(base);

  // The rows of the table with the other filters, once.
  useEffect(() => {
    let current = true;
    const { advanced: _drop, ...rest } = base;
    void _drop;
    client
      .query({ type: 'page', scope, table, filter: rest, offset: 0, limit: 0 })
      .then((answer) => current && setCounts((c) => ({ ...c, all: answer.total })))
      .catch(() => {});
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, scope, table, baseKey]);

  // The rows that pass, a moment after the last change.
  const filterKey = ready ? JSON.stringify(parsed.filter) : null;
  useEffect(() => {
    if (!ready || conditions === 0) {
      setCounts((c) => ({ ...c, passing: null, error: null, busy: false }));
      return;
    }
    let current = true;
    setCounts((c) => ({ ...c, busy: true }));
    const timer = setTimeout(() => {
      client
        .query({ type: 'page', scope, table, filter: { ...base, advanced: parsed.filter }, offset: 0, limit: 0 })
        .then((answer) => current && setCounts((c) => ({ ...c, passing: answer.total, error: null, busy: false })))
        .catch((e: Error) => current && setCounts((c) => ({ ...c, passing: null, error: e.message, busy: false })));
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, scope, table, baseKey, filterKey, conditions]);

  const columnOf = (id: string) => columns?.find((c) => c.id === id);

  /** The distinct values of a text column (the list and the suggestions), asked once. */
  const askValues = (column: string, list: readonly ColumnSpec[] | null = columns) => {
    const spec = list?.find((c) => c.id === column);
    if (!spec || spec.type !== 'text' || values[column] !== undefined) return;
    setValues((v) => ({ ...v, [column]: 'loading' }));
    client
      .query({ type: 'fields', table, column, scope })
      .then((answer) => setValues((v) => ({ ...v, [column]: answer.data.values ?? null })))
      .catch(() => setValues((v) => ({ ...v, [column]: null })));
  };

  const setGroup = (key: number, change: (g: GroupDraft) => GroupDraft) => setDraft((d) => d && { ...d, groups: d.groups.map((g) => (g.key === key ? change(g) : g)) });
  const setCondition = (group: number, key: number, change: Partial<ConditionDraft>) =>
    setGroup(group, (g) => ({ ...g, conditions: g.conditions.map((c) => (c.key === key ? { ...c, ...change } : c)) }));

  const chooseColumn = (group: number, c: ConditionDraft, id: string) => {
    const spec = columnOf(id);
    const ops = spec ? operatorsFor(spec.type) : [];
    setCondition(group, c.key, { column: id, op: ops.includes(c.op) ? c.op : 'eq', text: '', text2: '', day: null, day2: null, values: [] });
    if (spec?.type === 'text') askValues(id);
  };

  const apply = () => {
    if (!parsed || !ready) return;
    onApply(conditionCount(parsed.filter) > 0 && columns ? { filter: parsed.filter, text: describeAdvancedFilter(parsed.filter, columns) } : null);
    onClose();
  };

  const saveCurrent = async () => {
    if (!parsed || !ready || conditions === 0 || !columns) return;
    const name = saveName.trim().slice(0, SAVED_FILTER_NAME_MAX);
    if (!name) return;
    const list = withSavedFilter(saved, { name, table, filter: parsed.filter, savedAt: nowText(), headers: headersOf(parsed.filter, columns) });
    setSaved(list);
    setSaveName('');
    setNotice((await storeSavedFilters(list)) ? `Filtro “${name}” salvo neste navegador.` : 'Não foi possível gravar no navegador; o filtro vale só nesta sessão.');
  };

  const loadSaved = (s: SavedFilter) => {
    if (!columns) return;
    const { filter, dropped } = restoreSavedFilter(s, columns);
    setDraft(conditionCount(filter) > 0 ? draftOf(filter, columns) : { join: 'and', groups: [{ key: nextKey(), join: 'and', conditions: [emptyCondition(nextKey())] }] });
    for (const g of filter.groups) for (const c of g.conditions) askValues(c.column);
    setNotice(dropped.length > 0 ? `Filtro “${s.name}” carregado sem as condições de ${dropped.join(', ')}: a coluna não existe nesta tabela.` : `Filtro “${s.name}” carregado; confira e aplique.`);
  };

  const removeSaved = async (s: SavedFilter) => {
    const list = saved.filter((x) => x !== s);
    setSaved(list);
    setNotice((await storeSavedFilters(list)) ? `Filtro “${s.name}” excluído.` : 'Não foi possível gravar no navegador.');
  };

  const mine = saved.filter((s) => s.table === table);
  const expression = parsed && columns ? describeAdvancedFilter(parsed.filter, columns) : '';

  const footer = (
    <>
      <button type="button" className={cx(ui.btn, ui.ghost)} onClick={() => setDraft({ join: 'and', groups: [{ key: nextKey(), join: 'and', conditions: [emptyCondition(nextKey())] }] })} disabled={!draft}>
        Limpar condições
      </button>
      <button type="button" className={cx(ui.btn, ui.secondary)} onClick={onClose}>
        Cancelar
      </button>
      <button type="submit" form={formId} className={cx(ui.btn, ui.primary)} disabled={!ready}>
        Aplicar filtro
      </button>
    </>
  );

  return (
    <DetailPane labelledBy={titleId} kind="Filtro avançado" closeLabel="Fechar o filtro avançado" onClose={onClose} size="narrow" footer={footer} bodyClassName={styles.body}>
      <h2 id={titleId} className={styles.title}>
        Filtro avançado · {tableLabel}
      </h2>
      <More label="Como funciona">
        <p>
          Condições sobre qualquer coluna da tabela. Dentro de um grupo, ligue as condições por E (todas) ou OU (ao menos uma); os grupos funcionam como parênteses.
          Texto é comparado sem diferenciar maiúsculas e acentos; “na lista” usa os valores exatos da coluna. Célula vazia passa em “diferente de” e “não contém”. O
          filtro soma com os filtros da barra por E.
        </p>
      </More>
      {loadError && <p className={ui.error}>{loadError}</p>}
      {!draft || !columns ? (
        !loadError && <p className={ui.muted}>Carregando as colunas…</p>
      ) : (
        <form
          id={formId}
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          {draft.groups.length > 1 && (
            <div className={styles.joinRow}>
              <span>Ligar os grupos por</span>
              <JoinSwitch label="Ligar os grupos por" value={draft.join} onChange={(join) => setDraft({ ...draft, join })} />
            </div>
          )}
          {draft.groups.map((g, gi) => (
            <div key={g.key} className={styles.groupWrap}>
              {gi > 0 && <div className={styles.between}>{JOIN_LABEL[draft.join]}</div>}
              <fieldset className={styles.group}>
                <legend className={styles.groupHead}>
                  <span className={styles.groupName}>Grupo {gi + 1}</span>
                </legend>
                <div className={styles.joinRow}>
                  {g.conditions.length > 1 && (
                    <>
                      <span>Ligar as condições por</span>
                      <JoinSwitch label={`Ligar as condições do grupo ${gi + 1} por`} value={g.join} onChange={(join) => setGroup(g.key, (x) => ({ ...x, join }))} />
                    </>
                  )}
                  {draft.groups.length > 1 && (
                    <button type="button" className={cx(ui.btn, ui.ghost, ui.sm, styles.end)} onClick={() => setDraft({ ...draft, groups: draft.groups.filter((x) => x.key !== g.key) })}>
                      <Icon name="trash" size={14} />
                      Remover grupo {gi + 1}
                    </button>
                  )}
                </div>
                {g.conditions.map((c, ci) => (
                  <div key={c.key}>
                    {ci > 0 && <div className={styles.betweenSmall}>{JOIN_LABEL[g.join]}</div>}
                    <ConditionRow
                      condition={c}
                      label={`condição ${ci + 1} do grupo ${gi + 1}`}
                      columns={columns}
                      values={values[c.column]}
                      onColumn={(id) => chooseColumn(g.key, c, id)}
                      onChange={(change) => {
                        setCondition(g.key, c.key, change);
                        if (change.op === 'in' || change.op === 'eq' || change.op === 'ne') askValues(c.column);
                      }}
                      onRemove={() => setGroup(g.key, (x) => ({ ...x, conditions: x.conditions.filter((y) => y.key !== c.key) }))}
                      onFocusValues={() => askValues(c.column)}
                    />
                  </div>
                ))}
                <button type="button" className={cx(ui.btn, ui.ghost, ui.sm)} onClick={() => setGroup(g.key, (x) => ({ ...x, conditions: [...x.conditions, emptyCondition(nextKey())] }))}>
                  <Icon name="plus" size={14} />
                  Adicionar condição ao grupo {gi + 1}
                </button>
              </fieldset>
            </div>
          ))}
          <button
            type="button"
            className={cx(ui.btn, ui.secondary, ui.sm, styles.addGroup)}
            onClick={() => setDraft({ ...draft, groups: [...draft.groups, { key: nextKey(), join: 'and', conditions: [emptyCondition(nextKey())] }] })}
          >
            <Icon name="plus" size={14} />
            Adicionar grupo
          </button>

          <section className={styles.summary} aria-label="Resultado do filtro">
            <h3>Expressão</h3>
            <p className={styles.expression}>{conditions > 0 ? expression : 'Nenhuma condição completa: todas as linhas passam.'}</p>
            <div aria-live="polite">
              {parsed && parsed.errors.length > 0 ? (
                <ul className={styles.errors}>
                  {parsed.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              ) : counts.error ? (
                <p className={ui.error}>{counts.error}</p>
              ) : conditions > 0 ? (
                <p className={styles.count}>
                  {counts.busy || counts.passing === null ? (
                    'Contando…'
                  ) : (
                    <>
                      <strong>{formatInteger(counts.passing)}</strong> de {counts.all === null ? '… linhas' : count(counts.all, 'linha', 'linhas')} da tabela {counts.passing === 1 ? 'passa' : 'passam'} (com os demais filtros).
                    </>
                  )}
                </p>
              ) : null}
            </div>
          </section>

          <section className={styles.saved} aria-label="Filtros salvos desta tabela">
            <h3>Filtros salvos desta tabela ({mine.length})</h3>
            {mine.length > 0 && (
              <ul className={styles.savedList}>
                {mine.map((s) => (
                  <li key={`${s.name}|${s.savedAt}`}>
                    <span className={styles.savedName}>
                      {s.name}
                      <span className={ui.muted}> · {s.savedAt}</span>
                    </span>
                    <button type="button" className={cx(ui.btn, ui.ghost, ui.sm)} onClick={() => loadSaved(s)} aria-label={`Usar o filtro ${s.name}`}>
                      Usar
                    </button>
                    <button type="button" className={cx(ui.btn, ui.ghost, ui.sm, ui.iconBtn)} onClick={() => void removeSaved(s)} aria-label={`Excluir o filtro ${s.name}`} title="Excluir">
                      <Icon name="trash" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className={styles.saveRow}>
              <input
                className={ui.input}
                value={saveName}
                maxLength={SAVED_FILTER_NAME_MAX}
                onChange={(e) => setSaveName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void saveCurrent();
                  }
                }}
                placeholder="Nome do filtro"
                aria-label="Nome do filtro a salvar"
              />
              <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} disabled={!ready || conditions === 0 || saveName.trim() === ''} onClick={() => void saveCurrent()}>
                Salvar filtro
              </button>
            </div>
            <More>Fica só neste navegador: as colunas, os operadores e os valores digitados, nunca linhas da extração.</More>
          </section>
          {notice && (
            <p className={styles.notice} role="status">
              {notice}
            </p>
          )}
        </form>
      )}
    </DetailPane>
  );
}

function ConditionRow({
  condition: c,
  label,
  columns,
  values,
  onColumn,
  onChange,
  onRemove,
  onFocusValues,
}: {
  condition: ConditionDraft;
  label: string;
  columns: ColumnSpec[];
  values: Values | 'loading' | undefined;
  onColumn: (id: string) => void;
  onChange: (change: Partial<ConditionDraft>) => void;
  onRemove: () => void;
  onFocusValues: () => void;
}) {
  const listId = useId();
  const spec = columns.find((x) => x.id === c.column);
  const ops = spec ? operatorsFor(spec.type) : operatorsFor('text');
  const [search, setSearch] = useState('');
  const list = values && values !== 'loading' ? values : null;
  const shownValues = list ? list.filter((v) => v.value.toLowerCase().includes(search.trim().toLowerCase())) : [];
  const toggle = (v: string) => onChange({ values: c.values.includes(v) ? c.values.filter((x) => x !== v) : [...c.values, v] });

  let valueField: React.ReactNode = null;
  if (spec && !needsNoValue(c.op)) {
    if (spec.type === 'text' && c.op === 'in') {
      valueField =
        values === 'loading' || values === undefined ? (
          <p className={ui.muted}>Carregando os valores…</p>
        ) : list === null ? (
          <p className={ui.muted}>A coluna tem valores demais para uma lista; use “igual a” ou “contém”.</p>
        ) : (
          <div className={styles.valueList}>
            <input className={ui.input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Procurar valor" aria-label={`Procurar valor da ${label}`} />
            <div className={styles.checks} role="group" aria-label={`Valores da ${label}`}>
              {shownValues.map((v) => (
                <label key={v.value} className={styles.check}>
                  <input type="checkbox" checked={c.values.includes(v.value)} onChange={() => toggle(v.value)} />
                  <span className={styles.checkText}>{v.value === '' ? '(vazio)' : v.value}</span>
                  <span className={styles.checkCount}>{formatInteger(v.count)}</span>
                </label>
              ))}
            </div>
            <span className={ui.muted}>{count(c.values.length, 'marcado', 'marcados')}</span>
          </div>
        );
    } else if (spec.type === 'text') {
      valueField = (
        <>
          <input
            className={ui.input}
            value={c.text}
            onChange={(e) => onChange({ text: e.target.value })}
            onFocus={onFocusValues}
            list={list ? listId : undefined}
            placeholder="Texto"
            aria-label={`Valor da ${label}`}
          />
          {list && (
            <datalist id={listId}>
              {list
                .filter((v) => v.value !== '')
                .map((v) => (
                  <option key={v.value} value={v.value} />
                ))}
            </datalist>
          )}
        </>
      );
    } else if (spec.type === 'date') {
      const one = (which: 'day' | 'day2', name: string) => (
        <DateInput className={ui.input} value={c[which]} onCommit={(d) => onChange({ [which]: d } as Partial<ConditionDraft>)} aria-label={name} />
      );
      valueField = c.op === 'between' ? (
        <span className={styles.pair}>
          {one('day', `Data inicial da ${label}`)}
          <span>e</span>
          {one('day2', `Data final da ${label}`)}
        </span>
      ) : (
        one('day', `Data da ${label}`)
      );
    } else {
      const hint = spec.type === 'money' ? '1.234,56' : spec.type === 'datetime' ? 'dd/mm/aaaa hh:mm:ss' : 'número';
      const one = (which: 'text' | 'text2', name: string) => (
        <input className={cx(ui.input, styles.num)} inputMode={spec.type === 'datetime' ? 'text' : 'decimal'} value={c[which]} onChange={(e) => onChange({ [which]: e.target.value } as Partial<ConditionDraft>)} placeholder={hint} aria-label={name} />
      );
      valueField = c.op === 'between' ? (
        <span className={styles.pair}>
          {one('text', `Valor inicial da ${label}`)}
          <span>e</span>
          {one('text2', `Valor final da ${label}`)}
        </span>
      ) : (
        one('text', `Valor da ${label}`)
      );
    }
  }

  return (
    <div className={styles.condition}>
      <select className={cx(ui.input, styles.column)} value={c.column} onChange={(e) => onColumn(e.target.value)} aria-label={`Coluna da ${label}`}>
        <option value="">Coluna…</option>
        {columns.map((col) => (
          <option key={col.id} value={col.id}>
            {col.header}
          </option>
        ))}
      </select>
      <select className={cx(ui.input, styles.operator)} value={c.op} onChange={(e) => onChange({ op: e.target.value as ConditionDraft['op'] })} aria-label={`Operador da ${label}`} disabled={!spec}>
        {ops.map((op) => (
          <option key={op} value={op}>
            {OPERATOR_LABEL[op]}
          </option>
        ))}
      </select>
      <button type="button" className={cx(ui.btn, ui.ghost, ui.sm, ui.iconBtn, styles.remove)} onClick={onRemove} aria-label={`Remover a ${label}`} title="Remover condição">
        <Icon name="x" size={14} />
      </button>
      {valueField && <div className={styles.value}>{valueField}</div>}
    </div>
  );
}

/**
 * The button that opens the advanced filter of the table on screen and, when it has one, its chip: the number of
 * conditions (the expression in the tooltip), a click opens it to edit, the × removes it. Each table keeps its own
 * filter (its columns differ); the tooltip names the other tables that have one.
 */
export function AdvancedFilterButton({
  active,
  others,
  onOpen,
  onRemove,
}: {
  active: { conditions: number; text: string } | null;
  /** The other tables that keep an advanced filter of their own (applied again when opened). */
  others: readonly string[];
  onOpen: () => void;
  onRemove: () => void;
}) {
  const kept = others.length > 0 ? ` Também há filtro avançado em: ${others.join(', ')} (vale ao abrir a tabela).` : '';
  if (!active)
    return (
      <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} onClick={onOpen} aria-haspopup="dialog" title={`Condições sobre qualquer coluna desta tabela, com E e OU.${kept}`}>
        <Icon name="sliders" size={14} />
        Filtro avançado
      </button>
    );
  return (
    <span className={styles.chip} title={`${active.text}${kept}`}>
      <button type="button" className={styles.chipOpen} onClick={onOpen} aria-haspopup="dialog" aria-label={`Editar o filtro avançado: ${active.text}`}>
        <Icon name="sliders" size={13} />
        Filtro avançado: {active.conditions} {active.conditions === 1 ? 'condição' : 'condições'}
      </button>
      <button type="button" className={styles.chipRemove} aria-label="Remover filtro avançado" onClick={onRemove}>
        <Icon name="x" size={13} strokeWidth={2.4} />
      </button>
    </span>
  );
}
