import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { reconciliationWorker } from '../../src/worker/modules/reconciliation';
import { EXPORT_SHEETS, accountStatus, divergentKeys, linesToInvestigate, reconciliationExportFileName } from '../../src/worker/modules/reconciliation/export';
import type { ReconciliationIngested } from '../../src/worker/modules/reconciliation/ingest';
import type { ModuleSession } from '../../src/worker/modules/types';
import type { ExportOptions } from '../../src/shared/protocol';
import { formatDay } from '../../src/shared/dates';
import { payrollSpool } from '../synthetic/payrollFixture';
import { ASSET_ACCOUNT, NET_ACCOUNT, VERBAS_ACCOUNT, engineCases, engineFixture, type EngineFixture } from '../synthetic/payrollLedgerFixture';
import { configOf, screenFixture, sessionFiles } from '../synthetic/reconciliationSession';
import { VACATION_ACCOUNT, provisionCases, provisionEngineFixture, type ProvisionEngineFixture } from '../synthetic/provisionLedgerFixture';
import { Workbook, type Value } from '../support/xlsxEval';

/**
 * The simple export of the Conciliador (docs/REGRAS_CONCILIADOR.md, section 10; decision of 23/12/2026): five sheets with
 * the values of the engine — the accounts with support, book balance and difference, the reconciling items, the
 * divergent keys, the entries to look into and the files — over synthetic sessions, recalculated by the test
 * evaluator, with the rules of the exported spreadsheet of CLAUDE.md. Invented data only.
 */
type Ledgers = { format: 'text' | 'xml'; fixture?: EngineFixture['ledger'] }[];

const GENERATED = '24/11/2026 10:30:00';
const HEADER = 4;

type Files = { name: string; bytes: Uint8Array }[];

async function exported(files: Files, profile: EngineFixture['profile'], options: Partial<ExportOptions> = {}) {
  const ingest = reconciliationWorker.configure(configOf(profile), null);
  const result = await ingest(
    files.map((f) => ({ name: f.name, blob: new Blob([f.bytes as Uint8Array<ArrayBuffer>]) })),
    () => {},
    { progressIntervalMs: 0 },
  );
  const session = result.session as ModuleSession & { state: ReconciliationIngested };
  const out = await session.export!({ scope: 0, language: 'pt', confirmFailures: false, generatedAt: GENERATED, ...options }, () => {});
  if ('blocked' in out) return { blocked: out.blocked, state: session.state } as const;
  return { out, state: session.state, book: await Workbook.read(out.blob), bytes: new Uint8Array(await out.blob.arrayBuffer()) } as const;
}

async function payrollBook(fx: EngineFixture, ledgers: Ledgers = [{ format: 'text' }]) {
  const r = await exported(sessionFiles(fx, ledgers), fx.profile);
  if ('blocked' in r) throw new Error('bloqueada');
  return r;
}

async function provisionBook(change?: (f: ProvisionEngineFixture) => void) {
  const fx = provisionEngineFixture();
  change?.(fx);
  const r = await exported([...sessionFiles(fx), { name: 'ferias.__r', bytes: fx.vacation.bytes }, { name: 'decimo.__r', bytes: fx.thirteenth.bytes }], fx.profile, { confirmFailures: true });
  if ('blocked' in r) throw new Error('bloqueada');
  return r;
}

function lastRow(book: Workbook, sheet: string): number {
  let last = 0;
  for (const ref of book.sheets.get(sheet)!.keys()) last = Math.max(last, Number(/\d+$/.exec(ref)![0]));
  return last;
}

/** Rows of a data sheet (header on row 4), evaluated, by header. */
function table(book: Workbook, sheet: string): Record<string, Value>[] {
  const h = new Map<string, string>();
  for (const [ref, c] of book.sheets.get(sheet)!) {
    const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
    if (Number(m[2]) === HEADER && typeof c.v === 'string') h.set(c.v, m[1]!);
  }
  const rows: Record<string, Value>[] = [];
  for (let r = HEADER + 1; r <= lastRow(book, sheet); r++) rows.push(Object.fromEntries([...h].map(([name, l]) => [name, book.value(sheet, `${l}${r}`)])));
  return rows;
}

const reais = (cents: number) => cents / 100;

