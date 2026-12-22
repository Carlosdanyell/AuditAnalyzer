/**
 * The Back and Forward buttons of the browser over the screens of the app (21/12/2026). The app has one address; each
 * screen visited is an entry of the history that carries only the names of the screen, of the view and of the tool.
 */
import { useEffect, useRef } from 'react';
import type { ModuleId } from '../shared/modules';
import type { View } from '../modules/types';

export interface Place {
  screen: 'home' | 'tool' | 'config';
  /** Null while the tool has no analysis on screen. */
  view: View | null;
  tool: ModuleId;
}

const MARK = 'auditAnalyzer';

const same = (a: Place, b: Place) => a.screen === b.screen && (a.screen !== 'tool' || (a.view === b.view && a.tool === b.tool));

/** An analysis that starts or ends changes the entry of its tool; only a move of the user adds one. */
export const replaces = (from: Place, to: Place) => from.screen === 'tool' && to.screen === 'tool' && from.tool === to.tool && (from.view === null) !== (to.view === null);

/** `onVisit` shows a place of the history; it answers whether it did (false: the user chose to stay). */
export function useHistory(place: Place, onVisit: (place: Place) => Promise<boolean>) {
  const shown = useRef<Place | null>(null);
  const visit = useRef(onVisit);
  const latest = useRef(place);
  useEffect(() => {
    visit.current = onVisit;
    latest.current = place;
  });

  useEffect(() => {
    const before = shown.current;
    if (before && same(before, place)) return;
    shown.current = place;
    if (before === null || replaces(before, place)) window.history.replaceState({ [MARK]: place }, '');
    else window.history.pushState({ [MARK]: place }, '');
    // The parts of the place, not the object made at each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.screen, place.view, place.tool]);

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const state = (e.state ?? {}) as Record<string, unknown>;
      const target = state[MARK] as Place | undefined;
      if (!target) return;
      const from = latest.current;
      // The history is already there: the change of screen that follows does not add an entry.
      shown.current = target;
      void visit.current(target).then((went) => {
        if (went) return;
        shown.current = from;
        window.history.pushState({ [MARK]: from }, '');
      });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
}
