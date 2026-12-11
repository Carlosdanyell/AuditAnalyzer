/**
 * The advanced filter of a table (11/12/2026; docs/INTERFACE.md, item 4d): conditions "column, operator, value" joined
 * by E or OU inside a group, and the groups joined by E or OU — one level of parentheses. Pure and shared: the screen
 * builds and describes it, the worker compiles it over the cells of a table (the same cells the screen shows), so the
 * rows counted are the rows listed. Text compares without case or accents (as the search of the tables); "na lista"
 * compares the exact texts, chosen from the values of the column. An empty cell passes "diferente" and "não contém"
 * and never a comparison of value. Values: money in integer cents, dates as day numbers, never locale text.
 */
import { z } from 'zod';
import { formatDay } from './dates';
import { formatCents, formatInteger } from './format';
import type { Cell, ColumnSpec } from './protocol';

export type FilterJoin = 'and' | 'or';
export type TextOperator = 'eq' | 'ne' | 'contains' | 'notContains' | 'startsWith' | 'in' | 'empty' | 'notEmpty';
export type ValueOperator = 'eq' | 'ne' | 'gt' | 'ge' | 'lt' | 'le' | 'between' | 'empty' | 'notEmpty';
export type FilterOperator = TextOperator | ValueOperator;

export interface FilterCondition {
  /** Id of a column of the table (ColumnSpec.id). */
  column: string;
  op: FilterOperator;
  /** Text (text columns) or number: cents (money), day number (date), seconds (datetime), integer (int). */
  value?: string | number;
  /** The second end of "entre". */
  to?: number;
  /** The texts of "na lista", exact. */
  values?: string[];
}

export interface FilterGroup {
  join: FilterJoin;
  conditions: FilterCondition[];
}

export interface AdvancedFilter {
  /** How the groups are joined. */
  join: FilterJoin;
  groups: FilterGroup[];
}

/** The columns a table offers to the advanced filter and, for one text column, its distinct values (the `fields` query). */
export interface TableFields {
  columns: ColumnSpec[];
  /** Absent without a column; null when the column is not text or has too many values for a list. */
  values?: { value: string; count: number }[] | null;
}

/** Above this many distinct texts a column offers no list of values ("na lista"). */
export const FIELD_VALUES_LIMIT = 300;

/**
 * The distinct texts of a column over `rows` rows, in code-unit order ('' = empty first), with the rows of each; null
 * above FIELD_VALUES_LIMIT values.
 */
