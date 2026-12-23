import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AnyTableFilter, AnyTableId, Cell, ColumnSpec, OriginFilter, Sort, TableTotals } from '../../shared/protocol';
import { count, formatCents, formatDateTime, formatDay, formatInteger } from '../../shared/format';
import { SEGREGATION_PT, balanceText } from '../../shared/segregation';
import type { WorkerClient } from '../workerClient';
import { loadDensity, saveDensity, type TableDensity } from '../densityStore';
import { currentZoom } from '../zoomStore';
import { Icon } from '../../components/Icon';
import { cx } from '../../components/cx';
import ui from '../../components/ui.module.css';
import styles from './TablesView.module.css';

export const TABLES: { id: AnyTableId; label: string }[] = [
  { id: 'documents', label: 'Documentos' },
  { id: 'baseRows', label: 'Base de linhas' },
  { id: 'deletions', label: 'Exclusões' },
  { id: 'changes', label: 'Alterações' },
  { id: 'unbalanced', label: 'Desbalanceados' },
  { id: 'discardedChanges', label: 'Alterações descartadas' },
  { id: 'segregation', label: 'Tipo de saldo' },
];

const OPERATION_LABEL = { insert: 'Inclusão', update: 'Alteração', delete: 'Exclusão', restore: 'Recuperação' };

/** Filters of the segregated analysis (section 13) shown in the panel chip. */
function segregationFilterText(filter: AnyTableFilter, balanceType: { expectedFrom: string; expectedTo: string }): string[] {
  const t = (template: string) => balanceText(template, balanceType);
  const parts: string[] = [];
  if (filter.phase) parts.push(`fase ${t(SEGREGATION_PT.phases[filter.phase])}`);
  if (filter.operation) parts.push(OPERATION_LABEL[filter.operation]);
  if (filter.exception) parts.push(filter.exception === 'any' ? 'com exceção' : t(SEGREGATION_PT.exceptions[filter.exception]));
  if (filter.informative) parts.push(t(SEGREGATION_PT.informatives[filter.informative]));
  if (filter.mark) parts.push(SEGREGATION_PT.marks[filter.mark]);
  return parts;
}

const CATEGORY_LABEL = { deleted: 'Excluídos', changed: 'Alterados', unbalanced: 'Desbalanceados', posted: 'Postados' };
const ORIGINS: { id: OriginFilter; label: string }[] = [
  { id: 'manual', label: 'Manual' },
  { id: 'automatic', label: 'Automático' },
  { id: 'mixed', label: 'Misto' },
  { id: 'unidentified', label: 'Não identificado' },
];

export interface TableRequest {
  table: AnyTableId;
  filter: AnyTableFilter;
  sort?: Sort;
}

const PAGE = 200;
/** Row height of each density (comfortable is the default; the choice is a screen preference, densityStore.ts). */
const ROW_HEIGHT: Record<TableDensity, number> = { comfortable: 36, compact: 28 };
/** A text column at least this wide holds long texts (history): its full text opens on focus of the row. */
const LONG_TEXT = 200;

/** The density read once per session, so a table opened later starts with it (no jump). */
let densityCache: TableDensity | null = null;

/** Limits of a column width set by the user (px). */
export const COLUMN_MIN = 48;
export const COLUMN_MAX = 1200;
/** Step of the arrows on the handle of a column (with Shift, four times). */
const COLUMN_STEP = 16;
/**
 * Widths set by the user by dragging the border of a header (30/11/2026, like the browse of the ERP), by table and
 * column: kept for the session, so they survive a change of view; never stored (a screen choice, like the hidden
 * columns).
 */
const widthCache: Record<string, Record<string, number>> = {};

export const clampWidth = (width: number) => Math.min(COLUMN_MAX, Math.max(COLUMN_MIN, Math.round(width)));

/**
 * Search box with its own text, sent after a short pause. `value` is the search of the request: when it changes from
 * outside (another table, a cleared filter), the box follows it.
 */
export function SearchBox({ value, onSearch, placeholder = 'Buscar nas colunas de texto…', className }: { value: string; onSearch: (text: string) => void; placeholder?: string; className?: string | undefined }) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value;
      setText(value);
    }
  }, [value]);
  useEffect(() => {
    if (text === sent.current) return;
    const id = setTimeout(() => {
      sent.current = text;
      onSearch(text);
    }, 250);
    return () => clearTimeout(id);
  }, [text, onSearch]);
  return (
    <span className={cx(styles.searchBox, className)}>
      <Icon name="search" size={16} />
      <input type="search" className={cx(ui.input, styles.search)} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} aria-label="Buscar" />
    </span>
  );
}

