/**
 * Screens of the Plano de contas after the analysis (docs/REGRAS_PLANO_DE_CONTAS.md, section 7), in the manner of the
 * CT2: the rail, the Visão geral, the Leitura, the tests of the Análise and the side panel of an account, rendered as static markup over the
 * synthetic plan.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChartAccountDetailView } from '../../src/app/modules/chartOfAccounts/ChartAccountPanel';
import { ChartPanelView } from '../../src/app/modules/chartOfAccounts/ChartPanelView';
import { ChartReadingView } from '../../src/app/modules/chartOfAccounts/ChartReadingView';
import { chartAnalysisTests } from '../../src/app/modules/chartOfAccounts/analysisTests';
import { railViews } from '../../src/app/rail';
import { chartDefaultConfig } from '../../src/config/chartOfAccountsSchema';
import { chartOfAccountsModule } from '../../src/modules/chartOfAccounts/module';
import type { AvailableModule } from '../../src/modules/types';
import { chartAccountDetail } from '../../src/worker/modules/chartOfAccounts/detail';
import { ingestChart } from '../../src/worker/modules/chartOfAccounts/ingest';
import { BASE_ACCOUNTS, chartCsv, chartFile } from '../synthetic/chartOfAccountsFixture';

const state = await ingestChart([{ name: 'plano.csv', blob: chartFile(chartCsv()) }], chartDefaultConfig(), () => {});
const noop = () => {};

describe('chart of accounts: screens', () => {
  it('offers Leitura, Visão geral and Análise, as the CT2, without Exportação', () => {
    expect(railViews(chartOfAccountsModule as unknown as AvailableModule).map((v) => v.id)).toEqual(['reading', 'overview', 'analysis']);
  });

  it('Análise: the validations as the Teste filter, errors and alerts with their occurrences', () => {
    const tests = chartAnalysisTests(state.reconciliation);
    expect(tests.map((t) => t.key)).toEqual(['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A07', 'A08', 'A09']);
    expect(tests.find((t) => t.key === 'A02')).toMatchObject({ label: 'Conta analítica sem vínculo CVD', level: 'warning', count: 2, countText: '2 ocorrências', opens: true });
    expect(tests.find((t) => t.key === 'E05')).toMatchObject({ level: 'error', count: 0, note: 'sem ocorrência' });
  });

  it('Painel: key figures that open the table, accounts by level and by SPED nature, the largest groups', () => {
    const html = renderToStaticMarkup(<ChartPanelView summary={state.summary} onOpenTable={noop} onOpenAccount={noop} />);
    expect(html).toContain('aria-label="Sintéticas: 27"');
    expect(html).toContain('aria-label="Nível 4: 9 contas"');
    expect(html).toContain('aria-label="01 - Ativo: 18 contas"');
    expect(html).toContain('Maiores grupos (níveis 1 e 2)');
    expect(html).toContain('aria-label="Contas da estrutura de 11: 13"');
  });

  it('Reconciliação: the verdict of the reading and the validations, with the card of the workbook', () => {
    const html = renderToStaticMarkup(<ChartReadingView data={state.reconciliation} preview={null} workbook={<p>cartão</p>} />);
    expect(html).toContain('Integridade confirmada, com 5 alerta(s)');
    expect(html).toContain('<p>cartão</p>');
    expect(html).toContain('A02');
  });

  it('side panel: the chain of superior accounts, the line, the CVD and the validations of the account', () => {
    const lineToRecord = new Map(state.lines.map((l, i) => [l, i]));
    const index = BASE_ACCOUNTS.findIndex((a) => a.conta === '13501');
    const html = renderToStaticMarkup(<ChartAccountDetailView detail={chartAccountDetail(state, index, lineToRecord)} titleId="t" onOpen={noop} />);
    expect(html).toContain('MÁQUINAS E EQUIPAMENTOS');
    // Header with the badges, the structure from the root, the blocks of the account.
    expect(html).toMatch(/>1<\/span><\/button>.*>13<\/span><\/button>.*>135<\/span><\/button>.*13501<\/strong>/s);
    expect(html).toContain('2 alerta(s)');
    for (const block of ['Identificação', 'Classificação', 'Situação e datas', 'Controles de lançamento', 'Plano referencial (ECD)', 'Erros e alertas', 'Contas abaixo']) {
      expect(html, block).toContain(`aria-label="${block}"`);
    }
    expect(html).toContain('Vínculo usado');
    expect(html).toContain('Conta sintética com vínculo CVD');
    expect(html).toContain('Conta sintética com código reduzido');
    expect(html).toContain('MÁQUINAS Nº 1');
  });
});