export function distinctValues(rows: number, cell: (row: number) => Cell): { value: string; count: number }[] | null {
  const counts = new Map<string, number>();
  for (let k = 0; k < rows; k++) {
    const v = cell(k);
    const text = v === null ? '' : String(v);
    const n = counts.get(text);
    if (n === undefined && counts.size >= FIELD_VALUES_LIMIT) return null;
    counts.set(text, (n ?? 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([value, count]) => ({ value, count }));
}

export const ADVANCED_FILTER_LIMITS = { groups: 10, conditions: 20, values: 500, text: 200 } as const;

const TEXT_OPERATORS: readonly TextOperator[] = ['eq', 'ne', 'contains', 'notContains', 'startsWith', 'in', 'empty', 'notEmpty'];
const VALUE_OPERATORS: readonly ValueOperator[] = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'between', 'empty', 'notEmpty'];

/** The operators a column offers, in the order of the screen. */
export const operatorsFor = (type: ColumnSpec['type']): readonly FilterOperator[] => (type === 'text' ? TEXT_OPERATORS : VALUE_OPERATORS);

export const OPERATOR_LABEL: Record<FilterOperator, string> = {
  eq: 'igual a',
  ne: 'diferente de',
  contains: 'contém',
  notContains: 'não contém',
  startsWith: 'começa com',
  in: 'na lista',
  empty: 'vazio',
  notEmpty: 'não vazio',
  gt: 'maior que',
  ge: 'maior ou igual a',
  lt: 'menor que',
  le: 'menor ou igual a',
  between: 'entre',
};

export const JOIN_LABEL: Record<FilterJoin, string> = { and: 'E', or: 'OU' };

/** Operators without a value. */
export const needsNoValue = (op: FilterOperator): boolean => op === 'empty' || op === 'notEmpty';

const conditionSchema = z
  .object({
    column: z.string().min(1).max(ADVANCED_FILTER_LIMITS.text),
    op: z.enum(['eq', 'ne', 'contains', 'notContains', 'startsWith', 'in', 'empty', 'notEmpty', 'gt', 'ge', 'lt', 'le', 'between']),
    value: z.union([z.string().max(ADVANCED_FILTER_LIMITS.text), z.number().finite()]).optional(),
    to: z.number().finite().optional(),
    values: z.array(z.string().max(ADVANCED_FILTER_LIMITS.text)).max(ADVANCED_FILTER_LIMITS.values).optional(),
  })
  .strict();

/** The shape of a filter (saved filters are read with it; the columns are checked when compiled). */
export const advancedFilterSchema = z
  .object({
    join: z.enum(['and', 'or']),
    groups: z
      .array(z.object({ join: z.enum(['and', 'or']), conditions: z.array(conditionSchema).max(ADVANCED_FILTER_LIMITS.conditions) }).strict())
      .max(ADVANCED_FILTER_LIMITS.groups),
  })
  .strict();

/** Lower case without accents (NFD without the combining marks), as the search of the tables. */
export const foldText = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** The conditions of a filter, all groups. */
export const conditionCount = (f: AdvancedFilter): number => f.groups.reduce((n, g) => n + g.conditions.length, 0);

/** What is missing or wrong in a condition, in Portuguese and naming the column; null when it is complete. */
export function conditionError(c: FilterCondition, column: ColumnSpec): string | null {
  const name = column.header;
  if (!operatorsFor(column.type).includes(c.op)) return `${name}: o operador não vale para esta coluna.`;
  if (needsNoValue(c.op)) return null;
  if (column.type === 'text') {
    if (c.op === 'in') return c.values && c.values.length > 0 ? null : `${name}: marque ao menos um valor.`;
    return typeof c.value === 'string' && c.value.trim() !== '' ? null : `${name}: informe o texto.`;
  }
  const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (c.op === 'between') {
    if (!number(c.value) || !number(c.to)) return `${name}: informe os dois valores.`;
    return (c.value as number) > c.to! ? `${name}: o primeiro valor é maior que o segundo.` : null;
  }
  return number(c.value) ? null : `${name}: informe o valor.`;
}

const isEmpty = (v: Cell) => v === null || v === '';

/** The test of one condition on a cell. */
function conditionTest(c: FilterCondition, column: ColumnSpec): (v: Cell) => boolean {
  if (c.op === 'empty') return isEmpty;
  if (c.op === 'notEmpty') return (v) => !isEmpty(v);
  if (column.type === 'text') {
    if (c.op === 'in') {
      const set = new Set(c.values);
      return (v) => set.has(v === null ? '' : String(v));
    }
    const needle = foldText((c.value as string).trim());
    const test: (text: string) => boolean =
      c.op === 'eq'
        ? (t) => t === needle
        : c.op === 'ne'
          ? (t) => t !== needle
          : c.op === 'contains'
            ? (t) => t.includes(needle)
            : c.op === 'notContains'
              ? (t) => !t.includes(needle)
              : (t) => t.startsWith(needle);
    // Decided once per distinct text (codes, types and routines repeat a lot), up to a bound.
    const memo = new Map<string, boolean>();
    return (v) => {
      const raw = v === null ? '' : String(v);
      let r = memo.get(raw);
      if (r === undefined) {
        r = test(foldText(raw.trim()));
        if (memo.size < 200_000) memo.set(raw, r);
      }
      return r;
    };
  }
  const a = c.value as number;
  const b = c.to ?? a;
  const num = (v: Cell): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  switch (c.op) {
    case 'eq':
      return (v) => num(v) === a;
    case 'ne':
      return (v) => num(v) !== a;
    case 'gt':
      return (v) => (num(v) ?? -Infinity) > a;
    case 'ge':
      return (v) => (num(v) ?? -Infinity) >= a;
    case 'lt':
      return (v) => (num(v) ?? Infinity) < a;
    case 'le':
      return (v) => (num(v) ?? Infinity) <= a;
    case 'between':
      return (v) => {
        const n = num(v);
        return n !== null && n >= a && n <= b;
      };
    default:
      throw new Error(`${column.header}: o operador não vale para esta coluna.`);
  }
}

/**
 * The test of a filter on the rows of a table, by row index, over `cell` (the cell of a row in a column). Throws, in
 * Portuguese, on a column the table does not have or an incomplete condition. Without conditions every row passes.
 */
export function compileAdvancedFilter(filter: AdvancedFilter, columns: readonly ColumnSpec[], cell: (row: number, column: string) => Cell): (row: number) => boolean {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const groups = filter.groups
    .filter((g) => g.conditions.length > 0)
    .map((g) => {
      const tests = g.conditions.map((c) => {
        const column = byId.get(c.column);
        if (!column) throw new Error(`A coluna ${c.column} não existe nesta tabela.`);
        const error = conditionError(c, column);
        if (error) throw new Error(error);
        const test = conditionTest(c, column);
        return (row: number) => test(cell(row, c.column));
      });
      return g.join === 'and' ? (row: number) => tests.every((t) => t(row)) : (row: number) => tests.some((t) => t(row));
    });
  if (groups.length === 0) return () => true;
  return filter.join === 'and' ? (row) => groups.every((t) => t(row)) : (row) => groups.some((t) => t(row));
}

/** A value of a column in the words of the screen. */
function valueText(v: number, type: ColumnSpec['type']): string {
  if (type === 'money') return formatCents(v);
  if (type === 'date') return formatDay(v);
  return formatInteger(v);
}

/** One condition in words: "Valor entre 10,00 e 20,00", "Conta C vazio", "Tipo igual a “Credito”". */
export function describeCondition(c: FilterCondition, column: ColumnSpec | undefined): string {
  const name = column?.header ?? c.column;
  const op = OPERATOR_LABEL[c.op];
  if (needsNoValue(c.op)) return `${name} ${op}`;
  if (c.op === 'in') return `${name} na lista (${(c.values ?? []).map((v) => (v === '' ? '(vazio)' : v)).join('; ')})`;
  if (typeof c.value === 'string') return `${name} ${op} “${c.value.trim()}”`;
  const type = column?.type ?? 'int';
  if (c.op === 'between') return `${name} entre ${valueText(c.value ?? 0, type)} e ${valueText(c.to ?? 0, type)}`;
  return `${name} ${op} ${valueText(c.value ?? 0, type)}`;
}

/** The expression in words; each group goes in parentheses when there is more than one with conditions. */
export function describeAdvancedFilter(filter: AdvancedFilter, columns: readonly ColumnSpec[]): string {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const groups = filter.groups.filter((g) => g.conditions.length > 0);
  const texts = groups.map((g) => {
    const text = g.conditions.map((c) => describeCondition(c, byId.get(c.column))).join(` ${JOIN_LABEL[g.join]} `);
    return groups.length > 1 ? `(${text})` : text;
  });
  return texts.join(` ${JOIN_LABEL[filter.join]} `);
}
