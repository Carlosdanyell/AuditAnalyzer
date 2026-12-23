import { describe, expect, it } from 'vitest';
import { parseDate } from '../../src/shared/dates';
import { readPdfLines } from '../../src/worker/modules/reconciliation/formats/pdf';
import { readProvisionPdf, readProvisionSpool } from '../../src/worker/modules/reconciliation/provisionSource';
import {
  PROVISION_ROWS,
  effectiveSection,
  parseValuesLine,
  provisionLineType,
  provisionRowOf,
  readProvision,
  rowValues,
  type ProvisionKind,
  type ProvisionReport,
} from '../../src/worker/modules/reconciliation/reports/provision';
import { columnIdentities, provisionChecks } from '../../src/worker/modules/reconciliation/reports/provisionChecks';
import { provisionDivergence } from '../../src/worker/modules/reconciliation/ingest';
import { spoolPdf } from '../synthetic/pdfFixture';
import {
  SYNTHETIC_PROVISION_END,
  THIRTEENTH_COLUMNS,
  VACATION_COLUMNS,
  provisionFixtureDescription,
  provisionSpool,
  type FxSectionValues,
  type ProvisionDefect,
  type ProvisionFixture,
} from '../synthetic/provisionFixture';

/**
 * Reader S-3/S-4 of the Conciliador, GPER070 and GPER090 (docs/REGRAS_CONCILIADOR.md, sections 8.1 and 8.2; Phase 16,
 * step 2), over the synthetic spool of tests/synthetic/provisionFixture.ts. Invented data only.
 */
const configOf = (kind: ProvisionKind) => ({ kind, columns: kind === 'vacation' ? VACATION_COLUMNS : THIRTEENTH_COLUMNS, endMarker: SYNTHETIC_PROVISION_END });
const blob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);
const failing = (checks: { id: string; passed: boolean }[]) => checks.filter((c) => !c.passed).map((c) => c.id);
const LAST_DAY = parseDate('31/10/2026');

/** A section of the report as the fixture writes it (every row, 8 columns). */
function asFixture(section: ReturnType<typeof effectiveSection>['section']): FxSectionValues {
  const out: FxSectionValues = {};
  for (const row of PROVISION_ROWS) if (section?.rows[row]) out[row] = [...rowValues(section, row)];
  return out;
}
const nonZero = (s: FxSectionValues) => Object.fromEntries(Object.entries(s).filter(([, v]) => v.some((x) => x !== 0)));

function expectTotals(report: ProvisionReport, fixture: ProvisionFixture) {
  expect(nonZero(asFixture(effectiveSection(report.group!).section))).toEqual(nonZero(fixture.totals.groupEffective));
  for (const [code, expected] of fixture.totals.branchEffective) {
    const total = report.branchTotals.find((t) => t.branch === code)!;
    expect(nonZero(asFixture(effectiveSection(total).section))).toEqual(nonZero(expected));
  }
}

