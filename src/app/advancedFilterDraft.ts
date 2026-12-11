/**
 * What the panel of the advanced filter keeps while it is edited (11/12/2026): the texts as typed (pt-BR) and the dates
 * as day numbers, turned into the filter (shared/advancedFilter.ts) only when applied. Pure: money is read in integer
 * cents (shared/money, never parseFloat) and dates by their parts, without a time zone.
 */
import { conditionError, needsNoValue, type AdvancedFilter, type FilterCondition, type FilterJoin, type FilterOperator } from '../shared/advancedFilter';
import { INVALID_TIME, parseDateTime } from '../shared/dates';
import { formatCents, formatDateTime, formatInteger } from '../shared/format';
import { centsFromBrText } from '../shared/money';
import type { ColumnSpec } from '../shared/protocol';

export interface ConditionDraft {
  /** Stable key of the row on the screen. */
  key: number;
  /** '' = not chosen yet. */
  column: string;
  op: FilterOperator;
  /** Text, value, number or date and time as typed; `text2` is the second end of "entre". */
  text: string;
  text2: string;
  /** Dates (date columns). */
  day: number | null;
  day2: number | null;
  /** "na lista". */
  values: string[];
}

export interface GroupDraft {
  key: number;
  join: FilterJoin;
  conditions: ConditionDraft[];
}

export interface FilterDraft {
  join: FilterJoin;
  groups: GroupDraft[];
}

export const emptyCondition = (key: number, column = ''): ConditionDraft => ({ key, column, op: 'eq', text: '', text2: '', day: null, day2: null, values: [] });

const INTEGER = /^-?(\d{1,3}(?:\.\d{3})+|\d+)$/;

/** A typed number of a column, or the message naming what is wrong. */
function numberOf(text: string, column: ColumnSpec): number | string {
  const t = text.trim();
  if (t === '') return `${column.header}: informe o valor.`;
  if (column.type === 'money') {
    const cents = centsFromBrText(t);
    return Number.isNaN(cents) ? `${column.header}: use o formato 1.234,56.` : cents;
  }
  if (column.type === 'datetime') {
    const seconds = parseDateTime(t);
    return seconds === INVALID_TIME ? `${column.header}: use o formato dd/mm/aaaa hh:mm:ss.` : seconds;
  }
  return INTEGER.test(t) ? Number(t.replace(/\./g, '')) : `${column.header}: informe um número inteiro.`;
}

/**
 * The filter of a draft and the messages of what is missing or wrong (empty = it can be applied). A condition typed in
 * another format stays out of the filter; the groups without conditions too.
 */
export function filterOfDraft(draft: FilterDraft, columns: readonly ColumnSpec[]): { filter: AdvancedFilter; errors: string[] } {
  const byId = new Map(columns.map((c) => [c.id, c]));
  const errors: string[] = [];
  const groups = draft.groups
    .map((g, gi) => {
      const conditions: FilterCondition[] = [];
      g.conditions.forEach((d, ci) => {
        const column = byId.get(d.column);
        if (!column) {
          errors.push(`Condição ${ci + 1} do grupo ${gi + 1}: escolha a coluna.`);
          return;
        }
        let c: FilterCondition | string;
        if (needsNoValue(d.op)) c = { column: d.column, op: d.op };
        else if (column.type === 'text') c = d.op === 'in' ? { column: d.column, op: 'in', values: [...d.values] } : { column: d.column, op: d.op, value: d.text.trim() };
        else if (column.type === 'date') {
          if (d.op === 'between') c = d.day === null || d.day2 === null ? `${column.header}: informe as duas datas.` : { column: d.column, op: d.op, value: d.day, to: d.day2 };
          else c = d.day === null ? `${column.header}: informe a data.` : { column: d.column, op: d.op, value: d.day };
        } else {
          const a = numberOf(d.text, column);
          const b = d.op === 'between' ? numberOf(d.text2, column) : 0;
          c = typeof a === 'string' ? a : typeof b === 'string' ? b : d.op === 'between' ? { column: d.column, op: d.op, value: a, to: b } : { column: d.column, op: d.op, value: a };
        }
        if (typeof c === 'string') {
          errors.push(c);
          return;
        }
        const error = conditionError(c, column);
        if (error) errors.push(error);
        conditions.push(c);
      });
      return { join: g.join, conditions };
    })
    .filter((g) => g.conditions.length > 0);
  return { filter: { join: draft.join, groups }, errors };
}

/** A typed text of a number of a column. */
function textOf(v: number | undefined, type: ColumnSpec['type']): string {
  if (v === undefined) return '';
  if (type === 'money') return formatCents(v);
  if (type === 'datetime') return formatDateTime(v);
  return formatInteger(v);
}

/** The draft of an applied filter (to edit it again), with fresh keys. */
export function draftOf(filter: AdvancedFilter, columns: readonly ColumnSpec[]): FilterDraft {
  const byId = new Map(columns.map((c) => [c.id, c]));
  let key = 0;
  return {
    join: filter.join,
    groups: filter.groups.map((g) => ({
      key: ++key,
      join: g.join,
      conditions: g.conditions.map((c) => {
        const type = byId.get(c.column)?.type ?? 'text';
        const d = emptyCondition(++key, c.column);
        d.op = c.op;
        if (c.op === 'in') d.values = [...(c.values ?? [])];
        else if (type === 'text') d.text = typeof c.value === 'string' ? c.value : '';
        else if (type === 'date') {
          d.day = typeof c.value === 'number' ? c.value : null;
          d.day2 = c.to ?? null;
        } else {
          d.text = textOf(typeof c.value === 'number' ? c.value : undefined, type);
          d.text2 = textOf(c.to, type);
        }
        return d;
      }),
    })),
  };
}
