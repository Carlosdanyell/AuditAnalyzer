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
import { AccountList, ExportDifferences, deskAccounts } from '../../src/app/modules/reconciliation/ConcDeskView';
import { ConcFiles, fileState } from '../../src/app/modules/reconciliation/ConcFiles';
import { ConcReconciliationView, invariantBoard } from '../../src/app/modules/reconciliation/ConcReconciliationView';
import { concFilterText, deskFilter, deskTabs } from '../../src/app/modules/reconciliation/ReconciliationWorkspace';
import type { WorkerClient } from '../../src/app/workerClient';
import { reconciliationModule } from '../../src/modules/reconciliation/module';
import type { ReconciliationAccountDetail, ReconciliationReconciliation, ReconciliationSummary } from '../../src/shared/modules/reconciliation';
import { reconciliationWorker } from '../../src/worker/modules/reconciliation';
import type { ModuleSession } from '../../src/worker/modules/types';
import { configOf, screenFixture, sessionFiles } from '../synthetic/reconciliationSession';
import { VACATION_ACCOUNT, provisionCases, provisionEngineFixture } from '../synthetic/provisionLedgerFixture';

const E2E_WORDS = /analisar|ajuda|configuração|painel|cancelar|nova análise|exportar planilha/i;
const client = {} as WorkerClient;

