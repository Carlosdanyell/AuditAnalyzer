/**
 * Reader S-3/S-4, GPER070 (vacation provision) and GPER090 (13th salary provision) (docs/REGRAS_CONCILIADOR.md,
 * section 8.1). One reader, two configurations (`vacation`, `thirteenth`), with the 8 columns of the profile checked
 * against the titles of the report. Receives the normalized lines of a format adapter (formats/text.ts or the grid of
 * formats/pdf.ts) and knows no format; the proportional text of a PDF page goes to `pageHeader` (only the "Data Base"
 * is taken from it, identification).
 *
 * The values are read by regular expression, never by position (error 3 of the prototype: columns moved ±2): a values
 * line ends with exactly 8 numbers `-?\d+,\d\d`; its label is the text before the first of them and says the row
 * (`ANTER`, `NO_MES`, …). The block of an employee goes through a page break and ends only at the next employee or
 * total header. What the reader cannot accept becomes an issue of the invariant it breaks (P-3, P-4, P-5, P-8), with
 * the line of the file; P-1 to P-7 are recounted in provisionChecks.ts.
 */
import { centsFromBrText } from '../../../../shared/money';

export type ProvisionKind = 'vacation' | 'thirteenth';

export const PROVISION_ROWS = ['ANTER', 'NO_MES', 'BX_FERIAS', 'BX_RESCIS', 'TRANSF_ENTRADA', 'TRANSF_SAIDA', 'ATUAL'] as const;
export type ProvisionRow = (typeof PROVISION_ROWS)[number];

export const PROVISION_SECTIONS = ['VENCIDAS', 'A VENCER', 'TOTAL'] as const;
export type ProvisionSectionName = (typeof PROVISION_SECTIONS)[number];

/** Labels of the rows on screen and in messages. */
export const PROVISION_ROW_LABELS: Record<ProvisionRow, string> = {
  ANTER: 'Saldo anterior',
  NO_MES: 'Provisão do mês',
  BX_FERIAS: 'Baixa por férias',
  BX_RESCIS: 'Baixa por rescisão',
  TRANSF_ENTRADA: 'Transferência de entrada',
  TRANSF_SAIDA: 'Transferência de saída',
  ATUAL: 'Saldo atual',
};

export const PROVISION_LINE_TYPES = ['header', 'dataBase', 'employee', 'employeeData', 'branchTotal', 'groupTotal', 'section', 'titles', 'values', 'end', 'blank', 'unknown'] as const;
export type ProvisionLineType = (typeof PROVISION_LINE_TYPES)[number];

export type ProvisionInvariant = 'P-3' | 'P-4' | 'P-5' | 'P-6' | 'P-8';

export interface ProvisionIssue {
  invariant: ProvisionInvariant;
  line: number;
  message: string;
}

/** The 8 values of a row (cents), in the order of the columns, and the line it was read from. */
export interface ProvisionRowValues {
  values: number[];
  line: number;
}

export interface ProvisionSection {
  name: ProvisionSectionName;
  line: number;
  rows: Partial<Record<ProvisionRow, ProvisionRowValues>>;
}

interface BlockBase {
  /** Line of the header that opened the block. */
  line: number;
  /** Last line read inside the block. */
  lastLine: number;
  sections: ProvisionSection[];
}

export interface ProvisionEmployee extends BlockBase {
  kind: 'employee';
  branch: string;
  costCenter: string;
  registration: string;
  /** Text before "DATA ADMISSAO:" (`CONGELADO`, `TRANSFERENCIA`), or null. */
  marker: string | null;
  admission: string | null;
  /** dd/mm/aaaa; null when printed empty ("/  /"). */
  dismissal: string | null;
}

export interface ProvisionTotal extends BlockBase {
  kind: 'branch' | 'group';
  /** Branch code (`branch`) or null. */
  branch: string | null;
  name: string;
}

