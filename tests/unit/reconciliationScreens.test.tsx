/**
 * Screens of the Conciliador after the analysis (Phase 15, step 5; section 9 of docs/REGRAS_CONCILIADOR.md): the
 * Leitura, the Contas, the list of the Tabelas, the side panel of an account with its justification and the key
 * figures, rendered as static markup over a synthetic session (tests/synthetic/reconciliationSession.ts), and the pure
 * helpers (board of invariants, codes of the Análise, chip of the table, stored justifications).
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { reconciliationFigures } from '../../src/app/modules/reconciliation/figures';
import { ConcAccountDetailView, accountTitle } from '../../src/app/modules/reconciliation/ConcAccountPanel';
import { concAnalysisTests } from '../../src/app/modules/reconciliation/analysisTests';
import { TestFilter, testGroups, testName } from '../../src/components/AnalysisLayout';
import { ConcJustification, justificationState } from '../../src/app/modules/reconciliation/ConcJustification';
import { clearDrafts, setDraft } from '../../src/app/drafts';
import { ConcPanelView } from '../../src/app/modules/reconciliation/ConcPanelView';
import { ConcReconciliationView, invariantBoard } from '../../src/app/modules/reconciliation/ConcReconciliationView';
import { concExportContent, concExportJustifications, concFilterText } from '../../src/app/modules/reconciliation/ReconciliationWorkspace';
import { readStoredJustifications, reconciliationJustificationKey, storedJustifications, type ReconciliationJustification } from '../../src/app/reconciliationJustificationStore';
import { reconciliationModule } from '../../src/modules/reconciliation/module';
import type { ReconciliationAccountDetail, ReconciliationReconciliation, ReconciliationSummary } from '../../src/shared/modules/reconciliation';
import { reconciliationWorker } from '../../src/worker/modules/reconciliation';
import type { ModuleSession } from '../../src/worker/modules/types';
import { configOf, profileWithStatuses, screenFixture, sessionFiles } from '../synthetic/reconciliationSession';
import { VACATION_ACCOUNT, provisionCases, provisionEngineFixture } from '../synthetic/provisionLedgerFixture';

const E2E_WORDS = /analisar|ajuda|configuração|painel|cancelar|nova análise|exportar planilha/i;

async function session(statuses = false) {
  const { fx, real, preEntry } = screenFixture();
  const profile = statuses ? profileWithStatuses(fx.profile) : fx.profile;
  const ingest = reconciliationWorker.configure(configOf(profile), null);
  const files = sessionFiles(fx, [
    { format: 'text', fixture: real },
    { format: 'xml', fixture: preEntry },
  ]).map((f) => ({ name: f.name, blob: new Blob([f.bytes as Uint8Array<ArrayBuffer>]) }));
  const result = await ingest(files, () => {}, { progressIntervalMs: 0 });
  return {
    reconciliation: result.reconciliation as ReconciliationReconciliation,
    summary: result.summary as ReconciliationSummary,
    account: (i: number) => (result.session as Required<Pick<ModuleSession, 'account'>>).account(i) as ReconciliationAccountDetail,
  };
}

/** The accessible names of the buttons of a markup. */
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/gs)].map((m) => /aria-label="([^"]*)"/.exec(m[1]!)?.[1] ?? m[2]!.replace(/<[^>]+>/g, '').trim());
const noop = () => {};

describe('Reconciliação de leitura', () => {
  it('shows each file side by side, with report, format, SHA-256 and the board of invariants', async () => {
    const { reconciliation, summary } = await session();
    const html = renderToStaticMarkup(<ConcReconciliationView data={reconciliation} summary={summary} preview={reconciliationModule.preview} />);
    expect(html).not.toContain('Prévia');
    expect(html).toContain('Folha de pagamento (GPER040)');
    expect(html).toContain('Razão analítico (CTBR400)');
    expect(html).toContain('Quadro de invariantes');
    for (const f of reconciliation.files) expect(html).toContain(f.sha256);
    expect(html).toContain('GPER040 · TXT do spool');
    expect(html).toContain('CTBR400 · XML (SpreadsheetML)');
    expect(html).toContain('Pré-lançamento (9)');
    expect(html).toContain('Integridade confirmada');
    for (const b of buttons(html)) expect(b).not.toMatch(E2E_WORDS);
  });

  it('groups the checks by family: L, R and V, T, CC', async () => {
    const { reconciliation } = await session();
    expect(invariantBoard(reconciliation.checks).map((f) => [f.id, f.checks.map((c) => c.id)])).toEqual([
      ['L', ['L-1', 'L-2', 'L-3', 'L-4', 'L-5', 'L-6', 'L-7']],
      ['R', ['R-1', 'R-2', 'R-3', 'R-4', 'R-5', 'R-6', 'R-9', 'R-7', 'R-8', 'V-3']],
      ['T', ['T1', 'T3']],
      ['CC', ['F2', 'CC-1', 'CC-2', 'CC-3', 'CC-4']],
    ]);
  });
});

