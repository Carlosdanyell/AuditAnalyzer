/**
 * Workspace of the CT2 integrity module after the analysis (docs/REGRAS_CT2_INTEGRIDADE.md, section 9; flow revisions of
 * 25 and 26/11/2026): Leitura (with the tie-out matrix), Visão geral (the result of the analysis first, then the
 * composition of the extraction), Análise (the filter bar with the Teste filter and "Parâmetros", the tables on the
 * whole screen) and Exportação. The common filter of the Visão geral and the Análise and the side panel of a document
 * (over the screen) live here; the shell (App.tsx) owns the files, the processing and the view chosen in the rail.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Ct2TestCode } from '../../../config/ct2IntegritySchema';
import { AnalysisLayout, TestFilter, TestNote } from '../../../components/AnalysisLayout';
import { Ct2ReconciliationView } from '../../../components/Ct2ReconciliationView';
import { Icon } from '../../../components/Icon';
import ui from '../../../components/ui.module.css';
import {
  CT2_ACCOUNT_GROUPS,
  CT2_ACCOUNT_GROUP_LABEL,
  CT2_FINDING_GROUPS,
  CT2_FINDING_GROUP_LABEL,
  isCt2Reconciliation,
  isCt2Summary,
  type Ct2AccountGroup,
  type Ct2Filter,
  type Ct2FindingGroup,
  type Ct2MatrixRow,
  type Ct2RunParameters,
  type Ct2TableFilter,
  type Ct2TableId,
  type Ct2TestsData,
} from '../../../shared/modules/ct2Integrity';
import { ExportView } from '../../views/ExportView';
import { TablesView, type TableRequest } from '../../views/TablesView';
import { CT2_EXPORT, ct2TooLarge } from '../../views/ct2Export';
import { useAdvancedFilters } from '../../useAdvancedFilters';
import type { WorkspaceProps } from '../workspace';
import { MIXED_KEY, ct2AnalysisTests, ct2TestTarget } from './analysisTests';
import { Ct2DocumentDialog } from './Ct2DocumentPanel';
import { Ct2ExportSelection } from './Ct2ExportSelection';
import { Ct2FilterBar } from './Ct2FilterBar';
import { Ct2OverviewView } from './Ct2OverviewView';
import { Ct2Parameters } from './Ct2Parameters';
import { commonOf, filterChips, ownOf, withFilter } from './filters';
import styles from './Ct2Workspace.module.css';

export const CT2_TABLES: { id: Ct2TableId; label: string }[] = [
  { id: 'ct2Exceptions', label: 'Ocorrências' },
  { id: 'ct2Documents', label: 'Documentos' },
  { id: 'ct2Batches', label: 'Lotes' },
  { id: 'ct2Days', label: 'Dias' },
  { id: 'ct2Accounts', label: 'Contas' },
  { id: 'ct2Base', label: 'Base' },
];

/** Tables whose rows open the side panel of their document. */
const DOCUMENT_TABLES: ReadonlySet<Ct2TableId> = new Set(['ct2Documents', 'ct2Exceptions', 'ct2Base']);

/** The columns behind each grouping of Contas: one of them in the extraction is enough. */
const GROUP_FIELDS: Record<Ct2AccountGroup, readonly string[]> = {
  account: ['debitAccount', 'creditAccount'],
  costCenter: ['costCenterDebit', 'costCenterCredit'],
  item: ['itemDebit', 'itemCredit'],
};

const FIRST: TableRequest = { table: 'ct2Exceptions', filter: {} };

/** The Misto documents chosen in the list: the origin filter is Misto alone, on Documentos, without a test. */
const mixedOn = (filter: Ct2Filter, request: TableRequest) => request.table === 'ct2Documents' && !request.filter.test && filter.origins?.length === 1 && filter.origins[0] === 'mixed';

