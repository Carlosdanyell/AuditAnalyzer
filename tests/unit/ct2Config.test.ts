import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../../src/config/schema';
import { CT2_CHART_FIELDS, CT2_FIELDS, CT2_TESTS, ct2DefaultConfig, readCt2Config } from '../../src/config/ct2IntegritySchema';
import { ct2ConfigV1, ct2ConfigV2, ct2ConfigV3, ct2ConfigV4, ct2ConfigV5 } from '../synthetic/ct2Fixtures';

/** Configuration of the CT2 integrity module (docs/REGRAS_CT2_INTEGRIDADE.md, sections 2-6). */
describe('CT2 integrity configuration', () => {
  it('has a valid default with the 26 columns of section 2, twelve of them mandatory', () => {
    const c = ct2DefaultConfig();
    expect(c.schemaVersion).toBe(6);
    expect(Object.keys(c.columns)).toEqual([...CT2_FIELDS]);
    expect(Object.entries(c.columns).filter(([, col]) => col.required).map(([f]) => f)).toEqual([
      'date', 'batch', 'subBatch', 'document', 'line', 'balanceType', 'currency', 'entryType', 'debitAccount', 'creditAccount', 'amount', 'history',
    ]);
    expect(c.columns.amount).toEqual({ title: 'Valor', aliases: ['CT2_VALOR'], required: true });
    expect(c.columns.amountCurrency1).toEqual({ title: 'Valor Moeda1', aliases: [], required: false });
    // Phase 14: the entities (cost center, accounting item, value class) of each side, optional, after the origin.
    expect(Object.keys(c.columns).slice(20)).toEqual(['costCenterDebit', 'costCenterCredit', 'itemDebit', 'itemCredit', 'valueClassDebit', 'valueClassCredit']);
    expect(Object.values(c.columns).slice(20)).toEqual([
      { title: 'C Custo Deb', aliases: ['CT2_CCD'], required: false },
      { title: 'C Custo Crd', aliases: ['CT2_CCC'], required: false },
      { title: 'Item Debito', aliases: ['CT2_ITEMD'], required: false },
      { title: 'Item Credito', aliases: ['CT2_ITEMC'], required: false },
      { title: 'Cl Vlr Deb', aliases: ['CT2_CLVLDB'], required: false },
      { title: 'Cl Vlr Cred', aliases: ['CT2_CLVLCR'], required: false },
    ]);
    expect(c.documentKey).toEqual(['date', 'batch', 'subBatch', 'document']);
    expect(c.codeWidths).toEqual({ batch: 6, subBatch: 3, document: 6, line: 3, balanceType: 1, currency: 2 });
    expect(c.reading.headerSearchRows).toBe(30);
    expect(c.entryTypes).toEqual({
      debitCredit: ['Partida Dobrada', '3'],
      debit: ['Debito', '1'],
      credit: ['Credito', '2'],
      historyContinuation: ['Cont.Hist', '4'],
    });
    expect(readCt2Config(c)).toEqual({ ok: true, config: c });
  });

  it('refuses another module configuration, unknown keys and a mandatory column made optional', () => {
    expect(readCt2Config(defaultConfig()).ok).toBe(false);
    expect(readCt2Config({ ...ct2DefaultConfig(), extra: 1 }).ok).toBe(false);
    const c = ct2DefaultConfig();
    c.columns.amount.required = false;
    const read = readCt2Config(c);
    expect(read.ok).toBe(false);
    expect(!read.ok && read.errors.map((e) => e.path)).toContain('columns.amount.required');
  });

  it('refuses a title or alias used by two columns', () => {
    const c = ct2DefaultConfig();
    // Titles are compared after trimming and collapsing inner spaces.
    c.columns.amountCurrency1.aliases = ['  Valor '];
    const read = readCt2Config(c);
    expect(read.ok).toBe(false);
    expect(!read.ok && read.errors[0]!.message).toMatch(/Valor/);
  });

  it('refuses a document key without date, batch, sub-batch and document, or with the segment', () => {
    for (const key of [['batch', 'subBatch', 'document'], ['date', 'batch', 'subBatch'], ['date', 'batch', 'subBatch', 'document', 'currency']]) {
      const read = readCt2Config({ ...ct2DefaultConfig(), documentKey: key });
      expect(read.ok, key.join('+')).toBe(false);
    }
  });

  it('accepts another field in the document key only when its column is mandatory', () => {
    const c = ct2DefaultConfig();
    c.documentKey = ['date', 'batch', 'subBatch', 'document', 'origin'];
    expect(readCt2Config(c).ok).toBe(false);
    c.columns.origin.required = true;
    expect(readCt2Config(c).ok).toBe(true);
  });

  it('never accepts an entity field in the document key, even as a mandatory column', () => {
    const c = ct2DefaultConfig();
    c.documentKey = ['date', 'batch', 'subBatch', 'document', 'costCenterDebit'];
    c.columns.costCenterDebit.required = true;
    const read = readCt2Config(c);
    expect(read.ok).toBe(false);
    expect(!read.ok && read.errors.map((e) => e.message)).toEqual(['Campos que não entram na chave do documento: costCenterDebit (seção 3).']);
  });

  it('refuses an entry type value mapped to two types', () => {
    const c = ct2DefaultConfig();
    c.entryTypes.debit = ['Debito', '3'];
    expect(readCt2Config(c).ok).toBe(false);
  });

  it('has the tests of section 6 with the default severities, all enabled', () => {
    const c = ct2DefaultConfig();
    expect(Object.keys(c.tests)).toEqual([...CT2_TESTS]);
    expect(CT2_TESTS).toHaveLength(29);
    const severity = Object.fromEntries(Object.entries(c.tests).map(([code, t]) => [code, t.severity]));
    expect(severity).toEqual({
      B1: 'error', B2: 'error', B3: 'error', B4: 'info', B5: 'warning',
      I1: 'error', I2: 'error', I3a: 'info', I3b: 'warning', I4a: 'info', I4b: 'info', I4c: 'warning', I5: 'warning',
      E1: 'error', E2: 'info', E3: 'info', E4: 'warning', E5: 'error', E6: 'info',
      C1: 'warning', C2: 'warning', C3: 'warning', C4: 'warning', C5: 'warning', C6: 'warning',
      P1: 'info', P2: 'info', P3: 'info', P4: 'info',
    });
    expect(Object.values(c.tests).every((t) => t.enabled)).toBe(true);
    expect(c.parameters).toEqual({ expectedBalanceType: '1', expectedCurrency: '01', localCurrency: '01', toleranceCents: 0, documentLineLimit: 1000 });
    expect(c.manualFlag).toEqual({ manual: ['1'], automatic: ['2'] });
  });

  it('keeps the profile and the B4 diagnostic as Info, and B4/B5 only with the tests they depend on', () => {
    const info = ct2DefaultConfig();
    (info.tests.B4 as { severity: string }).severity = 'warning';
    expect(readCt2Config(info).ok).toBe(false);
    const noB1 = ct2DefaultConfig();
    noB1.tests.B1.enabled = false;
    const read = readCt2Config(noB1);
    expect(!read.ok && read.errors.map((e) => e.path)).toEqual(['tests.B4.enabled']);
    noB1.tests.B4.enabled = false;
    expect(!readCt2Config(noB1).ok && (readCt2Config(noB1) as { errors: { path: string }[] }).errors.map((e) => e.path)).toEqual(['tests.B5.enabled']);
    noB1.tests.B5.enabled = false;
    expect(readCt2Config(noB1).ok).toBe(true);
    const e2 = ct2DefaultConfig();
    e2.tests.E2.severity = 'warning';
    expect(readCt2Config(e2).ok).toBe(true);
  });

  it('refuses invalid parameters and a code that is both manual and automatic', () => {
    for (const change of [
      (c: ReturnType<typeof ct2DefaultConfig>) => (c.parameters.toleranceCents = -1),
      (c: ReturnType<typeof ct2DefaultConfig>) => (c.parameters.toleranceCents = 0.5),
      (c: ReturnType<typeof ct2DefaultConfig>) => (c.parameters.documentLineLimit = 0),
      (c: ReturnType<typeof ct2DefaultConfig>) => (c.parameters.localCurrency = ' '),
      (c: ReturnType<typeof ct2DefaultConfig>) => (c.manualFlag.automatic = ['1']),
    ]) {
      const c = ct2DefaultConfig();
      change(c);
      expect(readCt2Config(c).ok, String(change)).toBe(false);
    }
  });

  it('keeps the severity of the five tests of I3 and I4 editable', () => {
    const c = ct2DefaultConfig();
    for (const code of ['I3a', 'I3b', 'I4a', 'I4b', 'I4c'] as const) c.tests[code].severity = 'error';
    expect(readCt2Config(c).ok).toBe(true);
  });

  it('migrates version 1 to version 4 with the default columns, tests, parameters and chart', () => {
    const read = readCt2Config(ct2ConfigV1());
    expect(read).toEqual({ ok: true, config: ct2DefaultConfig(), migratedFrom: 1 });
    const { tests, parameters, manualFlag, ...v1 } = ct2DefaultConfig();
    expect([tests, parameters, manualFlag].every(Boolean)).toBe(true);
    expect(readCt2Config({ ...v1, schemaVersion: 5 }).ok).toBe(false);
  });

  it('has the chart of accounts of version 4: the CT1 titles and aliases, yes and no values', () => {
    const { chart } = ct2DefaultConfig();
    expect(Object.keys(chart.columns)).toEqual([...CT2_CHART_FIELDS]);
    expect(chart.columns).toEqual({
      account: { title: 'Conta', aliases: ['CT1_CONTA'] },
      costCenterAccepted: { title: 'Aceita C. Custo', aliases: ['CT1_ACCUST'] },
      costCenterRequired: { title: 'C. Custo Obrig.', aliases: ['CT1_CCOBRG'] },
      itemAccepted: { title: 'Aceita Item', aliases: ['CT1_ACITEM'] },
      itemRequired: { title: 'Item Obrig.', aliases: ['CT1_ITOBRG'] },
      valueClassAccepted: { title: 'Aceita Cl. Valor', aliases: ['CT1_ACCLVL'] },
    });
    expect([chart.yes, chart.no]).toEqual([['Sim', '1'], ['Não', '2']]);
    // The C tests come after E6, before the profile.
    expect(CT2_TESTS.slice(18, 26)).toEqual(['E6', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'P1']);
  });

  it('refuses a chart title used by two columns and a value that is both yes and no', () => {
    const title = ct2DefaultConfig();
    title.chart.columns.itemRequired.aliases = [' C. Custo  Obrig. '];
    const read = readCt2Config(title);
    expect(!read.ok && read.errors).toEqual([{ path: 'chart.columns.itemRequired', message: 'O título "C. Custo Obrig." é usado por mais de uma coluna do plano de contas (costCenterRequired e itemRequired).' }]);
    // Values compared after trim and without case.
    const both = ct2DefaultConfig();
    both.chart.no = ['Não', ' sim '];
    const read2 = readCt2Config(both);
    expect(!read2.ok && read2.errors).toEqual([{ path: 'chart.no', message: 'Valor do plano de contas em Sim e em Não ao mesmo tempo: sim.' }]);
    const empty = ct2DefaultConfig();
    empty.chart.yes = [];
    expect(readCt2Config(empty).ok).toBe(false);
    // A chart title may repeat one of the extraction: they are different files.
    const shared = ct2DefaultConfig();
    shared.chart.columns.account.aliases = ['Cta Debito'];
    expect(readCt2Config(shared).ok).toBe(true);
  });

  it('migrates versions 4 and 5 to version 6: C6 (account not in the chart) on, as Alerta, right after C5 (01/12/2026)', () => {
    for (const [from, input] of [
      [5, ct2ConfigV5()],
      [4, ct2ConfigV4()],
    ] as const) {
      expect('C6' in (input.tests as object)).toBe(false);
      const read = readCt2Config(input);
      expect(read.ok && read.migratedFrom, String(from)).toBe(from);
      if (!read.ok) return;
      // Version 4 also takes E3 from Alerta to Info (version 5): the result is the default.
      expect(read.config, String(from)).toEqual(ct2DefaultConfig());
      expect(Object.keys(read.config.tests), String(from)).toEqual([...CT2_TESTS]);
    }
    // A choice of the user in version 5 is kept; C6 takes the default.
    const off = ct2ConfigV5();
    (off.tests as Record<string, { enabled: boolean }>).C1!.enabled = false;
    const read = readCt2Config(off);
    expect(read.ok && [read.config.tests.C1, read.config.tests.C6]).toEqual([
      { enabled: false, severity: 'warning' },
      { enabled: true, severity: 'warning' },
    ]);
  });

  it('migrates version 3 to version 4: the C tests and the chart from the defaults, everything else kept', () => {
    const v3 = ct2ConfigV3();
    const tests = v3.tests as Record<string, { enabled: boolean; severity: string }>;
    tests.I5 = { enabled: false, severity: 'error' };
    (v3.parameters as { documentLineLimit: number }).documentLineLimit = 999;
    expect('chart' in v3 || 'C1' in tests).toBe(false);
    const read = readCt2Config(v3);
    expect(read.ok && read.migratedFrom).toBe(3);
    if (!read.ok) return;
    const expected = ct2DefaultConfig();
    expected.tests.I5 = { enabled: false, severity: 'error' };
    expected.parameters.documentLineLimit = 999;
    expect(read.config).toEqual(expected);
    expect(Object.keys(read.config.tests)).toEqual([...CT2_TESTS]);
    // A version 3 that already has a C code is not a version 3: the schema reports it.
    const odd = ct2ConfigV3();
    (odd.tests as Record<string, unknown>).C1 = { enabled: true, severity: 'error' };
    expect(readCt2Config(odd).ok).toBe(false);
  });

  it('migrates version 2 to version 3: the new columns from the defaults, I3 and I4 split keeping only "enabled"', () => {
    const v2 = ct2ConfigV2();
    const tests = v2.tests as Record<string, { enabled: boolean; severity: string }>;
    tests.I3 = { enabled: false, severity: 'error' };
    tests.I4 = { enabled: true, severity: 'error' };
    tests.I5 = { enabled: false, severity: 'error' };
    (v2.parameters as { toleranceCents: number }).toleranceCents = 5;
    const read = readCt2Config(v2);
    expect(read.ok && read.migratedFrom).toBe(2);
    if (!read.ok) return;
    const expected = ct2DefaultConfig();
    expected.tests.I3a.enabled = false;
    expected.tests.I3b.enabled = false;
    expected.tests.I5 = { enabled: false, severity: 'error' };
    expected.parameters.toleranceCents = 5;
    expect(read.config).toEqual(expected);
    // The severities of the five come from the defaults, never from the old I3/I4.
    expect([read.config.tests.I4a, read.config.tests.I4b, read.config.tests.I4c].map((t) => t.severity)).toEqual(['info', 'info', 'warning']);
    expect(Object.keys(read.config.tests)).toEqual([...CT2_TESTS]);
    expect(Object.keys(read.config.columns)).toEqual([...CT2_FIELDS]);
  });

  it('refuses a version 2 configuration without I3 or with the new codes', () => {
    const missing = ct2ConfigV2();
    delete (missing.tests as Record<string, unknown>).I3;
    expect(readCt2Config(missing).ok).toBe(false);
    const mixed = ct2ConfigV2();
    (mixed.tests as Record<string, unknown>).I3a = { enabled: true, severity: 'info' };
    expect(readCt2Config(mixed).ok).toBe(false);
  });
});
