/**
 * A date field of a filter (30/11/2026). The browser's date field reports its value at every key once day, month and
 * year are filled, so while the year is typed digit by digit it reports "0002-03-15", "0020-03-15", "0202-03-15"... A
 * field bound straight to the filter turned those years into "no date" (outside the range the app reads) and erased
 * what was being typed, or snapped back to the previous date. This field keeps what is typed as a draft and hands over
 * only a complete date inside the range, or the empty field; when the filter changes from outside (a chip removed,
 * "Limpar"), the field follows it.
 */
import { useEffect, useState, type InputHTMLAttributes } from 'react';
import { dayToInput, inputToDay } from '../shared/format';

/** What a change of the field hands over: a day, null when the field was emptied, undefined while it is incomplete. */
export function dateDraftCommit(text: string): number | null | undefined {
  if (text === '') return null;
  return inputToDay(text) ?? undefined;
}

const textOf = (day: number | null | undefined) => (day === null || day === undefined ? '' : dayToInput(day));

export function DateInput({
  value,
  onCommit,
  ...rest
}: {
  value: number | null | undefined;
  /** Called with a complete date in range, or null when the field is emptied. */
  onCommit: (day: number | null) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'defaultValue'>) {
  const [text, setText] = useState(() => textOf(value));
  // The filter changed from outside: show it, unless the field already says the same (a draft of the same day).
  useEffect(() => {
    setText((current) => {
      const committed = dateDraftCommit(current);
      const external = value ?? null;
      return committed === external ? current : textOf(value);
    });
  }, [value]);
  const draft = text !== '' && dateDraftCommit(text) === undefined;
  return (
    <input
      {...rest}
      type="date"
      value={text}
      aria-invalid={draft || undefined}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        const day = dateDraftCommit(next);
        if (day !== undefined) onCommit(day);
      }}
      onBlur={(e) => {
        // Leaving the field with a date outside the range puts back the date of the filter.
        if (dateDraftCommit(text) === undefined) setText(textOf(value));
        rest.onBlur?.(e);
      }}
    />
  );
}

/** A range from its two ends; undefined when neither is given. */
export function dayRange(from: number | null | undefined, to: number | null | undefined): { from?: number; to?: number } | undefined {
  const f = from ?? null;
  const t = to ?? null;
  if (f === null && t === null) return undefined;
  return { ...(f !== null && { from: f }), ...(t !== null && { to: t }) };
}
