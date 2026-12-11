/** The advanced filter on the tables of the Plano de contas (11/12/2026): the same evaluator as the CT2, over every column. */
import { describe, expect, it } from 'vitest';
import { chartDefaultConfig } from '../../src/config/chartOfAccountsSchema';
import type { AdvancedFilter } from '../../src/shared/advancedFilter';
import type { Cell } from '../../src/shared/protocol';
import { ingestChart } from '../../src/worker/modules/chartOfAccounts/ingest';
import { ChartTables } from '../../src/worker/modules/chartOfAccounts/tables';
import { chartCsv, chartFile } from '../synthetic/chartOfAccountsFixture';

const where = (join: 'and' | 'or', ...conditions: AdvancedFilter['groups'][number]['conditions']): AdvancedFilter => ({ join: 'and', groups: [{ join, conditions }] });

describe('chart of accounts: advanced filter', async () => {
  const state = await ingestChart([{ name: 'plano.csv', blob: chartFile(chartCsv({})) }], chartDefaultConfig(), () => {});
  const tables = new ChartTables(state);
  const all = tables.page('chartAccounts', {}, undefined, 0, 5000);
  const at = (id: string) => all.columns.findIndex((c) => c.id === id);
  const expected = (test: (r: Cell[]) => boolean) => all.rows.filter(test);
  const rows = (advanced: AdvancedFilter, extra = {}) => tables.page('chartAccounts', { advanced, ...extra }, undefined, 0, 5000).rows;

  it('keeps the rows whose cells pass, with E and OU', () => {
    const level = at('level');
    const type = at('type');
    const account = at('account');
    const types = [...new Set(all.rows.map((r) => String(r[type] ?? '')))].filter(Boolean);
    expect(types.length).toBeGreaterThan(1);
    const filter: AdvancedFilter = {
      join: 'or',
      groups: [
        { join: 'and', conditions: [{ column: 'level', op: 'ge', value: 4 }, { column: 'type', op: 'eq', value: types[0]! }] },
        { join: 'and', conditions: [{ column: 'account', op: 'startsWith', value: '2' }] },
      ],
    };
    const want = expected((r) => ((r[level] as number) >= 4 && r[type] === types[0]) || String(r[account]).startsWith('2'));
    expect(want.length).toBeGreaterThan(0);
    expect(rows(filter)).toEqual(want);
  });

  it('joins the account filters of the bar and the search by E', () => {
    const filter = where('or', { column: 'codes', op: 'notEmpty' });
    const codes = at('codes');
    expect(rows(filter).length).toBe(expected((r) => r[codes] !== null && r[codes] !== '').length);
    const withLevel = tables.page('chartAccounts', { advanced: filter, chart: { level: 4 } }, undefined, 0, 5000).rows;
    expect(withLevel.every((r) => r[at('level')] === 4 && r[codes] !== '' && r[codes] !== null)).toBe(true);
  });

  it('filters Ocorrências and Vínculos CVD by their own columns and refuses a column of another table', () => {
    const issues = tables.page('chartIssues', {}, undefined, 0, 5000);
    const sev = issues.columns.findIndex((c) => c.id === 'severity');
    expect(issues.columns[sev]).toBeDefined();
    expect(tables.page('chartIssues', { advanced: where('and', { column: 'severity', op: 'eq', value: 'Alerta' }) }, undefined, 0, 0).total).toBe(issues.rows.filter((r) => r[sev] === 'Alerta').length);
    expect(() => tables.page('chartCvd', { advanced: where('and', { column: 'severity', op: 'empty' }) }, undefined, 0, 1)).toThrow('não existe nesta tabela');
  });

  it('gives the columns of a table and the distinct values of a text column', () => {
    const f = tables.fields('chartAccounts', 'type');
    expect(f.columns.map((c) => c.id)).toEqual(all.columns.map((c) => c.id));
    const type = at('type');
    const counts = new Map<string, number>();
    for (const r of all.rows) counts.set(String(r[type] ?? ''), (counts.get(String(r[type] ?? '')) ?? 0) + 1);
    expect(f.values).toEqual([...counts.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([value, count]) => ({ value, count })));
    expect(tables.fields('chartAccounts', 'level').values).toBeNull();
  });
});
