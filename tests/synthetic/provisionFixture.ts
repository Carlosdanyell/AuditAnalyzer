/**
 * Synthetic GPER070 (vacation provision) and GPER090 (13th salary provision) of the Conciliador
 * (docs/FASE_16_CONCILIADOR_PROVISOES_PDF.md, section 6.1; docs/REGRAS_CONCILIADOR.md, section 8.1). From a small
 * description (branches, employees and, per section, the base amounts of each row) it prints the spool as the
 * Protheus does (page headers with printer sequences, FF, CRLF) and computes, on its own path, what the reader must
 * find: the 8 columns of every row (P-1), the current balance (P-2), the TOTAL of the vacation sections (P-3), the
 * branch totals (P-4) and the group total (P-5).
 *
 * The cases of 6.1 are in the default description: an employee with the three sections, one with only A VENCER, one
 * with only VENCIDAS, one frozen without values (`CONGELADO`), a transfer between branches (entry and exit pair,
 * `TRANSFERENCIA`), one dismissed in the month (termination release), a negative amount in the month, registrations of
 * 4 and 5 digits followed by several spaces, blocks broken by a page header, `Rescis` alone at the start of a line
 * (continuation of the label "Valor Baixa") and one line with its columns moved 2 positions. Everything is invented:
 * group "GRUPO X", branches 01/02, registrations, cost centers and values.
 */

export type ProvisionFixtureKind = 'vacation' | 'thirteenth';
export type FxRow = 'ANTER' | 'NO_MES' | 'BX_FERIAS' | 'BX_RESCIS' | 'TRANSF_ENTRADA' | 'TRANSF_SAIDA';
export type FxRowAll = FxRow | 'ATUAL';
export type FxSection = 'VENCIDAS' | 'A VENCER' | 'TOTAL';

/** Base amounts of a row, in cents: VALOR, ADICIONAIS, 1/3 (vacation) or 1a parcela (13th), INSS, FGTS. */
export type FxBase = readonly [value: number, additional: number, third: number, inss: number, fgts: number];
export type FxRows = Partial<Record<FxRow, FxBase>>;
/** The 8 printed columns of a row. */
export type FxValues = number[];
export type FxSectionValues = Partial<Record<FxRowAll, FxValues>>;

export interface ProvisionFxEmployee {
  registration: string;
  branch: string;
  costCenter: string;
  /** Text before "DATA ADMISSAO:" (`CONGELADO`, `TRANSFERENCIA`). */
  marker?: string;
  /** dd/mm/aaaa; absent = "/  /". */
  dismissal?: string;
  /** Vacation: VENCIDAS and/or A VENCER (TOTAL printed when both); 13th: TOTAL only (implicit section). */
  sections: Partial<Record<'VENCIDAS' | 'A VENCER' | 'TOTAL', FxRows>>;
}

export interface ProvisionFixtureDescription {
  kind: ProvisionFixtureKind;
  group: string;
  branches: { code: string; name: string }[];
  dataBase: string;
  employees: ProvisionFxEmployee[];
}

export type ProvisionDefect = 'P-1' | 'P-2' | 'P-3' | 'P-4' | 'P-5' | 'P-7' | 'P-8';

export interface ProvisionFixtureOptions {
  /** Only the branch and group totals (the "sintético" report). */
  synthetic?: boolean;
  /** Lines per page before a page header (page headers also fall inside blocks). */
  pageLines?: number;
  defect?: ProvisionDefect;
  endMarker?: string;
  /**
   * The end line framed as the real spool prints it: between two rules, "*<texto de fim>  - Hora Término: …"; in the PDF
   * the frame is a drawing and the text is proportional, at the foot of the last page (validation of 23/12/2026).
   */
  framedEnd?: boolean;
}

/** Totals the reader must find: effective totals by branch and of the group (rows × 8 columns), by section too. */
export interface ProvisionFixtureTotals {
  branches: Map<string, Partial<Record<FxSection, FxSectionValues>>>;
  group: Partial<Record<FxSection, FxSectionValues>>;
  /** Effective total of the group (TOTAL, or the single section). */
  groupEffective: FxSectionValues;
  branchEffective: Map<string, FxSectionValues>;
  employees: number;
  frozen: number;
  transferred: number;
  dismissedInMonth: number;
}

