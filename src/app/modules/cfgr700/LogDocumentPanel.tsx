/**
 * Side panel of a document of the log (21/12/2026), on the common DetailParts: the situation, the values, the history —
 * who did what, when, in which lines, with the fields changed — the justification of its deletion or alteration, and the
 * lines. Opened by a row of any table of the Análise.
 */
import { useEffect, useState } from 'react';
import { DetailPane } from '../../../components/DetailPane';
import { Counters, DetailBlock, DetailGrid, DetailHeader, type DetailTone } from '../../../components/DetailParts';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import { count, formatCents, formatDateTime } from '../../../shared/format';
import type { LogDocumentDetail, LogDocumentEvent } from '../../../shared/modules/cfgr700';
import type { Justification, JustificationKind } from '../../../shared/protocol';
import { Editor } from '../../views/JustificationsView';
import type { WorkerClient } from '../../workerClient';
import styles from './LogDocumentPanel.module.css';

const ORIGIN: Record<LogDocumentDetail['origin'], string> = { manual: 'Manual', automatic: 'Automática', mixed: 'Mista' };
const OPERATION = { insert: 'Inclusão', update: 'Alteração', delete: 'Exclusão', restore: 'Recuperação' } as const;
const OPERATION_TONE = { insert: ui.neutral, update: ui.warn, delete: ui.error, restore: ui.info } as const;
const DISCARDED = { activation: 'Efetivação do tipo de saldo', stamp: 'Somente carimbo de usuário' } as const;
const LINE_TYPE = { accounting: 'Contábil', complement: 'Complemento', undefined: 'Indefinido' } as const;
const money = (cents: number | null) => (cents === null ? '' : formatCents(cents));

function badgesOf(d: LogDocumentDetail): { label: string; tone: DetailTone }[] {
  return [
    { label: `Origem: ${ORIGIN[d.origin]}`, tone: 'neutral' },
    ...(d.excluded === 'no' ? [] : [{ label: d.excluded === 'total' ? 'Excluído por inteiro' : 'Excluído em parte', tone: 'error' as const }]),
    d.unbalanced === 'yes'
      ? { label: 'Desbalanceado', tone: 'error' }
      : d.unbalanced === 'no'
        ? { label: 'Débito = crédito', tone: 'ok' }
        : { label: 'Balanceamento não avaliável', tone: 'neutral' },
    ...(d.base === 'partial' ? [{ label: 'Base parcial no log', tone: 'neutral' as const }] : []),
  ];
}

/** "linhas 001, 002 e mais 8" — the first lines of an event. */
export function eventLines(lines: readonly string[]): string {
  if (lines.length === 1) return `linha ${lines[0]}`;
  const shown = lines.slice(0, 6).join(', ');
  return lines.length > 6 ? `linhas ${shown} e mais ${lines.length - 6}` : `linhas ${shown}`;
}

