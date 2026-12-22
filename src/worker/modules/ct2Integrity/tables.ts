/**
 * Tables of the CT2 module served page by page by the worker (docs/REGRAS_CT2_INTEGRIDADE.md, section 9): Documentos,
 * Lotes, Dias, Exceções and Base. A table opened from the board of the panel is filtered by the same marks the panel
 * counts (or by the code, in Exceções), so it has exactly that number of rows. Rows are indexes in typed arrays; the
 * results are cached per (table, filter, sort).
 */
import { CT2_ENTITY_PAIRS, CT2_FIELDS, CT2_TESTS, type Ct2Field, type Ct2TestCode } from '../../../config/ct2IntegritySchema';
import { INVALID_TIME } from '../../../shared/dates';
import {
  CT2_ACCOUNT_GROUPS,
  CT2_ACCOUNT_GROUP_LABEL,
  CT2_FINDING_GROUP_LABEL,
  CT2_ORIGIN_LABEL,
  CT2_TEST_INFO,
  type Ct2AccountGroup,
  type Ct2Filter,
  type Ct2Level,
  type Ct2TableFilter,
  type Ct2TableId,
} from '../../../shared/modules/ct2Integrity';
import { compileAdvancedFilter, distinctValues, type AdvancedFilter, type TableFields } from '../../../shared/advancedFilter';
import type { Cell, ColumnSpec, Sort, TableTotals } from '../../../shared/protocol';
import { ACCOUNT_GROUP_FIELDS, ct2Accounts } from './accounts';
import { compensationText, documentOriginOf, type Ct2Analysis } from './analysis';
import { applicableFilter, filterIndex, filterKey, itemPasses, sameKeyDocuments, selectCt2, type Ct2FilterIndex, type Ct2Selection } from './filter';
import { documentAt, findingAt, findingReason, itemPosition } from './findings';
import type { Ct2Ingested } from './ingest';
import { BIT, marksOf } from './marks';
import { textOf } from './profile';
import { segmentMap, type Ct2SegmentMap } from './segments';
import { lineOrdinal } from './values';

/** Tables whose rows are the same under any filter (the filter only hides some); Contas is built for each filter. */
type FixedTableId = Exclude<Ct2TableId, 'ct2Accounts'>;

interface TableDef {
  rows: number;
  columns(filter: Ct2TableFilter): ColumnSpec[];
  /** Every column the advanced filter can use (Base: the extra ones of the extraction too); default columns({}). */
  filterColumns?(): ColumnSpec[];
  cell(k: number, column: string): Cell;
  /** Rows that pass the common filter (the part of it the table applies). */
  passes(k: number, selection: Ct2Selection): boolean;
  /** Rows of a test: its mark (or its code, in Exceções). */
  has(k: number, code: Ct2TestCode): boolean;
  /** The filters of this table only (group in Exceções, intervention in Lotes). */
  only?(k: number, filter: Ct2TableFilter): boolean;
  /** Columns searched (text). */
  searched: string[];
  /** Document block of a row, for the side panel of the screen (null for a batch or a day). */
  document?(k: number): number | null;
  /** The tests a row can be filtered by: the marks of its level (one bit per test) or, in Exceções, the code of the finding. */
  marks?: Uint32Array;
  /** Tests whose marks the table lists (Teste filter). */
  tests?: Ct2TestCode[];
  testOf?(k: number): Ct2TestCode;
  /** Segment, debit and credit of a row, for the totals of the selection. */
  amounts?(k: number): readonly [segment: number, debit: number, credit: number];
  /** Rows that repeat lines (Ocorrências): the Base position of a row, null when it is not a line. */
  position?(k: number): number | null;
}

const LEVELS = { line: 'Linha', document: 'Documento', batch: 'Lote', day: 'Dia', profile: 'Perfil' } as const;
const SEVERITY = { error: 'Erro', warning: 'Alerta', info: 'Info' } as const;
const TEST_HEADER: Partial<Record<Ct2TestCode, string>> = {
  B1: 'B1 Desbalanceado?',
  B2: 'B2 Desbalanceado?',
  B3: 'B3 Desbalanceado?',
  B4: 'B4 Compensação adjacente',
  B5: 'B5 Exceção?',
  E2: 'E2 Lacuna na numeração?',
  E6: 'E6 Dia não útil?',
  P3: 'P3 Seq CTK repetido?',
  P4: 'P4 Atingiu limite de linhas?',
};
const testHeader = (code: Ct2TestCode) => TEST_HEADER[code] ?? `${code} Exceção?`;
/** Headers of the entity columns in Exceções (Phase 14, section 4.5). */
const ENTITY_HEADER: Record<(typeof CT2_ENTITY_PAIRS)[number][number], string> = {
  costCenterDebit: 'CC D',
  costCenterCredit: 'CC C',
  itemDebit: 'Item D',
  itemCredit: 'Item C',
  valueClassDebit: 'Classe D',
  valueClassCredit: 'Classe C',
};