export interface ProvisionFixture {
  bytes: Uint8Array;
  /** Lines after the normalization of section 4.1 (what the reader sees). */
  lines: string[];
  totals: ProvisionFixtureTotals;
  /** Line (1-based, normalized) the failing check of the defect cites. */
  defectLine?: number | undefined;
  description: ProvisionFixtureDescription;
}

export const VACATION_COLUMNS = ['VALOR', 'ADICIONAIS', '1/3 CONSTIT.', 'TOTAL FERIAS', 'I.N.S.S.', 'F.G.T.S', 'TOT.ENCARGOS', 'TOTAL GERAL'];
export const THIRTEENTH_COLUMNS = ['VALOR', 'ADICIONAIS', '1o PARCELA', 'TOTAL 13o', 'I.N.S.S.', 'F.G.T.S', 'TOT.ENCARGOS', 'TOTAL GERAL'];
export const SYNTHETIC_PROVISION_END = 'FIM DO RELATORIO DE EXEMPLO';

const ROW_ORDER: readonly FxRowAll[] = ['ANTER', 'NO_MES', 'BX_FERIAS', 'BX_RESCIS', 'TRANSF_ENTRADA', 'TRANSF_SAIDA', 'ATUAL'];
const LABELS: Record<FxRowAll, string> = {
  ANTER: 'Saldo Anter  D.Fer 30.0',
  NO_MES: 'Prov. No Mes Faltas 0.0',
  BX_FERIAS: 'Valor Baixa Ferias',
  BX_RESCIS: 'Valor Baixa Rescis',
  TRANSF_ENTRADA: 'Transf. Entr.',
  TRANSF_SAIDA: 'Transf. Saida',
  ATUAL: 'Saldo Atual  Saldo 30.0',
};

/** The 8 columns of a row from its base (P-1). */
export function columnsOf(kind: ProvisionFixtureKind, b: FxBase): FxValues {
  const [value, additional, third, inss, fgts] = b;
  const total = kind === 'vacation' ? value + additional + third : value + additional - third;
  return [value, additional, third, total, inss, fgts, inss + fgts, total + inss + fgts];
}

const add = (a: FxValues | undefined, b: FxValues | undefined, sign = 1): FxValues => Array.from({ length: 8 }, (_, i) => (a?.[i] ?? 0) + sign * (b?.[i] ?? 0));

/** ATUAL = ANTER + NO_MES − BX_FERIAS − BX_RESCIS + TRANSF_ENTRADA − TRANSF_SAIDA (P-2). */
function withCurrent(s: FxSectionValues): FxSectionValues {
  let current = add(s.ANTER, s.NO_MES);
  current = add(current, s.BX_FERIAS, -1);
  current = add(current, s.BX_RESCIS, -1);
  current = add(current, s.TRANSF_ENTRADA);
  current = add(current, s.TRANSF_SAIDA, -1);
  return { ...s, ATUAL: current };
}

function sumSections(a: FxSectionValues, b: FxSectionValues): FxSectionValues {
  const out: FxSectionValues = {};
  for (const r of ROW_ORDER) if (a[r] || b[r]) out[r] = add(a[r], b[r]);
  return out;
}

const base = (v: number, add = 0, third = Math.round(v / 3), inss = Math.round(v * 0.2), fgts = Math.round(v * 0.08)): FxBase => [v, add, third, inss, fgts];

