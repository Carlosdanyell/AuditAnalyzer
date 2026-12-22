/**
 * Geral tab of the Configuração (21/12/2026): what is not of one analysis — the holidays, used by every tool that needs
 * business days, and the backup of everything kept on this computer.
 */
import { Icon } from '../../components/Icon';
import { cx } from '../../components/cx';
import ui from '../../components/ui.module.css';
import { BackupCard } from './BackupCard';
import { HolidaysEditor } from './HolidaysEditor';
import type { ComponentProps } from 'react';
import styles from './ConfigView.module.css';

interface Props {
  /** Name of the open tool when it has no configuration of its own. */
  withoutConfig: string | null;
  holidays: readonly string[];
  onHolidays: (holidays: string[]) => Promise<boolean>;
  backup: ComponentProps<typeof BackupCard>;
  onClose: () => void;
}

export function GeneralConfigView({ withoutConfig, holidays, onHolidays, backup, onClose }: Props) {
  return (
    <div className={styles.view}>
      {withoutConfig && (
        <p className={cx(ui.alert, ui.info)} role="note">
          <Icon name="info" />
          <span>
            <strong>{withoutConfig} não tem configuração:</strong> funciona com as regras da versão, sem nada a ajustar. As outras abas são das demais ferramentas.
          </span>
        </p>
      )}
      <section className={cx(ui.card, styles.card)} aria-labelledby="holidays-title">
        <div className={styles.head}>
          <span className={ui.cardIcon}>
            <Icon name="calendar" />
          </span>
          <div className={styles.headText}>
            <h2 id="holidays-title">Feriados</h2>
            <p className={styles.muted}>
              Não contam como dias úteis. Valem para todas as análises: nas sinalizações do Log de auditoria e no teste de dia não útil da CT2.
            </p>
          </div>
          <button type="button" className={cx(ui.btn, ui.ghost, ui.sm, styles.back)} onClick={onClose}>
            <Icon name="arrowRight" size={15} className={styles.backIcon} />
            Voltar
          </button>
        </div>
        <HolidaysEditor holidays={holidays} onChange={onHolidays} />
      </section>
      <BackupCard {...backup} />
    </div>
  );
}