function EventItem({ event: e, several }: { event: LogDocumentEvent; several: boolean }) {
  return (
    <li className={styles.event}>
      <span className={styles.when}>{e.time === null ? 'data ilegível' : formatDateTime(e.time)}</span>
      <div className={styles.what}>
        <p className={styles.eventHead}>
          <span className={cx(ui.pill, e.operation ? OPERATION_TONE[e.operation] : ui.neutral)}>{e.operation ? OPERATION[e.operation] : 'Operação não reconhecida'}</span>
          <strong>{e.user || '—'}</strong>
          <span className={ui.muted}>{eventLines(e.lines)}</span>
        </p>
        {(e.kind === 'activation' || e.kind === 'stamp') && <p className={ui.muted}>{DISCARDED[e.kind]} (não conta como alteração efetiva)</p>}
        {e.changes.length > 0 && (
          <dl className={styles.changes}>
            {e.changes.map((c, i) => (
              <div key={`${c.field}-${i}`}>
                <dt title={c.field}>{c.label}</dt>
                <dd>
                  <span className={ui.muted}>{c.before || '(vazio)'}</span>
                  <Icon name="arrowRight" size={13} />
                  <span className={ui.srOnly}> passou a </span>
                  {c.after || '(vazio)'}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {several && <p className={cx(ui.muted, styles.files)}>{e.files.join(', ')}</p>}
      </div>
    </li>
  );
}

export interface LogDocumentActions {
  justifications: ReadonlyMap<string, Justification>;
  onSave: (kind: JustificationKind, j: Justification) => Promise<void>;
}

/** The content of the panel, without effects (rendered by the tests as static markup). */
export function LogDocumentDetailView({ detail: d, titleId, several, justifications, onSave }: { detail: LogDocumentDetail; titleId: string; several: boolean } & LogDocumentActions) {
  const partOf = (shown: number, total: number, table: string) => shown < total && <p className={ui.muted}>{`Mostrados os ${shown} primeiros de ${total}; a tabela ${table} tem todos.`}</p>;
  return (
    <>
      <DetailHeader titleId={titleId} title={d.keyParts.map((k) => `${k.label} ${k.value}`).join(' · ')} kicker={d.key} note={d.history || undefined} badges={badgesOf(d)} />
      <DetailGrid>
        <DetailBlock title="Valores registrados no log" icon="table">
          <Counters
            items={[
              { label: 'Débito', value: formatCents(d.recorded.debitCents) },
              { label: 'Crédito', value: formatCents(d.recorded.creditCents) },
              { label: 'Diferença', value: formatCents(d.recorded.debitCents - d.recorded.creditCents) },
            ]}
          />
        </DetailBlock>
        <DetailBlock title="Valores vigentes" icon="checkCircle">
          <Counters
            items={[
              { label: 'Débito', value: formatCents(d.current.debitCents) },
              { label: 'Crédito', value: formatCents(d.current.creditCents) },
              { label: 'Diferença', value: formatCents(d.current.debitCents - d.current.creditCents) },
            ]}
          />
        </DetailBlock>
        <DetailBlock title="Histórico no log" icon="clock" wide aside={<span className={ui.muted}>{count(d.totalEvents, 'registro', 'registros')}</span>}>
          <ol className={styles.events}>
            {d.events.map((e, i) => (
              <EventItem key={i} event={e} several={several} />
            ))}
          </ol>
          {partOf(d.events.length, d.totalEvents, 'Tipo de saldo')}
        </DetailBlock>
        {(['deletion', 'change'] as const).map((kind) => {
          const row = d.justifications[kind];
          return (
            row && (
              <DetailBlock key={kind} title={kind === 'deletion' ? 'Justificativa da exclusão' : 'Justificativa da alteração'} icon="justify" wide>
                <Editor key={`${kind}|${d.key}`} embedded kind={kind} row={row} justifications={justifications} onSave={(j) => onSave(kind, j)} />
              </DetailBlock>
            )
          );
        })}
        <DetailBlock title="Linhas" icon="sheet" wide aside={<span className={ui.muted}>{count(d.totalLines, 'linha', 'linhas')}</span>}>
          <div className={ui.scroll} tabIndex={0} role="group" aria-label="Linhas do documento">
            <table className={cx(ui.table, styles.lines)}>
              <thead>
                <tr>
                  <th>Linha</th>
                  <th>Natureza</th>
                  <th>Débito</th>
                  <th>Crédito</th>
                  <th>Situação</th>
                  <th>Histórico</th>
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.recno} title={`Recno ${l.recno}`}>
                    <th scope="row">{l.line}</th>
                    <td className={styles.left}>{l.nature || LINE_TYPE[l.lineType]}</td>
                    <td>{money(l.debitCents)}</td>
                    <td>{money(l.creditCents)}</td>
                    <td className={styles.left}>
                      {l.deleted && <span className={cx(ui.pill, ui.error)}>Excluída</span>}{' '}
                      {l.changes > 0 && <span className={cx(ui.pill, ui.warn)}>{count(l.changes, 'alteração', 'alterações')}</span>}
                      {!l.deleted && l.changes === 0 && <span className={ui.muted}>—</span>}
                    </td>
                    <td className={cx(styles.left, styles.history)}>{l.history}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {partOf(d.lines.length, d.totalLines, 'Base de linhas')}
        </DetailBlock>
      </DetailGrid>
    </>
  );
}

export function LogDocumentDialog({
  client,
  scope,
  index,
  several,
  refreshKey,
  onClose,
  onLines,
  ...actions
}: {
  client: WorkerClient;
  scope: number;
  index: number;
  /** More than one file in the scope: the history names the file of each event. */
  several: boolean;
  /** Changing it reads the document again (a justification saved). */
  refreshKey: number;
  onClose: () => void;
  /** Shows the lines of the document in the Base de linhas. */
  onLines: (documentKey: string) => void;
} & LogDocumentActions) {
  const [detail, setDetail] = useState<LogDocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    client
      .query({ type: 'logDocument', scope, index })
      .then((answer) => current && (setDetail(answer.data), setError(null)))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [client, scope, index, refreshKey]);
  const shown = detail?.index === index ? detail : null;
  return (
    <DetailPane
      labelledBy="log-document-title"
      kind="Documento"
      closeLabel="Fechar o documento"
      onClose={onClose}
      actions={
        <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} disabled={!shown} onClick={() => shown && onLines(shown.key)}>
          <Icon name="table" size={15} />
          Ver na Base de linhas
        </button>
      }
    >
      {error ? (
        <p className={cx(ui.alert, ui.error)} role="alert" id="log-document-title">
          <Icon name="xCircle" />
          <span>{error}</span>
        </p>
      ) : shown ? (
        <LogDocumentDetailView detail={shown} titleId="log-document-title" several={several} {...actions} />
      ) : (
        <p className={ui.muted} id="log-document-title">
          Carregando o documento…
        </p>
      )}
    </DetailPane>
  );
}
