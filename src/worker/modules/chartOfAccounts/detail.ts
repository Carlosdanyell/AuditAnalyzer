/**
 * An account of the chart in detail, for the side panel (docs/REGRAS_PLANO_DE_CONTAS.md, section 7): the row of the
 * workbook, its line in the file, the chain of superior accounts from the root, the accounts right below it (the first
 * CHILDREN_SHOWN) and the count of all below it, its CVD records and the validations that name it.
 */
import type { ChartAccountDetail } from '../../../shared/modules/chartOfAccounts';
import type { ChartIngested } from './ingest';
import { occurrenceRecord } from './tables';
import { descendantsOf, pathOf } from './tree';

/** Children listed in the panel; the count is always complete. */
export const CHILDREN_SHOWN = 200;

export function chartAccountDetail(state: ChartIngested, index: number, lineToRecord: ReadonlyMap<number, number>): ChartAccountDetail {
  const r = state.rows[index];
  if (!r) throw new Error(`Conta inexistente: registro ${index}.`);
  const { tree, rows } = state;
  const below = descendantsOf(tree, index);
  const levels = rows.map((x) => x.level);
  return {
    index,
    line: state.lines[index]!,
    account: r.account,
    description: r.description,
    complement: r.complement,
    level: r.level,
    type: r.type,
    balance: r.balance,
    parent: r.parent,
    reduced: r.reduced,
    sped: r.sped,
    situation: r.situation,
    blocked: r.blocked,
    blockStart: r.blockStart,
    blockEnd: r.blockEnd,
    existsFrom: r.existsFrom,
    dc: r.dc,
    controls: [
      { label: 'Aceita C. Custo', value: r.acceptsCostCenter },
      { label: 'C. Custo Obrig.', value: r.costCenterRequired },
      { label: 'Aceita Item', value: r.acceptsItem },
      { label: 'Item Obrig.', value: r.itemRequired },
      { label: 'Aceita Cl. Valor', value: r.acceptsValueClass },
    ],
    path: pathOf(tree, index, levels).map((i) => ({ index: i, account: rows[i]!.account, description: rows[i]!.description })),
    children: tree.children[index]!.slice(0, CHILDREN_SHOWN).map((i) => ({ index: i, account: rows[i]!.account, description: rows[i]!.description, type: rows[i]!.type })),
    descendants: {
      total: below.length,
      synthetic: below.filter((i) => rows[i]!.kind === 'synthetic').length,
      analytic: below.filter((i) => rows[i]!.kind === 'analytic').length,
    },
    cvd: state.cvd
      .filter((c) => c.record.fields.CVD_CONTA === r.account)
      .map((c) => ({ line: c.record.line, refAccount: c.record.fields.CVD_CTAREF, refParent: c.record.fields.CVD_CTASUP, planCode: c.record.fields.CVD_CODPLA, use: c.use })),
    occurrences: state.issues.flatMap((issue) =>
      issue.occurrences
        .filter((o) => occurrenceRecord(state, lineToRecord, o) === index)
        .map((o) => ({ code: issue.code, severity: issue.severity, label: issue.label, line: o.line, text: o.text })),
    ),
  };
}