describe('Contas and Tabelas', () => {
  it('one row per account; each number is a button that names the account', async () => {
    const { summary } = await session();
    const html = renderToStaticMarkup(<ConcPanelView summary={summary} justifications={new Map()} onOpenTable={noop} onOpenAccount={noop} />);
    const names = buttons(html);
    for (const a of summary.accounts) {
      expect(html).toContain(a.tickMark);
      expect(names).toContain(`Abrir a conta ${a.account}`);
      expect(names.some((n) => n.startsWith(`Esperado da conta ${a.account}: `))).toBe(true);
      expect(names.some((n) => n.startsWith(`Saldo contábil da conta ${a.account}: `))).toBe(true);
      expect(names.some((n) => n.startsWith(`Diferença da conta ${a.account}: `))).toBe(true);
    }
    expect(html).toContain('Sem diferença — conferir alertas');
    expect(html).toContain('Com diferença — composição identificada');
    expect(html).toContain('Saldo pré-lançamento (9)');
    // Under the accounts, the findings by severity (26/11/2026): each code with occurrence a button with its number.
    expect(html).toContain('Achados por gravidade');
    for (const t of concAnalysisTests(summary).filter((x) => x.count > 0)) expect(names).toContain(testName(t));
    for (const b of names) expect(b).not.toMatch(E2E_WORDS);
  });

  it('Análise: a code per finding with its occurrences (the rows of Achados), by severity; the known codes without occurrence folded', async () => {
    const { summary } = await session();
    const tests = concAnalysisTests(summary);
    const f1c = tests.find((t) => t.key === 'F1c')!;
    expect(f1c).toMatchObject({ level: 'warning', count: summary.findings.filter((f) => f.code === 'F1c').length, label: 'Verba da folha sem integração na conta' });
    expect(testName(f1c)).toBe(`F1c Verba da folha sem integração na conta: ${f1c.countText}`);
    expect(tests.find((t) => t.key === 'F2')!.level).toBe('warning');
    expect(tests.find((t) => t.key === 'T2')!.level).toBe('info');
    expect(tests.find((t) => t.key === 'F1a')!.count).toBe(0);
    for (const t of tests) expect(t.count).toBe(summary.findings.filter((f) => f.code === t.key).length);
    // The Teste filter of the bar (26/11/2026): the code chosen shows as a chip; the codes without occurrence apart.
    const html = renderToStaticMarkup(<TestFilter tests={tests} selected="F1c" onSelect={noop} />);
    expect(html).toContain(`aria-label="Teste: ${testName(f1c)}"`);
    expect(html).toContain('aria-label="Remover filtro Teste"');
    expect(testGroups(tests).quiet.map((t) => t.key)).toContain('F1a');
    for (const b of buttons(html)) expect(b).not.toMatch(E2E_WORDS);
  });

  it('a chip names the filter that opened a table', async () => {
    const { summary } = await session();
    expect(concFilterText({ account: 1, settled: true }, summary)).toBe('conta 9.9.1.0.10.02 · baixa do saldo anterior');
    expect(concFilterText({ code: 'F1c' }, summary)).toBe('F1c · Verba da folha sem integração na conta');
    expect(concFilterText({}, summary)).toBe('');
  });
});

