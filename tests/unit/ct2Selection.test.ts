import { describe, expect, it } from 'vitest';
import { ct2DefaultConfig } from '../../src/config/ct2IntegritySchema';
import { parseDate } from '../../src/shared/dates';
import type { Ct2TableFilter, Ct2TableId } from '../../src/shared/modules/ct2Integrity';
import type { Cell, Command, Sort, WorkerEvent } from '../../src/shared/protocol';
import { createCommandHandler } from '../../src/worker/handler';
import { buildCt2Extraction, ct2Line } from '../synthetic/ct2Extraction';
import { ENGINE_HOLIDAYS, ENGINE_ROWS } from '../synthetic/ct2EngineFixture';
import { Workbook } from '../support/xlsxEval';

/** Totals of the selection, Contas and the export of the selection (22/12/2026; REGRAS_CT2_INTEGRIDADE, 7.12 and 9). */
async function session(rows = ENGINE_ROWS) {
  const events: WorkerEvent[] = [];
  const handle = createCommandHandler((e) => events.push(e), { now: () => 0 });
  const file = new File([buildCt2Extraction({ rows }) as Uint8Array<ArrayBuffer>], 'sintetico.xlsx');
  await handle({ type: 'ingest', module: 'ct2Integrity', files: [file], config: ct2DefaultConfig(), platform: { schemaVersion: 1, holidays: ENGINE_HOLIDAYS } });
  const ready = events.find((e) => e.type === 'ready');
  const ask = async <T extends WorkerEvent['type']>(command: Record<string, unknown>, type: T) => {
    events.length = 0;
    await handle({ ...command, requestId: 1 } as unknown as Command);
    const answer = events.find((e) => e.type === type || e.type === 'error');
    if (!answer || answer.type !== type) throw new Error(answer?.type === 'error' ? answer.message : 'sem resposta');
    return answer as Extract<WorkerEvent, { type: T }>;
  };
  const page = async (table: Ct2TableId, filter: Ct2TableFilter = {}, sort?: Sort) => {
    const answer = await ask({ type: 'page', scope: 0, table, filter, ...(sort && { sort }), offset: 0, limit: 2000 }, 'page');
    return { ...answer, records: answer.rows.map((r) => Object.fromEntries(answer.columns.map((c, i) => [c.id, r[i]!])) as Record<string, Cell>) };
  };
  const exportSelection = async (table: Ct2TableId, filter: Ct2TableFilter = {}, sort?: Sort, confirmFailures = false) =>
    ask({ type: 'export', options: { scope: 0, language: 'pt', confirmFailures, generatedAt: '22/12/2026 10:30:00', selection: { table, filter, ...(sort && { sort }) } } }, 'exported');
  return { ask, page, exportSelection, ready };
}

const sumBy = (records: Record<string, Cell>[], id: string) => {
  const out: Record<string, number> = {};
  for (const r of records) out[String(r.segment)] = (out[String(r.segment)] ?? 0) + Number(r[id]);
  return out;
};
const asMap = (totals: { segments: { label: string; debitCents: number; creditCents: number }[] } | undefined, key: 'debitCents' | 'creditCents') =>
  Object.fromEntries((totals?.segments ?? []).map((s) => [s.label, s[key]]));

const FILTERS: Ct2TableFilter[] = [{}, { segment: 1 }, { routine: 'CTBANFE' }, { origins: ['manual'] }, { account: { code: '211', prefix: true } }, { search: '000' }];

describe('CT2: totals of the selection', () => {
  it('each table adds its own rows, by segment, under every filter', async () => {
    const s = await session();
    for (const table of ['ct2Documents', 'ct2Batches', 'ct2Days', 'ct2Accounts', 'ct2Base'] as const) {
      for (const filter of FILTERS) {
        const p = await s.page(table, filter);
        expect(p.total).toBe(p.rows.length);
        expect(asMap(p.totals, 'debitCents'), `${table} ${JSON.stringify(filter)}`).toEqual(sumBy(p.records, 'debit'));
        expect(asMap(p.totals, 'creditCents'), `${table} ${JSON.stringify(filter)}`).toEqual(sumBy(p.records, 'credit'));
      }
    }
  });

  it('Ocorrências counts a line once, whatever its findings; without a finding of a line there is no total', async () => {
    // One more line with two findings: an empty history and no value.
    const s = await session([...ENGINE_ROWS, ct2Line({ document: '009999', history: '', amount: 0 })]);
    const all = await s.page('ct2Exceptions');
    const lines = all.records.filter((r) => r.level === 'Linha');
    const distinct = new Set(lines.map((r) => `${r.file}|${r.sourceRow}`));
    expect(distinct.size).toBeLessThan(lines.length);
    expect(all.totals!.distinctLines).toBe(distinct.size);
    const base = (await s.page('ct2Base')).records.filter((r) => distinct.has(`${r.file}|${r.sourceRow}`));
    expect(asMap(all.totals, 'debitCents')).toEqual(sumBy(base, 'debit'));
    expect((await s.page('ct2Exceptions', { test: 'B1' })).totals).toBeUndefined();
  });
});

