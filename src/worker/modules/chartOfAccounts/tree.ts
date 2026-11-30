/**
 * The tree of the chart of accounts by CT1_CTASUP (docs/REGRAS_PLANO_DE_CONTAS.md, section 5.3): the superior record of
 * each CT1 record (the first record of the account named; −1 = none or missing), the children of each record in the
 * order of the file and the records below a record. A repeated account (E04) has no children of its own: they hang on
 * the first record. Walks are guarded against cycles (E06), which the validation reports.
 */
import type { ChartParsed } from './parse';

export interface ChartTree {
  /** First record of each account. */
  firstIndex: Map<string, number>;
  /** Superior record of each record, or −1. */
  parentOf: Int32Array;
  children: number[][];
}

export function buildTree(parsed: ChartParsed): ChartTree {
  const records = parsed.ct1;
  const firstIndex = new Map<string, number>();
  records.forEach((r, i) => {
    const account = r.fields.CT1_CONTA;
    if (account !== '' && !firstIndex.has(account)) firstIndex.set(account, i);
  });
  const parentOf = new Int32Array(records.length).fill(-1);
  const children: number[][] = records.map(() => []);
  records.forEach((r, i) => {
    const parent = r.fields.CT1_CTASUP;
    const p = parent === '' ? undefined : firstIndex.get(parent);
    if (p === undefined) return;
    parentOf[i] = p;
    if (firstIndex.get(r.fields.CT1_CONTA) === i && p !== i) children[p]!.push(i);
  });
  return { firstIndex, parentOf, children };
}

/** Every record below `index`, at any depth, in the order of the walk (the record itself not included). */
export function descendantsOf(tree: ChartTree, index: number): number[] {
  const out: number[] = [];
  const seen = new Set<number>([index]);
  const stack = [...tree.children[index]!].reverse();
  while (stack.length > 0) {
    const i = stack.pop()!;
    if (seen.has(i)) continue;
    seen.add(i);
    out.push(i);
    const kids = tree.children[i]!;
    for (let k = kids.length - 1; k >= 0; k--) stack.push(kids[k]!);
  }
  return out;
}

/** The chain from the root to `index` (the record last); empty when it is broken (missing superior or cycle). */
export function pathOf(tree: ChartTree, index: number, levels: readonly (number | null)[]): number[] {
  if (levels[index] === null || levels[index] === undefined) return [];
  const out: number[] = [];
  const seen = new Set<number>();
  for (let i = index; i >= 0 && !seen.has(i); i = tree.parentOf[i]!) {
    seen.add(i);
    out.push(i);
  }
  return out.reverse();
}
