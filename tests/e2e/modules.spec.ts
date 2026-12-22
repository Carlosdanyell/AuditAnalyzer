/**
 * Platform of analysis modules (docs/MODULOS.md): selector on the start screen, module name at the top, "Trocar
 * análise", configuration per module in IndexedDB and backups of version 1.0.0. Same guard as app.spec.ts: no request
 * outside the app's origin and no uncaught error.
 */
import type { Page } from '@playwright/test';
import { defaultConfig } from '../../src/config/schema';
import { readFileSync, writeFileSync } from 'node:fs';
import { Workbook } from '../support/xlsxEval';
import { chartCsv, encodeWindows1252, withAccount } from '../synthetic/chartOfAccountsFixture';
import { spoolPdf } from '../synthetic/pdfFixture';
import { payrollProfileFile } from '../synthetic/reconciliationProfile';
import { readWorkbookData } from '../support/xlsxStyles';
import { profileWithStatuses, screenFixture, sessionFiles } from '../synthetic/reconciliationSession';
import { analyze, chooseModule, confirmDialog, expect, openView, rowsOf, showReadingDetails, test } from './fixtures';

const CFGR700 = 'Log de auditoria';
const CT2 = 'Integridade da CT2';
const CONC = 'Conciliador';
const CHART = 'Plano de contas';

