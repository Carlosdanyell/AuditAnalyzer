/**
 * Texts typed and not saved yet (justifications), kept in memory while the page is open (21/12/2026): changing the view,
 * the row or the analysis does not lose them. Never written to disk; "Encerrar sessão" clears them.
 */
export interface Draft {
  text: string;
  /** Who answers for it (audit log) or the situation of the workpaper (Conciliador). */
  extra: string;
}

const drafts = new Map<string, Draft>();

export const getDraft = (key: string): Draft | null => drafts.get(key) ?? null;

/** Keeps the draft, or forgets it when it says the same as what is saved. */
export function setDraft(key: string, draft: Draft, saved: Draft): void {
  if (draft.text === saved.text && draft.extra === saved.extra) drafts.delete(key);
  else drafts.set(key, draft);
}

export const dropDraft = (key: string): void => void drafts.delete(key);
export const clearDrafts = (): void => drafts.clear();
export const draftCount = (): number => drafts.size;
