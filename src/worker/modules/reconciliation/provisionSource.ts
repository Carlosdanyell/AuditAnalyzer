/**
 * A GPER070 or GPER090 file read end to end (docs/REGRAS_CONCILIADOR.md, sections 8.1, 8.2 and 9): the spool adapter
 * (formats/text.ts) or the PDF adapter (formats/pdf.ts) gives the lines to the reader of the provisions
 * (reports/provision.ts); then the invariants P-1 to P-8 and the reconciliation of the reading. The ingestion of the
 * module calls it when it reads the inputs; P-6 against the competence is checked again there, once the payroll is read.
 */
import { parseDate } from '../../../shared/dates';
import { PROVISION_REPORT_ROUTINES, type ProvisionFileReading } from '../../../shared/modules/reconciliation';
import type { CheckResult } from '../../../shared/protocol';
import { readPdfLines, type PdfReadOptions } from './formats/pdf';
import { readSpoolLines } from './formats/text';
import { ProvisionReader, effectiveSection, isAnalytic, type ProvisionReaderConfig, type ProvisionReport } from './reports/provision';
import { provisionChecks, type ProvisionCheckOptions } from './reports/provisionChecks';

export interface ProvisionSource {
  report: ProvisionReport;
  reading: ProvisionFileReading;
  /** P-1 to P-8: any failure blocks the analysis. */
  checks: CheckResult[];
}

export interface ProvisionLinesSource {
  format: 'text' | 'pdf';
  encoding: ProvisionFileReading['encoding'];
  bytes: number;
  lines: number;
  pages?: number;
}

/** Employees dismissed in the month of the Data Base (DATA DEMISSAO in the same month and year). */
function dismissedInMonth(report: ProvisionReport): number {
  const base = report.dataBase;
  if (base === null) return 0;
  return report.employees.filter((e) => e.dismissal !== null && e.dismissal.slice(3) === base.slice(3)).length;
}

/** The reconciliation of the reading of a provision report (Reconciliação de leitura, 8.2). */
export function provisionReading(report: ProvisionReport, source: ProvisionLinesSource): ProvisionFileReading {
  const markers: Record<string, number> = {};
  for (const e of report.employees) if (e.marker !== null) markers[e.marker] = (markers[e.marker] ?? 0) + 1;
  const distinct = new Set(report.employees.map((e) => `${e.branch} ${e.registration}`));
  const branches = [...new Set([...report.branchTotals.map((t) => t.branch!), ...report.employees.map((e) => e.branch)])].sort();
  return {
    report: PROVISION_REPORT_ROUTINES[report.kind],
    provision: report.kind,
    format: source.format,
    encoding: source.encoding,
    bytes: source.bytes,
    lines: source.lines,
    ...(source.pages !== undefined && { pages: source.pages }),
    lineTypes: { ...report.lineTypes },
    unknownOutsideBlocks: report.unknownOutsideBlocks,
    unknownLines: [...report.unknownLines],
    analytic: isAnalytic(report),
    dataBase: report.dataBase,
    employeeBlocks: report.employees.length,
    employees: new Set(report.employees.map((e) => e.registration)).size,
    employeeBranches: distinct.size,
    withoutValues: report.employees.filter((e) => effectiveSection(e).section === null).length,
    markers,
    dismissedInMonth: dismissedInMonth(report),
    branches,
    endLine: report.endLine,
    afterEnd: report.afterEnd,
  };
}

/** Reads a provision spool in a stream and checks it. */
export async function readProvisionSpool(blob: Blob, config: ProvisionReaderConfig, options: ProvisionCheckOptions = {}, onBytes?: (read: number, total: number) => void): Promise<ProvisionSource> {
  const reader = new ProvisionReader(config);
  const spool = await readSpoolLines(blob, (line, n) => reader.push(line, n), onBytes);
  const report = reader.end();
  return { report, reading: provisionReading(report, { format: 'text', ...spool }), checks: provisionChecks(report, options) };
}

/** Reads a provision report exported as PDF (3.3): the lines of the grid, and the Data Base also from the page header. Throws PdfGridError (V-1). */
export async function readProvisionPdf(blob: Blob, config: ProvisionReaderConfig, options: ProvisionCheckOptions = {}, pdfOptions: PdfReadOptions = {}): Promise<ProvisionSource> {
  const reader = new ProvisionReader(config);
  let last = 0;
  const pdf = await readPdfLines(
    blob,
    {
      header: (lines) => reader.pageHeader(lines, last + 1),
      line: (line, n) => {
        last = n;
        reader.push(line, n);
      },
    },
    pdfOptions,
  );
  const report = reader.end();
  const reading = provisionReading(report, { format: 'pdf', encoding: pdf.library, bytes: blob.size, lines: pdf.lines, pages: pdf.pages });
  return { report, reading, checks: provisionChecks(report, options) };
}

/** P-6 again, against the competence of the session (known after the payroll is read). */
export function withCompetence(source: ProvisionSource, competenceLast: number): ProvisionSource {
  return { ...source, checks: provisionChecks(source.report, { competenceLast }) };
}

/** Day of the Data Base, or null. */
export const dataBaseDay = (r: ProvisionReport): number | null => (r.dataBase === null ? null : parseDate(r.dataBase));
