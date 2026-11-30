/** Tables, side panel and Painel figures of the Plano de contas, served by the worker (docs/REGRAS_PLANO_DE_CONTAS.md, 7). */
import { describe, expect, it } from 'vitest';
import { chartDefaultConfig } from '../../src/config/chartOfAccountsSchema';
import type { ChartTableFilter, ChartTableId } from '../../src/shared/modules/chartOfAccounts';
import { chartAccountDetail } from '../../src/worker/modules/chartOfAccounts/detail';
import { ingestChart } from '../../src/worker/modules/chartOfAccounts/ingest';
import { ChartTables } from '../../src/worker/modules/chartOfAccounts/tables';
import { BASE_ACCOUNTS, chartCsv, chartFile, withAccount, type ChartCsvOptions } from '../synthetic/chartOfAccountsFixture';

async function load(options: ChartCsvOptions = {}) {
  const state = await ingestChart([{ name: 'plano.csv', blob: chartFile(chartCsv(options)) }], chartDefaultConfig(), () => {});
  const tables = new ChartTables(state);
  const lineToRecord = new Map(state.lines.map((line, i) => [line, i]));
  const page = (table: ChartTableId, chart: ChartTableFilter = {}, extra: { search?: string; sort?: { column: string; direction: 'asc' | 'desc' } } = {}) =>
    tables.page(table, { chart, ...(extra.search !== undefined && { search: extra.search }) }, extra.sort, 0, 2000);
  const column = (p: ReturnType<typeof page>, id: string) => p.rows.map((r) => r[p.columns.findIndex((c) => c.id === id)]);
  return { state, page, column, detail: (index: number) => chartAccountDetail(state, index, lineToRecord) };
}

const indexOf = (code: string) => BASE_ACCOUNTS.findIndex((a) => a.conta === code);

describe('chart of accounts: table Plano de contas', async () => {
  const { page, column } = await load();

  it('has one row per account, with the line of the file, the 22 columns and the validations of each account', () => {
    const p = page('chartAccounts');
    expect(p.total).toBe(39);
    expect(p.columns.map((c) => c.id)).toEqual([
      'line', 'account', 'description', 'level', 'type', 'balance', 'parent', 'reduced', 'sped', 'situation', 'blockStart', 'blockEnd', 'dc',
      'acceptsCostCenter', 'costCenterRequired', 'acceptsItem', 'itemRequired', 'acceptsValueClass', 'existsFrom', 'refAccount', 'refParent', 'planCode',
      'complement', 'codes',
    ]);
    expect(p.documents).toEqual(BASE_ACCOUNTS.map((_, i) => i));
    expect(column(p, 'line')[indexOf('11101001')]).toBe(7);
    expect(column(p, 'codes')[indexOf('13501')]).toBe('A03, A08');
  });

  it('opens with exactly the number of the Painel or of Achados', () => {
    expect(page('chartAccounts', { level: 4 }).total).toBe(9);
    expect(page('chartAccounts', { level: 4, kind: 'analytic' }).total).toBe(2);
    expect(page('chartAccounts', { kind: 'analytic' }).total).toBe(12);
    expect(page('chartAccounts', { sped: '09' }).total).toBe(4);
    expect(page('chartAccounts', { blocked: true }).total).toBe(2);
    expect(page('chartAccounts', { linked: true }).total).toBe(11);
    expect(column(page('chartAccounts', { code: 'A02' }), 'account')).toEqual(['11201001', '90001001']);
    // An account and every account below it.
    expect(page('chartAccounts', { under: indexOf('11') }).total).toBe(13);
    expect(column(page('chartAccounts', { under: indexOf('1110201') }), 'account')).toEqual(['1110201', '111020101', '111020102']);
  });

  it('searches without case or accents and sorts stably', () => {
    // BANCOS CONTA MOVIMENTO, BANCO ALFA S.A. and its two agencies.
    expect(page('chartAccounts', {}, { search: 'banco' }).total).toBe(4);
    expect(page('chartAccounts', {}, { search: 'transitoria' }).total).toBe(3);
    const sorted = page('chartAccounts', { kind: 'analytic' }, { sort: { column: 'account', direction: 'desc' } });
    expect(column(sorted, 'account')[0]).toBe('90001001');
    expect(column(page('chartAccounts', {}, { sort: { column: 'level', direction: 'desc' } }), 'level').slice(0, 2)).toEqual([6, 6]);
  });
});

describe('chart of accounts: tables Vínculos CVD and Ocorrências', async () => {
  const { page, column } = await load();

  it('lists every CVD record with its use; the row opens its account', () => {
    const p = page('chartCvd');
    expect(p.total).toBe(12);
    expect(page('chartCvd', { cvdUse: 'orphan' }).total).toBe(1);
    expect(page('chartCvd', { cvdUse: 'used' }).total).toBe(11);
    expect(column(page('chartCvd', { cvdUse: 'orphan' }), 'account')).toEqual(['11999001']);
    expect(page('chartCvd', { cvdUse: 'orphan' }).documents).toEqual([null]);
    expect(p.documents[0]).toBe(indexOf('11101001'));
  });

  it('lists every occurrence; filters by code and severity', () => {
    expect(page('chartIssues').total).toBe(6);
    expect(page('chartIssues', { severity: 'warning' }).total).toBe(6);
    expect(page('chartIssues', { severity: 'error' }).total).toBe(0);
    const a02 = page('chartIssues', { code: 'A02' });
    expect(column(a02, 'accounts')).toEqual(['11201001', '90001001']);
    expect(a02.documents).toEqual([indexOf('11201001'), indexOf('90001001')]);
  });
});