const col = (id: string, header: string, type: ColumnSpec['type'], width: number): ColumnSpec => ({ id, header, type, width });
const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const yesNo = (v: boolean) => (v ? 'Sim' : 'Não');

/** Fields of the Base shown by default: the mapped ones (section 2). */
const MAIN_FIELDS: readonly Ct2Field[] = CT2_FIELDS;



export class Ct2Tables {
  private readonly defs: Record<FixedTableId, TableDef>;
  private readonly accountDefs = new Map<string, TableDef>();
  private readonly totalsCache = new WeakMap<Uint32Array, TableTotals | null>();
  private readonly cache = new Map<string, Uint32Array>();
  private readonly selections = new Map<string, Ct2Selection>();
  private readonly map: Ct2SegmentMap;
  private readonly index: Ct2FilterIndex;
  private readonly on: (code: Ct2TestCode) => boolean;
  private readonly present: Set<Ct2Field>;

  constructor(
    private readonly base: Ct2Ingested,
    private readonly a: Ct2Analysis,
    map?: Ct2SegmentMap,
    index?: Ct2FilterIndex,
  ) {
    this.map = map ?? segmentMap(base, a.blocks);
    this.index = index ?? filterIndex(base, this.map);
    const states = new Map(a.tests.map((t) => [t.code, t]));
    this.on = (code) => states.get(code)!.state === 'on';
    this.present = new Set(base.reconciliation.files.flatMap((f) => f.header.mapped.map((m) => m.field as Ct2Field)));
    this.defs = {
      ct2Documents: this.documents(),
      ct2Batches: this.batches(),
      ct2Days: this.days(),
      ct2Exceptions: this.exceptions(),
      ct2Base: this.lines(),
    };
  }

  page(
    table: Ct2TableId,
    filter: Ct2TableFilter = {},
    sort: Sort | undefined,
    offset: number,
    limit: number,
  ): { columns: ColumnSpec[]; rows: Cell[][]; total: number; documents?: (number | null)[]; totals?: TableTotals } {
    const def = this.def(table, filter);
    const columns = def.columns(filter);
    const rows = this.rows(table, def, filter, sort);
    const out: Cell[][] = [];
    const documents: (number | null)[] = [];
    for (let n = offset; n < Math.min(rows.length, offset + limit); n++) {
      out.push(columns.map((c) => def.cell(rows[n]!, c.id)));
      if (def.document) documents.push(def.document(rows[n]!));
    }
    return { columns, rows: out, total: rows.length, ...(def.document && { documents }), ...this.totals(def, rows) };
  }

  /** The rows of a table under its filters, for the export of the selection: the columns, each cell and the totals. */
  selected(table: Ct2TableId, filter: Ct2TableFilter, sort: Sort | undefined): { columns: ColumnSpec[]; total: number; cell(n: number, column: string): Cell; totals?: TableTotals } {
    const def = this.def(table, filter);
    const rows = this.rows(table, def, filter, sort);
    return { columns: def.columns(filter), total: rows.length, cell: (n, column) => def.cell(rows[n]!, column), ...this.totals(def, rows) };
  }

  /** The groupings Contas offers: the ones with a column in the extraction. */
  accountGroups(): Ct2AccountGroup[] {
    return CT2_ACCOUNT_GROUPS.filter((g) => ACCOUNT_GROUP_FIELDS[g].some((f) => this.present.has(f)));
  }

  private def(table: Ct2TableId, filter: Ct2TableFilter): TableDef {
    if (table === 'ct2Accounts') return this.accounts(filter);
    const def = this.defs[table];
    if (!def) throw new Error(`Tabela ${String(table)} não existe nesta análise.`);
    return def;
  }