describe('export of the differences: sheets, file and the rules of the exported spreadsheet', async () => {
  const fx = screenFixture();
  const { book, out, bytes, state } = await payrollBook(fx.fx, [
    { format: 'text', fixture: fx.real },
    { format: 'xml', fixture: fx.preEntry },
  ]);
  const files = unzipSync(bytes);

  it('has the five sheets and the dated file name', () => {
    expect([...book.sheets.keys()]).toEqual(['Contas', 'Itens', 'Divergencias', 'Lancamentos', 'Arquivos']);
    expect(Object.values(EXPORT_SHEETS)).toEqual([...book.sheets.keys()]);
    expect(out.fileName).toBe('Conciliador_Diferencas_2026-10_2026-11-24.xlsx');
    expect(reconciliationExportFileName('', 'x')).toBe('Conciliador_Diferencas_sem-competencia_sem-data.xlsx');
    expect((out as { minDateSerial?: number }).minDateSerial).toBeGreaterThan(367);
  });

  it('Contas: support, book balance and the difference by formula, equal to the engine; status and Sim/Não', () => {
    const rows = table(book, 'Contas');
    const analyzed = state.analysis.accounts.filter((a) => a.status !== 'notInLedger');
    expect(rows.map((r) => r['Conta'])).toEqual(analyzed.map((a) => a.account));
    for (const a of analyzed) {
      const r = rows.find((x) => x['Conta'] === a.account)!;
      expect(r['Suporte']).toBe(reais(a.expected!.amount));
      expect(r['Saldo contábil']).toBe(reais(a.ledgerBalance));
      expect(r['Diferença (suporte − contábil)']).toBeCloseTo(reais(a.difference), 2);
      expect(r['Status']).toBe(accountStatus(a));
      expect(r['Ponte fecha?']).toBe('Sim');
    }
    expect(rows.some((r) => r['Status'] === 'Com diferença — composição identificada')).toBe(true);
  });

  it('Itens: every parcel of the bridge of each account, which sum to the book balance', () => {
    const rows = table(book, 'Itens');
    for (const a of state.analysis.accounts.filter((x) => x.status === 'analyzed')) {
      const mine = rows.filter((r) => r['Conta'] === a.account);
      expect(mine.map((r) => r['Item de conciliação'])).toEqual(a.bridge!.parcels.map((p) => p.label));
      const sum = mine.reduce((s, r) => s + Math.round((r['Valor'] as number) * 100), 0);
      expect(sum).toBe(a.ledgerBalance);
    }
  });

  it('Divergencias: only the keys whose sides differ; Lancamentos: the entries to look into, with the reason', () => {
    const keys = divergentKeys(state.analysis.accounts, state.payroll.report.descriptions);
    const rows = table(book, 'Divergencias');
    expect(rows).toHaveLength(keys.length);
    expect(keys.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(['Diverge', 'Sem integração']).toContain(r['Situação']);
      expect(Math.round(((r['Diferença (razão − suporte)'] as number) - ((r['Razão'] as number) - (r['Suporte (folha ou relatório)'] as number))) * 100)).toBe(0);
    }
    const lines = table(book, 'Lancamentos');
    const expected = state.analysis.accounts.filter((a) => a.status === 'analyzed').reduce((s, a) => s + linesToInvestigate(a, keys).size, 0);
    expect(lines).toHaveLength(expected);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(l['Motivo']).toBeTruthy();
      expect(typeof l['Data']).toBe('number');
      expect(formatDay((l['Data'] as number) - 36526)).toMatch(/\/10\/2026$/);
    }
  });

  it('Arquivos: name, report, format and SHA-256 of every file, and the checks', () => {
    const texts = [...book.sheets.get('Arquivos')!.values()].map((c) => c.v);
    for (const f of state.reconciliation.files) {
      expect(texts).toContain(f.name);
      expect(texts).toContain(f.sha256);
    }
    expect(texts).toContain('Verificações da leitura');
    expect(texts).toContain('Passou');
  });

  it('writes formulas with "," and no cached value, only Aptos fonts, no overlapping merge, no workpaper text', () => {
    let formulas = 0;
    for (const cells of book.sheets.values()) {
      for (const c of cells.values()) {
        if (c.f === undefined) continue;
        formulas++;
        expect(c.f).not.toMatch(/;/);
        expect(c.v).toBeNull();
      }
    }
    expect(formulas).toBeGreaterThan(0);
    expect(strFromU8(files['xl/workbook.xml']!)).toContain('fullCalcOnLoad="1"');
    const names = [...strFromU8(files['xl/styles.xml']!).matchAll(/<name val="([^"]+)"\/>/g)].map((m) => m[1]);
    expect(new Set(names)).toEqual(new Set(['Aptos', 'Aptos Display']));
    for (const [name, xml] of Object.entries(files).filter(([n]) => n.startsWith('xl/worksheets/'))) {
      const ranges = [...strFromU8(xml).matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)].map((m) => [m[1]!, Number(m[2]), m[3]!, Number(m[4])] as const);
      const col = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
      for (let i = 0; i < ranges.length; i++) {
        for (let j = i + 1; j < ranges.length; j++) {
          const [a, b] = [ranges[i]!, ranges[j]!];
          expect(a[1] <= b[3] && b[1] <= a[3] && col(a[0]) <= col(b[2]) && col(b[0]) <= col(a[2]), `${name}: ${a.join()} × ${b.join()}`).toBe(false);
        }
      }
    }
    const all = [...book.sheets.values()].flatMap((cells) => [...cells.values()].map((c) => String(c.v ?? '')));
    expect(all.some((t) => /Justificativa|Fizemos a comparação|Texto do critério/.test(t))).toBe(false);
  });

  it('is deterministic: the same session gives the same bytes', async () => {
    const again = await payrollBook(fx.fx, [
      { format: 'text', fixture: fx.real },
      { format: 'xml', fixture: fx.preEntry },
    ]);
    expect(again.bytes).toEqual(bytes);
  });
});

