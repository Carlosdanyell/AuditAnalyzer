/**
 * A date field in dd/mm/aaaa whatever the language of the browser (21/12/2026; the native field follows the browser, and
 * an English Chrome showed 09/01/2026 beside Brazilian dates). The slashes come by themselves; the calendar button opens
 * the browser's calendar. While a date is typed it is a draft: only a complete date inside the range the app reads, or
 * the emptied field, is handed over. When the filter changes from outside (a chip removed, "Limpar"), the field follows it.
 */
import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { INVALID_TIME, parseDate } from '../shared/dates';
import { dayToInput, formatDay, inputToDay } from '../shared/format';
import { Icon } from './Icon';
import { cx } from './cx';
import ui from './ui.module.css';
import styles from './DateInput.module.css';

/** What a change of the field hands over: a day, null when the field was emptied, undefined while it is incomplete. */
export function dateDraftCommit(text: string): number | null | undefined {
  if (text === '') return null;
  const day = parseDate(text);
  return day === INVALID_TIME ? undefined : day;
}

/**
 * The typed text as dd/mm/aaaa: digits only, with the slashes in place; a slash typed after one digit completes it
 * ("1/" is "01/"), and a pasted aaaa-mm-dd is turned round.
 */
export function maskDate(text: string): string {
  const iso = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(text);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const padded = text.replace(/^(\d)\//, '0$1/').replace(/^(\d{2}\/)(\d)\//, '$10$2/');
  const digits = padded.replace(/\D/g, '').slice(0, 8);
  const parts = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter((p) => p !== '');
  // The slash just typed stays, so the next digit follows it.
  const open = /\/\s*$/.test(padded) && (digits.length === 2 || digits.length === 4);
  return parts.join('/') + (open ? '/' : '');
}

const textOf = (day: number | null | undefined) => (day === null || day === undefined ? '' : formatDay(day));

export function DateInput({
  value,
  onCommit,
  className,
  ...rest
}: {
  value: number | null | undefined;
  /** Called with a complete date in range, or null when the field is emptied. */
  onCommit: (day: number | null) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'defaultValue'>) {
  const [text, setText] = useState(() => textOf(value));
  const calendar = useRef<HTMLInputElement>(null);
  // The filter changed from outside: show it, unless the field already says the same (a draft of the same day).
  useEffect(() => {
    setText((current) => {
      const committed = dateDraftCommit(current);
      const external = value ?? null;
      return committed === external ? current : textOf(value);
    });
  }, [value]);
  const day = dateDraftCommit(text);
  const change = (next: string) => {
    setText(next);
    const committed = dateDraftCommit(next);
    if (committed !== undefined) onCommit(committed);
  };
  return (
    <span className={styles.box}>
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="dd/mm/aaaa"
        maxLength={10}
        className={cx(ui.input, styles.input, className)}
        value={text}
        aria-invalid={day === undefined || undefined}
        onChange={(e) => change(maskDate(e.target.value))}
        onBlur={(e) => {
          // Leaving the field with an incomplete date puts back the date of the filter.
          if (day === undefined) setText(textOf(value));
          rest.onBlur?.(e);
        }}
      />
      {/* A shortcut for the mouse: with the keyboard the date is typed. */}
      <button type="button" className={styles.open} tabIndex={-1} aria-hidden="true" title="Abrir o calendário" disabled={rest.disabled} onClick={() => calendar.current?.showPicker()}>
        <Icon name="calendar" size={15} />
      </button>
      <input
        ref={calendar}
        type="date"
        className={styles.calendar}
        tabIndex={-1}
        aria-hidden="true"
        value={typeof day === 'number' ? dayToInput(day) : ''}
        onChange={(e) => {
          const chosen = inputToDay(e.target.value);
          change(chosen === null ? '' : formatDay(chosen));
        }}
      />
    </span>
  );
}

/** A range from its two ends; undefined when neither is given. */
export function dayRange(from: number | null | undefined, to: number | null | undefined): { from?: number; to?: number } | undefined {
  const f = from ?? null;
  const t = to ?? null;
  if (f === null && t === null) return undefined;
  return { ...(f !== null && { from: f }), ...(t !== null && { to: t }) };
}