  /** Debit and credit of the rows by segment; Ocorrências adds each line once, and none without a finding of a line. */
  private totals(def: TableDef, rows: Uint32Array): { totals?: TableTotals } {
    let totals = this.totalsCache.get(rows);
    if (totals === undefined) {
      const { segments, ofPosition } = this.map;
      const { debit, credit } = this.a.blocks;
      const sums = segments.map(() => ({ used: false, debit: 0, credit: 0 }));
      const add = (segment: number, d: number, c: number) => {
        const s = sums[segment]!;
        s.used = true;
        s.debit += d;
        s.credit += c;
      };
      let distinctLines = 0;
      if (def.position) {
        const seen = new Uint8Array(this.base.order.length);
        for (const k of rows) {
          const pos = def.position(k);
          if (pos === null || seen[pos]) continue;
          seen[pos] = 1;
          distinctLines++;
          add(ofPosition[pos]!, debit[pos]!, credit[pos]!);
        }
      } else if (def.amounts) for (const k of rows) add(...def.amounts(k));
      const used = sums.flatMap((s, n) => (s.used ? [{ label: segments[n]!.label, debitCents: s.debit, creditCents: s.credit }] : []));
      totals = used.length > 0 ? { segments: used, ...(def.position && { distinctLines }) } : null;
      this.totalsCache.set(rows, totals);
    }
    return totals ? { totals } : {};
  }

  /**
   * Rows of each table with each test under the common filter (the part each table applies, without its own filters):
   * the totals the tables show when opened with that test (the list and the Teste filter of the Análise).
   */
  testCounts(filter: Ct2Filter, advanced: readonly { table: Ct2TableId; filter: AdvancedFilter }[] = []): Record<FixedTableId, Map<Ct2TestCode, number>> {
    const out = {} as Record<FixedTableId, Map<Ct2TestCode, number>>;
    for (const table of Object.keys(this.defs) as FixedTableId[]) {
      const def = this.defs[table];
      const counts = new Map<Ct2TestCode, number>();
      out[table] = counts;
      // An advanced filter counts on the table it was built for only.
      const own = advanced.find((x) => x.table === table);
      const rows = this.rows(table, def, own ? { ...filter, advanced: own.filter } : filter, undefined);
      if (def.testOf) {
        for (const k of rows) {
          const code = def.testOf(k);
          counts.set(code, (counts.get(code) ?? 0) + 1);
        }
        continue;
      }
      if (!def.marks || !def.tests) continue;
      const bits = def.tests.map((code) => BIT[code]);
      const tally = new Float64Array(bits.length);
      const mask = bits.reduce((m, b) => m | b, 0);
      for (const k of rows) {
        const m = def.marks[k]! & mask;
        if (m === 0) continue;
        for (let t = 0; t < bits.length; t++) if (m & bits[t]!) tally[t]!++;
      }
      def.tests.forEach((code, t) => counts.set(code, tally[t]!));
    }
    return out;
  }

  /**
   * The columns the advanced filter can use on a table and, with a column, its distinct texts in code-unit order ('' =
   * empty first) with the rows of each, over the whole table: the choices of "na lista".
   */
  fields(table: Ct2TableId, column?: string): TableFields {
    const def = this.def(table, {});
    const columns = def.filterColumns ? def.filterColumns() : def.columns({});
    if (column === undefined) return { columns };
    const spec = columns.find((c) => c.id === column);
    if (!spec) throw new Error(`A coluna ${column} não existe nesta tabela.`);
    if (spec.type !== 'text') return { columns, values: null };
    return { columns, values: distinctValues(def.rows, (k) => def.cell(k, column)) };
  }

  /** The selection of a common filter, kept for the last few filters. */
  private selection(filter: Ct2Filter): Ct2Selection {
    const key = filterKey(filter);
    let s = this.selections.get(key);
    if (!s) {
      s = selectCt2(this.index, this.a, this.base, filter);
      this.selections.set(key, s);
      if (this.selections.size > 4) this.selections.delete(this.selections.keys().next().value!);
    }
    return s;
  }

