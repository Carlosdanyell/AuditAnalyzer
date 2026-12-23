/**
 * Simple export of the Conciliador (docs/REGRAS_CONCILIADOR.md, section 10; decision of 23/12/2026: the tool reconciles,
 * the user writes the workpaper elsewhere). Five sheets, values as the engine computed them:
 * - Contas: one row per account of the session — support, book balance, difference (a formula over the two), status,
 *   whether the bridge closes and the findings;
 * - Itens: the reconciling items (parcels of the bridge) of each account analyzed, with how many entries make them;
 * - Divergencias: the keys branch × verba (Padrão A) or branch × line of the bridge (Padrão B) whose two sides differ;
 * - Lancamentos: the entries to look into — those of the reconciling items outside the integration that matched, and
 *   the integration entries of the divergent keys;
 * - Arquivos: name, report, format and SHA-256 of each file, and the checks of the reading.
 * The same session gives the same bytes (no date of generation inside the data rows).
 */
import {
  LEDGER_BALANCE_TYPE_LABELS,
  PROVISION_BRIDGE_LINE_LABELS,
  SUGGESTED_SITUATION_LABELS,
  type ReconciliationFormat,
} from '../../../shared/modules/reconciliation';
import type { CheckResult } from '../../../shared/protocol';
import { brandFooter, brandLogo } from '../../export/brand';
import { TraceSheet } from '../../export/common/traceability';
import { COLORS, createTheme, fitWidth, headerHeight, type ColKind } from '../../export/theme';
import { XlsxWriter, colName, dateCell, type Cell, type SheetWriter } from '../../export/xlsxWriter';
import type { ReconciliationIngested } from './ingest';
import type { PayrollAccountResult } from './profiles/payroll/analyze';

export interface ReconciliationExportInput {
  state: Pick<ReconciliationIngested, 'reconciliation' | 'analysis' | 'payroll' | 'profile'>;
  /** Display text (local time of the user), "dd/mm/aaaa hh:mm:ss". */
  generatedAt: string;
  appVersion: string;
  configHash: string;
  /** Blocking checks that failed and were confirmed by the user. */
  confirmedFailures: CheckResult[];
}

export interface ReconciliationExportOutput {
  blob: Blob;
  fileName: string;
  /** Smallest date serial written (null when none): no date before 01/01/1901 (export/common/guards.ts). */
  minDateSerial: number | null;
}

export const EXPORT_SHEETS = { accounts: 'Contas', items: 'Itens', keys: 'Divergencias', lines: 'Lancamentos', files: 'Arquivos' } as const;

const FORMAT_LABELS: Record<ReconciliationFormat, string> = { text: 'TXT do spool', pdf: 'PDF (texto selecionável)', xml: 'XML (SpreadsheetML 2003)' };
const MODE_LABELS = { verbas: 'Verbas', netPay: 'Líquido', provision: 'Provisão' } as const;
const reais = (cents: number) => cents / 100;
/** Parcels that carry the support side, not entries to look into. */
const SUPPORT_PARCELS = new Set(['expected', 'current', 'opening']);
/** Parcels of the integration compared key by key: their entries are looked into only when the key diverges. */
const INTEGRATION_PARCELS = new Set(['criterion', 'accrual', 'vacationRelease', 'terminationRelease']);

interface Col {
  header: string;
  width: number;
  kind: ColKind;
}
const col = (header: string, width: number, kind: ColKind): Col => ({ header, width: fitWidth(header, width), kind });

/** The status of an account in words: the suggested situation, or why it was not analyzed. */
export function accountStatus(a: Pick<PayrollAccountResult, 'status' | 'situation' | 'reason'>): string {
  if (a.status === 'analyzed' && a.situation) return SUGGESTED_SITUATION_LABELS[a.situation];
  return `Não analisada: ${a.reason ?? ''}`.trim();
}

/** A divergent key of an account: the two sides and the entries of the ledger side. */
export interface DivergentKey {
  account: PayrollAccountResult;
  branch: string;
  /** Verba (Padrão A) or line of the bridge (Padrão B). */
  item: string;
  description: string;
  support: number;
  ledger: number;
  status: string;
  lines: number[];
}

