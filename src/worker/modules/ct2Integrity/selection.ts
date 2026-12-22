/**
 * The workbook of a selection (docs/REGRAS_CT2_INTEGRIDADE.md, section 7.12; 22/12/2026): only the rows of the table on
 * screen, with its filters and sort. Two tabs: Selecao (what was selected, the totals by segment, the parameters, the
 * files with their SHA-256 and the checks of the run) and Linhas (every column of the table). The rows are values, not
 * formulas: a part of the Base has no blocks to add up. The totals are formulas over Linhas beside the numbers of the
 * tool. It does not replace the workpaper of the whole extraction (workpaper.ts). Same input, same bytes.
 */
import { brandFooter, brandLogo } from '../../export/brand';
import { formatDay } from '../../../shared/dates';
import { describeAdvancedFilter } from '../../../shared/advancedFilter';
import { formatCents, formatInteger } from '../../../shared/format';
import type { CheckResult, ColumnSpec, ExportSelection, TableTotals } from '../../../shared/protocol';
import { CT2_ACCOUNT_GROUP_LABEL, CT2_FINDING_GROUP_LABEL, CT2_MAX_EXPORT_ROWS, CT2_TEST_INFO, type Ct2TableFilter, type Ct2TableId } from '../../../shared/modules/ct2Integrity';
import { CT2_FILTER_KEYS, FILTER_LABEL, ct2FilterText } from '../../../shared/modules/ct2FilterText';
import { TraceSheet } from '../../export/common/traceability';
import { createTheme, fitWidth, headerHeight, textHeight, type ColKind } from '../../export/theme';
import { XlsxWriter, colName, dateCell, dateTimeCell, type CellInput } from '../../export/xlsxWriter';
import { documentRef, type Ct2Analysis } from './analysis';
import { applicableFilter } from './filter';
import type { Ct2Ingested } from './ingest';
import type { Ct2SegmentMap } from './segments';
import type { Ct2Tables } from './tables';

/** Name of each table on the screen and in the name of the file. */
const TABLE_NAME: Record<Ct2TableId, readonly [label: string, file: string]> = {
  ct2Exceptions: ['Ocorrências', 'Ocorrencias'],
  ct2Documents: ['Documentos', 'Documentos'],
  ct2Batches: ['Lotes', 'Lotes'],
  ct2Days: ['Dias', 'Dias'],
  ct2Accounts: ['Contas', 'Contas'],
  ct2Base: ['Base', 'Base'],
};

/** What the values of the totals are, by table. */
const TOTALS_NOTE: Partial<Record<Ct2TableId, string>> = {
  ct2Documents: 'Débito e crédito são os do documento inteiro, também quando o filtro alcança só parte das linhas dele.',
  ct2Batches: 'Débito e crédito são os do lote inteiro.',
  ct2Days: 'Débito e crédito são os do dia inteiro.',
  ct2Accounts: 'Movimento das linhas da extração sob o filtro; não é saldo contábil. Com filtro de conta, só o lado da conta filtrada entra, sem a contrapartida.',
};

const KIND: Record<ColumnSpec['type'], ColKind> = { text: 'text', int: 'int', money: 'money', date: 'date', datetime: 'datetime' };

export interface Ct2SelectionInput {
  base: Ct2Ingested;
  analysis: Ct2Analysis;
  tables: Ct2Tables;
  map: Ct2SegmentMap;
  selection: ExportSelection;
  generatedAt: string;
  appVersion: string;
  configHash: string;
  /** Blocking checks that failed and were confirmed by the user. */
  confirmedFailures: CheckResult[];
}

/** The filters in force on the table, one [name, value] each, in the order of the bar; the ones it ignores are left out. */
export function describeSelection(input: Pick<Ct2SelectionInput, 'base' | 'analysis' | 'tables' | 'map' | 'selection'>): [string, string][] {
  const table = input.selection.table as Ct2TableId;
  const filter = input.selection.filter as Ct2TableFilter;
  const common = applicableFilter(table, filter);
  const labels = input.map.segments.map((s) => s.label);
  const out: [string, string][] = CT2_FILTER_KEYS.filter((k) => common[k] !== undefined).map((k) => [FILTER_LABEL[k], ct2FilterText(common, k, labels)]);
  if (filter.test) out.push(['Teste', `${filter.test} — ${CT2_TEST_INFO[filter.test].label}`]);
  if (table === 'ct2Exceptions' && filter.group) out.push(['Grupo', CT2_FINDING_GROUP_LABEL[filter.group]]);
  if (table === 'ct2Batches' && filter.intervention) out.push(['Lotes', 'só com intervenção manual']);
  if (table === 'ct2Base' && filter.document !== undefined) {
    const d = documentRef(input.analysis, input.base, filter.document);
    out.push(['Documento', `${formatDay(d.day)} · lote ${d.batch} · sub-lote ${d.subBatch} · documento ${d.document}`]);
  }
  const advanced = filter.advanced && describeAdvancedFilter(filter.advanced, input.tables.fields(table).columns);
  if (advanced) out.push(['Filtro avançado', advanced]);
  if (filter.search?.trim()) out.push(['Busca', filter.search.trim()]);
  return out;
}

