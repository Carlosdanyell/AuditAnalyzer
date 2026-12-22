/**
 * The workbook of the chart of accounts (docs/REGRAS_PLANO_DE_CONTAS.md, section 6): one sheet, "Doc-01-Plano de
 * Contas", with the title rows, the header and one row per account, styled by type and level (synthetic accounts
 * filled and bold, the description indented by the level, blocked accounts in red), the rows grouped by level with the
 * +/- button on the synthetic row above each group (summaryBelow = false), A4 landscape fitted to the width. Written
 * with the platform's streaming writer (src/worker/export/xlsxWriter.ts); values only, no formulas.
 */
import { brandFooter, brandLogo } from '../../export/brand';
import { XlsxWriter, dateCell, type Cell, type StyleSpec } from '../../export/xlsxWriter';
import {
  CHART_COLORS,
  CHART_COLUMNS,
  CHART_FONT_SIZE,
  CHART_HEIGHTS,
  CHART_MARGINS,
  CHART_MAX_OUTLINE,
  CHART_SHEET_NAME,
  CHART_SITUATION_COLUMN,
  CHART_TITLE,
  chartFileName,
  chartNote,
  type ChartColumnKind,
} from './layout';
import type { ChartReconciliation, ChartSummary } from '../../../shared/modules/chartOfAccounts';
import { formatInteger } from '../../../shared/format';
import { TraceSheet } from '../../export/common/traceability';
import { createTheme } from '../../export/theme';
import type { PlanRow } from './transform';

export interface ChartWorkbookOptions {
  /** Name of the CSV read (title of row 2 and name of the file). */
  sourceName: string;
  /**
   * The Integridade tab after the plan (decision D-4 of 30/11/2026): the tool and its version, the file read, the
   * reconciliation of the rows and every validation. Absent = the plan only (the tab of the reference workbook).
   */
  integrity?: ChartIntegrity;
}

/** What the Integridade tab shows. */
export interface ChartIntegrity {
  reconciliation: ChartReconciliation;
  summary: ChartSummary;
  /** "2.7.0 (commit abc1234)". */
  appVersion: string;
  /** dd/mm/aaaa hh:mm:ss of the export. */
  generatedAt: string;
  /** SHA-256 of the configuration of the analysis (the versioned default). */
  configHash: string;
}

export const CHART_INTEGRITY_SHEET = 'Integridade';

/** Style of a data row: synthetic of level 1, synthetic deeper, or analytic (also a class outside the domain). */
type RowClass = 'synthetic1' | 'synthetic' | 'analytic';

const rowClass = (r: PlanRow): RowClass => (r.kind === 'synthetic' ? (r.level === 1 ? 'synthetic1' : 'synthetic') : 'analytic');

function cellSpec(kind: ChartColumnKind, cls: RowClass, indent: number, blocked: boolean): StyleSpec {
  const spec: StyleSpec = { font: { size: CHART_FONT_SIZE, ...(cls !== 'analytic' && { bold: true }), ...(blocked && { color: CHART_COLORS.blocked }) } };
  if (cls === 'synthetic1') spec.fill = CHART_COLORS.syntheticLevel1;
  if (cls === 'synthetic') spec.fill = CHART_COLORS.syntheticDeeper;
  if (kind === 'text' || kind === 'textCenter') spec.numFmt = '@';
  if (kind === 'date') spec.numFmt = 'dd/mm/yyyy';
  if (kind === 'center' || kind === 'date') spec.align = { h: 'center', v: 'center' };
  if (kind === 'textCenter') spec.align = { h: 'center' };
  // Indent with the general alignment, as in the reference workbook (checked cell by cell with the real file).
  if (kind === 'indent' && indent > 0) spec.align = { indent };
  return spec;
}

