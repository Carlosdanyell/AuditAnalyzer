/**
 * The justification of an account of the Conciliador (docs/REGRAS_CONCILIADOR.md, 7.6 and section 9), at the bottom of the
 * detail of the account (21/12/2026), so the difference and the bridge stay in sight while it is written: the user's free
 * text and, when the profile has `workpaperStatuses`, the situation of the user's workpaper, chosen from that list. The
 * module never chooses the user's situation. Saved on this computer (src/app/reconciliationJustificationStore.ts); what is
 * typed and not saved is kept as a draft while the page is open (src/app/drafts.ts).
 */
import { useEffect, useId, useState } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import type { ReconciliationAccountRow, ReconciliationSummary } from '../../../shared/modules/reconciliation';
import { dropDraft, getDraft, setDraft } from '../../drafts';
import { reconciliationJustificationKey, type ReconciliationJustification } from '../../reconciliationJustificationStore';
import styles from './ConcScreens.module.css';

const draftKeyOf = (period: string, account: string) => `conc|${reconciliationJustificationKey(period, account)}`;

/** What the table of accounts says about the justification of an account. */
export type JustificationState = 'none' | 'draft' | 'saved';

export function justificationState(summary: ReconciliationSummary, account: string, justifications: ReadonlyMap<string, ReconciliationJustification>): JustificationState {
  if (getDraft(draftKeyOf(summary.period, account))) return 'draft';
  const saved = justifications.get(reconciliationJustificationKey(summary.period, account));
  return saved && (saved.text.trim() !== '' || saved.status !== null) ? 'saved' : 'none';
}

export interface ConcJustificationProps {
  row: Pick<ReconciliationAccountRow, 'account'>;
  period: string;
  statuses: readonly string[];
  saved: ReconciliationJustification | null;
  /** False when the browser could not read the saved ones (what is written now is still kept during the session). */
  loaded: boolean;
  onSave: (item: ReconciliationJustification) => Promise<boolean>;
}

export function ConcJustification({ row, period, statuses, saved, loaded, onSave }: ConcJustificationProps) {
  const id = useId();
  const key = draftKeyOf(period, row.account);
  const savedText = saved?.text ?? '';
  const savedStatus = saved?.status ?? '';
  const [draft] = useState(() => getDraft(key));
  const [text, setText] = useState(draft?.text ?? savedText);
  const [status, setStatus] = useState(draft?.extra ?? savedStatus);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  useEffect(() => setDraft(key, { text, extra: status }, { text: savedText, extra: savedStatus }), [key, text, status, savedText, savedStatus]);
  const changed = text !== savedText || status !== savedStatus;
  // A situation saved that the profile no longer lists is shown as it is, never replaced.
  const options = status !== '' && !statuses.includes(status) ? [...statuses, status] : statuses;
  const save = async () => {
    setState('saving');
    // Before the save, so the table of accounts redrawn by it no longer sees a draft.
    dropDraft(key);
    const ok = await onSave({ period, account: row.account, text, status: status === '' ? null : status, updatedAt: Date.now() });
    setState(ok ? 'saved' : 'failed');
  };
  return (
    <section className={styles.justify} aria-label={`Justificativa da conta ${row.account}`}>
      <div className={cx(ui.field, styles.justifyText)}>
        <label htmlFor={`${id}-text`}>Justificativa da conta {row.account}</label>
        <textarea
          id={`${id}-text`}
          className={ui.input}
          rows={3}
          value={text}
          placeholder="O motivo da diferença ou a conclusão sobre a conta"
          onChange={(e) => (setText(e.target.value), setState('idle'))}
        />
      </div>
      <div className={styles.justifyActions}>
        {statuses.length > 0 && (
          <label className={ui.field}>
            Situação no papel de trabalho
            <select className={ui.input} value={status} onChange={(e) => (setStatus(e.target.value), setState('idle'))}>
              <option value="">— não escolhida —</option>
              {options.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className={styles.justifyNote} role="status">
          {state === 'saved'
            ? 'Justificativa salva neste computador.'
            : state === 'failed'
              ? 'Não foi possível salvar neste navegador; vale nesta sessão.'
              : changed
                ? 'Alterações não salvas.'
                : loaded
                  ? 'Fica salva neste computador, por competência e conta, e vai para o Resumo da planilha.'
                  : 'Não foi possível ler as justificativas salvas neste navegador; as escritas agora valem nesta sessão.'}
        </span>
        <button type="button" className={cx(ui.btn, ui.primary, ui.sm)} disabled={!changed || state === 'saving'} onClick={() => void save()}>
          <Icon name="check" size={15} />
          Salvar justificativa
        </button>
      </div>
    </section>
  );
}
