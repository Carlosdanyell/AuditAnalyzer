/**
 * Engine of the payroll profile, Padrão B: the provisions of vacation and 13th salary (docs/REGRAS_CONCILIADOR.md,
 * sections 8.3 to 8.5 and 7.6), pure and testable outside the worker. From the provision report read
 * (reports/provision.ts) and the combined ledger of the account, it compares, per branch and per line of the bridge
 * (provision of the month, release by vacation, release by termination), the effective total of the branch in the
 * column of the account with the integration lines of the competence (B1a), lists the integration lines outside the
 * three lists (B1b), the reversals without the marker (B1c) and the lines without a recognizable verba (B1d), compares
 * the opening balance with ANTER of the group (B2) and the closing balance with ATUAL (B3), and builds the bridge of
 * 8.4 over the common bridge (../../bridge.ts). The balance is compared only in the total of the group: the transfers
 * between branches move the balance of a branch without an entry (error 7 of the prototype).
 *
 * Every amount is signed in the natural side of the account (as in Padrão A).
 */
import type { PayrollProfileConfig } from '../../../../../config/reconciliationSchema';
import { formatCents } from '../../../../../shared/format';
import { PROVISION_REPORT_ROUTINES, type LedgerBalanceType, type SuggestedSituation } from '../../../../../shared/modules/reconciliation';
import { buildBridge } from '../../bridge';
import type { BatchClassId, CombinedLedger, CombinedLedgerLine } from '../../ledger';
import type { MatchItem } from '../../match/item';
import { balanceText } from '../../reports/ctbr400';
import { effectiveSection, rowValues, type ProvisionReport, type ProvisionRow, type ProvisionSection } from '../../reports/provision';

export type ProvisionAccount = Extract<PayrollProfileConfig['accounts'][number], { mode: 'provision' }>;

/** Lines of the bridge compared per branch (8.3), with the row of the report and the list of verbas. */
export const PROVISION_BRIDGE_LINES = ['accrual', 'vacationRelease', 'terminationRelease'] as const;
export type ProvisionBridgeLine = (typeof PROVISION_BRIDGE_LINES)[number];

export const PROVISION_LINE_ROWS: Record<ProvisionBridgeLine, ProvisionRow> = { accrual: 'NO_MES', vacationRelease: 'BX_FERIAS', terminationRelease: 'BX_RESCIS' };
export const PROVISION_LINE_LABELS: Record<ProvisionBridgeLine, string> = {
  accrual: 'Provisão do mês',
  vacationRelease: 'Baixa por férias',
  terminationRelease: 'Baixa por rescisão',
};

/** Parcels of the bridge of 8.4, by id; the movements outside the integration are one parcel per class (`movement:<class>`). */
export const PROVISION_PARCEL_LABELS = {
  current: 'Saldo atual do relatório',
  opening: 'Saldo inicial da competência menos o saldo anterior do relatório',
  accrual: 'Provisão do mês: razão menos relatório',
  vacationRelease: 'Baixa por férias: relatório menos razão',
  terminationRelease: 'Baixa por rescisão: relatório menos razão',
  outside: 'Integração de verbas fora das listas',
  unidentified: 'Integração sem verba reconhecível',
  movement: 'Demais movimentos da competência',
  transfers: 'Transferências entre filiais (saída menos entrada)',
} as const;

const BATCH_CLASS_ORDER: readonly BatchClassId[] = ['integration', 'financial', 'manual', 'other'];

export type ProvisionFindingCode = 'B1a' | 'B1b' | 'B1c' | 'B1d' | 'B2' | 'B3';

export interface ProvisionFinding {
  code: ProvisionFindingCode;
  severity: 'error' | 'warning';
  account: string;
  message: string;
  branch?: string;
  line?: ProvisionBridgeLine;
  verba?: string | null;
  /** Lines of the account involved (indices in its lines). */
  lines?: number[];
}

/** A branch × line of the bridge: the report (effective total of the branch) and the ledger (integration lines). */
export interface ProvisionKey {
  branch: string;
  line: ProvisionBridgeLine;
  report: number;
  ledger: number;
  /** Integration lines of the key (indices in the lines of the account). */
  lines: number[];
  equal: boolean;
}

/** The group total of the report in the column of the account. */
export interface ProvisionGroupValues {
  opening: number;
  accrual: number;
  vacationRelease: number;
  terminationRelease: number;
  transferIn: number;
  transferOut: number;
  current: number;
}