export async function buildChartWorkbook(
  rows: readonly PlanRow[],
  options: ChartWorkbookOptions,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<{ blob: Blob; fileName: string; minDateSerial: number | null }> {
  const steps = 3;
  onProgress(0, steps);
  const xw = new XlsxWriter({ defaultFontSize: CHART_FONT_SIZE, ...(options.integrity && { footer: brandFooter('Plano de contas (CT1)', options.integrity.appVersion) }) });
  const S = xw.styles;
  const cache = new Map<string, number>();
  const style = (kind: ChartColumnKind, cls: RowClass, indent: number, blocked: boolean) => {
    const key = `${kind}|${cls}|${indent}|${blocked ? 1 : 0}`;
    let id = cache.get(key);
    if (id === undefined) {
      id = S.style(cellSpec(kind, cls, indent, blocked));
      cache.set(key, id);
    }
    return id;
  };

  const deepest = rows.reduce((max, r) => Math.max(max, r.level ?? 1), 1);
  const ws = xw.addSheet(CHART_SHEET_NAME, {
    columns: CHART_COLUMNS.map((c) => ({ width: c.width })),
    outline: { maxLevel: Math.min(deepest - 1, CHART_MAX_OUTLINE), summaryBelow: false },
    margins: CHART_MARGINS,
    fitToWidth: true,
  });

  ws.row([{ v: CHART_TITLE, s: S.style({ font: { size: 14, bold: true, color: CHART_COLORS.navy } }) }], { height: CHART_HEIGHTS.title });
  ws.row([{ v: chartNote(options.sourceName), s: S.style({ font: { size: 9, italic: true, color: CHART_COLORS.note } }) }], { height: CHART_HEIGHTS.note });
  ws.skip(1);
  const head = S.style({ font: { size: CHART_FONT_SIZE, bold: true, color: CHART_COLORS.white }, fill: CHART_COLORS.navy, align: { h: 'center', v: 'center', wrap: true } });
  ws.row(
    CHART_COLUMNS.map((c) => ({ v: c.header, s: head })),
    { height: CHART_HEIGHTS.header },
  );
  onProgress(1, steps);

  for (const r of rows) {
    const cls = rowClass(r);
    const indent = Math.max(0, (r.level ?? 1) - 1);
    const styles = CHART_COLUMNS.map((c, i) => style(c.kind, cls, c.kind === 'indent' ? indent : 0, i === CHART_SITUATION_COLUMN && r.blocked));
    const cells = CHART_COLUMNS.map((c, i): Cell | null => {
      const v = c.value(r);
      if (v === null || v === '') return null;
      const s = styles[i]!;
      if (c.kind === 'date') return dateCell(v as number, s);
      return { v, s };
    });
    ws.row(cells, { height: CHART_HEIGHTS.data, styles, outlineLevel: Math.min(indent, CHART_MAX_OUTLINE) });
  }
  ws.end();
  if (options.integrity) writeIntegrity(xw, rows, options.sourceName, options.integrity);
  onProgress(2, steps);
  const blob = await xw.finish();
  onProgress(3, steps);
  return { blob, fileName: chartFileName(options.sourceName), minDateSerial: xw.minDateSerial };
}

const ENCODINGS = { 'utf-8': 'UTF-8', 'windows-1252': 'ANSI (windows-1252)' } as const;

/** The Integridade tab: tool and version, file read, reconciliation of the rows, validations and warnings of the reading. */
function writeIntegrity(xw: XlsxWriter, rows: readonly PlanRow[], sourceName: string, info: ChartIntegrity): void {
  const T = createTheme(xw.styles);
  const n = formatInteger;
  const { reconciliation: data, summary } = info;
  const f = data.file;
  const widths = [34, 12, 12, 18, 18, 18, 18, 18, 30];
  const sheet = xw.addSheet(CHART_INTEGRITY_SHEET, { columns: widths.map((width) => ({ width })), showGridLines: false, fitToWidth: true, image: brandLogo(widths) });
  const trace = new TraceSheet(sheet, T, widths);
  sheet.row([{ v: 'Integridade — Plano de Contas (CT1)', s: T.title }], { height: 30 });
  trace.cellsSpan([{ cell: { v: 'Gerada neste computador pelo AuditAnalyzer, a partir do CSV abaixo; nenhum dado foi enviado para fora.', s: T.note }, span: 9 }], 16);

  trace.heading('Ferramenta');
  trace.kv('Ferramenta', 'AuditAnalyzer · Plano de contas (CT1)');
  trace.kv('Versão', info.appVersion);
  trace.kv('Gerada em', info.generatedAt);
  trace.kv('Regras', 'docs/REGRAS_PLANO_DE_CONTAS.md (leitura, validações E01–E07 e A01–A09, transformação e layout)');
  trace.kv('Configuração', `padrão do módulo (domínios dos códigos), sem parâmetros · SHA-256 ${info.configHash}`);
  trace.kv('Processamento', 'no navegador, em Web Worker; o arquivo não sai do computador');

  trace.heading('Arquivo lido');
  trace.kv('Arquivo', sourceName);
  trace.kv('Tamanho', `${n(f.size)} bytes`);
  trace.kv('SHA-256', f.sha256);
  trace.kv('Codificação', ENCODINGS[f.encoding]);
  trace.kv('Linhas', `${n(f.lines)} no arquivo · ${n(f.blankLines)} em branco · ${n(f.ignoredLines)} fora das tabelas`);
  trace.kv('Linha de controle', f.controlTables.length > 0 ? f.controlTables.join(', ') : 'ausente');
  trace.kv('Cabeçalho CT1', f.ct1HeaderLine !== null ? `linha ${n(f.ct1HeaderLine)}, ${n(f.ct1Columns)} colunas` : 'ausente');
  trace.kv('Cabeçalho CVD', f.cvdHeaderLine !== null ? `linha ${n(f.cvdHeaderLine)}, ${n(f.cvdColumns)} colunas` : 'ausente');

  trace.heading('Reconciliação');
  trace.headRow(['Item', 'Arquivo', 'Planilha', 'Confere?']);
  const count = (test: (r: PlanRow) => boolean) => rows.filter(test).length;
  const lines: [string, number, number][] = [
    ['Contas (registros CT1) × linhas da aba', f.ct1Records, rows.length],
    ['Sintéticas', summary.synthetic, count((r) => r.kind === 'synthetic')],
    ['Analíticas', summary.analytic, count((r) => r.kind === 'analytic')],
    ['Bloqueadas', summary.blocked, count((r) => r.blocked)],
    ['Com conta referencial (CVD)', summary.withReference, count((r) => r.refAccount !== '' || r.refParent !== '' || r.planCode !== '')],
  ];
  for (const [label, file, workbook] of lines) {
    const ok = file === workbook;
    sheet.row([{ v: label, s: T.label }, { v: file, s: T.int }, { v: workbook, s: T.int }, { v: ok ? 'Sim' : 'Não', s: ok ? T.center : T.fail }], { height: 18 });
  }
  trace.kv('Registros CVD lidos', `${n(f.cvdRecords)} (vínculo usado: o primeiro de cada conta; órfãos e repetidos nos alertas A04 e A05)`);

  trace.heading('Verificações');
  trace.checks(data.checks, { cols: ['Verificação', 'Tipo', 'Resultado', 'Detalhe'], blocking: 'Bloqueante', warning: 'Alerta', passed: 'OK', failed: 'Falha' }, 6);

  if (data.alerts.length > 0) {
    trace.heading('Avisos da leitura');
    for (const a of data.alerts) trace.cellsSpan([{ cell: { v: a.message, s: T.text }, span: 9 }], 30);
  }
  sheet.end();
}
