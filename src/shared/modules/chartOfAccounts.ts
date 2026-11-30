/**
 * Shared types of the module Plano de contas (`chartOfAccounts`, docs/REGRAS_PLANO_DE_CONTAS.md): the CSV of the chart
 * of accounts exported by the Protheus (tables CT1 and CVD), its validations (E01 to E07 block, A01 to A09 warn), the
 * summary shown before the download. No parameters: the workbook is a conversion and formatting of the file.
 * Payloads carry `module: 'chartOfAccounts'`.
 */
import type { Alert, CheckResult, Stage } from '../protocol';

/** Processing stages: file check (SHA-256), reading, validation and transformation (section 7 of the rules). */
export const CHART_STAGES = ['fileCheck', 'rows', 'checks', 'transform'] as const satisfies readonly Stage[];

/** Codes of the validations (section 4): E = blocking, A = alert. */
export const CHART_ERROR_CODES = ['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07'] as const;
export const CHART_ALERT_CODES = ['A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A07', 'A08', 'A09'] as const;
export type ChartErrorCode = (typeof CHART_ERROR_CODES)[number];
export type ChartAlertCode = (typeof CHART_ALERT_CODES)[number];
export type ChartCode = ChartErrorCode | ChartAlertCode;

/** Title of each validation (the rule of section 4, in a line). */
export const CHART_CODE_LABELS: Record<ChartCode, string> = {
  E01: 'Arquivo com o cabeçalho da CT1',
  E02: 'Campos obrigatórios da CT1 no cabeçalho',
  E03: 'CT1_CONTA preenchido em todo registro',
  E04: 'CT1_CONTA sem repetição',
  E05: 'Conta superior (CT1_CTASUP) existente no CT1',
  E06: 'Hierarquia sem ciclo',
  E07: 'Datas no formato AAAAMMDD e existentes',
  A01: 'Cabeçalho da CVD presente',
  A02: 'Conta analítica com vínculo CVD',
  A03: 'Conta sintética sem vínculo CVD',
  A04: 'Registro CVD de conta existente no CT1',
  A05: 'Um registro CVD por conta',
  A06: 'Conta superior antes da conta filha no arquivo',
  A07: 'Códigos dentro do domínio',
  A08: 'Conta sintética sem código reduzido',
  A09: 'Um único código de plano referencial',
};

/** What an occurrence of each validation is (Achados, Ocorrências): the rule of section 4 as the specification words it. */
export const CHART_CODE_FINDINGS: Record<ChartCode, string> = {
  E01: 'Arquivo sem cabeçalho CT1',
  E02: 'Campo da CT1 ausente no cabeçalho',
  E03: 'CT1_CONTA vazio',
  E04: 'CT1_CONTA duplicado',
  E05: 'Conta superior inexistente no CT1',
  E06: 'Ciclo na hierarquia',
  E07: 'Data fora de AAAAMMDD ou inexistente',
  A01: 'Cabeçalho CVD ausente',
  A02: 'Conta analítica sem vínculo CVD',
  A03: 'Conta sintética com vínculo CVD',
  A04: 'Registro CVD de conta inexistente no CT1 (órfão)',
  A05: 'Mais de um registro CVD para a mesma conta',
  A06: 'Conta filha antes da conta superior no arquivo',
  A07: 'Código fora do domínio',
  A08: 'Conta sintética com código reduzido',
  A09: 'Mais de um código de plano referencial',
};

/** Validations whose occurrences name no account of the CT1 (the file, the header or an orphan CVD record). */
export const CHART_CODES_WITHOUT_ACCOUNTS: readonly ChartCode[] = ['E01', 'E02', 'A01', 'A04'];

/** One occurrence of a validation: the line of the file (null for the file as a whole), the accounts and what was found. */
export interface ChartOccurrence {
  line: number | null;
  accounts: string[];
  text: string;
}

/** A validation of section 4 and its occurrences (the first CHART_MAX_OCCURRENCES go to the screen). */
export interface ChartIssue {
  code: ChartCode;
  severity: 'error' | 'warning';
  label: string;
  count: number;
  occurrences: ChartOccurrence[];
}

/** Occurrences of one validation sent to the screen; the count is always complete. */
export const CHART_MAX_OCCURRENCES = 500;