function formatCell(value: Cell, type: ColumnSpec['type']): string {
  if (value === null || value === '') return '';
  if (typeof value === 'string') return value;
  switch (type) {
    case 'money':
      return formatCents(value);
    case 'datetime':
      return formatDateTime(value);
    case 'date':
      return formatDay(value);
    case 'int':
      return formatInteger(value);
    default:
      return String(value);
  }
}

/**
 * Columns that repeat others of the table, hidden until chosen in "Colunas": the key of the document, beside its date,
 * batch, sub-batch and number.
 */
const HIDDEN_AT_FIRST: Partial<Record<AnyTableId, string[]>> = { documents: ['documento'], unbalanced: ['documento'] };

interface TablesViewProps {
  client: WorkerClient;
  scope: number;
  request: TableRequest;
  onRequest: (request: TableRequest) => void;
  /** Tabs shown above the grid (default: the six analysis tables). */
  tabs?: { id: AnyTableId; label: string }[];
  /** The filters of the CFGR700 (origin, panel category and phase); off for the other modules, which bring theirs in `toolbar`. */
  originFilters?: boolean;
  /** Text of the empty table (the filters of the module). */
  emptyHint?: string;
  /** Makes rows clickable; receives the row as { columnId: value } and its document block, when the worker gives it (CT2). */
  onRowClick?: (row: Record<string, Cell>, document: number | null) => void;
  /** Value of the "documento" column of the highlighted row. */
  selectedKey?: string | null;
  /** Extra controls in the toolbar. */
  toolbar?: ReactNode;
  /** Changing it reloads the current rows (e.g. after editing a justification). */
  refreshKey?: number;
  /** Configured balance types (section 13), shown in the filter chip. */
  balanceType?: { expectedFrom: string; expectedTo: string };
  /** False when the module shows the search elsewhere (the CT2 filter bar); default true. */
  search?: boolean;
  /** Short text after the row count (e.g. the filters in force). */
  summary?: ReactNode;
  /**
   * The Análise (26/11/2026): the table takes the height left on the screen; the controls stand in two rows at most —
   * the bar of filters (`lead`, the origin, the chip of the panel, `toolbar` and the search), then the tabs with
   * `tableTools`, the row count and the view tools.
   */
  fill?: boolean;
  /** The grid as tall as its rows, up to the usual height (a short list leaves no empty area below it). */
  fit?: boolean;
  /** First controls of the bar (the Teste filter, the period). */
  lead?: ReactNode;
  /** Between the bar and the tabs (the rule of the chosen test). */
  note?: ReactNode;
  /** Controls of the table on screen, beside the tabs (fill only). */
  tableTools?: ReactNode;
  /** False hides the chip of the filter of the panel (the Teste chip already names it). */
  panelChip?: boolean;
  /** Action over the rows of the table (the export of the selection of the CT2), with their number (null while loading). */
  rowsAction?: (total: number | null) => ReactNode;
}