  private rows(table: Ct2TableId, def: TableDef, filter: Ct2TableFilter, sort: Sort | undefined): Uint32Array {
    const common = applicableFilter(table, filter);
    const own = {
      group: table === 'ct2Exceptions' ? (filter.group ?? null) : null,
      intervention: table === 'ct2Batches' ? filter.intervention === true : false,
      document: table === 'ct2Base' ? (filter.document ?? null) : null,
      groupBy: table === 'ct2Accounts' ? (filter.groupBy ?? 'account') : null,
    };
    const advanced = filter.advanced && filter.advanced.groups.some((g) => g.conditions.length > 0) ? filter.advanced : null;
    const key = JSON.stringify([table, filterKey(common), own, filter.test ?? null, filter.search?.trim() || null, advanced, sort ?? null]);
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }
    const kept: number[] = [];
    const needle = filter.search?.trim() ? normalize(filter.search.trim()) : null;
    // The rows of Contas are already the ones of the common filter.
    const selection = table !== 'ct2Accounts' && Object.keys(common).length > 0 ? this.selection(common) : null;
    // Throws on a column the table does not have or an incomplete condition (the screen shows the message).
    const passesAdvanced = advanced ? compileAdvancedFilter(advanced, def.filterColumns ? def.filterColumns() : def.columns({}), (k, c) => def.cell(k, c)) : null;
    const keep = (k: number) => {
      if (selection && !def.passes(k, selection)) return;
      if (filter.test && !def.has(k, filter.test)) return;
      if (def.only && !def.only(k, filter)) return;
      if (needle && !def.searched.some((c) => normalize(String(def.cell(k, c) ?? '')).includes(needle))) return;
      if (passesAdvanced && !passesAdvanced(k)) return;
      kept.push(k);
    };
    if (own.document !== null) {
      // Base of one document: its key in every segment, in the order of the Base.
      const b = this.a.blocks;
      for (const d of sameKeyDocuments(this.base, this.a, own.document)) for (let p = b.documentStart[d]!; p < b.documentStart[d + 1]!; p++) keep(p);
    } else for (let k = 0; k < def.rows; k++) keep(k);
    let rows = Uint32Array.from(kept);
    if (sort) {
      const values = Array.from(rows, (k) => def.cell(k, sort.column));
      const index = Array.from(rows.keys());
      const dir = sort.direction === 'desc' ? -1 : 1;
      index.sort((x, y) => {
        const a = values[x] ?? null;
        const b = values[y] ?? null;
        if (a === null || b === null) return a === b ? x - y : a === null ? 1 : -1;
        const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
        return c * dir || x - y;
      });
      rows = Uint32Array.from(index, (i) => rows[i]!);
    }
    this.cache.set(key, rows);
    if (this.cache.size > 16) this.cache.delete(this.cache.keys().next().value!);
    return rows;
  }

  // ── helpers ──

  private text(field: Ct2Field, i: number): string {
    return textOf(this.base.store.text[field as 'batch'], i);
  }

  /** The tests of a level that are on (and the extra ones the table shows), in the order of the configuration. */
  private levelTests(level: Exclude<Ct2Level, 'profile'>, extra: Ct2TestCode[] = []): Ct2TestCode[] {
    return CT2_TESTS.filter((c) => (CT2_TEST_INFO[c].level === level || extra.includes(c)) && this.on(c));
  }

  /** Columns of the tests of a level that are on (Sim/Não; B4 is its result). */
  private testColumns(level: Exclude<Ct2Level, 'profile'>, extra: Ct2TestCode[] = []): ColumnSpec[] {
    return CT2_TESTS.filter((c) => (CT2_TEST_INFO[c].level === level || extra.includes(c)) && this.on(c)).map((c) =>
      col(`t:${c}`, testHeader(c), 'text', c === 'B4' ? 170 : 90),
    );
  }

  private testCell(marks: Uint32Array, k: number, column: string): Cell | undefined {
    if (!column.startsWith('t:')) return undefined;
    const code = column.slice(2) as Ct2TestCode;
    return yesNo((marks[k]! & BIT[code]) !== 0);
  }

  private documents(): TableDef {
    const { a, base, map } = this;
    const b = a.blocks;
    const columns = [
      col('segment', 'Segmento', 'text', 150),
      col('date', 'Data', 'date', 100),
      col('batch', 'Lote', 'text', 80),
      col('subBatch', 'Sub-lote', 'text', 70),
      col('document', 'Documento', 'text', 90),
      col('lines', 'Linhas', 'int', 70),
      col('debit', 'Débito', 'money', 120),
      col('credit', 'Crédito', 'money', 120),
      col('difference', 'Diferença', 'money', 110),
      col('origin', 'Origem do documento', 'text', 130),
      ...this.testColumns('document', ['P3', 'P4']),
      col('linesWithException', 'Linhas com exceção', 'int', 90),
      col('routine', 'Rotina (1ª linha)', 'text', 100),
      col('history', 'Histórico (1ª linha)', 'text', 260),
    ];
    const first = (d: number) => base.order[b.documentStart[d]!]!;
    return {
      rows: b.documents,
      columns: () => columns,
      passes: (d, s) => s.document[d] === 1,
      has: (d, code) => (a.marks.document[d]! & BIT[code]) !== 0,
      marks: a.marks.document,
      tests: this.levelTests('document', ['P3', 'P4']),
      document: (d) => d,
      amounts: (d) => [map.ofDocument[d]!, b.documentDebit[d]!, b.documentCredit[d]!],
      searched: ['document', 'batch', 'routine', 'history'],
      cell: (d, c) => {
        const i = first(d);
        switch (c) {
          case 'segment':
            return map.segments[map.ofDocument[d]!]!.label;
          case 'date':
            return base.store.day.get(i);
          case 'batch':
          case 'subBatch':
          case 'document':
            return this.text(c, i);
          case 'lines':
            return b.documentStart[d + 1]! - b.documentStart[d]!;
          case 'debit':
            return b.documentDebit[d]!;
          case 'credit':
            return b.documentCredit[d]!;
          case 'difference':
            return b.documentDebit[d]! - b.documentCredit[d]!;
          case 'origin':
            return CT2_ORIGIN_LABEL[documentOriginOf(a, d)];
          case 't:B4':
            return compensationText(a, base, d) ?? '';
          case 't:E2':
            return lineOrdinal(this.text('line', base.order[b.documentStart[d + 1]! - 1]!)) === null ? '' : yesNo((a.marks.document[d]! & BIT.E2) !== 0);
          case 'linesWithException':
            return a.documentExceptionLines[d]!;
          case 'routine':
            return this.text('routine', i);
          case 'history':
            return this.text('history', i);
          default:
            return this.testCell(a.marks.document, d, c) ?? null;
        }
      },
    };
  }

  private batches(): TableDef {
    const { a, base, map } = this;
    const b = a.blocks;
    const columns = [
      col('segment', 'Segmento', 'text', 150),
      col('date', 'Data', 'date', 100),
      col('batch', 'Lote', 'text', 80),
      col('subBatch', 'Sub-lote', 'text', 70),
      col('documents', 'Documentos', 'int', 90),
      col('manualDocuments', 'Documentos manuais', 'int', 90),
      col('mixedDocuments', 'Documentos mistos', 'int', 90),
      col('lines', 'Linhas', 'int', 70),
      col('debit', 'Débito', 'money', 120),
      col('credit', 'Crédito', 'money', 120),
      col('difference', 'Diferença', 'money', 110),
      ...this.testColumns('batch'),
      ...(this.on('B1') ? [col('unbalanced', 'Documentos desbalanceados', 'int', 110)] : []),
    ];
    const first = (k: number) => base.order[b.documentStart[b.batchStart[k]!]!]!;
    return {
      rows: b.batches,
      columns: () => columns,
      passes: (k, s) => s.batch[k] === 1,
      has: (k, code) => (a.marks.batch[k]! & BIT[code]) !== 0,
      marks: a.marks.batch,
      tests: this.levelTests('batch'),
      // A batch with manual intervention: at least one Manual or Misto document (section 3.4).
      only: (k, filter) => !filter.intervention || a.batchManualDocuments[k]! + a.batchMixedDocuments[k]! > 0,
      amounts: (k) => [map.ofBatch[k]!, b.batchDebit[k]!, b.batchCredit[k]!],
      searched: ['batch'],
      cell: (k, c) => {
        const i = first(k);
        switch (c) {
          case 'segment':
            return map.segments[map.ofBatch[k]!]!.label;
          case 'date':
            return base.store.day.get(i);
          case 'batch':
          case 'subBatch':
            return this.text(c, i);
          case 'documents':
            return b.batchStart[k + 1]! - b.batchStart[k]!;
          case 'manualDocuments':
            return a.batchManualDocuments[k]!;
          case 'mixedDocuments':
            return a.batchMixedDocuments[k]!;
          case 'lines':
            return b.documentStart[b.batchStart[k + 1]!]! - b.documentStart[b.batchStart[k]!]!;
          case 'debit':
            return b.batchDebit[k]!;
          case 'credit':
            return b.batchCredit[k]!;
          case 'difference':
            return b.batchDebit[k]! - b.batchCredit[k]!;
          case 'unbalanced':
            return a.batchUnbalanced[k]!;
          default:
            return this.testCell(a.marks.batch, k, c) ?? null;
        }
      },
    };
  }

  private days(): TableDef {
    const { a, map } = this;
    const b = a.blocks;
    const columns = [
      col('segment', 'Segmento', 'text', 150),
      col('date', 'Data', 'date', 100),
      col('batches', 'Lotes', 'int', 70),
      col('documents', 'Documentos', 'int', 90),
      col('lines', 'Linhas', 'int', 70),
      col('debit', 'Débito', 'money', 120),
      col('credit', 'Crédito', 'money', 120),
      col('difference', 'Diferença', 'money', 110),
      ...this.testColumns('day'),
    ];
    return {
      rows: b.days,
      columns: () => columns,
      passes: (k, s) => s.day[k] === 1,
      has: (k, code) => (a.marks.day[k]! & BIT[code]) !== 0,
      marks: a.marks.day,
      tests: this.levelTests('day'),
      amounts: (k) => [map.ofDay[k]!, b.dayDebit[k]!, b.dayCredit[k]!],
      searched: [],
      cell: (k, c) => {
        switch (c) {
          case 'segment':
            return map.segments[map.ofDay[k]!]!.label;
          case 'date':
            return a.dayNumber[k]!;
          case 'batches':
            return b.dayStart[k + 1]! - b.dayStart[k]!;
          case 'documents':
            return b.batchStart[b.dayStart[k + 1]!]! - b.batchStart[b.dayStart[k]!]!;
          case 'lines':
            return b.documentStart[b.batchStart[b.dayStart[k + 1]!]!]! - b.documentStart[b.batchStart[b.dayStart[k]!]!]!;
          case 'debit':
            return b.dayDebit[k]!;
          case 'credit':
            return b.dayCredit[k]!;
          case 'difference':
            return b.dayDebit[k]! - b.dayCredit[k]!;
          case 't:E6':
            return a.dayNumber[k] === INVALID_TIME ? '' : yesNo((a.marks.day[k]! & BIT.E6) !== 0);
          default:
            return this.testCell(a.marks.day, k, c) ?? null;
        }
      },
    };
  }

  /**
   * The findings (decision 1 of 10/11/2026): Exceção (Erro, then Alerta, the order of the Excecoes tab), Conferir com
   * aprovação and Informativo, with the context of the line (Phase 14, section 4.5); empty for a batch, a day or a document.
   */
  private exceptions(): TableDef {
    const { a, base, map, present } = this;
    const b = a.blocks;
    const entities = CT2_ENTITY_PAIRS.flat().filter((f) => present.has(f));
    const optional = (field: Ct2Field, spec: ColumnSpec) => (present.has(field) ? [spec] : []);
    const columns = [
      col('code', 'Código', 'text', 60),
      col('test', 'Teste', 'text', 260),
      col('level', 'Nível', 'text', 90),
      col('severity', 'Severidade', 'text', 110),
      col('segment', 'Segmento', 'text', 150),
      col('date', 'Data', 'date', 100),
      col('batch', 'Lote', 'text', 80),
      col('subBatch', 'Sub-lote', 'text', 70),
      col('document', 'Documento', 'text', 90),
      col('line', 'Linha', 'text', 60),
      col('file', 'Arquivo', 'text', 140),
      col('sourceRow', 'Linha na origem', 'int', 90),
      col('debitAccount', 'Conta D', 'text', 100),
      col('creditAccount', 'Conta C', 'text', 100),
      ...entities.map((f) => col(f, ENTITY_HEADER[f], 'text', 90)),
      col('value', 'Valor', 'money', 120),
      ...optional('amountCurrency1', col('amountCurrency1', 'Valor Moeda1', 'money', 120)),
      col('history', 'Histórico', 'text', 260),
      ...optional('routine', col('routine', 'Rotina', 'text', 100)),
      ...optional('manual', col('manual', 'Lcto Manual?', 'text', 90)),
      col('reason', 'Motivo', 'text', 320),
      col('group', 'Grupo', 'text', 150),
    ];
    const severity = new Map(a.tests.map((t) => [t.code, t.severity]));
    const item = (n: number) => {
      const f = findingAt(a, n);
      const position = itemPosition(b, f.level, f.item);
      return { ...f, k: f.item, position, i: base.order[position]! };
    };
    const lineText = (field: Ct2Field, level: Ct2Level, i: number) => (level === 'line' ? this.text(field, i) : null);
    return {
      rows: a.findings.count,
      columns: () => columns,
      passes: (n, s) => {
        const f = findingAt(a, n);
        return itemPasses(s, f.level, f.item);
      },
      has: (n, code) => CT2_TESTS[a.findings.test.get(n)] === code,
      testOf: (n) => CT2_TESTS[a.findings.test.get(n)]!,
      only: (n, filter) => !filter.group || findingAt(a, n).group === filter.group,
      document: (n) => {
        const f = findingAt(a, n);
        return f.level === 'document' ? f.item : f.level === 'line' ? documentAt(b, f.item) : null;
      },
      position: (n) => {
        const f = findingAt(a, n);
        return f.level === 'line' ? f.item : null;
      },
      searched: ['code', 'test', 'batch', 'document', 'history', 'routine'],
      cell: (n, c) => {
        const { code, k, level, position, i, group } = item(n);
        switch (c) {
          case 'code':
            return code;
          case 'test':
            return CT2_TEST_INFO[code].label;
          case 'level':
            return LEVELS[level];
          case 'severity':
            return SEVERITY[severity.get(code)!];
          case 'group':
            return CT2_FINDING_GROUP_LABEL[group];
          case 'segment':
            return map.segments[map.ofPosition[position]!]!.label;
          case 'date':
            return base.store.day.get(i);
          case 'batch':
          case 'subBatch':
            return level === 'day' ? null : this.text(c, i);
          case 'document':
            return level === 'line' || level === 'document' ? this.text('document', i) : null;
          case 'line':
            return level === 'line' ? this.text('line', i) : null;
          case 'file':
            return level === 'line' ? base.reconciliation.files[base.store.source.get(i)]!.name : null;
          case 'sourceRow':
            return level === 'line' ? base.store.sourceRow.get(i) : null;
          case 'debitAccount':
          case 'creditAccount':
          case 'history':
          case 'routine':
          case 'manual':
            return lineText(c, level, i);
          case 'amountCurrency1': {
            const v = level === 'line' ? base.store.amountCurrency1.get(i) : NaN;
            return Number.isNaN(v) ? null : v;
          }
          case 'reason':
            return findingReason(base, a, code, k);
          case 'value': {
            const v = level === 'line' ? base.store.amount.get(i) : level === 'document' ? b.documentDebit[k]! - b.documentCredit[k]! : level === 'batch' ? b.batchDebit[k]! - b.batchCredit[k]! : b.dayDebit[k]! - b.dayCredit[k]!;
            return Number.isNaN(v) ? null : v;
          }
          default:
            return (entities as string[]).includes(c) ? lineText(c as Ct2Field, level, i) : null;
        }
      },
    };
  }

  /** The line tests in force of severity Erro or Alerta. */
  private exceptionBits(): number {
    return CT2_TESTS.filter((c) => CT2_TEST_INFO[c].level === 'line' && this.on(c) && this.a.tests.find((t) => t.code === c)!.severity !== 'info').reduce((m, c) => m | BIT[c], 0);
  }

  /** Contas: the movement of the lines under the common filter by account, cost centre or item (accounts.ts). */
  private accounts(filter: Ct2TableFilter): TableDef {
    const common = applicableFilter('ct2Accounts', filter);
    const group = filter.groupBy ?? 'account';
    if (!this.accountGroups().includes(group)) throw new Error(`A extração não tem a coluna de ${CT2_ACCOUNT_GROUP_LABEL[group] ?? group}.`);
    const key = JSON.stringify([group, filterKey(common)]);
    let def = this.accountDefs.get(key);
    if (def) return def;
    const { a, base, map } = this;
    const rows = ct2Accounts(base, a, map, group, common, Object.keys(common).length > 0 ? this.selection(common) : null, this.exceptionBits());
    const columns = [
      col('segment', 'Segmento', 'text', 150),
      col('code', CT2_ACCOUNT_GROUP_LABEL[group], 'text', 180),
      col('debitLines', 'Lançamentos a débito', 'int', 110),
      col('creditLines', 'Lançamentos a crédito', 'int', 110),
      col('debit', 'Débito', 'money', 140),
      col('credit', 'Crédito', 'money', 140),
      col('difference', 'Movimento (D − C)', 'money', 140),
      col('manualLines', 'Linhas manuais', 'int', 100),
      col('exceptionLines', 'Linhas com exceção', 'int', 100),
    ];
    def = {
      rows: rows.length,
      columns: () => columns,
      passes: () => true,
      has: () => false,
      searched: ['code'],
      amounts: (k) => [rows[k]!.segment, rows[k]!.debitCents, rows[k]!.creditCents],
      cell: (k, c) => {
        const r = rows[k]!;
        switch (c) {
          case 'segment':
            return map.segments[r.segment]!.label;
          case 'code':
            return r.code === '' ? '(vazio)' : r.code;
          case 'debit':
            return r.debitCents;
          case 'credit':
            return r.creditCents;
          case 'difference':
            return r.debitCents - r.creditCents;
          case 'debitLines':
          case 'creditLines':
          case 'manualLines':
          case 'exceptionLines':
            return r[c];
          default:
            return null;
        }
      },
    };
    this.accountDefs.set(key, def);
    if (this.accountDefs.size > 8) this.accountDefs.delete(this.accountDefs.keys().next().value!);
    return def;
  }

  private lines(): TableDef {
    const { a, base, map, present } = this;
    const titleOf = (field: Ct2Field) => {
      for (const f of base.reconciliation.files) {
        const m = f.header.mapped.find((x) => x.field === field);
        if (m) return m.title;
      }
      return field;
    };
    const fields = MAIN_FIELDS.filter((f) => present.has(f));
    const others = [...base.store.other.entries()];
    const main = [
      col('file', 'Arquivo', 'text', 140),
      col('sourceRow', 'Linha na origem', 'int', 90),
      col('segment', 'Segmento', 'text', 150),
      ...fields.map((f) => col(`f:${f}`, titleOf(f), f === 'date' ? 'date' : f === 'amount' || f === 'amountCurrency1' ? 'money' : 'text', f === 'history' ? 260 : 100)),
      col('debit', 'Débito', 'money', 120),
      col('credit', 'Crédito', 'money', 120),
      ...this.testColumns('line'),
      col('exceptions', 'Exceções na linha', 'int', 90),
    ];
    const all = [...main.slice(0, -1), ...others.map(([title], n) => col(`o:${n}`, title, 'text', 110)), main[main.length - 1]!];
    const exceptionBits = this.exceptionBits();
    const lineMarks = marksOf(a.marks, 'line')!;
    return {
      rows: base.order.length,
      columns: (filter) => (filter.allColumns ? all : main),
      filterColumns: () => all,
      passes: (p, s) => s.line[p] === 1,
      has: (p, code) => (lineMarks[p]! & BIT[code]) !== 0,
      marks: lineMarks,
      tests: this.levelTests('line'),
      document: (p) => documentAt(a.blocks, p),
      amounts: (p) => [map.ofPosition[p]!, a.blocks.debit[p]!, a.blocks.credit[p]!],
      searched: ['f:document', 'f:batch', 'f:debitAccount', 'f:creditAccount', 'f:history', 'f:routine'].filter((c) => c === 'f:document' || present.has(c.slice(2) as Ct2Field)),
      cell: (p, c) => {
        const i = base.order[p]!;
        if (c.startsWith('f:')) {
          const f = c.slice(2) as Ct2Field;
          if (f === 'date') return base.store.day.get(i);
          if (f === 'amount' || f === 'amountCurrency1') {
            const v = (f === 'amount' ? base.store.amount : base.store.amountCurrency1).get(i);
            return Number.isNaN(v) ? null : v;
          }
          return this.text(f, i);
        }
        if (c.startsWith('o:')) {
          const v = others[Number(c.slice(2))]![1].get(i);
          return v === null ? null : typeof v === 'number' ? String(v) : v;
        }
        switch (c) {
          case 'file':
            return base.reconciliation.files[base.store.source.get(i)]!.name;
          case 'sourceRow':
            return base.store.sourceRow.get(i);
          case 'segment':
            return map.segments[map.ofPosition[p]!]!.label;
          case 'debit':
            return a.blocks.debit[p]!;
          case 'credit':
            return a.blocks.credit[p]!;
          case 'exceptions': {
            let n = 0;
            for (let m = lineMarks[p]! & exceptionBits; m; m &= m - 1) n++;
            return n;
          }
          default:
            return this.testCell(lineMarks, p, c) ?? null;
        }
      },
    };
  }
}
