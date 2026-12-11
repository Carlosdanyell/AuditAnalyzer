/**
 * The real GPER070 and GPER090 of the reference month, in local/conciliador/ (docs/FASE_16_CONCILIADOR_PROVISOES_PDF.md,
 * sections 5 step 2 and 6.3): the reader of section 8.1 of docs/REGRAS_CONCILIADOR.md with the columns and the end text
 * of the real profile, the invariants P-1 to P-8 without failure (P-6 against the last day of the month of the Data
 * Base), the same reading from the PDF when it is there (V-2), and, when the golden of the provisions exists, its
 * section "leitura" (colaboradores, marcadores, demitidos no mês, filiais). Prints counts and, only when one fails, the
 * message of the check (on the developer's machine). Skipped when the files are absent.
 */
import { existsSync, openAsBlob, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lastDayOfMonth, parseDate } from '../../src/shared/dates';
import { readProvisionPdf, readProvisionSpool, type ProvisionSource } from '../../src/worker/modules/reconciliation/provisionSource';
import { provisionDivergence } from '../../src/worker/modules/reconciliation/ingest';
import type { ProvisionKind } from '../../src/worker/modules/reconciliation/reports/provision';
import { localDir } from './realFiles';

const dir = join(localDir, 'conciliador');
const profilePath = join(dir, 'perfil-folha.json');
const goldenPath = join(dir, 'golden-provisoes-2026-10.json');
const file = (name: string) => join(dir, name);

interface LocalProfile {
  provisionReports?: { endMarker?: string; vacation: { columns: string[] }; thirteenth: { columns: string[] } };
}

/** Optional section of the golden: what the reading must find (as the user wrote it; fields absent = not compared). */
interface GoldenReading {
  colaboradores?: number;
  blocosColaborador?: number;
  marcadores?: Record<string, number>;
  demitidosNoMes?: number;
  filiais?: number;
}

async function read(kind: ProvisionKind, name: string, profile: LocalProfile): Promise<ProvisionSource> {
  const p = profile.provisionReports!;
  const config = { kind, columns: p[kind].columns, endMarker: p.endMarker! };
  const blob = await openAsBlob(file(name));
  const first = name.endsWith('.pdf') ? await readProvisionPdf(blob, config) : await readProvisionSpool(blob, config);
  const base = first.report.dataBase ? parseDate(first.report.dataBase) : null;
  if (base === null) return first;
  const last = lastDayOfMonth(base);
  return name.endsWith('.pdf') ? readProvisionPdf(blob, config, { competenceLast: last }) : readProvisionSpool(blob, config, { competenceLast: last });
}

const cases: [ProvisionKind, string, 'gper070' | 'gper090'][] = [
  ['vacation', 'GPER070', 'gper070'],
  ['thirteenth', 'GPER090', 'gper090'],
];

for (const [kind, routine, stem] of cases) {
  const txt = `${stem}-2026-10.__r`;
  const pdf = `${stem}-2026-10.pdf`;
  describe.skipIf(!existsSync(file(txt)) || !existsSync(profilePath))(`real ${routine} (local/conciliador/${txt})`, () => {
    it('reads with P-1 to P-8 without failure; the PDF gives the same reading', async () => {
      const profile = JSON.parse(readFileSync(profilePath, 'utf8')) as LocalProfile;
      expect(profile.provisionReports?.endMarker, 'perfil-folha.json sem provisionReports.endMarker').toBeDefined();
      const t = await read(kind, txt, profile);
      const r = t.reading;
      console.log(
        `[${routine}] ${r.lines} linhas, ${r.analytic ? 'analítico' : 'sintético'}, Data Base ${r.dataBase}; ${r.employeeBlocks} blocos de colaborador, ${r.employees} colaboradores, ` +
          `${r.withoutValues} sem valores, ${r.dismissedInMonth} demitidos no mês; marcadores ${JSON.stringify(r.markers)}; ${r.branches.length} filiais; ` +
          `${r.unknownOutsideBlocks} desconhecidas fora dos blocos; fim na linha ${r.endLine}, ${r.afterEnd} depois`,
      );
      const failed = t.checks.filter((c) => !c.passed);
      for (const c of failed) console.log(`[${routine}] ${c.id}: ${c.message.slice(0, 400)}`);
      expect(failed.map((c) => c.id)).toEqual([]);

      if (existsSync(goldenPath)) {
        const golden = (JSON.parse(readFileSync(goldenPath, 'utf8')) as Record<string, { leitura?: GoldenReading } | undefined>)[stem]?.leitura;
        if (golden) {
          if (golden.colaboradores !== undefined) expect(r.employees).toBe(golden.colaboradores);
          if (golden.blocosColaborador !== undefined) expect(r.employeeBlocks).toBe(golden.blocosColaborador);
          if (golden.marcadores !== undefined) expect(r.markers).toEqual(golden.marcadores);
          if (golden.demitidosNoMes !== undefined) expect(r.dismissedInMonth).toBe(golden.demitidosNoMes);
          if (golden.filiais !== undefined) expect(r.branches.length).toBe(golden.filiais);
        }
      }

      if (existsSync(file(pdf))) {
        const p = await read(kind, pdf, profile);
        expect(p.checks.filter((c) => !c.passed).map((c) => c.id)).toEqual([]);
        const d = provisionDivergence(t.report, p.report);
        console.log(`[${routine}] PDF ${p.reading.pages} páginas: ${d === null ? 'mesma leitura do TXT' : 'leitura diferente da do TXT'}`);
        expect(d).toBeNull();
      }
    }, 300_000);
  });
}
