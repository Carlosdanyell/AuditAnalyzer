/**
 * The findings of the analysis one by one (Phase 14, section 3.5): where an item of a level is in the Base, a short
 * label of it and the reason of each occurrence, in pt-BR with the values formatted by src/shared/format.ts. Pure.
 */
import { CT2_ENTITY_PAIRS, CT2_TESTS, type Ct2TestCode } from '../../../config/ct2IntegritySchema';
import { weekday } from '../../../shared/dates';
import { formatCents, formatDay, formatInteger } from '../../../shared/format';
import { CT2_LINE_ORIGIN_LABEL, CT2_TEST_INFO, findingGroup, type Ct2FindingGroup, type Ct2Level } from '../../../shared/modules/ct2Integrity';
import type { Ct2Blocks } from './aggregate';
import { compensationText, lineOriginOf, type Ct2Analysis } from './analysis';
import { CHART_RULES, lineSides, sideFails } from './chart';
import type { Ct2Ingested } from './ingest';
import { textOf } from './profile';
import { lineOrdinal } from './values';

export type ItemLevel = Exclude<Ct2Level, 'profile'>;

/** First Base position of an item of a level (a line is its own position). */
export function itemPosition(b: Ct2Blocks, level: ItemLevel, k: number): number {
  return level === 'line' ? k : level === 'document' ? b.documentStart[k]! : level === 'batch' ? b.documentStart[b.batchStart[k]!]! : b.documentStart[b.batchStart[b.dayStart[k]!]!]!;
}

