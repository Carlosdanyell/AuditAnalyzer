/**
 * The common filter of the CT2 in words, one source for the chips of the screen and for the exported selection. Pure.
 */
import { formatCents, formatDay } from '../format';
import { CT2_ORIGIN_LABEL, type Ct2Filter } from './ct2Integrity';

export type Ct2FilterKey = keyof Ct2Filter;
/** The keys of the common filter, in the order of the bar. */
export const CT2_FILTER_KEYS: readonly Ct2FilterKey[] = ['segment', 'origins', 'routine', 'batch', 'day', 'dates', 'account', 'amount'];

export const FILTER_LABEL: Record<Ct2FilterKey, string> = {
  segment: 'Segmento',
  origins: 'Origem',
  routine: 'Rotina',
  batch: 'Lote',
  day: 'Dia',
  dates: 'Período',
  account: 'Conta',
  amount: 'Valor',
};

/** "de A a B", "a partir de A" or "até B". */
function rangeText(low: string | null, high: string | null, between: string): string {
  if (low !== null && high !== null) return `${between}${low} a ${high}`;
  return low !== null ? `a partir de ${low}` : `até ${high}`;
}

/** The value of one active key of the filter, in words. */
export function ct2FilterText(filter: Ct2Filter, key: Ct2FilterKey, segmentLabels: readonly string[]): string {
  const text: Record<Ct2FilterKey, () => string> = {
    segment: () => segmentLabels[filter.segment!] ?? `Segmento ${filter.segment! + 1}`,
    origins: () => filter.origins!.map((o) => CT2_ORIGIN_LABEL[o]).join(' ou '),
    routine: () => filter.routine || '(vazio)',
    batch: () => `${filter.batch!.batch || '(vazio)'} / sub-lote ${filter.batch!.subBatch || '(vazio)'}`,
    day: () => formatDay(filter.day!),
    dates: () => rangeText(filter.dates!.from === undefined ? null : formatDay(filter.dates!.from), filter.dates!.to === undefined ? null : formatDay(filter.dates!.to), ''),
    account: () => (filter.account!.prefix ? `começa com ${filter.account!.code}` : filter.account!.code),
    amount: () => rangeText(filter.amount!.min === undefined ? null : formatCents(filter.amount!.min), filter.amount!.max === undefined ? null : formatCents(filter.amount!.max), 'de '),
  };
  return text[key]();
}
