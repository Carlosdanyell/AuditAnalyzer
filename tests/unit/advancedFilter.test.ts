import { describe, expect, it } from 'vitest';
import {
  ADVANCED_FILTER_LIMITS,
  advancedFilterSchema,
  compileAdvancedFilter,
  conditionError,
  describeAdvancedFilter,
  operatorsFor,
  type AdvancedFilter,
  type FilterCondition,
} from '../../src/shared/advancedFilter';
import type { Cell, ColumnSpec } from '../../src/shared/protocol';
import { parseDate } from '../../src/shared/dates';

const COLUMNS: ColumnSpec[] = [
  { id: 'type', header: 'Tipo Lcto', type: 'text', width: 90 },
  { id: 'debit', header: 'Conta D', type: 'text', width: 90 },
  { id: 'credit', header: 'Conta C', type: 'text', width: 90 },
  { id: 'history', header: 'Histórico', type: 'text', width: 200 },
  { id: 'value', header: 'Valor', type: 'money', width: 100 },
  { id: 'lines', header: 'Linhas', type: 'int', width: 60 },
  { id: 'date', header: 'Data', type: 'date', width: 90 },
];

/** Rows of the test table, by column id. */
const ROWS: Record<string, Cell>[] = [
  { type: 'Credito', debit: '', credit: '', history: 'Provisão de férias', value: 150000, lines: 2, date: parseDate('05/01/2026') },
  { type: 'Credito', debit: '', credit: '21101001', history: 'PROVISAO 13º', value: 5000, lines: 1, date: parseDate('31/01/2026') },
  { type: 'Debito', debit: '11101001', credit: '21101001', history: 'Pagamento', value: null, lines: 3, date: parseDate('10/02/2026') },
  { type: 'Partida Dobrada', debit: '11101001', credit: '', history: '', value: 2000000, lines: 4, date: parseDate('28/02/2026') },
  { type: 'Partida Dobrada', debit: '31101001', credit: '11101001', history: null, value: 99, lines: 1, date: null },
];

const cell = (k: number, column: string): Cell => ROWS[k]![column] ?? null;

/** Rows that pass, by index. */
function run(filter: AdvancedFilter): number[] {
  const test = compileAdvancedFilter(filter, COLUMNS, cell);
  return ROWS.flatMap((_, k) => (test(k) ? [k] : []));
}

const one = (condition: FilterCondition): AdvancedFilter => ({ join: 'and', groups: [{ join: 'and', conditions: [condition] }] });