/** The default description (vacation or 13th): two branches, the cases of 6.1. */
export function provisionFixtureDescription(kind: ProvisionFixtureKind = 'vacation'): ProvisionFixtureDescription {
  const v = kind === 'vacation';
  const one = (rows: FxRows): ProvisionFxEmployee['sections'] => (v ? { 'A VENCER': rows } : { TOTAL: rows });
  const thirteenth = (rows: FxRows): FxRows => Object.fromEntries(Object.entries(rows).map(([r, b]) => [r, [b[0], b[1], 0, b[3], b[4]] as FxBase]));
  const rowsOf = (rows: FxRows) => (v ? rows : thirteenth(rows));
  return {
    kind,
    group: 'GRUPO X',
    branches: [
      { code: '01', name: 'FILIAL UM' },
      { code: '02', name: 'FILIAL DOIS' },
    ],
    dataBase: '31/10/2026',
    employees: [
      {
        // The three sections (vacation); in the 13th, one section with a vacation release absent.
        registration: '2694',
        branch: '01',
        costCenter: '9101',
        sections: v
          ? {
              VENCIDAS: { ANTER: base(300000, 4500), BX_FERIAS: base(100000, 1500) },
              'A VENCER': { ANTER: base(150000), NO_MES: base(25000, 375) },
            }
          : { TOTAL: { ANTER: base(275000, 4000, 0), NO_MES: base(25000, 300, 0) } },
      },
      { registration: '12345', branch: '01', costCenter: '9101', sections: one(rowsOf({ ANTER: base(80000), NO_MES: base(20000, 250) })) },
      {
        // Only VENCIDAS in the vacation report.
        registration: '000103',
        branch: '01',
        costCenter: '9102',
        sections: v ? { VENCIDAS: { ANTER: base(220000), NO_MES: base(0, 1200, 400) } } : { TOTAL: { ANTER: base(180000, 0, 0), NO_MES: base(18000, 0, 0) } },
      },
      // Frozen: no values at all.
      { registration: '000104', branch: '01', costCenter: '9102', marker: 'CONGELADO', sections: {} },
      // Transferred from branch 01 to branch 02: exit here, entry there.
      { registration: '000105', branch: '01', costCenter: '9101', marker: 'TRANSFERENCIA', sections: one(rowsOf({ ANTER: base(60000), TRANSF_SAIDA: base(60000) })) },
      { registration: '000105', branch: '02', costCenter: '9201', marker: 'TRANSFERENCIA', sections: one(rowsOf({ TRANSF_ENTRADA: base(60000), NO_MES: base(15000) })) },
      // Dismissed in the month: termination release of what was provisioned.
      { registration: '9876', branch: '02', costCenter: '9201', dismissal: '20/10/2026', sections: one(rowsOf({ ANTER: base(90000, 900), NO_MES: base(7500), BX_RESCIS: base(97500, 900) })) },
      // Negative amount in the month (reversal of a provision).
      { registration: '000107', branch: '02', costCenter: '9202', sections: one(rowsOf({ ANTER: base(110000), NO_MES: base(-12000, -150) })) },
      { registration: '000108', branch: '02', costCenter: '9202', sections: one(rowsOf({ ANTER: base(140000, 2100), NO_MES: base(30000, 450) })) },
    ],
  };
}