/** Reads or writes a key of the store `config` of the tool's IndexedDB, as an older version would. */
function idb(page: Page, key: string, value?: unknown): Promise<unknown> {
  return page.evaluate(
    ([key, value, write]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('auditanalyzer', 2);
        open.onupgradeneeded = () => {
          for (const name of ['config', 'justifications']) {
            if (!open.result.objectStoreNames.contains(name)) open.result.createObjectStore(name);
          }
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('config', write ? 'readwrite' : 'readonly');
          const request = write ? tx.objectStore('config').put(value, key) : tx.objectStore('config').get(key);
          tx.oncomplete = () => {
            db.close();
            resolve(write ? undefined : request.result);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [key, value, value !== undefined] as const,
  );
}

/** The number at the end of an accessible name ("CTBANFE: 1.234 linhas" → "1.234"). */
const numberIn = (name: string | null) => /: ([\d.]+)/.exec(name ?? '')![1]!;

/** The Teste filter of the bar of the Análise (26/11/2026). */
const testButton = (page: Page) => page.getByRole('button', { name: /^Teste:/ });

/** Opens the Teste filter (when closed) and gives its list. */
async function testList(page: Page) {
  if ((await testButton(page).getAttribute('aria-expanded')) !== 'true') await testButton(page).click();
  return page.getByRole('listbox', { name: 'Teste' });
}

/** Sum of the numbers of the tests of a group of the Teste filter ("Erro", "Alerta", "Conferir com aprovação"). */
async function groupSum(page: Page, group: string): Promise<number> {
  const names = await (await testList(page)).getByRole('group', { name: group }).getByRole('option').evaluateAll((os) => os.map((o) => o.getAttribute('aria-label') ?? ''));
  return names.reduce((sum, name) => sum + Number(numberIn(name).replace(/\./g, '')), 0);
}

/** Analyzes the CT2 extraction with one case per test (ct2EngineFixture.ts); resolves with the rail of the views. */
async function analyzeEngine(page: Page, files: { engine: string }) {
  await page.goto('');
  await chooseModule(page, CT2);
  await page.locator('input[type=file]').first().setInputFiles([files.engine]);
  await page.getByRole('button', { name: 'Analisar' }).click();
  const nav = page.getByRole('navigation', { name: 'Visões' });
  await expect(nav).toBeVisible({ timeout: 60_000 });
  return nav;
}

test('início da plataforma: uma linha por ferramenta, as quatro disponíveis, nenhuma em prévia', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('heading', { level: 1, name: 'Ferramentas' })).toBeVisible();
  await expect(page.getByRole('button', { name: CFGR700, exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: CT2, exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: CONC, exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: CHART, exact: true })).toBeEnabled();
  // No tool is in preview since 12/12/2026.
  await expect(page.getByText('Prévia', { exact: true })).toHaveCount(0);
  const manuals = page.getByRole('link', { name: 'Manual desta análise' });
  await expect(manuals).toHaveCount(4);
  await expect(manuals.nth(0)).toHaveAttribute('href', /ajuda\.html#cfgr700$/);
  await expect(manuals.nth(1)).toHaveAttribute('href', /ajuda\.html#ct2$/);
  await expect(manuals.nth(2)).toHaveAttribute('href', /ajuda\.html#reconciliation$/);
  await expect(manuals.nth(3)).toHaveAttribute('href', /ajuda\.html#chartOfAccounts$/);
  // No file area before a tool is chosen.
  await expect(page.locator('input[type=file]')).toHaveCount(0);
});

test('zoom da interface no rodapé: 100% é o antigo 80% no computador, reduz tudo, a página continua ocupando a janela e a escolha fica gravada', async ({ page }) => {
  await page.goto('');
  const zoom = page.getByRole('group', { name: 'Zoom da interface' });
  await expect(zoom.getByLabel('Zoom', { exact: true })).toHaveValue('100');
  // The base of 11/12/2026: 100% on a computer screen is the former 80%.
  expect(await page.evaluate(() => document.documentElement.style.zoom)).toBe('0.8');
  await zoom.getByRole('button', { name: 'Diminuir o zoom' }).click();
  await zoom.getByRole('button', { name: 'Diminuir o zoom' }).click();
  await expect(zoom.getByLabel('Zoom', { exact: true })).toHaveValue('80');
  expect(await page.evaluate(() => document.documentElement.style.zoom)).toBe('0.64');
  // The status bar stays at the bottom of the window (the heights tied to the window follow the zoom).
  const bottom = async () => {
    const box = (await page.locator('footer').boundingBox())!;
    return Math.round(box.y + box.height);
  };
  const viewport = page.viewportSize()!.height;
  await expect.poll(bottom).toBeGreaterThanOrEqual(viewport - 2);
  expect(await idb(page, 'uiZoomLevel')).toBe(80);
  await page.reload();
  await expect(page.getByRole('group', { name: 'Zoom da interface' }).getByLabel('Zoom', { exact: true })).toHaveValue('80');
  expect(await page.evaluate(() => document.documentElement.style.zoom)).toBe('0.64');
  await page.getByRole('group', { name: 'Zoom da interface' }).getByLabel('Zoom', { exact: true }).selectOption('125');
  expect(await page.evaluate(() => document.documentElement.style.zoom)).toBe('');
  // A phone keeps the size of the style sheets at 100%.
  await page.getByRole('group', { name: 'Zoom da interface' }).getByLabel('Zoom', { exact: true }).selectOption('100');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.style.zoom)).toBe('');
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(() => page.evaluate(() => document.documentElement.style.zoom)).toBe('0.8');
});

test('zoom gravado antes da nova base: 80% de antes vira o 100% de agora, com o mesmo tamanho na tela', async ({ page }) => {
  await page.goto('');
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('auditanalyzer', 2);
        open.onsuccess = () => {
          const tx = open.result.transaction('config', 'readwrite');
          tx.objectStore('config').delete('uiZoomLevel');
          tx.objectStore('config').put(80, 'uiZoom');
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  const zoom = page.getByRole('group', { name: 'Zoom da interface' });
  await expect(zoom.getByLabel('Zoom', { exact: true })).toHaveValue('100');
  expect(await page.evaluate(() => document.documentElement.style.zoom)).toBe('0.8');
  await expect.poll(() => idb(page, 'uiZoomLevel')).toBe(100);
  expect(await idb(page, 'uiZoom')).toBeUndefined();
});

test('Integridade da CT2: lê, reconcilia, aplica os testes e mostra a base; oferece painel, tabelas e exportação', async ({ page, ct2Files }) => {
  await page.goto('');
  await chooseModule(page, CT2);
  await expect(page.getByText(/^Prévia/)).toHaveCount(0);
  await page.locator('input[type=file]').first().setInputFiles([ct2Files.withProblems, ct2Files.clean]);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('navigation', { name: 'Trilha' }).getByText(/^2 arquivos /)).toBeVisible();
  await expect(page.getByText('1 verificação bloqueante falhou')).toBeVisible();
  // A reading that fails keeps its details open; the board of tests is the list of the Análise (25/11/2026).
  await expect(page.getByText('Base de lançamentos por tipo de saldo e moeda')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Quadro de testes' })).toHaveCount(0);
  await expect(page.getByText('Débito e crédito iguais em todos os níveis')).toHaveCount(1);
  await expect(page.getByText('Reconciliação de linhas — aba “SCACKST0.XML”')).toHaveCount(2);
  await expect(page.getByText(/ct2-a\.xlsx: linhas 13, 14, 15/)).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Visões' });
  await expect(nav.getByRole('button', { name: 'Leitura' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Justificativas' })).toHaveCount(0);
  for (const offered of ['Visão geral', 'Análise', 'Exportação']) await expect(nav.getByRole('button', { name: offered, exact: true })).toBeVisible();
  // Phase 14: the tie-out matrix closes the reading.
  await expect(page.getByRole('heading', { name: 'Matriz de amarração' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exportar planilha' })).toBeVisible();
  expect(await idb(page, 'lastModule')).toBe('ct2Integrity');
});

test('Integridade da CT2: lê o XML gerado pelo sistema, puro ou dentro de um .zip, e mostra o formato de cada arquivo', async ({ page, ct2Files }) => {
  await page.goto('');
  await chooseModule(page, CT2);
  await expect(page.getByText('.xml', { exact: true })).toBeVisible();
  await page.locator('input[type=file]').first().setInputFiles([ct2Files.xml]);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' })).toBeVisible({ timeout: 60_000 });
  // Everything passed: the analysis opens on the results.
  await expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name: 'Visão geral', exact: true })).toHaveAttribute('aria-current', 'page');
  await openView(page, 'Leitura');
  await expect(page.getByText(/bloqueantes? falh/)).toHaveCount(0);
  // Everything passed: one green line, the details folded until asked (25/11/2026).
  await expect(page.getByRole('heading', { name: 'Integridade confirmada' })).toBeVisible();
  await expect(page.getByText('Reconciliação de linhas — aba “SCACKST0.XML”')).toBeHidden();
  await showReadingDetails(page);
  await expect(page.getByText('Reconciliação de linhas — aba “SCACKST0.XML”')).toBeVisible();
  await expect(page.getByText(/Arquivo XML sem compactação/)).toBeVisible();
  await expect(page.getByText('XML gerado pelo sistema (XML Spreadsheet 2003)')).toBeAttached();

  await page.getByRole('button', { name: 'Nova análise' }).click();
  await confirmDialog(page, 'Começar uma nova análise?', 'Nova análise');
  await page.getByRole('button', { name: /Remover/ }).first().click();
  await page.locator('input[type=file]').first().setInputFiles([ct2Files.xmlZip]);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' })).toBeVisible({ timeout: 60_000 });
  await openView(page, 'Leitura');
  await expect(page.getByRole('heading', { name: 'Integridade confirmada' })).toBeVisible();
  await showReadingDetails(page);
  await expect(page.getByText(/Integridade do ZIP \(1 de 1 entradas conferem\)/)).toBeVisible();
  await expect(page.getByText('XML gerado pelo sistema, dentro de um .zip')).toBeAttached();
});

test('Integridade da CT2: exporta a planilha amarrada; a matriz e o quadro de testes conferem no avaliador', async ({ page, ct2Files }, testInfo) => {
  await page.goto('');
  await chooseModule(page, CT2);
  await page.locator('input[type=file]').first().setInputFiles([ct2Files.clean]);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Exportar planilha' }).click();
  for (const language of ['pt', 'en'] as const) {
    await page.getByLabel(language === 'pt' ? 'Português' : 'English').check();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Gerar planilha/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(language === 'pt' ? /^CT2_Integridade_2026-09_\d{4}-\d{2}-\d{2}\.xlsx$/ : /^CT2_Integrity_2026-09_\d{4}-\d{2}-\d{2}\.xlsx$/);
    const path = testInfo.outputPath(`ct2-${language}.xlsx`);
    await file.saveAs(path);
    const book = await Workbook.read(new Blob([readFileSync(path)]));
    const summary = language === 'pt' ? 'Resumo' : 'Summary';
    const statuses: unknown[] = [];
    for (let r = 1; r < 200; r++) {
      const g = book.value(summary, `G${r}`);
      if (g === 'OK' || g === 'Verificar' || g === 'Check') statuses.push(g);
      const i = book.value(summary, `I${r}`);
      if (i === 'Confere' || i === 'Matches' || i === 'Verificar' || i === 'Check') statuses.push(i);
    }
    expect(statuses.length).toBeGreaterThan(5);
    expect(statuses.every((v) => v === 'OK' || v === 'Confere' || v === 'Matches')).toBe(true);
  }
});

test('Integridade da CT2: análise por segmento, cada número da lista abre a tabela com essas linhas, parâmetros reaplicados', async ({ page, ct2Files }) => {
  const nav = await analyzeEngine(page, ct2Files);
  // 26/11/2026: the tests are the Teste filter of the bar; the table takes the whole width.
  await nav.getByRole('button', { name: 'Análise', exact: true }).click();
  const tables = page.getByRole('navigation', { name: 'Tabelas' });
  await expect(tables.getByRole('button', { name: 'Ocorrências' })).toHaveAttribute('aria-current', 'page');
  let list = await testList(page);
  await expect(list.getByRole('group', { name: 'Erro' })).toBeVisible();

  // A test opens the table with exactly its rows; the chip shows the test.
  await list.getByRole('option', { name: 'B1 Documento desbalanceado: 6 documentos' }).click();
  await expect(page.getByText('6 linhas', { exact: true })).toBeVisible();
  await expect(testButton(page)).toHaveAttribute('aria-label', /^Teste: B1 /);
  // Documentos lists B1 too: the test stays and the table has as many rows.
  await tables.getByRole('button', { name: 'Documentos' }).click();
  await expect(tables.getByRole('button', { name: 'Documentos' })).toHaveAttribute('aria-current', 'page');
  await expect(testButton(page)).toHaveAttribute('aria-label', /^Teste: B1 /);
  await expect(page.getByText('6 linhas', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Tirar o filtro de teste' }).click();
  await expect(testButton(page)).toHaveAttribute('aria-label', 'Teste: todos os testes');
  // Phase 14: every finding, 28 exceptions, 2 to check against an approval document and 17 informative (without the
  // holiday of the unit tests, E6 has only the Saturday).
  await tables.getByRole('button', { name: 'Ocorrências' }).click();
  await expect(page.getByText('47 linhas', { exact: true })).toBeVisible();
  // A test of a line opens Ocorrências from Lotes (Lotes does not list it); the chip takes it off.
  await tables.getByRole('button', { name: 'Lotes' }).click();
  await (await testList(page)).getByRole('option', { name: /^E4 / }).click();
  await expect(tables.getByRole('button', { name: 'Ocorrências' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('2 linhas', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remover filtro Teste' }).click();
  await expect(page.getByText('47 linhas', { exact: true })).toBeVisible();

  // The Base shows the mapped columns and, on request, every column of the extraction.
  await tables.getByRole('button', { name: 'Base' }).click();
  await expect(page.getByText('1.050 linhas', { exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /^Campo Livre 01/ })).toHaveCount(0);
  await page.getByLabel('Mostrar todas as colunas').check();
  await expect(page.getByRole('columnheader', { name: /^Campo Livre 01/ })).toHaveCount(1);

  // One segment (the common filter): every number of the Teste filter follows it.
  await tables.getByRole('button', { name: 'Ocorrências' }).click();
  await page.getByRole('region', { name: 'Filtros' }).getByRole('button', { name: /^Filtros/ }).click();
  await page.getByRole('combobox', { name: 'Segmento', exact: true }).selectOption({ label: 'Saldo 1 · Moeda 02' });
  list = await testList(page);
  await expect(list.getByRole('option', { name: 'E4 Moeda diferente da esperada: 2 linhas' })).toBeVisible();
  await expect(list.getByRole('option', { name: /^B1 / })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Remover filtro Segmento' }).click();
  await expect((await testList(page)).getByRole('option', { name: 'B1 Documento desbalanceado: 6 documentos' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Parameters reapplied without reading the files again ("Parâmetros", at the end of the bar): a tolerance of R$ 10,00
  // leaves two unbalanced documents.
  await page.getByRole('button', { name: 'Parâmetros', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Parâmetros da execução' })).toBeVisible();
  await page.getByLabel('Tolerância (R$)').fill('10,00');
  await page.getByRole('button', { name: 'Reaplicar os testes' }).click();
  await expect(page.getByText('Testes reaplicados com os novos parâmetros.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Parâmetros', exact: true })).toBeFocused();
  await expect((await testList(page)).getByRole('option', { name: 'B1 Documento desbalanceado: 2 documentos' })).toBeVisible();
});

test('Integridade da CT2: conclusão na visão geral; totais, contas por conta e exportação só da seleção', async ({ page, ct2Files }, testInfo) => {
  const nav = await analyzeEngine(page, ct2Files);
  await nav.getByRole('button', { name: 'Visão geral', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Conclusão automática' })).toContainText('6 documento(s)');
  await nav.getByRole('button', { name: 'Análise', exact: true }).click();
  const tables = page.getByRole('navigation', { name: 'Tabelas' });
  const totals = page.getByRole('group', { name: 'Totais da seleção' });
  await tables.getByRole('button', { name: 'Contas' }).click();
  await expect(page.getByRole('columnheader', { name: /^Movimento/ })).toBeVisible();
  await expect(totals).toContainText('Saldo 1 · Moeda 01');

  // A row opens its lines in the Base, by the exact account and the segment; the totals follow.
  await page.getByRole('row').filter({ hasNotText: '(vazio)' }).nth(1).click();
  await expect(tables.getByRole('button', { name: 'Base' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Remover filtro Conta' })).toBeVisible();
  const rows = Number(((await page.getByText(/^[\d.]+ linhas?$/).first().textContent()) ?? '').replace(/\D/g, ''));
  expect(rows).toBeGreaterThan(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar seleção' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^CT2_Selecao_Base_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const path = testInfo.outputPath('selecao.xlsx');
  await file.saveAs(path);
  const book = await Workbook.read(new Blob([readFileSync(path)]));
  expect(book.value('Linhas', `A${rows + 1}`)).toBeTruthy();
  expect(book.value('Linhas', `A${rows + 2}`) ?? null).toBeNull();
  const values = Array.from({ length: 80 }, (_, r) => ['D', 'G'].map((c) => book.value('Selecao', `${c}${r + 1}`))).flat();
  expect(values).toContain('Confere');
  expect(values).not.toContain('Verificar');
});

test('Integridade da CT2: visão geral da composição; clique numa rotina filtra, o chip aparece e as tabelas seguem o filtro', async ({ page, ct2Files }) => {
  const nav = await analyzeEngine(page, ct2Files);
  const overview = nav.getByRole('button', { name: 'Visão geral', exact: true });
  const analysis = nav.getByRole('button', { name: 'Análise', exact: true });
  await overview.click();
  await expect(page.getByRole('heading', { name: 'Por rotina' })).toBeVisible();
  // Without a segment chosen, values are not added across segments: Débito waits for one.
  await expect(page.getByRole('group', { name: 'Medida por rotina' }).getByRole('button', { name: 'Débito' })).toBeDisabled();
  // Without a filter, lines, documents and batches are the key-figure strip, not repeated here (25/11/2026).
  await expect(page.getByRole('button', { name: /^Documentos: [\d.]+$/ })).toHaveCount(0);

  // The result of the analysis first (26/11/2026): a number opens the Análise with the table that counts it.
  const result = page.getByRole('region', { name: 'Resultado da análise' });
  await result.getByRole('button', { name: 'B1 Documento desbalanceado: 6 documentos' }).click();
  await expect(analysis).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'Tabelas' }).getByRole('button', { name: 'Documentos' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('6 linhas', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remover filtro Teste' }).click();
  await overview.click();
  // History lines are a footnote, not a figure.
  await expect(page.getByText(/linhas? de histórico \(Cont\.Hist\)/)).toBeVisible();

  const bar = page.getByRole('button', { name: /^CTBANFE: [\d.]+ linhas?$/ });
  const lines = numberIn(await bar.getAttribute('aria-label'));
  await bar.click();
  const chip = page.getByRole('region', { name: 'Filtros' }).locator('span', { has: page.getByRole('button', { name: 'Remover filtro Rotina' }) });
  await expect(chip).toContainText('CTBANFE');
  const tables = page.getByRole('navigation', { name: 'Tabelas' });
  await analysis.click();
  await tables.getByRole('button', { name: 'Base' }).click();
  await expect(page.getByText(rowsOf(lines), { exact: true })).toBeVisible();
  // The routine does not apply to the Lotes table: the chip is dimmed with the hint.
  await tables.getByRole('button', { name: 'Lotes' }).click();
  await expect(page.getByText('não se aplica a esta tabela')).toBeVisible();
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByRole('button', { name: 'Remover filtro Rotina' })).toHaveCount(0);

  // Each number of the Visão geral equals the total of the table it opens.
  await overview.click();
  const interventions = page.getByRole('button', { name: /^Lotes com intervenção manual: [\d.]+$/ });
  const interventionCount = numberIn(await interventions.getAttribute('aria-label'));
  expect(Number(interventionCount)).toBeGreaterThan(0);
  await interventions.click();
  await expect(analysis).toHaveAttribute('aria-current', 'page');
  await expect(tables.getByRole('button', { name: 'Lotes' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Lotes com intervenção manual', { exact: true })).toBeVisible();
  await expect(page.getByText(rowsOf(interventionCount), { exact: true })).toBeVisible();

  // An origin number applies the origin filter; under it the documents of the selection open the Documentos table.
  await overview.click();
  const manual = page.getByRole('button', { name: /^Manual: [\d.]+ documentos?$/ });
  const manualCount = numberIn(await manual.getAttribute('aria-label'));
  await manual.click();
  await expect(page.getByRole('button', { name: 'Remover filtro Origem' })).toBeVisible();
  const documents = page.getByRole('button', { name: /^Documentos: [\d.]+$/ });
  // The counts of the selection come from the worker after the chip: wait for them.
  await expect.poll(async () => numberIn(await documents.getAttribute('aria-label'))).toBe(manualCount);
  await documents.click();
  await expect(tables.getByRole('button', { name: 'Documentos' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText(rowsOf(manualCount), { exact: true })).toBeVisible();

  // A day column applies the day filter.
  await overview.click();
  await page.getByRole('button', { name: /^\d{2}\/\d{2}\/\d{4}: [\d.]+ linhas?/ }).first().click();
  await expect(page.getByRole('button', { name: 'Remover filtro Dia' })).toBeVisible();

  // The filter panel (25/11/2026): account by prefix and a minimum value, applied together; Esc closes the panel and
  // gives the focus back to its button; the Base follows (two lines of 50,00 or more with an account starting 211).
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  const filters = page.getByRole('region', { name: 'Filtros' }).getByRole('button', { name: /^Filtros/ });
  await filters.click();
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  await page.getByLabel('Conta (débito ou crédito)').fill('211');
  await page.getByLabel('Valor mínimo (R$)').fill('50,00');
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remover filtro Conta' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Filtros' }).locator('span', { has: page.getByRole('button', { name: 'Remover filtro Valor' }) })).toContainText('a partir de 50,00');
  await page.keyboard.press('Escape');
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await expect(filters).toBeFocused();
  await analysis.click();
  await tables.getByRole('button', { name: 'Base' }).click();
  await expect(page.getByText('2 linhas', { exact: true })).toBeVisible();
  // Account and value look at the lines: the Lotes table ignores them and dims their chips.
  await tables.getByRole('button', { name: 'Lotes' }).click();
  await expect(page.getByText('não se aplica a esta tabela')).toHaveCount(2);

  // A date typed key by key: the slashes come by themselves and the filter takes the complete date only.
  await page.getByRole('button', { name: 'Limpar filtros' }).click();
  await filters.click();
  const from = page.getByLabel('Período: de');
  await from.pressSequentially('05052026', { delay: 20 });
  await expect(from).toHaveValue('05/05/2026');
  await expect(page.getByRole('button', { name: 'Remover filtro Período' })).toBeVisible();
  await page.getByRole('button', { name: 'Remover filtro Período' }).click();
  await expect(from).toHaveValue('');
});

test('Integridade da CT2: o filtro Teste com os grupos; cada linha abre o documento num painel por cima da tabela', async ({ page, ct2Files }) => {
  const nav = await analyzeEngine(page, ct2Files);
  const strip = page.getByLabel('Indicadores da análise');
  const figure = async (label: string) => (await strip.locator('div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd').textContent())!;
  const exceptions = Number(await figure('Exceções'));
  const review = Number(await figure('Para conferência'));
  await nav.getByRole('button', { name: 'Análise', exact: true }).click();
  const tables = page.getByRole('navigation', { name: 'Tabelas' });
  // The groups of the Teste filter add up to the strip: Erro and Alerta to Exceções, Conferir com aprovação (I4a and
  // the mixed documents) to Para conferência; the tests without occurrence behind "Mostrar sem ocorrência".
  let list = await testList(page);
  await expect(list.getByRole('group', { name: 'Informativo' })).toBeVisible();
  expect((await groupSum(page, 'Erro')) + (await groupSum(page, 'Alerta'))).toBe(exceptions);
  expect(await groupSum(page, 'Conferir com aprovação')).toBe(review);
  await expect(list.getByRole('group', { name: 'Sem ocorrência' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Mostrar sem ocorrência/ }).click();
  await expect(list.getByRole('group', { name: 'Sem ocorrência' })).toBeVisible();

  // I4a and the mixed documents open their tables with as many rows.
  const i4a = list.getByRole('option', { name: /^I4a / });
  const occurrences = numberIn(await i4a.getAttribute('aria-label'));
  await i4a.click();
  await expect(page.getByText(rowsOf(occurrences), { exact: true })).toBeVisible();
  list = await testList(page);
  const mixed = list.getByRole('option', { name: /^Documentos mistos/ });
  const mixedCount = numberIn(await mixed.getAttribute('aria-label'));
  await mixed.click();
  await expect(tables.getByRole('button', { name: 'Documentos' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('button', { name: 'Remover filtro Origem' })).toBeVisible();
  await expect(page.getByText(rowsOf(mixedCount), { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remover filtro Origem' }).click();

  // The document opens in a side panel over the table (modal at every width): Esc, the backdrop and the close button
  // give the focus back to the row; the table never changes size.
  await (await testList(page)).getByRole('option', { name: /^B1 / }).click();
  const grid = page.locator('[role=table][aria-rowcount]');
  const before = (await grid.boundingBox())!;
  const row = page.locator('[role=row][tabindex="0"]').first();
  await row.click();
  const dialog = page.getByRole('dialog', { name: /^\d{2}\/\d{2}\/\d{4} · lote \d+ · sublote \d+ · documento \d+$/ });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog.getByRole('region', { name: /^Valores/ })).toBeVisible();
  expect((await grid.boundingBox())!.width).toBe(before.width);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeFocused();
  await row.click();
  await expect(dialog).toBeVisible();
  // The focus stays inside the dialog.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await dialog.getByRole('button', { name: 'Fechar o documento' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeFocused();
  // A click on the backdrop closes it too.
  await row.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(10, 300);
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeFocused();

  // "Ver na Base": the lines of the document, as many as the panel says.
  await row.click();
  const total = /^([\d.]+) linhas?$/.exec((await dialog.getByRole('region', { name: 'Linhas' }).getByText(/^[\d.]+ linhas?$/).textContent())!)![1]!;
  await dialog.getByRole('button', { name: 'Ver na Base' }).click();
  await expect(page.getByText('Linhas de um documento')).toBeVisible();
  await expect(page.getByText(rowsOf(total), { exact: true })).toBeVisible();

  // The group of Ocorrências; a row opens its document by keyboard too.
  await tables.getByRole('button', { name: 'Ocorrências' }).click();
  await page.getByRole('combobox', { name: 'Grupo' }).selectOption({ label: 'Conferir com aprovação' });
  await expect(page.getByText(rowsOf(occurrences), { exact: true })).toBeVisible();
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/^I4a · Conferir com aprovação/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();

  // A wide screen: the panel is about 60% of the width, over the table, which keeps its size.
  await page.setViewportSize({ width: 1440, height: 900 });
  const wide = (await grid.boundingBox())!;
  await row.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  const sheet = (await dialog.boundingBox())!;
  expect(sheet.width).toBeGreaterThanOrEqual(800);
  expect(sheet.width).toBeLessThanOrEqual(1100);
  expect((await grid.boundingBox())!.width).toBe(wide.width);
  // The table is as wide as the content and as high as the screen allows.
  expect(wide.width).toBeGreaterThan(1200);
  expect(wide.y + wide.height).toBeGreaterThan(780);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // A phone: the panel takes the whole screen; nothing scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await row.click();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect((await dialog.boundingBox())!.width).toBeCloseTo(390, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('Integridade da CT2: filtro avançado num painel à parte, com E e OU, contagem antes de aplicar, por tabela e salvo; a linha clicada fica destacada', async ({ page, ct2Files }) => {
  const nav = await analyzeEngine(page, ct2Files);
  await nav.getByRole('button', { name: 'Análise', exact: true }).click();
  const tables = page.getByRole('navigation', { name: 'Tabelas' });
  await tables.getByRole('button', { name: 'Base' }).click();
  const all = '1.050 linhas';
  await expect(page.getByText(all, { exact: true })).toBeVisible();

  // (Tipo Lcto igual a "credito" E Cta Credito vazio) OU (Tipo Lcto na lista XYZ)
  await page.getByRole('button', { name: 'Filtro avançado', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Filtro avançado · Base' });
  await expect(panel).toBeVisible();
  await panel.getByRole('combobox', { name: 'Coluna da condição 1 do grupo 1' }).selectOption('f:entryType');
  await panel.getByLabel('Valor da condição 1 do grupo 1', { exact: true }).fill('credito');
  await panel.getByRole('button', { name: 'Adicionar condição ao grupo 1' }).click();
  await panel.getByRole('combobox', { name: 'Coluna da condição 2 do grupo 1' }).selectOption('f:creditAccount');
  await panel.getByRole('combobox', { name: 'Operador da condição 2 do grupo 1' }).selectOption({ label: 'vazio' });
  await panel.getByRole('button', { name: 'Adicionar grupo' }).click();
  await panel.getByRole('combobox', { name: 'Coluna da condição 1 do grupo 2' }).selectOption('f:entryType');
  await panel.getByRole('combobox', { name: 'Operador da condição 1 do grupo 2' }).selectOption({ label: 'na lista' });
  await panel.getByRole('group', { name: 'Valores da condição 1 do grupo 2' }).getByRole('checkbox', { name: /^XYZ/ }).check();
  await panel.getByRole('group', { name: 'Ligar os grupos por' }).getByRole('button', { name: 'OU' }).click();
  await expect(panel.getByText(/^\(Tipo Lcto\s+igual a “credito” E Cta Credito\s+vazio\) OU \(Tipo Lcto\s+na lista \(XYZ\)\)$/)).toBeVisible();
  // The rows that pass, counted by the worker before applying.
  const count = panel.locator('p', { hasText: /linhas? da tabela passam?/ });
  await expect(count).toBeVisible();
  const passing = (await count.locator('strong').textContent())!;
  expect(Number(passing.replace(/\./g, ''))).toBeGreaterThan(0);
  // Saved in this browser, then applied: the chip names the conditions and the table has those rows.
  await panel.getByRole('textbox', { name: 'Nome do filtro a salvar' }).fill('Créditos sem conta C');
  await panel.getByRole('button', { name: 'Salvar filtro' }).click();
  await expect(panel.getByRole('status')).toHaveText('Filtro “Créditos sem conta C” salvo neste navegador.');
  await panel.getByRole('button', { name: 'Aplicar filtro' }).click();
  await expect(panel).toHaveCount(0);
  const chip = page.getByRole('button', { name: /^Editar o filtro avançado:/ });
  await expect(chip).toHaveText('Filtro avançado: 3 condições');
  await expect(page.getByText(rowsOf(passing), { exact: true })).toBeVisible();

  // Each table keeps its own filter: Documentos has none; back on the Base, it applies again.
  await tables.getByRole('button', { name: 'Documentos' }).click();
  await expect(chip).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Filtro avançado', exact: true })).toHaveAttribute('title', /Também há filtro avançado em: Base/);
  await tables.getByRole('button', { name: 'Base' }).click();
  await expect(page.getByText(rowsOf(passing), { exact: true })).toBeVisible();

  // Removed, every row is back; the saved filter brings it again.
  await page.getByRole('button', { name: 'Remover filtro avançado' }).click();
  await expect(page.getByText(all, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Filtro avançado', exact: true }).click();
  await panel.getByRole('button', { name: 'Usar o filtro Créditos sem conta C' }).click();
  await expect(panel.getByRole('checkbox', { name: /^XYZ/ })).toBeChecked();
  await panel.getByRole('button', { name: 'Aplicar filtro' }).click();
  await expect(page.getByText(rowsOf(passing), { exact: true })).toBeVisible();
  // An incomplete condition cannot be applied and says what is missing.
  await chip.click();
  await panel.getByRole('button', { name: 'Adicionar condição ao grupo 2' }).click();
  await panel.getByRole('combobox', { name: 'Coluna da condição 2 do grupo 2' }).selectOption('f:amount');
  await panel.getByRole('combobox', { name: 'Operador da condição 2 do grupo 2' }).selectOption({ label: 'maior que' });
  await panel.getByLabel('Valor da condição 2 do grupo 2', { exact: true }).fill('12.34');
  await expect(panel.getByText(/: use o formato 1\.234,56\.$/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Aplicar filtro' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.getByText(rowsOf(passing), { exact: true })).toBeVisible();

  // The row clicked stays highlighted after its document panel closes.
  const rows = page.locator('[role=row][tabindex="0"]');
  await rows.nth(1).click();
  const dialog = page.getByRole('dialog', { name: /^\d{2}\/\d{2}\/\d{4} · lote \d+ · sublote \d+ · documento \d+$/ });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'false');
  // The mark of the selection (a bar on the left edge, over the colour of the row); not on the other rows.
  const mark = (n: number) => rows.nth(n).evaluate((r) => getComputedStyle(r).boxShadow);
  expect(await mark(1)).toMatch(/inset/);
  expect(await mark(0)).toBe('none');
  // Another table, filter or sort: no row is selected.
  await tables.getByRole('button', { name: 'Documentos' }).click();
  await expect(page.locator('[role=row][aria-selected=true]')).toHaveCount(0);
});

test('Integridade da CT2: o plano de contas vai na lista com a extração; a Leitura o mostra e a Análise traz o C1', async ({ page, ct2Files }) => {
  await page.goto('');
  await chooseModule(page, CT2);
  // The chart first: it is recognized by its header, in any position, without the notice of another analysis.
  await page.locator('input[type=file]').first().setInputFiles([ct2Files.chart, ct2Files.chartCases]);
  await expect(page.getByText('plano-de-contas.xlsx', { exact: true })).toBeVisible();
  await expect(page.getByText(/parece ser/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Analisar' }).click();
  const nav = page.getByRole('navigation', { name: 'Visões' });
  await expect(nav).toBeVisible({ timeout: 60_000 });
  await openView(page, 'Leitura');
  await showReadingDetails(page);
  await expect(page.getByRole('heading', { name: 'Plano de contas — plano-de-contas.xlsx' })).toBeVisible();
  await expect(page.getByText('Contas — aba “Plano de Contas”')).toBeVisible();
  await expect(page.getByText('Plano de contas legível')).toBeVisible();
  await nav.getByRole('button', { name: 'Análise', exact: true }).click();
  // The count opens Ocorrências with as many rows, each with its reason.
  await (await testList(page)).getByRole('option', { name: 'C1 Centro de custo obrigatório não informado: 7 linhas' }).click();
  await expect(page.getByRole('navigation', { name: 'Tabelas' }).getByRole('button', { name: 'Ocorrências' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('7 linhas', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Conta C 31101001 exige centro de custo; C Custo Crd vazio', exact: true }).first()).toBeAttached();
});

test('configuração da CT2: aba própria, chave própria no computador e reprocessamento', async ({ page, ct2Files }) => {
  await page.goto('');
  await chooseModule(page, CT2);
  await page.locator('input[type=file]').first().setInputFiles([ct2Files.clean]);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name: 'Análise', exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  // The tab of the open tool comes selected.
  await expect(page.getByRole('tab', { name: CT2 })).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('Ligar I5').uncheck();
  await page.getByRole('button', { name: 'Salvar configuração' }).click();
  await expect(page.getByText('Configuração salva neste computador.')).toBeVisible();
  expect(await idb(page, 'analyzerConfig:ct2Integrity')).toMatchObject({ schemaVersion: 6, tests: { I5: { enabled: false } } });
  await expect(page.getByText('1 diferença em relação ao padrão.')).toBeVisible();
  await page.getByRole('button', { name: 'Reprocessar com esta configuração' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name: 'Análise', exact: true })).toBeVisible({ timeout: 60_000 });
  // The other tab keeps the CFGR700 rules, untouched.
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await page.getByRole('tab', { name: CFGR700 }).click();
  await expect(page.getByText('Configuração padrão CT2, sem alterações.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await page.getByRole('tab', { name: CT2 }).click();
  await expect(page.getByText('1 diferença em relação ao padrão.')).toBeVisible();
});

test('arquivo com mais de uma aba: escolha da aba na lista; com duas abas da análise, pede a escolha antes de analisar', async ({ page, ct2Files }) => {
  await page.goto('');
  await chooseModule(page, CT2);
  await page.locator('input[type=file]').first().setInputFiles([ct2Files.twoSheets]);
  const select = page.getByLabel('Aba de ct2-duas-abas.xlsx');
  await expect(select).toHaveValue('');
  await expect(page.getByText('Mais de uma aba parece ser desta análise (Copia, SCACKST0.XML). Escolha a aba a analisar.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analisar' })).toBeDisabled();
  await select.selectOption('SCACKST0.XML');
  await expect(page.getByText(/Mais de uma aba parece ser/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name: 'Análise', exact: true })).toBeVisible({ timeout: 60_000 });
  await openView(page, 'Leitura');
  await showReadingDetails(page);
  await expect(page.getByText('Reconciliação de linhas — aba “SCACKST0.XML”')).toBeVisible();
});

test('arquivo de outra análise: avisa, oferece a troca e mantém a lista', async ({ page, files, ct2Files }) => {
  await page.goto('');
  await chooseModule(page, CT2);
  await page.locator('input[type=file]').first().setInputFiles([files.august]);
  await expect(page.getByText(`Este arquivo parece ser ${CFGR700}: agosto.xlsx.`)).toBeVisible();
  // The notice never blocks.
  await expect(page.getByRole('button', { name: 'Analisar' })).toBeEnabled();
  await page.getByRole('button', { name: `Mudar para ${CFGR700}` }).click();
  await expect(page.getByRole('navigation', { name: 'Trilha' }).getByText(CFGR700, { exact: true })).toBeVisible();
  await expect(page.getByText('agosto.xlsx', { exact: true })).toBeVisible();
  await expect(page.getByText(/parece ser/)).toHaveCount(0);

  // And the other way round.
  await page.locator('input[type=file]').first().setInputFiles([ct2Files.clean]);
  await expect(page.getByText(`Este arquivo parece ser ${CT2}: ct2-b.xlsx.`)).toBeVisible();
});

test('trilha no topo; a análise fica aberta ao voltar às ferramentas e termina ao abrir outra', async ({ page, files }) => {
  await analyze(page, [files.august]);
  const trail = page.getByRole('navigation', { name: 'Trilha' });
  await expect(trail.getByText(CFGR700, { exact: true })).toBeVisible();
  await expect(trail.getByText(/^1 arquivo /)).toBeVisible();
  await trail.getByRole('button', { name: 'Ferramentas' }).click();
  await expect(page.getByText('Análise aberta')).toBeVisible();
  // The same tool comes back as it was.
  await page.getByRole('button', { name: CFGR700, exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' })).toBeVisible();
  // Another tool ends the analysis, after asking.
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).first().click();
  await page.getByRole('button', { name: CT2, exact: true }).click();
  await page.getByRole('dialog', { name: `Abrir ${CT2}?` }).getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByText('Análise aberta')).toBeVisible();
  await page.getByRole('button', { name: CT2, exact: true }).click();
  await confirmDialog(page, `Abrir ${CT2}?`, 'Descartar e abrir');
  await expect(page.getByText('Nenhum arquivo selecionado')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Visões' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Analisar' })).toBeDisabled();
  await page.getByRole('navigation', { name: 'Trilha' }).getByRole('button', { name: 'Ferramentas' }).click();
  await expect(page.getByText('Análise aberta')).toHaveCount(0);
});

test('última análise usada: gravada ao analisar e marcada no cartão; valor desconhecido não marca nada', async ({ page, files }) => {
  await page.goto('');
  await expect(page.getByText('Última usada')).toHaveCount(0);
  await idb(page, 'lastModule', 'ct2Integrity');
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: CT2 }).getByText('Última usada')).toBeVisible();
  await idb(page, 'lastModule', 'xyz');
  await page.reload();
  await expect(page.getByText('Última usada')).toHaveCount(0);
  await analyze(page, [files.august]);
  expect(await idb(page, 'lastModule')).toBe('cfgr700');
});

test('configuração salva pela versão 1.0.0 é migrada para a chave do módulo, sem perda', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('button', { name: CFGR700, exact: true })).toBeVisible();
  await idb(page, 'analyzerConfig', { ...defaultConfig(), balanceToleranceCents: 5, calendar: { holidays: ['07/09/2026'] } });
  await page.reload();
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await expect(page.getByText('2 diferenças em relação ao padrão CT2.')).toBeVisible();
  expect(await idb(page, 'analyzerConfig:cfgr700')).toMatchObject({ balanceToleranceCents: 5, calendar: { holidays: ['07/09/2026'] } });
  expect(await idb(page, 'platformConfig')).toEqual({ schemaVersion: 1, holidays: ['07/09/2026'] });
  // The key of version 1.0.0 stays, so a tab still open with that version keeps the same rules.
  expect(await idb(page, 'analyzerConfig')).toMatchObject({ balanceToleranceCents: 5 });
});

test('cópia de segurança da versão 1.0.0 é restaurada sem perda', async ({ page }) => {
  await page.goto('');
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await page.getByRole('tab', { name: 'Geral' }).click();
  await page.getByLabel('Arquivo da cópia de segurança').setInputFiles('tests/synthetic/backups/backup-v1.json');
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click();
  await expect(page.getByText(/Cópia restaurada/)).toBeVisible();
  await page.getByRole('tab', { name: CFGR700 }).click();
  await expect(page.getByText('3 diferenças em relação ao padrão CT2.')).toBeVisible();
  expect(await idb(page, 'platformConfig')).toEqual({ schemaVersion: 1, holidays: ['07/09/2026', '12/10/2026'] });
});

test('cópia de segurança restaurada depois de carregar um arquivo (sem análise na memória)', async ({ page, files }) => {
  await page.goto('');
  await chooseModule(page);
  // Loading a file starts the worker (the probe of the first rows): the restore must not depend on a loaded analysis.
  await page.locator('input[type=file]').first().setInputFiles([files.august]);
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await page.getByRole('tab', { name: 'Geral' }).click();
  await page.getByLabel('Arquivo da cópia de segurança').setInputFiles('tests/synthetic/backups/backup-v1.json');
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click();
  await expect(page.getByText(/Cópia restaurada/)).toBeVisible();
  await page.getByRole('tab', { name: CFGR700 }).click();
  await expect(page.getByText('3 diferenças em relação ao padrão CT2.')).toBeVisible();
});

test('Conciliador: aceita qualquer extensão; Analisar desabilitado sem perfil e habilitado depois de importar o perfil na Configuração', async ({ page }, testInfo) => {
  // A synthetic spool page header (no real data) with an extension of the Protheus spool, and the synthetic profile.
  const spoolPath = testInfo.outputPath('GPER040.##R');
  writeFileSync(spoolPath, '\u001b@\u0002*****\r\n* EMPRESA X   SIGA /GPER040/v.12   Pagina: 1 *\r\n*****\r\n\f');
  const profilePath = testInfo.outputPath('perfil-sintetico.json');
  writeFileSync(profilePath, JSON.stringify(payrollProfileFile()));
  const brokenPath = testInfo.outputPath('perfil-invalido.json');
  const broken = payrollProfileFile();
  broken.accounts.push({ ...broken.accounts[0]! });
  writeFileSync(brokenPath, JSON.stringify(broken));

  await page.goto('');
  await chooseModule(page, CONC);
  await expect(page.getByText(/^Prévia/)).toHaveCount(0);
  await expect(page.getByText(/TXT do spool, PDF, XML ou XLSX exportados do Protheus/)).toBeVisible();
  await page.locator('input[type=file]').first().setInputFiles([spoolPath]);
  await expect(page.getByText('GPER040.##R')).toBeVisible();
  const analyzeButton = page.getByRole('button', { name: 'Analisar' });
  await expect(analyzeButton).toBeDisabled();
  await expect(page.getByText('Monte ou importe o perfil de contas na Configuração')).toBeVisible();

  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await expect(page.getByRole('tab', { name: CONC })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Perfil sem contas: monte o perfil abaixo ou importe o arquivo JSON para analisar.')).toBeVisible();
  // An invalid profile goes through the same schema: errors in Portuguese, by field; nothing changes.
  await page.getByLabel('Arquivo do perfil de contas (JSON)').setInputFiles(brokenPath);
  await expect(page.getByText(/não é um perfil válido do Conciliador/)).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'accounts.3.account' })).toContainText('Conta repetida');
  await page.getByLabel('Arquivo do perfil de contas (JSON)').setInputFiles(profilePath);
  await expect(page.getByText(/carregado no rascunho \(3 contas\)/)).toBeVisible();
  await page.getByRole('button', { name: 'Salvar configuração' }).click();
  await expect(page.getByText('Configuração salva neste computador.')).toBeVisible();
  await expect(page.getByText('Perfil com 3 contas.')).toBeVisible();
  expect(await idb(page, 'analyzerConfig:reconciliation')).toMatchObject({ schemaVersion: 1, profiles: { payroll: { accounts: [{ tickMark: '#01' }, { tickMark: '#02' }, { tickMark: '#03' }] } } });
  // The exported profile is the file format of the import: version, profile, then the profile itself.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar perfil (JSON)' }).click();
  const exported = JSON.parse(readFileSync(await (await download).path(), 'utf8')) as unknown;
  expect(exported).toEqual(payrollProfileFile());

  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(analyzeButton).toBeEnabled();
  await expect(page.getByText('Monte ou importe o perfil de contas na Configuração')).toHaveCount(0);
  // The platform dispatches to the module: a GPER040 without a ledger leaves nothing to reconcile.
  await analyzeButton.click();
  await expect(page.getByText(/^A análise precisa de ao menos um razão \(CTBR400\) e uma folha \(GPER040\)/)).toBeVisible({ timeout: 60_000 });
});

test('Conciliador: o perfil montado na Configuração, campo a campo, sem JSON; salvo, habilita Analisar', async ({ page }, testInfo) => {
  const spoolPath = testInfo.outputPath('GPER040.##R');
  writeFileSync(spoolPath, '\u001b@\u0002*****\r\n* EMPRESA X   SIGA /GPER040/v.12   Pagina: 1 *\r\n*****\r\n\f');
  await page.goto('');
  await chooseModule(page, CONC);
  await page.locator('input[type=file]').first().setInputFiles([spoolPath]);
  await expect(page.getByRole('button', { name: 'Analisar' })).toBeDisabled();
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await expect(page.getByText('Nenhuma conta no perfil.')).toBeVisible();
  const save = page.getByRole('button', { name: 'Salvar configuração' });

  // 1. An account of verbas: the new account opens with the focus on its code; what is missing shows by field.
  await page.getByRole('button', { name: 'Adicionar conta' }).click();
  let account = page.getByRole('group', { name: 'Dados da conta 1 (sem código)' });
  await expect(account.getByLabel(/^Código da conta/)).toBeFocused();
  await expect(account.getByText('Não pode ficar vazio.').first()).toBeVisible();
  await expect(page.getByText(/problemas? no perfil; corrija para salvar/)).toBeVisible();
  await expect(save).toBeDisabled();
  await page.keyboard.type('9.9.1.0.10.02');
  account = page.getByRole('group', { name: 'Dados da conta 9.9.1.0.10.02' });
  await account.getByLabel(/^Nome da conta/).fill('Contribuição a recolher (sintética)');
  await account.getByLabel('Código da verba 1').fill('b20');
  await expect(account.getByLabel('Código da verba 1')).toHaveValue('B20');
  await account.getByLabel('Coluna na folha da verba 1').selectOption('D');
  await account.getByRole('button', { name: 'Adicionar verba' }).click();
  await expect(account.getByLabel('Código da verba 2')).toBeFocused();
  await page.keyboard.type('7AB');
  await account.getByLabel('Sinal da verba 2').selectOption({ label: '− subtrai' });
  await expect(page.getByText(/problemas? no perfil/)).toHaveCount(0);

  // 2. The net-pay account, by mode: its verba in capitals.
  await page.getByLabel('Modo da nova conta').selectOption({ label: 'Padrão A — líquido da folha (salários a pagar)' });
  await page.getByRole('button', { name: 'Adicionar conta' }).click();
  await page.keyboard.type('9.9.1.0.10.01');
  account = page.getByRole('group', { name: 'Dados da conta 9.9.1.0.10.01' });
  await account.getByLabel(/^Nome da conta/).fill('Salários a pagar (sintética)');
  await account.getByRole('textbox', { name: /^Verba do líquido/ }).fill('x99');

  // 3. A duplicate comes without the code (another account) and is removed again.
  await page.getByRole('button', { name: 'Duplicar a conta 9.9.1.0.10.01' }).click();
  await expect(page.getByRole('group', { name: 'Dados da conta 3 (sem código)' }).getByLabel(/^Código da conta/)).toBeFocused();
  await page.getByRole('button', { name: 'Remover a conta 3 (sem código)' }).click();
  await expect(page.getByRole('button', { name: 'Adicionar conta' })).toBeFocused();

  // 4. A provision account brings the provision reports; without the end text, a warning by field.
  await page.getByLabel('Modo da nova conta').selectOption({ label: 'Padrão B — provisão de férias ou 13º' });
  await page.getByRole('button', { name: 'Adicionar conta' }).click();
  await page.keyboard.type('9.9.1.0.30.01');
  account = page.getByRole('group', { name: 'Dados da conta 9.9.1.0.30.01' });
  await account.getByLabel(/^Nome da conta/).fill('Provisão de férias (sintética)');
  await account.getByLabel(/^Coluna do relatório/).selectOption('TOTAL FERIAS');
  await account.getByLabel(/^Verbas da provisão do mês/).fill('p01\np02');
  await account.getByLabel(/^Verbas da baixa por férias/).fill('P11');
  await account.getByLabel(/^Verbas da baixa por rescisão/).fill('P21');
  await account.getByLabel(/^Verbas da baixa por rescisão/).blur();
  await expect(page.getByText('Relatórios de provisão › Texto de fim dos relatórios:')).toBeVisible();
  await page.locator('summary', { hasText: 'Relatórios de provisão' }).click();
  await page.getByLabel(/^Texto de fim dos relatórios/).fill('FIM DO RELATORIO DE EXEMPLO');
  await expect(page.getByText('Relatórios de provisão › Texto de fim dos relatórios:')).toHaveCount(0);

  // 5. The ledger: the batch of the payroll integration by the start of its key.
  await page.locator('summary', { hasText: 'Razão (CTBR400)' }).click();
  await page.getByRole('button', { name: 'Adicionar classe de lote' }).click();
  await expect(page.getByLabel('Classe do lote 1')).toBeFocused();
  await expect(page.getByText(/Razão \(CTBR400\) · 1 problema/)).toBeVisible();
  await page.getByLabel('Começo da chave do lote 1').fill('000777');

  await save.click();
  await expect(page.getByText('Configuração salva neste computador.')).toBeVisible();
  await expect(page.getByText('Perfil com 3 contas.')).toBeVisible();
  expect(await idb(page, 'analyzerConfig:reconciliation')).toEqual({
    schemaVersion: 1,
    profiles: {
      payroll: {
        payrollReport: { scope: { level: 'groupOfCompanies', contractType: 'Todos' }, netPayCode: 'ZZZ' },
        provisionReports: {
          scope: 'groupOfCompanies',
          reversalMarker: ' NEG ',
          endMarker: 'FIM DO RELATORIO DE EXEMPLO',
          vacation: { columns: ['VALOR', 'ADICIONAIS', '1/3 CONSTIT.', 'TOTAL FERIAS', 'I.N.S.S.', 'F.G.T.S', 'TOT.ENCARGOS', 'TOTAL GERAL'] },
          thirteenth: { columns: ['VALOR', 'ADICIONAIS', '1o PARCELA', 'TOTAL 13o', 'I.N.S.S.', 'F.G.T.S', 'TOT.ENCARGOS', 'TOTAL GERAL'] },
        },
        ledger: { batchClasses: [{ id: 'integration', label: 'Integração da folha', match: { prefix: '000777' } }], verbaFromHistory: '^(?<code>[0-9A-Z]{3}) ' },
        settlementSearch: { maxCandidates: 40 },
        accounts: [
          {
            account: '9.9.1.0.10.02',
            name: 'Contribuição a recolher (sintética)',
            naturalSide: 'C',
            tickMark: '#01',
            mode: 'verbas',
            verbas: [
              { code: 'B20', sign: 1, column: 'D' },
              { code: '7AB', sign: -1 },
            ],
          },
          { account: '9.9.1.0.10.01', name: 'Salários a pagar (sintética)', naturalSide: 'C', tickMark: '#02', mode: 'netPay', netPayCode: 'X99' },
          {
            account: '9.9.1.0.30.01',
            name: 'Provisão de férias (sintética)',
            naturalSide: 'C',
            tickMark: '#03',
            mode: 'provision',
            report: 'vacation',
            column: 'TOTAL FERIAS',
            verbas: { accrual: ['P01', 'P02'], vacationRelease: ['P11'], terminationRelease: ['P21'] },
          },
        ],
      },
    },
  });
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Analisar' })).toBeEnabled();
});

test('Conciliador: o modelo do perfil é baixado (sintético, com a nota em português) e importado de volta sem problemas', async ({ page }) => {
  await page.goto('');
  await chooseModule(page, CONC);
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar modelo do perfil' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('modelo-perfil-conciliador-folha.json');
  const path = await file.path();
  const template = JSON.parse(readFileSync(path, 'utf8')) as { $comment: string; schemaVersion: number; accounts: { mode: string }[] };
  expect(template.$comment).toMatch(/^Modelo do perfil Folha do Conciliador/);
  expect(template.schemaVersion).toBe(1);
  expect(template.accounts.map((a) => a.mode)).toEqual(['netPay', 'verbas', 'provision']);
  await page.getByLabel('Arquivo do perfil de contas (JSON)').setInputFiles(path);
  await expect(page.getByText(/carregado no rascunho \(3 contas\)/)).toBeVisible();
  await expect(page.getByText(/^Avisos? do perfil/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Salvar configuração' }).click();
  await expect(page.getByText('Perfil com 3 contas.')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Provisão de férias (exemplo)' })).toBeVisible();
});

/**
 * Writes the synthetic session of the screens (tests/synthetic/reconciliationSession.ts) and imports its profile. With
 * `pdf`, the GPER040 and the real ledger go as PDF (tests/synthetic/pdfFixture.ts; the ledger spread, as the PDFs of the
 * provisions are printed), next to the real ledger in TXT.
 */
async function concSession(page: Page, testInfo: { outputPath: (name: string) => string }, pdf = false) {
  const { fx, real, preEntry } = screenFixture();
  const session = sessionFiles(fx, [
    { format: 'text', fixture: real, name: 'CTBR400-real.__r' },
    { format: 'xml', fixture: preEntry, name: 'CTBR400-pre.xml' },
  ]);
  const asPdf = pdf ? [{ name: 'GPER040.pdf', bytes: spoolPdf(session[0]!.bytes) }, session[1]!, { name: 'CTBR400-real.pdf', bytes: spoolPdf(session[1]!.bytes, { spread: 1.1 }) }, session[2]!] : session;
  const files = asPdf.map((f) => {
    const path = testInfo.outputPath(f.name);
    writeFileSync(path, f.bytes);
    return path;
  });
  const profilePath = testInfo.outputPath('perfil-sintetico.json');
  writeFileSync(profilePath, JSON.stringify(profileWithStatuses(fx.profile)));
  await page.goto('');
  await chooseModule(page, CONC);
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await page.getByLabel('Arquivo do perfil de contas (JSON)').setInputFiles(profilePath);
  await page.getByRole('button', { name: 'Salvar configuração' }).click();
  await expect(page.getByText('Perfil com 3 contas.')).toBeVisible();
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await page.locator('input[type=file]').first().setInputFiles(files);
  await page.getByRole('button', { name: 'Analisar' }).click();
  const nav = page.getByRole('navigation', { name: 'Visões' });
  await expect(nav).toBeVisible({ timeout: 60_000 });
  return nav;
}

test('Conciliador: lê a folha e o razão em PDF (pdf.js do próprio app, sem rede), iguais ao TXT (V-1, V-3)', async ({ page }, testInfo) => {
  const nav = await concSession(page, testInfo, true);
  await openView(page, 'Leitura');
  await expect(page.getByRole('heading', { name: 'Integridade confirmada' })).toBeVisible();
  await showReadingDetails(page);
  await expect(page.getByText('GPER040 · PDF')).toBeVisible();
  await expect(page.getByText('CTBR400 · PDF')).toBeVisible();
  await expect(page.getByText('V-1 · PDF: todo caractere monoespaçado na grade')).toBeAttached();
  await expect(page.getByText(/1 par de arquivos do mesmo relatório com leituras iguais/)).toBeAttached();
  await nav.getByRole('button', { name: 'Contas', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Contas do perfil' })).toBeVisible();
});

test('Conciliador: lê folha e razão, reconcilia a leitura, visão geral por conta, ponte no painel lateral, análise e justificativas', async ({ page }, testInfo) => {
  const nav = await concSession(page, testInfo);
  // Leitura: one green line; its details have the two kinds of file side by side and the board of invariants.
  await openView(page, 'Leitura');
  await expect(page.getByRole('heading', { name: 'Integridade confirmada' })).toBeVisible();
  await showReadingDetails(page);
  await expect(page.getByRole('heading', { name: 'Quadro de invariantes' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Folha de pagamento (GPER040)' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Razão analítico (CTBR400)' })).toBeVisible();
  await expect(page.getByText('CTBR400 · XML (SpreadsheetML)')).toBeVisible();
  const figures = page.getByLabel('Indicadores da análise');
  await expect(figures).toContainText('Verbas sem integração (F1c)');
  await expect(figures).toContainText('10/2026');

  // Visão geral: a number opens the table behind it in the Análise (the criterion of the account: two verbas).
  await nav.getByRole('button', { name: 'Contas', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Contas do perfil' })).toBeVisible();
  await page.getByRole('button', { name: /^Esperado da conta 9\.9\.1\.0\.10\.02: / }).click();
  await expect(page.getByRole('navigation', { name: 'Tabelas' }).getByRole('button', { name: 'Folha' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('2 linhas', { exact: true })).toBeVisible();
  await expect(page.getByText('conta 9.9.1.0.10.02', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remover filtro da conciliação' }).click();

  // Side panel of an account: the bridge closes, the settlement was identified, the text of the criterion.
  await nav.getByRole('button', { name: 'Contas', exact: true }).click();
  await page.getByRole('button', { name: 'Abrir a conta 9.9.1.0.10.02' }).click();
  const dialog = page.getByRole('dialog', { name: /^Conta 9\.9\.1\.0\.10\.02 · / });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('A ponte fecha')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Baixa do saldo anterior (F3): Identificada' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Copiar o texto do critério' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Visão geral (26/11/2026): the findings by severity under the accounts; the F1c of the net pay account (the
  // provento posted by hand) opens Achados with the Teste filter on it.
  await nav.getByRole('button', { name: 'Contas', exact: true }).click();
  await page.getByRole('region', { name: 'Achados por gravidade' }).getByRole('button', { name: 'F1c Verba da folha sem integração na conta: 1 ocorrência' }).click();
  await expect(nav.getByRole('button', { name: 'Tabelas', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'Tabelas' }).getByRole('button', { name: 'Achados' })).toHaveAttribute('aria-current', 'page');
  await expect(testButton(page)).toHaveAttribute('aria-label', 'Teste: F1c Verba da folha sem integração na conta: 1 ocorrência');
  await expect(page.getByText('1 linha', { exact: true })).toBeVisible();
  // The same through the Teste filter of the bar.
  await page.getByRole('button', { name: 'Remover filtro Teste' }).click();
  await (await testList(page)).getByRole('option', { name: 'F1c Verba da folha sem integração na conta: 1 ocorrência' }).click();
  await expect(page.getByText('1 linha', { exact: true })).toBeVisible();
  // The row opens its account, with the way to the keys without integration.
  await page.locator('[role=row][tabindex="0"]').first().click();
  const account = page.getByRole('dialog', { name: /^Conta 9\.9\.1\.0\.10\.01 · / });
  await expect(account).toBeVisible();
  await account.getByRole('button', { name: 'Ver na tabela de integração' }).click();
  await expect(page.getByRole('navigation', { name: 'Tabelas' }).getByRole('button', { name: 'Integração' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('conta 9.9.1.0.10.01 · sem integração', { exact: true })).toBeVisible();

  // Justificativas: free text and the situation of the user's workpaper, saved on this computer.
  // It is written in the detail of the account, with the bridge in sight; what is not saved is kept and marked.
  await nav.getByRole('button', { name: 'Contas', exact: true }).click();
  await page.getByRole('button', { name: 'Justificar a conta 9.9.1.0.10.01' }).click();
  const first = page.getByRole('dialog', { name: /^Conta 9\.9\.1\.0\.10\.01 · / });
  await first.getByRole('textbox', { name: 'Justificativa da conta 9.9.1.0.10.01' }).fill('Verba lançada manualmente e compensada no mês.');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Não salva', { exact: true })).toBeVisible();
  await nav.getByRole('button', { name: 'Tabelas', exact: true }).click();
  await nav.getByRole('button', { name: 'Contas', exact: true }).click();
  await page.getByRole('button', { name: 'Editar a conta 9.9.1.0.10.01' }).click();
  await expect(first.getByRole('textbox', { name: 'Justificativa da conta 9.9.1.0.10.01' })).toHaveValue('Verba lançada manualmente e compensada no mês.');
  await first.getByLabel('Situação no papel de trabalho').selectOption('Conciliado');
  await first.getByRole('button', { name: 'Salvar justificativa' }).click();
  await expect(first.getByText('Justificativa salva neste computador.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('table', { name: 'Contas do perfil' }).getByText('Conciliado', { exact: true })).toBeVisible();
  expect(await idb(page, 'reconciliationJustifications')).toMatchObject({
    schemaVersion: 1,
    items: { '202610|9.9.1.0.10.01': { period: '202610', account: '9.9.1.0.10.01', text: 'Verba lançada manualmente e compensada no mês.', status: 'Conciliado' } },
  });

  // Exportação (step 6): the workpaper tied out by formulas; every account of the Resumo "Confere" in the evaluator, with
  // the justification just saved.
  await nav.getByRole('button', { name: 'Exportação', exact: true }).click();
  await expect(page.getByText('1 conta com justificativa ou situação nesta competência', { exact: false })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Gerar planilha/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Conciliador_Folha_2026-10_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const path = testInfo.outputPath('conciliador.xlsx');
  await file.saveAs(path);
  const book = await Workbook.read(new Blob([readFileSync(path)]));
  expect([...book.sheets.keys()]).toEqual(['Resumo', 'Criterios', 'Folha_Escopo', 'Folha_Filial', 'Integracao', 'Razao', 'Ponte', 'Rastreabilidade']);
  const rows: { account: unknown; status: unknown; justification: unknown }[] = [];
  for (let r = 7; book.raw('Resumo', `B${r}`)?.v; r++) rows.push({ account: book.value('Resumo', `B${r}`), status: book.value('Resumo', `O${r}`), justification: book.value('Resumo', `N${r}`) });
  expect(rows.map((x) => x.account)).toEqual(['9.9.1.0.10.01', '9.9.1.0.10.02', '9.9.1.0.20.01']);
  expect(rows.map((x) => x.status)).toEqual(['Confere', 'Confere', 'Confere']);
  expect(rows[0]!.justification).toBe('Verba lançada manualmente e compensada no mês.');
  await expect(page.getByText(/^Planilha gerada em/)).toBeVisible();
});

test('Plano de contas: filtro avançado com E e OU sobre as colunas da tabela, como na CT2; cada tabela guarda o seu', async ({ page }, testInfo) => {
  const csv = testInfo.outputPath('plano-sintetico.csv');
  writeFileSync(csv, encodeWindows1252(chartCsv()));
  await page.goto('');
  await chooseModule(page, CHART);
  await page.locator('input[type=file]').first().setInputFiles([csv]);
  await page.getByRole('button', { name: 'Analisar' }).click();
  const nav = page.getByRole('navigation', { name: 'Visões' });
  await expect(nav).toBeVisible({ timeout: 60_000 });
  await nav.getByRole('button', { name: 'Contas', exact: true }).click();
  await expect(page.getByText('39 linhas', { exact: true })).toBeVisible();

  // (Nível igual a 4 E Tipo na lista Analítica) OU (Conta começa com 42)
  await page.getByRole('button', { name: 'Filtro avançado', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Filtro avançado · Plano de contas' });
  await panel.getByRole('combobox', { name: 'Coluna da condição 1 do grupo 1' }).selectOption({ label: 'Nível' });
  await panel.getByLabel('Valor da condição 1 do grupo 1', { exact: true }).fill('4');
  await panel.getByRole('button', { name: 'Adicionar condição ao grupo 1' }).click();
  await panel.getByRole('combobox', { name: 'Coluna da condição 2 do grupo 1' }).selectOption({ label: 'Tipo' });
  await panel.getByRole('combobox', { name: 'Operador da condição 2 do grupo 1' }).selectOption({ label: 'na lista' });
  await panel.getByRole('group', { name: 'Valores da condição 2 do grupo 1' }).getByRole('checkbox', { name: /^Anal/ }).check();
  await panel.getByRole('button', { name: 'Adicionar grupo' }).click();
  await panel.getByRole('combobox', { name: 'Coluna da condição 1 do grupo 2' }).selectOption({ label: 'Conta' });
  await panel.getByRole('combobox', { name: 'Operador da condição 1 do grupo 2' }).selectOption({ label: 'começa com' });
  await panel.getByLabel('Valor da condição 1 do grupo 2', { exact: true }).fill('42');
  await panel.getByRole('group', { name: 'Ligar os grupos por' }).getByRole('button', { name: 'OU' }).click();
  const count = panel.locator('p', { hasText: /linhas? da tabela passam?/ });
  await expect(count).toContainText('de 39');
  const passing = (await count.locator('strong').textContent())!;
  expect(Number(passing)).toBeGreaterThan(2);
  await panel.getByRole('button', { name: 'Aplicar filtro' }).click();
  await expect(page.getByRole('button', { name: /^Editar o filtro avançado:/ })).toHaveText('Filtro avançado: 3 condições');
  await expect(page.getByText(rowsOf(passing), { exact: true })).toBeVisible();
  await expect(page.getByText('filtrado por filtro avançado')).toBeVisible();
  // Another table has its own; back on the accounts, the filter applies again.
  await page.getByRole('button', { name: 'Vínculos CVD', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Editar o filtro avançado:/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Plano de contas', exact: true }).click();
  await expect(page.getByText(rowsOf(passing), { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remover filtro avançado' }).click();
  await expect(page.getByText('39 linhas', { exact: true })).toBeVisible();
});

test('Plano de contas: duas telas (Resultado e Contas, com o filtro Teste e o painel lateral); baixa a planilha quando pedida, sem parâmetros; erro bloqueante impede', async ({ page }, testInfo) => {
  const csv = testInfo.outputPath('plano-sintetico.csv');
  writeFileSync(csv, encodeWindows1252(chartCsv()));
  await page.goto('');
  await chooseModule(page, CHART);
  await expect(page.getByText(/^Prévia/)).toHaveCount(0);
  await page.locator('input[type=file]').first().setInputFiles([csv]);
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.getByRole('button', { name: 'Analisar' }).click();
  const nav = page.getByRole('navigation', { name: 'Visões' });
  await expect(nav).toBeVisible({ timeout: 60_000 });
  // Two views: the result and the table of accounts. The download is at the top: nothing to configure.
  for (const offered of ['Resultado', 'Contas']) await expect(nav.getByRole('button', { name: offered, exact: true })).toBeVisible();
  for (const absent of ['Leitura', 'Visão geral', 'Análise', 'Justificativas', 'Exportação']) await expect(nav.getByRole('button', { name: absent })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Exportar planilha' })).toHaveCount(0);
  // Resultado: the reading and its validations.
  await expect(page.getByText('Integridade confirmada, com 5 alertas')).toBeVisible();
  await page.getByText('Conta analítica com vínculo CVD').click();
  await expect(page.getByRole('cell', { name: '90001001', exact: true })).toBeVisible();
  await page.getByRole('heading', { name: 'Arquivo lido' }).click();
  await expect(page.getByText('ANSI (windows-1252)')).toBeVisible();
  // Nothing is downloaded before the user asks.
  expect(downloads).toBe(0);

  // A bar of the totals opens the table with exactly those accounts.
  await expect(page.getByRole('heading', { name: 'Contas por nível' })).toBeVisible();
  await page.getByRole('button', { name: 'Nível 4: 9 contas' }).click();
  await expect(page.getByText('9 linhas', { exact: true })).toBeVisible();
  const bar = page.getByRole('region', { name: 'Filtros' });
  await expect(bar.getByRole('button', { name: 'Remover filtro Nível' })).toBeVisible();

  // Filtros: complete filters of the accounts, kept from one table to another.
  await bar.getByRole('button', { name: 'Remover filtro Nível' }).click();
  await expect(page.getByText('39 linhas', { exact: true })).toBeVisible();
  await bar.getByRole('button', { name: /^Filtros/ }).click();
  await bar.getByRole('button', { name: 'Analíticas', exact: true }).click();
  await bar.getByRole('button', { name: 'Credoras', exact: true }).click();
  // 21101001, 31101 and 42101001.
  await expect(page.getByText('3 linhas', { exact: true })).toBeVisible();
  await bar.getByLabel('Conta começa com').fill('42');
  await bar.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText('1 linha', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Vínculos CVD', exact: true }).click();
  await expect(page.getByText('1 linha', { exact: true })).toBeVisible();
  await bar.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByText('12 linhas', { exact: true })).toBeVisible();
  // The date typed key by key keeps the year being typed (30/11/2026).
  if ((await bar.getByRole('button', { name: /^Filtros/ }).getAttribute('aria-expanded')) !== 'true') await bar.getByRole('button', { name: /^Filtros/ }).click();
  const existsFrom = bar.getByLabel('Início existência: de');
  await existsFrom.pressSequentially('01012020', { delay: 20 });
  await expect(existsFrom).toHaveValue('01/01/2020');
  await expect(bar.getByRole('button', { name: 'Remover filtro Início existência' })).toBeVisible();
  await bar.getByRole('button', { name: 'Limpar filtros' }).click();
  await page.getByRole('button', { name: 'Plano de contas', exact: true }).click();

  // The width of a column (30/11/2026): the border of the header is dragged; double click goes back to the automatic
  // width; the arrows change it from the keyboard.
  const handle = page.getByRole('separator', { name: 'Largura da coluna Conta', exact: true });
  const header = page.getByRole('columnheader', { name: /^Conta/ }).first();
  const before = (await header.boundingBox())!.width;
  const grip = (await handle.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 120, grip.y + grip.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await header.boundingBox())!.width)).toBe(Math.round(before + 120));
  await expect(page.getByRole('button', { name: 'Larguras automáticas' })).toBeVisible();
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  // The arrow steps 16 CSS pixels: on the screen, 16 × the zoom (100% = 0.8 on a computer screen).
  const scale = await page.evaluate(() => Number.parseFloat(document.documentElement.style.zoom) || 1);
  await expect.poll(async () => Math.round((await header.boundingBox())!.width)).toBe(Math.round(before + 120 - 16 * scale));
  await handle.dblclick();
  await expect.poll(async () => Math.round((await header.boundingBox())!.width)).toBe(Math.round(before));
  await expect(page.getByRole('button', { name: 'Larguras automáticas' })).toHaveCount(0);

  // The download is at the top of every view.
  const fromAnalysis = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar planilha' }).click();
  expect((await fromAnalysis).suggestedFilename()).toBe('Plano_de_Contas_plano-sintetico.xlsx');

  // Contas: the Teste filter lists the validations; one opens its occurrences, a row opens its account.
  const list = await testList(page);
  await list.getByRole('option', { name: 'A02 Conta analítica sem vínculo CVD: 2 ocorrências' }).click();
  await expect(testButton(page)).toHaveAttribute('aria-label', /^Teste: A02 /);
  await expect(page.getByText('2 linhas', { exact: true })).toBeVisible();
  await page.getByRole('row').filter({ hasText: '90001001' }).first().click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('heading', { name: /90001001/ })).toBeVisible();
  await expect(panel.getByText(/^Sem vínculo CVD para esta conta/)).toBeVisible();
  await expect(panel.getByRole('region', { name: 'Controles de lançamento' })).toBeVisible();
  await expect(panel.getByText('1 alerta')).toBeVisible();
  await panel.getByRole('button', { name: '9', exact: true }).click();
  await expect(panel.getByRole('heading', { name: /CONTAS TRANSITÓRIAS/ })).toBeVisible();
  await panel.getByRole('button', { name: 'Ver a estrutura na tabela' }).click();
  await expect(page.getByText('4 linhas', { exact: true })).toBeVisible();
  // Search without accents: the orphan CVD record (A04).
  await page.getByRole('button', { name: 'Ocorrências', exact: true }).click();
  await page.getByPlaceholder(/Buscar/).fill('orfao');
  await expect(page.getByText('1 linha', { exact: true })).toBeVisible();

  await nav.getByRole('button', { name: 'Resultado' }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar planilha' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Plano_de_Contas_plano-sintetico.xlsx');
  const path = testInfo.outputPath('plano.xlsx');
  await file.saveAs(path);
  const data = readWorkbookData(new Uint8Array(readFileSync(path)));
  expect(data.sheets.map((s) => s.name)).toEqual(['Doc-01-Plano de Contas', 'Integridade']);
  expect(data.sheets[0]!.maxRow).toBe(4 + 39);
  await expect(page.getByText(/^Baixada: /)).toBeVisible();
  const again = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar planilha' }).click();
  expect((await again).suggestedFilename()).toBe('Plano_de_Contas_plano-sintetico.xlsx');

  // A file with a blocking error: the account and the line on screen, and no download button.
  const broken = testInfo.outputPath('plano-com-erro.csv');
  writeFileSync(broken, encodeWindows1252(chartCsv({ accounts: withAccount('11103', { sup: '119' }) })));
  await page.getByRole('button', { name: 'Nova análise' }).click();
  await confirmDialog(page, 'Começar uma nova análise?', 'Nova análise');
  await page.getByRole('button', { name: /Remover/ }).first().click();
  await page.locator('input[type=file]').first().setInputFiles([broken]);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await expect(page.getByText('1 verificação bloqueante falhou')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('cell', { name: '11103 · 119' })).toBeVisible();
  await expect(page.getByText('Planilha não gerada: há erro bloqueante')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Baixar/ })).toHaveCount(0);
});