export type ProvisionBlock = ProvisionEmployee | ProvisionTotal;

export interface ProvisionReaderConfig {
  kind: ProvisionKind;
  /** Titles of the 8 columns of the profile (provisionReports.<kind>.columns), checked against the report. */
  columns: readonly string[];
  /** Start of the end line (provisionReports.endMarker), compared as written. */
  endMarker: string;
}

export interface ProvisionReport {
  kind: ProvisionKind;
  columns: readonly string[];
  /** The first "Data Base" read (dd/mm/aaaa) and every distinct one with its first line (P-6). */
  dataBase: string | null;
  dataBases: Map<string, number>;
  employees: ProvisionEmployee[];
  branchTotals: ProvisionTotal[];
  group: ProvisionTotal | null;
  lineTypes: Record<ProvisionLineType, number>;
  /** Lines read (normalized), the end line and the lines after it (ignored). */
  lines: number;
  endLine: number | null;
  afterEnd: number;
  /** Informative lines of the totals ("No Mes-Baixa"), ignored. */
  informative: number;
  unknownOutsideBlocks: number;
  unknownLines: number[];
  /** A titles line was read and its titles are the profile's (a different one is a P-8 issue). */
  titlesMatched: boolean;
  issues: ProvisionIssue[];
}

const NUMBER = /^-?\d+,\d\d$/;
const EMPLOYEE = /^FILIAL: (\d\d) CCTO: (\S+)\s+MAT: (\d+)\s+NOME: (.*?)\s+(DT\.BASE FER: \S+ )?SALARIO: \S+/;
const BRANCH_TOTAL = /^FILIAL: (\d\d) - (.*)$/;
const GROUP_TOTAL = /^Grupo de Empresas\s*: (.*)$/;
const DATA_BASE = /Data Base: (\d{2}\/\d{2}\/\d{4})/;
const SECTION = /^(VENCIDAS|A VENCER|TOTAL)\s+VALOR/;
const TITLES_13 = /^\s*VALOR\s+ADICIONAIS\s+1o PARCELA/;
const DATE = /(\d{2}\/\d{2}\/\d{4})/;

