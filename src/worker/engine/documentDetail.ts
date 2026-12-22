/**
 * The detail of a document of the log (docs/REGRAS_CFGR700.md, section 10): its situation and values, its lines and its
 * history, one entry per event in time order. Events of several lines that say the same (same moment, operation, user,
 * file and fields) are one entry with their lines, as a document is posted or deleted whole. Pure; the justifications
 * come from the lists of the tables, so the panel and the lists never disagree.
 */
import { OPERATION_KEYS } from '../../config/schema';
import { INVALID_TIME } from '../../shared/dates';
import { LOG_DETAIL_LIMIT, type LogDocumentDetail, type LogDocumentEvent } from '../../shared/modules/cfgr700';
import type { ScopeAnalysis } from './analysis';
import { OP_UPDATE } from './events';
import { documentIdentification } from './justifications';
import type { RecordInfo } from './records';
import { displayValue } from './values';

export interface DetailTexts {
  user(id: number): string | null;
  field(r: RecordInfo, name: string): string | null;
  source(index: number): string;
}

const time = (t: number) => (t === INVALID_TIME ? null : t);

export function documentDetail(scope: ScopeAnalysis, index: number, texts: DetailTexts): Omit<LogDocumentDetail, 'justifications'> {
  const document = scope.documents[index];
  if (!document) throw new RangeError(`Documento inexistente: ${index}.`);
  const { config } = scope.log;
  const identification = documentIdentification(scope, document, config.fields.history);
  const lineOf = (r: RecordInfo) => texts.field(r, config.fields.line)?.trim() || String(r.recno);
  const events = documentEvents(scope, document.records, texts, lineOf);
  return {
    index,
    key: document.key,
    keyParts: config.documentKey.fields.map((f, i) => ({ label: config.fieldLabels[f] ?? f, value: document.keyParts[i] ?? '' })),
    origin: document.origin,
    base: document.base,
    excluded: document.excluded,
    unbalanced: document.unbalanced,
    history: identification.history,
    recorded: { debitCents: document.debitRecorded, creditCents: document.creditRecorded },
    current: { debitCents: document.debitCurrent, creditCents: document.creditCurrent },
    totalLines: document.records.length,
    lines: document.records.slice(0, LOG_DETAIL_LIMIT).map((i) => {
      const r = scope.records[i]!;
      return {
        recno: r.recno,
        line: lineOf(r),
        nature: r.nature ? (config.nature.labels[r.nature] ?? r.nature) : '',
        lineType: r.lineType,
        debitCents: r.valueCents === null ? null : r.debitCents,
        creditCents: r.valueCents === null ? null : r.creditCents,
        history: texts.field(r, config.fields.history) ?? '',
        deleted: r.deleted,
        changes: r.changeCount,
      };
    }),
    totalEvents: events.length,
    events: events.slice(0, LOG_DETAIL_LIMIT),
  };
}

function documentEvents(scope: ScopeAnalysis, recordIndexes: readonly number[], texts: DetailTexts, lineOf: (r: RecordInfo) => string): LogDocumentEvent[] {
  const { phases: p, log, records, sources } = scope;
  const { details: d, dict, byEvent, config, fields } = log;
  const mine = new Set(recordIndexes);
  const position = new Map(recordIndexes.map((r, i) => [r, i]));
  const inScope = new Set(sources);
  // The kind decided by the engine for each alteration of the lines of the document.
  const kinds = new Map(scope.alterationEvents.filter((e) => mine.has(e.recordIndex)).map((e) => [`${e.recordIndex}|${e.time}|${e.user}`, e.kind]));
  const found: { record: number; row: number; rows: number[] }[] = [];
  for (let e = 0; e < p.count; e++) {
    if (!mine.has(p.record[e]!)) continue;
    const rows: number[] = [];
    const end = p.timeline.start[p.global[e]! + 1]!;
    for (let k = p.pos[e]!; k < end; k++) if (inScope.has(d.source[byEvent[k]!]!)) rows.push(byEvent[k]!);
    found.push({ record: p.record[e]!, row: rows[0]!, rows });
  }
  found.sort((a, b) => d.dateTime[a.row]! - d.dateTime[b.row]! || d.op[a.row]! - d.op[b.row]! || position.get(a.record)! - position.get(b.record)! || a.row - b.row);

  const out = new Map<string, LogDocumentEvent>();
  for (const { record, row, rows } of found) {
    const op = d.op[row]!;
    const update = op === OP_UPDATE;
    const entry: Omit<LogDocumentEvent, 'lines'> = {
      time: time(d.dateTime[row]!),
      operation: OPERATION_KEYS[op - 1] ?? null,
      kind: update ? (kinds.get(`${record}|${d.dateTime[row]!}|${d.user[row]!}`) ?? null) : null,
      user: texts.user(d.user[row]!) ?? '',
      files: [...new Set(rows.map((i) => d.source[i]!))].sort((a, b) => a - b).map((s) => texts.source(s)),
      changes: update
        ? rows
            .filter((i) => !fields.noise.has(d.field[i]!))
            .map((i) => {
              const name = dict.get(d.field[i]!);
              return {
                field: name,
                label: config.fieldLabels[name] ?? name,
                before: displayValue(config, name, dict.get(d.oldVal[i]!)),
                after: displayValue(config, name, dict.get(d.newVal[i]!)),
              };
            })
        : [],
    };
    const key = JSON.stringify(entry);
    const same = out.get(key);
    const line = lineOf(records[record]!);
    if (same) same.lines.push(line);
    else out.set(key, { ...entry, lines: [line] });
  }
  return [...out.values()];
}