describe('side panel of an account', () => {
  it('criterion, the bridge that closes with its parcels, the settlement and the text with a copy button', async () => {
    const { account } = await session();
    const d = account(1);
    const html = renderToStaticMarkup(<ConcAccountDetailView detail={d} titleId="t" onCopy={noop} copied={false} />);
    expect(accountTitle(d.row)).toBe(`Conta ${d.row.account} · ${d.row.name}`);
    expect(html).toContain('A ponte fecha');
    for (const p of d.bridge!.parcels) expect(html).toContain(p.label);
    expect(html).toContain('Baixa do saldo anterior (F3): Identificada');
    expect(html).toContain('Lançamentos da baixa');
    expect(html).toContain('Texto do critério');
    expect(html).toContain('Fizemos a comparação do saldo da conta');
    expect(buttons(html)).toContain('Copiar o texto do critério');
  });
});

describe('side panel of a Padrão B account (Phase 16, step 5)', () => {
  it('the report and its column, the group total, the board by branch with the B1a, the bridge of 8.4 and the text of 8.5', async () => {
    const fx = provisionEngineFixture();
    provisionCases.differentValue(fx);
    const ingest = reconciliationWorker.configure(configOf(fx.profile), null);
    const files = [...sessionFiles(fx), { name: 'ferias.__r', bytes: fx.vacation.bytes }, { name: 'decimo.__r', bytes: fx.thirteenth.bytes }].map((f) => ({ name: f.name, blob: new Blob([f.bytes as Uint8Array<ArrayBuffer>]) }));
    const result = await ingest(files, () => {}, { progressIntervalMs: 0 });
    const summary = result.summary as ReconciliationSummary;
    const index = summary.accounts.findIndex((a) => a.account === VACATION_ACCOUNT);
    expect(summary.accounts[index]).toMatchObject({ pattern: 'B', status: 'analyzed', situation: 'integrationError' });
    const d = (result.session as Required<Pick<ModuleSession, 'account'>>).account(index) as ReconciliationAccountDetail;
    const html = renderToStaticMarkup(<ConcAccountDetailView detail={d} titleId="t" onCopy={noop} copied={false} />);
    expect(html).toContain('Critério: GPER070, coluna TOTAL FERIAS (total do grupo de empresas)');
    expect(html).toContain('Quadro por filial: relatório × razão (B1a)');
    expect(html).toContain('Diverge');
    expect(html).toContain('B1a · Erro');
    for (const p of d.bridge!.parcels) expect(html).toContain(p.label);
    expect(html).toContain('Fizemos a comparação do saldo da conta com o saldo atual da coluna TOTAL FERIAS');
    expect(html).not.toContain('Critério: verbas da folha');
    // The Painel row opens the Provisões of the account from the Esperado.
    const panel = renderToStaticMarkup(<ConcPanelView summary={summary} justifications={new Map()} onOpenTable={noop} onOpenAccount={noop} />);
    expect(panel).toContain(VACATION_ACCOUNT);
  });
});

