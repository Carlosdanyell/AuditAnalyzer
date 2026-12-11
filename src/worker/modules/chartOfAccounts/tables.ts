/**
 * Tables of the Plano de contas served page by page by the worker (docs/REGRAS_PLANO_DE_CONTAS.md, section 7): Plano de
 * contas (the 22 columns of the workbook, the line of the file and the validations of each account), Vínculos CVD
 * (every CVD record and how it is used) and Ocorrências (every occurrence of E01–E07 and A01–A09). A table opened from a
 * number of the Painel or of Achados has exactly that number of rows. Each row carries the CT1 record it opens in the
 * side panel. Search ignores case and accents; sorting is stable. Rows are built per filter and cached.
 */
import { CHART_ACCOUNT_FILTERS, CHART_CODE_FINDINGS, CHART_CVD_USE_LABELS, type ChartCode, type ChartFlag, type ChartIssue, type ChartTableFilter, type ChartTableId } from '../../../shared/modules/chartOfAccounts';
import { compileAdvancedFilter, conditionCount, distinctValues, type TableFields } from '../../../shared/advancedFilter';
import type { AnyTableFilter, Cell, ColumnSpec, Sort } from '../../../shared/protocol';
import type { ChartIngested } from './ingest';
import { descendantsOf } from './tree';

interface Row {
  cells: Record<string, Cell>;
  /** CT1 record of the row (opens its side panel), or null. */
  record: number | null;
}

interface Built {
  columns: ColumnSpec[];
  rows: Row[];
  searched: string[];
}

const col = (id: string, header: string, type: ColumnSpec['type'], width: number): ColumnSpec => ({ id, header, type, width });
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const SEVERITY_LABELS = { error: 'Erro', warning: 'Alerta' } as const;

/** The CT1 record an occurrence is about: the record at its line, else the first record of its first account. */
export function occurrenceRecord(state: Pick<ChartIngested, 'tree' | 'lines'>, lineToRecord: ReadonlyMap<number, number>, o: { line: number | null; accounts: string[] }): number | null {
  if (o.line !== null) {
    const at = lineToRecord.get(o.line);
    if (at !== undefined) return at;
  }
  const first = o.accounts[0];
  return first !== undefined ? (state.tree.firstIndex.get(first) ?? null) : null;
}

export class ChartTables {
  private readonly cache = new Map<string, { built: Built; order: number[] }>();
  private readonly lineToRecord: Map<number, number>;
  /** Codes of the validations of each CT1 record, in the order of the codes. */
  private readonly codesOf: ChartCode[][];

  constructor(private readonly state: ChartIngested) {
    this.lineToRecord = new Map(state.lines.map((line, i) => [line, i]));
    this.codesOf = state.rows.map(() => []);
    for (const issue of state.issues) {
      for (const o of issue.occurrences) {
        const r = occurrenceRecord(state, this.lineToRecord, o);
        if (r !== null && !this.codesOf[r]!.includes(issue.code)) this.codesOf[r]!.push(issue.code);
      }
    }
  }

  /** The CT1 records named by the occurrences of a validation. */
  recordsOf(issue: ChartIssue): Set<number> {
    const out = new Set<number>();
    for (const o of issue.occurrences) {
      const r = occurrenceRecord(this.state, this.lineToRecord, o);
      if (r !== null) out.add(r);
    }
    return out;
  }

  page(table: ChartTableId, filter: AnyTableFilter | undefined, sort: Sort | undefined, offset: number, limit: number): { columns: ColumnSpec[]; rows: Cell[][]; total: number; documents: (number | null)[] } {
    const own = filter?.chart ?? {};
    const search = filter?.search?.trim() ? normalize(filter.search.trim()) : null;
    const advanced = filter?.advanced && conditionCount(filter.advanced) > 0 ? filter.advanced : null;
    const key = JSON.stringify([table, own, search, advanced, sort ?? null]);
    let entry = this.cache.get(key);
    if (!entry) {
      const built = this.build(table, own);
      let order = built.rows.map((_, i) => i);
      if (search) order = order.filter((i) => built.searched.some((c) => normalize(String(built.rows[i]!.cells[c] ?? '')).includes(search)));
      // The advanced filter (11/12/2026), over the cells of the table; throws on a column it does not have.
      if (advanced) {
        const passes = compileAdvancedFilter(advanced, built.columns, (i, c) => built.rows[i]!.cells[c] ?? null);
        order = order.filter(passes);
      }
      if (sort) {
        const dir = sort.direction === 'desc' ? -1 : 1;
        const value = (i: number) => built.rows[i]!.cells[sort.column] ?? null;
        order.sort((x, y) => {
          const a = value(x);
          const b = value(y);
          if (a === null || b === null) return a === b ? x - y : a === null ? 1 : -1;
          const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
          return c * dir || x - y;
        });
      }
      entry = { built, order };
      this.cache.set(key, entry);
      if (this.cache.size > 16) this.cache.delete(this.cache.keys().next().value!);
    }
    const { built, order } = entry;
    const slice = order.slice(offset, offset + limit);
    return {
      columns: built.columns,
      rows: slice.map((i) => built.columns.map((c) => built.rows[i]!.cells[c.id] ?? null)),
      total: order.length,
      documents: slice.map((i) => built.rows[i]!.record),
    };
  }

