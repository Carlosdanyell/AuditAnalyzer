/**
 * The validations of the Plano de contas as the Teste filter of the Análise (docs/REGRAS_PLANO_DE_CONTAS.md, section 4;
 * flow revision of 25/11/2026), pure: one item per code, blocking errors as Erro and alerts as Alerta; choosing one opens
 * the Ocorrências table with exactly its occurrences.
 */
import type { AnalysisTest } from '../../../components/AnalysisLayout';
import { formatInteger } from '../../../shared/format';
import { CHART_CODE_FINDINGS, CHART_CODE_LABELS, type ChartReconciliation } from '../../../shared/modules/chartOfAccounts';

const occurrences = (count: number) => `${formatInteger(count)} ocorrência${count === 1 ? '' : 's'}`;

export function chartAnalysisTests(data: Pick<ChartReconciliation, 'issues'>): AnalysisTest[] {
  return data.issues.map((i) => ({
    key: i.code,
    code: i.code,
    label: CHART_CODE_FINDINGS[i.code],
    level: i.severity === 'error' ? 'error' : 'warning',
    count: i.count,
    countText: occurrences(i.count),
    description: `${i.severity === 'error' ? 'Bloqueante: impede a planilha. ' : ''}Verificação: ${CHART_CODE_LABELS[i.code].toLowerCase()}.`,
    opens: true,
    ...(i.count === 0 && { note: 'sem ocorrência' }),
  }));
}
