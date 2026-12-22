/** Navigation of the shell: the views each tool declares, where an analysis opens, the drafts and the browser history. */
import { afterEach, describe, expect, it } from 'vitest';
import { clearDrafts, draftCount, dropDraft, getDraft, setDraft } from '../../src/app/drafts';
import { landingView, offered, viewOf } from '../../src/app/rail';
import { replaces, type Place } from '../../src/app/useHistory';
import { cfgr700Module } from '../../src/modules/cfgr700/module';
import { chartOfAccountsModule } from '../../src/modules/chartOfAccounts/module';
import { ct2IntegrityModule } from '../../src/modules/ct2Integrity/module';
import { reconciliationModule } from '../../src/modules/reconciliation/module';
import type { AvailableModule } from '../../src/modules/types';
import type { ModuleReconciliation } from '../../src/shared/protocol';
import { agree, count } from '../../src/shared/format';

const all = [cfgr700Module, ct2IntegrityModule, reconciliationModule, chartOfAccountsModule] as unknown as AvailableModule[];
const [log, ct2, conc, chart] = all as [AvailableModule, AvailableModule, AvailableModule, AvailableModule];
const reading = (...checks: { passed: boolean }[]) => ({ checks }) as unknown as ModuleReconciliation;

describe('views of each tool', () => {
  it('each tool declares its own sequence', () => {
    expect(all.map((m) => m.views.map((v) => v.label))).toEqual([
      ['Leitura', 'Visão geral', 'Análise', 'Justificativas', 'Exportação'],
      ['Leitura', 'Visão geral', 'Análise', 'Exportação'],
      ['Leitura', 'Contas', 'Tabelas', 'Exportação'],
      ['Resultado', 'Contas'],
    ]);
    for (const m of all) expect(offered(m, m.landing)).toBe(true);
  });

  it('a view the tool does not have falls back to its first one', () => {
    expect(viewOf(chart, 'export').id).toBe('reading');
    expect(viewOf(conc, 'justifications').id).toBe('reading');
    expect(viewOf(log, 'justifications').id).toBe('justifications');
  });

  it('opens on the results, and on the reading only when it has something to say', () => {
    expect(landingView(ct2, reading({ passed: true }))).toBe('overview');
    expect(landingView(ct2, reading({ passed: true }, { passed: false }))).toBe('reading');
    expect(landingView(log, null)).toBe('overview');
    expect(landingView(chart, reading({ passed: true }))).toBe('reading');
  });
});

describe('drafts', () => {
  afterEach(clearDrafts);

  it('keeps what is typed and not saved, and forgets it when it equals what is saved', () => {
    const saved = { text: 'a', extra: '' };
    setDraft('k', { text: 'ab', extra: '' }, saved);
    setDraft('j', { text: 'x', extra: 'y' }, saved);
    expect(getDraft('k')).toEqual({ text: 'ab', extra: '' });
    expect(draftCount()).toBe(2);
    setDraft('k', { text: 'a', extra: '' }, saved);
    expect(getDraft('k')).toBeNull();
    dropDraft('j');
    expect(draftCount()).toBe(0);
  });
});

describe('history of the browser', () => {
  const place = (screen: Place['screen'], view: Place['view'], tool: Place['tool'] = 'ct2Integrity'): Place => ({ screen, view, tool });

  it('a move of the user adds an entry; an analysis that starts or ends changes the one of its tool', () => {
    expect(replaces(place('tool', null), place('tool', 'overview'))).toBe(true);
    expect(replaces(place('tool', 'overview'), place('tool', null))).toBe(true);
    expect(replaces(place('tool', 'overview'), place('tool', 'analysis'))).toBe(false);
    expect(replaces(place('home', null), place('tool', null))).toBe(false);
    expect(replaces(place('tool', null), place('tool', 'overview', 'cfgr700'))).toBe(false);
  });
});

describe('numbers with their nouns', () => {
  it('count: singular, plural and zero', () => {
    expect([0, 1, 2, 1234].map((n) => count(n, 'linha', 'linhas'))).toEqual(['0 linhas', '1 linha', '2 linhas', '1.234 linhas']);
  });

  it('agree: the messages of the worker, in the number of the count before each word', () => {
    expect(agree('a.xlsx: 1 movimentação(ões) fora do esperado — 2 alteração(ões) depois da efetivação.')).toBe('a.xlsx: 1 movimentação fora do esperado — 2 alterações depois da efetivação.');
    expect(agree('3 filial(is) iguais à soma dos 1.200 colaborador(es).')).toBe('3 filiais iguais à soma dos 1.200 colaboradores.');
    expect(agree('1 lançamento(s) ilegível(is); 2 item(ns); 21 verificação(ões) falhou(aram)')).toBe('1 lançamento ilegível; 2 itens; 21 verificações falharam');
    expect(agree('Sem número: linha(s).')).toBe('Sem número: linha(s).');
  });
});