  private build(table: ChartTableId, own: ChartTableFilter): Built {
    return table === 'chartCvd' ? this.cvd(own) : table === 'chartIssues' ? this.issues(own) : this.accounts(own);
  }

  /** The columns of a table for the advanced filter and, with a text column, its distinct values over the whole table. */
  fields(table: ChartTableId, column?: string): TableFields {
    const built = this.build(table, {});
    if (column === undefined) return { columns: built.columns };
    const spec = built.columns.find((c) => c.id === column);
    if (!spec) throw new Error(`A coluna ${column} não existe nesta tabela.`);
    return { columns: built.columns, values: spec.type === 'text' ? distinctValues(built.rows.length, (i) => built.rows[i]!.cells[column] ?? null) : null };
  }

  /**
   * The filters about the account of a row (CHART_ACCOUNT_FILTERS), as a test of a CT1 record; null when none is on. A
   * row without an account (an orphan CVD record, an occurrence about the file) never passes an account filter.
   */
  accountFilter(f: ChartTableFilter): ((record: number) => boolean) | null {
    if (!CHART_ACCOUNT_FILTERS.some((k) => f[k] !== undefined && !(k === 'flags' && Object.keys(f.flags ?? {}).length === 0))) return null;
    const { rows, spedCodes, tree, balanceKinds, yesLabel } = this.state;
    let inTree: Set<number> | null = null;
    const root = f.under ?? (f.structure !== undefined ? (tree.firstIndex.get(f.structure.trim()) ?? -1) : undefined);
    if (root !== undefined) inTree = root < 0 ? new Set() : new Set([root, ...descendantsOf(tree, root)]);
    const prefix = f.prefix?.trim();
    const flag = (i: number, k: ChartFlag): boolean => {
      const r = rows[i]!;
      if (k === 'blockStart') return r.blockStart !== null;
      if (k === 'blockEnd') return r.blockEnd !== null;
      if (k === 'complement') return r.complement !== '';
      return r[k] === yesLabel;
    };
    const flags = Object.entries(f.flags ?? {}) as [ChartFlag, boolean][];
    return (i) => {
      const r = rows[i]!;
      if (inTree && !inTree.has(i)) return false;
      if (f.level !== undefined && r.level !== f.level) return false;
      if (f.noLevel && r.level !== null) return false;
      if (f.kind !== undefined && (r.kind ?? 'other') !== f.kind) return false;
      if (f.sped !== undefined && spedCodes[i] !== f.sped) return false;
      if (f.blocked !== undefined && r.blocked !== f.blocked) return false;
      if (f.linked !== undefined && (r.refAccount !== '') !== f.linked) return false;
      if (f.balance !== undefined && balanceKinds[i] !== f.balance) return false;
      if (prefix && !r.account.startsWith(prefix)) return false;
      if (f.planCode !== undefined && r.planCode !== f.planCode) return false;
      for (const [k, want] of flags) if (flag(i, k) !== want) return false;
      if (f.existsFrom) {
        const d = r.existsFrom;
        if (d === null) return false;
        if (f.existsFrom.from !== undefined && d < f.existsFrom.from) return false;
        if (f.existsFrom.to !== undefined && d > f.existsFrom.to) return false;
      }
      if (f.issues !== undefined) {
        const codes = this.codesOf[i]!;
        const has = (sev: 'E' | 'A') => codes.some((c) => c.startsWith(sev));
        if (f.issues === 'none' ? codes.length > 0 : f.issues === 'error' ? !has('E') : f.issues === 'warning' ? !has('A') : codes.length === 0) return false;
      }
      return true;
    };
  }

