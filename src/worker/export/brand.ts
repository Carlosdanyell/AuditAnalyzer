import type { Language } from './labels';
import { BRAND_LOGO } from './brandLogo';
import type { SheetImage, WorkbookFooter } from './xlsxWriter';

/**
 * Identity of the tool in the exported workbooks (decision of 22/12/2026): the logo in the first row of the summary tab
 * only, and the tool, its version and the page in the print footer of every tab. The data tabs never take the logo.
 */

/** Right edge of the logo: in the first screen (1920 px) also when the summary is wider than it. */
const MAX_RIGHT_PX = 1400;
/** Pixels of a column of `width` characters (Aptos 11, as Excel measures it by default). */
const columnPx = (width: number) => Math.round(width * 7 + 5);

let logoBytes: Uint8Array | null = null;
const logoPng = () => (logoBytes ??= Uint8Array.from(atob(BRAND_LOGO.base64), (c) => c.charCodeAt(0)));

/** The logo at the right of row 1 (30 pt high) of a summary with these column widths; the title stays at the left. */
export function brandLogo(widths: readonly number[]): SheetImage {
  const total = widths.reduce((sum, w) => sum + columnPx(w), 0);
  let left = Math.max(0, Math.min(total, MAX_RIGHT_PX) - BRAND_LOGO.width);
  let col = 0;
  while (col < widths.length - 1 && left >= columnPx(widths[col]!)) left -= columnPx(widths[col++]!);
  return { png: logoPng(), description: BRAND_LOGO.description, col, row: 0, offsetX: left, offsetY: 6, width: BRAND_LOGO.width, height: BRAND_LOGO.height };
}

/** Print footer: "AuditAnalyzer 2.12.0 (commit abc1234) · Integridade da CT2" and "Página 1 de 9". */
export function brandFooter(tool: string, appVersion: string, language: Language = 'pt'): WorkbookFooter {
  return { left: `AuditAnalyzer ${appVersion} · ${tool}`, page: language === 'pt' ? ['Página', 'de'] : ['Page', 'of'] };
}
