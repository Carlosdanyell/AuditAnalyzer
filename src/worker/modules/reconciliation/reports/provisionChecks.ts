/**
 * Invariants of the reading of the provisions (docs/REGRAS_CONCILIADOR.md, section 8.2), GPER070 and GPER090. Every one
 * blocks the analysis ('error') and cites the lines of the file. P-8 (and part of P-3, P-4, P-5) gathers what the reader
 * could not accept; the others recount from what was read: the columns of every values line (P-1), the current balance
 * of every section (P-2), the TOTAL of the vacation sections (P-3), the employees against their branch total (P-4, only
 * in the analytic report), the branches against the group (P-5), the date (P-6) and the transfers of the group (P-7).
 */
import { parseDate } from '../../../../shared/dates';
import { formatCents, formatDay, formatInteger } from '../../../../shared/format';
import type { CheckResult } from '../../../../shared/protocol';
import {
  PROVISION_ROWS,
  PROVISION_ROW_LABELS,
  effectiveSection,
  isAnalytic,
  rowValues,
  type ProvisionBlock,
  type ProvisionInvariant,
  type ProvisionReport,
  type ProvisionRow,
  type ProvisionSection,
} from './provision';

export interface ProvisionCheckOptions {
  /** Last day of the competence of the session (days since the epoch of shared/dates), for P-6; absent = not compared. */
  competenceLast?: number;
}

const SHOWN = 5;

function listed(problems: string[]): string {
  const shown = problems.slice(0, SHOWN).join('; ');
  return problems.length > SHOWN ? `${shown}; e mais ${formatInteger(problems.length - SHOWN)}` : shown;
}

function result(id: ProvisionInvariant | 'P-1' | 'P-2' | 'P-7', label: string, problems: string[], passed: string): CheckResult {
  return { id, label: `${id} · ${label}`, severity: 'error', passed: problems.length === 0, message: problems.length === 0 ? passed : `${formatInteger(problems.length)} problema(s): ${listed(problems)}.` };
}

const blockName = (b: ProvisionBlock) => (b.kind === 'employee' ? `colaborador MAT ${b.registration} (filial ${b.branch}, linha ${b.line})` : b.kind === 'branch' ? `total da filial ${b.branch} (linha ${b.line})` : `total do grupo (linha ${b.line})`);

const allBlocks = (r: ProvisionReport): ProvisionBlock[] => [...r.employees, ...r.branchTotals, ...(r.group ? [r.group] : [])].sort((a, b) => a.line - b.line);

function issuesOf(r: ProvisionReport, invariant: ProvisionInvariant): string[] {
  return r.issues.filter((i) => i.invariant === invariant).map((i) => `linha ${i.line}: ${i.message}`);
}

/** P-1: the columns of one values line. Returns the broken identities. */
export function columnIdentities(kind: ProvisionReport['kind'], v: readonly number[]): { broken: string[]; onlyFirstInstallment: boolean } {
  const [value, additional, third, total, inss, fgts, charges, grand] = v as [number, number, number, number, number, number, number, number];
  const broken: string[] = [];
  const expectedTotal = kind === 'vacation' ? value + additional + third : value + additional - third;
  if (total !== expectedTotal) broken.push(kind === 'vacation' ? 'TOTAL FERIAS ≠ VALOR + ADICIONAIS + 1/3' : 'TOTAL 13o ≠ VALOR + ADICIONAIS − 1o PARCELA');
  if (charges !== inss + fgts) broken.push('TOT.ENCARGOS ≠ INSS + FGTS');
  if (grand !== total + charges) broken.push('TOTAL GERAL ≠ TOTAL + TOT.ENCARGOS');
  // 8.2: the sign of the 1st installment of the 13th was not verified; when only it would explain the failure, say so.
  const onlyFirstInstallment = kind === 'thirteenth' && broken.length === 1 && third !== 0 && total === value + additional + third;
  return { broken, onlyFirstInstallment };
}

const diffColumns = (a: readonly number[], b: readonly number[], columns: readonly string[]) =>
  columns.flatMap((c, i) => (a[i] !== b[i] ? [`${c} ${formatCents(a[i]!)} ≠ ${formatCents(b[i]!)}`] : []));

