/**
 * Conciliador (docs/REGRAS_CONCILIADOR.md): confronts the reports of origin (payroll today) with the ledger and exports
 * the workpaper tied out by formulas. Out of preview since 12/12/2026 (the owner's decision): the payroll
 * (Phase 15) is complete; the provision accounts (Phase 16) still show as not analysed, with the reason, and the manual
 * says so in its limits.
 */
import { readReconciliationConfig, reconciliationDefaultConfig, reconciliationNotReady, type ReconciliationConfig } from '../../config/reconciliationSchema';
import { RECONCILIATION_STAGES } from '../../shared/modules/reconciliation';
import type { Stage } from '../../shared/protocol';
import type { AvailableModule } from '../types';
import { identifyReconciliationInput } from './detect';

const LABELS: Record<(typeof RECONCILIATION_STAGES)[number], string> = {
  fileCheck: 'Conferência do arquivo (SHA-256)',
  rows: 'Leitura dos relatórios',
  reconciliation: 'Reconciliação de leitura',
  checks: 'Verificação dos invariantes',
};

export const reconciliationModule: AvailableModule<ReconciliationConfig> = {
  status: 'available',
  id: 'reconciliation',
  title: 'Conciliador',
  shortTitle: 'CONC',
  description: 'Confronta a folha com o razão, conta a conta, e explica cada diferença.',
  input: 'Folha GPER040 e razão CTBR400 · TXT ou XML',
  icon: 'reconcile',
  highlights: ['Esperado de cada conta pela folha', 'Integração conferida por verba e filial', 'Diferença sinalizada a partir de R$ 0,01'],
  accent: 'ochre',
  brandSubtitle: 'Conciliador · Protheus',
  preview: null,
  start: {
    heading: 'Relatórios da conciliação',
    headingDescription: 'Relatórios de origem e razão analítico exportados do Protheus',
    uploadTitle: 'Carregue os relatórios da conciliação',
    uploadDescription:
      'A folha de pagamento (GPER040) no TXT do spool e o razão analítico (CTBR400) das contas do perfil, no TXT do spool ou em XML. O arquivo é reconhecido pelo conteúdo, qualquer que seja a extensão (o spool vem como .##r ou .__r).',
    dropTitle: 'Arraste os relatórios aqui',
    guide: [
      { title: 'Monte', text: 'o perfil de contas na Configuração (ou importe o JSON): contas, verbas e regras do razão.' },
      { title: 'Carregue', text: 'a folha do mês e o razão das contas, como o Protheus os exporta.' },
      { title: 'Confira', text: 'a leitura de cada relatório e, por conta, o esperado, o saldo contábil e a composição da diferença.' },
    ],
  },
  progress: { stages: RECONCILIATION_STAGES.map((id: Stage & keyof typeof LABELS) => ({ id, label: LABELS[id] })), perFile: 2 },
  // The spool has no fixed extension: any file is listed and recognized by its content (section 3.2).
  accepts: { extensions: 'any', hint: 'TXT do spool, PDF, XML ou XLSX exportados do Protheus', maxFiles: 255 },
  helpAnchor: 'reconciliation',
  views: [
    { id: 'reading', label: 'Leitura', icon: 'reconciliation', description: 'Integridade dos relatórios, reconciliação de leitura e verificações' },
    { id: 'overview', label: 'Contas', icon: 'reconcile', description: 'Esperado, saldo contábil e diferença de cada conta; abra a conta para ver a ponte e justificar', wide: true },
    { id: 'analysis', label: 'Tabelas', icon: 'table', description: 'Achados, folha, integração e razão, linha a linha', wide: true },
    { id: 'export', label: 'Exportação', icon: 'download', description: 'Papel de trabalho em Excel, gerado neste computador' },
  ],
  landing: 'overview',
  config: { defaults: reconciliationDefaultConfig, read: readReconciliationConfig, saved: true },
  notReady: reconciliationNotReady,
  detect(sheets, config) {
    if (sheets.length === 0) return 'maybe';
    return identifyReconciliationInput(sheets, config) ? 'match' : 'no';
  },
};
