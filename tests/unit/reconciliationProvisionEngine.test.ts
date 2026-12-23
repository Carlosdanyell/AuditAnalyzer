import { describe, expect, it } from 'vitest';
import { readPayrollProfileFile, type PayrollProfileConfig } from '../../src/config/reconciliationSchema';
import { readSpreadsheetRows } from '../../src/worker/modules/reconciliation/formats/spreadsheetml';
import { readSpoolLines } from '../../src/worker/modules/reconciliation/formats/text';
import { readPayrollSpool } from '../../src/worker/modules/reconciliation/payrollSource';
import { readProvisionSpool } from '../../src/worker/modules/reconciliation/provisionSource';
import { analyzePayroll, type PayrollAnalysis } from '../../src/worker/modules/reconciliation/profiles/payroll/analyze';
import { provisionSituation, type ProvisionAccountResult } from '../../src/worker/modules/reconciliation/profiles/payroll/provision';
import { LedgerSheetReader, LedgerTextReader, type LedgerReading } from '../../src/worker/modules/reconciliation/reports/ctbr400';
import { ledgerSpool, ledgerXml, type LedgerFixture } from '../synthetic/ledgerFixture';
import { splitByType } from '../synthetic/payrollLedgerFixture';
import { SYNTHETIC_PROVISION_END, THIRTEENTH_COLUMNS, VACATION_COLUMNS } from '../synthetic/provisionFixture';
import {
  THIRTEENTH_ACCOUNT,
  VACATION_ACCOUNT,
  VACATION_INSS_ACCOUNT,
  groupColumn,
  provisionCases,
  provisionEngineFixture,
  type ProvisionEngineFixture,
} from '../synthetic/provisionLedgerFixture';

/**
 * Engine of the payroll profile, Padrão B (docs/REGRAS_CONCILIADOR.md, sections 8.3 to 8.5 and 7.6; Phase 16, step 3),
 * over the synthetic provision reports and the ledger derived from them (tests/synthetic/provisionLedgerFixture.ts): the
 * cases of the table of 6.2 of the phase, each with CC-2, CC-3 and CC-4 true in every provision account, the same output
 * in two runs and with the ledger in XML, and the same result with the integration in pre-entry (9). Invented data only.
 */
const blob = (data: Uint8Array | string) => new Blob([data as BlobPart]);
const PROVISION_ACCOUNTS = [VACATION_ACCOUNT, VACATION_INSS_ACCOUNT, THIRTEENTH_ACCOUNT];

async function readLedger(f: LedgerFixture, format: 'text' | 'xml'): Promise<LedgerReading> {
  if (format === 'text') {
    const reader = new LedgerTextReader();
    await readSpoolLines(blob(ledgerSpool(f)), (line, n) => reader.line(line, n));
    return reader.finish();
  }
  const reader = new LedgerSheetReader();
  await readSpreadsheetRows(blob(ledgerXml(f)), (s, name, r, cells) => reader.row(s, name, r, cells));
  return reader.finish();
}

function profileOf(fx: ProvisionEngineFixture): PayrollProfileConfig {
  const read = readPayrollProfileFile(fx.profile);
  if (!read.ok) throw new Error(JSON.stringify(read.errors));
  return read.profile;
}