async function session() {
  const { fx, real, preEntry } = screenFixture();
  const ingest = reconciliationWorker.configure(configOf(fx.profile), null);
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

describe('reconciliation desk (23/12/2026)', () => {
  it('lists the accounts of the session with status and difference; integration errors and differences first', async () => {
    const { summary } = await session();
    const html = renderToStaticMarkup(<AccountList summary={summary} selected={1} onSelect={noop} />);
    for (const a of summary.accounts) {
      expect(html).toContain(a.account);
      expect(html).toContain(a.name);
    }
    expect(html).toContain('Erro de integração');
    expect(html).toContain('Com diferença — composição identificada');
    expect(html).toContain('aria-current="true"');
    expect(buttons(html).slice(0, 3)).toEqual(['Todas 3', 'Com diferença 1', 'Com erro 1']);
    const order = deskAccounts(summary, 'all');
    // The integration error first (the F1c of the net pay account, D-15), then the difference.
    expect(order[0]!.situation).toBe('integrationError');
    expect(order[1]!.difference).not.toBe(0);
    expect(order.map((a) => a.index).sort()).toEqual(summary.accounts.map((a) => a.index).sort());
    expect(deskAccounts(summary, 'difference').map((a) => a.account)).toEqual([order[1]!.account]);
    expect(deskAccounts(summary, 'error').map((a) => a.account)).toEqual([order[0]!.account]);
    for (const b of buttons(html)) expect(b).not.toMatch(E2E_WORDS);
  });

  it('the files of the session: report, state and the actions to replace and remove each, and to add one', async () => {
    const { reconciliation } = await session();
    const files = reconciliation.files.map((f) => new File([], f.name));
    const html = renderToStaticMarkup(<ConcFiles data={reconciliation} files={files} onReplace={noop} onOpenReading={noop} />);
    for (const f of reconciliation.files) {
      expect(html).toContain(f.name);
      expect(buttons(html)).toContain(`Substituir ${f.name}`);
      expect(buttons(html)).toContain(`Remover ${f.name}`);
    }
    expect(html).toContain('GPER040');
    expect(html).toContain('CTBR400');
    expect(buttons(html)).toContain('Adicionar arquivo');
    expect(reconciliation.files.map((f) => fileState(f).label)).toEqual(reconciliation.files.map(() => 'OK'));
    expect(fileState(undefined).label).toBe('Não lido');
    for (const b of buttons(html)) expect(b).not.toMatch(E2E_WORDS);
  });

  it('exports the differences with one button; a blocking failure asks for the explicit confirmation first', () => {
    const html = renderToStaticMarkup(<ExportDifferences client={client} failures={[]} />);
    expect(buttons(html)).toEqual(['Exportar diferenças']);
    expect(html).not.toContain('disabled');
    const failed = renderToStaticMarkup(<ExportDifferences client={client} failures={[{ id: 'L-1', label: 'L-1', passed: false, severity: 'error', message: 'x' }]} />);
    expect(failed).toContain('Exportar mesmo com 1 verificação bloqueante falhando');
    expect(failed).toContain('disabled');
  });

  it('the tables under the account open: the divergent keys first, the entries, the support and the findings', () => {
    expect(deskTabs({ mode: 'verbas' }).map((t) => [t.id, t.label])).toEqual([
      ['concIntegration', 'Conferência por chave'],
      ['concLedger', 'Lançamentos'],
      ['concPayroll', 'Suporte'],
      ['concFindings', 'Achados'],
    ]);
    expect(deskTabs({ mode: 'provision' })[2]!.id).toBe('concProvisions');
    expect(deskFilter('concIntegration', 2)).toEqual({ account: 2, keyStatus: 'divergent' });
    expect(deskFilter('concPayroll', 2)).toEqual({ account: 2, criterion: true });
    expect(deskFilter('concLedger', 2)).toEqual({ account: 2 });
  });

  it('a chip names the filter that opened a table', async () => {
    const { summary } = await session();
    expect(concFilterText({ account: 1, settled: true }, summary)).toBe('conta 9.9.1.0.10.02 · baixa do saldo anterior');
    expect(concFilterText({ code: 'F1c' }, summary)).toBe('F1c · Verba da folha sem integração na conta');
    expect(concFilterText({ account: 1, keyStatus: 'divergent' }, summary)).toBe('conta 9.9.1.0.10.02 · só divergentes');
    expect(concFilterText({}, summary)).toBe('');
  });
});

describe('account open on the desk', () => {
  it('support × book balance × difference, the reconciling items with their entries, the settlement; no text of the criterion', async () => {
    const { account } = await session();
    const d = account(1);
    const html = renderToStaticMarkup(<ConcAccountDetailView detail={d} titleId="t" onFinding={noop} onOpenSide={noop} />);
    expect(accountTitle(d.row)).toBe(`Conta ${d.row.account} · ${d.row.name}`);
    expect(buttons(html)).toEqual(expect.arrayContaining([expect.stringMatching(/^Suporte: /), expect.stringMatching(/^Contábil: /)]));
    expect(html).toContain('suporte − contábil');
    expect(html).toContain('Itens de conciliação: do suporte ao saldo contábil');
    expect(html).toContain('A ponte fecha');
    for (const p of d.bridge!.parcels) expect(html).toContain(p.label);
    expect(html).toContain('Baixa do saldo anterior (F3): Identificada');
    expect(html).toContain('Lançamentos da baixa');
    expect(html).toContain('Critério da conta: verbas da folha');
    expect(html).not.toContain('Texto do critério');
    expect(html).not.toContain('Fizemos a comparação');
    expect(html).not.toMatch(/justific/i);
  });

  it('Padrão B: the report and its column, the group total, the board by branch with the B1a and the bridge of 8.4', async () => {
    const fx = provisionEngineFixture();
    provisionCases.differentValue(fx);
    const ingest = reconciliationWorker.configure(configOf(fx.profile), null);
    const files = [...sessionFiles(fx), { name: 'ferias.__r', bytes: fx.vacation.bytes }, { name: 'decimo.__r', bytes: fx.thirteenth.bytes }].map((f) => ({ name: f.name, blob: new Blob([f.bytes as Uint8Array<ArrayBuffer>]) }));
    const result = await ingest(files, () => {}, { progressIntervalMs: 0 });
    const summary = result.summary as ReconciliationSummary;
    const index = summary.accounts.findIndex((a) => a.account === VACATION_ACCOUNT);
    expect(summary.accounts[index]).toMatchObject({ pattern: 'B', status: 'analyzed', situation: 'integrationError' });
    const d = (result.session as Required<Pick<ModuleSession, 'account'>>).account(index) as ReconciliationAccountDetail;
    const html = renderToStaticMarkup(<ConcAccountDetailView detail={d} titleId="t" />);
    expect(html).toContain('GPER070, coluna TOTAL FERIAS (grupo)');
    expect(html).toContain('Critério: GPER070, coluna TOTAL FERIAS (total do grupo de empresas)');
    expect(html).toContain('Quadro por filial: relatório × razão (B1a)');
    expect(html).toContain('Diverge');
    expect(html).toContain('B1a · Erro');
    expect(html).toContain('Erro de integração');
    for (const p of d.bridge!.parcels) expect(html).toContain(p.label);
    expect(html).not.toContain('Critério: verbas da folha');
    // Integration errors come first on the list.
    expect(deskAccounts(summary, 'all')[0]!.account).toBe(VACATION_ACCOUNT);
    expect(deskAccounts(summary, 'error').map((a) => a.account)).toContain(VACATION_ACCOUNT);
  });
});

describe('key figures', () => {
  it('four key figures', async () => {
    const { reconciliation, summary } = await session();
    const figures = reconciliationFigures(reconciliation, summary, 0);
    expect(figures.map((f) => [f.label, f.value])).toEqual([
      ['Competência', '10/2026'],
      ['Contas', '3'],
      ['Com diferença', '1'],
      ['Erros de integração', '1'],
    ]);
  });
});