export interface ProvisionBridgeParcel {
  id: string;
  label: string;
  base: number;
  lines: number[];
  amount: number;
  byType: Partial<Record<LedgerBalanceType, number>>;
}

export interface ProvisionAccountResult {
  account: string;
  report: 'GPER070' | 'GPER090';
  column: string;
  columnIndex: number;
  group: ProvisionGroupValues;
  /** Natural side: opening of the competence, closing, difference = ATUAL − closing (B3). */
  competenceOpening: number;
  ledgerBalance: number;
  difference: number;
  keys: ProvisionKey[];
  /** Integration lines by role (indices in the lines of the account). */
  listLines: Record<ProvisionBridgeLine, number[]>;
  outsideLines: number[];
  unidentifiedLines: number[];
  bridge: { parcels: ProvisionBridgeParcel[]; total: number; closes: boolean; unassigned: number[]; repeated: number[]; unknown: number[] };
  findings: ProvisionFinding[];
  situation: SuggestedSituation;
  narrative: string;
  invariants: { 'CC-2': boolean; 'CC-3': boolean; 'CC-4': boolean };
}

export interface ProvisionEngineInput {
  account: ProvisionAccount;
  view: CombinedLedger['accounts'][number];
  report: ProvisionReport;
  /** Text of the history that marks the reversal of a provision (provisionReports.reversalMarker). */
  reversalMarker: string;
  /** Competência AAAAMM. */
  period: string;
  classLabel: (id: BatchClassId) => string;
}

const natural = (side: 'D' | 'C', creditPositive: number) => (side === 'C' ? creditPositive : -creditPositive);
const at = (section: ProvisionSection | null, row: ProvisionRow, column: number) => rowValues(section, row)[column] ?? 0;

