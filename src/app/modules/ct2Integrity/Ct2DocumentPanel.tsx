/**
 * Side panel of a CT2 document (Phase 14, section 4.6), organized for reading on the common DetailParts (30/11/2026,
 * the same principles as the account of the Plano de contas): a header with the key and badges (origin, débito =
 * crédito or B1, lines, lines with findings), the blocks Identificação and Origem das linhas side by side, then the
 * totals by balance type and currency (with the difference), the findings of the lines (each goes to its line) and the
 * lines, with a discreet mark on manual lines and on lines with findings; "Valor Moeda1" only where it differs from
 * "Valor". A modal side panel over the screen, at every width (DetailPane; 26/11/2026).
 */
import { useEffect, useState } from 'react';
import { DetailPane } from '../../../components/DetailPane';
import { Counters, DetailBlock, DetailGrid, DetailHeader, Fact, FactList, IssueList, type DetailIssue, type DetailTone } from '../../../components/DetailParts';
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

/** Accessible name of the dialog. */
export const documentTitle = (d: Pick<Ct2DocumentDetail, 'document' | 'batch' | 'subBatch' | 'day'>) =>
  `Documento ${d.document} · lote ${d.batch}/${d.subBatch} · ${formatDay(d.day)}`;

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

/** The content of the panel, without effects (rendered by the tests as static markup), on the common DetailParts. */
export function Ct2DocumentDetailView({ detail, segments, titleId }: { detail: Ct2DocumentDetail; segments: readonly string[]; titleId: string }) {
  const several = detail.blocks.length > 1;
  const showCurrency1 = detail.lines.some(currency1Differs);
  const capped = detail.totalLines > detail.lines.length;
  const found = detail.lines.filter((l) => l.findings.length > 0);
  const unbalanced = detail.blocks.some((b) => b.unbalanced === true);
  const balanced = detail.blocks.length > 0 && detail.blocks.every((b) => b.unbalanced === false);
  const origins = [...new Set(detail.blocks.map((b) => b.origin))];
  const byOrigin = (o: Ct2DocumentLine['origin']) => detail.lines.filter((l) => l.origin === o).length;
  const worst = found.some((l) => l.findings.some((f) => f.group === 'exception'))
    ? 'error'
    : found.some((l) => l.findings.some((f) => f.group === 'approval'))
      ? 'warn'
      : 'neutral';
  const badges: { label: string; tone: DetailTone }[] = [
    ...origins.map((o) => ({ label: `Origem: ${CT2_ORIGIN_LABEL[o]}`, tone: ORIGIN_TONE[o] as DetailTone })),
    ...(unbalanced ? [{ label: 'Desbalanceado (B1)', tone: 'error' as const }] : balanced ? [{ label: 'Débito = crédito', tone: 'ok' as const }] : []),
    { label: `${n(detail.totalLines)} linha(s)`, tone: 'neutral' },
    ...(several ? [{ label: `${n(detail.blocks.length)} segmentos`, tone: 'neutral' as const }] : []),
    found.length > 0
      ? { label: `${n(found.length)} linha(s) com achado`, tone: worst as DetailTone }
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
  return (
    <>
      <DetailHeader titleId={titleId} title={documentTitle(detail)} kicker="Lançamento contábil (CT2)" badges={badges} />

      <DetailGrid>
        <DetailBlock title="Identificação" icon="hash">
          <FactList>
            <Fact label="Data" mono>
              {formatDay(detail.day)}
            </Fact>
            <Fact label="Lote" mono>
              {detail.batch}
            </Fact>
            <Fact label="Sub-lote" mono>
              {detail.subBatch}
            </Fact>
            <Fact label="Documento" mono>
              {detail.document}
            </Fact>
            <Fact label="Rotinas">{detail.routines.map((r) => r || '(vazio)').join(', ') || '—'}</Fact>
            <Fact label="Linhas" mono>
              {n(detail.totalLines)}
            </Fact>
          </FactList>
        </DetailBlock>

        <DetailBlock title="Origem das linhas" icon="layers">
          <FactList>
            <Fact label="Origem do documento">
              {several
                ? detail.blocks.map((b) => `${segments[b.segment] ?? ''}: ${CT2_ORIGIN_LABEL[b.origin]}`).join(' · ')
                : (CT2_ORIGIN_LABEL[detail.blocks[0]?.origin ?? 'unidentified'] ?? '—')}
            </Fact>
          </FactList>
          <Counters
            items={[
              { label: 'Manuais', value: n(byOrigin('manual')) },
              { label: 'Automáticas', value: n(byOrigin('automatic')) },
              { label: 'Não identificadas', value: n(byOrigin('unidentified')) },
            ]}
          />
          {capped && <p className={ui.muted}>Contagem das {n(detail.lines.length)} primeiras linhas.</p>}
        </DetailBlock>

        <DetailBlock title="Por tipo de saldo e moeda" icon="table" wide>
          <div className={ui.scroll}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Segmento</th>
                  <th>Origem do documento</th>
                  <th>Linhas</th>
                  <th>Débito</th>
                  <th>Crédito</th>
                  <th>Diferença</th>
                  <th>B1 Desbalanceado?</th>
                  <th>B4 Compensação adjacente</th>
                </tr>
              </thead>
              <tbody>
                {detail.blocks.map((b) => (
                  <tr key={b.index}>
                    <th scope="row">{segments[b.segment] ?? ''}</th>
                    <td className={styles.left}>{CT2_ORIGIN_LABEL[b.origin]}</td>
                    <td>{n(b.lines)}</td>
                    <td className={styles.mono}>{formatCents(b.debitCents)}</td>
                    <td className={styles.mono}>{formatCents(b.creditCents)}</td>
                    <td className={cx(styles.mono, b.debitCents !== b.creditCents && styles.differs)}>{formatCents(b.debitCents - b.creditCents)}</td>
                    <td>{b.unbalanced === null ? '—' : b.unbalanced ? <span className={cx(ui.pill, ui.error)}>Sim</span> : 'Não'}</td>
                    <td className={styles.left}>{b.compensation ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DetailBlock>

        <DetailBlock title="Achados nas linhas" icon="flag" wide>
          <IssueList items={issues} empty="Nenhum achado nas linhas deste documento." />
        </DetailBlock>

        <DetailBlock
          title="Linhas"
          icon="sheet"
          wide
          aside={
            <span className={styles.lineLegend}>
              <span className={styles.manualMark}>Manual</span> linha manual · <Icon name="flag" size={12} /> linha com achado
            </span>
          }
        >
          <div className={ui.scroll}>
            <table className={cx(ui.table, styles.lines)}>
              <thead>
                <tr>
                  {several && <th>Segmento</th>}
                  <th>Linha</th>
                  <th>Tipo</th>
                  <th>Conta D</th>
                  <th>Conta C</th>
                  {detail.entities.map((f) => (
                    <th key={f}>{ENTITY_HEADER[f] ?? f}</th>
                  ))}
                  <th>Valor</th>
                  {showCurrency1 && <th>Valor Moeda1</th>}
                  <th>Rotina</th>
                  <th>Lcto Manual?</th>
                  <th>Histórico</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <LineRow key={l.position} line={l} detail={detail} segments={segments} several={several} showCurrency1={showCurrency1} />
                ))}
              </tbody>
            </table>
          </div>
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
  detail,
  segments,
  several,
  showCurrency1,
}: {
  line: Ct2DocumentLine;
  detail: Ct2DocumentDetail;
  segments: readonly string[];
  several: boolean;
  showCurrency1: boolean;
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
      <td>{line.entryType}</td>
      <td className={cx(styles.left, styles.mono)}>{line.debitAccount}</td>
      <td className={cx(styles.left, styles.mono)}>{line.creditAccount}</td>
      {detail.entities.map((f) => (
        <td key={f} className={styles.left}>
          {line.entities[f] ?? ''}
        </td>
      ))}
      <td className={styles.mono}>{money(line.amountCents)}</td>
      {showCurrency1 && <td className={styles.mono}>{currency1Differs(line) ? money(line.amountCurrency1Cents) : ''}</td>}
      <td className={styles.left}>{line.routine}</td>
      <td className={styles.left}>
        {line.origin === 'manual' ? <span className={styles.manualMark}>Manual</span> : LINE_ORIGIN[line.origin]}
        {line.manualCode && <span className={ui.muted}> ({line.manualCode})</span>}
      </td>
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

  useEffect(() => {
    let current = true;
    setDetail(null);
    client
      .query({ type: 'document', index })
      .then((answer) => current && (setDetail(answer.data), setError(null)))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [client, index]);

  return (
    <DetailPane
      labelledBy="ct2-document-title"
      kind="Documento"
      closeLabel="Fechar o documento"
      onClose={onClose}
      actions={
        <button type="button" className={cx(ui.btn, ui.secondary, ui.sm)} disabled={!detail} onClick={() => onBase(index)}>
          <Icon name="table" size={15} />
          Ver na Base
        </button>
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
