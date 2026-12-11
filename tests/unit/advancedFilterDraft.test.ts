import { describe, expect, it } from 'vitest';
import { draftOf, emptyCondition, filterOfDraft, type FilterDraft } from '../../src/app/advancedFilterDraft';
import type { AdvancedFilter } from '../../src/shared/advancedFilter';
import { parseDate, parseDateTime } from '../../src/shared/dates';
import type { ColumnSpec } from '../../src/shared/protocol';

/** The panel of the advanced filter (11/12/2026): what is typed becomes the filter, and back, in pt-BR. */
const COLUMNS: ColumnSpec[] = [
  { id: 'type', header: 'Tipo Lcto', type: 'text', width: 90 },
  { id: 'value', header: 'Valor', type: 'money', width: 100 },
  { id: 'lines', header: 'Linhas', type: 'int', width: 60 },
  { id: 'date', header: 'Data', type: 'date', width: 90 },
  { id: 'at', header: 'Data e hora', type: 'datetime', width: 120 },
];

const draft = (conditions: FilterDraft['groups'][number]['conditions'], join: FilterDraft['join'] = 'and'): FilterDraft => ({ join, groups: [{ key: 1, join: 'and', conditions }] });

describe('advanced filter draft', () => {
  it('reads what is typed in each type of column', () => {
    const d = draft([
      { ...emptyCondition(1), column: 'type', op: 'eq', text: ' Credito ' },
      { ...emptyCondition(2), column: 'value', op: 'between', text: '1.234,5', text2: '-10' },
      { ...emptyCondition(3), column: 'lines', op: 'ge', text: '1.000' },
      { ...emptyCondition(4), column: 'date', op: 'le', day: parseDate('31/12/2026') },
      { ...emptyCondition(5), column: 'at', op: 'gt', text: '01/12/2026 08:00:00' },
      { ...emptyCondition(6), column: 'type', op: 'in', values: ['Debito', ''] },
      { ...emptyCondition(7), column: 'type', op: 'empty', text: 'ignored' },
    ]);
    expect(filterOfDraft(d, COLUMNS)).toEqual({
      filter: {
        join: 'and',
        groups: [
          {
            join: 'and',
            conditions: [
              { column: 'type', op: 'eq', value: 'Credito' },
              { column: 'value', op: 'between', value: 123450, to: -1000 },
              { column: 'lines', op: 'ge', value: 1000 },
              { column: 'date', op: 'le', value: parseDate('31/12/2026') },
              { column: 'at', op: 'gt', value: parseDateTime('01/12/2026 08:00:00') },
              { column: 'type', op: 'in', values: ['Debito', ''] },
              { column: 'type', op: 'empty' },
            ],
          },
        ],
      },
      errors: ['Valor: o primeiro valor é maior que o segundo.'],
    });
  });

  it('names the field typed in another format and the condition without a column', () => {
    const d = draft([
      { ...emptyCondition(1), column: 'value', op: 'gt', text: '12.34' },
      { ...emptyCondition(2), column: 'lines', op: 'eq', text: '1,5' },
      { ...emptyCondition(3), column: 'date', op: 'eq', day: null },
      { ...emptyCondition(4), column: '', op: 'eq' },
    ]);
    expect(filterOfDraft(d, COLUMNS).errors).toEqual([
      'Valor: use o formato 1.234,56.',
      'Linhas: informe um número inteiro.',
      'Data: informe a data.',
      'Condição 4 do grupo 1: escolha a coluna.',
    ]);
  });

  it('leaves out the empty groups and writes the filter back as typed text', () => {
    const filter: AdvancedFilter = {
      join: 'or',
      groups: [
        { join: 'or', conditions: [{ column: 'value', op: 'ge', value: 100000050 }, { column: 'lines', op: 'eq', value: 1200 }] },
        { join: 'and', conditions: [{ column: 'date', op: 'between', value: parseDate('01/01/2026'), to: parseDate('31/01/2026') }] },
      ],
    };
    const back = draftOf(filter, COLUMNS);
    expect(back.groups[0]!.conditions.map((c) => c.text)).toEqual(['1.000.000,50', '1.200']);
    expect(back.groups[1]!.conditions[0]).toMatchObject({ day: parseDate('01/01/2026'), day2: parseDate('31/01/2026') });
    expect(filterOfDraft(back, COLUMNS)).toEqual({ filter, errors: [] });
    expect(filterOfDraft({ join: 'and', groups: [{ key: 1, join: 'and', conditions: [] }] }, COLUMNS)).toEqual({ filter: { join: 'and', groups: [] }, errors: [] });
  });
});
