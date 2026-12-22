/**
 * A question before something the user would lose (21/12/2026): discarding an analysis or an unsaved draft. A native
 * modal dialog, so the focus stays inside, the page behind is inert and Esc answers "no". The safe answer has the focus.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { cx } from './cx';
import ui from './ui.module.css';
import styles from './ConfirmDialog.module.css';

export interface Question {
  title: string;
  text: string;
  /** The button that goes on and loses what the text says. */
  confirm: string;
  /** The button that keeps everything (default: "Cancelar"). */
  cancel?: string;
}

export function ConfirmDialog({ question, onAnswer }: { question: Question; onAnswer: (yes: boolean) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const opener = document.activeElement;
    const dialog = box.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      dialog?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={box}
      className={styles.dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(e) => {
        e.preventDefault();
        onAnswer(false);
      }}
    >
      <h2 id={`${id}-title`} className={styles.title}>
        <Icon name="alert" size={19} />
        {question.title}
      </h2>
      <p id={`${id}-text`}>{question.text}</p>
      <div className={styles.actions}>
        <button type="button" className={cx(ui.btn, ui.secondary)} autoFocus onClick={() => onAnswer(false)}>
          {question.cancel ?? 'Cancelar'}
        </button>
        <button type="button" className={cx(ui.btn, ui.secondary, ui.danger)} onClick={() => onAnswer(true)}>
          {question.confirm}
        </button>
      </div>
    </dialog>
  );
}

/** `ask` resolves with the answer; `dialog` goes in the page. A new question answers "no" to the one on screen. */
export function useConfirm(): { ask: (question: Question) => Promise<boolean>; dialog: ReactNode } {
  const [open, setOpen] = useState<{ question: Question; answer: (yes: boolean) => void } | null>(null);
  const pending = useRef<((yes: boolean) => void) | null>(null);
  const ask = useCallback(
    (question: Question) =>
      new Promise<boolean>((resolve) => {
        pending.current?.(false);
        const answer = (yes: boolean) => {
          pending.current = null;
          setOpen(null);
          resolve(yes);
        };
        pending.current = answer;
        setOpen({ question, answer });
      }),
    [],
  );
  return { ask, dialog: open && <ConfirmDialog key={open.question.title} question={open.question} onAnswer={open.answer} /> };
}
