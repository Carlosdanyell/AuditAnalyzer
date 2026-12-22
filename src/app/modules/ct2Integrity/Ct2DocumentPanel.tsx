/**
 * Side panel of a CT2 document (Phase 14, section 4.6), on the common DetailParts (30/11/2026), decluttered on
 * 11/12/2026: a header with the key, the routine and badges (origin — with the lines of each origin when they differ —,
 * débito = crédito or B1, lines with findings), the values by balance type and currency (figures; a table with more
 * than one segment), the findings of the lines (each goes to its line; left out without findings) and the lines, with
 * a discreet mark on lines with findings and only the columns that say something in this document; "Valor Moeda1" only
 * where it differs from "Valor". A modal side panel over the screen, at every width (DetailPane; 26/11/2026).
 */
import { useEffect, useState } from 'react';
import { ScrollBox } from '../../../components/ScrollBox';
import { DetailPane } from '../../../components/DetailPane';
import { Counters, DetailBlock, DetailGrid, DetailHeader, IssueList, type DetailIssue, type DetailTone } from '../../../components/DetailParts';
import { Icon } from '../../../components/Icon';
import { cx } from '../../../components/cx';
import ui from '../../../components/ui.module.css';
import type { Ct2Field } from '../../../config/ct2IntegritySchema';
import { formatCents, formatDay, formatInteger } from '../../../shared/format';
import { CT2_FINDING_GROUP_LABEL, CT2_ORIGIN_LABEL, CT2_TEST_INFO, type Ct2DocumentDetail, type Ct2DocumentLine } from '../../../shared/modules/ct2Integrity';
import type { WorkerClient } from '../../workerClient';
import styles from './Ct2Screens.module.css';

const n = formatInteger;
const ENTITY_HEADER: Partial<Record<Ct2Field, string>> = {
  costCenterDebit: 'CC D',
  costCenterCredit: 'CC C',
  itemDebit: 'Item D',
  itemCredit: 'Item C',
  valueClassDebit: 'Classe D',
  valueClassCredit: 'Classe C',
};
const LINE_ORIGIN = { manual: 'Manual', automatic: 'Automática', unidentified: 'Não identificada' } as const;

/** "Valor Moeda1" is shown on a line only when both are readable and differ. */
export const currency1Differs = (line: Pick<Ct2DocumentLine, 'amountCents' | 'amountCurrency1Cents'>) =>
  line.amountCurrency1Cents !== null && line.amountCurrency1Cents !== line.amountCents;

type DocumentKey = Pick<Ct2DocumentDetail, 'document' | 'batch' | 'subBatch' | 'day'>;

/** Accessible name of the dialog: the key in the order of the search of the ledger grid (data, lote, sublote, documento). */
export const documentTitle = (d: DocumentKey) =>
  `${formatDay(d.day)} · lote ${d.batch} · sublote ${d.subBatch} · documento ${d.document}`;

/** The key as typed in the search of the ledger grid of the system: data (dd/mm/aaaa), lote, sublote, documento, together. */
export const documentSearchKey = (d: DocumentKey) => `${formatDay(d.day)}${d.batch}${d.subBatch}${d.document}`;

const money = (cents: number | null) => (cents === null ? '' : formatCents(cents));

const ORIGIN_TONE = { automatic: 'neutral', manual: 'warn', mixed: 'warn', unidentified: 'neutral' } as const;
const GROUP_TONE = { exception: 'error', approval: 'warn', info: 'neutral' } as const;

/** Id of the row of a line in the table of the panel (a finding goes to it). */
const lineId = (position: number) => `ct2-doc-line-${position}`;

function goToLine(position: number) {
  const row = document.getElementById(lineId(position));
  if (!row) return;
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row.focus({ preventScroll: true });
}

/** "2 manuais · 1 automática": the lines of each origin, when the document has more than one. */
function originCounts(lines: readonly Ct2DocumentLine[]): string {
  const words = { manual: ['manual', 'manuais'], automatic: ['automática', 'automáticas'], unidentified: ['não identificada', 'não identificadas'] } as const;
  return (['manual', 'automatic', 'unidentified'] as const)
    .map((o) => [o, lines.filter((l) => l.origin === o).length] as const)
    .filter(([, count]) => count > 0)
    .map(([o, count]) => `${n(count)} ${words[o][count === 1 ? 0 : 1]}`)
    .join(' · ');
}

/**
 * The content of the panel, without effects (rendered by the tests as static markup), on the common DetailParts.
 * Decluttered on 11/12/2026: each fact once — the key in the title only, the origin in its badge (with the lines of
 * each origin when they differ), the count of lines beside the table; the values by balance type and currency as
 * figures (a table only with more than one segment); the columns of the lines that say nothing in this document
 * (entities all empty, the routine of the header, the origin of a document of one origin) left out.
 */
