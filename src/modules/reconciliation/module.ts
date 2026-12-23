/**
 * Conciliador (docs/REGRAS_CONCILIADOR.md): confronts the reports of origin (payroll today) with the ledger, account by
 * account, and exports the differences (decision of 23/12/2026: it reconciles; the workpaper is written elsewhere). Out of preview since 12/12/2026 (the owner's decision): the payroll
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
      { title: 'Concilie', text: 'conta a conta: suporte × contábil, os itens da diferença e as chaves que não batem; corrija, substitua o razão e reprocesse.' },
    ],
  },
  progress: { stages: RECONCILIATION_STAGES.map((id: Stage & keyof typeof LABELS) => ({ id, label: LABELS[id] })), perFile: 2 },
  // The spool has no fixed extension: any file is listed and recognized by its content (section 3.2).
  accepts: { extensions: 'any', hint: 'TXT do spool, PDF, XML ou XLSX exportados do Protheus', maxFiles: 255 },
  helpAnchor: 'reconciliation',
  // Its own flow (23/12/2026): the files and their reading, then the reconciliation desk; the export is a button there.
  views: [
    { id: 'reading', label: 'Arquivos', icon: 'reconciliation', description: 'Arquivos da conciliação, leitura e verificações; substitua, adicione ou remova um arquivo' },
    { id: 'overview', label: 'Conciliação', icon: 'reconcile', description: 'Contas à esquerda e a conta aberta: suporte × contábil, itens de conciliação, chaves e lançamentos', wide: true },
  ],
  landing: 'overview',
  config: { defaults: reconciliationDefaultConfig, read: readReconciliationConfig, saved: true },
  notReady: reconciliationNotReady,
  detect(sheets, config) {
    if (sheets.length === 0) return 'maybe';
    return identifyReconciliationInput(sheets, config) ? 'match' : 'no';
  },
};
