/**
 * Synthetic provision reports and ledger coherent with each other (docs/FASE_16_CONCILIADOR_PROVISOES_PDF.md, sections
 * 6.1 and 6.2): the payroll and ledger of Padrão A (tests/synthetic/payrollLedgerFixture.ts) plus, for every Padrão B
 * account of the profile, the ledger derived from the GPER070/GPER090 of tests/synthetic/provisionFixture.ts: the opening
 * balance = ANTER of the group; in the competence, per branch, the provision of the month credited (branch 01 in two
 * cost centers, plus a credit and its reversal with the marker), the vacation release and the termination release
 * debited. Transfers between branches have no entry. No difference in any account; `provisionCases` changes the base.
 * Invented codes and values only.
 */
import type { PayrollProfileFile } from '../../src/config/reconciliationSchema';
import type { FixtureAccount, FixtureEntry } from './ledgerFixture';
import { INTEGRATION_BATCH, MANUAL_BATCH, engineFixture, key, sided, sortEntries, type EngineFixture } from './payrollLedgerFixture';
import { columnsOf, provisionFixtureDescription, provisionSpool, type FxSectionValues, type ProvisionFixture } from './provisionFixture';
import { provisionProfileFile } from './reconciliationProfile';

export const VACATION_ACCOUNT = '9.9.1.0.30.01';
export const VACATION_INSS_ACCOUNT = '9.9.1.0.30.02';
export const THIRTEENTH_ACCOUNT = '9.9.1.0.31.01';
export const REVERSAL_MARKER = ' NEG ';

export interface ProvisionEngineFixture extends EngineFixture {
  vacation: ProvisionFixture;
  thirteenth: ProvisionFixture;
}

type ProvisionAccount = Extract<PayrollProfileFile['accounts'][number], { mode: 'provision' }>;

/** The profile with three Padrão B accounts: vacation (TOTAL FERIAS and I.N.S.S.) and 13th (TOTAL 13o). */
export function provisionEngineProfile(): PayrollProfileFile {
  const base = provisionProfileFile();
  const extra: ProvisionAccount[] = [
    {
      account: VACATION_INSS_ACCOUNT,
      name: 'INSS sobre provisão de férias (sintética)',
      naturalSide: 'C',
      tickMark: '#05',
      mode: 'provision',
      report: 'vacation',
      column: 'I.N.S.S.',
      verbas: { accrual: ['P03'], vacationRelease: ['P13'], terminationRelease: ['P23'] },
    },
    {
      account: THIRTEENTH_ACCOUNT,
      name: 'Provisão de 13º salário (sintética)',
      naturalSide: 'C',
      tickMark: '#06',
      mode: 'provision',
      report: 'thirteenth',
      column: 'TOTAL 13o',
      verbas: { accrual: ['Q01'], terminationRelease: ['Q21'] },
    },
  ];
  return { ...base, accounts: [...base.accounts, ...extra] };
}

const effectiveOf = (f: ProvisionFixture, branch: string | null): FxSectionValues => (branch === null ? f.totals.groupEffective : f.totals.branchEffective.get(branch)!);

/** The ledger of a provision account from its report. */
function provisionLedger(account: ProvisionAccount, f: ProvisionFixture, document: number): FixtureAccount {
  const columns = f.description.kind === 'vacation' ? ['VALOR', 'ADICIONAIS', '1/3 CONSTIT.', 'TOTAL FERIAS', 'I.N.S.S.', 'F.G.T.S', 'TOT.ENCARGOS', 'TOTAL GERAL'] : ['VALOR', 'ADICIONAIS', '1o PARCELA', 'TOTAL 13o', 'I.N.S.S.', 'F.G.T.S', 'TOT.ENCARGOS', 'TOTAL GERAL'];
  const c = columns.indexOf(account.column);
  const value = (s: FxSectionValues, row: keyof FxSectionValues) => s[row]?.[c] ?? 0;
  const entries: FixtureEntry[] = [];
  let line = 0;
  const push = (branch: string, history: string, natural: number, costCenter?: string) =>
    entries.push({ date: '31/10/2026', key: key(INTEGRATION_BATCH, document, ++line), history, ledgerBranch: branch, ...(costCenter && { costCenter }), ...sided(account.naturalSide, natural) });
  const [accrual, accrual2] = [account.verbas.accrual[0]!, account.verbas.accrual[1] ?? account.verbas.accrual[0]!];
  for (const branch of [...f.totals.branchEffective.keys()].sort()) {
    const s = effectiveOf(f, branch);
    const month = value(s, 'NO_MES');
    if (branch === '01') {
      // Two cost centers, a second verba of the list and a credit reversed with the marker.
      const part = Math.trunc(month / 3);
      push(branch, `${accrual} PROVISAO 10/2026`, part, '9101');
      push(branch, `${accrual2} PROVISAO 10/2026`, month - part + 1000, '9102');
      push(branch, `${accrual2}${REVERSAL_MARKER}PROVISAO 10/2026`, -1000, '9102');
    } else if (month !== 0) {
      push(branch, month < 0 ? `${accrual}${REVERSAL_MARKER}PROVISAO 10/2026` : `${accrual} PROVISAO 10/2026`, month);
    }
    const vacation = value(s, 'BX_FERIAS');
    if (vacation !== 0) push(branch, `${account.verbas.vacationRelease![0]} BAIXA FERIAS 10/2026`, -vacation);
    const termination = value(s, 'BX_RESCIS');
    if (termination !== 0) push(branch, `${account.verbas.terminationRelease[0]} BAIXA RESCISAO 10/2026`, -termination);
  }
  const opening = value(effectiveOf(f, null), 'ANTER');
  return {
    code: account.account,
    description: account.name.toUpperCase(),
    group: { code: '9.9.1.0.3', description: 'PROVISOES SINTETICAS' },
    opening: account.naturalSide === 'C' ? opening : -opening,
    entries,
  };
}