const KEY_STATUS = { different: 'Diverge', missing: 'Sem integração' } as const;

/** Keys whose sides differ, account by account in the order of the profile (Padrão A, then Padrão B keys). */
export function divergentKeys(accounts: readonly PayrollAccountResult[], descriptions: ReadonlyMap<string, string>): DivergentKey[] {
  const out: DivergentKey[] = [];
  for (const a of accounts) {
    if (a.status !== 'analyzed') continue;
    for (const k of a.integration?.keys ?? []) {
      if (k.status !== 'different' && k.status !== 'missing') continue;
      out.push({ account: a, branch: k.branch, item: k.verba, description: descriptions.get(k.verba) ?? '', support: k.payroll, ledger: k.ledger, status: KEY_STATUS[k.status], lines: k.lines });
    }
    for (const k of a.provision?.keys ?? []) {
      if (k.equal) continue;
      out.push({ account: a, branch: k.branch, item: PROVISION_BRIDGE_LINE_LABELS[k.line], description: `${a.provision!.report} · coluna ${a.provision!.column}`, support: k.report, ledger: k.ledger, status: 'Diverge', lines: k.lines });
    }
  }
  return out;
}

/** The entries to look into of an account: index of the line → why (the item of the bridge, or the divergent key). */
export function linesToInvestigate(a: PayrollAccountResult, keys: readonly DivergentKey[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const p of a.bridge?.parcels ?? []) {
    if (SUPPORT_PARCELS.has(p.id) || INTEGRATION_PARCELS.has(p.id)) continue;
    for (const i of p.lines) if (!out.has(i)) out.set(i, p.label);
  }
  for (const k of keys) {
    if (k.account !== a) continue;
    for (const i of k.lines) if (!out.has(i)) out.set(i, `Chave divergente: filial ${k.branch} · ${k.item}`);
  }
  return new Map([...out].sort(([x], [y]) => x - y));
}

