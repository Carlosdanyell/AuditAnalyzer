/**
 * The views of the open tool (docs/INTERFACE.md, item 0; flow revision of 21/12/2026): each module declares its own names,
 * order and landing, so nothing here depends on the id of a module (docs/MODULOS.md, section 1).
 */
import type { AvailableModule, ToolView, View } from '../modules/types';
import type { ModuleReconciliation } from '../shared/protocol';

export const offered = (m: AvailableModule, view: View): boolean => m.views.some((v) => v.id === view);

/** The declaration of a view; the reading when the module does not offer it. */
export const viewOf = (m: AvailableModule, view: View): ToolView => m.views.find((v) => v.id === view) ?? m.views[0]!;

/**
 * Where a finished analysis opens: the reading when a check failed or gave an alert (its title says so), the landing
 * otherwise. The notes of the reading (a chart of accounts not loaded, a column missing) do not hold the user there.
 */
export function landingView(m: AvailableModule, r: ModuleReconciliation | null): View {
  return r?.checks.some((c) => !c.passed) ? m.views[0]!.id : m.landing;
}