describe('chart of accounts: side panel of an account', async () => {
  const { detail } = await load();

  it('shows the chain from the root, the line, the CVD record and nothing below an analytic account', () => {
    const d = detail(indexOf('111020101'));
    expect(d).toMatchObject({ account: '111020101', line: 3 + indexOf('111020101'), level: 6, type: 'Analítica', children: [], descendants: { total: 0 }, occurrences: [] });
    expect(d.path.map((p) => p.account)).toEqual(['1', '11', '111', '11102', '1110201', '111020101']);
    expect(d.cvd).toEqual([{ line: 45, refAccount: '1.01.01.02.01', refParent: '1.01.01.02', planCode: '006', use: 'used' }]);
    expect(d.controls.map((c) => c.label)).toEqual(['Aceita C. Custo', 'C. Custo Obrig.', 'Aceita Item', 'Item Obrig.', 'Aceita Cl. Valor']);
  });

  it('shows the accounts right below a synthetic account and the count of all below it', () => {
    const d = detail(indexOf('11'));
    expect(d.children.map((c) => c.account)).toEqual(['111', '112']);
    expect(d.descendants).toEqual({ total: 12, synthetic: 6, analytic: 6 });
  });

  it('lists the validations that name the account', () => {
    expect(detail(indexOf('13501')).occurrences.map((o) => o.code)).toEqual(['A03', 'A08']);
  });

  it('has no chain for an account in a cycle (E06), and still opens', async () => {
    const broken = await load({ accounts: withAccount('11101', { sup: '11101001' }) });
    const d = broken.detail(indexOf('11101'));
    expect(d.path).toEqual([]);
    expect(d.level).toBeNull();
    // Its superior (11101001) also comes after it in the file (A06).
    expect(d.occurrences.map((o) => o.code)).toEqual(['E06', 'A06']);
    expect(broken.state.exportable).toBe(false);
    expect(broken.page('chartAccounts', { noLevel: true }).total).toBe(3);
  });
});

describe('chart of accounts: figures of the Painel', async () => {
  const { state } = await load();

  it('counts the SPED natures by type', () => {
    expect(state.summary.sped.find((s) => s.code === '01')).toMatchObject({ count: 18, synthetic: 11, analytic: 7 });
  });

  it('lists the largest groups of level 1 and 2 by analytic accounts below them', () => {
    const groups = state.summary.groups;
    expect(groups.slice(0, 3).map((g) => [g.account, g.analytic, g.descendants])).toEqual([
      ['1', 7, 17],
      ['11', 6, 12],
      ['4', 2, 8],
    ]);
    expect(groups).toHaveLength(12);
    expect(groups[0]!.index).toBe(0);
  });
});

describe('chart of accounts: complete filters (Filtros panel), on every table by the account of the row', async () => {
  const { page, column, state } = await load();

  it('filters by balance, prefix, structure typed by code, referential plan code, controls, dates, complement and validations', () => {
    expect(page('chartAccounts', { balance: 'credit' }).total).toBe(12);
    expect(page('chartAccounts', { prefix: '111' }).total).toBe(9);
    expect(page('chartAccounts', { structure: '1110201' }).total).toBe(3);
    expect(page('chartAccounts', { structure: '9999' }).total).toBe(0);
    expect(column(page('chartAccounts', { planCode: '007' }), 'account')).toEqual(['13501001']);
    expect(column(page('chartAccounts', { flags: { acceptsCostCenter: true } }), 'account')).toEqual(['11101001', '43101001']);
    expect(column(page('chartAccounts', { flags: { costCenterRequired: true, acceptsCostCenter: true } }), 'account')).toEqual(['43101001']);
    expect(page('chartAccounts', { flags: { blockStart: true } }).total).toBe(2);
    expect(page('chartAccounts', { flags: { blockEnd: true } }).total).toBe(1);
    expect(column(page('chartAccounts', { flags: { complement: true } }), 'account')).toEqual(['42101001']);
    // Início Existência 01/01/2026 onward: only 13501001 (28/10/2026).
    const from2026 = 9497; // day number of 01/01/2026
    expect(column(page('chartAccounts', { existsFrom: { from: from2026 } }), 'account')).toEqual(['13501001']);
    // A02 (2), A03 and A08 (13501), A09 (13501001); the orphan of A04 has no account.
    expect(page('chartAccounts', { issues: 'warning' }).total).toBe(4);
    expect(page('chartAccounts', { issues: 'error' }).total).toBe(0);
    expect(page('chartAccounts', { issues: 'none' }).total).toBe(35);
    // Combined.
    expect(page('chartAccounts', { kind: 'analytic', balance: 'debit', blocked: false }).total).toBe(7);
  });

  it('applies the account filters to Vínculos CVD and Ocorrências too (rows without an account leave)', () => {
    expect(page('chartCvd', { balance: 'credit' }).total).toBe(3);
    expect(page('chartCvd', { prefix: '11' }).total).toBe(5);
    expect(page('chartIssues', { kind: 'synthetic' }).total).toBe(2);
    expect(page('chartIssues', { structure: '9' }).total).toBe(1);
    expect(page('chartIssues', { prefix: '1' }).total).toBe(4);
  });

  it('lists the referential plan codes for the panel', () => {
    expect(state.summary.planCodes).toEqual([
      { code: '006', count: 10 },
      { code: '007', count: 1 },
    ]);
  });
});
