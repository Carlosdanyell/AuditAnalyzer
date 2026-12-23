/**
 * The files of the reconciliation on the desk (docs/REGRAS_CONCILIADOR.md, section 9; 23/12/2026): one chip per file
 * with the report recognized and whether its reading closed, and the actions of the user's cycle — correct the entry in
 * the source system, export the ledger again and replace the file (or add or remove one) — which run a new analysis of
 * the list, without going back to the start. The chip opens the Arquivos view with every check.
 */
import { useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import type { ReconciliationFileCard, ReconciliationReconciliation } from '../../../shared/modules/reconciliation';
import styles from './ConcScreens.module.css';

/** The state of a file in one word: its checks passed, one failed, or the analysis does not read it. */
export function fileState(card: ReconciliationFileCard | undefined): { label: string; tone: 'ok' | 'error' | 'warn' } {
  if (!card) return { label: 'Não lido', tone: 'warn' };
  if (card.kind === 'other') return { label: 'Fora da análise', tone: 'warn' };
  return card.checks.some((c) => !c.passed && c.severity === 'error') ? { label: 'Falha', tone: 'error' } : card.checks.some((c) => !c.passed) ? { label: 'Alerta', tone: 'warn' } : { label: 'OK', tone: 'ok' };
}

const reportOf = (card: ReconciliationFileCard | undefined) => (card ? (card.kind === 'other' ? (card.report ?? 'não reconhecido') : card.report) : '');

export function ConcFiles({
  data,
  files,
  onReplace,
  onOpenReading,
  actions,
}: {
  data: ReconciliationReconciliation;
  files: readonly File[];
  onReplace: (next: File[]) => void;
  onOpenReading: () => void;
  /** At the end of the bar (the export, on the desk). */
  actions?: ReactNode;
}) {
  const add = useRef<HTMLInputElement>(null);
  const replace = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<number | null>(null);
  const pick = (input: HTMLInputElement | null) => (input ? [...(input.files ?? [])] : []);

  return (
    <div className={styles.filesBar} role="group" aria-label="Arquivos da conciliação">
      <ul className={styles.fileChips}>
        {files.map((file, i) => {
          const card = data.files.find((f) => f.fileIndex === i);
          const state = fileState(card);
          return (
            <li key={`${file.name}|${i}`} className={styles.fileChip}>
              <button type="button" className={styles.fileChipMain} title={`${file.name}: ver a leitura`} onClick={onOpenReading}>
                <span className={styles.fileReport}>{reportOf(card)}</span>
                <span className={styles.fileName}>{file.name}</span>
                <span className={styles.fileState} data-tone={state.tone}>
                  {state.label}
                </span>
              </button>
              <button
                type="button"
                className={styles.fileAction}
                aria-label={`Substituir ${file.name}`}
                title="Substituir por outro arquivo e reprocessar"
                onClick={() => {
                  setTarget(i);
                  replace.current?.click();
                }}
              >
                <Icon name="refresh" size={14} />
              </button>
              {files.length > 1 && (
                <button type="button" className={styles.fileAction} aria-label={`Remover ${file.name}`} title="Remover da conciliação e reprocessar" onClick={() => onReplace(files.filter((_, k) => k !== i))}>
                  <Icon name="x" size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} onClick={() => add.current?.click()}>
        <Icon name="plus" size={15} />
        Adicionar arquivo
      </button>
      <input
        ref={add}
        type="file"
        multiple
        hidden
        aria-label="Adicionar arquivos à conciliação"
        onChange={(e) => {
          const added = pick(e.currentTarget);
          e.currentTarget.value = '';
          if (added.length > 0) onReplace([...files, ...added]);
        }}
      />
      <input
        ref={replace}
        type="file"
        hidden
        aria-label="Arquivo que substitui o escolhido"
        onChange={(e) => {
          const [next] = pick(e.currentTarget);
          e.currentTarget.value = '';
          if (next && target !== null) onReplace(files.map((f, k) => (k === target ? next : f)));
          setTarget(null);
        }}
      />
      {actions && <div className={styles.filesActions}>{actions}</div>}
    </div>
  );
}