/** Document block of a Base position (binary search on the starts). */
export function documentAt(b: Ct2Blocks, pos: number): number {
  let lo = 0;
  let hi = b.documents - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (b.documentStart[mid]! <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Group of each test (index in CT2_TESTS) in force in an analysis, kept per analysis. */
const groups = new WeakMap<Ct2Analysis, (Ct2FindingGroup | null)[]>();
const groupsOf = (a: Ct2Analysis) => {
  let g = groups.get(a);
  if (!g) groups.set(a, (g = CT2_TESTS.map((code) => findingGroup(code, a.tests.find((t) => t.code === code)!.severity))));
  return g;
};

/** Test, item and group of the finding n (index in analysis.findings). */
export function findingAt(a: Ct2Analysis, n: number): { code: Ct2TestCode; item: number; level: ItemLevel; group: Ct2FindingGroup } {
  const test = a.findings.test.get(n);
  const code = CT2_TESTS[test]!;
  return { code, item: a.findings.item.get(n), level: CT2_TEST_INFO[code].level as ItemLevel, group: groupsOf(a)[test]! };
}

const shown = (text: string) => (text === '' ? '(vazio)' : text);
const money = (cents: number) => (Number.isNaN(cents) ? '(ilegível)' : formatCents(cents));
const ENTITY_NAMES = ['CC', 'Item', 'Classe'] as const;
/** What the account of a side requires or does not accept, in the reasons of C1-C5. */
const CHART_NEED = { C1: 'exige centro de custo', C2: 'exige item contábil (filial)', C3: 'não aceita centro de custo', C4: 'não aceita item contábil', C5: 'não aceita classe de valor' } as const;

/** Where an item is: date, batch, document and line, by its level. */
export function findingLabel(base: Ct2Ingested, a: Ct2Analysis, level: ItemLevel, k: number): string {
  const i = base.order[itemPosition(a.blocks, level, k)]!;
  const t = base.store.text;
  const parts = [formatDay(base.store.day.get(i))];
  if (level !== 'day') parts.push(`lote ${textOf(t.batch, i)}/${textOf(t.subBatch, i)}`);
  if (level === 'document' || level === 'line') parts.push(`doc ${textOf(t.document, i)}`);
  if (level === 'line') parts.push(`linha ${textOf(t.line, i)}`);
  return parts.join(' · ');
}

/**
 * Reason of I1 (10/12/2026): only what the entry type gets wrong — the account it needs and is empty, the account it
 * must not have and has, the amount of a history continuation — never the account the type leaves empty on purpose.
 * "Tipo Credito sem conta C", "Tipo Debito sem conta D e com conta C 2110", "Tipo Cont.Hist com valor 10,00",
 * "Tipo XYZ não reconhecido". `type` is the stored code (values.ts: 1 double entry, 2 debit, 3 credit, 4 history).
 */
export function entryTypeReason(type: number, typeText: string, debit: string, credit: string, amount: number): string {
  const parts: string[] = [];
  const needs = (account: string, side: 'D' | 'C') => account === '' && parts.push(`sem conta ${side}`);
  const mustNotHave = (account: string, side: 'D' | 'C') => account !== '' && parts.push(`com conta ${side} ${account}`);
  if (type === 1) {
    needs(debit, 'D');
    needs(credit, 'C');
  } else if (type === 2) {
    needs(debit, 'D');
    mustNotHave(credit, 'C');
  } else if (type === 3) {
    needs(credit, 'C');
    mustNotHave(debit, 'D');
  } else if (type === 4) {
    mustNotHave(debit, 'D');
    mustNotHave(credit, 'C');
    if (!Number.isNaN(amount) && amount !== 0) parts.push(`com valor ${formatCents(amount)}`);
  } else return `Tipo ${shown(typeText)} não reconhecido`;
  return `Tipo ${shown(typeText)} ${parts.join(' e ')}`;
}

/**
 * Reason of an occurrence of a test (section 3.5): I3a/I3b with the account and the entities that differ, I4a with the
 * value generated and the manual lines of the document, I4b/I4c with the origin of the line, C1-C6 with the account and
 * the entity of each side that fails; the others a short description of the condition with its values. `item` is the
 * item of the level of the test.
 */
export function findingReason(base: Ct2Ingested, a: Ct2Analysis, code: Ct2TestCode, item: number): string {
  const b = a.blocks;
  const level = CT2_TEST_INFO[code].level as ItemLevel;
  const pos = itemPosition(b, level, item);
  const i = base.order[pos]!;
  const t = base.store.text;
  const text = (f: keyof typeof t) => textOf(t[f], i);
  const sides = (debit: number, credit: number) => `Débito ${formatCents(debit)} e crédito ${formatCents(credit)}; diferença ${formatCents(debit - credit)}`;
  const p = a.parameters;
  switch (code) {
    case 'B1':
      return sides(b.documentDebit[item]!, b.documentCredit[item]!);
    case 'B2':
      return sides(b.batchDebit[item]!, b.batchCredit[item]!);
    case 'B3':
      return sides(b.dayDebit[item]!, b.dayCredit[item]!);
    case 'B4': {
      const compensation = compensationText(a, base, item) ?? '';
      return `Diferença ${formatCents(b.documentDebit[item]! - b.documentCredit[item]!)}; ${compensation.charAt(0).toLowerCase()}${compensation.slice(1)}`;
    }
    case 'B5':
      return `Diferença ${formatCents(b.documentDebit[item]! - b.documentCredit[item]!)} sem compensação pelo documento vizinho do lote`;
    case 'I1':
      return entryTypeReason(base.store.entryType.get(i), text('entryType'), text('debitAccount'), text('creditAccount'), base.store.amount.get(i));
    case 'I2':
      return `Valor ${money(base.store.amount.get(i))}`;
    case 'I3a': {
      // Each side named (10/12/2026): "CC D CC01, C (vazio)", never an arrow that reads as a change.
      const differ = CT2_ENTITY_PAIRS.flatMap(([dr, cr], n) => {
        const d = text(dr);
        const c = text(cr);
        return d === c ? [] : [`${ENTITY_NAMES[n]} D ${shown(d)}, C ${shown(c)}`];
      });
      return [`Conta ${text('debitAccount')} em D e C`, ...differ].join('; ');
    }
    case 'I3b':
      return `Conta ${text('debitAccount')} em D e C com as mesmas entidades`;
    case 'I4a': {
      const d = documentAt(b, pos);
      let manual = 0;
      for (let q = b.documentStart[d]!; q < b.documentStart[d + 1]!; q++) if (a.lineOrigin[q] === 0) manual++;
      return `Valor gerado ${money(base.store.amountCurrency1.get(i))} → atual ${money(base.store.amount.get(i))}; documento com ${formatInteger(manual)} linha(s) manual(is)`;
    }
    case 'I4b':
    case 'I4c':
      return `Valor Moeda1 não preenchido (${CT2_LINE_ORIGIN_LABEL[lineOriginOf(a, pos)]})`;
    case 'I5':
      return 'Histórico vazio';
    case 'C1':
    case 'C2':
    case 'C3':
    case 'C4':
    case 'C5': {
      // The sides that fail, debit first: "Conta D <conta> exige centro de custo; C Custo Deb vazio".
      const rule = CHART_RULES[code];
      const sides = lineSides(base.store.entryType.get(i));
      const parts = (
        [
          ['D', sides.debit, 'debitAccount', rule.entity[0]],
          ['C', sides.credit, 'creditAccount', rule.entity[1]],
        ] as const
      ).flatMap(([mark, applies, accountField, entityField]) => {
        const account = text(accountField);
        const entity = text(entityField);
        const flags = applies && account !== '' ? base.chart?.accounts.get(account) : undefined;
        if (!sideFails(rule, flags, entity)) return [];
        return [`Conta ${mark} ${account} ${CHART_NEED[code]}; ${a.titles[entityField]} ${rule.fails === 'empty' ? 'vazio' : entity}`];
      });
      return parts.join('; ');
    }
    case 'C6': {
      // The sides whose account the chart does not have, debit first: "Conta D <conta> fora do plano de contas".
      const sides = lineSides(base.store.entryType.get(i));
      const parts = (
        [
          ['D', sides.debit, 'debitAccount'],
          ['C', sides.credit, 'creditAccount'],
        ] as const
      ).flatMap(([mark, applies, accountField]) => {
        const account = text(accountField);
        return applies && account !== '' && base.chart && !base.chart.accounts.has(account) ? [`Conta ${mark} ${account} fora do plano de contas`] : [];
      });
      return parts.join('; ');
    }
    case 'E1':
      return `Repete a linha anterior da Base (linha ${shown(text('line'))})`;
    case 'E2': {
      const lines = b.documentStart[item + 1]! - b.documentStart[item]!;
      const last = textOf(t.line, base.order[b.documentStart[item + 1]! - 1]!);
      return `${formatInteger(lines)} linha(s); última numerada ${lineOrdinal(last) ?? shown(last)}`;
    }
    case 'E3':
      return `Tipo de saldo ${shown(text('balanceType'))}; no fechamento, esperado ${p.expectedBalanceType}`;
    case 'E4':
      return `Moeda ${shown(text('currency'))}; esperada ${p.expectedCurrency}`;
    case 'E5':
      return `Data ${formatDay(base.store.day.get(i))} fora do período ${p.periodStart === null ? '' : formatDay(p.periodStart)} a ${p.periodEnd === null ? '' : formatDay(p.periodEnd)}`;
    case 'E6': {
      const w = weekday(a.dayNumber[item]!);
      return `Dia não útil (${w === 6 ? 'sábado' : w === 0 ? 'domingo' : 'feriado'})`;
    }
    case 'P3': {
      const s = a.sequences;
      const parts = [
        ...(s && s.perDocument[item]! > 1 ? [`${formatInteger(s.perDocument[item]!)} Seq CTK no documento`] : []),
        ...(s && s.shared[item] ? ['Seq CTK também em outro documento'] : []),
      ];
      return parts.join('; ');
    }
    case 'P4':
      return `${formatInteger(b.documentStart[item + 1]! - b.documentStart[item]!)} linhas; limite ${formatInteger(p.documentLineLimit)}`;
    default:
      return CT2_TEST_INFO[code].label;
  }
}
