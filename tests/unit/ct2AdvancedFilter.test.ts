import { describe, expect, it } from 'vitest';
import { ct2DefaultConfig } from '../../src/config/ct2IntegritySchema';
import type { AdvancedFilter } from '../../src/shared/advancedFilter';
import { parseDate } from '../../src/shared/dates';
import type { Cell } from '../../src/shared/protocol';
import { analyzeCt2 } from '../../src/worker/modules/ct2Integrity/analysis';
import { ingestCt2 } from '../../src/worker/modules/ct2Integrity/ingest';
import { Ct2Tables } from '../../src/worker/modules/ct2Integrity/tables';
import { ct2TestList } from '../../src/worker/modules/ct2Integrity/testList';
import { segmentMap } from '../../src/worker/modules/ct2Integrity/segments';
import { filterIndex } from '../../src/worker/modules/ct2Integrity/filter';
import { ct2Blob } from '../synthetic/ct2Extraction';
import { ENGINE_HOLIDAYS, ENGINE_ROWS } from '../synthetic/ct2EngineFixture';

/**
 * The advanced filter of the tables of the Análise (11/12/2026; docs/REGRAS_CT2_INTEGRIDADE.md, section 9): it keeps
 * exactly the rows whose cells pass the expression, over every column of the table (Base: the extra ones too), joins
 * the common filter, the test and the search by E, and the Teste filter counts follow it on its table.
 */
async function engine() {
  const config = ct2DefaultConfig();
  const base = await ingestCt2([{ name: 'sintetico.xlsx', blob: ct2Blob({ rows: ENGINE_ROWS }) }], config, () => {});
  const analysis = analyzeCt2(base, config, new Set(ENGINE_HOLIDAYS.map(parseDate)));
  const map = segmentMap(base, analysis.blocks);
  const index = filterIndex(base, map);
  return { base, analysis, map, index, tables: new Ct2Tables(base, analysis, map, index) };
}

const where = (...conditions: AdvancedFilter['groups'][number]['conditions']): AdvancedFilter => ({ join: 'and', groups: [{ join: 'and', conditions }] });