async function run(fx: ProvisionEngineFixture, options: { format?: 'text' | 'xml'; split?: boolean } = {}): Promise<PayrollAnalysis> {
  const payroll = await readPayrollSpool(blob(fx.payroll.bytes), { netPayCode: fx.profile.payrollReport.netPayCode });
  const config = (kind: 'vacation' | 'thirteenth') => ({ kind, columns: kind === 'vacation' ? VACATION_COLUMNS : THIRTEENTH_COLUMNS, endMarker: SYNTHETIC_PROVISION_END });
  const vacation = await readProvisionSpool(blob(fx.vacation.bytes), config('vacation'));
  const thirteenth = await readProvisionSpool(blob(fx.thirteenth.bytes), config('thirteenth'));
  for (const s of [vacation, thirteenth]) expect(s.checks.filter((c) => !c.passed).map((c) => c.id)).toEqual([]);
  const format = options.format ?? 'text';
  const ledgers = options.split
    ? await (async () => {
        const { real, preEntry } = splitByType(fx.ledger);
        return [
          { name: 'real.txt', reading: await readLedger(real, format) },
          { name: 'pre.txt', reading: await readLedger(preEntry, format) },
        ];
      })()
    : [{ name: 'razao', reading: await readLedger(fx.ledger, format) }];
  return analyzePayroll({ payroll: payroll.report, ledgers, profile: profileOf(fx), provisions: { vacation: vacation.report, thirteenth: thirteenth.report } });
}

const prov = (r: PayrollAnalysis, code: string): ProvisionAccountResult => r.accounts.find((a) => a.account === code)!.provision!;
const codes = (p: ProvisionAccountResult) => p.findings.map((f) => f.code);
const parcel = (p: ProvisionAccountResult, id: string) => p.bridge.parcels.find((x) => x.id === id)?.amount ?? 0;
/** Without what only one format has (line of the file, FILIAL DE ORIGEM). */
const essence = (a: PayrollAnalysis): unknown => JSON.parse(JSON.stringify(a, (k, v: unknown) => (k === 'source' || k === 'originBranch' ? undefined : v)));

/** CC-2, CC-3 and CC-4 true in every provision account and on the board; same output in two runs and in XML (CC-5). */
async function analyzed(fx: ProvisionEngineFixture, options: { split?: boolean } = {}): Promise<PayrollAnalysis> {
  const r = await run(fx, options);
  for (const code of PROVISION_ACCOUNTS) {
    const p = prov(r, code);
    expect(p, code).not.toBeNull();
    expect(p.invariants, code).toEqual({ 'CC-2': true, 'CC-3': true, 'CC-4': true });
    expect(p.bridge.total, code).toBe(p.ledgerBalance);
  }
  for (const id of ['CC-2', 'CC-3', 'CC-4']) expect(r.checks.find((c) => c.id === id), id).toMatchObject({ passed: true });
  expect(r.checks.find((c) => c.id === 'CC-3')!.message).toContain('a ponte do Padrão B fecha em 3 conta(s)');
  expect(await run(fx, options)).toEqual(r);
  expect(essence(await run(fx, { ...options, format: 'xml' }))).toEqual(essence(r));
  return r;
}

function fixture(change?: (f: ProvisionEngineFixture) => void): ProvisionEngineFixture {
  const f = provisionEngineFixture();
  change?.(f);
  return f;
}

