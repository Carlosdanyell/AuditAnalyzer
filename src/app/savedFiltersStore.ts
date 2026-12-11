/**
 * Saved advanced filters (11/12/2026): a name, the table and the expression, in the IndexedDB store `config` under
 * `savedTableFilters` (docs/ARQUITETURA.md, section 6). Only the definition of the filter — the columns, operators and
 * the values typed by the user — never rows of the log (CLAUDE.md, restriction 4). A stored item out of shape is left
 * out when read; any IndexedDB failure keeps the list of the session.
 */
import { z } from 'zod';
import { advancedFilterSchema, type AdvancedFilter } from '../shared/advancedFilter';
import type { ColumnSpec } from '../shared/protocol';
import { STORE_CONFIG, openDatabase, requestToPromise, transactionDone } from './db';

export const SAVED_FILTERS_KEY = 'savedTableFilters';
export const SAVED_FILTERS_LIMIT = 100;
export const SAVED_FILTER_NAME_MAX = 80;

export interface SavedFilter {
  name: string;
  /** The table it was built for (its columns). */
  table: string;
  filter: AdvancedFilter;
  /** Local date and time of the save (dd/mm/aaaa hh:mm:ss), shown in the list. */
  savedAt: string;
  /**
   * The header of each column used, by id: the extra columns of the Base are numbered in the order of the file, so a
   * filter used with another extraction finds its columns by the header (restoreSavedFilter).
   */
  headers?: Record<string, string>;
}

const itemSchema = z
  .object({
    name: z.string().trim().min(1).max(SAVED_FILTER_NAME_MAX),
    table: z.string().min(1).max(64),
    filter: advancedFilterSchema,
    savedAt: z.string().max(40),
    headers: z.record(z.string().max(200), z.string().max(200)).optional(),
  })
  .strict();

/** The stored value, validated item by item (an item out of shape is left out). */
export function readSavedFilters(stored: unknown): SavedFilter[] {
  if (typeof stored !== 'object' || stored === null || (stored as { schemaVersion?: unknown }).schemaVersion !== 1) return [];
  const items = (stored as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    const read = itemSchema.safeParse(item);
    return read.success ? [read.data as SavedFilter] : [];
  }).slice(0, SAVED_FILTERS_LIMIT);
}

/** The list with `item` saved: one of the same name and table is replaced; the newest first, up to the limit. */
export function withSavedFilter(list: readonly SavedFilter[], item: SavedFilter): SavedFilter[] {
  const name = item.name.trim();
  const rest = list.filter((s) => !(s.table === item.table && s.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR')));
  return [{ ...item, name }, ...rest].slice(0, SAVED_FILTERS_LIMIT);
}

/** The headers of the columns a filter uses, to save with it. */
export function headersOf(filter: AdvancedFilter, columns: readonly ColumnSpec[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of filter.groups) for (const c of g.conditions) out[c.column] = columns.find((x) => x.id === c.column)?.header ?? c.column;
  return out;
}

/**
 * A saved filter on the columns of the table on screen: a column is found by its id when the header is the same, else
 * by the header (the extra columns of another extraction); a condition whose column is not there is left out and named.
 */
export function restoreSavedFilter(saved: SavedFilter, columns: readonly ColumnSpec[]): { filter: AdvancedFilter; dropped: string[] } {
  const dropped: string[] = [];
  const groups = saved.filter.groups
    .map((g) => ({
      join: g.join,
      conditions: g.conditions.flatMap((c) => {
        const header = saved.headers?.[c.column];
        const byId = columns.find((x) => x.id === c.column);
        const column = header === undefined ? byId : byId?.header === header ? byId : columns.find((x) => x.header === header);
        if (!column) {
          dropped.push(header ?? c.column);
          return [];
        }
        return [{ ...c, column: column.id }];
      }),
    }))
    .filter((g) => g.conditions.length > 0);
  return { filter: { join: saved.filter.join, groups }, dropped: [...new Set(dropped)] };
}

export async function loadSavedFilters(): Promise<SavedFilter[]> {
  try {
    const db = await openDatabase();
    const stored = await requestToPromise(db.transaction(STORE_CONFIG, 'readonly').objectStore(STORE_CONFIG).get(SAVED_FILTERS_KEY));
    db.close();
    return readSavedFilters(stored);
  } catch {
    return [];
  }
}

/** False when the list could not be written (it still holds for the session). */
export async function storeSavedFilters(items: readonly SavedFilter[]): Promise<boolean> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_CONFIG, 'readwrite');
    tx.objectStore(STORE_CONFIG).put({ schemaVersion: 1, items }, SAVED_FILTERS_KEY);
    await transactionDone(tx);
    db.close();
    return true;
  } catch {
    return false;
  }
}