describe('justification of an account', () => {
  it('free text in the detail of the account; the situations of the workpaper only with workpaperStatuses, never chosen by the module', async () => {
    const row = { account: '9.9.1.0.10.01' };
    const props = { row, period: '202610', loaded: true, onSave: async () => true };
    const without = renderToStaticMarkup(<ConcJustification {...props} statuses={[]} saved={null} />);
    expect(without).toContain('Justificativa da conta 9.9.1.0.10.01');
    expect(without).not.toContain('Situação no papel de trabalho');

    const { summary } = await session(true);
    const none = renderToStaticMarkup(<ConcJustification {...props} statuses={summary.workpaperStatuses} saved={null} />);
    expect(none).toContain('<option value="" selected="">');
    const saved: ReconciliationJustification = { period: summary.period, account: row.account, text: 'Verba lançada à mão, conferida.', status: 'Conciliado', updatedAt: 1 };
    const html = renderToStaticMarkup(<ConcJustification {...props} statuses={summary.workpaperStatuses} saved={saved} />);
    expect(html).toContain('Verba lançada à mão, conferida.');
    expect(html).toMatch(/<option value="Conciliado" selected="">Conciliado<\/option>/);
    for (const b of buttons(html)) expect(b).not.toMatch(E2E_WORDS);
  });

  it('the table of accounts says which are justified and which have a text not saved, and the draft comes back', async () => {
    const { summary } = await session();
    const [first, second] = summary.accounts;
    const saved: ReconciliationJustification = { period: summary.period, account: first!.account, text: 'ok', status: null, updatedAt: 1 };
    const map = new Map([[reconciliationJustificationKey(saved.period, saved.account), saved]]);
    setDraft(`conc|${summary.period}|${second!.account}`, { text: 'pela metade', extra: '' }, { text: '', extra: '' });
    try {
      expect(summary.accounts.map((a) => justificationState(summary, a.account, map))).toEqual(['saved', 'draft', 'none']);
      const html = renderToStaticMarkup(<ConcPanelView summary={summary} justifications={map} onOpenTable={noop} onOpenAccount={noop} />);
      expect(html).toContain('Justificada');
      expect(html).toContain('Não salva');
      expect(buttons(html)).toContain(`Justificar a conta ${summary.accounts[2]!.account}`);
      const editor = renderToStaticMarkup(<ConcJustification row={second!} period={summary.period} statuses={[]} saved={null} loaded onSave={async () => true} />);
      expect(editor).toContain('pela metade');
      expect(editor).toContain('Alterações não salvas.');
    } finally {
      clearDrafts();
    }
  });

  it('stored value: versioned, keyed by competence and account, malformed items ignored', () => {
    const a: ReconciliationJustification = { period: '202610', account: '9.9.1.0.10.02', text: 'x', status: null, updatedAt: 2 };
    const b: ReconciliationJustification = { period: '202610', account: '9.9.1.0.10.01', text: 'y', status: 'Pendente', updatedAt: 3 };
    const stored = storedJustifications(new Map([[reconciliationJustificationKey(a.period, a.account), a], [reconciliationJustificationKey(b.period, b.account), b]]));
    expect(Object.keys(stored.items)).toEqual(['202610|9.9.1.0.10.01', '202610|9.9.1.0.10.02']);
    expect([...readStoredJustifications(stored).values()]).toEqual([b, a]);
    expect(readStoredJustifications({ schemaVersion: 2, items: stored.items }).size).toBe(0);
    expect(readStoredJustifications({ schemaVersion: 1, items: { 'x|y': a, ...stored.items, bad: { text: 1 } } }).size).toBe(2);
    expect(readStoredJustifications(undefined).size).toBe(0);
  });
});

describe('key figures', () => {
  it('seven key figures', async () => {
    const { reconciliation, summary } = await session();
    const figures = reconciliationFigures(reconciliation, summary, 0);
    expect(figures.map((f) => [f.label, f.value])).toEqual([
      ['Contas', '3'],
      ['Sem diferença', '2'],
      ['Com diferença', '1'],
      ['Erros de integração', '0'],
      ['Verbas sem integração (F1c)', '1'],
      ['Linhas de integração conferidas', String(summary.figures.checkedLines)],
      ['Competência', '10/2026'],
    ]);
  });
});

describe('Exportação', () => {
  it('sends the justifications of the competence of the session, in the order of the profile, and none of another month', async () => {
    const { summary } = await session();
    const [net, verbas] = summary.accounts;
    const item = (period: string, account: string, text: string, status: string | null): [string, ReconciliationJustification] => [reconciliationJustificationKey(period, account), { period, account, text, status, updatedAt: 1 }];
    const stored = new Map([item(summary.period, verbas!.account, 'B', 'Conciliado'), item('202609', net!.account, 'outro mês', null), item(summary.period, net!.account, 'A', null), item(summary.period, 'fora', 'x', null)]);
    expect(concExportJustifications(summary, stored)).toEqual([
      { account: net!.account, text: 'A', status: null },
      { account: verbas!.account, text: 'B', status: 'Conciliado' },
    ]);
    expect(concExportJustifications(summary, new Map([item(summary.period, net!.account, '  ', null)]))).toEqual([]);
  });

  it('names the tabs of section 10 and no word the e2e tests look for', () => {
    const content = concExportContent(0, () => {});
    expect(content.tabs).toEqual(['Resumo', 'Criterios', 'Folha_Escopo', 'Folha_Filial', 'Integracao', 'Razao', 'Ponte']);
    const html = renderToStaticMarkup(<ul>{content.facts}</ul>);
    expect(html).toContain('Escrever justificativas');
    expect(html).not.toMatch(E2E_WORDS);
    expect(renderToStaticMarkup(<ul>{concExportContent(2, () => {}).facts}</ul>)).not.toContain('Escrever justificativas');
  });
});