describe('Padrão B, base without difference (6.2)', () => {
  it('every provision account: ATUAL = book balance, ANTER = opening, every branch × line equal, no finding', async () => {
    const f = fixture();
    const r = await analyzed(f);
    const vacationGroup = groupColumn(f.vacation, VACATION_COLUMNS.indexOf('TOTAL FERIAS'));
    const p = prov(r, VACATION_ACCOUNT);
    expect(p.group).toEqual({
      opening: vacationGroup.ANTER,
      accrual: vacationGroup.NO_MES,
      vacationRelease: vacationGroup.BX_FERIAS,
      terminationRelease: vacationGroup.BX_RESCIS,
      transferIn: vacationGroup.TRANSF_ENTRADA,
      transferOut: vacationGroup.TRANSF_SAIDA,
      current: vacationGroup.ATUAL,
    });
    for (const code of PROVISION_ACCOUNTS) {
      const x = prov(r, code);
      expect([x.difference, x.competenceOpening, x.ledgerBalance], code).toEqual([0, x.group.opening, x.group.current]);
      expect(x.findings, code).toEqual([]);
      expect(x.situation, code).toBe('noDifference');
      expect(x.keys.every((k) => k.equal), code).toBe(true);
    }
    // Every parcel after the first is zero (the reversal with the marker is part of the provision of the month).
    expect(p.bridge.parcels.slice(1).every((x) => x.amount === 0)).toBe(true);
    expect(p.keys.map((k) => [k.branch, k.line])).toEqual([
      ['01', 'accrual'],
      ['01', 'vacationRelease'],
      ['02', 'accrual'],
      ['02', 'terminationRelease'],
    ]);
    // Step 5: the account is analyzed like a Padrão A account, the support side being ATUAL of the group (B3).
    const account = r.accounts.find((a) => a.account === VACATION_ACCOUNT)!;
    expect(account).toMatchObject({ status: 'analyzed', reason: null, situation: 'noDifference', difference: 0, integration: null, settlement: null });
    expect(account.expected).toEqual({ amount: p.group.current, verbas: [] });
    expect(account.ledgerBalance).toBe(p.ledgerBalance);
    expect(account.bridge!.parcels.map((x) => x.id)).toEqual(p.bridge.parcels.map((x) => x.id));
    expect(account.bridge!.closes).toBe(true);
  });

  it('transfers between branches: no finding, no entry, the balance of a branch is not compared', async () => {
    const r = await analyzed(fixture());
    const p = prov(r, VACATION_ACCOUNT);
    expect(p.group.transferIn).toBeGreaterThan(0);
    expect(p.group.transferIn).toBe(p.group.transferOut);
    expect(parcel(p, 'transfers')).toBe(0);
    expect(codes(p)).toEqual([]);
  });

  it('13th (no release by vacation): vacationRelease absent is accepted and its line is zero', async () => {
    const r = await analyzed(fixture());
    const p = prov(r, THIRTEENTH_ACCOUNT);
    expect(p.group.vacationRelease).toBe(0);
    expect(p.listLines.vacationRelease).toEqual([]);
    expect(p.keys.some((k) => k.line === 'vacationRelease')).toBe(false);
    expect(parcel(p, 'vacationRelease')).toBe(0);
    expect(p.narrative).not.toContain('férias gozadas');
  });

  it('the integration in pre-entry (9) with the opening in real (1) gives the same result as all in real', async () => {
    const f = fixture();
    const all = await analyzed(f);
    const split = await analyzed(f, { split: true });
    for (const code of PROVISION_ACCOUNTS) {
      const [a, b] = [prov(all, code), prov(split, code)];
      expect([b.difference, b.situation, b.findings, b.keys]).toEqual([a.difference, a.situation, a.findings, a.keys]);
      expect(b.bridge.parcels.map((x) => [x.id, x.amount])).toEqual(a.bridge.parcels.map((x) => [x.id, x.amount]));
    }
  });

  it('the text of the criterion (8.5)', async () => {
    const p = prov(await run(fixture()), VACATION_ACCOUNT);
    expect(p.narrative).toMatch(/^Fizemos a comparação do saldo da conta com o saldo atual da coluna TOTAL FERIAS do relatório de provisão de férias de 10\/2026 \(GPER070, total do grupo de empresas\), que é de R\$ /);
    expect(p.narrative).toContain('Os valores são iguais e não há diferença.');
    expect(p.narrative).toContain('a provisão do mês (R$ ');
    expect(p.narrative).toMatch(/corresponde às verbas P01 e P02 lançadas a crédito no razão \(R\$ [\d.]+,\d\d\), líquidas dos estornos "NEG" lançados a débito \(R\$ 10,00\)/);
    expect(p.narrative).toContain(', igual ao saldo inicial da competência no razão: ');
    expect(p.narrative).toContain('a baixa por férias gozadas (R$ ');
    expect(p.narrative).toMatch(/; e a baixa por rescisão \(R\$ [\d.]+,\d\d\) corresponde à verba P21\./);
    // Σ increases − Σ reversals = the provision of the month (no B1a).
    const amounts = /lançadas a crédito no razão \(R\$ ([\d.]+,\d\d)\), líquidas dos estornos "NEG" lançados a débito \(R\$ ([\d.]+,\d\d)\)/.exec(p.narrative)!;
    const cents = (t: string) => Number(t.replace(/\./g, '').replace(',', ''));
    expect(cents(amounts[1]!) - cents(amounts[2]!)).toBe(p.group.accrual);
    expect(p.narrative).toContain('se anulam no total do grupo e não geram lançamento contábil.');
  });
});