/** The base: Padrão A as in engineFixture, the three provision accounts without difference. */
export function provisionEngineFixture(): ProvisionEngineFixture {
  const base = engineFixture();
  const profile = provisionEngineProfile();
  const vacation = provisionSpool(provisionFixtureDescription('vacation'));
  const thirteenth = provisionSpool(provisionFixtureDescription('thirteenth'));
  const accounts = profile.accounts.filter((a): a is ProvisionAccount => a.mode === 'provision');
  accounts.forEach((a, i) => base.ledger.accounts.push(provisionLedger(a, a.report === 'vacation' ? vacation : thirteenth, 20 + i)));
  sortEntries(base.ledger);
  return { ...base, profile, vacation, thirteenth };
}

export function provisionAccountOf(f: ProvisionEngineFixture, code: string): FixtureAccount {
  return f.ledger.accounts.find((a) => a.code === code)!;
}

/** The cases of the table of 6.2 for Padrão B (each a change of the base). */
export const provisionCases = {
  /** B1a: the provision of the month of branch 02 integrated with 10,00 more. */
  differentValue(f: ProvisionEngineFixture): void {
    const e = provisionAccountOf(f, VACATION_ACCOUNT).entries.find((x) => x.ledgerBranch === '02' && x.history.startsWith('P01 PROVISAO'))!;
    e.credit = (e.credit ?? 0) + 1000;
  },
  /** B1b: a verba of another account (A10) integrated in the provision account. */
  otherVerba(f: ProvisionEngineFixture): void {
    provisionAccountOf(f, VACATION_ACCOUNT).entries.push({ date: '31/10/2026', key: key(INTEGRATION_BATCH, 40, 1), history: 'A10 SALARIO 10/2026', ledgerBranch: '01', credit: 2500 });
  },
  /** B1c: the reversal of branch 01 without the marker. */
  reversalWithoutMarker(f: ProvisionEngineFixture): void {
    const e = provisionAccountOf(f, VACATION_ACCOUNT).entries.find((x) => x.history.includes(REVERSAL_MARKER) && x.ledgerBranch === '01')!;
    e.history = e.history.replace(REVERSAL_MARKER, ' ESTORNO ');
  },
  /** B1d: an integration line without a recognizable verba. */
  withoutVerba(f: ProvisionEngineFixture): void {
    provisionAccountOf(f, VACATION_ACCOUNT).entries.push({ date: '31/10/2026', key: key(INTEGRATION_BATCH, 41, 1), history: 'INTEGRACAO SEM VERBA', ledgerBranch: '02', credit: 300 });
  },
  /** B2: the opening balance of the ledger 50,00 above ANTER (and a manual entry in the competence). */
  differentOpening(f: ProvisionEngineFixture): void {
    const a = provisionAccountOf(f, VACATION_ACCOUNT);
    a.opening += 5000;
    a.entries.push({ date: '15/10/2026', key: key(MANUAL_BATCH, 1, 1), history: 'AJUSTE MANUAL', ledgerBranch: '01', debit: 2000 });
    sortEntries(f.ledger);
  },
} satisfies Record<string, (f: ProvisionEngineFixture) => void>;

/** The group values of a column (for the expectations of the tests). */
export function groupColumn(f: ProvisionFixture, column: number): Record<string, number> {
  return Object.fromEntries(Object.entries(f.totals.groupEffective).map(([row, v]) => [row, v[column]!]));
}

export { columnsOf };
