/**
 * A long explanation collapsed behind "Saiba mais" (26/11/2026 on the Visão geral of the CT2; shared since 11/12/2026):
 * the screen shows the data first and the reader opens the explanation when wanted. A native <details>, so the keyboard
 * and the screen reader open it without script.
 */
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { cx } from './cx';
import styles from './More.module.css';

export function More({ children, label = 'Saiba mais', className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <details className={cx(styles.more, className)}>
      <summary>
        <Icon name="info" size={14} />
        {label}
      </summary>
      <div className={styles.text}>{children}</div>
    </details>
  );
}