/** The CSV as read: size, SHA-256, decoding, lines and records by type (section 3). */
export interface ChartFileCard {
  name: string;
  size: number;
  sha256: string;
  encoding: 'utf-8' | 'windows-1252';
  /** Physical lines of the file (the numbering of the messages). */
  lines: number;
  blankLines: number;
  /** Tables of the control line (`0;CT1;CVD`), as written; empty when the file has none. */
  controlTables: string[];
  /** Line of each header, or null when absent. */
  ct1HeaderLine: number | null;
  cvdHeaderLine: number | null;
  /** Columns of each header (the type column included). */
  ct1Columns: number;
  cvdColumns: number;
  /** Data records of each table, and lines left out (unknown type, before the header, repeated header). */
  ct1Records: number;
  cvdRecords: number;
  ignoredLines: number;
}

export interface ChartReconciliation {
  module: 'chartOfAccounts';
  file: ChartFileCard;
  /** One check per validation evaluated (E01 to E07 severity error, A01 to A09 warning). */
  checks: CheckResult[];
  issues: ChartIssue[];
  /** What the reading noticed beyond the validations (lines with another number of fields, unknown types). */
  alerts: Alert[];
  totalMs: number;
}

/** Accounts by level of the hierarchy (depth in the chain of CT1_CTASUP). */
export interface ChartLevelCount {
  level: number;
  total: number;
  synthetic: number;
  analytic: number;
}

export interface ChartSpedCount {
  code: string;
  label: string;
  count: number;
  synthetic: number;
  analytic: number;
}

/** A synthetic account and the accounts below it (Painel, "Maiores grupos"). */
export interface ChartGroup {
  /** Index of the CT1 record (row of the workbook − 5). */
  index: number;
  account: string;
  description: string;
  level: number;
  /** Accounts below it, at any depth, and the analytic ones among them. */
  descendants: number;
  analytic: number;
}

/** Totals and distributions of the screen (section 7, item 3). */
export interface ChartSummary {
  module: 'chartOfAccounts';
  accounts: number;
  cvdRecords: number;
  synthetic: number;
  analytic: number;
  /** CT1_CLASSE outside the domain (A07). */
  otherClass: number;
  debit: number;
  credit: number;
  active: number;
  blocked: number;
  withBlockStart: number;
  withBlockEnd: number;
  withComplement: number;
  /** Accounts with a referential account (CVD) joined. */
  withReference: number;
  levels: ChartLevelCount[];
  /** Accounts without a level (cycle or missing superior account: E05, E06). */
  withoutLevel: number;
  sped: ChartSpedCount[];
  /** Synthetic accounts of level 1 and 2 with the most analytic accounts below them (up to 12). */
  groups: ChartGroup[];
  /** Referential plan codes of the accounts (CVD_CODPLA joined), with their counts, for the Filtros panel. */
  planCodes: { code: string; count: number }[];
  /** Blocking validations failed: the workbook cannot be generated. */
  blocking: number;
}

// ── Tables, filters and the side panel of an account (Painel, Achados, Tabelas) ──

export type ChartTableId = 'chartAccounts' | 'chartCvd' | 'chartIssues';

export const CHART_TABLES: { id: ChartTableId; label: string }[] = [
  { id: 'chartAccounts', label: 'Plano de contas' },
  { id: 'chartCvd', label: 'Vínculos CVD' },
  { id: 'chartIssues', label: 'Ocorrências' },
];

export type ChartKind = 'synthetic' | 'analytic' | 'other';

/**
 * Filter of a table of the Plano de contas (inside `chart` of the table filter, so it never collides with the fields of
 * the other modules). A table opened from a number of the Painel or of Achados has exactly that number of rows.
 */
