/**
 * Shared setup of the end-to-end tests: synthetic CFGR700 files written to disk, a guard that fails the test on any
 * request outside the app's own origin or any uncaught page error, and helpers for the common steps.
 */
import { writeFileSync } from 'node:fs';
import { test as base, expect, type Page } from '@playwright/test';
import { buildCfgr700 } from '../synthetic/cfgr700';
import { CT2_COLUMNS, buildCt2Extraction } from '../synthetic/ct2Extraction';
import { fileA as ct2FileA, fileB as ct2FileB } from '../synthetic/ct2Fixtures';
import { buildCt2Xml, zipFiles } from '../synthetic/ct2Xml';
import { CHART_ACCOUNTS, CHART_ROWS, buildCt2Chart } from '../synthetic/ct2Chart';
import { ENGINE_ROWS } from '../synthetic/ct2EngineFixture';
import { EVENTS } from '../synthetic/engineFixture';
import { ct2Line, toReportRows, type LogEvent } from '../synthetic/logBuilder';
import { SEG_EVENTS, SEG_PARAMETERS } from '../synthetic/segregationFixture';

export const PERIODS = {
  august: { 'Data inicial': '17/08/2026', 'Data final': '31/08/2026' },
  september: { 'Data inicial': '01/09/2026', 'Data final': '04/09/2026' },
};

interface Files {
  august: string;
  september: string;
}

/**
 * Synthetic CT2 extractions (tests/synthetic/ct2Fixtures.ts): A has unreadable values, B is clean; engine has one case
 * per test (ct2EngineFixture.ts); twoSheets is B with a copy of the header on another sheet ("Copia"); xml and xmlZip are
 * B in the XML the system writes, plain and inside a .zip (tests/synthetic/ct2Xml.ts); chart is a chart of accounts and
 * chartCases the extraction with one case per test against it (tests/synthetic/ct2Chart.ts).
 */
interface Ct2Files {
  withProblems: string;
  clean: string;
  engine: string;
  twoSheets: string;
  xml: string;
  xmlZip: string;
  chart: string;
  chartCases: string;
}

/** A synthetic extraction large enough (~240 thousand report rows) to cancel while it is being read. */
function bigFileBytes(): Uint8Array {
  const events: LogEvent[] = [];
  for (let i = 0; i < 20_000; i++) {
    const doc = String(100000 + Math.floor(i / 2)).padStart(6, '0');
    events.push({ recno: i + 1, op: 'Inclusão', at: '17/08/2026 10:00:00', user: 'usr01', fields: ct2Line({ date: '17/08/2026', doc, linha: i % 2 ? '002' : '001', dc: i % 2 ? '2' : '1', value: '10.00' }) });
  }
  return buildCfgr700({ rows: toReportRows(events, 0), parameters: PERIODS.august });
}

