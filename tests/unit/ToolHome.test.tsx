import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ToolHome } from '../../src/components/ToolHome';
import { cfgr700Module } from '../../src/modules/cfgr700/module';
import { MODULES } from '../../src/modules/registry';
import type { ComingSoonModule } from '../../src/modules/types';

/** Start of the platform (docs/MODULOS.md, section 4): one compact app tile per tool: icon, name, code, state. */
describe('tool cards', () => {
  const render = (props: Partial<Parameters<typeof ToolHome>[0]> = {}) =>
    renderToStaticMarkup(<ToolHome modules={MODULES} lastUsed={null} open={null} onOpen={() => {}} helpBase="/AuditAnalyzer/" {...props} />);

  it('offers one button per tool, named by its title, with its description as the tooltip', () => {
    const html = render();
    expect(html).toMatch(/<button[^>]*aria-label="Log de auditoria \(CFGR700\)"/);
    expect(html).toMatch(/<button[^>]*aria-label="Integridade da CT2"/);
    for (const m of MODULES) expect(html).toContain(`title="${m.description}"`);
    expect(html).toMatch(/<button[^>]*aria-label="Conciliador"/);
    expect(html).toMatch(/<button[^>]*aria-label="Plano de contas"/);
    // Only the Conciliador is in preview (Phase 15); a tool in preview gets the mark.
    expect(html.match(/>Prévia</g)).toHaveLength(1);
    const inPreview = render({ modules: MODULES.map((m) => (m.status === 'available' && m.id === 'ct2Integrity' ? { ...m, preview: 'Prévia: em conferência.' } : m)) });
    expect(inPreview.match(/>Prévia</g)).toHaveLength(2);
  });

  it('shows each tool as a compact app tile: icon, name and code, without long texts', () => {
    const html = render();
    expect(html).toContain('data-icon="auditLog"');
    expect(html).toContain('data-icon="ledger"');
    expect(html).toContain('data-icon="reconcile"');
    expect(html).toContain('data-icon="accounts"');
    for (const m of MODULES) {
      expect(html).toContain(`>${m.title}</h2>`);
      if (m.status === 'available') expect(html).toContain(`>${m.shortTitle}</span>`);
      // The tile is an app icon (11/12/2026): no highlights, no input line and no "Abrir" button on it.
      for (const h of m.highlights) expect(html).not.toContain(h);
      expect(html).not.toContain(`>${m.description}<`);
    }
    expect(html).not.toContain('>Abrir<');
    expect(html).not.toContain('>Lê<');
    for (const m of MODULES) expect(m.description.length, m.id).toBeLessThanOrEqual(100);
  });

  it('gives each tool its accent from the descriptor (steel when absent), never by comparing ids', () => {
    const html = render();
    expect(html).toContain('data-accent="steel"');
    expect(html).toContain('data-accent="teal"');
    expect(html).toContain('data-accent="ochre"');
    const plain = render({
      modules: MODULES.map((m) => {
        const copy = { ...m };
        delete copy.accent;
        return copy;
      }),
    });
    expect(plain.match(/data-accent="steel"/g)).toHaveLength(MODULES.length);
  });

  it('links each tool to its section of the manual, from a small named button', () => {
    const html = render();
    expect(html.match(/aria-label="Manual desta análise"/g)).toHaveLength(MODULES.length);
    expect(html).toMatch(/href="\/AuditAnalyzer\/ajuda\.html#cfgr700"/);
    expect(html).toMatch(/href="\/AuditAnalyzer\/ajuda\.html#ct2"/);
    expect(html).toMatch(/href="\/AuditAnalyzer\/ajuda\.html#reconciliation"/);
    expect(html).toMatch(/href="\/AuditAnalyzer\/ajuda\.html#chartOfAccounts"/);
  });

  it('marks the tool used last, and the open analysis instead when there is one', () => {
    expect(render({ lastUsed: 'ct2Integrity' })).toContain('Última usada');
    const open = render({ lastUsed: 'cfgr700', open: { id: 'cfgr700', label: 'Análise aberta' } });
    expect(open).toContain('Análise aberta');
    expect(open).toMatch(/title="Voltar à análise — /);
    expect(open).not.toContain('Última usada');
  });

  it('shows a tool announced for later as coming soon, not openable and without a manual', () => {
    const soon: ComingSoonModule = { status: 'comingSoon', id: 'ct2Integrity', title: 'Outra análise', description: 'Em preparo.', input: 'Arquivo .xlsx', icon: 'ledger', highlights: ['Em preparo'], helpAnchor: null };
    const html = render({ modules: [cfgr700Module, soon] });
    expect(html).toMatch(/<button[^>]*aria-label="Outra análise"[^>]*disabled=""/);
    expect(html).toContain('Em breve');
    expect(html.match(/<a /g)).toHaveLength(1);
  });
});