describe('line types and values (8.1)', () => {
  it('classifies each type by the first rule that matches', () => {
    const cases: [string, string][] = [
      ['*SIGA /GPER070/v.12  Provisao', 'header'],
      ['-'.repeat(40), 'header'],
      ['#'.repeat(20), 'header'],
      ['Data Base: 31/10/2026', 'dataBase'],
      // Error 1 of the prototype: a registration of 4 digits followed by several spaces.
      ['FILIAL: 01 CCTO: 9101      MAT: 2694     NOME: FULANO DE TAL   DT.BASE FER: 01/03/2026 SALARIO: 3000,00', 'employee'],
      ['FILIAL: 01 CCTO: 9101 MAT: 123456 NOME: FULANO SALARIO: 3000,00', 'employee'],
      ['CONGELADO     DATA ADMISSAO: 01/03/2020   DATA DEMISSAO: /  /', 'employeeData'],
      ['FILIAL: 01 - FILIAL UM', 'branchTotal'],
      ['Grupo de Empresas : GRUPO X', 'groupTotal'],
      ['VENCIDAS        VALOR    ADICIONAIS', 'section'],
      ['A VENCER        VALOR', 'section'],
      ['      VALOR    ADICIONAIS    1o PARCELA     TOTAL 13o', 'titles'],
      ['Saldo Anter  D.Fer 30.0   1,00 2,00 3,00 4,00 5,00 6,00 7,00 8,00', 'values'],
      [`${SYNTHETIC_PROVISION_END} - EMISSAO`, 'end'],
      ['   ', 'blank'],
      ['Saldo Anter 1,00 2,00', 'unknown'],
    ];
    for (const [line, type] of cases) expect(provisionLineType(line, SYNTHETIC_PROVISION_END), line).toBe(type);
  });

  it('reads the 8 numbers of the end of the line, never by position (error 3), and the label before them', () => {
    const v = parseValuesLine('Saldo Anter  D.Fer 30.0     -1200,50   0,00 1,00 2,00 3,00 4,00 5,00 6,00');
    expect(v).toEqual({ label: 'Saldo Anter  D.Fer 30.0', values: [-120050, 0, 100, 200, 300, 400, 500, 600] });
    // Days ("30.0") and months are not values; 9 numbers or 7 are not a values line.
    expect(parseValuesLine('X 1,00 1,00 1,00 1,00 1,00 1,00 1,00 1,00 1,00')).toEqual({ count: 9 });
    expect(parseValuesLine('Saldo 30.0 1,00 1,00 1,00 1,00 1,00 1,00 1,00')).toEqual({ count: 7 });
  });

  it('says the row by the label, in the order of 8.1; "Rescis" alone is the termination release (error 4)', () => {
    expect(provisionRowOf('Prov. No Mes-Baixa')).toBe('info');
    expect(provisionRowOf('Saldo Anter  D.Fer 30.0')).toBe('ANTER');
    expect(provisionRowOf('Prov. No Mes Faltas 0.0')).toBe('NO_MES');
    expect(provisionRowOf('Saldo Atual')).toBe('ATUAL');
    expect(provisionRowOf('Valor Baixa Ferias')).toBe('BX_FERIAS');
    expect(provisionRowOf('Rescis')).toBe('BX_RESCIS');
    expect(provisionRowOf('Transf. Entr.')).toBe('TRANSF_ENTRADA');
    expect(provisionRowOf('Transf. Saida')).toBe('TRANSF_SAIDA');
    expect(provisionRowOf('Outra coisa')).toBeNull();
  });

  it('P-1: the identities of the columns; the 13th says when only the sign of the 1st installment would explain it', () => {
    expect(columnIdentities('vacation', [100, 10, 33, 143, 20, 8, 28, 171]).broken).toEqual([]);
    expect(columnIdentities('thirteenth', [100, 10, 5, 105, 20, 8, 28, 133]).broken).toEqual([]);
    const sign = columnIdentities('thirteenth', [100, 10, 5, 115, 20, 8, 28, 143]);
    expect(sign.broken).toHaveLength(1);
    expect(sign.onlyFirstInstallment).toBe(true);
  });
});

describe.each(['vacation', 'thirteenth'] as const)('%s report, analytic (default synthetic description)', (kind) => {
  const fixture = provisionSpool(provisionFixtureDescription(kind));
  const report = readProvision(fixture.lines, configOf(kind));

  it('reads every employee and total with every invariant passing', () => {
    expect(report.issues).toEqual([]);
    expect(failing(provisionChecks(report, { competenceLast: LAST_DAY }))).toEqual([]);
    expect(report.employees).toHaveLength(fixture.totals.employees);
    expect(report.branchTotals.map((t) => t.branch)).toEqual(['01', '02']);
    expect(report.dataBase).toBe('31/10/2026');
    expect(report.titlesMatched).toBe(true);
    expect(report.endLine).not.toBeNull();
    expect(report.afterEnd).toBeGreaterThan(0);
  });

  it('gives the totals the fixture computed on its own path (branch and group, effective)', () => {
    expectTotals(report, fixture);
  });

  it('keeps the block through the page break, registrations of 4 and 5 digits, markers and the dismissal', () => {
    const registrations = report.employees.map((e) => e.registration);
    expect(registrations).toContain('2694');
    expect(registrations).toContain('12345');
    const frozen = report.employees.find((e) => e.marker === 'CONGELADO')!;
    expect(effectiveSection(frozen).section).toBeNull();
    expect(report.employees.filter((e) => e.marker === 'TRANSFERENCIA')).toHaveLength(2);
    expect(report.employees.find((e) => e.registration === '9876')!.dismissal).toBe('20/10/2026');
    // Every employee row of the fixture is in the block of its employee (none fell into the previous block, error 1).
    const first = report.employees.find((e) => e.registration === '2694')!;
    expect(first.sections.map((s) => s.name)).toEqual(kind === 'vacation' ? ['VENCIDAS', 'A VENCER', 'TOTAL'] : ['TOTAL']);
  });

  it('reads the line with columns moved 2 positions (error 3)', () => {
    const moved = fixture.lines.findIndex((l) => /^Prov\. No Mes\S* .{17}\s{2}/.test(l) && l.length > 24 + 8 * 14);
    expect(moved).toBeGreaterThanOrEqual(0);
    const all = [...report.employees, ...report.branchTotals].flatMap((b) => b.sections.flatMap((s) => Object.values(s.rows).map((r) => r.line)));
    expect(all).toContain(moved + 1);
  });

  it('the synthetic report (totals only): same reader, P-4 does not apply', () => {
    const synthetic = provisionSpool(provisionFixtureDescription(kind), { synthetic: true });
    const r = readProvision(synthetic.lines, configOf(kind));
    expect(r.employees).toEqual([]);
    const checks = provisionChecks(r, { competenceLast: LAST_DAY });
    expect(failing(checks)).toEqual([]);
    expect(checks.find((c) => c.id === 'P-4')!.message).toContain('Não se aplica');
    expectTotals(r, synthetic);
  });
});

