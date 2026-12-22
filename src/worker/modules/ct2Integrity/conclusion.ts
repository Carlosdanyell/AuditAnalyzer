/** The automatic conclusion of the CT2 integrity module: the same text in the Resumo of the workpaper and on the Visão geral. Pure. */
import type { Ct2TestCode } from '../../../config/ct2IntegritySchema';
import type { Ct2Analysis } from './analysis';

/** Automatic conclusion (section 7.8): balancing by level, adjacent offsets, line limit and tests with Erro. */
export function ct2Conclusion(language: 'pt' | 'en', a: Pick<Ct2Analysis, 'tests' | 'parameters' | 'compensation'>): string {
  const count = (code: Ct2TestCode) => a.tests.find((t) => t.code === code)!.occurrences;
  const on = Object.fromEntries(a.tests.map((t) => [t.code, t.state === 'on'])) as Record<Ct2TestCode, boolean>;
  const pt = language === 'pt';
  const parts: string[] = [];
  const tol = (a.parameters.toleranceCents / 100).toFixed(2).replace('.', pt ? ',' : '.');
  if (on.B1 || on.B2 || on.B3) {
    const [d, l, k] = [count('B1'), count('B2'), count('B3')];
    parts.push(
      d + l + k === 0
        ? pt
          ? `Balanceamento: todos os documentos, lotes e dias estão balanceados (tolerância R$ ${tol}).`
          : `Balancing: every document, batch and day is balanced (tolerance R$ ${tol}).`
        : pt
          ? `Balanceamento: ${d} documento(s), ${l} lote(s) e ${k} dia(s) desbalanceado(s) (tolerância R$ ${tol}).`
          : `Balancing: ${d} document(s), ${l} batch(es) and ${k} day(s) unbalanced (tolerance R$ ${tol}).`,
    );
  }
  if (on.B4 && count('B1') > 0) {
    const offset = Array.from(a.compensation).filter((c) => c >= 0).length;
    const none = Array.from(a.compensation).filter((c) => c === -1).length;
    parts.push(
      pt
        ? `Dos ${count('B1')} documentos desbalanceados, ${offset} têm compensação exata pelo documento vizinho do lote e ${none} não têm: indícios a confirmar pelo analista.`
        : `Of the ${count('B1')} unbalanced documents, ${offset} are offset exactly by the adjacent document of the batch and ${none} are not: indications to be confirmed by the analyst.`,
    );
  }
  if (on.P4) {
    parts.push(
      pt
        ? `${count('P4')} documento(s) atingiram o limite de ${a.parameters.documentLineLimit} linhas por documento (P4).`
        : `${count('P4')} document(s) reached the limit of ${a.parameters.documentLineLimit} lines per document (P4).`,
    );
  }
  const errors = a.tests.filter((t) => on[t.code] && t.severity === 'error' && t.occurrences > 0);
  parts.push(
    errors.length === 0
      ? pt
        ? 'Nenhum teste de severidade Erro tem ocorrência.'
        : 'No test of severity Error has occurrences.'
      : pt
        ? `Testes de severidade Erro com ocorrências: ${errors.map((t) => `${t.code} (${t.occurrences})`).join(', ')}.`
        : `Tests of severity Error with occurrences: ${errors.map((t) => `${t.code} (${t.occurrences})`).join(', ')}.`,
  );
  parts.push(pt ? 'Os indícios não provam a causa; a conclusão cabe ao analista.' : 'Indications do not prove the cause; the conclusion is the analyst’s.');
  return parts.join(' ');
}

