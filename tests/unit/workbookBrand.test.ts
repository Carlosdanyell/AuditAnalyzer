import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ct2DefaultConfig } from '../../src/config/ct2IntegritySchema';
import { defaultConfig } from '../../src/config/schema';
import type { Command, ExportOptions, WorkerEvent } from '../../src/shared/protocol';
import { brandFooter, brandLogo } from '../../src/worker/export/brand';
import { XlsxWriter } from '../../src/worker/export/xlsxWriter';
import { createCommandHandler } from '../../src/worker/handler';
import { runIngestion } from '../../src/worker/ingest/pipeline';
import { buildChartWorkbook } from '../../src/worker/modules/chartOfAccounts/workbook';
import { ingestChart } from '../../src/worker/modules/chartOfAccounts/ingest';
import { reconciliationWorker } from '../../src/worker/modules/reconciliation';
import { Session } from '../../src/worker/session';
import { chartDefaultConfig } from '../../src/config/chartOfAccountsSchema';
import { synthBlob } from '../synthetic/cfgr700';
import { chartFile } from '../synthetic/chartOfAccountsFixture';
import { ENGINE_HOLIDAYS, ENGINE_ROWS } from '../synthetic/ct2EngineFixture';
import { buildCt2Extraction } from '../synthetic/ct2Extraction';
import { EVENTS } from '../synthetic/engineFixture';
import { toReportRows } from '../synthetic/logBuilder';
import { engineFixture } from '../synthetic/payrollLedgerFixture';
import { configOf, sessionFiles } from '../synthetic/reconciliationSession';

/** Identity of the tool in every exported workbook (decision of 22/12/2026; docs/INTERFACE.md, item 0). */
const options = (o: Partial<ExportOptions> = {}): ExportOptions => ({ scope: 0, language: 'pt', confirmFailures: false, generatedAt: '22/12/2026 10:30:00', ...o });

function blobOf(out: object): Blob {
  if (!('blob' in out)) throw new Error('exportação bloqueada');
  return out.blob as Blob;
}

async function ct2(o: Partial<ExportOptions> = {}): Promise<Blob> {
  const events: WorkerEvent[] = [];
  const handle = createCommandHandler((e) => events.push(e), { now: () => 0 });
  const file = new File([buildCt2Extraction({ rows: ENGINE_ROWS }) as Uint8Array<ArrayBuffer>], 'sintetico.xlsx');
  await handle({ type: 'ingest', module: 'ct2Integrity', files: [file], config: ct2DefaultConfig(), platform: { schemaVersion: 1, holidays: ENGINE_HOLIDAYS } });
  await handle({ type: 'export', requestId: 1, options: options(o) } as Command);
  return blobOf(events.find((e) => e.type === 'exported')!);
}

async function cfgr700(o: Partial<ExportOptions> = {}): Promise<Blob> {
  const config = defaultConfig();
  const file = { name: 'agosto.xlsx', blob: synthBlob({ rows: toReportRows(EVENTS, 0), parameters: { 'Data inicial': '17/08/2026', 'Data final': '31/08/2026' } }) };
  return blobOf(await new Session(await runIngestion([file], config, () => {}), config).export(options(o)));
}

async function payroll(): Promise<Blob> {
  const fx = engineFixture();
  const files = sessionFiles(fx, [{ format: 'text' }]).map((f) => ({ name: f.name, blob: new Blob([f.bytes as Uint8Array<ArrayBuffer>]) }));
  const { session } = await reconciliationWorker.configure(configOf(fx.profile), null)(files, () => {}, { progressIntervalMs: 0 });
  return blobOf(await session.export!(options(), () => {}));
}

async function chart(): Promise<Blob> {
  const state = await ingestChart([{ name: 'plano-sintetico.csv', blob: chartFile() }], chartDefaultConfig(), () => {});
  const integrity = { reconciliation: state.reconciliation, summary: state.summary, appVersion: 'dev', generatedAt: '22/12/2026 10:30:00', configHash: 'f'.repeat(64) };
  return blobOf(await buildChartWorkbook(state.rows, { sourceName: 'plano-sintetico.csv', integrity }));
}