describe('defects of 8.2: the check fails and cites the line', () => {
  const cases: [ProvisionKind, ProvisionDefect][] = [
    ['vacation', 'P-1'],
    ['thirteenth', 'P-1'],
    ['vacation', 'P-2'],
    ['vacation', 'P-3'],
    ['vacation', 'P-4'],
    ['thirteenth', 'P-4'],
    ['vacation', 'P-5'],
    ['vacation', 'P-7'],
    ['thirteenth', 'P-7'],
    ['vacation', 'P-8'],
  ];
  it.each(cases)('%s %s', (kind, defect) => {
    const fixture = provisionSpool(provisionFixtureDescription(kind), { defect });
    const checks = provisionChecks(readProvision(fixture.lines, configOf(kind)), { competenceLast: LAST_DAY });
    const check = checks.find((c) => c.id === defect)!;
    expect(check.passed).toBe(false);
    expect(check.severity).toBe('error');
    expect(fixture.defectLine).toBeDefined();
    expect(check.message).toContain(`linha ${fixture.defectLine}`);
  });

  it('P-6: a Data Base other than the last day of the competence, and two of them', () => {
    const fixture = provisionSpool(provisionFixtureDescription('vacation'));
    const report = readProvision(fixture.lines, configOf('vacation'));
    expect(failing(provisionChecks(report, { competenceLast: parseDate('30/09/2026') }))).toEqual(['P-6']);
    const lines = fixture.lines.map((l, i) => (i > 40 && l.startsWith('Data Base:') ? 'Data Base: 30/11/2026' : l));
    expect(failing(provisionChecks(readProvision(lines, configOf('vacation'))))).toEqual(['P-6']);
  });

  it('P-3: two sections without TOTAL (not observed) fail', () => {
    const d = provisionFixtureDescription('vacation');
    const employee = d.employees.find((e) => e.registration === '2694')!;
    const fixture = provisionSpool(d);
    // Drop the TOTAL section of that employee: the lines from its title to the next header.
    const start = fixture.lines.findIndex((l) => l.includes(`MAT: ${employee.registration} `));
    const total = fixture.lines.findIndex((l, i) => i > start && l.startsWith('TOTAL '));
    const next = fixture.lines.findIndex((l, i) => i > total && l.startsWith('FILIAL:'));
    const lines = fixture.lines.filter((_, i) => i < total || i >= next || !(fixture.lines[i]!.startsWith('TOTAL ') || /\d,\d\d$/.test(fixture.lines[i]!)));
    const checks = provisionChecks(readProvision(lines, configOf('vacation')), { competenceLast: LAST_DAY });
    expect(checks.find((c) => c.id === 'P-3')!.message).toContain('sem a seção TOTAL');
  });

  it('P-8: a repeated row in a section, a values line before a section, other titles, no end line', () => {
    const fixture = provisionSpool(provisionFixtureDescription('vacation'));
    const anter = fixture.lines.findIndex((l) => l.startsWith('Saldo Anter'));
    const repeated = [...fixture.lines.slice(0, anter + 1), fixture.lines[anter]!, ...fixture.lines.slice(anter + 1)];
    expect(provisionChecks(readProvision(repeated, configOf('vacation'))).find((c) => c.id === 'P-8')!.message).toContain('repetida');

    const section = fixture.lines.findIndex((l) => l.startsWith('VENCIDAS'));
    const noSection = fixture.lines.filter((_, i) => i !== section);
    expect(provisionChecks(readProvision(noSection, configOf('vacation'))).find((c) => c.id === 'P-8')!.message).toContain('antes de uma seção');

    const other = readProvision(fixture.lines, { ...configOf('vacation'), columns: [...VACATION_COLUMNS.slice(0, 7), 'OUTRO TITULO'] });
    expect(provisionChecks(other).find((c) => c.id === 'P-8')!.message).toContain('títulos das colunas');

    const noEnd = readProvision(fixture.lines, { ...configOf('vacation'), endMarker: 'OUTRO FIM' });
    expect(provisionChecks(noEnd).find((c) => c.id === 'P-8')!.message).toContain('fim do relatório');
  });
});

