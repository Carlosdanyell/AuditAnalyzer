/**
 * The advanced filters of the tables of a workspace (11/12/2026; docs/INTERFACE.md, item 4d), shared by the modules:
 * one filter per table (the columns differ), applied again when its table is opened, the button or chip of the table on
 * screen and the panel. A new analysis (resetKey) forgets them.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AdvancedFilterButton, AdvancedFilterPanel } from '../components/AdvancedFilterPanel';
import { conditionCount, type AdvancedFilter } from '../shared/advancedFilter';
import type { AnyTableFilter, AnyTableId } from '../shared/protocol';
import type { WorkerClient } from './workerClient';

export interface AppliedFilter {
  filter: AdvancedFilter;
  /** The expression in words (the chip). */
  text: string;
}

export function useAdvancedFilters<T extends AnyTableId>(resetKey: unknown, labelOf: (table: T) => string) {
  const [byTable, setByTable] = useState<Partial<Record<T, AppliedFilter>>>({});
  const [openFor, setOpenFor] = useState<T | null>(null);
  useEffect(() => {
    setByTable({});
    setOpenFor(null);
  }, [resetKey]);

  /** Every table with its filter (the `tests` query of the CT2 counts with them). */
  const list = useMemo(() => (Object.keys(byTable) as T[]).map((table) => ({ table, filter: byTable[table]!.filter })), [byTable]);
  const set = (table: T, applied: AppliedFilter | null) =>
    setByTable((before) => {
      const next = { ...before };
      if (applied) next[table] = applied;
      else delete next[table];
      return next;
    });

  return {
    list,
    /** The filter of a table, or undefined. */
    of: (table: T): AdvancedFilter | undefined => byTable[table]?.filter,
    /** The button (or the chip) for the table on screen. */
    button: (table: T): ReactNode => {
      const own = byTable[table];
      return (
        <AdvancedFilterButton
          active={own ? { conditions: conditionCount(own.filter), text: own.text } : null}
          others={(Object.keys(byTable) as T[]).filter((t) => t !== table).map(labelOf)}
          onOpen={() => setOpenFor(table)}
          onRemove={() => set(table, null)}
        />
      );
    },
    /** The panel, when open; `base` = the other filters of the table (the rows counted before applying follow them). */
    panel: (client: WorkerClient, scope: number, base: AnyTableFilter): ReactNode =>
      openFor !== null && (
        <AdvancedFilterPanel
          client={client}
          scope={scope}
          table={openFor}
          tableLabel={labelOf(openFor)}
          base={base}
          value={byTable[openFor]?.filter ?? null}
          onApply={(applied) => set(openFor, applied)}
          onClose={() => setOpenFor(null)}
        />
      ),
  };
}