export async function buildReconciliationExport(input: ReconciliationExportInput, onProgress: (step: number, total: number) => void): Promise<ReconciliationExportOutput> {
  const { analysis, reconciliation, payroll, profile } = input.state;
  const TOTAL = 6;
  let step = 0;
  const progress = () => onProgress(++step, TOTAL);
  const period = `${analysis.period.slice(4)}/${analysis.period.slice(0, 4)}`;
  const shown = analysis.accounts.filter((a) => a.status !== 'notInLedger');
  const analyzed = shown.filter((a) => a.status === 'analyzed');
  const keys = divergentKeys(analyzed, payroll.report.descriptions);

  const w = new XlsxWriter({ footer: brandFooter('Conciliador', input.appVersion) });
  const T = createTheme(w.styles);
  const money = (cents: number | null): Cell | null => (cents === null ? null : { v: reais(cents), s: T.kind.money });
  const text = (v: string, kind: ColKind = 'text'): Cell | null => (v === '' ? null : { v, s: T.kind[kind] });

  /** A data sheet: title, subtitle, the header on row 4, frozen and filtered. */
  const dataSheet = (name: string, title: string, cols: Col[], rows: number, logo = false): SheetWriter => {
    const widths = cols.map((c) => c.width);
    const last = `${colName(cols.length - 1)}${Math.max(4, 4 + rows)}`;
    const sheet = w.addSheet(name, {
      columns: widths.map((width) => ({ width })),
      freeze: { rows: 4, cols: 0 },
      autoFilter: `A4:${last}`,
      zoom: 90,
      fitToWidth: true,
      ...(logo && { tabColor: COLORS.navy, image: brandLogo(widths) }),
    });
    sheet.row([{ v: title, s: T.title }], { height: 30 });
    sheet.row([{ v: `Competência ${period} · Gerado em ${input.generatedAt} · AuditAnalyzer ${input.appVersion}`, s: T.subtitle }]);
    sheet.row([]);
    sheet.row(cols.map((c) => ({ v: c.header, s: T.head.data })), { height: headerHeight(cols) });
    return sheet;
  };

  // ════════ Contas ════════
  {
    const cols = [
      col('Conta', 16, 'center'),
      col('Nome', 32, 'text'),
      col('Padrão', 8, 'center'),
      col('Critério', 11, 'center'),
      col('Suporte', 16, 'money'),
      col('Saldo contábil', 16, 'money'),
      col('Diferença (suporte − contábil)', 16, 'money'),
      col('Status', 34, 'wrap'),
      col('Ponte fecha?', 10, 'center'),
      col('Erros', 8, 'int'),
      col('Alertas', 8, 'int'),
    ];
    const sheet = dataSheet(EXPORT_SHEETS.accounts, 'Conciliador — diferenças por conta', cols, shown.length, true);
    shown.forEach((a, i) => {
      const r = 5 + i;
      const ok = a.status === 'analyzed';
      const errors = a.findings.filter((f) => f.severity === 'error').length;
      const warnings = a.findings.filter((f) => f.severity === 'warning').length;
      sheet.row(
        [
          { v: a.account, s: T.kind.center },
          { v: a.name, s: T.kind.text },
          { v: a.mode === 'provision' ? 'B' : 'A', s: T.kind.center },
          { v: MODE_LABELS[a.mode], s: T.kind.center },
          ok ? money(a.expected?.amount ?? null) : null,
          ok ? money(a.ledgerBalance) : null,
          ok ? { f: `E${r}-F${r}`, s: T.kind.money } : null,
          { v: accountStatus(a), s: T.kind.wrap },
          ok ? { v: a.bridge?.closes ? 'Sim' : 'Não', s: T.kind.center } : null,
          ok ? { v: errors, s: T.kind.int } : null,
          ok ? { v: warnings, s: T.kind.int } : null,
        ],
        { styles: cols.map((c) => T.kind[c.kind]) },
      );
    });
    sheet.end();
  }
  progress();

  // ════════ Itens ════════
  {
    const cols = [col('Conta', 16, 'center'), col('Nome', 28, 'text'), col('Item de conciliação', 48, 'wrap'), col('Valor', 16, 'money'), col('Lançamentos', 11, 'int')];
    const rows = analyzed.flatMap((a) => (a.bridge?.parcels ?? []).map((p) => ({ a, p })));
    const sheet = dataSheet(EXPORT_SHEETS.items, 'Itens de conciliação', cols, rows.length);
    for (const { a, p } of rows) {
      sheet.row([{ v: a.account, s: T.kind.center }, { v: a.name, s: T.kind.text }, { v: p.label, s: T.kind.wrap }, money(p.amount), { v: p.lines.length, s: T.kind.int }], { styles: cols.map((c) => T.kind[c.kind]) });
    }
    sheet.end();
  }
  progress();

  // ════════ Divergencias ════════
  {
    const cols = [
      col('Conta', 16, 'center'),
      col('Filial', 10, 'center'),
      col('Verba ou linha', 18, 'center'),
      col('Descrição', 30, 'text'),
      col('Suporte (folha ou relatório)', 16, 'money'),
      col('Razão', 16, 'money'),
      col('Diferença (razão − suporte)', 16, 'money'),
      col('Situação', 14, 'center'),
      col('Lançamentos', 11, 'int'),
    ];
    const sheet = dataSheet(EXPORT_SHEETS.keys, 'Chaves divergentes', cols, keys.length);
    keys.forEach((k, i) => {
      const r = 5 + i;
      sheet.row(
        [
          { v: k.account.account, s: T.kind.center },
          { v: k.branch, s: T.kind.center },
          { v: k.item, s: T.kind.center },
          text(k.description),
          money(k.support),
          money(k.ledger),
          { f: `F${r}-E${r}`, s: T.kind.money },
          { v: k.status, s: T.kind.center },
          { v: k.lines.length, s: T.kind.int },
        ],
        { styles: cols.map((c) => T.kind[c.kind]) },
      );
    });
    sheet.end();
  }
  progress();

  // ════════ Lancamentos ════════
  {
    const cols = [
      col('Conta', 16, 'center'),
      col('Motivo', 40, 'wrap'),
      col('Data', 11, 'date'),
      col('Lote/Sub/Doc/Linha', 20, 'center'),
      col('Filial CTB', 10, 'center'),
      col('Centro de custo', 12, 'center'),
      col('Verba', 8, 'center'),
      col('Histórico', 48, 'wrap'),
      col('Tipo de saldo', 14, 'center'),
      col('Débito', 15, 'money'),
      col('Crédito', 15, 'money'),
      col('Valor na natureza', 15, 'money'),
    ];
    const rows = analyzed.flatMap((a) => [...linesToInvestigate(a, keys)].map(([i, why]) => ({ a, i, why })));
    const sheet = dataSheet(EXPORT_SHEETS.lines, 'Lançamentos a investigar', cols, rows.length);
    for (const { a, i, why } of rows) {
      const l = a.lines[i]!;
      sheet.row(
        [
          { v: a.account, s: T.kind.center },
          { v: why, s: T.kind.wrap },
          dateCell(l.date, T.kind.date),
          { v: l.key, s: T.kind.center },
          text(l.ledgerBranch, 'center'),
          text(l.costCenter, 'center'),
          text(l.verba ?? '', 'center'),
          text(l.history, 'wrap'),
          { v: LEDGER_BALANCE_TYPE_LABELS[l.balanceType], s: T.kind.center },
          l.debit === 0 ? null : money(l.debit),
          l.credit === 0 ? null : money(l.credit),
          money(a.amounts[i]!),
        ],
        { styles: cols.map((c) => T.kind[c.kind]) },
      );
    }
    sheet.end();
  }
  progress();

  // ════════ Arquivos ════════
  {
    const TW = [36, 14, 12, 24, 68, 10, 10, 10];
    const sheet = w.addSheet(EXPORT_SHEETS.files, { columns: TW.map((width) => ({ width })), showGridLines: false, fitToWidth: true });
    const trace = new TraceSheet(sheet, T, TW);
    sheet.row([{ v: 'Arquivos e verificações', s: T.title }], { height: 30 });
    trace.heading('Sessão');
    trace.kv('Ferramenta', 'AuditAnalyzer');
    trace.kv('Versão', input.appVersion);
    trace.kv('Gerado em', input.generatedAt);
    trace.kv('Competência', period);
    trace.kv('Perfil (hash da configuração)', input.configHash);
    const notLoaded = analysis.accounts.filter((a) => a.status === 'notInLedger').map((a) => a.account);
    trace.kv('Contas do perfil sem razão nesta sessão', notLoaded.length === 0 ? 'nenhuma' : notLoaded.join(', '));
    trace.kv('Contas do perfil', String(profile.accounts.length));
    if (input.confirmedFailures.length) trace.confirmed(`Exportado em ${input.generatedAt} com verificações bloqueantes que falharam, por confirmação explícita do usuário.`);
    trace.heading('Arquivos');
    trace.headRow(['Arquivo', 'Tamanho (bytes)', 'Relatório', 'Formato', 'SHA-256']);
    for (const f of reconciliation.files) {
      sheet.row(
        [
          { v: f.name, s: T.text },
          { v: f.size, s: T.int },
          { v: f.kind === 'other' ? (f.report ?? 'Não reconhecido') : f.report, s: T.center },
          { v: f.kind === 'other' ? '—' : FORMAT_LABELS[f.format], s: T.center },
          { v: f.sha256, s: T.text },
        ],
        { height: 18 },
      );
    }
    trace.heading('Verificações da leitura');
    trace.checks(reconciliation.checks, { cols: ['Verificação', 'Tipo', 'Resultado', 'Detalhe'], blocking: 'Bloqueante', warning: 'Alerta', passed: 'Passou', failed: 'Falhou' }, 4);
    sheet.end();
  }
  progress();

  const blob = await w.finish();
  progress();
  return { blob, fileName: reconciliationExportFileName(analysis.period, input.generatedAt), minDateSerial: w.minDateSerial };
}

/** Conciliador_Diferencas_<AAAA-MM>_<date>.xlsx. */
export function reconciliationExportFileName(period: string, generatedAt: string): string {
  const month = /^\d{6}$/.test(period) ? `${period.slice(0, 4)}-${period.slice(4)}` : 'sem-competencia';
  const date = generatedAt.slice(0, 10).split('/').reverse().join('-');
  return `Conciliador_Diferencas_${month}_${/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'sem-data'}.xlsx`;
}