export const test = base.extend<{ files: Files; ct2Files: Ct2Files; segregationFiles: string[]; bigFile: string; guard: void }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures take an object pattern
  files: async ({}, use, testInfo) => {
    const august = testInfo.outputPath('agosto.xlsx');
    const september = testInfo.outputPath('setembro.xlsx');
    writeFileSync(august, buildCfgr700({ rows: toReportRows(EVENTS, 0), parameters: PERIODS.august }));
    writeFileSync(september, buildCfgr700({ rows: toReportRows(EVENTS, 1), parameters: PERIODS.september }));
    await use({ august, september });
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures take an object pattern
  ct2Files: async ({}, use, testInfo) => {
    const withProblems = testInfo.outputPath('ct2-a.xlsx');
    const clean = testInfo.outputPath('ct2-b.xlsx');
    writeFileSync(withProblems, buildCt2Extraction(ct2FileA()));
    writeFileSync(clean, buildCt2Extraction(ct2FileB()));
    const engine = testInfo.outputPath('ct2-casos.xlsx');
    writeFileSync(engine, buildCt2Extraction({ rows: ENGINE_ROWS }));
    const twoSheets = testInfo.outputPath('ct2-duas-abas.xlsx');
    writeFileSync(twoSheets, buildCt2Extraction(ct2FileB({ extraSheets: { Copia: [[], [], [...CT2_COLUMNS]] } })));
    const xml = testInfo.outputPath('ct2-b.xml');
    writeFileSync(xml, buildCt2Xml(ct2FileB()));
    const xmlZip = testInfo.outputPath('ct2-b.zip');
    writeFileSync(xmlZip, zipFiles({ 'SCADYFW0.XML': buildCt2Xml(ct2FileB()) }));
    const chart = testInfo.outputPath('plano-de-contas.xlsx');
    writeFileSync(chart, buildCt2Chart({ accounts: CHART_ACCOUNTS }));
    const chartCases = testInfo.outputPath('ct2-plano.xlsx');
    writeFileSync(chartCases, buildCt2Extraction({ rows: CHART_ROWS }));
    await use({ withProblems, clean, engine, twoSheets, xml, xmlZip, chart, chartCases });
  },
  // Cases of the segregated analysis by balance type (docs/REGRAS_CFGR700.md, section 13).
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures take an object pattern
  segregationFiles: async ({}, use, testInfo) => {
    const paths = [0, 1].map((s) => {
      const path = testInfo.outputPath(`arquivo${'AB'[s]}.xlsx`);
      writeFileSync(path, buildCfgr700({ rows: toReportRows(SEG_EVENTS, s), parameters: SEG_PARAMETERS[s]! }));
      return path;
    });
    await use(paths);
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright fixtures take an object pattern
  bigFile: async ({}, use, testInfo) => {
    const path = testInfo.outputPath('grande.xlsx');
    writeFileSync(path, bigFileBytes());
    await use(path);
  },
  // Runs in every test: nothing may leave the machine and the page must not throw.
  guard: [
    async ({ context, baseURL }, use) => {
      const origin = new URL(baseURL!).origin;
      const outside: string[] = [];
      const errors: string[] = [];
      context.on('request', (r) => {
        const url = r.url();
        if (!url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:')) outside.push(url);
      });
      const watch = (p: Page) => {
        p.on('pageerror', (e) => errors.push(e.message));
        // A request blocked by the CSP may never show up as a request: its console report counts as one.
        p.on('console', (m) => {
          if (/Content Security Policy/i.test(m.text())) outside.push(`CSP: ${m.text()}`);
        });
      };
      context.pages().forEach(watch);
      context.on('page', watch);
      await use();
      expect(outside, 'requisições fora da origem do app').toEqual([]);
      expect(errors, 'erros não tratados na página').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Opens a tool from the start of the platform (docs/MODULOS.md, section 4); `page` starts on any screen. */
export async function chooseModule(page: Page, title = 'Log de auditoria'): Promise<void> {
  await page.getByRole('button', { name: 'Ferramentas', exact: true }).first().click();
  await page.getByRole('button', { name: title, exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Trilha' }).getByText(title, { exact: true })).toBeVisible();
}

/** Loads the files, runs the analysis and waits for the result screens. */
export async function analyze(page: Page, paths: string[]): Promise<void> {
  await page.goto('');
  await chooseModule(page);
  await page.locator('input[type=file]').first().setInputFiles(paths);
  await page.getByRole('button', { name: 'Analisar' }).click();
  await expect(page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name: 'Visão geral', exact: true })).toBeVisible({ timeout: 60_000 });
}

/** The count of a table in words, from the number as written ("1.050" → "1.050 linhas"). */
export const rowsOf = (count: string): string => `${count} ${count === '1' ? 'linha' : 'linhas'}`;

/** Answers the confirmation of an action that discards something (ConfirmDialog.tsx). */
export async function confirmDialog(page: Page, title: string, button: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: title });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

export async function openView(page: Page, name: string): Promise<void> {
  await page.getByRole('navigation', { name: 'Visões' }).getByRole('button', { name, exact: true }).click();
}

/** The Leitura folds its details when every check passes (25/11/2026): opens them when folded. */
export async function showReadingDetails(page: Page): Promise<void> {
  const more = page.getByText('Ver detalhes', { exact: true });
  if (await more.isVisible()) await more.click();
}