describe('CT2: Contas', () => {
  const line = (o: Parameters<typeof ct2Line>[0]) => ct2Line(o);

  it('adds up to the segments of the extraction, whatever the grouping', async () => {
    const s = await session();
    const base = await s.page('ct2Base');
    for (const groupBy of ['account', 'costCenter', 'item'] as const) {
      const p = await s.page('ct2Accounts', { groupBy });
      expect(p.totals, groupBy).toEqual(base.totals);
    }
  });

  it('gives each side to its own account; with the account filter the counterpart stays out', async () => {
    const s = await session();
    const base = (await s.page('ct2Base')).records;
    const all = (await s.page('ct2Accounts')).records;
    expect(all.length).toBeGreaterThan(2);
    for (const row of all) {
      // The expected values recounted from the rows of the Base.
      const same = base.filter((b) => b.segment === row.segment);
      const code = row.code === '(vazio)' ? '' : row.code;
      const debit = same.filter((b) => ['Partida Dobrada', 'Debito'].includes(String(b['f:entryType'])) && b['f:debitAccount'] === code);
      const credit = same.filter((b) => ['Partida Dobrada', 'Credito'].includes(String(b['f:entryType'])) && b['f:creditAccount'] === code);
      const either = [...new Set([...debit, ...credit])];
      expect([row.debitLines, row.creditLines]).toEqual([debit.length, credit.length]);
      expect(row.debit).toBe(debit.reduce((n, b) => n + Number(b.debit), 0));
      expect(row.credit).toBe(credit.reduce((n, b) => n + Number(b.credit), 0));
      expect(row.difference).toBe(Number(row.debit) - Number(row.credit));
      expect(row.exceptionLines).toBe(either.filter((b) => Number(b.exceptions) > 0).length);
      expect(row.manualLines).toBe(either.filter((b) => b['f:manual'] === '1').length);
    }
    const some = String(all.find((r) => r.code !== '(vazio)')!.code);
    const one = (await s.page('ct2Accounts', { account: { code: some, prefix: false } })).records;
    expect(one).toEqual(all.filter((r) => r.code === some));
  });

  it('refuses an unknown grouping, and the advanced filter reads its columns', async () => {
    const s = await session([line({})]);
    await expect(s.page('ct2Accounts', { groupBy: 'x' as never })).rejects.toThrow();
    expect((await s.ask({ type: 'fields', table: 'ct2Accounts' }, 'fields')).data.columns.map((c) => c.id)).toContain('difference');
  });
});