/** Text of a value: `-?\d+,\d\d`, no thousands separator. */
export function provisionAmount(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

const ESC = 0x1b;
type Segment = string | number[];

class Printer {
  readonly lines: Segment[][] = [];
  private onPage = 0;
  private page = 0;

  constructor(
    private readonly d: ProvisionFixtureDescription,
    private readonly pageLines: number,
  ) {}

  /** Normalized line count so far (what the next line's number will be is this + 1). */
  get count(): number {
    return this.lines.length;
  }

  private raw(...segments: Segment[]): number {
    this.lines.push(segments);
    this.onPage++;
    return this.lines.length;
  }

  line(text: string): number {
    if (this.page === 0 || this.onPage >= this.pageLines) this.newPage();
    return this.raw(text);
  }

  private newPage(): void {
    const d = this.d;
    this.page++;
    this.onPage = 0;
    const routine = d.kind === 'vacation' ? 'GPER070' : 'GPER090';
    const title = d.kind === 'vacation' ? 'Provisao de Ferias' : 'Provisao de 13o Salario';
    if (this.page > 1) this.raw([0x0c]);
    this.raw([ESC, 0x28, 0x73, 0x02], '*'.repeat(132), [0x03]);
    this.raw(`*${d.group}`.padEnd(116) + `Folha..: ${String(this.page).padStart(5)}*`);
    this.raw(`*SIGA /${routine}/v.12               ${title}                                   DT.Ref.: ${d.dataBase}`);
    this.raw(`*Hora...: 08:00:00 - Grupo de Empresas: ${d.group}`.padEnd(112) + `Emissao: ${d.dataBase}*`);
    this.raw('*'.repeat(132));
    this.raw(`Data Base: ${d.dataBase}`);
    this.raw('-'.repeat(132));
  }

  bytes(): Uint8Array {
    const parts: number[] = [];
    for (const segments of this.lines) {
      if (segments.length === 1 && Array.isArray(segments[0]) && segments[0][0] === 0x0c) {
        parts.push(0x0c);
        continue;
      }
      for (const s of segments) {
        if (typeof s === 'string') for (const b of new TextEncoder().encode(s)) parts.push(b);
        else parts.push(...s);
      }
      parts.push(0x0d, 0x0a);
    }
    return new Uint8Array(parts);
  }

  /** The lines as the reader sees them: escape + 2 bytes removed, other controls removed, FF ends a line. */
  normalized(): string[] {
    const out: string[] = [];
    for (const segments of this.lines) {
      if (segments.length === 1 && Array.isArray(segments[0]) && segments[0][0] === 0x0c) {
        out.push('');
        continue;
      }
      out.push(segments.filter((s): s is string => typeof s === 'string').join(''));
    }
    return out;
  }
}

/** A values line: label, then the 8 values right-aligned in columns of 14 (or moved by `shift`). */
function valuesLine(label: string, values: FxValues, shift = 0): string {
  const width = 14;
  return label.padEnd(24 + shift) + values.map((v) => provisionAmount(v).padStart(width)).join('');
}

function sectionLine(name: string, columns: readonly string[]): string {
  return name.padEnd(22) + columns.map((c) => c.padStart(14)).join('');
}

/** Prints the spool of a description, with an optional defect of the invariants of section 8.2. */
export function provisionSpool(description: ProvisionFixtureDescription = provisionFixtureDescription(), options: ProvisionFixtureOptions = {}): ProvisionFixture {
  const d = description;
  const kind = d.kind;
  const vacation = kind === 'vacation';
  const columns = vacation ? VACATION_COLUMNS : THIRTEENTH_COLUMNS;
  const defect = options.defect;
  const p = new Printer(d, options.pageLines ?? 18);
  let defectLine: number | undefined;
  let shifted = false;

  // 1. The rows of every employee (8 columns), with the defects that change an employee.
  const employees = d.employees.map((e) => {
    const sections: Partial<Record<FxSection, FxSectionValues>> = {};
    for (const [name, rows] of Object.entries(e.sections) as [FxSection, FxRows][]) {
      const s: FxSectionValues = {};
      for (const r of ROW_ORDER) {
        const b = rows[r as FxRow];
        if (b) s[r] = columnsOf(kind, b);
      }
      sections[name] = s;
    }
    return { e, sections };
  });
  const target = employees.find((x) => Object.keys(x.sections).length > 0)!;
  const targetSection = Object.keys(target.sections)[0] as FxSection;
  if (defect === 'P-1') {
    // TOTAL FERIAS / TOTAL 13o one cent off, TOTAL GERAL along (only the identity of the total breaks).
    const row = target.sections[targetSection]!.ANTER!;
    row[3]! += 1;
    row[7]! += 1;
  }
  if (defect === 'P-7') {
    const last = employees[employees.length - 1]!;
    const s = Object.values(last.sections)[0]!;
    s.TRANSF_ENTRADA = add(s.TRANSF_ENTRADA, columnsOf(kind, base(5000)));
  }
  for (const x of employees) for (const [name, s] of Object.entries(x.sections)) x.sections[name as FxSection] = withCurrent(s);
  for (const x of employees) {
    if (vacation && x.sections.VENCIDAS && x.sections['A VENCER']) x.sections.TOTAL = sumSections(x.sections.VENCIDAS, x.sections['A VENCER']);
  }
  if (defect === 'P-2') {
    // ATUAL of INSS one cent off, TOT.ENCARGOS and TOTAL GERAL along (P-1 holds).
    const atual = target.sections[targetSection]!.ATUAL!;
    for (const i of [4, 6, 7]) atual[i]! += 1;
  }
  if (defect === 'P-3') {
    const three = employees.find((x) => x.sections.TOTAL && x.sections.VENCIDAS)!;
    const t = three.sections.TOTAL!;
    t.NO_MES = add(t.NO_MES, [0, 0, 0, 0, 1, 0, 1, 1]);
    t.ATUAL = add(t.ATUAL, [0, 0, 0, 0, 1, 0, 1, 1]);
  }
  const effective = (s: Partial<Record<FxSection, FxSectionValues>>): FxSectionValues | null => s.TOTAL ?? (Object.values(s).length === 1 ? Object.values(s)[0]! : null);

  // 2. Branch totals (by section and effective) from the employees, then the group from the branch totals.
  const totals: ProvisionFixtureTotals = {
    branches: new Map(),
    group: {},
    groupEffective: {},
    branchEffective: new Map(),
    employees: d.employees.length,
    frozen: d.employees.filter((e) => e.marker === 'CONGELADO').length,
    transferred: d.employees.filter((e) => e.marker === 'TRANSFERENCIA').length,
    dismissedInMonth: d.employees.filter((e) => e.dismissal?.endsWith(d.dataBase.slice(2))).length,
  };
  const totalSections: readonly FxSection[] = vacation ? ['VENCIDAS', 'A VENCER', 'TOTAL'] : ['TOTAL'];
  for (const b of d.branches) {
    const of = employees.filter((x) => x.e.branch === b.code);
    const s: Partial<Record<FxSection, FxSectionValues>> = {};
    for (const name of totalSections) {
      let acc: FxSectionValues = {};
      for (const x of of) {
        const part = name === 'TOTAL' ? effective(x.sections) : (x.sections[name] ?? null);
        if (part) acc = sumSections(acc, part);
      }
      s[name] = full(acc);
    }
    totals.branches.set(b.code, s);
  }
  if (defect === 'P-4') {
    const t = totals.branches.get(d.branches[0]!.code)!.TOTAL!;
    t.NO_MES = add(t.NO_MES, [0, 0, 0, 0, 1, 0, 1, 1]);
    t.ATUAL = add(t.ATUAL, [0, 0, 0, 0, 1, 0, 1, 1]);
  }
  for (const name of totalSections) {
    let acc: FxSectionValues = {};
    for (const b of d.branches) acc = sumSections(acc, totals.branches.get(b.code)![name]!);
    totals.group[name] = full(acc);
  }
  if (defect === 'P-5') {
    const t = totals.group.TOTAL!;
    t.NO_MES = add(t.NO_MES, [0, 0, 0, 0, 1, 0, 1, 1]);
    t.ATUAL = add(t.ATUAL, [0, 0, 0, 0, 1, 0, 1, 1]);
  }
  for (const [code, s] of totals.branches) totals.branchEffective.set(code, s.TOTAL!);
  totals.groupEffective = totals.group.TOTAL!;

  // 3. Printing.
  const printRows = (s: FxSectionValues, total: boolean, mark?: { row: FxRowAll; onLine: (n: number) => void }) => {
    let afterFerias = false;
    for (const r of ROW_ORDER) {
      const values = s[r] ?? (total ? [0, 0, 0, 0, 0, 0, 0, 0] : undefined);
      if (!values) continue;
      if (!vacation && r === 'BX_FERIAS') continue;
      let label = LABELS[r];
      // "Rescis" alone at the start of the line: continuation of "Valor Baixa" (error 4 of the prototype).
      if (r === 'BX_RESCIS' && afterFerias) label = 'Rescis';
      // One line with its columns moved 2 positions (error 3 of the prototype).
      const shift = !shifted && !total && r === 'NO_MES' ? 2 : 0;
      if (shift) shifted = true;
      const n = p.line(valuesLine(label, values, shift));
      if (mark && mark.row === r) mark.onLine(n);
      afterFerias = r === 'BX_FERIAS';
      if (total && r === 'NO_MES') {
        // Informative line of the totals ("No Mes-Baixa"): ignored by the reader.
        p.line(valuesLine('Prov. No Mes-Baixa', add(add(s.NO_MES, s.BX_FERIAS, -1), s.BX_RESCIS, -1)));
      }
    }
  };
  const printSections = (sections: Partial<Record<FxSection, FxSectionValues>>, total: boolean, mark?: { section: FxSection; row: FxRowAll; onLine: (n: number) => void }) => {
    if (!vacation) {
      if (!sections.TOTAL) return;
      p.line(sectionLine('', columns));
      printRows(sections.TOTAL, total, mark?.section === 'TOTAL' ? mark : undefined);
      return;
    }
    for (const name of ['VENCIDAS', 'A VENCER', 'TOTAL'] as const) {
      const s = sections[name];
      if (!s) continue;
      p.line(sectionLine(name, columns));
      printRows(s, total, mark?.section === name ? mark : undefined);
    }
  };

  const threeSections = employees.find((y) => y.sections.TOTAL && y.sections.VENCIDAS);
  const markOf = (x: (typeof employees)[number]): Parameters<typeof printSections>[2] => {
    if (defect === 'P-3' && x === threeSections) return { section: 'TOTAL', row: 'NO_MES', onLine: (n) => (defectLine = n) };
    if (x !== target) return undefined;
    if (defect === 'P-1') return { section: targetSection, row: 'ANTER', onLine: (n) => (defectLine = n) };
    if (defect === 'P-2') return { section: targetSection, row: 'ATUAL', onLine: (n) => (defectLine = n) };
    return undefined;
  };

  for (const b of d.branches) {
    if (!options.synthetic) {
      for (const x of employees.filter((y) => y.e.branch === b.code)) {
        const e = x.e;
        const name = `COLABORADOR ${e.registration}`.padEnd(30);
        const vacationBase = vacation ? 'DT.BASE FER: 01/03/2026 ' : '';
        p.line(`FILIAL: ${e.branch} CCTO: ${e.costCenter.padEnd(9)} MAT: ${e.registration.padEnd(6)}   NOME: ${name} ${vacationBase}SALARIO: 3000,00`);
        p.line(`${(e.marker ?? '').padEnd(14)}DATA ADMISSAO: 01/03/2020   DATA DEMISSAO: ${e.dismissal ?? '/  /'}`);
        if (defect === 'P-8' && x === employees[1]) defectLine = p.line('LINHA SEM TIPO DENTRO DO BLOCO');
        printSections(x.sections, false, markOf(x));
      }
    }
    const t = totals.branches.get(b.code)!;
    const label = p.line(`FILIAL: ${b.code} - ${b.name}`);
    if (defect === 'P-4' && b === d.branches[0]) defectLine = label;
    printSections(t, true);
  }
  const groupLabel = p.line(`Grupo de Empresas : ${d.group}`);
  if (defect === 'P-5' || defect === 'P-7') defectLine = groupLabel;
  printSections(totals.group, true);
  if (options.framedEnd) {
    p.line('*'.repeat(132));
    p.line(`*${options.endMarker ?? SYNTHETIC_PROVISION_END}`.padEnd(100) + '- Hora Termino: 12:00:00');
    p.line('*'.repeat(132));
  } else {
    p.line(options.endMarker ?? SYNTHETIC_PROVISION_END);
    // After the end: the parameters of the report (ignored by the reader).
    p.line('Pergunta 01 : Filial De ? 01');
    p.line('Pergunta 02 : Filial Ate ? 99');
  }

  return { bytes: p.bytes(), lines: p.normalized(), totals, defectLine, description: d };
}

/** Every row of a total, zeros included, with ATUAL recomputed from the others (P-2). */
function full(s: FxSectionValues): FxSectionValues {
  const out: FxSectionValues = {};
  for (const r of ROW_ORDER) out[r] = s[r] ?? [0, 0, 0, 0, 0, 0, 0, 0];
  return withCurrent(out);
}
