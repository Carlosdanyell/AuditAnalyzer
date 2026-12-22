/**
 * The screens of docs/INTERFACE.md, driven by accessible names (roles and texts), not by layout: a redesign keeps
 * these tests passing as long as the behaviours stay. Every test also checks that no request leaves the app's
 * origin and that the page throws no error (fixtures.ts).
 */
import { readFileSync } from 'node:fs';
import { defaultConfig } from '../../src/config/schema';
import { runIngestion } from '../../src/worker/ingest/pipeline';
import { LABELS } from '../../src/worker/export/labels';
import { Session } from '../../src/worker/session';
import { resumoMismatches } from '../support/resumoCheck';
import { Workbook } from '../support/xlsxEval';
import { synthBlob } from '../synthetic/cfgr700';
import { EVENTS, KEYS } from '../synthetic/engineFixture';
import { toReportRows } from '../synthetic/logBuilder';
import { PERIODS, analyze, chooseModule, confirmDialog, expect, openView, rowsOf, showReadingDetails, test } from './fixtures';

test('arquivos, processamento e leitura; versão e autoria no rodapé', async ({ page, files }) => {
  await analyze(page, [files.august, files.september]);
  // The analysis opens on the results; the reading is one click away.
  await openView(page, 'Leitura');
  await showReadingDetails(page);
  await expect(page.getByText('Os arquivos são processados neste computador e não são enviados para nenhum servidor.')).toBeVisible();
  await expect(page.getByText('agosto.xlsx').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('setembro.xlsx').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Reconciliação de linhas').first()).toBeVisible();
  await expect(page.getByText(/^AuditAnalyzer \S/)).toBeVisible();
  await expect(page.getByText('Desenvolvido por Carlos Danyell')).toBeVisible();
});

test('cancelar descarta a leitura', async ({ page, bigFile }) => {
  await page.goto('');
  await chooseModule(page);
  await page.locator('input[type=file]').first().setInputFiles(bigFile);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByText('Processamento cancelado. Os dados lidos até aqui foram descartados.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analisar' })).toBeEnabled();
});

test('visão geral: um número abre a tabela da Análise com exatamente aquelas linhas', async ({ page, files }) => {
  await analyze(page, [files.august, files.september]);
  await openView(page, 'Visão geral');
  const row = page.getByRole('row').filter({ has: page.getByText('Excluídos', { exact: true }) }).first();
  const number = row.getByRole('button').last();
  const value = (await number.innerText()).trim();
  await number.click();
  await expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name: 'Análise', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText(rowsOf(value), { exact: true })).toBeVisible();
});

