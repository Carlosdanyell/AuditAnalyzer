/**
 * Movement by account of the lines under the common filter (docs/REGRAS_CT2_INTEGRIDADE.md, section 9; 22/12/2026): one
 * row per segment and account — or cost centre, or accounting item — with the entries and the value of each side. Each
 * side of a line goes to its own code: the debit to the debit account, the credit to the credit account; history
 * continuations and unknown entry types have no side. With the account filter only the sides of the accounts chosen
 * count, never the counterpart. It is the movement of the extraction, not a balance. Values stay by segment. Pure.
 */
import type { Ct2Field } from '../../../config/ct2IntegritySchema';
import type { Ct2AccountGroup, Ct2Filter } from '../../../shared/modules/ct2Integrity';
import type { PackedColumn } from '../../store/packedColumn';
import type { Ct2Analysis } from './analysis';
import { lineSides } from './chart';
import { accountSides, type Ct2Selection } from './filter';
import type { Ct2Ingested } from './ingest';
import { textOf } from './profile';
import type { Ct2SegmentMap } from './segments';

export const ACCOUNT_GROUP_FIELDS: Record<Ct2AccountGroup, readonly [debit: Ct2Field, credit: Ct2Field]> = {
  account: ['debitAccount', 'creditAccount'],
  costCenter: ['costCenterDebit', 'costCenterCredit'],
  item: ['itemDebit', 'itemCredit'],
};

export interface Ct2AccountRow {
  segment: number;
  /** Text of the code ('' = empty in the extraction). */
  code: string;
  debitLines: number;
  creditLines: number;
  debitCents: number;
  creditCents: number;
  /** Distinct lines of the row that are manual ("Lcto Manual?") and that have an exception (Erro or Alerta). */
  manualLines: number;
  exceptionLines: number;
}

/** `selection` null = every line; `exceptionBits` = the line tests of severity Erro or Alerta. */
export function ct2Accounts(
  base: Ct2Ingested,
  a: Ct2Analysis,
  map: Ct2SegmentMap,
  group: Ct2AccountGroup,
  filter: Ct2Filter,
  selection: Ct2Selection | null,
  exceptionBits: number,
): Ct2AccountRow[] {
  const { store, order } = base;
  const { debit, credit } = a.blocks;
  const segments = a.blocks.segments;
  const [debitField, creditField] = ACCOUNT_GROUP_FIELDS[group];
  const ids = new Map<string, number>();
  const texts: string[] = [];
  /** Id of the code of a row, decoded once per distinct value when the column keeps codes. */
  const reader = (column: PackedColumn): ((i: number) => number) => {
    const idOf = (i: number) => {
      const text = textOf(column, i);
      let id = ids.get(text);
      if (id === undefined) {
        ids.set(text, (id = texts.length));
        texts.push(text);
      }
      return id;
    };
    if (column.mode !== 'codes' && column.mode !== 'constant') return idOf;
    const memo = new Int32Array(column.distinct + 1).fill(-1);
    return (i) => {
      const code = column.code(i);
      return memo[code]! >= 0 ? memo[code]! : (memo[code] = idOf(i));
    };
  };
  const debitId = reader(store.text[debitField as 'debitAccount']);
  const creditId = reader(store.text[creditField as 'creditAccount']);
  const chosen = accountSides(base, filter);
  const rows: (Ct2AccountRow | undefined)[] = [];
  const at = (segment: number, id: number): Ct2AccountRow =>
    (rows[id * segments + segment] ??= { segment, code: texts[id]!, debitLines: 0, creditLines: 0, debitCents: 0, creditCents: 0, manualLines: 0, exceptionLines: 0 });
  for (let pos = 0; pos < order.length; pos++) {
    if (selection && !selection.line[pos]) continue;
    const i = order[pos]!;
    const sides = lineSides(store.entryType.get(i));
    const segment = map.ofPosition[pos]!;
    const dr = sides.debit && (!chosen || chosen.debit(i)) ? at(segment, debitId(i)) : null;
    const cr = sides.credit && (!chosen || chosen.credit(i)) ? at(segment, creditId(i)) : null;
    if (dr) {
      dr.debitLines++;
      dr.debitCents += debit[pos]!;
    }
    if (cr) {
      cr.creditLines++;
      cr.creditCents += credit[pos]!;
    }
    const manual = a.lineOrigin[pos] === 0 ? 1 : 0;
    const exception = (a.marks.line[pos]! & exceptionBits) !== 0 ? 1 : 0;
    if (manual === 0 && exception === 0) continue;
    // The same code on both sides counts the line once.
    for (const row of dr === cr ? [dr] : [dr, cr]) {
      if (!row) continue;
      row.manualLines += manual;
      row.exceptionLines += exception;
    }
  }
  return rows
    .filter((r): r is Ct2AccountRow => r !== undefined)
    .sort((x, y) => x.segment - y.segment || (x.code < y.code ? -1 : x.code > y.code ? 1 : 0));
}