const BOOKS: [name: string, build: () => Promise<Blob>, logoTab: string, footer: string][] = [
  ['cfgr700', () => cfgr700(), 'Resumo', 'AuditAnalyzer dev · Log de auditoria (CFGR700)&amp;R&amp;8Página &amp;P de &amp;N'],
  ['cfgr700-en', () => cfgr700({ language: 'en' }), 'Summary', 'AuditAnalyzer dev · Audit log (CFGR700)&amp;R&amp;8Page &amp;P of &amp;N'],
  ['ct2', () => ct2(), 'Resumo', 'AuditAnalyzer dev · Integridade da CT2&amp;R'],
  ['ct2-selecao', () => ct2({ selection: { table: 'ct2Base', filter: {} } }), 'Selecao', 'AuditAnalyzer dev · Integridade da CT2 (seleção)&amp;R'],
  ['conciliador', payroll, 'Contas', 'AuditAnalyzer dev · Conciliador&amp;R'],
  ['plano', chart, 'Integridade', 'AuditAnalyzer dev · Plano de contas (CT1)&amp;R'],
];

describe('identity of the tool in the exported workbooks', () => {
  it.each(BOOKS)('%s: logo in the summary tab only, tool, version and page in the footer of every tab', async (_name, build, logoTab, footer) => {
    const files = unzipSync(new Uint8Array(await (await build()).arrayBuffer()));
    const text = (n: string) => strFromU8(files[n]!);
    const names = [...text('xl/workbook.xml').matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]!);
    const sheets = names.map((_, i) => text(`xl/worksheets/sheet${i + 1}.xml`));
    expect(names.filter((_, i) => sheets[i]!.includes('<drawing '))).toEqual([logoTab]);
    for (const xml of sheets) expect(xml).toContain(footer);
    expect(Object.keys(files).filter((f) => f.startsWith('xl/media/'))).toEqual(['xl/media/image1.png']);
  });

  it('ends the logo inside the first screen and inside the columns', () => {
    const px = (w: number) => Math.round(w * 7 + 5);
    for (const widths of [[46, 15, 15, 18, 15, 15, 18, 15, 15, 18], [9, 16, 28, 8, 15, 15, 15, 15, 15, 26, 18, 14, 18, 36, 15], [34, 12, 12, 18, 18, 18, 18, 18, 30]]) {
      const logo = brandLogo(widths);
      const right = widths.slice(0, logo.col).reduce((s, w) => s + px(w), 0) + logo.offsetX + logo.width;
      expect(right).toBe(Math.min(1400, widths.reduce((s, w) => s + px(w), 0)));
      expect(logo.offsetX).toBeLessThan(px(widths[logo.col]!));
    }
  });

  it('writes the picture and the footer in the order of the format, with the same bytes every time', async () => {
    const build = async () => {
      const w = new XlsxWriter({ footer: brandFooter('A & B', '1.0') });
      w.addSheet('Dados').end();
      const s = w.addSheet('Resumo', { fitToWidth: true, image: brandLogo([20, 40]) });
      s.link({ ref: 'A1', location: "'Dados'!A1" });
      s.end();
      return new Uint8Array(await (await w.finish()).arrayBuffer());
    };
    const bytes = await build();
    expect(await build()).toEqual(bytes);
    const files = unzipSync(bytes);
    const text = (n: string) => strFromU8(files[n]!);
    expect(text('xl/worksheets/sheet2.xml')).toMatch(/<\/hyperlinks><pageMargins [^>]*\/><pageSetup [^>]*\/><headerFooter>.*<\/headerFooter><drawing r:id="rId1"\/><\/worksheet>$/);
    expect(text('xl/worksheets/sheet2.xml')).toContain('A &amp;&amp; B');
    expect(text('xl/worksheets/_rels/sheet2.xml.rels')).toContain('Target="../drawings/drawing1.xml"');
    expect(text('xl/drawings/_rels/drawing1.xml.rels')).toContain('Target="../media/image1.png"');
    expect(text('xl/drawings/drawing1.xml')).toContain('descr="AuditAnalyzer"');
    expect(text('[Content_Types].xml')).toContain('<Default Extension="png" ContentType="image/png"/>');
    expect([...files['xl/media/image1.png']!.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  });

  it('refuses a footer longer than Excel accepts', () => {
    const w = new XlsxWriter({ footer: brandFooter('x'.repeat(260), '1.0') });
    expect(() => w.addSheet('Dados').end()).toThrow('Rodapé');
  });
});