function sumRows(sections: readonly (ProvisionSection | null)[], row: ProvisionRow): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const s of sections) rowValues(s, row).forEach((v, i) => (out[i]! += v));
  return out;
}

/** Row by row, the differences between a section and a sum ("Saldo anterior: VALOR 1,00 ≠ 2,00"). */
function sectionDifferences(section: ProvisionSection | null, parts: readonly (ProvisionSection | null)[], columns: readonly string[]): string[] {
  const out: string[] = [];
  for (const row of PROVISION_ROWS) {
    const d = diffColumns(rowValues(section, row), sumRows(parts, row), columns);
    const line = section?.rows[row]?.line;
    if (d.length > 0) out.push(`${PROVISION_ROW_LABELS[row]}${line !== undefined ? ` (linha ${line})` : ''}: ${d.join(', ')}`);
  }
  return out;
}

export function provisionChecks(r: ProvisionReport, options: ProvisionCheckOptions = {}): CheckResult[] {
  const blocks = allBlocks(r);
  const columns = r.columns;

  // P-1: every values line.
  const p1: string[] = [];
  for (const b of blocks) {
    for (const s of b.sections) {
      for (const row of PROVISION_ROWS) {
        const v = s.rows[row];
        if (!v) continue;
        const { broken, onlyFirstInstallment } = columnIdentities(r.kind, v.values);
        if (broken.length > 0) p1.push(`linha ${v.line}: ${broken.join('; ')}${onlyFirstInstallment ? ' (fecharia somando a 1ª parcela: sinal da 1ª parcela do 13º não verificado — conferir antes de seguir)' : ''}`);
      }
    }
  }

  // P-2: every section with ATUAL.
  const p2: string[] = [];
  for (const b of blocks) {
    for (const s of b.sections) {
      const current = s.rows.ATUAL;
      if (!current) continue;
      const v = (row: ProvisionRow) => rowValues(s, row);
      const expected = columns.map((_, i) => v('ANTER')[i]! + v('NO_MES')[i]! - v('BX_FERIAS')[i]! - v('BX_RESCIS')[i]! + v('TRANSF_ENTRADA')[i]! - v('TRANSF_SAIDA')[i]!);
      const d = diffColumns(current.values, expected, columns);
      if (d.length > 0) p2.push(`linha ${current.line} (${blockName(b)}, seção ${s.name}): ${d.join(', ')}`);
    }
  }

  // P-3: vacation, TOTAL = VENCIDAS + A VENCER; two sections without TOTAL (not observed).
  const p3: string[] = issuesOf(r, 'P-3');
  for (const b of blocks) {
    if (effectiveSection(b).ambiguous) p3.push(`${blockName(b)}: seções ${b.sections.map((s) => s.name).join(' e ')} sem a seção TOTAL (não observado)`);
    if (r.kind !== 'vacation') continue;
    const of = (name: ProvisionSection['name']) => b.sections.find((s) => s.name === name) ?? null;
    const total = of('TOTAL');
    const due = of('VENCIDAS');
    const toCome = of('A VENCER');
    if (total && due && toCome) {
      const d = sectionDifferences(total, [due, toCome], columns);
      if (d.length > 0) p3.push(`${blockName(b)}, seção TOTAL (linha ${total.line}): ${d.join('; ')}`);
    }
  }

  // P-4: branch total = Σ effective totals of its employees (analytic report only).
  const analytic = isAnalytic(r);
  const p4: string[] = issuesOf(r, 'P-4');
  if (analytic) {
    const branches = [...new Set([...r.branchTotals.map((t) => t.branch!), ...r.employees.map((e) => e.branch)])].sort();
    for (const code of branches) {
      const total = r.branchTotals.find((t) => t.branch === code);
      const employees = r.employees.filter((e) => e.branch === code).map((e) => effectiveSection(e).section);
      if (!total) {
        p4.push(`filial ${code}: ${formatInteger(employees.length)} colaborador(es) sem o total da filial`);
        continue;
      }
      const d = sectionDifferences(effectiveSection(total).section, employees, columns);
      if (d.length > 0) p4.push(`${blockName(total)}: ${d.join('; ')}`);
    }
  }

  // P-5: group = Σ branch totals, by section and in the effective total.
  const p5: string[] = issuesOf(r, 'P-5');
  if (!r.group) p5.push('total do grupo ("Grupo de Empresas :") não encontrado');
  else {
    for (const s of r.group.sections) {
      const parts = r.branchTotals.map((t) => t.sections.find((x) => x.name === s.name) ?? null);
      const d = sectionDifferences(s, parts, columns);
      if (d.length > 0) p5.push(`${blockName(r.group)}, seção ${s.name}: ${d.join('; ')}`);
    }
    const effective = effectiveSection(r.group).section;
    if (effective && !r.group.sections.some((s) => s.name === effective.name)) p5.push('total do grupo sem a seção efetiva');
  }

  // P-6: one Data Base, the last day of the competence.
  const p6: string[] = issuesOf(r, 'P-6');
  if (r.dataBases.size === 0) p6.push('"Data Base:" não encontrada');
  if (r.dataBases.size > 1) p6.push(`mais de uma "Data Base": ${[...r.dataBases].map(([d, line]) => `${d} (linha ${line})`).join(', ')}`);
  if (r.dataBase !== null && options.competenceLast !== undefined) {
    const day = parseDate(r.dataBase);
    if (day !== options.competenceLast) p6.push(`Data Base ${r.dataBase} diferente do último dia da competência da sessão (${formatDay(options.competenceLast)})`);
  }

  // P-7: transfers cancel out in the group.
  const p7: string[] = [];
  if (r.group) {
    const effective = effectiveSection(r.group).section;
    const d = diffColumns(rowValues(effective, 'TRANSF_ENTRADA'), rowValues(effective, 'TRANSF_SAIDA'), columns);
    if (d.length > 0) p7.push(`total do grupo (linha ${r.group.line}), entrada × saída: ${d.join(', ')}`);
  }

  // P-8: what the reader could not accept; the end line.
  const p8: string[] = issuesOf(r, 'P-8');
  if (r.endLine === null) p8.push('linha de fim do relatório (provisionReports.endMarker) não encontrada: o arquivo pode estar incompleto');

  const lines = (n: number) => `${formatInteger(n)} linha(s) de valores`;
  const valuesLines = r.lineTypes.values - r.informative;
  return [
    result('P-1', 'Colunas de cada linha de valores (total, encargos, total geral)', p1, `${lines(valuesLines)} com as colunas fechando.`),
    result('P-2', 'Saldo atual = anterior + mês − baixas ± transferências', p2, `Saldo atual confere em ${formatInteger(blocks.reduce((n, b) => n + b.sections.filter((s) => s.rows.ATUAL).length, 0))} seção(ões).`),
    result('P-3', 'Férias: TOTAL = VENCIDAS + A VENCER', p3, r.kind === 'vacation' ? 'Seção TOTAL igual à soma das seções em todo bloco com as três.' : 'Não se aplica ao 13º (seção única).'),
    result('P-4', 'Total da filial = soma dos colaboradores', p4, analytic ? `${formatInteger(r.branchTotals.length)} filial(is) iguais à soma dos ${formatInteger(r.employees.length)} colaborador(es).` : 'Não se aplica: relatório sintético (só totais).'),
    result('P-5', 'Total do grupo = soma das filiais', p5, `Total do grupo igual à soma de ${formatInteger(r.branchTotals.length)} filial(is).`),
    result('P-6', 'Uma única Data Base, o último dia da competência', p6, `Data Base ${r.dataBase ?? ''}.`),
    result('P-7', 'Transferências de entrada = de saída no total do grupo', p7, 'Entradas e saídas iguais no total do grupo.'),
    result('P-8', 'Nenhuma linha desconhecida ou repetida dentro de um bloco', p8, `Nenhuma linha desconhecida ou repetida; fim do relatório na linha ${r.endLine ?? ''}.`),
  ];
}