/** "a", "a e b", "a, b e c". */
function joined(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]!}`;
}
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function analyzeProvisionAccount(input: ProvisionEngineInput): ProvisionAccountResult {
  const { account: a, view, report } = input;
  const side = a.naturalSide;
  const lines: CombinedLedgerLine[] = view.lines;
  const amounts = lines.map((l) => natural(side, l.credit - l.debit));
  const columnIndex = report.columns.indexOf(a.column);
  const groupSection = report.group ? effectiveSection(report.group).section : null;
  const group: ProvisionGroupValues = {
    opening: at(groupSection, 'ANTER', columnIndex),
    accrual: at(groupSection, 'NO_MES', columnIndex),
    vacationRelease: at(groupSection, 'BX_FERIAS', columnIndex),
    terminationRelease: at(groupSection, 'BX_RESCIS', columnIndex),
    transferIn: at(groupSection, 'TRANSF_ENTRADA', columnIndex),
    transferOut: at(groupSection, 'TRANSF_SAIDA', columnIndex),
    current: at(groupSection, 'ATUAL', columnIndex),
  };
  const competenceOpening = natural(side, view.competenceOpening);
  const ledgerBalance = natural(side, view.competenceClosing);
  const difference = group.current - ledgerBalance;

  // The integration lines of the competence, by list of verbas (8.3).
  const listOf = new Map<string, ProvisionBridgeLine>();
  for (const line of PROVISION_BRIDGE_LINES) for (const code of a.verbas[line] ?? []) listOf.set(code, line);
  const listLines: Record<ProvisionBridgeLine, number[]> = { accrual: [], vacationRelease: [], terminationRelease: [] };
  const outsideLines: number[] = [];
  const unidentifiedLines: number[] = [];
  const findings: ProvisionFinding[] = [];
  const marker = input.reversalMarker;
  lines.forEach((l, i) => {
    if (l.batchClass !== 'integration') return;
    if (l.verba === null) {
      unidentifiedLines.push(i);
      findings.push({ code: 'B1d', severity: 'warning', account: a.account, message: `Linha de integração sem verba reconhecível no histórico ("${l.history.trim()}", filial ${l.ledgerBranch}).`, branch: l.ledgerBranch, verba: null, lines: [i] });
      return;
    }
    const role = listOf.get(l.verba);
    if (role === undefined) {
      outsideLines.push(i);
      findings.push({ code: 'B1b', severity: 'warning', account: a.account, message: `Verba ${l.verba} fora das listas da conta lançada na integração (filial ${l.ledgerBranch}, R$ ${formatCents(amounts[i]!)}).`, branch: l.ledgerBranch, verba: l.verba, lines: [i] });
      return;
    }
    listLines[role].push(i);
    if (role === 'accrual') {
      const marked = marker !== '' && l.history.includes(marker);
      const reduces = amounts[i]! < 0;
      if (reduces !== marked) {
        findings.push({
          code: 'B1c',
          severity: 'warning',
          account: a.account,
          message: reduces
            ? `Verba ${l.verba} da provisão do mês lançada a ${side === 'C' ? 'débito' : 'crédito'} sem o marcador de estorno "${marker.trim()}" (filial ${l.ledgerBranch}, R$ ${formatCents(-amounts[i]!)}).`
            : `Verba ${l.verba} da provisão do mês lançada a ${side === 'C' ? 'crédito' : 'débito'} com o marcador de estorno "${marker.trim()}" (filial ${l.ledgerBranch}, R$ ${formatCents(amounts[i]!)}).`,
          branch: l.ledgerBranch,
          verba: l.verba,
          lines: [i],
        });
      }
    }
  });

  // B1a: branch × line of the bridge. Report = effective total of the branch; ledger = accrual Σ natural, releases −Σ natural.
  const branchSections = new Map(report.branchTotals.map((t) => [t.branch!, effectiveSection(t).section]));
  const branches = [...new Set([...branchSections.keys(), ...PROVISION_BRIDGE_LINES.flatMap((line) => listLines[line].map((i) => lines[i]!.ledgerBranch))])].sort();
  const keys: ProvisionKey[] = [];
  for (const branch of branches) {
    for (const line of PROVISION_BRIDGE_LINES) {
      const of = listLines[line].filter((i) => lines[i]!.ledgerBranch === branch);
      const sum = of.reduce((s, i) => s + amounts[i]!, 0);
      const ledger = line === 'accrual' ? sum : -sum;
      const reported = at(branchSections.get(branch) ?? null, PROVISION_LINE_ROWS[line], columnIndex);
      if (of.length === 0 && reported === 0) continue;
      const key: ProvisionKey = { branch, line, report: reported, ledger, lines: of, equal: ledger === reported };
      keys.push(key);
      if (!key.equal) {
        findings.push({
          code: 'B1a',
          severity: 'error',
          account: a.account,
          message: `${PROVISION_LINE_LABELS[line]} da filial ${branch}: relatório R$ ${formatCents(reported)}, razão R$ ${formatCents(ledger)} (diferença R$ ${formatCents(ledger - reported)}).`,
          branch,
          line,
          lines: of,
        });
      }
    }
  }
  if (competenceOpening !== group.opening) {
    findings.push({ code: 'B2', severity: 'warning', account: a.account, message: `Saldo inicial da competência (R$ ${formatCents(competenceOpening)}) diferente do saldo anterior do grupo no relatório (R$ ${formatCents(group.opening)}).` });
  }
  if (difference !== 0) {
    findings.push({ code: 'B3', severity: 'warning', account: a.account, message: `Diferença de R$ ${formatCents(difference)} entre o saldo atual do relatório e o saldo contábil (suporte − contábil).` });
  }

  // Bridge (8.4): every line of the competence in one parcel.
  const integration = new Set([...PROVISION_BRIDGE_LINES.flatMap((l) => listLines[l]), ...outsideLines, ...unidentifiedLines]);
  const parcels = [
    { id: 'current', label: `${PROVISION_PARCEL_LABELS.current} (${a.column})`, base: group.current, items: [] as number[] },
    { id: 'opening', label: PROVISION_PARCEL_LABELS.opening, base: competenceOpening - group.opening, items: [] },
    { id: 'accrual', label: PROVISION_PARCEL_LABELS.accrual, base: -group.accrual, items: listLines.accrual },
    { id: 'vacationRelease', label: PROVISION_PARCEL_LABELS.vacationRelease, base: group.vacationRelease, items: listLines.vacationRelease },
    { id: 'terminationRelease', label: PROVISION_PARCEL_LABELS.terminationRelease, base: group.terminationRelease, items: listLines.terminationRelease },
    { id: 'outside', label: PROVISION_PARCEL_LABELS.outside, base: 0, items: outsideLines },
    { id: 'unidentified', label: PROVISION_PARCEL_LABELS.unidentified, base: 0, items: unidentifiedLines },
    ...BATCH_CLASS_ORDER.map((c) => ({
      id: `movement:${c}`,
      label: `${PROVISION_PARCEL_LABELS.movement}: ${input.classLabel(c)}`,
      base: 0,
      items: lines.flatMap((l, i) => (l.batchClass === c && !integration.has(i) ? [i] : [])),
    })).filter((p) => p.items.length > 0),
    { id: 'transfers', label: PROVISION_PARCEL_LABELS.transfers, base: group.transferOut - group.transferIn, items: [] },
  ];
  const items: MatchItem[] = lines.map((l, i) => ({ key: l.key, amount: amounts[i]!, date: l.date, index: i }));
  const b = buildBridge({ closing: ledgerBalance, items, parcels });
  const bridge = {
    parcels: b.parcels.map((p) => {
      const byType: Partial<Record<LedgerBalanceType, number>> = {};
      for (const i of p.items) byType[lines[i]!.balanceType] = (byType[lines[i]!.balanceType] ?? 0) + amounts[i]!;
      return { id: p.id, label: p.label, base: p.base, lines: p.items, amount: p.amount, byType };
    }),
    total: b.total,
    closes: b.closes,
    unassigned: b.unassigned,
    repeated: b.repeated,
    unknown: b.unknown,
  };

  // CC-4 (Padrão B): the ledger side of the keys = the lines of the three lists; the report side = the group total.
  const listTotal = (line: ProvisionBridgeLine) => listLines[line].reduce((s, i) => s + amounts[i]!, 0) * (line === 'accrual' ? 1 : -1);
  const keySum = (line: ProvisionBridgeLine, side: 'report' | 'ledger') => keys.filter((k) => k.line === line).reduce((s, k) => s + k[side], 0);
  const cc4 = PROVISION_BRIDGE_LINES.every((line) => keySum(line, 'ledger') === listTotal(line) && keySum(line, 'report') === group[line]);

  const situation = provisionSituation(difference, findings, unidentifiedLines.length > 0 && bridge.parcels.find((p) => p.id === 'unidentified')!.amount !== 0);
  return {
    account: a.account,
    report: PROVISION_REPORT_ROUTINES[a.report],
    column: a.column,
    columnIndex,
    group,
    competenceOpening,
    ledgerBalance,
    difference,
    keys,
    listLines,
    outsideLines,
    unidentifiedLines,
    bridge,
    findings,
    situation,
    narrative: provisionCriterionText({
      account: a,
      period: input.period,
      group,
      ledgerBalance: view.competenceClosing,
      openingMatches: competenceOpening === group.opening,
      accrualPosted: {
        increase: listLines.accrual.reduce((s, i) => s + Math.max(amounts[i]!, 0), 0),
        reversal: listLines.accrual.reduce((s, i) => s + Math.max(-amounts[i]!, 0), 0),
      },
      difference,
      parcels: bridge.parcels.slice(1),
      keys,
      marker,
    }),
    invariants: { 'CC-2': b.unassigned.length === 0 && b.repeated.length === 0 && b.unknown.length === 0, 'CC-3': b.total === ledgerBalance, 'CC-4': cc4 },
  };
}

/**
 * The suggested situation (7.6) of a Padrão B account. B1a = "Erro de integração". With a difference, the composition is
 * identified when no parcel is "não identificada" — here, the parcel of the integration lines without a recognizable
 * verba (B1d) — and there is no Erro.
 */
export function provisionSituation(difference: number, findings: readonly ProvisionFinding[], unidentified: boolean): SuggestedSituation {
  if (findings.some((f) => f.code === 'B1a')) return 'integrationError';
  const alerts = findings.some((f) => f.code !== 'B3' && (f.severity === 'error' || f.severity === 'warning'));
  if (difference === 0) return alerts ? 'noDifferenceCheckAlerts' : 'noDifference';
  return unidentified ? 'differenceToCheck' : 'differenceExplained';
}

const REPORT_NAMES = { vacation: 'férias', thirteenth: '13º salário' } as const;

interface ProvisionNarrativeInput {
  account: ProvisionAccount;
  period: string;
  group: ProvisionGroupValues;
  /** Closing balance as the ledger prints it (credit positive). */
  ledgerBalance: number;
  /** Opening balance of the competence = ANTER of the group (no B2). */
  openingMatches: boolean;
  /** Lines of the accrual verbas: Σ of those that increase the balance and of the reversals (natural side, positive). */
  accrualPosted: { increase: number; reversal: number };
  difference: number;
  parcels: readonly { label: string; amount: number }[];
  keys: readonly ProvisionKey[];
  marker: string;
}

/** Text of the criterion of a Padrão B account (8.5), in the first person, without adjectives or materiality. */
export function provisionCriterionText(n: ProvisionNarrativeInput): string {
  const a = n.account;
  const month = `${n.period.slice(4)}/${n.period.slice(0, 4)}`;
  const parts = [
    `Fizemos a comparação do saldo da conta com o saldo atual da coluna ${a.column} do relatório de provisão de ${REPORT_NAMES[a.report]} de ${month} (${PROVISION_REPORT_ROUTINES[a.report]}, total do grupo de empresas), que é de R$ ${formatCents(n.group.current)}.`,
    `O saldo final do razão é de R$ ${balanceText(n.ledgerBalance)}.`,
  ];
  if (n.difference === 0) parts.push('Os valores são iguais e não há diferença.');
  else {
    const composition = n.parcels.filter((p) => p.amount !== 0).map((p) => `${lowerFirst(p.label)} (R$ ${formatCents(p.amount)})`);
    parts.push(`A diferença de R$ ${formatCents(n.difference)} é composta por: ${composition.join('; ')}.`);
  }
  const codes = (line: ProvisionBridgeLine) => a.verbas[line] ?? [];
  // "à verba P03", "às verbas P01 e P02": singular and plural, as the user writes the text (23/12/2026).
  const verbas = (line: ProvisionBridgeLine) => `${codes(line).length === 1 ? 'à verba' : 'às verbas'} ${joined(codes(line))}`;
  const posted = (line: ProvisionBridgeLine) => (codes(line).length === 1 ? 'lançada' : 'lançadas');
  const [up, down] = a.naturalSide === 'C' ? ['crédito', 'débito'] : ['débito', 'crédito'];
  const ledgerOf = (line: ProvisionBridgeLine) => n.keys.filter((k) => k.line === line).reduce((s, k) => s + k.ledger, 0);
  const matches = (line: ProvisionBridgeLine) => n.keys.filter((k) => k.line === line).every((k) => k.equal);
  const sentence = (line: ProvisionBridgeLine, text: string, amount: number, tail = '') =>
    matches(line)
      ? `${text} (R$ ${formatCents(amount)}) corresponde ${verbas(line)}${tail}`
      : `${text} (R$ ${formatCents(amount)}) não corresponde ${verbas(line)}${tail}, que somam R$ ${formatCents(ledgerOf(line))} no razão`;
  const movement = [
    sentence(
      'accrual',
      'a provisão do mês',
      n.group.accrual,
      ` ${posted('accrual')} a ${up} no razão (R$ ${formatCents(n.accrualPosted.increase)}), líquidas dos estornos "${n.marker.trim()}" lançados a ${down} (R$ ${formatCents(n.accrualPosted.reversal)})`,
    ),
    ...(a.report === 'vacation' && (a.verbas.vacationRelease?.length ?? 0) > 0 ? [sentence('vacationRelease', 'a baixa por férias gozadas', n.group.vacationRelease)] : []),
    sentence('terminationRelease', 'a baixa por rescisão', n.group.terminationRelease),
  ];
  const listed = movement.length > 1 ? `${movement.slice(0, -1).join('; ')}; e ${movement[movement.length - 1]!}` : movement.join('');
  parts.push(`Conferimos a movimentação do mês, partindo do saldo anterior de R$ ${formatCents(n.group.opening)}${n.openingMatches ? ', igual ao saldo inicial da competência no razão' : ''}: ${listed}.`);
  const { transferIn, transferOut } = n.group;
  if (transferIn === 0 && transferOut === 0) parts.push('Não houve transferências entre filiais no mês.');
  else if (transferIn === transferOut) {
    parts.push(`As transferências entre filiais (R$ ${formatCents(transferIn)} de entrada e R$ ${formatCents(transferOut)} de saída) se anulam no total do grupo e não geram lançamento contábil.`);
  } else {
    parts.push(`As transferências entre filiais (R$ ${formatCents(transferIn)} de entrada e R$ ${formatCents(transferOut)} de saída) não se anulam no total do grupo.`);
  }
  return parts.join(' ');
}
