import type { ModuleDescriptor } from '../modules/types';
import type { ModuleId } from '../shared/modules';
import { Icon } from './Icon';
import { cx } from './cx';
import styles from './ToolHome.module.css';

interface ToolHomeProps {
  modules: readonly ModuleDescriptor[];
  /** The tool used last (marked on its card). */
  lastUsed: ModuleId | null;
  /** The tool whose analysis is loaded, with a short description of it. */
  open: { id: ModuleId; label: string } | null;
  onOpen: (id: ModuleId) => void;
  /** Base URL of the app, for the links to the manual. */
  helpBase: string;
}

/**
 * Start of the platform (docs/MODULOS.md, section 4): one app tile per tool, with its glyph, its name, its
 * one-sentence description (two lines at most) and a foot with its short code and state. The whole tile opens the
 * workspace of its tool, and the small manual button in the corner stays above it.
 */
export function ToolHome({ modules, lastUsed, open, onOpen, helpBase }: ToolHomeProps) {
  return (
    <div className={styles.home}>
      <p className={styles.lead}>Escolha pela extração que você tem. Cada ferramenta confere a leitura e gera o papel de trabalho em Excel.</p>
      <ul className={styles.grid}>
        {modules.map((m) => {
          const soon = m.status === 'comingSoon';
          const isOpen = open?.id === m.id;
          const badge = soon ? 'Em breve' : m.preview !== null ? 'Prévia' : null;
          const state = isOpen ? open.label : lastUsed === m.id ? 'Última usada' : null;
          const hint = isOpen ? 'Voltar à análise' : undefined;
          return (
            <li key={m.id} className={cx(styles.card, isOpen && styles.open, soon && styles.soon)} data-accent={m.accent ?? 'steel'}>
              <button type="button" className={styles.hit} aria-label={m.title} title={hint} disabled={soon} onClick={() => onOpen(m.id)} />
              <span className={styles.tile} data-icon={m.icon}>
                <Icon name={m.icon} size={30} strokeWidth={1.6} />
              </span>
              <h2 className={styles.title}>{m.title}</h2>
              <p className={styles.description}>{m.description}</p>
              <span className={styles.foot}>
                <span className={styles.code} aria-hidden="true">
                  {m.status === 'available' ? m.shortTitle : 'Em preparo'}
                </span>
                {(badge || state) && (
                  <span className={styles.pills}>
                    {badge && <span className={cx(styles.pill, !soon && styles.pillPreview)}>{badge}</span>}
                    {state && <span className={cx(styles.pill, isOpen && styles.pillOpen)}>{state}</span>}
                  </span>
                )}
              </span>
              {m.helpAnchor !== null && (
                <a
                  className={styles.help}
                  href={`${helpBase}ajuda.html#${m.helpAnchor}`}
                  target="_blank"
                  rel="noopener"
                  aria-label="Manual desta análise"
                  title="Manual desta análise"
                >
                  <Icon name="help" size={15} />
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