const isSeparator = (line: string) => line.startsWith('*') || (line.trim() !== '' && /^[-#*\s]+$/.test(line));

/** The values of a line that ends with exactly 8 numbers, with its label; `count` when it ends with another count. */
export function parseValuesLine(line: string): { label: string; values: number[] } | { count: number } {
  const tokens = [...line.matchAll(/\S+/g)];
  let count = 0;
  for (let i = tokens.length - 1; i >= 0 && NUMBER.test(tokens[i]![0]); i--) count++;
  if (count !== 8) return { count };
  const first = tokens[tokens.length - 8]!;
  return { label: line.slice(0, first.index).trim(), values: tokens.slice(-8).map((t) => centsFromBrText(t[0])) };
}

/** The row of a label (8.1, in this order); 'info' for "No Mes-Baixa"; null when the label says no row. */
export function provisionRowOf(label: string): ProvisionRow | 'info' | null {
  if (label.includes('No Mes-Baixa')) return 'info';
  if (label.includes('Anter')) return 'ANTER';
  if (label.includes('No Mes')) return 'NO_MES';
  if (label.includes('Atual')) return 'ATUAL';
  if (label.includes('Ferias')) return 'BX_FERIAS';
  if (label.includes('Rescis')) return 'BX_RESCIS';
  if (label.includes('Entr.')) return 'TRANSF_ENTRADA';
  if (label.includes('Saida')) return 'TRANSF_SAIDA';
  return null;
}

const unframed = (s: string) => s.replace(/^[\s*]+/, '');

/** The end line (8.1): starts with the end text of the profile, without the frame (`*`) and the leading spaces. */
export function isEndLine(line: string, endMarker: string): boolean {
  const marker = unframed(endMarker);
  return marker !== '' && unframed(line).startsWith(marker);
}

/** The type of a line (8.1): the first rule that matches. */
export function provisionLineType(line: string, endMarker: string): ProvisionLineType {
  // The end line of the real reports is framed: "*<texto> - Hora Término: …" in the spool, the text alone (the frame is a
  // drawing) in the PDF. So the frame and the leading spaces are left out of both sides, and the end text is checked
  // before the header rule, or it would never match (validation with the real files, 23/12/2026).
  if (isEndLine(line, endMarker)) return 'end';
  if (isSeparator(line)) return 'header';
  if (DATA_BASE.test(line) && line.trimStart().startsWith('Data Base:')) return 'dataBase';
  if (EMPLOYEE.test(line)) return 'employee';
  if (line.includes('DATA ADMISSAO:')) return 'employeeData';
  if (BRANCH_TOTAL.test(line)) return 'branchTotal';
  if (GROUP_TOTAL.test(line)) return 'groupTotal';
  if (SECTION.test(line)) return 'section';
  if (TITLES_13.test(line)) return 'titles';
  if ('label' in parseValuesLine(line)) return 'values';
  if (line.trim() === '') return 'blank';
  return 'unknown';
}

const UNKNOWN_LINES_KEPT = 20;

/** Incremental reader: `push` each line with its number (1-based), `pageHeader` with the proportional text of a PDF page, then `end`. */
export class ProvisionReader {
  private readonly lineTypes = Object.fromEntries(PROVISION_LINE_TYPES.map((t) => [t, 0])) as Record<ProvisionLineType, number>;
  private readonly issues: ProvisionIssue[] = [];
  private readonly employees: ProvisionEmployee[] = [];
  private readonly branchTotals: ProvisionTotal[] = [];
  private readonly dataBases = new Map<string, number>();
  private group: ProvisionTotal | null = null;
  private block: ProvisionBlock | null = null;
  private section: ProvisionSection | null = null;
  private lines = 0;
  private endLine: number | null = null;
  /** The proportional text of the current PDF page has the end line. */
  private endInPage = false;
  private afterEnd = 0;
  private informative = 0;
  private unknownOutsideBlocks = 0;
  private readonly unknownLines: number[] = [];
  private titlesChecked = false;

  constructor(private readonly config: ProvisionReaderConfig) {}

  private issue(invariant: ProvisionInvariant, line: number, message: string): void {
    this.issues.push({ invariant, line, message });
  }

  /** The proportional text of a PDF page: only the "Data Base" (identification). */
  pageHeader(lines: readonly string[], firstLine: number): void {
    // In the PDF the end line is proportional text at the foot of the last page (the frame of the spool is a drawing):
    // the page that has it ends the report after its last line; a page after it is after the end.
    if (this.endInPage && this.endLine === null) {
      this.close();
      this.endLine = this.lines;
    }
    for (const l of lines) this.dataBase(l, firstLine);
    if (lines.some((l) => isEndLine(l, this.config.endMarker))) this.endInPage = true;
  }

  private dataBase(line: string, n: number): void {
    const date = DATA_BASE.exec(line)?.[1];
    if (date !== undefined && !this.dataBases.has(date)) this.dataBases.set(date, n);
  }

  push(line: string, n: number): void {
    this.lines = n;
    if (this.endLine !== null) {
      this.afterEnd++;
      return;
    }
    const type = provisionLineType(line, this.config.endMarker);
    this.lineTypes[type]++;
    switch (type) {
      case 'header':
        this.dataBase(line, n);
        return;
      case 'dataBase':
        this.dataBase(line, n);
        return;
      case 'blank':
        return;
      case 'end':
        this.close();
        this.endLine = n;
        return;
      case 'employee':
        this.open(this.employeeBlock(line, n));
        return;
      case 'branchTotal': {
        const m = BRANCH_TOTAL.exec(line)!;
        this.open({ kind: 'branch', branch: m[1]!, name: m[2]!.trim(), line: n, lastLine: n, sections: [] });
        return;
      }
      case 'groupTotal': {
        const m = GROUP_TOTAL.exec(line)!;
        this.open({ kind: 'group', branch: null, name: m[1]!.trim(), line: n, lastLine: n, sections: [] });
        return;
      }
      default:
        break;
    }
    const block = this.block;
    if (!block) {
      if (type === 'unknown') {
        this.unknownOutsideBlocks++;
        if (this.unknownLines.length < UNKNOWN_LINES_KEPT) this.unknownLines.push(n);
      } else if (type === 'values') this.issue('P-8', n, 'linha de valores fora de um bloco de colaborador ou de total');
      else if (type === 'section' || type === 'titles') this.checkTitles(line, n);
      return;
    }
    block.lastLine = n;
    switch (type) {
      case 'employeeData':
        if (block.kind !== 'employee') this.issue('P-8', n, `dados de colaborador dentro do total aberto na linha ${block.line}`);
        else this.employeeData(block, line);
        return;
      case 'section':
        this.checkTitles(line, n);
        this.openSection(block, SECTION.exec(line)![1] as ProvisionSectionName, n);
        return;
      case 'titles':
        if (this.config.kind !== 'thirteenth') this.issue('P-8', n, `títulos do 13º dentro do relatório de férias (bloco da linha ${block.line})`);
        else {
          this.checkTitles(line, n);
          if (this.section === null) this.openSection(block, 'TOTAL', n);
        }
        return;
      case 'values':
        this.values(block, line, n);
        return;
      default:
        this.issue('P-8', n, `linha não reconhecida dentro do bloco aberto na linha ${block.line}`);
    }
  }

  private employeeBlock(line: string, n: number): ProvisionEmployee {
    const m = EMPLOYEE.exec(line)!;
    return { kind: 'employee', branch: m[1]!, costCenter: m[2]!, registration: m[3]!, marker: null, admission: null, dismissal: null, line: n, lastLine: n, sections: [] };
  }

  private employeeData(e: ProvisionEmployee, line: string): void {
    const at = line.indexOf('DATA ADMISSAO:');
    const marker = line.slice(0, at).trim();
    e.marker = marker === '' ? null : marker;
    e.admission = DATE.exec(line.slice(at))?.[1] ?? null;
    const dismissalAt = line.indexOf('DATA DEMISSAO');
    e.dismissal = dismissalAt >= 0 ? (DATE.exec(line.slice(dismissalAt))?.[1] ?? null) : null;
  }

  /** The titles of the columns after the section name (or the 13th titles line): the profile's, in order. */
  private checkTitles(line: string, n: number): void {
    const text = line.replace(SECTION, 'VALOR');
    let from = 0;
    for (const title of this.config.columns) {
      const at = text.indexOf(title, from);
      if (at < 0) {
        this.issue('P-8', n, `títulos das colunas diferentes do perfil: "${title}" não encontrado em ordem (provisionReports.${this.config.kind}.columns)`);
        return;
      }
      from = at + title.length;
    }
    this.titlesChecked = true;
  }

  private openSection(block: ProvisionBlock, name: ProvisionSectionName, n: number): void {
    if (this.config.kind === 'thirteenth' && name !== 'TOTAL') {
      this.issue('P-8', n, `seção ${name} no relatório de 13º (bloco da linha ${block.line})`);
      return;
    }
    // The same section printed again (a page break) continues it.
    if (this.section?.name === name) return;
    if (block.sections.some((s) => s.name === name)) {
      this.issue('P-8', n, `seção ${name} repetida no bloco da linha ${block.line}`);
      return;
    }
    const section: ProvisionSection = { name, line: n, rows: {} };
    block.sections.push(section);
    this.section = section;
  }

  private values(block: ProvisionBlock, line: string, n: number): void {
    const parsed = parseValuesLine(line);
    if (!('label' in parsed)) return;
    const row = provisionRowOf(parsed.label);
    if (row === 'info') {
      this.informative++;
      return;
    }
    if (row === null) {
      this.issue('P-8', n, `linha de valores com rótulo sem tipo ("${parsed.label}") no bloco da linha ${block.line}`);
      return;
    }
    if (this.section === null) {
      // 13th: one implicit section, TOTAL.
      if (this.config.kind === 'thirteenth') this.openSection(block, 'TOTAL', n);
      else {
        this.issue('P-8', n, `linha de valores antes de uma seção (VENCIDAS, A VENCER ou TOTAL) no bloco da linha ${block.line}`);
        return;
      }
    }
    const section = this.section!;
    const known = section.rows[row];
    if (known) {
      this.issue('P-8', n, `linha "${PROVISION_ROW_LABELS[row]}" repetida na seção ${section.name} (já lida na linha ${known.line})`);
      return;
    }
    section.rows[row] = { values: parsed.values, line: n };
  }

  private open(block: ProvisionBlock): void {
    this.close();
    this.block = block;
    this.section = null;
  }

  private close(): void {
    const b = this.block;
    if (!b) return;
    this.block = null;
    this.section = null;
    if (b.kind === 'employee') this.employees.push(b);
    else if (b.kind === 'branch') {
      const twice = this.branchTotals.find((t) => t.branch === b.branch);
      if (twice) this.issue('P-4', b.line, `total da filial ${b.branch} repetido (já lido na linha ${twice.line})`);
      else this.branchTotals.push(b);
    } else if (this.group) this.issue('P-5', b.line, `total do grupo repetido (já lido na linha ${this.group.line})`);
    else this.group = b;
  }

  end(): ProvisionReport {
    if (this.endInPage && this.endLine === null) this.endLine = this.lines;
    this.close();
    return {
      kind: this.config.kind,
      columns: this.config.columns,
      dataBase: this.dataBases.keys().next().value ?? null,
      dataBases: this.dataBases,
      employees: this.employees,
      branchTotals: this.branchTotals,
      group: this.group,
      lineTypes: this.lineTypes,
      lines: this.lines,
      endLine: this.endLine,
      afterEnd: this.afterEnd,
      informative: this.informative,
      unknownOutsideBlocks: this.unknownOutsideBlocks,
      unknownLines: this.unknownLines,
      titlesMatched: this.titlesChecked,
      issues: this.issues,
    };
  }
}

/** Reads lines in memory (numbered from 1): the tests and the small inputs. */
export function readProvision(lines: Iterable<string>, config: ProvisionReaderConfig): ProvisionReport {
  const reader = new ProvisionReader(config);
  let n = 0;
  for (const line of lines) reader.push(line, ++n);
  return reader.end();
}

const ZERO: readonly number[] = [0, 0, 0, 0, 0, 0, 0, 0];

/** The values of a row of a section (absent = zeros). */
export function rowValues(section: ProvisionSection | null, row: ProvisionRow): readonly number[] {
  return section?.rows[row]?.values ?? ZERO;
}

/**
 * The effective total of a block (8.1): the TOTAL section, if it exists; else the only section; null without sections
 * (an employee without values, `CONGELADO`). Two sections without TOTAL: not observed → `ambiguous` (P-3).
 */
export function effectiveSection(block: BlockBase): { section: ProvisionSection | null; ambiguous: boolean } {
  const total = block.sections.find((s) => s.name === 'TOTAL');
  if (total) return { section: total, ambiguous: false };
  if (block.sections.length <= 1) return { section: block.sections[0] ?? null, ambiguous: false };
  return { section: null, ambiguous: true };
}

/** Analytic (employees) or synthetic (totals only) report: P-4 applies only to the analytic one. */
export const isAnalytic = (r: ProvisionReport) => r.employees.length > 0;
