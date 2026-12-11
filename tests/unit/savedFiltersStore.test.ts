import { describe, expect, it } from 'vitest';
import { SAVED_FILTERS_LIMIT, headersOf, readSavedFilters, restoreSavedFilter, withSavedFilter, type SavedFilter } from '../../src/app/savedFiltersStore';

/** Saved advanced filters (11/12/2026): only well-formed definitions are read; a name is unique per table. */
const item = (name: string, table = 'ct2Base'): SavedFilter => ({
  name,
  table,
  filter: { join: 'and', groups: [{ join: 'and', conditions: [{ column: 'f:entryType', op: 'eq', value: 'Credito' }] }] },
  savedAt: '11/12/2026 10:00:00',
});

describe('saved filters', () => {
  it('reads the stored list item by item, leaving out what is out of shape', () => {
    expect(readSavedFilters(undefined)).toEqual([]);
    expect(readSavedFilters({ schemaVersion: 2, items: [item('a')] })).toEqual([]);
    const bad = { ...item('b'), filter: { join: 'xor', groups: [] } };
    expect(readSavedFilters({ schemaVersion: 1, items: [item('a'), bad, { name: '' }, item('c')] })).toEqual([item('a'), item('c')]);
  });

  it('replaces a filter of the same name and table, newest first, up to the limit', () => {
    let list = withSavedFilter([], item('Créditos sem conta'));
    list = withSavedFilter(list, item('Créditos sem conta', 'ct2Exceptions'));
    list = withSavedFilter(list, { ...item(' créditos SEM conta '), savedAt: '12/12/2026 09:00:00' });
    expect(list.map((s) => [s.name, s.table, s.savedAt])).toEqual([
      ['créditos SEM conta', 'ct2Base', '12/12/2026 09:00:00'],
      ['Créditos sem conta', 'ct2Exceptions', '11/12/2026 10:00:00'],
    ]);
    for (let n = 0; n < SAVED_FILTERS_LIMIT + 5; n++) list = withSavedFilter(list, item(`f${n}`));
    expect(list).toHaveLength(SAVED_FILTERS_LIMIT);
    expect(list[0]!.name).toBe(`f${SAVED_FILTERS_LIMIT + 4}`);
  });

  it('finds the columns of a saved filter by the header when the extraction numbers them otherwise', () => {
    const columns = [
      { id: 'f:entryType', header: 'Tipo Lcto', type: 'text' as const, width: 90 },
      { id: 'o:0', header: 'Filial', type: 'text' as const, width: 90 },
      { id: 'o:1', header: 'Usuario', type: 'text' as const, width: 90 },
    ];
    const saved: SavedFilter = {
      ...item('x'),
      filter: {
        join: 'or',
        groups: [
          { join: 'and', conditions: [{ column: 'f:entryType', op: 'eq', value: 'Credito' }, { column: 'o:0', op: 'empty' }] },
          { join: 'and', conditions: [{ column: 'o:5', op: 'notEmpty' }] },
        ],
      },
    };
    saved.headers = { 'f:entryType': 'Tipo Lcto', 'o:0': 'Usuario', 'o:5': 'Lote origem' };
    expect(restoreSavedFilter(saved, columns)).toEqual({
      filter: { join: 'or', groups: [{ join: 'and', conditions: [{ column: 'f:entryType', op: 'eq', value: 'Credito' }, { column: 'o:1', op: 'empty' }] }] },
      dropped: ['Lote origem'],
    });
    expect(headersOf(saved.filter, columns)).toEqual({ 'f:entryType': 'Tipo Lcto', 'o:0': 'Filial', 'o:5': 'o:5' });
  });
});