export function TablesView({
  client,
  scope,
  request,
  onRequest,
  tabs = TABLES,
  onRowClick,
  selectedKey,
  toolbar,
  refreshKey = 0,
  balanceType = { expectedFrom: '9', expectedTo: '1' },
  originFilters = true,
  emptyHint = 'Ajuste a busca, a origem ou remova o filtro do painel.',
  search: showSearch = true,
  summary,
  fill = false,
  fit = false,
  lead,
  note,
  tableTools,
  panelChip = true,
  rowsAction,
}: TablesViewProps) {
  const [columns, setColumns] = useState<ColumnSpec[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [totals, setTotals] = useState<TableTotals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [density, setDensity] = useState<TableDensity>(densityCache ?? 'comfortable');
  /** Columns hidden by the user, by table (this session only). */
  const [hidden, setHidden] = useState<Record<string, string[]>>(HIDDEN_AT_FIRST);
  /** Widths set by the user, by table (this session only). */
  const [widths, setWidths] = useState<Record<string, Record<string, number>>>(() => ({ ...widthCache }));
  const pages = useRef(new Map<number, Cell[][]>());
  const documentPages = useRef(new Map<number, (number | null)[]>());
  const requested = useRef(new Set<number>());
  const generation = useRef(0);
  const [, setVersion] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastQuery = useRef('');
  /**
   * The row last clicked (or opened with Enter), highlighted until another table, filter or sort (11/12/2026): the
   * reader keeps the place of the line whose detail was opened. A module that names the row (selectedKey) decides it.
   */
  const [clicked, setClicked] = useState<number | null>(null);

  // The density saved on this computer, read once per session.
  useEffect(() => {
    if (densityCache !== null) return;
    let current = true;
    void loadDensity().then((d) => {
      densityCache = d;
      if (current) setDensity(d);
    });
    return () => {
      current = false;
    };
  }, []);
  const chooseDensity = (d: TableDensity) => {
    densityCache = d;
    setDensity(d);
    void saveDensity(d);
  };

  const requestRef = useRef(request);
  useEffect(() => {
    requestRef.current = request;
  });
  const onSearch = useMemo(
    () => (text: string) => {
      const { search: _drop, ...rest } = requestRef.current.filter;
      void _drop;
      onRequest({ ...requestRef.current, filter: text.trim() ? { ...rest, search: text } : rest });
    },
    [onRequest],
  );

  const key = useMemo(() => JSON.stringify([scope, request, refreshKey]), [scope, request, refreshKey]);

  const loadPage = (page: number, gen: number) => {
    if (requested.current.has(page)) return;
    requested.current.add(page);
    client
      .query({ type: 'page', scope, table: request.table, ...(request.sort && { sort: request.sort }), filter: request.filter, offset: page * PAGE, limit: PAGE })
      .then((answer) => {
        if (gen !== generation.current) return;
        pages.current.set(page, answer.rows);
        if (answer.documents) documentPages.current.set(page, answer.documents);
        setColumns(answer.columns);
        setTotal(answer.total);
        setTotals(answer.totals ?? null);
        setError(null);
        setVersion((v) => v + 1);
      })
      .catch((e: Error) => gen === generation.current && setError(e.message));
  };

  // New table, filter or sort: start over from the first page.
  useEffect(() => {
    const sameQuery = lastQuery.current === JSON.stringify([scope, request]);
    lastQuery.current = JSON.stringify([scope, request]);
    generation.current++;
    pages.current = new Map();
    documentPages.current = new Map();
    requested.current = new Set();
    setTotal(null);
    setTotals(null);
    // A refresh of the same query keeps the scroll position.
    if (!sameQuery) {
      scrollRef.current?.scrollTo({ top: 0 });
      setClicked(null);
    }
    loadPage(0, generation.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const rowHeight = ROW_HEIGHT[density];
  const virtualizer = useVirtualizer({
    count: total ?? 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 20,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowHeight]);
  const items = virtualizer.getVirtualItems();

  useEffect(() => {
    if (items.length === 0) return;
    const first = Math.floor(items[0]!.index / PAGE);
    const last = Math.floor(items[items.length - 1]!.index / PAGE);
    for (let p = first; p <= last; p++) loadPage(p, generation.current);
  });

  // The width of the grid, so a table narrower than the screen fills it (26/11/2026).
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setRoom(box.clientWidth));
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const hiddenHere = useMemo(() => new Set(hidden[request.table] ?? []), [hidden, request.table]);
  const widthsHere = widths[request.table] ?? {};
  const setWidth = (column: string, width: number | null) => {
    const { [column]: _old, ...rest } = widths[request.table] ?? {};
    void _old;
    const table = width === null ? rest : { ...rest, [column]: clampWidth(width) };
    widthCache[request.table] = table;
    setWidths({ ...widths, [request.table]: table });
  };
  const resetWidths = () => {
    delete widthCache[request.table];
    const { [request.table]: _drop, ...rest } = widths;
    void _drop;
    setWidths(rest);
  };
  /**
   * The columns shown, with their index in the rows of the worker and the width set by the user; the room left goes to
   * the widest text column the user did not size.
   */
  const shown = stretchColumns(
    columns
      .map((c, at) => ({ ...c, at, ...(widthsHere[c.id] !== undefined && { width: widthsHere[c.id]!, fixed: true }) }))
      .filter((c) => !hiddenHere.has(c.id)),
    room,
  );
  const sized = Object.keys(widthsHere).some((id) => columns.some((c) => c.id === id));
  const setHiddenHere = (ids: string[]) => setHidden({ ...hidden, [request.table]: ids });
  const width = shown.reduce((w, c) => w + c.width, 0);
  const setFilter = (filter: AnyTableFilter) => onRequest({ ...request, filter });
  const toggleSort = (column: string) => {
    const s = request.sort;
    const sort: Sort | undefined =
      s?.column !== column ? { column, direction: 'asc' } : s.direction === 'asc' ? { column, direction: 'desc' } : undefined;
    onRequest({ table: request.table, filter: request.filter, ...(sort && { sort }) });
  };
  const { category, period, origin } = request.filter;
  const segregation = segregationFilterText(request.filter, balanceType);

  const tabsNav = (
    <nav className={cx(ui.segmented, styles.tabs)} aria-label="Tabelas">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className={t.id === request.table ? ui.segmentActive : ui.segment}
          aria-current={t.id === request.table ? 'page' : undefined}
          onClick={() => onRequest({ table: t.id, filter: {} })}
        >
          {t.label}
        </button>
      ))}
    </nav>
  );
  const search = showSearch && <SearchBox key={request.table} value={request.filter.search ?? ''} onSearch={onSearch} />;
  const filters = (
    <>
      {originFilters && (
        <select
          className={ui.input}
          value={origin ?? ''}
          onChange={(e) => {
            const { origin: _o, ...rest } = request.filter;
            void _o;
            setFilter(e.target.value ? { ...rest, origin: e.target.value as OriginFilter } : rest);
          }}
          aria-label="Origem"
        >
          <option value="">Todas as origens</option>
          {ORIGINS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      {originFilters && panelChip && (category || period || segregation.length > 0) && (
        <span className={styles.chip}>
          <Icon name="filter" size={13} />
          {category ? `${CATEGORY_LABEL[category]} ` : 'Eventos '}
          {period && period.startDay > -2147483648 ? `de ${formatDay(period.startDay)} a ${formatDay(period.endDay)}` : 'no log completo'}
          {segregation.length > 0 && ` · ${segregation.join(' · ')}`}
          <button
            type="button"
            aria-label="Remover filtro do painel"
            onClick={() => {
              const { category: _c, period: _p, phase: _f, operation: _o, exception: _e, informative: _i, mark: _m, ...rest } = request.filter;
              void [_c, _p, _f, _o, _e, _i, _m];
              setFilter(rest);
            }}
          >
            <Icon name="x" size={13} strokeWidth={2.4} />
          </button>
        </span>
      )}
      {toolbar}
    </>
  );
  const countText = (
    <p className={styles.summaryText}>
      <span className={cx(styles.count, total === null && styles.counting)} aria-live="polite">
        {total === null ? 'Carregando…' : count(total, 'linha', 'linhas')}
      </span>
      {summary && <span className={styles.summaryMore}>{summary}</span>}
    </p>
  );
  const viewTools = (
    <span className={styles.viewTools}>
      {rowsAction?.(total)}
      {sized && (
        <button type="button" className={cx(ui.btn, ui.ghost, ui.sm)} onClick={resetWidths} title="Volta todas as colunas desta tabela à largura automática">
          <Icon name="refresh" size={15} />
          Larguras automáticas
        </button>
      )}
      {columns.length > 1 && <ColumnChooser columns={columns} hidden={hiddenHere} onChange={setHiddenHere} />}
      <span className={cx(ui.segmented, styles.density)} role="group" aria-label="Densidade das linhas">
        {(['comfortable', 'compact'] as const).map((d) => (
          <button
            key={d}
            type="button"
            className={density === d ? ui.segmentActive : ui.segment}
            aria-pressed={density === d}
            title={d === 'comfortable' ? 'Linhas confortáveis' : 'Linhas compactas'}
            onClick={() => chooseDensity(d)}
          >
            <Icon name={d === 'comfortable' ? 'rowsComfortable' : 'rowsCompact'} size={15} />
            <span>{d === 'comfortable' ? 'Confortável' : 'Compacta'}</span>
          </button>
        ))}
      </span>
    </span>
  );
  const hasBar = !!lead || showSearch || originFilters || !!toolbar;

  return (
    <div className={cx(styles.view, fill && styles.fill)}>
      {fill ? (
        <>
          {hasBar && (
            <section className={styles.bar} aria-label="Filtros">
              {lead}
              {filters}
              {search}
            </section>
          )}
          {note}
          <div className={styles.head}>
            {tabsNav}
            {tableTools}
            {countText}
            {viewTools}
          </div>
        </>
      ) : (
        <>
          {tabsNav}
          <div className={styles.toolbar}>
            {search}
            {filters}
          </div>
          <div className={styles.summary}>
            {countText}
            {viewTools}
          </div>
        </>
      )}

      {totals && <TotalsLine totals={totals} />}

      {error && (
        <p className={cx(ui.alert, ui.error)} role="alert">
          <Icon name="xCircle" size={17} />
          <span>{error}</span>
        </p>
      )}

      <div className={cx(styles.grid, fit && styles.gridFit)} data-density={density} ref={scrollRef} role="table" aria-rowcount={(total ?? 0) + 1}>
        <div className={styles.header} style={{ width }} role="row">
          {shown.map((c) => {
            const active = request.sort?.column === c.id;
            return (
              <div
                key={c.id}
                role="columnheader"
                aria-sort={active ? (request.sort!.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                className={styles.thCell}
                style={{ width: c.width }}
              >
                <button type="button" className={cx(styles.th, c.type !== 'text' && styles.num)} onClick={() => toggleSort(c.id)} title={`${c.header} — clique para ordenar`}>
                  <span className={styles.thLabel}>{c.header}</span>
                  <span className={cx(styles.sortIcon, active && styles.sortActive)} aria-hidden="true">
                    <Icon name={active && request.sort!.direction === 'desc' ? 'arrowDown' : 'arrowUp'} size={12} strokeWidth={2.4} />
                  </span>
                </button>
                <ColumnResizer header={c.header} width={c.width} onWidth={(w) => setWidth(c.id, w)} />
              </div>
            );
          })}
        </div>
        <div style={{ height: virtualizer.getTotalSize(), width, position: 'relative' }}>
          {items.map((item) => {
            const row = pages.current.get(Math.floor(item.index / PAGE))?.[item.index % PAGE];
            const document = documentPages.current.get(Math.floor(item.index / PAGE))?.[item.index % PAGE] ?? null;
            const docAt = columns.findIndex((c) => c.id === 'documento');
            const selected = !!row && (selectedKey !== undefined ? selectedKey !== null && docAt >= 0 && row[docAt] === selectedKey : clicked === item.index);
            return (
              <div
                key={item.key}
                role="row"
                aria-rowindex={item.index + 2}
                aria-selected={onRowClick ? selected : undefined}
                tabIndex={onRowClick && row ? 0 : undefined}
                className={`${styles.row} ${item.index % 2 ? styles.odd : ''} ${onRowClick ? styles.clickable : ''} ${selected ? styles.selected : ''}`}
                style={{ transform: `translateY(${item.start}px)`, height: rowHeight }}
                onClick={() => {
                  if (!row || !onRowClick) return;
                  setClicked(item.index);
                  onRowClick(Object.fromEntries(columns.map((c, i) => [c.id, row[i] ?? null])), document);
                }}
                onKeyDown={(e) => {
                  if (row && onRowClick && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setClicked(item.index);
                    onRowClick(Object.fromEntries(columns.map((c, i) => [c.id, row[i] ?? null])), document);
                  }
                }}
              >
                {shown.map((c) => {
                  const text = row ? formatCell(row[c.at] ?? null, c.type) : '';
                  const long = c.type === 'text' && c.width >= LONG_TEXT;
                  return (
                    <span key={c.id} role="cell" className={cx(styles.td, c.type !== 'text' && styles.num, long && styles.long)} style={{ width: c.width }} title={text || undefined}>
                      {!row ? <span className={styles.placeholder} /> : long ? <span className={styles.longText}>{text}</span> : text}
                    </span>
                  );
                })}
              </div>
            );
          })}
        </div>
        {total === 0 && (
          <div className={styles.empty}>
            <span className={styles.emptyIcon}>
              <Icon name="filter" size={20} />
            </span>
            <strong>Nenhuma linha com esses filtros.</strong>
            <span className={ui.muted}>{emptyHint}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Debit, credit and difference of every row under the filters, one line per segment (22/12/2026). */
function TotalsLine({ totals }: { totals: TableTotals }) {
  return (
    <div className={styles.totals} role="group" aria-label="Totais da seleção">
      {totals.segments.map((s) => (
        <dl key={s.label}>
          <dt className={styles.totalsSegment}>{s.label}</dt>
          {(
            [
              ['Débito', s.debitCents],
              ['Crédito', s.creditCents],
              ['Diferença', s.debitCents - s.creditCents],
            ] as const
          ).map(([label, cents]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{formatCents(cents)}</dd>
            </div>
          ))}
        </dl>
      ))}
      {totals.distinctLines !== undefined && (
        <span title="A mesma linha pode ter mais de uma ocorrência e só conta uma vez. Ocorrências de documento, lote e dia ficam fora destes valores.">
          {`Valores de ${count(totals.distinctLines, 'linha distinta', 'linhas distintas')}`}
        </span>
      )}
    </div>
  );
}

/**
 * The columns of a table narrower than its grid, widened to fill it (pure): the room left goes to the widest text
 * column (the history, usually), or is shared by all when there is none. The widths of the worker are the minimum.
 */
export function stretchColumns<C extends { type: ColumnSpec['type']; width: number; fixed?: boolean }>(columns: C[], room: number): C[] {
  const width = columns.reduce((w, c) => w + c.width, 0);
  const extra = Math.floor(room) - width;
  // A column sized by the user keeps its width; with all of them sized, the room stays empty.
  const free = columns.flatMap((c, i) => (c.fixed ? [] : [i]));
  if (free.length === 0 || extra <= 0) return columns;
  let target = -1;
  for (const i of free) {
    const c = columns[i]!;
    if (c.type === 'text' && (target < 0 || c.width > columns[target]!.width)) target = i;
  }
  if (target >= 0) return columns.map((c, i) => (i === target ? { ...c, width: c.width + extra } : c));
  const each = Math.floor(extra / free.length);
  const last = free[free.length - 1]!;
  return columns.map((c, i) => (c.fixed ? c : { ...c, width: c.width + each + (i === last ? extra - each * free.length : 0) }));
}

/**
 * The border of a header, dragged to change the width of the column (30/11/2026). Double click: back to the automatic
 * width. With the keyboard, the arrows change it by 16 px (64 px with Shift).
 */
function ColumnResizer({ header, width, onWidth }: { header: string; width: number; onWidth: (width: number | null) => void }) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [active, setActive] = useState(false);
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={`Largura da coluna ${header}`}
      aria-valuenow={Math.round(width)}
      aria-valuemin={COLUMN_MIN}
      aria-valuemax={COLUMN_MAX}
      tabIndex={0}
      title="Arraste para ajustar a largura; duplo clique volta à largura automática"
      className={cx(styles.resizer, active && styles.resizing)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width };
        setActive(true);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        // The pointer moves in screen pixels; the width is in CSS pixels (the zoom of the interface).
        onWidth(drag.current.width + (e.clientX - drag.current.x) / currentZoom());
      }}
      onPointerUp={(e) => {
        if (!drag.current) return;
        drag.current = null;
        setActive(false);
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setActive(false);
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onWidth(null);
      }}
      onKeyDown={(e) => {
        const step = (e.shiftKey ? 4 : 1) * COLUMN_STEP;
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          onWidth(width + (e.key === 'ArrowRight' ? step : -step));
        }
      }}
    />
  );
}

/** "Colunas": a list of the columns of the table to show or hide (this session only; the export is not affected). */
function ColumnChooser({ columns, hidden, onChange }: { columns: ColumnSpec[]; hidden: ReadonlySet<string>; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const count = columns.filter((c) => hidden.has(c.id)).length;
  const toggle = (c: ColumnSpec) => {
    const next = new Set(hidden);
    if (next.has(c.id)) next.delete(c.id);
    // At least one column stays.
    else if (next.size < columns.length - 1) next.add(c.id);
    onChange([...next]);
  };
  return (
    <span
      ref={box}
      className={styles.chooser}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button ref={button} type="button" className={cx(ui.btn, ui.secondary, ui.sm)} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <Icon name="columns" size={15} />
        Colunas
        {count > 0 && <span className={styles.badge}>{`${count} oculta${count === 1 ? '' : 's'}`}</span>}
      </button>
      {open && (
        <div id={id} className={styles.chooserPanel} role="group" aria-label="Colunas visíveis">
          <ul>
            {columns.map((c) => (
              <li key={c.id}>
                <label>
                  <input type="checkbox" checked={!hidden.has(c.id)} onChange={() => toggle(c)} />
                  {c.header}
                </label>
              </li>
            ))}
          </ul>
          {count > 0 && (
            <button type="button" className={ui.link} onClick={() => onChange([])}>
              Mostrar todas
            </button>
          )}
        </div>
      )}
    </span>
  );
}
