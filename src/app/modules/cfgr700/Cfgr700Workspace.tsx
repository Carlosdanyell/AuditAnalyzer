/**
 * Workspace of the CFGR700 module after the analysis (docs/INTERFACE.md, items 3-7; flow revisions of 25 and 26/11/2026):
 * Leitura, Visão geral (the panel, general or segregated, with the result of the analysis first), Análise (the bar with
 * the Teste filter — the flags and the segregated results —, the period, the origin and the search; the tables on the
 * whole screen; a row opens its document in a side panel), Justificativas and Exportação. The period of the panel lives here, shared by the Visão geral and the
 * Análise.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnalysisLayout, TestFilter, TestNote } from '../../../components/AnalysisLayout';
import { ReconciliationView } from '../../../components/ReconciliationView';
import { isLogReconciliation, isLogSummary, type PanelData, type Period, type TableFilter, type TableId } from '../../../shared/protocol';
import { ExportView, cfgr700ExportContent } from '../../views/ExportView';
import { JustificationsView } from '../../views/JustificationsView';
import { PanelView, PeriodFields, type PanelMode } from '../../views/PanelView';
import { TABLES, TablesView, type TableRequest } from '../../views/TablesView';
import { useAdvancedFilters } from '../../useAdvancedFilters';
import type { WorkspaceProps } from '../workspace';
import { cfgr700AnalysisTests, cfgr700TestOf } from './analysisTests';
import { LogDocumentDialog } from './LogDocumentPanel';

const tableLabel = (id: TableId) => TABLES.find((t) => t.id === id)?.label ?? id;

export function Cfgr700Workspace({ client, view, onView, reconciliation, summary, analysisId, viewClassName, cfgr700: s }: WorkspaceProps) {
  const [tableRequest, setTableRequest] = useState<TableRequest>({ table: 'documents', filter: {} });
  /** Panel mode (docs/REGRAS_CFGR700.md, section 13): kept while the user opens tables and comes back. */
  const [panelMode, setPanelMode] = useState<PanelMode>('general');
  const [justRequest, setJustRequest] = useState<TableRequest>({ table: 'deletionJustifications', filter: {} });
  /** Period and cutoff day of the panel (null = the default of the worker), shared by the Visão geral and the Análise. */
  const [period, setPeriod] = useState<Period | null>(null);
  const [cutoffDay, setCutoffDay] = useState<number | null>(null);
  /** Period kept when the scope is switched from the panel itself ("Ver no Consolidado"). */
  const carried = useRef<Period | null>(null);
  /** A flag without a table chosen in the list: its text is shown. */
  const [noted, setNoted] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelData | null>(null);

  /** The advanced filter of each table. */
  const advanced = useAdvancedFilters<TableId>(analysisId, tableLabel);
  /** The document open in the side panel: index in the scope. */
  const [opened, setOpened] = useState<number | null>(null);
  const table = tableRequest.table as TableId;
  const ownFilter = advanced.of(table);
  const request = useMemo<TableRequest>(() => (ownFilter ? { ...tableRequest, filter: { ...tableRequest.filter, advanced: ownFilter } } : tableRequest), [tableRequest, ownFilter]);
  const onRequest = useCallback((r: TableRequest) => {
    const { advanced: _drop, ...filter } = r.filter;
    void _drop;
    setNoted(null);
    setTableRequest({ ...r, filter });
  }, []);
  useEffect(() => setOpened(null), [s.scope, analysisId, view]);

  // A new analysis starts the tables over (the panel mode and the justification list stay).
  useEffect(() => setTableRequest({ table: 'documents', filter: {} }), [analysisId]);
  // Another scope: the period starts over, unless carried.
  useEffect(() => {
    setPeriod(carried.current);
    carried.current = null;
    setCutoffDay(null);
  }, [s.scope, analysisId]);

  // The panel of the period for the list of the Análise.
  useEffect(() => {
    if (view !== 'analysis') return;
    let current = true;
    client
      .query({ type: 'panel', scope: s.scope, period, cutoffDay })
      .then((answer) => current && setPanel(answer.data))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [client, view, s.scope, period, cutoffDay, s.justificationsVersion, analysisId]);

  const openTable = useCallback(
    (table: TableId, filter: TableFilter) => {
      setTableRequest({ table, filter });
      setNoted(null);
      onView('analysis');
    },
    [onView],
  );
  const openJustifications = useCallback(
    (table: TableId, filter: TableFilter) => {
      setJustRequest({ table, filter });
      onView('justifications');
    },
    [onView],
  );
  const changeScope = useCallback(
    (scope: number, keep: Period) => {
      carried.current = keep;
      s.onScopeChange(scope);
    },
    [s],
  );

  if (!isLogReconciliation(reconciliation)) return null;
  const logSummary = summary && isLogSummary(summary) ? summary : null;
  const { config } = s;

  function analysis() {
    const tests = panel ? cfgr700AnalysisTests(panel, config.balanceType) : [];
    const shown = cfgr700TestOf(tests, tableRequest as { table: TableId; filter: TableFilter });
    const selectedKey = shown?.key ?? (noted && tests.some((t) => t.key === noted && !t.opens) ? noted : null);
    const selected = tests.find((t) => t.key === selectedKey) ?? null;
    const select = (key: string | null) => {
      const t = tests.find((x) => x.key === key);
      if (!t) {
        setNoted(null);
        if (shown) setTableRequest({ table: tableRequest.table, filter: tableRequest.filter.search ? { search: tableRequest.filter.search } : {} });
        return;
      }
      if (t.request) {
        setNoted(null);
        setTableRequest({ table: t.request.table, filter: { ...t.request.filter, ...(tableRequest.filter.search && { search: tableRequest.filter.search }) } });
      } else setNoted(t.key);
    };
    return (
      <AnalysisLayout>
        <TablesView
          fill
          client={client}
          scope={s.scope}
          request={request}
          onRequest={onRequest}
          onRowClick={(_row, document) => document !== null && setOpened(document)}
          emptyHint="Ajuste a busca, a origem ou tire um dos filtros."
          balanceType={config.balanceType}
          panelChip={!shown}
          lead={
            <>
              <TestFilter tests={tests} selected={selectedKey} onSelect={select} loading={panel === null} />
              {panel && <PeriodFields data={panel} onPeriod={setPeriod} bar />}
              {advanced.button(table)}
            </>
          }
          note={<TestNote test={selected} onClear={() => select(null)} />}
        />
        {advanced.panel(client, s.scope, request.filter)}
        {opened !== null && (
          <LogDocumentDialog
            client={client}
            scope={s.scope}
            index={opened}
            several={(logSummary?.scopes[s.scope]?.sources.length ?? 1) > 1}
            refreshKey={s.justificationsVersion}
            justifications={s.justifications}
            onSave={async (_kind, j) => void (await s.onSaveJustifications([j]))}
            onClose={() => setOpened(null)}
            onLines={(key) => {
              setOpened(null);
              onRequest({ table: 'baseRows', filter: { search: key } });
            }}
          />
        )}
      </AnalysisLayout>
    );
  }

  return (
    <div className={viewClassName} key={view}>
      {view === 'reading' && <ReconciliationView data={reconciliation} summary={logSummary} valueField={config.fields.value} />}
      {view === 'overview' && (
        <PanelView
          client={client}
          scope={s.scope}
          onOpenTable={openTable}
          onOpenJustifications={openJustifications}
          onSettingsChange={s.onSettingsChange}
          refreshKey={s.justificationsVersion}
          onScopeChange={changeScope}
          table={config.table}
          balanceType={config.balanceType}
          mode={panelMode}
          onModeChange={setPanelMode}
          period={period}
          onPeriod={setPeriod}
          cutoffDay={cutoffDay}
          onCutoff={setCutoffDay}
        />
      )}
      {view === 'analysis' && analysis()}
      {view === 'justifications' && (
        <JustificationsView
          client={client}
          scope={s.scope}
          request={justRequest}
          onRequest={setJustRequest}
          justifications={s.justifications}
          meta={s.meta}
          unknownCount={s.unknownCount}
          refreshKey={s.justificationsVersion}
          onSave={s.onSaveJustifications}
          onReplaceAll={s.onReplaceJustifications}
          onExport={s.onExportJustifications}
        />
      )}
      {view === 'export' && logSummary && (
        <ExportView
          client={client}
          scopes={logSummary.scopes.map((x) => x.label)}
          scope={s.scope}
          onScopeChange={s.onScopeChange}
          failures={reconciliation.checks.filter((c) => c.severity === 'error' && !c.passed)}
          content={cfgr700ExportContent([...s.justifications.values()].filter((j) => j.text.trim()).length, () => onView('justifications'))}
        />
      )}
    </div>
  );
}