describe('CT2 tables: advanced filter', async () => {
  const { base, analysis, map, index, tables } = await engine();
  const all = tables.page('ct2Base', { allColumns: true }, undefined, 0, base.order.length);
  const at = (id: string) => all.columns.findIndex((c) => c.id === id);
  /** Base rows (indexes) whose cells pass, computed here from the page itself. */
  const expected = (test: (row: Cell[]) => boolean) => all.rows.flatMap((r, k) => (test(r) ? [k] : []));
  const count = (table: Parameters<typeof tables.page>[0], advanced: AdvancedFilter, extra = {}) => tables.page(table, { advanced, ...extra }, undefined, 0, 0).total;

  it('keeps the rows whose cells pass, with E inside a group and OU between groups', () => {
    const type = at('f:entryType');
    const credit = at('f:creditAccount');
    const value = at('f:amount');
    const types = [...new Set(all.rows.map((r) => r[type]))];
    const typeOfCredit = types.find((t) => typeof t === 'string' && t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() === 'credito') as string;
    const filter: AdvancedFilter = {
      join: 'or',
      groups: [
        { join: 'and', conditions: [{ column: 'f:entryType', op: 'eq', value: typeOfCredit }, { column: 'f:creditAccount', op: 'empty' }] },
        { join: 'and', conditions: [{ column: 'f:amount', op: 'gt', value: 100000 }] },
      ],
    };
    const want = expected((r) => (r[type] === typeOfCredit && (r[credit] === '' || r[credit] === null)) || (typeof r[value] === 'number' && (r[value] as number) > 100000));
    expect(want.length).toBeGreaterThan(0);
    expect(count('ct2Base', filter)).toBe(want.length);
    // The rows themselves, in the order of the Base.
    const rows = tables.page('ct2Base', { allColumns: true, advanced: filter }, undefined, 0, base.order.length).rows;
    expect(rows).toEqual(want.map((k) => all.rows[k]));
  });

  it('filters by an extra column of the extraction and by a test column (Sim/Não)', () => {
    const extra = all.columns.find((c) => c.id.startsWith('o:'));
    expect(extra).toBeDefined();
    const e = at(extra!.id);
    const want = expected((r) => r[e] !== null && r[e] !== '');
    expect(count('ct2Base', where({ column: extra!.id, op: 'notEmpty' }))).toBe(want.length);
    const i1 = at('t:I1');
    expect(count('ct2Base', where({ column: 't:I1', op: 'eq', value: 'Sim' }))).toBe(expected((r) => r[i1] === 'Sim').length);
    // I1 without I2: what one test alone could not.
    const i2 = at('t:I2');
    expect(count('ct2Base', where({ column: 't:I1', op: 'eq', value: 'Sim' }, { column: 't:I2', op: 'eq', value: 'Não' }))).toBe(expected((r) => r[i1] === 'Sim' && r[i2] === 'Não').length);
  });

  it('joins the common filter, the test and the search by E', () => {
    const filter = where({ column: 'f:amount', op: 'ge', value: 1000 });
    const withTest = count('ct2Base', filter, { test: 'I1' });
    const i1 = at('t:I1');
    const value = at('f:amount');
    expect(withTest).toBe(expected((r) => r[i1] === 'Sim' && typeof r[value] === 'number' && (r[value] as number) >= 1000).length);
    expect(count('ct2Base', filter, { origins: ['manual'] })).toBeLessThanOrEqual(count('ct2Base', filter));
  });

  it('filters Documentos, Lotes, Dias and Exceções by their own columns', () => {
    const docs = tables.page('ct2Documents', {}, undefined, 0, 100000);
    const diff = docs.columns.findIndex((c) => c.id === 'difference');
    expect(count('ct2Documents', where({ column: 'difference', op: 'ne', value: 0 }))).toBe(docs.rows.filter((r) => r[diff] !== 0).length);
    const days = tables.page('ct2Days', {}, undefined, 0, 1000);
    const lines = days.columns.findIndex((c) => c.id === 'lines');
    expect(count('ct2Days', where({ column: 'lines', op: 'between', value: 2, to: 10 }))).toBe(days.rows.filter((r) => (r[lines] as number) >= 2 && (r[lines] as number) <= 10).length);
    const exc = tables.page('ct2Exceptions', {}, undefined, 0, 100000);
    const reason = exc.columns.findIndex((c) => c.id === 'reason');
    expect(count('ct2Exceptions', where({ column: 'reason', op: 'contains', value: 'sem conta' }))).toBe(exc.rows.filter((r) => String(r[reason]).includes('sem conta')).length);
  });

  it('refuses a column of another table', () => {
    expect(() => tables.page('ct2Days', { advanced: where({ column: 'reason', op: 'empty' }) }, undefined, 0, 1)).toThrow('não existe nesta tabela');
  });

  it('gives the columns of each table and the distinct values of a text column', () => {
    const fields = tables.fields('ct2Base', 'f:entryType');
    expect(fields.columns.map((c) => c.id)).toEqual(all.columns.map((c) => c.id));
    const type = at('f:entryType');
    const counts = new Map<string, number>();
    for (const r of all.rows) counts.set(String(r[type] ?? ''), (counts.get(String(r[type] ?? '')) ?? 0) + 1);
    expect(fields.values).toEqual([...counts.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([value, n]) => ({ value, count: n })));
    // A column with too many distinct values (or not text) gives no list.
    expect(tables.fields('ct2Base', 'f:amount').values).toBeNull();
    expect(tables.fields('ct2Base').values).toBeUndefined();
  });

  it('makes the Teste filter count the rows of its table under the advanced filter', () => {
    const advanced = where({ column: 'f:amount', op: 'ge', value: 1000 });
    const list = ct2TestList(base, analysis, tables, {}, map, index, [{ table: 'ct2Base', filter: advanced }]);
    const plain = ct2TestList(base, analysis, tables, {}, map, index);
    for (const t of list.tests) {
      if (t.tables.ct2Base === undefined) continue;
      expect(t.tables.ct2Base, t.code).toBe(count('ct2Base', advanced, { test: t.code }));
      // Other tables are not touched by a filter of the Base.
      expect(t.tables.ct2Exceptions, t.code).toBe(plain.tests.find((p) => p.code === t.code)!.tables.ct2Exceptions);
    }
    const onDocs = ct2TestList(base, analysis, tables, {}, map, index, [{ table: 'ct2Documents', filter: where({ column: 'origin', op: 'eq', value: 'Automático' }) }]);
    expect(onDocs.mixedDocuments).toBe(0);
  });
});