export async function buildCt2Selection(input: Ct2SelectionInput, onProgress: (done: number, total: number) => void): Promise<{ blob: Blob; fileName: string; minDateSerial: number | null }> {
  const { base, analysis, selection } = input;
  const table = selection.table as Ct2TableId;
  const filter = selection.filter as Ct2TableFilter;
  const { columns, total, cell, totals } = input.tables.selected(table, filter, selection.sort);
  if (total === 0) throw new Error('a seleção não tem linhas.');
  if (total > CT2_MAX_EXPORT_ROWS) throw new Error(`a seleção tem ${formatInteger(total)} linhas e o limite é ${formatInteger(CT2_MAX_EXPORT_ROWS)}. Filtre mais a tabela.`);
  const w = new XlsxWriter({ footer: brandFooter('Integridade da CT2 (seleção)', input.appVersion) });
  const T = createTheme(w.styles);
  const [label, fileLabel] = TABLE_NAME[table];
  const last = total + 1;
  const letter = (id: string) => colName(columns.findIndex((c) => c.id === id));

  // ════════ Selecao ════════
  const W = [30, 18, 18, 18, 18, 18, 18, 16];
  const valueWidth = W.slice(1).reduce((a, b) => a + b, 0);
  const sheet = w.addSheet('Selecao', { columns: W.map((width) => ({ width })), showGridLines: false, fitToWidth: true, image: brandLogo(W) });
  const trace = new TraceSheet(sheet, T, W);
  const kv = (name: string, value: string) => trace.cellsSpan([{ cell: { v: name, s: T.kvLabel } }, { cell: { v: value, s: T.kvValue }, span: 7 }], Math.max(18, textHeight(value, valueWidth, 10)));
  const note = (text: string) => trace.cellsSpan([{ cell: { v: text, s: T.note }, span: 8 }], textHeight(text, valueWidth + W[0]!));
  sheet.row([{ v: 'Integridade da CT2 — seleção exportada', s: T.title }], { height: 30 });
  note('Recorte da análise, com as linhas como valores. Não substitui a planilha completa, que é amarrada por fórmulas e prova que nada ficou de fora.');
  if (input.confirmedFailures.length > 0) {
    trace.confirmed(`Exportada em ${input.generatedAt} com verificação bloqueante que falhou, confirmada pelo usuário: ${input.confirmedFailures.map((c) => c.label).join('; ')}.`);
  }

  trace.heading('O que foi selecionado');
  kv('Tabela', table === 'ct2Accounts' && filter.groupBy && filter.groupBy !== 'account' ? `${label}, agrupadas por ${CT2_ACCOUNT_GROUP_LABEL[filter.groupBy].toLowerCase()}` : label);
  const filters = describeSelection(input);
  if (filters.length === 0) kv('Filtros', 'Nenhum: a tabela inteira');
  for (const [name, value] of filters) kv(name, value);
  const sorted = selection.sort && columns.find((c) => c.id === selection.sort!.column);
  kv('Ordenação', sorted ? `${sorted.header}, ${selection.sort!.direction === 'asc' ? 'crescente' : 'decrescente'}` : 'A da tabela');

  trace.heading('Totais da seleção');
  const status = (condition: string) => ({ f: `IF(${condition},"Confere","Verificar")`, s: T.center });
  trace.headRow(['', 'Na aba Linhas', 'Pela ferramenta', 'Conferência']);
  const segment = letter('segment');
  const r = sheet.nextRow;
  sheet.row([{ v: 'Linhas da tabela', s: T.label }, { f: `COUNTA(Linhas!$${segment}$2:$${segment}$${last})`, s: T.int }, { v: total, s: T.int }, status(`B${r}=C${r}`)], { height: 18 });
  totalsTable(totals);

  function totalsTable(t: TableTotals | undefined) {
    if (!t) return;
    sheet.skip(1);
    // Ocorrências repeats a line in each of its findings: its columns cannot be added, so only the tool's numbers.
    if (t.distinctLines !== undefined) {
      trace.headRow(['Segmento', 'Débito', 'Crédito', 'Diferença']);
      for (const s of t.segments) {
        const at = sheet.nextRow;
        sheet.row([{ v: s.label, s: T.label }, { v: s.debitCents / 100, s: T.money }, { v: s.creditCents / 100, s: T.money }, { f: `ROUND(B${at}-C${at},2)`, s: T.money }], { height: 18 });
      }
      note(`Valores de ${formatInteger(t.distinctLines)} linhas distintas da extração, calculados pela ferramenta: a mesma linha pode ter mais de uma ocorrência e só conta uma vez. Ocorrências de documento, lote e dia ficam fora destes valores.`);
      return;
    }
    trace.headRow(['Segmento', 'Débito na aba Linhas', 'Crédito na aba Linhas', 'Diferença', 'Débito pela ferramenta', 'Crédito pela ferramenta', 'Conferência']);
    const sum = (id: string, at: number) => `SUMIFS(Linhas!$${letter(id)}$2:$${letter(id)}$${last},Linhas!$${segment}$2:$${segment}$${last},A${at})`;
    for (const s of t.segments) {
      const at = sheet.nextRow;
      sheet.row(
        [
          { v: s.label, s: T.label },
          { f: sum('debit', at), s: T.money },
          { f: sum('credit', at), s: T.money },
          { f: `ROUND(B${at}-C${at},2)`, s: T.money },
          { v: s.debitCents / 100, s: T.money },
          { v: s.creditCents / 100, s: T.money },
          status(`AND(ROUND(B${at}-E${at},2)=0,ROUND(C${at}-F${at},2)=0)`),
        ],
        { height: 18 },
      );
    }
    if (TOTALS_NOTE[table]) note(TOTALS_NOTE[table]);
  }

  const p = analysis.parameters;
  trace.heading('Parâmetros da análise');
  kv('Período', p.periodStart === null || p.periodEnd === null ? '—' : `${formatDay(p.periodStart)} a ${formatDay(p.periodEnd)}`);
  kv('Tolerância (R$)', formatCents(p.toleranceCents));
  kv('Saldo, moeda e moeda local', `${p.expectedBalanceType} · ${p.expectedCurrency} · ${p.localCurrency}`);
  kv('Limite de linhas', `${formatInteger(p.documentLineLimit)} por documento`);

  trace.heading('Origem dos dados');
  kv('Gerada em', input.generatedAt);
  kv('Ferramenta', `AuditAnalyzer ${input.appVersion}`);
  kv('Configuração (SHA-256)', input.configHash);
  for (const f of base.reconciliation.files) kv(f.name, `${formatInteger(f.rows.detailRows)} linhas · SHA-256 ${f.sha256}`);
  const chart = base.reconciliation.chart;
  if (chart) kv(chart.name, `Plano de contas, ${formatInteger(chart.accounts)} contas · SHA-256 ${chart.sha256}`);

  trace.heading('Verificações da análise completa');
  trace.checks(base.reconciliation.checks, { cols: ['Verificação', 'Tipo', 'Resultado', 'Detalhe'], blocking: 'Bloqueante', warning: 'Alerta', passed: 'Passou', failed: 'Falhou' }, 5);
  sheet.end();
  onProgress(1, 2);

  // ════════ Linhas ════════
  const cols = columns.map((c) => ({ header: c.header, width: fitWidth(c.header, Math.min(60, Math.max(9, Math.round(c.width / 7)))) }));
  const rows = w.addSheet('Linhas', { columns: cols.map((c) => ({ width: c.width })), freeze: { rows: 1, cols: 0 }, autoFilter: `A1:${colName(columns.length - 1)}${last}` });
  rows.row(
    columns.map((c) => ({ v: c.header, s: T.head.data })),
    { height: headerHeight(cols) },
  );
  const styles = columns.map((c) => T.kind[KIND[c.type]]);
  for (let n = 0; n < total; n++) {
    rows.row(
      columns.map((c, k): CellInput => {
        const v = cell(n, c.id);
        if (typeof v !== 'number') return v;
        if (c.type === 'money') return v / 100;
        if (c.type === 'date') return dateCell(v, styles[k]);
        if (c.type === 'datetime') return dateTimeCell(v, styles[k]);
        return v;
      }),
      { styles },
    );
  }
  rows.end();
  onProgress(2, 2);
  const blob = await w.finish();
  const date = input.generatedAt.slice(0, 10).split('/').reverse().join('-').replace(/[^\d-]/g, '');
  return { blob, fileName: `CT2_Selecao_${fileLabel}_${date}.xlsx`, minDateSerial: w.minDateSerial };
}
