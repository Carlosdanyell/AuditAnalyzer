/**
 * Parts of the detail of a row in the side panel (DetailPane), shared by the tools (30/11/2026): the same reading order
 * everywhere — a header with the identification and badges that sum the row up, then blocks of facts side by side
 * (two columns on a wide panel, one on a narrow one), then the wide blocks (lists and tables). Labels on the left in
 * muted text, values on the right; codes and numbers in Geist Mono; tones only for what calls for attention.
 */
import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { cx } from './cx';
import ui from './ui.module.css';
import styles from './DetailParts.module.css';

export type DetailTone = 'ok' | 'warn' | 'error' | 'info' | 'neutral';

const TONE: Record<DetailTone, string | undefined> = { ok: ui.ok, warn: ui.warn, error: ui.error, info: ui.info, neutral: ui.neutral };

/** The top of the panel: a kicker (code or key), the title that names the dialog, an optional line and the badges. */
export function DetailHeader({
  titleId,
  title,
  kicker,
  note,
  badges,
  children,
}: {
  titleId: string;
  title: ReactNode;
  /** Above the title, in Geist Mono (the code of an account, the date and batch of a document). */
  kicker?: ReactNode;
  /** Under the title (a complement). */
  note?: ReactNode;
  badges: readonly { label: string; tone: DetailTone }[];
  /** Under the badges (the structure of an account). */
  children?: ReactNode;
}) {
  return (
    <header className={styles.head}>
      {kicker !== undefined && <p className={styles.kicker}>{kicker}</p>}
      <h2 id={titleId} className={styles.title}>
        {title}
      </h2>
      {note && <p className={ui.muted}>{note}</p>}
      {badges.length > 0 && (
        <ul className={styles.badges} aria-label="Resumo">
          {badges.map((b) => (
            <li key={b.label} className={cx(ui.pill, TONE[b.tone])}>
              {b.label}
            </li>
          ))}
        </ul>
      )}
      {children}
    </header>
  );
}

/** The blocks of the panel: two columns on a wide panel; a wide block takes the whole line. */
export function DetailGrid({ children }: { children: ReactNode }) {
  return <div className={styles.grid}>{children}</div>;
}

export function DetailBlock({
  title,
  icon,
  wide = false,
  aside,
  children,
}: {
  title: string;
  icon: IconName;
  wide?: boolean;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={cx(styles.block, wide && styles.wide)} aria-label={title}>
      <div className={styles.blockHead}>
        <h3 className={styles.blockTitle}>
          <Icon name={icon} size={15} />
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Label and value pairs of a block. */
export function FactList({ children }: { children: ReactNode }) {
  return <dl className={styles.facts}>{children}</dl>;
}

export function Fact({ label, children, mono = false, tone }: { label: string; children: ReactNode; mono?: boolean; tone?: 'error' | 'ok' }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd className={cx(mono && styles.mono, tone === 'error' && styles.toneError, tone === 'ok' && styles.toneOk)}>{children}</dd>
    </div>
  );
}

/** Findings or validations of the row: the code as a pill, what it is, the detail and where. */
export interface DetailIssue {
  key: string;
  code: string;
  tone: 'error' | 'warn' | 'neutral';
  title: string;
  text: string;
  where?: string;
  /** Goes to where it is (a line of the document). */
  onWhere?: () => void;
}

export function IssueList({ items, empty }: { items: readonly DetailIssue[]; empty: string }) {
  if (items.length === 0) return <p className={ui.muted}>{empty}</p>;
  return (
    <ul className={styles.issues}>
      {items.map((i) => (
        <li key={i.key} data-tone={i.tone}>
          <span className={cx(ui.pill, TONE[i.tone])}>{i.code}</span>
          <span className={styles.issueText}>
            <strong>{i.title}</strong>
            <span>{i.text}</span>
          </span>
          {i.where &&
            (i.onWhere ? (
              <button type="button" className={cx(ui.link, styles.issueWhere)} onClick={i.onWhere}>
                {i.where}
              </button>
            ) : (
              <span className={styles.issueWhere}>{i.where}</span>
            ))}
        </li>
      ))}
    </ul>
  );
}

/** Small counters of a block (accounts below, lines by origin). */
export function Counters({ items }: { items: readonly { label: string; value: string }[] }) {
  return (
    <dl className={styles.counters}>
      {items.map((c) => (
        <div key={c.label}>
          <dt>{c.label}</dt>
          <dd>{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}