describe('export of the differences: blocking checks, accounts outside the session and Padrão B', () => {
  it('blocks while a blocking check fails; with the confirmation, Arquivos records it', async () => {
    const fx = engineFixture();
    fx.payroll = payrollSpool(undefined, { defect: 'L-2' });
    const blocked = await exported(sessionFiles(fx), fx.profile);
    expect('blocked' in blocked && blocked.blocked!.map((c) => c.id)).toEqual(['L-2']);
    const r = await exported(sessionFiles(fx), fx.profile, { confirmFailures: true });
    if ('blocked' in r) throw new Error('bloqueada');
    const texts = [...r.book.sheets.get('Arquivos')!.values()].map((c) => String(c.v ?? ''));
    expect(texts).toContain(`Exportado em ${GENERATED} com verificações bloqueantes que falharam, por confirmação explícita do usuário.`);
  });

  it('leaves out an account of the profile without a ledger and lists it in Arquivos (D-14)', async () => {
    const fx = engineFixture();
    fx.ledger.accounts = fx.ledger.accounts.filter((a) => a.code !== ASSET_ACCOUNT);
    const r = await payrollBook(fx);
    expect(table(r.book, 'Contas').map((x) => x['Conta'])).toEqual([NET_ACCOUNT, VERBAS_ACCOUNT]);
    expect([...r.book.sheets.get('Arquivos')!.values()].map((c) => c.v)).toContain(ASSET_ACCOUNT);
  });

  it('F1a: the key of the integration with another value is divergent, its entry to look into; the difference equal to the engine', async () => {
    const fx = engineFixture();
    engineCases.differentValue(fx);
    const r = await payrollBook(fx);
    const contas = table(r.book, 'Contas');
    for (const a of r.state.analysis.accounts) expect(contas.find((x) => x['Conta'] === a.account)!['Diferença (suporte − contábil)']).toBeCloseTo(reais(a.difference), 2);
    expect(contas.find((x) => x['Conta'] === VERBAS_ACCOUNT)!['Status']).toBe('Erro de integração');
    const keys = table(r.book, 'Divergencias').filter((x) => x['Conta'] === VERBAS_ACCOUNT);
    expect(keys.map((k) => [k['Filial'], k['Verba ou linha'], k['Situação'], k['Diferença (razão − suporte)']])).toEqual([['02', 'B20', 'Diverge', 10]]);
    expect(table(r.book, 'Lancamentos').filter((l) => l['Motivo'] === 'Chave divergente: filial 02 · B20')).toHaveLength(1);
  });

  it('Padrão B: the support is the ATUAL of the group; a B1a key is divergent, with its entries', async () => {
    const r = await provisionBook(provisionCases.differentValue);
    const a = r.state.analysis.accounts.find((x) => x.account === VACATION_ACCOUNT)!;
    const row = table(r.book, 'Contas').find((x) => x['Conta'] === VACATION_ACCOUNT)!;
    expect([row['Padrão'], row['Critério'], row['Suporte'], row['Status']]).toEqual(['B', 'Provisão', reais(a.provision!.group.current), 'Erro de integração']);
    const keys = table(r.book, 'Divergencias').filter((x) => x['Conta'] === VACATION_ACCOUNT);
    expect(keys.map((k) => [k['Filial'], k['Verba ou linha'], k['Situação']])).toEqual([['02', 'Provisão do mês', 'Diverge']]);
    expect(table(r.book, 'Lancamentos').some((l) => l['Conta'] === VACATION_ACCOUNT && String(l['Motivo']).startsWith('Chave divergente: filial 02'))).toBe(true);
  });
});