  private accounts(f: ChartTableFilter): Built {
    const { rows, lines } = this.state;
    const columns = [
      col('line', 'Linha', 'int', 70),
      col('account', 'Conta', 'text', 120),
      col('description', 'Descrição', 'text', 300),
      col('level', 'Nível', 'int', 60),
      col('type', 'Tipo', 'text', 90),
      col('balance', 'Natureza do Saldo', 'text', 100),
      col('parent', 'Conta Superior', 'text', 120),
      col('reduced', 'Cód. Reduzido', 'text', 110),
      col('sped', 'Natureza SPED', 'text', 170),
      col('situation', 'Situação', 'text', 90),
      col('blockStart', 'Bloqueio Início', 'date', 100),
      col('blockEnd', 'Bloqueio Fim', 'date', 100),
      col('dc', 'Dígito Controle', 'text', 70),
      col('acceptsCostCenter', 'Aceita C. Custo', 'text', 80),
      col('costCenterRequired', 'C. Custo Obrig.', 'text', 80),
      col('acceptsItem', 'Aceita Item', 'text', 80),
      col('itemRequired', 'Item Obrig.', 'text', 80),
      col('acceptsValueClass', 'Aceita Cl. Valor', 'text', 80),
      col('existsFrom', 'Início Existência', 'date', 100),
      col('refAccount', 'Conta Referencial (ECD)', 'text', 160),
      col('refParent', 'Conta Ref. Superior', 'text', 140),
      col('planCode', 'Cód. Plano Ref.', 'text', 80),
      col('complement', 'Descrição Complementar', 'text', 240),
      col('codes', 'Erros e alertas', 'text', 140),
    ];
    // In this table the validation chosen keeps the accounts its occurrences name.
    let named: Set<number> | null = null;
    if (f.code !== undefined) {
      const issue = this.state.issues.find((i) => i.code === f.code);
      named = issue ? this.recordsOf(issue) : new Set<number>();
    }
    const matches = this.accountFilter(f);
    const out: Row[] = [];
    rows.forEach((r, i) => {
      if (named && !named.has(i)) return;
      if (matches && !matches(i)) return;
      out.push({
        record: i,
        cells: {
          line: lines[i]!,
          account: r.account,
          description: r.description,
          level: r.level,
          type: r.type,
          balance: r.balance,
          parent: r.parent,
          reduced: r.reduced,
          sped: r.sped,
          situation: r.situation,
          blockStart: r.blockStart,
          blockEnd: r.blockEnd,
          dc: r.dc,
          acceptsCostCenter: r.acceptsCostCenter,
          costCenterRequired: r.costCenterRequired,
          acceptsItem: r.acceptsItem,
          itemRequired: r.itemRequired,
          acceptsValueClass: r.acceptsValueClass,
          existsFrom: r.existsFrom,
          refAccount: r.refAccount,
          refParent: r.refParent,
          planCode: r.planCode,
          complement: r.complement,
          codes: this.codesOf[i]!.join(', '),
        },
      });
    });
    return { columns, rows: out, searched: ['account', 'description', 'parent', 'reduced', 'sped', 'refAccount', 'complement', 'codes'] };
  }

  private cvd(f: ChartTableFilter): Built {
    const { rows, tree } = this.state;
    const columns = [
      col('line', 'Linha', 'int', 70),
      col('account', 'Conta (CVD_CONTA)', 'text', 130),
      col('description', 'Descrição da conta', 'text', 280),
      col('refAccount', 'Conta Referencial (CVD_CTAREF)', 'text', 180),
      col('refParent', 'Conta Ref. Superior (CVD_CTASUP)', 'text', 180),
      col('planCode', 'Cód. Plano Ref. (CVD_CODPLA)', 'text', 120),
      col('use', 'Uso', 'text', 140),
    ];
    const out: Row[] = [];
    const matches = this.accountFilter(f);
    for (const { record, use } of this.state.cvd) {
      if (f.cvdUse !== undefined && use !== f.cvdUse) continue;
      const at = tree.firstIndex.get(record.fields.CVD_CONTA) ?? null;
      if (matches && (at === null || !matches(at))) continue;
      out.push({
        record: at,
        cells: {
          line: record.line,
          account: record.fields.CVD_CONTA,
          description: at === null ? '' : rows[at]!.description,
          refAccount: record.fields.CVD_CTAREF,
          refParent: record.fields.CVD_CTASUP,
          planCode: record.fields.CVD_CODPLA,
          use: CHART_CVD_USE_LABELS[use],
        },
      });
    }
    return { columns, rows: out, searched: ['account', 'description', 'refAccount', 'refParent', 'planCode', 'use'] };
  }

  private issues(f: ChartTableFilter): Built {
    const columns = [
      col('code', 'Código', 'text', 70),
      col('severity', 'Gravidade', 'text', 80),
      col('label', 'Achado', 'text', 280),
      col('line', 'Linha', 'int', 70),
      col('accounts', 'Conta(s)', 'text', 160),
      col('text', 'Ocorrência', 'text', 420),
    ];
    const out: Row[] = [];
    const matches = this.accountFilter(f);
    for (const issue of this.state.issues) {
      if (f.code !== undefined && issue.code !== f.code) continue;
      if (f.severity !== undefined && issue.severity !== f.severity) continue;
      for (const o of issue.occurrences) {
        const record = occurrenceRecord(this.state, this.lineToRecord, o);
        if (matches && (record === null || !matches(record))) continue;
        out.push({
          record,
          cells: { code: issue.code, severity: SEVERITY_LABELS[issue.severity], label: CHART_CODE_FINDINGS[issue.code], line: o.line, accounts: o.accounts.join(' · '), text: o.text },
        });
      }
    }
    return { columns, rows: out, searched: ['code', 'label', 'accounts', 'text'] };
  }
}