test('análise: o filtro Teste da barra, o resultado da visão geral e a tabela na tela inteira', async ({ page, segregationFiles }) => {
  await analyze(page, segregationFiles);
  // Visão geral (26/11/2026): the result of the analysis first; a number opens the Análise with exactly its rows.
  await openView(page, 'Visão geral');
  await page.getByLabel('Escopo').selectOption({ label: 'Consolidado' });
  const result = page.getByRole('region', { name: 'Resultado da análise' });
  await result.getByRole('button', { name: 'Alteração em lançamento postado: 3 eventos' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name: 'Análise', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('3 linhas', { exact: true })).toBeVisible();
  const teste = page.getByRole('button', { name: /^Teste:/ });
  await expect(teste).toHaveAttribute('aria-label', 'Teste: Alteração em lançamento postado: 3 eventos');
  // No column of tests beside the table: the table takes the width of the content.
  await expect(page.getByRole('complementary', { name: 'Testes' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tirar o filtro de teste' }).click();
  await expect(teste).toHaveAttribute('aria-label', 'Teste: todos os testes');

  // The Teste filter: a list grouped by level; a choice filters the table and shows as a chip.
  await teste.click();
  const list = page.getByRole('listbox', { name: 'Teste' });
  await expect(list.getByRole('group', { name: 'Alerta' })).toBeVisible();
  await list.getByRole('option', { name: 'Alteração em lançamento postado: 3 eventos' }).click();
  await expect(list).toHaveCount(0);
  await expect(page.getByText('3 linhas', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remover filtro Teste' }).click();
  await expect(teste).toHaveAttribute('aria-label', 'Teste: todos os testes');
  // By keyboard: the list opens on "Todos os testes"; arrows move, Enter chooses, Esc closes back on the button.
  await teste.focus();
  await page.keyboard.press('Enter');
  await expect(list.getByRole('option', { name: /^Todos os testes/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Remover filtro Teste' })).toBeVisible();
  await expect(teste).toBeFocused();
  await page.getByRole('button', { name: 'Remover filtro Teste' }).click();
  // The tests without occurrence, behind "Mostrar sem ocorrência".
  await teste.click();
  await page.getByRole('button', { name: /^Mostrar sem ocorrência \(\d+\)$/ }).click();
  await expect(list.getByRole('group', { name: 'Sem ocorrência' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(teste).toBeFocused();
  // The period is a field of the bar, the same as the Visão geral's.
  await expect(page.getByRole('region', { name: 'Filtros' }).getByLabel('Período')).toBeVisible();
  // On a desktop the page does not scroll: the table takes the height left.
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
});

test('visão geral: seletor Geral / Segregado; o total de cada categoria no modo Segregado é igual ao modo Geral', async ({ page, segregationFiles }) => {
  await analyze(page, segregationFiles);
  await openView(page, 'Visão geral');
  await page.getByLabel('Escopo').selectOption({ label: 'Consolidado' });
  await expect(page.getByRole('radio', { name: 'Geral' })).toHaveAttribute('aria-checked', 'true');
  const general: string[][] = [];
  for (const category of ['Excluídos', 'Alterados', 'Desbalanceados', 'Postados']) {
    const row = page.getByRole('row').filter({ has: page.getByText(category, { exact: true }) }).first();
    general.push(await row.locator('td').allInnerTexts());
  }

  await page.getByRole('radio', { name: 'Segregado' }).click();
  await expect(page.getByRole('radio', { name: 'Segregado' })).toHaveAttribute('aria-checked', 'true');
  const byPhase = page.getByRole('table', { name: 'Categorias por fase' });
  const totals = byPhase.getByRole('row').filter({ hasText: 'Total = Geral' });
  await expect(totals).toHaveCount(4);
  for (let i = 0; i < 4; i++) expect(await totals.nth(i).locator('td').allInnerTexts()).toEqual(general[i]);

  await expect(page.getByText(/Exclui campos não alterados = Não/).first()).toBeVisible();
  await expect(page.getByText(/A soma das fases é sempre igual à análise geral\./)).toBeVisible();

  // The exceptions of the posted phase are in the list of the Análise (25/11/2026): each opens the events table with
  // exactly those events; the mode is kept when coming back.
  await openView(page, 'Análise');
  await page.getByRole('button', { name: /^Teste:/ }).click();
  const list = page.getByRole('listbox', { name: 'Teste' });
  await expect(list.getByRole('group', { name: 'Alerta' })).toBeVisible();
  await list.getByRole('option', { name: /^Alteração em lançamento postado: / }).click();
  await expect(page.getByText('3 linhas', { exact: true })).toBeVisible();
  await expect(page.getByText('Alteração em lançamento postado').first()).toBeVisible();
  await openView(page, 'Visão geral');
  await expect(page.getByRole('radio', { name: 'Segregado' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'Geral' }).click();
  await expect(page.getByRole('table', { name: 'Categorias por fase' })).toHaveCount(0);
});

test('visão geral: orientação para alterados sem documento e "Ver no Consolidado" no mesmo período', async ({ page, files }) => {
  await analyze(page, [files.september]);
  await openView(page, 'Visão geral');
  await expect(page.getByText(/carregando também a extração anterior/)).toBeVisible();

  await page.getByRole('button', { name: 'Nova análise' }).click();
  await confirmDialog(page, 'Começar uma nova análise?', 'Nova análise');
  await page.getByRole('button', { name: /Remover/ }).first().click();
  await analyze(page, [files.august, files.september]);
  await openView(page, 'Visão geral');
  await page.getByLabel('Escopo').selectOption({ label: 'setembro.xlsx' });
  await page.getByRole('button', { name: 'Ver no Consolidado (mesmo período)' }).click();
  await expect(page.getByLabel('Escopo')).toHaveValue('2');
  await expect(page.getByLabel('Período')).toContainText('setembro.xlsx');
});

test('justificativas: escrever, exportar a cópia em JSON e importar em outro navegador', async ({ page, files, browser, baseURL }, testInfo) => {
  await analyze(page, [files.august, files.september]);
  await openView(page, 'Justificativas');
  await page.getByRole('row').filter({ hasText: KEYS.D3 }).first().click();
  await page.getByLabel('Texto da justificativa').fill('Lançamento duplicado (teste de ponta a ponta).');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Justificativa salva neste computador.')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar cópia em JSON' }).click();
  const json = testInfo.outputPath('justificativas.json');
  await (await download).saveAs(json);
  const saved = JSON.parse(readFileSync(json, 'utf8')) as { justifications: { documentKey: string; text: string }[] };
  expect(saved.justifications).toEqual([expect.objectContaining({ documentKey: KEYS.D3, text: 'Lançamento duplicado (teste de ponta a ponta).' })]);

  // Another browser profile (empty storage) gets it back from the JSON.
  const other = await (await browser.newContext({ baseURL: baseURL!, acceptDownloads: true })).newPage();
  await analyze(other, [files.august, files.september]);
  await openView(other, 'Justificativas');
  await other.locator('input[type=file][accept=".xlsx,.json"]').setInputFiles(json);
  await other.getByRole('button', { name: 'Aplicar importação' }).click();
  await expect(other.getByText(/Importação aplicada: 1 nova/)).toBeVisible();
  await other.close();
});

test('exportação em português e inglês: o Resumo da planilha confere com a ferramenta', async ({ page, files }, testInfo) => {
  await analyze(page, [files.august, files.september]);
  await page.getByRole('button', { name: 'Exportar planilha' }).click();

  // The tool's own numbers for the same files, to compare with the formulas of the downloaded workbook.
  const config = defaultConfig();
  const result = await runIngestion(
    [
      { name: 'agosto.xlsx', blob: synthBlob({ rows: toReportRows(EVENTS, 0), parameters: PERIODS.august }) },
      { name: 'setembro.xlsx', blob: synthBlob({ rows: toReportRows(EVENTS, 1), parameters: PERIODS.september }) },
    ],
    config,
    () => {},
  );
  const session = new Session(result, config);
  const cutoff = session.panel(2, null, null).cutoffDay;
  const bounds = session.panel(2, null, null).bounds!;

  for (const language of ['pt', 'en'] as const) {
    await page.getByLabel(language === 'pt' ? 'Português' : 'English').check();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Gerar planilha/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(language === 'pt' ? /^Papel de trabalho CFGR700 - Consolidado - / : /^CFGR700 workpaper - Consolidated - /);
    const path = testInfo.outputPath(`papel-${language}.xlsx`);
    await file.saveAs(path);
    const L = LABELS[language];
    const book = await Workbook.read(new Blob([readFileSync(path)]), [L.sheets.summary, L.sheets.deletionJust, L.sheets.changeJust, L.sheets.documents, L.sheets.lines, L.sheets.helper]);
    book.set(L.sheets.summary, 'A8', L.values.fullLog);
    expect(resumoMismatches(book, language, session, 2, bounds, cutoff)).toEqual([]);
  }
});

test('configuração: salvar, reprocessar, persistir e restaurar a cópia de segurança', async ({ page, files, browser, baseURL }, testInfo) => {
  await analyze(page, [files.august]);
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await expect(page.getByText('Configuração padrão CT2, sem alterações.')).toBeVisible();

  await page.getByText('Natureza, débito/crédito e balanceamento').click();
  const tolerance = page.getByLabel('Tolerância de balanceamento (R$)');
  await tolerance.fill('0,05');
  await tolerance.blur();
  await page.getByRole('button', { name: 'Salvar configuração' }).click();
  await expect(page.getByText('1 diferença em relação ao padrão CT2.')).toBeVisible();

  await page.getByRole('button', { name: 'Reprocessar com esta configuração' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name: 'Visão geral', exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('A configuração mudou depois desta análise')).toHaveCount(0);

  await page.reload();
  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await expect(page.getByText('1 diferença em relação ao padrão CT2.')).toBeVisible();

  await page.getByRole('tab', { name: 'Geral' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar cópia de segurança' }).click();
  const backup = testInfo.outputPath('copia.json');
  await (await download).saveAs(backup);

  // Another browser profile starts from the default and restores the backup.
  const other = await (await browser.newContext({ baseURL: baseURL!, acceptDownloads: true })).newPage();
  await other.goto('');
  await other.getByRole('button', { name: 'Configuração', exact: true }).click();
  await expect(other.getByText('Configuração padrão CT2, sem alterações.')).toBeVisible();
  await other.getByRole('tab', { name: 'Geral' }).click();
  await other.getByLabel('Arquivo da cópia de segurança').setInputFiles(backup);
  await other.getByRole('button', { name: 'Restaurar', exact: true }).click();
  await expect(other.getByText(/Cópia restaurada/)).toBeVisible();
  await other.getByRole('tab', { name: 'Log de auditoria' }).click();
  await expect(other.getByText('1 diferença em relação ao padrão CT2.')).toBeVisible();
  await other.close();
});

test('ajuda abre no próprio app, sem internet', async ({ page, context }) => {
  await page.goto('');
  const popup = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Ajuda' }).click();
  const help = await popup;
  await expect(help.getByRole('heading', { name: 'AuditAnalyzer — ajuda' })).toBeVisible();
  for (const section of ['Extração do CFGR700', 'Ciclo mensal recomendado', 'Verificações', 'Limitações']) {
    await expect(help.getByRole('heading', { name: new RegExp(section) })).toBeVisible();
  }
});

test('análise: a linha abre o documento com o histórico e a justificativa; o rascunho fica e o filtro avançado conta as linhas', async ({ page, files }) => {
  await analyze(page, [files.august, files.september]);
  // The scope in force stands in the strip of key figures, in every view.
  await expect(page.getByLabel('Indicadores da análise').getByText('Escopo', { exact: true })).toBeVisible();
  await openView(page, 'Análise');
  await page.getByRole('navigation', { name: 'Tabelas' }).getByRole('button', { name: 'Exclusões' }).click();
  await page.locator('[role=row][tabindex="0"]').filter({ hasText: KEYS.D3 }).first().click();
  const dialog = page.getByRole('dialog', { name: /Documento/ });
  await expect(dialog.getByRole('region', { name: 'Histórico no log' })).toBeVisible();
  const text = dialog.getByLabel('Texto da justificativa');
  await text.fill('Escrita pela metade');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Another view and back: the text is still there. Saved, it is the same of the Justificativas.
  await openView(page, 'Justificativas');
  await page.getByRole('row').filter({ hasText: KEYS.D3 }).first().click();
  await expect(page.getByLabel('Texto da justificativa')).toHaveValue('Escrita pela metade');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Justificativa salva neste computador.')).toBeVisible();

  // The advanced filter over the columns of the table: the rows counted are the rows listed.
  await openView(page, 'Análise');
  await page.getByRole('button', { name: 'Filtro avançado', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Filtro avançado · Exclusões' });
  await panel.getByRole('combobox', { name: 'Coluna da condição 1 do grupo 1' }).selectOption({ label: 'Documento' });
  await panel.getByRole('combobox', { name: 'Operador da condição 1 do grupo 1' }).selectOption({ label: 'contém' });
  await panel.getByLabel('Valor da condição 1 do grupo 1', { exact: true }).fill(KEYS.D3);
  const passing = (await panel.locator('p', { hasText: /linhas? da tabela passam?/ }).locator('strong').textContent())!;
  await panel.getByRole('button', { name: 'Aplicar filtro' }).click();
  await expect(page.getByText(rowsOf(passing), { exact: true })).toBeVisible();
});

test('Voltar do navegador anda pelas telas; sair com a configuração não salva e encerrar a sessão pedem confirmação', async ({ page, files }) => {
  await analyze(page, [files.august]);
  const active = (name: string) => expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page');
  await openView(page, 'Visão geral');
  await openView(page, 'Análise');
  await page.goBack();
  await active('Visão geral');
  await page.goForward();
  await active('Análise');

  await page.getByRole('button', { name: 'Configuração', exact: true }).click();
  await page.getByText('Natureza, débito/crédito e balanceamento').click();
  await page.getByLabel('Tolerância de balanceamento (R$)').fill('0,05');
  await page.getByLabel('Tolerância de balanceamento (R$)').blur();
  await page.goBack();
  const leaving = page.getByRole('dialog', { name: 'Sair sem salvar a configuração?' });
  await leaving.getByRole('button', { name: 'Continuar editando' }).click();
  await expect(page.getByLabel('Tolerância de balanceamento (R$)')).toHaveValue('0,05');
  await page.goBack();
  await confirmDialog(page, 'Sair sem salvar a configuração?', 'Sair sem salvar');
  await active('Análise');

  await page.getByRole('button', { name: 'Encerrar sessão' }).click();
  await page.getByRole('dialog', { name: 'Encerrar a sessão?' }).getByRole('button', { name: 'Cancelar' }).click();
  await active('Análise');
  await page.getByRole('button', { name: 'Encerrar sessão' }).click();
  await confirmDialog(page, 'Encerrar a sessão?', 'Encerrar sessão');
  await expect(page.getByRole('navigation', { name: 'Visões' })).toHaveCount(0);
});
