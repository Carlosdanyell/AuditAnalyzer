/**
 * The holidays of the platform (docs/MODULOS.md, section 1), which are not business days in any analysis: add and remove,
 * saved at once. On the Geral tab of the Configuração and beside the period shortcuts of the audit log.
 */
import { useState } from 'react';
import { DateInput } from '../../components/DateInput';
import { Icon } from '../../components/Icon';
import { cx } from '../../components/cx';
import ui from '../../components/ui.module.css';
import { parseDate } from '../../shared/dates';
import { formatDay } from '../../shared/format';
import { BUTTON } from './configParts';
import styles from './ConfigView.module.css';

export function HolidaysEditor({ holidays, onChange }: { holidays: readonly string[]; onChange: (holidays: string[]) => Promise<boolean> }) {
  const [day, setDay] = useState<number | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  async function save(next: string[], done: string) {
    const saved = await onChange(next);
    setStatus({ ok: saved, text: saved ? done : 'Não foi possível salvar neste computador; vale apenas nesta sessão.' });
  }
  const repeated = day !== null && holidays.includes(formatDay(day));
  return (
    <div className={styles.holidays}>
      <form
        className={styles.actions}
        onSubmit={(e) => {
          e.preventDefault();
          if (day === null || repeated) return;
          void save(
            [...holidays, formatDay(day)].sort((a, b) => parseDate(a) - parseDate(b)),
            `Feriado ${formatDay(day)} salvo neste computador.`,
          );
          setDay(null);
        }}
      >
        <DateInput value={day} onCommit={setDay} aria-label="Data do feriado" />
        <button type="submit" className={BUTTON} disabled={day === null || repeated}>
          Adicionar feriado
        </button>
        {repeated && <span className={ui.muted}>Este feriado já está na lista.</span>}
      </form>
      {holidays.length === 0 ? (
        <p className={ui.muted}>Nenhum feriado cadastrado: só sábado e domingo contam como dias não úteis.</p>
      ) : (
        <ul className={styles.holidayList} aria-label="Feriados cadastrados">
          {holidays.map((h) => (
            <li key={h}>
              {h}
              <button
                type="button"
                className={cx(ui.btn, ui.ghost, styles.holidayRemove)}
                aria-label={`Remover o feriado ${h}`}
                title="Remover"
                onClick={() => void save(holidays.filter((x) => x !== h), `Feriado ${h} removido.`)}
              >
                <Icon name="x" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {status && (
        <p className={cx(ui.alert, status.ok ? ui.info : ui.error)} role="status">
          <Icon name={status.ok ? 'check' : 'xCircle'} size={16} />
          <span>{status.text}</span>
        </p>
      )}
    </div>
  );
}