describe('Padrão B, the cases of 6.2', () => {
  it('B1a: the integration of a branch with another value in the provision of the month; the bridge has the parcel', async () => {
    const r = await analyzed(fixture(provisionCases.differentValue));
    const p = prov(r, VACATION_ACCOUNT);
    expect(codes(p)).toEqual(['B1a', 'B3']);
    const f = p.findings[0]!;
    expect([f.branch, f.line, f.severity]).toEqual(['02', 'accrual', 'error']);
    expect(parcel(p, 'accrual')).toBe(1000);
    expect(p.difference).toBe(-1000);
    expect(p.situation).toBe('integrationError');
    expect(p.narrative).toContain('não corresponde às verbas P01 e P02');
  });

  it('B1b: a verba of another account in the provision account', async () => {
    const p = prov(await analyzed(fixture(provisionCases.otherVerba)), VACATION_ACCOUNT);
    expect(codes(p)).toEqual(['B1b', 'B3']);
    expect(parcel(p, 'outside')).toBe(2500);
    expect(p.situation).toBe('differenceExplained');
  });

  it('B1c: a debit of a provision verba without the reversal marker', async () => {
    const p = prov(await analyzed(fixture(provisionCases.reversalWithoutMarker)), VACATION_ACCOUNT);
    expect(codes(p)).toEqual(['B1c']);
    expect(p.situation).toBe('noDifferenceCheckAlerts');
  });

  it('B1d: an integration line without a recognizable verba; the composition is not identified', async () => {
    const p = prov(await analyzed(fixture(provisionCases.withoutVerba)), VACATION_ACCOUNT);
    expect(codes(p)).toEqual(['B1d', 'B3']);
    expect(parcel(p, 'unidentified')).toBe(300);
    expect(p.situation).toBe('differenceToCheck');
  });

  it('B2: the opening balance of the competence other than ANTER; the bridge has the parcel', async () => {
    const p = prov(await analyzed(fixture(provisionCases.differentOpening)), VACATION_ACCOUNT);
    expect(codes(p)).toEqual(['B2', 'B3']);
    expect(parcel(p, 'opening')).toBe(5000);
    expect(parcel(p, 'movement:manual')).toBe(-2000);
    expect(p.difference).toBe(-3000);
    expect(p.situation).toBe('differenceExplained');
    expect(p.narrative).toContain('A diferença de R$ -30,00 é composta por: saldo inicial da competência menos o saldo anterior do relatório (R$ 50,00); demais movimentos da competência');
  });

  it('the other provision accounts are not touched by the change of one', async () => {
    const r = await analyzed(fixture(provisionCases.differentValue));
    for (const code of [VACATION_INSS_ACCOUNT, THIRTEENTH_ACCOUNT]) expect(prov(r, code).findings, code).toEqual([]);
  });
});

describe('suggested situation of Padrão B (7.6)', () => {
  const f = (code: 'B1a' | 'B1b' | 'B2' | 'B3', severity: 'error' | 'warning' = 'warning') => ({ code, severity, account: 'x', message: '' });
  it('follows the table', () => {
    expect(provisionSituation(0, [], false)).toBe('noDifference');
    expect(provisionSituation(0, [f('B1b')], false)).toBe('noDifferenceCheckAlerts');
    expect(provisionSituation(5, [f('B3')], false)).toBe('differenceExplained');
    expect(provisionSituation(5, [f('B3')], true)).toBe('differenceToCheck');
    expect(provisionSituation(5, [f('B1a', 'error'), f('B3')], false)).toBe('integrationError');
  });
});