export interface ChartTableFilter {
  level?: number;
  /** Accounts without a level (E05, E06). */
  noLevel?: boolean;
  kind?: ChartKind;
  /** CT1_NTSPED as written ('' = empty). */
  sped?: string;
  blocked?: boolean;
  /** Accounts with (true) or without (false) a referential account. */
  linked?: boolean;
  /** The account (index of the CT1 record) and every account below it. */
  under?: number;
  /** Ocorrências: one validation; Plano de contas: the accounts named by its occurrences. */
  code?: ChartCode;
  /** Ocorrências: one severity. */
  severity?: 'error' | 'warning';
  /** Vínculos CVD: how the record is used. */
  cvdUse?: ChartCvdUse;
  /** Natureza do saldo. */
  balance?: 'debit' | 'credit';
  /** Accounts whose code starts with this text. */
  prefix?: string;
  /** The account with this code and every account below it (typed in the Filtros panel). */
  structure?: string;
  /** CVD_CODPLA of the referential account joined ('' = none). */
  planCode?: string;
  /** Sim (true) or Não (false) in a control column, or with (true) or without (false) a date or a complement. */
  flags?: Partial<Record<ChartFlag, boolean>>;
  /** Início Existência from / to (day numbers, both included). */
  existsFrom?: { from?: number; to?: number };
  /** Accounts with an error, with an alert, with either, or with none. */
  issues?: 'error' | 'warning' | 'any' | 'none';
}

/** Columns of an account that are yes or no (controls) or present or absent (dates, complement). */
export const CHART_FLAGS = ['acceptsCostCenter', 'costCenterRequired', 'acceptsItem', 'itemRequired', 'acceptsValueClass', 'blockStart', 'blockEnd', 'complement'] as const;
export type ChartFlag = (typeof CHART_FLAGS)[number];

export const CHART_FLAG_LABELS: Record<ChartFlag, { label: string; yes: string; no: string }> = {
  acceptsCostCenter: { label: 'Aceita C. Custo', yes: 'Sim', no: 'Não' },
  costCenterRequired: { label: 'C. Custo Obrig.', yes: 'Sim', no: 'Não' },
  acceptsItem: { label: 'Aceita Item', yes: 'Sim', no: 'Não' },
  itemRequired: { label: 'Item Obrig.', yes: 'Sim', no: 'Não' },
  acceptsValueClass: { label: 'Aceita Cl. Valor', yes: 'Sim', no: 'Não' },
  blockStart: { label: 'Bloqueio Início', yes: 'preenchido', no: 'vazio' },
  blockEnd: { label: 'Bloqueio Fim', yes: 'preenchido', no: 'vazio' },
  complement: { label: 'Descrição Complementar', yes: 'preenchida', no: 'vazia' },
};

/** Filters about the account of a row: they apply to every table, by the account the row opens. */
export const CHART_ACCOUNT_FILTERS = ['level', 'noLevel', 'kind', 'sped', 'blocked', 'linked', 'under', 'balance', 'prefix', 'structure', 'planCode', 'flags', 'existsFrom', 'issues'] as const satisfies readonly (keyof ChartTableFilter)[];

/** How a CVD record is used: the link of its account, an extra record of it (A05) or an orphan (A04). */
export type ChartCvdUse = 'used' | 'repeated' | 'orphan';

export const CHART_CVD_USE_LABELS: Record<ChartCvdUse, string> = { used: 'Vínculo usado', repeated: 'Repetido (A05)', orphan: 'Órfão (A04)' };

/** An account as the side panel shows it: the row of the workbook plus where it is in the file and in the tree. */
export interface ChartAccountDetail {
  index: number;
  line: number;
  account: string;
  description: string;
  complement: string;
  level: number | null;
  type: string;
  balance: string;
  parent: string;
  reduced: string;
  sped: string;
  situation: string;
  blocked: boolean;
  blockStart: number | null;
  blockEnd: number | null;
  existsFrom: number | null;
  dc: string;
  controls: { label: string; value: string }[];
  /** From the root to the account (the account last); empty when the chain is broken. */
  path: { index: number; account: string; description: string }[];
  children: { index: number; account: string; description: string; type: string }[];
  descendants: { total: number; synthetic: number; analytic: number };
  cvd: { line: number; refAccount: string; refParent: string; planCode: string; use: ChartCvdUse }[];
  occurrences: { code: ChartCode; severity: 'error' | 'warning'; label: string; line: number | null; text: string }[];
}

export function isChartReconciliation(r: { module?: unknown } | object): r is ChartReconciliation {
  return 'module' in r && r.module === 'chartOfAccounts';
}

export function isChartSummary(s: { module?: unknown } | object): s is ChartSummary {
  return 'module' in s && s.module === 'chartOfAccounts';
}