export function Ct2DocumentDetailView({ detail, segments, titleId }: { detail: Ct2DocumentDetail; segments: readonly string[]; titleId: string }) {
  const several = detail.blocks.length > 1;
  const showCurrency1 = detail.lines.some(currency1Differs);
  const capped = detail.totalLines > detail.lines.length;
  const found = detail.lines.filter((l) => l.findings.length > 0);
  const unbalanced = detail.blocks.some((b) => b.unbalanced === true);
  const balanced = detail.blocks.length > 0 && detail.blocks.every((b) => b.unbalanced === false);
  const origins = [...new Set(detail.blocks.map((b) => b.origin))];
  const lineOrigins = new Set(detail.lines.map((l) => l.origin));
  const entities = detail.entities.filter((f) => detail.lines.some((l) => (l.entities[f] ?? '') !== ''));
  const showRoutine = detail.routines.length > 1;
  const showOrigin = lineOrigins.size > 1;
  const compensations = detail.blocks.some((b) => b.compensation !== null);
  const worst = found.some((l) => l.findings.some((f) => f.group === 'exception'))
    ? 'error'
    : found.some((l) => l.findings.some((f) => f.group === 'approval'))
      ? 'warn'
      : 'neutral';
  const badges: { label: string; tone: DetailTone }[] = [
    ...origins.map((o) => ({ label: `Origem: ${CT2_ORIGIN_LABEL[o]}${lineOrigins.size > 1 && origins.length === 1 ? ` (${originCounts(detail.lines)})` : ''}`, tone: ORIGIN_TONE[o] as DetailTone })),
    ...(unbalanced ? [{ label: 'Desbalanceado (B1)', tone: 'error' as const }] : balanced ? [{ label: 'Débito = crédito', tone: 'ok' as const }] : []),
    found.length > 0
      ? { label: `${n(found.length)} ${found.length === 1 ? 'linha com achado' : 'linhas com achado'}`, tone: worst as DetailTone }
      : { label: 'Sem achados nas linhas', tone: 'ok' as const },
  ];
  const issues: DetailIssue[] = found.flatMap((l) =>
    l.findings.map((f) => ({
      key: `${l.position}-${f.code}`,
      code: `${f.code} · ${CT2_FINDING_GROUP_LABEL[f.group]}`,
      tone: GROUP_TONE[f.group],
      title: CT2_TEST_INFO[f.code].label,
      text: f.reason,
      where: `linha ${l.line}${several ? ` · ${segments[l.segment] ?? ''}` : ''}`,
      onWhere: () => goToLine(l.position),
    })),
  );
  const routines = detail.routines.map((r) => r || '(vazio)').join(', ');
  const one = !several ? detail.blocks[0] : undefined;
  return (
    <>
      <DetailHeader
        titleId={titleId}
        title={documentTitle(detail)}
        note={routines ? `${detail.routines.length > 1 ? 'Rotinas' : 'Rotina'}: ${routines}` : undefined}
        badges={badges}
      />

      <DetailGrid>
        {one ? (
          <DetailBlock title={`Valores · ${segments[one.segment] ?? ''}`} icon="table" wide>
            <Counters
              items={[
                { label: 'Débito', value: formatCents(one.debitCents) },
                { label: 'Crédito', value: formatCents(one.creditCents) },
                ...(one.debitCents !== one.creditCents ? [{ label: 'Diferença', value: formatCents(one.debitCents - one.creditCents) }] : []),
              ]}
            />
            {one.compensation !== null && <p className={ui.muted}>B4 Compensação adjacente: {one.compensation}</p>}
          </DetailBlock>
        ) : (
          <DetailBlock title="Valores por tipo de saldo e moeda" icon="table" wide>
            <ScrollBox>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th>Segmento</th>
                    <th>Linhas</th>
                    <th>Débito</th>
                    <th>Crédito</th>
                    <th>Diferença</th>
                    {compensations && <th>B4 Compensação adjacente</th>}
                  </tr>
                </thead>
                <tbody>
                  {detail.blocks.map((b) => (
                    <tr key={b.index}>
                      <th scope="row">
                        {segments[b.segment] ?? ''}
                        {origins.length > 1 && <span className={ui.muted}> · {CT2_ORIGIN_LABEL[b.origin]}</span>}
                      </th>
                      <td>{n(b.lines)}</td>
                      <td className={styles.mono}>{formatCents(b.debitCents)}</td>
                      <td className={styles.mono}>{formatCents(b.creditCents)}</td>
                      <td className={cx(styles.mono, b.debitCents !== b.creditCents && styles.differs)}>
                        {formatCents(b.debitCents - b.creditCents)}
                        {b.unbalanced && <span className={cx(ui.pill, ui.error)}> B1</span>}
                      </td>
                      {compensations && <td className={styles.left}>{b.compensation ?? '—'}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollBox>
          </DetailBlock>
        )}

        {issues.length > 0 && (
          <DetailBlock title="Achados nas linhas" icon="flag" wide>
            <IssueList items={issues} empty="" />
          </DetailBlock>
        )}

        <DetailBlock title="Linhas" icon="sheet" wide aside={<span className={ui.muted}>{`${n(detail.totalLines)} ${detail.totalLines === 1 ? 'linha' : 'linhas'}`}</span>}>
          <ScrollBox>
            <table className={cx(ui.table, styles.lines)}>
              <thead>
                <tr>
                  {several && <th>Segmento</th>}
                  <th>Linha</th>
                  <th>Tipo</th>
                  <th>Conta D</th>
                  <th>Conta C</th>
                  {entities.map((f) => (
                    <th key={f}>{ENTITY_HEADER[f] ?? f}</th>
                  ))}
                  <th>Valor</th>
                  {showCurrency1 && <th>Valor Moeda1</th>}
                  {showRoutine && <th>Rotina</th>}
                  {showOrigin && <th>Origem</th>}
                  <th>Histórico</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <LineRow key={l.position} line={l} entities={entities} segments={segments} several={several} showCurrency1={showCurrency1} showRoutine={showRoutine} showOrigin={showOrigin} />
                ))}
              </tbody>
            </table>
          </ScrollBox>
          {capped && (
            <p className={ui.muted}>
              Mostradas as {n(detail.lines.length)} primeiras de {n(detail.totalLines)} linhas; a Base mostra todas.
            </p>
          )}
        </DetailBlock>
      </DetailGrid>
    </>
  );
}

function LineRow({
  line,
  entities,
  segments,
  several,
  showCurrency1,
  showRoutine,
  showOrigin,
}: {
  line: Ct2DocumentLine;
  entities: readonly Ct2Field[];
  segments: readonly string[];
  several: boolean;
  showCurrency1: boolean;
  showRoutine: boolean;
  showOrigin: boolean;
}) {
  const found = line.findings.length > 0;
  return (
    <tr
      id={lineId(line.position)}
      tabIndex={-1}
      className={cx(found && styles.lineFound)}
      data-origin={line.origin}
      title={found ? line.findings.map((f) => `${f.code}: ${f.reason}`).join('\n') : undefined}
    >
      {several && <td className={styles.left}>{segments[line.segment] ?? ''}</td>}
      <th scope="row">
        {found && (
          <span className={styles.findingMark} title="Linha com achado">
            <Icon name="flag" size={12} />
            <span className={ui.srOnly}>Linha com achado ({line.findings.map((f) => f.code).join(', ')}): </span>
          </span>
        )}
        {line.line}
      </th>
      <td className={styles.left}>{line.entryType}</td>
      <td className={cx(styles.left, styles.mono)}>{line.debitAccount}</td>
      <td className={cx(styles.left, styles.mono)}>{line.creditAccount}</td>
      {entities.map((f) => (
        <td key={f} className={styles.left}>
          {line.entities[f] ?? ''}
        </td>
      ))}
      <td className={styles.mono}>{money(line.amountCents)}</td>
      {showCurrency1 && <td className={styles.mono}>{currency1Differs(line) ? money(line.amountCurrency1Cents) : ''}</td>}
      {showRoutine && <td className={styles.left}>{line.routine}</td>}
      {showOrigin && (
        <td className={styles.left}>
          {line.origin === 'manual' ? <span className={styles.manualMark}>Manual</span> : LINE_ORIGIN[line.origin]}
          {line.manualCode && <span className={ui.muted}> ({line.manualCode})</span>}
        </td>
      )}
      <td className={cx(styles.left, styles.historyCell)}>{line.history}</td>
    </tr>
  );
}

/** The detail of a document: asks the worker for it; a side panel over the screen (DetailPane). */
export function Ct2DocumentDialog({
  client,
  index,
  segments,
  onClose,
  onBase,
}: {
  client: WorkerClient;
  index: number;
  segments: readonly string[];
  onClose: () => void;
  onBase: (index: number) => void;
}) {
  const [detail, setDetail] = useState<Ct2DocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let current = true;
    setDetail(null);
    setCopied(false);
    client
      .query({ type: 'document', index })
      .then((answer) => current && (setDetail(answer.data), setError(null)))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [client, index]);

  const copy = () => {
    if (!detail) return;
    void navigator.clipboard
      ?.writeText(documentSearchKey(detail))
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };

  return (
    <DetailPane
      labelledBy="ct2-document-title"
      kind="Documento"
      closeLabel="Fechar o documento"
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className={cx(ui.btn, ui.secondary, ui.sm)}
            disabled={!detail}
            title={detail ? `Copia ${documentSearchKey(detail)} (data, lote, sublote, documento) para colar na pesquisa da grade contábil` : undefined}
            onClick={copy}
          >
            <Icon name={copied ? 'check' : 'copy'} size={15} />
            {copied ? 'Chave copiada' : 'Copiar chave'}
          </button>
          <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} disabled={!detail} onClick={() => onBase(index)}>
            <Icon name="table" size={15} />
            Ver na Base
          </button>
        </>
      }
    >
      {error ? (
        <p className={cx(ui.alert, ui.error)} role="alert">
          <Icon name="xCircle" />
          <span>{error}</span>
        </p>
      ) : detail ? (
        <Ct2DocumentDetailView detail={detail} segments={segments} titleId="ct2-document-title" />
      ) : (
        <p className={ui.muted} id="ct2-document-title">
          Carregando o documento…
        </p>
      )}
    </DetailPane>
  );
}