/** The state of the workspace (filter, table, side panel) stays while the views change; each view is a new element (its entrance). */
export function Ct2Workspace({ viewClassName, client, module, view, onView, reconciliation: anyReconciliation, summary: anySummary, analysisId, onAnalyzed }: WorkspaceProps) {
  const [filter, setFilter] = useState<Ct2Filter>({});
  /** The table and its own filter (test, group, intervention, document, search, columns); the common filter is merged in. */
  const [request, setRequest] = useState<TableRequest>(FIRST);
  const [refresh, setRefresh] = useState(0);
  const [opened, setOpened] = useState<number | null>(null);
  const [lists, setLists] = useState<{ segments: string[]; routines: string[] }>({ segments: [], routines: [] });
  const [matrix, setMatrix] = useState<Ct2MatrixRow[] | null>(null);
  const [tests, setTests] = useState<Ct2TestsData | null>(null);
  /** The advanced filter of each table (11/12/2026). */
  const advanced = useAdvancedFilters<Ct2TableId>(analysisId, tableLabel);

  // A new analysis starts the filters, the tables and the side panel over.
  useEffect(() => {
    setFilter({});
    setRequest(FIRST);
    setOpened(null);
  }, [analysisId]);

  // The choices of the filter bar (segments and routines of the whole extraction) and the tie-out matrix.
  useEffect(() => {
    let current = true;
    setMatrix(null);
    void Promise.all([client.query({ type: 'overview', filter: {} }), client.query({ type: 'segmentPanel', filter: {} })])
      .then(([overview, panel]) => {
        if (!current) return;
        setLists({ segments: overview.data.segments.map((s) => s.label), routines: overview.data.routines.map((r) => r.routine).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)) });
        setMatrix(panel.data.matrix);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [client, analysisId, refresh]);

  // The tests with their rows in each table, under the common filter (the list and the Teste filter of the Análise).
  const advancedOn = advanced.list;
  const filterKey = JSON.stringify([filter, advancedOn]);
  useEffect(() => {
    if (view !== 'analysis') return;
    let current = true;
    void client
      .query({ type: 'tests', filter, ...(advancedOn.length > 0 && { advanced: advancedOn }) })
      .then((answer) => current && setTests(answer.data))
      .catch(() => {});
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, filterKey, refresh, analysisId, view]);

  const openTable = useCallback(
    (table: Ct2TableId, own: Ct2TableFilter) => {
      setRequest({ table, filter: ownOf(own) });
      onView('analysis');
    },
    [onView],
  );

  /** A test of the result of the Visão geral: the Análise with the table that counts it (Misto: Documentos with the origin). */
  const openTest = useCallback(
    (key: string, table: Ct2TableId) => {
      if (key === MIXED_KEY) {
        setFilter((before) => commonOf(withFilter(before, 'origins', ['mixed'])));
        setRequest({ table: 'ct2Documents', filter: {} });
      } else setRequest({ table, filter: { test: key as Ct2TestCode } });
      onView('analysis');
    },
    [onView],
  );

  const reapply = useCallback(
    async (parameters: Ct2RunParameters) => {
      const answer = await client.query({ type: 'analyze', parameters });
      onAnalyzed(answer.reconciliation, answer.summary);
      setRefresh((n) => n + 1);
    },
    [client, onAnalyzed],
  );

  const merged = useMemo<TableRequest>(
    () => {
      const own = advanced.of(request.table as Ct2TableId);
      return { ...request, filter: { ...ownOf(request.filter as Ct2TableFilter), ...filter, ...(own && { advanced: own }) } };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [request, filter, advancedOn],
  );
  // The search lives in the filter bar: it stays when another table is opened, and so does the test when the new table lists it.
  const onRequest = useCallback(
    (r: TableRequest) =>
      setRequest((before) => {
        const own = ownOf(r.filter as Ct2TableFilter);
        if (r.table === before.table) return { ...r, filter: own };
        const { search, test } = before.filter as Ct2TableFilter;
        const keep: Ct2TableFilter = { ...own };
        if (search && own.search === undefined) keep.search = search;
        if (test && own.test === undefined && tests && ct2TestTarget(tests, test, r.table as Ct2TableId) === r.table) keep.test = test;
        return { ...r, filter: keep };
      }),
    [tests],
  );
  const onSearch = useCallback(
    (text: string) =>
      setRequest((before) => {
        const { search: _drop, ...rest } = before.filter;
        void _drop;
        return { ...before, filter: text.trim() ? { ...rest, search: text } : rest };
      }),
    [],
  );
  const onFilter = useCallback((next: Ct2Filter) => setFilter(commonOf(next)), []);

  if (!isCt2Reconciliation(anyReconciliation)) return null;
  const reconciliation = anyReconciliation;
  const summary = anySummary && isCt2Summary(anySummary) ? anySummary : null;
  const preview = module.preview;
  const table = request.table as Ct2TableId;
  const own = ownOf(request.filter as Ct2TableFilter);
  const failures = reconciliation.checks.filter((c) => c.severity === 'error' && !c.passed);
  const accountGroups = CT2_ACCOUNT_GROUPS.filter((g) => reconciliation.files.some((f) => f.header.mapped.some((m) => GROUP_FIELDS[g].includes(m.field))));
  /** A row of Contas grouped by account: its lines in the Base, by the exact account and its segment. */
  const openAccount = (row: Record<string, unknown>) => {
    const segment = lists.segments.indexOf(String(row.segment));
    const code = String(row.code);
    if (code === '(vazio)') return;
    setFilter((before) => commonOf({ ...before, account: { code, prefix: false }, ...(segment >= 0 && { segment }) }));
    setRequest({ table: 'ct2Base', filter: {} });
  };

  /** A test chosen in the list or in the Teste filter: the table on screen when it lists it, Ocorrências otherwise. */
  const selectTest = (key: string | null) => {
    if (key === MIXED_KEY) {
      onFilter(withFilter(filter, 'origins', ['mixed']));
      setRequest({ table: 'ct2Documents', filter: own.search ? { search: own.search } : {} });
      return;
    }
    if (key === null) {
      if (mixedOn(filter, request)) onFilter(withFilter(filter, 'origins', undefined));
      const { test: _t, ...rest } = own;
      void _t;
      setRequest({ ...request, filter: rest });
      return;
    }
    const target = tests ? ct2TestTarget(tests, key, table) : 'ct2Exceptions';
    const keep: Ct2TableFilter = target === table ? { ...own } : own.search ? { search: own.search } : {};
    setRequest({ table: target, filter: { ...keep, test: key as Ct2TestCode } });
  };
  const analysisTests = tests ? ct2AnalysisTests(tests, table) : [];
  const selectedKey = own.test ?? (mixedOn(filter, request) ? MIXED_KEY : null);
  const selected = analysisTests.find((t) => t.key === selectedKey) ?? null;

  const dialog =
    opened !== null ? (
      <Ct2DocumentDialog
        client={client}
        index={opened}
        segments={lists.segments}
        onClose={() => setOpened(null)}
        onBase={(index) => {
          setOpened(null);
          openTable('ct2Base', { document: index });
        }}
      />
    ) : null;

  return (
    <>
      <div className={viewClassName} key={view}>
        {content()}
      </div>
      {dialog}
    </>
  );

  function content() {
    if (view === 'overview') {
      return (
        <div className={styles.stack}>
          <Ct2FilterBar filter={filter} onChange={onFilter} segments={lists.segments} routines={lists.routines} table={null} />
          <Ct2OverviewView client={client} filter={filter} onFilter={onFilter} onOpenTable={openTable} onOpenTest={openTest} onOpenDocument={setOpened} conclusion={summary?.analysis?.conclusion ?? null} refreshKey={refresh} />
        </div>
      );
    }
    if (view === 'analysis') {
      const drop = (key: keyof Ct2TableFilter) => {
        const next = { ...own };
        delete next[key];
        setRequest({ ...request, filter: next });
      };
      const setOwn = (next: Ct2TableFilter) => setRequest({ ...request, filter: next });
      return (
        <AnalysisLayout>
          <Ct2FilterBar
            filter={filter}
            onChange={onFilter}
            segments={lists.segments}
            routines={lists.routines}
            table={table}
            search={{ value: request.filter.search ?? '', onSearch }}
            lead={
              <>
                <TestFilter tests={analysisTests} selected={selectedKey} onSelect={selectTest} loading={tests === null} />
                {table !== 'ct2Accounts' && advanced.button(table)}
              </>
            }
            otherFilter={selectedKey !== null || advanced.of(table) !== undefined}
            tools={summary?.analysis ? <Ct2Parameters current={summary.analysis.parameters} onReapply={reapply} /> : null}
          />
          <TestNote test={selected} onClear={() => selectTest(null)} />
          <TablesView
            fill
            client={client}
            scope={0}
            request={merged}
            onRequest={onRequest}
            tabs={CT2_TABLES}
            originFilters={false}
            search={false}
            summary={tableSummary(filter, own, table, lists.segments, advanced.of(table) !== undefined)}
            refreshKey={refresh}
            emptyHint="Mude a busca, o teste ou tire um dos filtros."
            {...(DOCUMENT_TABLES.has(table) && { onRowClick: (_row: unknown, document: number | null) => document !== null && setOpened(document) })}
            {...(table === 'ct2Accounts' && (own.groupBy ?? 'account') === 'account' && { onRowClick: openAccount })}
            rowsAction={(total) => <Ct2ExportSelection client={client} selection={{ table, filter: merged.filter, ...(merged.sort && { sort: merged.sort }) }} total={total} failures={failures} />}
            tableTools={
              (table === 'ct2Exceptions' || table === 'ct2Accounts' || (table === 'ct2Batches' && own.intervention) || table === 'ct2Base') && (
                <>
                  {table === 'ct2Exceptions' && (
                    <select
                      className={ui.input}
                      value={own.group ?? ''}
                      onChange={(e) => (e.target.value === '' ? drop('group') : setOwn({ ...own, group: e.target.value as Ct2FindingGroup }))}
                      aria-label="Grupo"
                    >
                      <option value="">Todos os grupos</option>
                      {CT2_FINDING_GROUPS.map((g) => (
                        <option key={g} value={g}>
                          {CT2_FINDING_GROUP_LABEL[g]}
                        </option>
                      ))}
                    </select>
                  )}
                  {table === 'ct2Accounts' && accountGroups.length > 1 && (
                    <label className={styles.toggle}>
                      Agrupar por
                      <select className={ui.input} value={own.groupBy ?? 'account'} onChange={(e) => (e.target.value === 'account' ? drop('groupBy') : setOwn({ ...own, groupBy: e.target.value as Ct2AccountGroup }))}>
                        {accountGroups.map((g) => (
                          <option key={g} value={g}>
                            {CT2_ACCOUNT_GROUP_LABEL[g]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {table === 'ct2Batches' && own.intervention && (
                    <span className={styles.chip}>
                      <Icon name="filter" size={13} />
                      Lotes com intervenção manual
                      <button type="button" aria-label="Remover filtro de intervenção manual" onClick={() => drop('intervention')}>
                        <Icon name="x" size={13} strokeWidth={2.4} />
                      </button>
                    </span>
                  )}
                  {table === 'ct2Base' && own.document !== undefined && (
                    <span className={styles.chip}>
                      <Icon name="filter" size={13} />
                      Linhas de um documento
                      <button type="button" aria-label="Remover filtro de documento" onClick={() => drop('document')}>
                        <Icon name="x" size={13} strokeWidth={2.4} />
                      </button>
                    </span>
                  )}
                  {table === 'ct2Base' && (
                    <label className={styles.toggle}>
                      <input type="checkbox" checked={!!own.allColumns} onChange={(e) => (e.target.checked ? setOwn({ ...own, allColumns: true }) : drop('allColumns'))} />
                      Mostrar todas as colunas
                    </label>
                  )}
                </>
              )
            }
          />
          {advanced.panel(client, 0, merged.filter)}
        </AnalysisLayout>
      );
    }
    if (view === 'export') {
      return (
        <ExportView
          client={client}
          scopes={null}
          scope={0}
          onScopeChange={() => {}}
          failures={failures}
          content={CT2_EXPORT}
          unavailable={ct2TooLarge(summary)}
        />
      );
    }
    return <Ct2ReconciliationView data={reconciliation} summary={summary} preview={preview} matrix={matrix} />;
  }
}

/** The line after the row count: the filters this table applies (the dimmed ones are left out) and the search. */
const tableLabel = (id: Ct2TableId) => CT2_TABLES.find((t) => t.id === id)?.label ?? id;

function tableSummary(filter: Ct2Filter, own: Ct2TableFilter, table: Ct2TableId, segments: readonly string[], advanced: boolean): string | null {
  const names = filterChips(filter, segments, table)
    .filter((c) => c.applies)
    .map((c) => c.label);
  if (own.test) names.push(`teste ${own.test}`);
  if (own.group) names.push(CT2_FINDING_GROUP_LABEL[own.group]);
  if (own.intervention) names.push('intervenção manual');
  if (own.document !== undefined) names.push('documento');
  if (advanced) names.push('filtro avançado');
  const search = own.search?.trim();
  const parts = [names.length > 0 ? `filtrado por ${names.join(', ')}` : null, search ? `busca “${search}”` : null].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}
