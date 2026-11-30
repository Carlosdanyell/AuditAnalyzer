/**
 * Zoom of the interface (30/11/2026): on a small screen the elements are large, and the browser zoom (Ctrl −) is the
 * only way out; the app offers its own, in the status bar, saved with the theme in the IndexedDB store `config`
 * (CLAUDE.md, restriction 4: a screen preference, never data). Applied as CSS `zoom` on the root; the heights tied to
 * the window (`vh`) are divided by `--ui-zoom` in the style sheets, so the page still fills the window. Any IndexedDB
 * failure keeps 100%.
 */
import { STORE_CONFIG, openDatabase, requestToPromise, transactionDone } from './db';

export const ZOOM_KEY = 'uiZoom';

/** The levels offered, in percent of the normal size. */
export const ZOOM_LEVELS = [70, 75, 80, 90, 100, 110, 125] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];
export const DEFAULT_ZOOM: ZoomLevel = 100;

/** The stored value, validated: anything but a level offered is 100%. */
export const readZoom = (stored: unknown): ZoomLevel => (ZOOM_LEVELS as readonly unknown[]).includes(stored) ? (stored as ZoomLevel) : DEFAULT_ZOOM;

/** The next level up (+1) or down (−1); the ends stay. */
export function stepZoom(level: ZoomLevel, direction: 1 | -1): ZoomLevel {
  const at = ZOOM_LEVELS.indexOf(level);
  return ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, Math.max(0, at + direction))]!;
}

export function applyZoom(level: ZoomLevel): void {
  const root = document.documentElement;
  root.style.zoom = level === DEFAULT_ZOOM ? '' : String(level / 100);
  root.style.setProperty('--ui-zoom', String(level / 100));
}

/** The zoom on the page, to turn pointer distances (screen pixels) into CSS pixels. */
export function currentZoom(): number {
  if (typeof document === 'undefined') return 1;
  const z = Number.parseFloat(document.documentElement.style.zoom);
  return Number.isFinite(z) && z > 0 ? z : 1;
}

export async function loadZoom(): Promise<ZoomLevel> {
  try {
    const db = await openDatabase();
    const stored = await requestToPromise(db.transaction(STORE_CONFIG, 'readonly').objectStore(STORE_CONFIG).get(ZOOM_KEY));
    db.close();
    return readZoom(stored);
  } catch {
    return DEFAULT_ZOOM;
  }
}

export async function saveZoom(level: ZoomLevel): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_CONFIG, 'readwrite');
    tx.objectStore(STORE_CONFIG).put(level, ZOOM_KEY);
    await transactionDone(tx);
    db.close();
  } catch {
    // The zoom still applies to this session.
  }
}