describe('CT2: export of the selection', () => {
  const cellsOf = (book: Workbook, sheet: string, last: number, columns: number) =>
    Array.from({ length: last }, (_, r) => Array.from({ length: columns }, (_, c) => book.value(sheet, `${String.fromCharCode(65 + c)}${r + 1}`)));

  it('has exactly the rows of the screen, in its order, and totals that match by formula', async () => {
    const s = await session();
    const cases: [Ct2TableId, Ct2TableFilter, Sort | undefined][] = [
      ['ct2Documents', { test: 'B1' }, { column: 'difference', direction: 'desc' }],
      ['ct2Accounts', {}, { column: 'debit', direction: 'desc' }],
      ['ct2Accounts', { groupBy: 'costCenter', segment: 0 }, undefined],
      ['ct2Batches', {}, undefined],
      ['ct2Days', {}, undefined],
      ['ct2Base', { routine: 'CTBANFE' }, undefined],
      ['ct2Exceptions', { group: 'exception' }, undefined],
    ];
    for (const [table, filter, sort] of cases) {
      const screen = await s.page(table, filter, sort);
      const out = await s.exportSelection(table, filter, sort);
      expect(out.fileName).toMatch(/^CT2_Selecao_[A-Za-z]+_2026-12-22\.xlsx$/);
      const book = await Workbook.read(out.blob);
      expect([...book.sheets.keys()]).toEqual(['Selecao', 'Linhas']);
      const width = Math.min(26, screen.columns.length);
      const cells = cellsOf(book, 'Linhas', screen.total + 2, width);
      expect(cells[0]).toEqual(screen.columns.slice(0, width).map((c) => c.header));
      for (let r = 0; r < screen.total; r++) {
        screen.columns.slice(0, width).forEach((c, k) => {
          const v = screen.rows[r]![k]!;
          const expected = v === '' ? null : typeof v !== 'number' ? v : c.type === 'money' ? v / 100 : c.type === 'date' ? v + 36526 : v;
          expect(cells[r + 1]![k] ?? null, `${table} ${c.id} ${r}`).toEqual(expected);
        });
      }
      expect(cells[screen.total + 1]!.every((v) => v === null || v === undefined || v === '')).toBe(true);
      const summary = cellsOf(book, 'Selecao', 120, 8).flat();
      expect(summary.filter((v) => v === 'Confere').length).toBe(1 + (table === 'ct2Exceptions' ? 0 : screen.totals!.segments.length));
      expect(summary).not.toContain('Verificar');
    }
  });

  it('writes the filters in words, the ones the table applies only, and the origin of the data', async () => {
    const s = await session();
    const day = parseDate('01/09/2026');
    const texts = async (table: Ct2TableId, filter: Ct2TableFilter) => {
      const book = await Workbook.read((await s.exportSelection(table, filter)).blob);
      return cellsOf(book, 'Selecao', 120, 2).map((r) => r.map((v) => v ?? '').join(': '));
    };
    const advanced = { join: 'and' as const, groups: [{ join: 'and' as const, conditions: [{ column: 'lines', op: 'ge' as const, value: 1 }] }] };
    const documents = await texts('ct2Documents', { segment: 0, dates: { from: day }, account: { code: '1', prefix: true }, search: '0', advanced });
    expect(documents).toEqual(
      expect.arrayContaining(['Tabela: Documentos', 'Segmento: Saldo 1 · Moeda 01', 'Período: a partir de 01/09/2026', 'Conta: começa com 1', 'Filtro avançado: Linhas maior ou igual a 1', 'Busca: 0', 'Gerada em: 22/12/2026 10:30:00']),
    );
    expect(documents.some((t) => /^sintetico\.xlsx: .*SHA-256 [0-9a-f]{64}$/.test(t))).toBe(true);
    const batches = await texts('ct2Batches', { account: { code: '1', prefix: true } });
    expect(batches.some((t) => t.startsWith('Conta: '))).toBe(false);
    expect(batches).toContain('Filtros: Nenhum: a tabela inteira');
  });

  it('gives the same bytes again and refuses an empty selection', async () => {
    const s = await session();
    const bytes = async () => new Uint8Array(await (await s.exportSelection('ct2Accounts')).blob.arrayBuffer());
    expect(await bytes()).toEqual(await bytes());
    await expect(s.exportSelection('ct2Base', { search: 'texto que não existe' })).rejects.toThrow('a seleção não tem linhas');
  });

  it('a failing blocking check stops it until confirmed, and the confirmation goes into the file', async () => {
    const s = await session([ct2Line({}), ct2Line({ document: '' })]);
    await expect(s.exportSelection('ct2Base')).rejects.toThrow('sem resposta');
    const book = await Workbook.read((await s.exportSelection('ct2Base', {}, undefined, true)).blob);
    expect(cellsOf(book, 'Selecao', 10, 1).flat().some((v) => /verificação bloqueante que falhou.*Valores legíveis/.test(String(v)))).toBe(true);
  });

  it('the conclusion on screen is the one of the workpaper', async () => {
    const s = await session();
    const conclusion = (s.ready as Extract<WorkerEvent, { type: 'ready' }>).summary as { analysis: { conclusion: string } };
    expect(conclusion.analysis.conclusion).toContain('6 documento(s)');
    const out = await s.ask({ type: 'export', options: { scope: 0, language: 'pt', confirmFailures: false, generatedAt: '22/12/2026 10:30:00' } }, 'exported');
    const book = await Workbook.read(out.blob);
    expect([...book.sheets.get('Resumo')!.values()].some((c) => c.v === conclusion.analysis.conclusion)).toBe(true);
  });
});
