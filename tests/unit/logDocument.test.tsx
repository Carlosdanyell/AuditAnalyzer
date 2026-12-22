/**
 * Detail of a document of the log and advanced filter of its tables, over the segregated fixture (hand-computed cases of
 * tests/synthetic/segregationFixture.ts).
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LogDocumentDetailView, eventLines } from '../../src/app/modules/cfgr700/LogDocumentPanel';
import type { AdvancedFilter, FilterCondition } from '../../src/shared/advancedFilter';
import { parseDate, parseDateTime } from '../../src/shared/dates';
import { analyzeScope } from '../../src/worker/engine/analysis';
import { TableQueries } from '../../src/worker/engine/tables';
import { buildLog } from '../synthetic/logBuilder';
import { SEG_EVENTS, SEG_KEYS } from '../synthetic/segregationFixture';

const scope = analyzeScope(buildLog(SEG_EVENTS), [0, 1]);
const queries = new TableQueries(scope, ['arquivoA.xlsx', 'arquivoB.xlsx']);
const indexOf = (key: string) => scope.documents.findIndex((d) => d.key === key);
const where = (...conditions: FilterCondition[]): AdvancedFilter => ({ join: 'and', groups: [{ join: 'and', conditions }] });

describe('detail of a document of the log', () => {
  it('tells its history in time order: one entry for the lines of the same event, with the fields changed', () => {
    const d = queries.document(indexOf(SEG_KEYS.S1));
    expect(d.lines.map((l) => [l.line, l.debitCents, l.creditCents, l.changes])).toEqual([
      ['001', 1000, 0, 1],
      ['002', 0, 1000, 0],
    ]);
    expect(d.events.map((e) => [e.time, e.operation, e.kind, e.user, e.lines])).toEqual([
      [parseDateTime('01/09/2026 08:00:00'), 'insert', null, 'usr01', ['001', '002']],
      [parseDateTime('01/09/2026 09:00:00'), 'update', 'effective', 'usr01', ['001']],
      [parseDateTime('01/09/2026 10:00:00'), 'update', 'activation', 'usr02', ['001', '002']],
    ]);
    expect(d.events[1]!.changes).toMatchObject([{ field: 'CT2_HIST', before: 'HISTORICO', after: 'AJUSTADO' }]);
    // The coded stamp of the user never shows.
    expect(JSON.stringify(d)).not.toContain('CT2_USERGA');
    expect(d.justifications.deletion).toBeNull();
    expect(d.justifications.change).toMatchObject({ documento: SEG_KEYS.S1, situacao: 'Pendente' });
  });

  it('has the files of each event and both justifications when the document was changed and deleted', () => {
    const d = queries.document(indexOf(SEG_KEYS.S3));
    expect(d.excluded).toBe('partial');
    expect(d.lines.map((l) => l.deleted)).toEqual([false, true]);
    expect(d.justifications.deletion).not.toBeNull();
    expect(d.justifications.change).not.toBeNull();
    expect(queries.document(indexOf(SEG_KEYS.S15)).events.map((e) => e.files)).toEqual([['arquivoA.xlsx'], ['arquivoB.xlsx']]);
    expect(() => queries.document(9999)).toThrow('Documento inexistente');
  });

  it('renders the situation, the history and the justification to write', () => {
    const html = renderToStaticMarkup(
      <LogDocumentDetailView detail={queries.document(indexOf(SEG_KEYS.S2))} titleId="t" several justifications={new Map()} onSave={async () => {}} />,
    );
    expect(html).toContain('Excluído por inteiro');
    expect(html).toContain('linhas 001, 002');
    expect(html).toContain('Justificativa da exclusão');
    expect(html).toContain('Texto da justificativa');
    expect(html).not.toContain('Justificativa da alteração');
    expect(eventLines(['1', '2', '3', '4', '5', '6', '7', '8'])).toBe('linhas 1, 2, 3, 4, 5, 6 e mais 2');
  });

  it('every row of every table leads to its document', () => {
    for (const table of ['documents', 'baseRows', 'deletions', 'changes', 'discardedChanges', 'segregation', 'deletionJustifications'] as const) {
      const page = queries.page(table, {}, undefined, 0, 1000);
      const at = page.columns.findIndex((c) => c.id === 'documento');
      expect(page.rows.length, table).toBeGreaterThan(0);
      page.rows.forEach((row, i) => {
        const index = page.documents[i];
        if (index != null) expect(scope.documents[index]!.key, table).toBe(row[at]);
      });
      expect(page.documents.some((x) => x !== null), table).toBe(true);
    }
  });
});

describe('advanced filter of the tables of the log', () => {
  it('compares text, numbers and money, with the other filters', () => {
    const total = (table: Parameters<typeof queries.page>[0], advanced: AdvancedFilter, more = {}) => queries.page(table, { ...more, advanced }, undefined, 0, 0).total;
    expect(total('changes', where({ column: 'usuario', op: 'eq', value: 'usr04' }))).toBe(scope.effectiveChangeRows.filter((r) => scope.log.dict.get(scope.log.details.user[r]!) === 'usr04').length);
    expect(total('baseRows', where({ column: 'valor', op: 'eq', value: 1000 }))).toBe(scope.records.filter((r) => r.valueCents === 1000).length);
    expect(total('documents', where({ column: 'linhasExcluidas', op: 'gt', value: 0 }), { search: '000102' })).toBe(1);
    expect(total('documents', { join: 'and', groups: [] })).toBe(scope.documents.length);
  });

  it('takes a moment by its day and offers it as a date', () => {
    const day = parseDate('02/09/2026');
    expect(queries.fields('deletions').columns.find((c) => c.id === 'dataExclusao')!.type).toBe('date');
    const page = queries.page('deletions', { advanced: where({ column: 'dataExclusao', op: 'eq', value: day }) }, undefined, 0, 10);
    expect(page.total).toBe(2);
    // The table itself still shows the moment.
    expect(page.columns.find((c) => c.id === 'dataExclusao')!.type).toBe('datetime');
  });

  it('lists the distinct values of a text column', () => {
    const { values } = queries.fields('documents', 'origem');
    expect(values!.reduce((n, v) => n + v.count, 0)).toBe(scope.documents.length);
    expect(queries.fields('documents', 'debitoRegistrado').values).toBeNull();
  });

  it('refuses a column that the table does not have', () => {
    expect(() => queries.page('documents', { advanced: where({ column: 'nada', op: 'empty' }) }, undefined, 0, 1)).toThrow('não existe nesta tabela');
  });
});