describe('the end line framed as in the real reports (validation of 23/12/2026)', () => {
  it.each(['vacation', 'thirteenth'] as const)('%s: found in the spool (before the header rule) and in the PDF (proportional text of the last page)', async (kind) => {
    const fixture = provisionSpool(provisionFixtureDescription(kind), { framedEnd: true });
    const last = fixture.lines.length;
    expect(provisionLineType(fixture.lines[last - 2]!, SYNTHETIC_PROVISION_END)).toBe('end');
    // The frame and the leading spaces are left out of both sides: "*TEXTO" in the profile finds the same line.
    expect(provisionLineType(fixture.lines[last - 2]!, `*${SYNTHETIC_PROVISION_END}`)).toBe('end');
    expect(provisionLineType(`   ${SYNTHETIC_PROVISION_END}`, `*${SYNTHETIC_PROVISION_END}`)).toBe('end');
    const txt = await readProvisionSpool(blob(fixture.bytes), configOf(kind), { competenceLast: LAST_DAY });
    expect(failing(txt.checks)).toEqual([]);
    expect(txt.report.endLine).toBe(last - 1);
    const pdf = await readProvisionPdf(blob(spoolPdf(fixture.bytes, { spread: 1 })), configOf(kind), { competenceLast: LAST_DAY });
    expect(failing(pdf.checks)).toEqual([]);
    expect(pdf.report.endLine).not.toBeNull();
    expect(pdf.report.afterEnd).toBe(0);
    expect(provisionDivergence(txt.report, pdf.report)).toBeNull();
  });
});

describe('the same report in TXT and in PDF (3.3)', () => {
  it.each(['vacation', 'thirteenth'] as const)('%s: the PDF gives the same reading as the spool, spread or not', async (kind) => {
    const fixture = provisionSpool(provisionFixtureDescription(kind));
    const txt = await readProvisionSpool(blob(fixture.bytes), configOf(kind), { competenceLast: LAST_DAY });
    expect(failing(txt.checks)).toEqual([]);
    for (const spread of [0, 1]) {
      const pdf = await readProvisionPdf(blob(spoolPdf(fixture.bytes, { spread })), configOf(kind), { competenceLast: LAST_DAY });
      expect(failing(pdf.checks)).toEqual([]);
      expect(pdf.reading.format).toBe('pdf');
      const strip = (r: ProvisionReport) => ({
        employees: r.employees.map((e) => ({ ...e, line: 0, lastLine: 0, sections: e.sections.map((s) => ({ name: s.name, rows: Object.fromEntries(Object.entries(s.rows).map(([k, v]) => [k, v.values])) })) })),
        group: effectiveSection(r.group!).section!.rows.ATUAL!.values,
        dataBase: r.dataBase,
      });
      expect(strip(pdf.report)).toEqual(strip(txt.report));
    }
  });

  it('the PDF lines are the body of the spool (no separation lines)', async () => {
    const fixture = provisionSpool(provisionFixtureDescription('vacation'));
    const lines: string[] = [];
    await readPdfLines(blob(spoolPdf(fixture.bytes)), { line: (l) => void lines.push(l) });
    expect(lines.some((l) => l.startsWith('FILIAL: 01 CCTO:'))).toBe(true);
    expect(lines.some((l) => /^-{10}/.test(l))).toBe(false);
  });

  it('the reconciliation of the reading: analytic, markers, dismissed in the month, branches, end', async () => {
    const fixture = provisionSpool(provisionFixtureDescription('vacation'));
    const { reading } = await readProvisionSpool(blob(fixture.bytes), configOf('vacation'));
    expect(reading).toMatchObject({
      report: 'GPER070',
      format: 'text',
      encoding: 'utf-8',
      analytic: true,
      dataBase: '31/10/2026',
      employeeBlocks: fixture.totals.employees,
      employees: fixture.totals.employees - 1,
      withoutValues: fixture.totals.frozen,
      markers: { CONGELADO: fixture.totals.frozen, TRANSFERENCIA: fixture.totals.transferred },
      dismissedInMonth: fixture.totals.dismissedInMonth,
      branches: ['01', '02'],
    });
    expect(reading.afterEnd).toBe(2);
  });
});