describe('advanced filter: operators by type of column', () => {
  it('offers the operators of each type', () => {
    expect(operatorsFor('text')).toEqual(['eq', 'ne', 'contains', 'notContains', 'startsWith', 'in', 'empty', 'notEmpty']);
    expect(operatorsFor('money')).toEqual(['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'between', 'empty', 'notEmpty']);
    expect(operatorsFor('date')).toEqual(operatorsFor('int'));
  });

  it('compares text without case or accents; the list is exact', () => {
    expect(run(one({ column: 'type', op: 'eq', value: 'CRÉDITO' }))).toEqual([0, 1]);
    expect(run(one({ column: 'history', op: 'contains', value: 'provisao' }))).toEqual([0, 1]);
    expect(run(one({ column: 'history', op: 'startsWith', value: 'pag' }))).toEqual([2]);
    expect(run(one({ column: 'type', op: 'in', values: ['Debito', 'Partida Dobrada'] }))).toEqual([2, 3, 4]);
    expect(run(one({ column: 'type', op: 'in', values: ['debito'] }))).toEqual([]);
  });

  it('lets empty cells pass "diferente" and "não contém", never "igual" or "contém"', () => {
    expect(run(one({ column: 'credit', op: 'ne', value: '21101001' }))).toEqual([0, 3, 4]);
    expect(run(one({ column: 'history', op: 'notContains', value: 'provisao' }))).toEqual([2, 3, 4]);
    expect(run(one({ column: 'credit', op: 'empty' }))).toEqual([0, 3]);
    expect(run(one({ column: 'history', op: 'notEmpty' }))).toEqual([0, 1, 2]);
  });

  it('compares money in cents, numbers and dates, with both ends of "entre" included', () => {
    expect(run(one({ column: 'value', op: 'gt', value: 5000 }))).toEqual([0, 3]);
    expect(run(one({ column: 'value', op: 'ge', value: 5000 }))).toEqual([0, 1, 3]);
    expect(run(one({ column: 'value', op: 'lt', value: 5000 }))).toEqual([4]);
    expect(run(one({ column: 'value', op: 'le', value: 99 }))).toEqual([4]);
    expect(run(one({ column: 'value', op: 'between', value: 99, to: 150000 }))).toEqual([0, 1, 4]);
    expect(run(one({ column: 'value', op: 'ne', value: 99 }))).toEqual([0, 1, 2, 3]);
    expect(run(one({ column: 'value', op: 'empty' }))).toEqual([2]);
    expect(run(one({ column: 'lines', op: 'eq', value: 1 }))).toEqual([1, 4]);
    expect(run(one({ column: 'date', op: 'between', value: parseDate('01/02/2026'), to: parseDate('28/02/2026') }))).toEqual([2, 3]);
    expect(run(one({ column: 'date', op: 'notEmpty' }))).toEqual([0, 1, 2, 3]);
  });
});

describe('advanced filter: E and OU', () => {
  it('joins the conditions of a group and the groups (one level of parentheses)', () => {
    // (Tipo = Credito E Conta C vazia) OU (Valor > 10.000,00)
    const filter: AdvancedFilter = {
      join: 'or',
      groups: [
        { join: 'and', conditions: [{ column: 'type', op: 'eq', value: 'Credito' }, { column: 'credit', op: 'empty' }] },
        { join: 'and', conditions: [{ column: 'value', op: 'gt', value: 1000000 }] },
      ],
    };
    expect(run(filter)).toEqual([0, 3]);
    // (Conta D = 11101001 OU Conta C = 11101001) E (Linhas >= 3)
    expect(
      run({
        join: 'and',
        groups: [
          { join: 'or', conditions: [{ column: 'debit', op: 'eq', value: '11101001' }, { column: 'credit', op: 'eq', value: '11101001' }] },
          { join: 'and', conditions: [{ column: 'lines', op: 'ge', value: 3 }] },
        ],
      }),
    ).toEqual([2, 3]);
  });

  it('lets every row pass without a condition', () => {
    expect(run({ join: 'and', groups: [] })).toEqual([0, 1, 2, 3, 4]);
    expect(run({ join: 'or', groups: [{ join: 'and', conditions: [] }] })).toEqual([0, 1, 2, 3, 4]);
  });

  it('refuses a column the table does not have and an incomplete condition', () => {
    expect(() => compileAdvancedFilter(one({ column: 'nope', op: 'empty' }), COLUMNS, cell)).toThrow('A coluna nope não existe nesta tabela.');
    expect(() => compileAdvancedFilter(one({ column: 'value', op: 'gt' }), COLUMNS, cell)).toThrow('Valor: informe o valor.');
    expect(() => compileAdvancedFilter(one({ column: 'value', op: 'contains', value: 1 }), COLUMNS, cell)).toThrow('Valor: o operador não vale para esta coluna.');
  });

  it('says what is missing in a condition', () => {
    const value = COLUMNS[4]!;
    const history = COLUMNS[3]!;
    expect(conditionError({ column: 'value', op: 'between', value: 10 }, value)).toBe('Valor: informe os dois valores.');
    expect(conditionError({ column: 'value', op: 'between', value: 10, to: 5 }, value)).toBe('Valor: o primeiro valor é maior que o segundo.');
    expect(conditionError({ column: 'history', op: 'contains', value: '  ' }, history)).toBe('Histórico: informe o texto.');
    expect(conditionError({ column: 'history', op: 'in', values: [] }, history)).toBe('Histórico: marque ao menos um valor.');
    expect(conditionError({ column: 'history', op: 'empty' }, history)).toBeNull();
  });
});

describe('advanced filter: the expression in words and the saved form', () => {
  it('writes the expression with the groups in parentheses only when there is more than one', () => {
    const filter: AdvancedFilter = {
      join: 'or',
      groups: [
        { join: 'and', conditions: [{ column: 'type', op: 'eq', value: 'Credito' }, { column: 'credit', op: 'empty' }] },
        { join: 'and', conditions: [{ column: 'value', op: 'between', value: 1000000, to: 2500050 }] },
      ],
    };
    expect(describeAdvancedFilter(filter, COLUMNS)).toBe('(Tipo Lcto igual a “Credito” E Conta C vazio) OU (Valor entre 10.000,00 e 25.000,50)');
    expect(describeAdvancedFilter(one({ column: 'date', op: 'ge', value: parseDate('01/02/2026') }), COLUMNS)).toBe('Data maior ou igual a 01/02/2026');
    expect(describeAdvancedFilter(one({ column: 'type', op: 'in', values: ['Debito', 'Credito'] }), COLUMNS)).toBe('Tipo Lcto na lista (Debito; Credito)');
    expect(describeAdvancedFilter({ join: 'and', groups: [{ join: 'or', conditions: [{ column: 'lines', op: 'eq', value: 1 }, { column: 'history', op: 'notEmpty' }] }] }, COLUMNS)).toBe(
      'Linhas igual a 1 OU Histórico não vazio',
    );
  });

  it('validates a saved filter and refuses one out of shape or too large', () => {
    const ok = one({ column: 'type', op: 'eq', value: 'Credito' });
    expect(advancedFilterSchema.safeParse(ok).success).toBe(true);
    expect(advancedFilterSchema.safeParse({ join: 'xor', groups: [] }).success).toBe(false);
    expect(advancedFilterSchema.safeParse({ ...ok, groups: Array.from({ length: ADVANCED_FILTER_LIMITS.groups + 1 }, () => ok.groups[0]) }).success).toBe(false);
  });
});
