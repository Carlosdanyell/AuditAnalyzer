/**
 * Screens of the CT2 after the analysis (Phase 14, section 4): the common filter, the geometry of the Painel charts, the
 * list of tests of the Análise, the side panel of a document and the rail. Pure helpers and static markup, synthetic data.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { cfgr700Module } from '../../src/modules/cfgr700/module';
import { ct2IntegrityModule } from '../../src/modules/ct2Integrity/module';
import type { AvailableModule } from '../../src/modules/types';
import { railViews } from '../../src/app/rail';
import { Ct2DocumentDetailView, currency1Differs, documentSearchKey, documentTitle } from '../../src/app/modules/ct2Integrity/Ct2DocumentPanel';
import { DEBIT_UNAVAILABLE, dayColumns, manualShare, routineBars, valueSegment } from '../../src/app/modules/ct2Integrity/charts';
import { dateDraftCommit, dayRange } from '../../src/components/DateInput';
import { NOT_APPLICABLE, accountFrom, activeFilters, amountFrom, commonOf, filterChips, isEmptyFilter, isLineLevel, ownOf, toggleOrigin, withFilter, withoutFilter } from '../../src/app/modules/ct2Integrity/filters';
import { MIXED_KEY, ct2AnalysisResult, ct2AnalysisTests, ct2TestTarget } from '../../src/app/modules/ct2Integrity/analysisTests';
import { COLUMN_MAX, COLUMN_MIN, clampWidth, stretchColumns } from '../../src/app/views/TablesView';
import { TestFilter, TestNote, testGroups, testName } from '../../src/components/AnalysisLayout';
import { DetailPane } from '../../src/components/DetailPane';
import type { Ct2Severity, Ct2TestCode } from '../../src/config/ct2IntegritySchema';
import { parseDate } from '../../src/shared/dates';
import type { Ct2DocumentDetail, Ct2DocumentLine, Ct2FindingGroup, Ct2Origin, Ct2Overview, Ct2TestEntry, Ct2TestsData } from '../../src/shared/modules/ct2Integrity';

const day = parseDate;
const origins = (automatic: number, manual: number, mixed: number, unidentified: number): Record<Ct2Origin, number> => ({ automatic, manual, mixed, unidentified });

describe('common filter of the CT2 screens', () => {
  it('adds, replaces, removes and clears filters', () => {
    let f = withFilter({}, 'routine', 'CTBA102');
    f = withFilter(f, 'segment', 1);
    expect(f).toEqual({ routine: 'CTBA102', segment: 1 });
    expect(withFilter(f, 'routine', 'CTBANFE').routine).toBe('CTBANFE');
    expect(withoutFilter(f, 'routine')).toEqual({ segment: 1 });
    // An empty routine is a filter (the lines without routine); an empty list of origins is none.
    expect(withFilter({}, 'routine', '')).toEqual({ routine: '' });
    expect(withFilter({ origins: ['manual'] }, 'origins', [])).toEqual({});
    expect(isEmptyFilter({})).toBe(true);
    expect(isEmptyFilter({ day: day('01/09/2026') })).toBe(false);
  });

  it('toggles origins keeping the order of the origins', () => {
    let f = toggleOrigin({}, 'mixed');
    f = toggleOrigin(f, 'automatic');
    expect(f.origins).toEqual(['automatic', 'mixed']);
    expect(toggleOrigin(toggleOrigin(f, 'automatic'), 'mixed')).toEqual({});
  });

  it('splits a table filter into the common part and the part of the table', () => {
    const t = { segment: 0, routine: 'X', test: 'B1' as const, group: 'exception' as const, search: 'abc', intervention: true };
    expect(commonOf(t)).toEqual({ segment: 0, routine: 'X' });
    expect(ownOf(t)).toEqual({ test: 'B1', group: 'exception', search: 'abc', intervention: true });
  });

  it('writes one chip per active filter, with the name of its button, and dims what the table ignores', () => {
    const filter = { segment: 1, origins: ['manual', 'mixed'] as Ct2Origin[], routine: '', batch: { batch: '000100', subBatch: '001' }, day: day('05/09/2026') };
    const chips = filterChips(filter, ['Saldo 1 · Moeda 01', 'Saldo 1 · Moeda 02'], null);
    expect(chips.map((c) => `${c.label}: ${c.text}`)).toEqual(['Segmento: Saldo 1 · Moeda 02', 'Origem: Manual ou Misto', 'Rotina: (vazio)', 'Lote: 000100 / sub-lote 001', 'Dia: 05/09/2026']);
    expect(chips.map((c) => c.remove)).toEqual(['Remover filtro Segmento', 'Remover filtro Origem', 'Remover filtro Rotina', 'Remover filtro Lote', 'Remover filtro Dia']);
    expect(chips.every((c) => c.applies)).toBe(true);
    const applies = (table: Parameters<typeof filterChips>[2]) => Object.fromEntries(filterChips(filter, [], table).map((c) => [c.key, c.applies]));
    expect(applies('ct2Days')).toEqual({ segment: true, origins: false, routine: false, batch: false, day: true });
    expect(applies('ct2Batches')).toEqual({ segment: true, origins: false, routine: false, batch: true, day: true });
    expect(applies('ct2Base')).toEqual({ segment: true, origins: true, routine: true, batch: true, day: true });
    expect(NOT_APPLICABLE).toBe('não se aplica a esta tabela');
    // No name of a new button contains the words the e2e helpers look for.
    for (const c of chips) expect(c.remove).not.toMatch(/analisar|ajuda|configuração|painel|cancelar|nova análise|exportar planilha/i);
  });

  it('writes the chips of the period, the account and the value, and where they apply (25/11/2026)', () => {
    const filter = { dates: { from: day('01/09/2026'), to: day('30/09/2026') }, account: { code: '211', prefix: true }, amount: { min: 1_000_00, max: 5_000_00 } };
    const chips = filterChips(filter, [], null);
    expect(chips.map((c) => `${c.label}: ${c.text}`)).toEqual(['Período: 01/09/2026 a 30/09/2026', 'Conta: começa com 211', 'Valor: de 1.000,00 a 5.000,00']);
    expect(chips.map((c) => c.remove)).toEqual(['Remover filtro Período', 'Remover filtro Conta', 'Remover filtro Valor']);
    const open = filterChips({ dates: { from: day('01/09/2026') }, account: { code: '11101001', prefix: false }, amount: { max: 10_00 } }, [], null);
    expect(open.map((c) => c.text)).toEqual(['a partir de 01/09/2026', '11101001', 'até 10,00']);
    expect(filterChips({ dates: { to: day('30/09/2026') }, amount: { min: 0 } }, [], null).map((c) => c.text)).toEqual(['até 30/09/2026', 'a partir de 0,00']);
    const applies = (table: Parameters<typeof filterChips>[2]) => Object.fromEntries(filterChips(filter, [], table).map((c) => [c.key, c.applies]));
    expect(applies('ct2Batches')).toEqual({ dates: true, account: false, amount: false });
    expect(applies('ct2Days')).toEqual({ dates: true, account: false, amount: false });
    expect(applies('ct2Exceptions')).toEqual({ dates: true, account: true, amount: true });
    for (const c of chips) expect(c.remove).not.toMatch(/analisar|ajuda|configuração|painel|cancelar|nova análise|exportar planilha/i);
  });

  it('reads the fields of the filter panel: dates, account and pt-BR amounts in cents', () => {
    expect(dayRange(day('01/09/2026'), day('30/09/2026'))).toEqual({ from: day('01/09/2026'), to: day('30/09/2026') });
    expect(dayRange(null, day('30/09/2026'))).toEqual({ to: day('30/09/2026') });
    expect(dayRange(undefined, null)).toBeUndefined();
    // The year typed digit by digit: the browser reports 0002, 0020, 0202 before 2026; none of those is handed over.
    for (const draft of ['0002-09-15', '0020-09-15', '0202-09-15']) expect(dateDraftCommit(draft)).toBeUndefined();
    expect(dateDraftCommit('2026-09-15')).toBe(day('15/09/2026'));
    expect(dateDraftCommit('')).toBeNull();
    expect(accountFrom('  211 ', true)).toEqual({ code: '211', prefix: true });
    expect(accountFrom('   ', false)).toBeUndefined();
    expect(amountFrom('1.234,56', '')).toEqual({ amount: { min: 123_456 }, error: null });
    expect(amountFrom('', '10')).toEqual({ amount: { max: 10_00 }, error: null });
    expect(amountFrom('0,5', '1000,00')).toEqual({ amount: { min: 50, max: 1_000_00 }, error: null });
    expect(amountFrom('', '')).toEqual({ amount: undefined, error: null });
    // Never guessed: a dot as decimal separator or letters are refused, with the field named.
    expect(amountFrom('12.5', '')).toEqual({ amount: undefined, error: 'Valor mínimo: use o formato 1.234,56.' });
    expect(amountFrom('', 'dez')).toEqual({ amount: undefined, error: 'Valor máximo: use o formato 1.234,56.' });
    expect(amountFrom('100,00', '10,00')).toEqual({ amount: undefined, error: 'O valor mínimo é maior que o máximo.' });
    expect(amountFrom('10,00', '10,00')).toEqual({ amount: { min: 10_00, max: 10_00 }, error: null });
  });

  it('counts the active filters and tells the line-level ones (Lotes and Dias ignore them)', () => {
    expect(activeFilters({})).toBe(0);
    expect(activeFilters({ segment: 0, origins: ['manual'], amount: { min: 1 } })).toBe(3);
    expect(isLineLevel({ segment: 0, day: 1, dates: { from: 1 }, batch: { batch: '1', subBatch: '1' } })).toBe(false);
    for (const f of [{ origins: ['manual' as const] }, { routine: '' }, { account: { code: '1', prefix: true } }, { amount: { max: 1 } }]) expect(isLineLevel(f)).toBe(true);
    expect(withFilter({}, 'dates', { from: 1 })).toEqual({ dates: { from: 1 } });
    expect(isEmptyFilter({ account: { code: '1', prefix: false } })).toBe(false);
  });
});

const routine = (name: string, lines: Record<Ct2Origin, number>, documents: Record<Ct2Origin, number>, debit: Ct2Overview['routines'][number]['debit'] = []) => ({ routine: name, lines, documents, debit });

describe('geometry of the Painel charts', () => {
  const overview = {
    segments: [
      { index: 0, balanceType: '1', currency: '01', label: 'Saldo 1 · Moeda 01' },
      { index: 1, balanceType: '1', currency: '02', label: 'Saldo 1 · Moeda 02' },
    ],
    routines: [
      routine('CTBA102', origins(0, 600, 30, 0), origins(0, 20, 1, 0), [{ segment: 0, cents: origins(0, 500_00, 10_00, 0) }]),
      routine('CTBANFE', origins(300, 0, 20, 0), origins(10, 0, 1, 0), [{ segment: 0, cents: origins(900_00, 0, 5_00, 0) }]),
      routine('', origins(0, 0, 0, 2), origins(0, 0, 0, 1)),
    ],
    days: [
      { day: day('04/09/2026'), businessDay: true, lines: 40, documents: 4, debit: [{ segment: 0, cents: 100_00 }] },
      { day: day('05/09/2026'), businessDay: false, lines: 10, documents: 1, debit: [{ segment: 0, cents: 25_00 }] },
    ],
  };

  it('scales the bars to the largest one; the stacked parts add up to each bar', () => {
    const bars = routineBars(overview, 'lines', null);
    expect(bars.map((b) => [b.label, b.total, Math.round(b.width)])).toEqual([
      ['CTBA102', 630, 100],
      ['CTBANFE', 320, 51],
      ['(vazio)', 2, 0],
    ]);
    for (const b of bars) {
      expect(b.parts.reduce((s, p) => s + p.width, 0)).toBeCloseTo(b.width, 9);
      expect(b.parts.reduce((s, p) => s + p.value, 0)).toBe(b.total);
    }
    expect(bars[0]!.parts.map((p) => p.origin)).toEqual(['manual', 'mixed']);
    expect(bars.map((b) => b.name)).toEqual(['CTBA102: 630 linhas', 'CTBANFE: 320 linhas', '(vazio): 2 linhas']);
  });

  it('counts documents and, for one segment only, the debit, sorted by the value', () => {
    expect(routineBars(overview, 'documents', null).map((b) => b.name)).toEqual(['CTBA102: 21 documentos', 'CTBANFE: 11 documentos', '(vazio): 1 documento']);
    expect(routineBars(overview, 'debit', null)).toEqual([]);
    const debit = routineBars(overview, 'debit', 0);
    expect(debit.map((b) => b.name)).toEqual(['CTBANFE: 905,00 de débito', 'CTBA102: 510,00 de débito']);
    expect(valueSegment(overview, undefined)).toBeNull();
    expect(valueSegment(overview, 1)).toBe(1);
    expect(valueSegment({ segments: [overview.segments[1]!] }, undefined)).toBe(1);
    expect(DEBIT_UNAVAILABLE).toMatch(/não se somam/);
  });

  it('draws one column per day, marking the non-business days', () => {
    const cols = dayColumns(overview, 'lines', null);
    expect(cols.map((c) => [c.label, c.height, c.businessDay, c.name])).toEqual([
      ['04', 100, true, '04/09/2026: 40 linhas'],
      ['05', 25, false, '05/09/2026: 10 linhas (dia não útil)'],
    ]);
    expect(dayColumns(overview, 'debit', null)).toEqual([]);
    expect(dayColumns(overview, 'debit', 0).map((c) => c.name)).toEqual(['04/09/2026: 100,00 de débito', '05/09/2026: 25,00 de débito (dia não útil)']);
  });

  it('gives the share of the debit in manual lines with one decimal', () => {
    expect(manualShare({ debitCents: 3_00, manualDebitCents: 1_00 })).toBe('33,3%');
    expect(manualShare({ debitCents: 0, manualDebitCents: 0 })).toBeNull();
  });
});

describe('Análise: the list of tests and the Teste filter (25/11/2026)', () => {
  const entry = (code: Ct2TestCode, severity: Ct2Severity, group: Ct2FindingGroup | null, occurrences: number, tables: Ct2TestEntry['tables'], state: Ct2TestEntry['state'] = 'on'): Ct2TestEntry => ({
    code,
    severity,
    state,
    occurrences,
    detail: code === 'B4' ? '5 compensados pelo documento vizinho, 1 sem compensação' : null,
    group,
    tables,
    rule: `Regra de ${code}.`,
  });
  const data: Ct2TestsData = {
    filter: {},
    mixedDocuments: 1,
    tests: [
      entry('B1', 'error', 'exception', 6, { ct2Exceptions: 6, ct2Documents: 6 }),
      entry('B2', 'error', 'exception', 0, { ct2Exceptions: 0, ct2Batches: 0 }),
      entry('B4', 'info', 'info', 6, { ct2Exceptions: 6, ct2Documents: 6 }),
      entry('E4', 'warning', 'exception', 2, { ct2Exceptions: 2, ct2Base: 2 }),
      entry('I4a', 'info', 'approval', 2, { ct2Exceptions: 2, ct2Base: 2 }),
      entry('E6', 'info', 'info', 0, {}, 'off'),
      entry('P1', 'info', null, 4, {}),
    ],
  };

  it('groups by level with the rows of the table each test opens, the profile left out, the Misto documents with the approval', () => {
    const tests = ct2AnalysisTests(data, 'ct2Exceptions');
    expect(tests.map((t) => [t.key, t.level, t.count, t.countText])).toEqual([
      ['B1', 'error', 6, '6 documentos'],
      ['B2', 'error', 0, '0 lotes'],
      ['B4', 'info', 6, '6 documentos'],
      ['E4', 'warning', 2, '2 linhas'],
      ['I4a', 'approval', 2, '2 linhas'],
      ['E6', 'info', 0, 'desligado'],
      [MIXED_KEY, 'approval', 1, '1 documento'],
    ]);
    expect(tests.find((t) => t.key === 'E6')!.note).toBe('desligado');
    expect(testName(tests[0]!)).toBe('B1 Documento desbalanceado: 6 documentos');
    // The rule, after the result when the test has one.
    expect(tests[2]!.description).toBe('5 compensados pelo documento vizinho, 1 sem compensação. Regra de B4.');
  });

  it('the Teste filter of the bar (26/11/2026): tests with occurrence by level, the quiet ones apart; a chip once chosen', () => {
    const tests = ct2AnalysisTests(data, 'ct2Exceptions');
    const { groups, quiet } = testGroups(tests);
    expect(groups.map((g) => [g.level, g.items.map((t) => t.key)])).toEqual([
      ['error', ['B1']],
      ['warning', ['E4']],
      ['approval', ['I4a', MIXED_KEY]],
      ['info', ['B4']],
    ]);
    expect(quiet.map((t) => t.key)).toEqual(['B2', 'E6']);
    const noop = () => {};
    const closed = renderToStaticMarkup(<TestFilter tests={tests} selected={null} onSelect={noop} />);
    expect(closed).toContain('aria-haspopup="listbox"');
    expect(closed).toContain('aria-label="Teste: todos os testes"');
    expect(closed).not.toContain('Remover filtro Teste');
    const chosen = renderToStaticMarkup(<TestFilter tests={tests} selected="B1" onSelect={noop} />);
    expect(chosen).toContain('aria-label="Teste: B1 Documento desbalanceado: 6 documentos"');
    expect(chosen).toContain('aria-label="Remover filtro Teste"');
    const note = renderToStaticMarkup(<TestNote test={tests[0]!} onClear={noop} />);
    expect(note).toContain('Erro');
    expect(note).toContain('Regra de B1.');
    expect(note).toContain('aria-label="Tirar o filtro de teste"');
  });

  it('the result of the Visão geral: unbalances first, then the levels; each number from the table of the level of the test', () => {
    const withB3: Ct2TestsData = { ...data, tests: [...data.tests, entry('B3', 'error', 'exception', 2, { ct2Exceptions: 2, ct2Days: 2 }), entry('B5', 'warning', 'exception', 1, { ct2Exceptions: 1, ct2Documents: 1 })] };
    const result = ct2AnalysisResult(withB3);
    expect(result.unbalances.map((u) => [u.key, u.count, u.countText, u.table, u.state])).toEqual([
      ['B1', 6, '6 documentos', 'ct2Documents', 'on'],
      ['B2', 0, '0 lotes', 'ct2Batches', 'on'],
      ['B3', 2, '2 dias', 'ct2Days', 'on'],
    ]);
    expect(result.groups.map((g) => [g.level, g.items.map((t) => [t.key, t.count, t.table])])).toEqual([
      ['warning', [['E4', 2, 'ct2Exceptions'], ['B5', 1, 'ct2Documents']]],
      ['approval', [['I4a', 2, 'ct2Exceptions'], [MIXED_KEY, 1, 'ct2Documents']]],
      ['info', [['B4', 6, 'ct2Documents']]],
    ]);
    // E6 is off: counted with the tests without occurrence; the profile (P1) is the profile's.
    expect(result.quiet).toBe(1);
  });

  it('opens the table on screen when it lists the test, Ocorrências otherwise', () => {
    expect(ct2TestTarget(data, 'B1', 'ct2Documents')).toBe('ct2Documents');
    expect(ct2TestTarget(data, 'B1', 'ct2Base')).toBe('ct2Exceptions');
    expect(ct2TestTarget(data, 'E4', 'ct2Base')).toBe('ct2Base');
    const onBase = ct2AnalysisTests(data, 'ct2Base');
    expect(onBase.find((t) => t.key === 'E4')!.count).toBe(2);
    expect(onBase.find((t) => t.key === 'B1')!.count).toBe(6);
  });
});

const line = (over: Partial<Ct2DocumentLine>): Ct2DocumentLine => ({
  position: 0,
  segment: 0,
  line: '001',
  entryType: '3',
  debitAccount: '1101',
  creditAccount: '2101',
  entities: { costCenterDebit: '100', costCenterCredit: '200' },
  amountCents: 100_00,
  amountCurrency1Cents: 100_00,
  origin: 'automatic',
  manualCode: '2',
  routine: 'CTBANFE',
  history: 'HISTORICO SINTETICO',
  findings: [],
  ...over,
});

describe('detail of a row and the table on the whole screen (26/11/2026)', () => {
  it('the detail is a modal side panel at every width, named by its title, with the close button', () => {
    const html = renderToStaticMarkup(
      <DetailPane labelledBy="t" kind="Documento" closeLabel="Fechar o documento" onClose={() => {}}>
        <h2 id="t">Documento 1</h2>
      </DetailPane>,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="t"');
    expect(html).toContain('aria-label="Fechar o documento"');
  });

  it('widens a table narrower than its grid: the room goes to the widest text column, or is shared', () => {
    const cols = [
      { id: 'a', type: 'int' as const, width: 80 },
      { id: 'b', type: 'text' as const, width: 120 },
      { id: 'c', type: 'text' as const, width: 240 },
    ];
    expect(stretchColumns(cols, 1000).map((c) => c.width)).toEqual([80, 120, 800]);
    expect(stretchColumns(cols, 300)).toBe(cols);
    const numbers = [
      { type: 'int' as const, width: 100 },
      { type: 'money' as const, width: 100 },
    ];
    expect(stretchColumns(numbers, 301).map((c) => c.width)).toEqual([150, 151]);
    // A column sized by the user keeps its width (30/11/2026): the room goes to the widest text column left free, or
    // is shared by the free ones; with all of them sized, it stays empty.
    const sized = cols.map((c) => (c.id === 'c' ? { ...c, width: 100, fixed: true } : c));
    expect(stretchColumns(sized, 1000).map((c) => c.width)).toEqual([80, 820, 100]);
    expect(stretchColumns([{ ...numbers[0]!, fixed: true }, numbers[1]!], 301).map((c) => c.width)).toEqual([100, 201]);
    const all = cols.map((c) => ({ ...c, fixed: true }));
    expect(stretchColumns(all, 1000)).toBe(all);
    expect([clampWidth(10), clampWidth(5000), clampWidth(120.4)]).toEqual([COLUMN_MIN, COLUMN_MAX, 120]);
  });
});

describe('side panel of a document', () => {
  const detail: Ct2DocumentDetail = {
    day: day('07/09/2026'),
    batch: '000100',
    subBatch: '001',
    document: '000007',
    routines: ['CTBA102', 'CTBANFE'],
    blocks: [{ index: 7, segment: 0, origin: 'mixed', lines: 2, debitCents: 250_00, creditCents: 250_00, unbalanced: false, compensation: null }],
    entities: ['costCenterDebit', 'costCenterCredit'],
    lines: [
      line({ position: 10, line: '001', entities: { costCenterDebit: 'CC01' } }),
      line({
        position: 11,
        line: '002',
        entities: { costCenterDebit: '200' },
        origin: 'manual',
        manualCode: '1',
        routine: 'CTBA102',
        amountCents: 150_00,
        amountCurrency1Cents: 120_00,
        findings: [{ code: 'I4a', group: 'approval', reason: 'Valor gerado 120,00 → atual 150,00; documento com 1 linha(s) manual(is)' }],
      }),
    ],
    totalLines: 2,
  };
  const html = renderToStaticMarkup(<Ct2DocumentDetailView detail={detail} segments={['Saldo 1 · Moeda 01']} titleId="t" />);

  it('shows the key, the origin, the routines and the totals by segment', () => {
    expect(documentTitle(detail)).toBe('07/09/2026 · lote 000100 · sublote 001 · documento 000007');
    expect(documentSearchKey(detail)).toBe('07/09/2026000100001000007');
    expect(html).toContain('id="t"');
    expect(html).toContain('07/09/2026 · lote 000100 · sublote 001 · documento 000007');
    expect(html).toContain('Rotinas: CTBA102, CTBANFE');
    expect(html).toContain('250,00');
    // Only the entity columns with a value in this document.
    expect(html).toContain('>CC D<');
    expect(html).not.toContain('>CC C<');
  });

  it('marks the manual line and the line with a finding, with its reason', () => {
    expect(html.match(/data-origin="manual"/g)).toHaveLength(1);
    expect(html).toContain('Linha com achado');
    expect(html).toContain('I4a · Conferir com aprovação');
    expect(html).toContain('Valor gerado 120,00 → atual 150,00');
  });

  it('says each fact once (11/12/2026): badges, values, findings that go to their line, the lines', () => {
    for (const badge of ['Origem: Misto (1 manual · 1 automática)', 'Débito = crédito', '1 linha com achado']) expect(html, badge).toContain(badge);
    for (const block of ['Valores · Saldo 1 · Moeda 01', 'Achados nas linhas', 'Linhas']) expect(html, block).toContain(`aria-label="${block}"`);
    // The key is in the title only; the origin and the count of lines are not repeated in blocks of their own.
    for (const gone of ['Identificação', 'Origem das linhas', 'Origem do documento', 'Lançamento contábil', 'linha manual', '2 linha(s)', 'B1 Desbalanceado?']) expect(html, gone).not.toContain(gone);
    expect(html).toContain('2 linhas');
    // Balanced: no difference figure.
    expect(html).not.toContain('>Diferença<');
    expect(html).toContain('Valor alterado após a geração');
    // The finding names its line and goes to the row with that id.
    expect(html).toMatch(/<button[^>]*>linha 002<\/button>/);
    expect(html).toContain('id="ct2-doc-line-11"');
    // A mixed document keeps the origin of each line (one routine column, since the lines have two).
    expect(html).toContain('>Origem<');
    expect(html).toContain('>Rotina<');
    const unbalanced = renderToStaticMarkup(
      <Ct2DocumentDetailView detail={{ ...detail, blocks: [{ ...detail.blocks[0]!, creditCents: 200_00, unbalanced: true }] }} segments={['Saldo 1 · Moeda 01']} titleId="t" />,
    );
    expect(unbalanced).toContain('Desbalanceado (B1)');
    expect(unbalanced).toContain('>Diferença<');
    expect(unbalanced).toContain('50,00');
    // One origin, one routine, no finding: no Origem or Rotina column, no findings block.
    const plain = renderToStaticMarkup(
      <Ct2DocumentDetailView
        detail={{ ...detail, routines: ['CTBA102'], blocks: [{ ...detail.blocks[0]!, origin: 'automatic' }], lines: [detail.lines[0]!, { ...detail.lines[0]!, position: 12, line: '003' }] }}
        segments={['Saldo 1 · Moeda 01']}
        titleId="t"
      />,
    );
    for (const gone of ['>Origem<', '>Rotina<', 'aria-label="Achados nas linhas"']) expect(plain, gone).not.toContain(gone);
    expect(plain).toContain('Sem achados nas linhas');
    expect(plain).toContain('Rotina: CTBA102');
  });

  it('shows a table of values with more than one segment', () => {
    const two = renderToStaticMarkup(
      <Ct2DocumentDetailView detail={{ ...detail, blocks: [detail.blocks[0]!, { ...detail.blocks[0]!, index: 8, segment: 1, compensation: 'Sem compensação' }] }} segments={['Saldo 1 · Moeda 01', 'Saldo 9 · Moeda 01']} titleId="t" />,
    );
    expect(two).toContain('aria-label="Valores por tipo de saldo e moeda"');
    expect(two).toContain('B4 Compensação adjacente');
    expect(two).toContain('Saldo 9 · Moeda 01');
  });

  it('shows Valor Moeda1 only where it differs from Valor', () => {
    expect(currency1Differs(detail.lines[0]!)).toBe(false);
    expect(currency1Differs(detail.lines[1]!)).toBe(true);
    expect(currency1Differs({ amountCents: 1, amountCurrency1Cents: null })).toBe(false);
    expect(html).toContain('Valor Moeda1');
    expect(html).toContain('120,00');
    const same = renderToStaticMarkup(<Ct2DocumentDetailView detail={{ ...detail, lines: [detail.lines[0]!] }} segments={[]} titleId="t" />);
    expect(same).not.toContain('Valor Moeda1');
  });
});

describe('rail of the views', () => {
  it('four views for every tool, Justificativas where the tool takes them (25/11/2026)', () => {
    expect(railViews(ct2IntegrityModule as unknown as AvailableModule).map((v) => v.label)).toEqual(['Leitura', 'Visão geral', 'Análise', 'Exportação']);
    expect(railViews(cfgr700Module as unknown as AvailableModule).map((v) => v.label)).toEqual(['Leitura', 'Visão geral', 'Análise', 'Justificativas', 'Exportação']);
  });
});
