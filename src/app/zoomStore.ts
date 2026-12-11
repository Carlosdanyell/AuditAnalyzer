/**
 * Zoom of the interface (30/11/2026): on a small screen the elements are large, and the browser zoom (Ctrl −) is the
 * only way out; the app offers its own, in the status bar, saved with the theme in the IndexedDB store `config`
 * (CLAUDE.md, restriction 4: a screen preference, never data). Applied as CSS `zoom` on the root; the sizes tied to
 * the window (`vh`, `vw`) are divided by `--ui-zoom` in the style sheets, so the page still fills the window. Any
 * IndexedDB failure keeps 100%.
 *
 * Base of 11/12/2026: on a computer screen (at least BASE_MIN_WIDTH wide) 100% is the former 80% — the size the
 * interface was used at —, so every level is multiplied by BASE_SCALE there; a phone keeps the size of the style sheets
 * (touch targets). The level saved before (key `uiZoom`, in the former scale) is carried to the same size on the screen
 * under the key `uiZoomLevel`.
 */
import { STORE_CONFIG, openDatabase, requestToPromise, transactionDone } from './db';

export const ZOOM_KEY = 'uiZoomLevel';
/** The key of the level saved before the base of 11/12/2026, in the former scale. */
export const LEGACY_ZOOM_KEY = 'uiZoom';

/** The levels offered, in percent of the normal size. */
export const ZOOM_LEVELS = [70, 75, 80, 90, 100, 110, 125, 150] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];
export const DEFAULT_ZOOM: ZoomLevel = 100;

/** 100% on a computer screen = the former 80%. */
export const BASE_SCALE = 0.8;
/** Width (CSS pixels of the window) from which the base applies. */
export const BASE_MIN_WIDTH = 768;

/** The stored value, validated: anything but a level offered is 100%. */
export const readZoom = (stored: unknown): ZoomLevel => (ZOOM_LEVELS as readonly unknown[]).includes(stored) ? (stored as ZoomLevel) : DEFAULT_ZOOM;

/** The next level up (+1) or down (−1); the ends stay. */
export function stepZoom(level: ZoomLevel, direction: 1 | -1): ZoomLevel {
  const at = ZOOM_LEVELS.indexOf(level);
  return ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, Math.max(0, at + direction))]!;
}

/** The base of a window width: BASE_SCALE on a computer screen, 1 on a phone. */
export const baseScale = (width: number): number => (width >= BASE_MIN_WIDTH ? BASE_SCALE : 1);

/** The CSS zoom of a level over a base. */
export const scaleOf = (level: ZoomLevel, base: number): number => (level / 100) * base;

/**
 * A level saved in the former scale (before the base), carried to the level with the same size on a computer screen:
 * the nearest to old ÷ BASE_SCALE (on a tie, the smaller). Null when the value is not a former level.
 */
export function migrateLegacyZoom(stored: unknown): ZoomLevel | null {
  const legacy = [70, 75, 80, 90, 100, 110, 125];
  if (typeof stored !== 'number' || !legacy.includes(stored)) return null;
  const target = stored / BASE_SCALE;
  let best: ZoomLevel = ZOOM_LEVELS[0];
  for (const z of ZOOM_LEVELS) if (Math.abs(z - target) < Math.abs(best - target)) best = z;
  return best;
}

let level: ZoomLevel = DEFAULT_ZOOM;
let watching = false;

const windowBase = () => (typeof window === 'undefined' ? 1 : baseScale(window.innerWidth));

export function applyZoom(next: ZoomLevel): void {
  level = next;
  const scale = scaleOf(next, windowBase());
  const root = document.documentElement;
  root.style.zoom = scale === 1 ? '' : String(Math.round(scale * 1000) / 1000);
  root.style.setProperty('--ui-zoom', String(Math.round(scale * 1000) / 1000));
  // The base follows the width of the window (a window narrowed to a phone width, a phone turned).
  if (!watching && typeof window !== 'undefined' && window.matchMedia) {
    watching = true;
    window.matchMedia(`(min-width: ${BASE_MIN_WIDTH}px)`).addEventListener('change', () => applyZoom(level));
  }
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
    const store = db.transaction(STORE_CONFIG, 'readonly').objectStore(STORE_CONFIG);
    const [stored, legacy] = await Promise.all([requestToPromise(store.get(ZOOM_KEY)), requestToPromise(store.get(LEGACY_ZOOM_KEY))]);
    db.close();
    if (stored === undefined && legacy !== undefined) {
      // Saved before the base: the same size on the screen, under the new key; the former key goes.
      const carried = migrateLegacyZoom(legacy) ?? DEFAULT_ZOOM;
      await saveZoom(carried, true);
      return carried;
    }
    return readZoom(stored);
  } catch {
    return DEFAULT_ZOOM;
  }
}

export async function saveZoom(next: ZoomLevel, dropLegacy = false): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_CONFIG, 'readwrite');
    tx.objectStore(STORE_CONFIG).put(next, ZOOM_KEY);
    if (dropLegacy) tx.objectStore(STORE_CONFIG).delete(LEGACY_ZOOM_KEY);
    await transactionDone(tx);
    db.close();
  } catch {
    // The zoom still applies to this session.
  }
}
