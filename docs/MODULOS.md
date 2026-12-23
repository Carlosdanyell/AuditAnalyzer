# Plataforma de análises — contrato dos módulos

A partir da versão 2, o AuditAnalyzer é uma **plataforma de análises**: um único aplicativo estático, com as mesmas
restrições do `CLAUDE.md` (nada sai da máquina, memória controlada, determinismo, integridade verificável), que
hospeda **módulos de análise** independentes. Cada módulo recebe o seu tipo de extração (os de hoje, do Protheus),
aplica regras próprias e gera o seu papel de trabalho em Excel. A plataforma é feita para receber outras ferramentas
contábeis (por exemplo, conciliações) pelo mesmo contrato, sem mudar a casca nem a marca.

| Módulo | Entrada | Regras | Situação |
|---|---|---|---|
| `cfgr700` — Log de auditoria | Relatório CFGR700 (tabela CT2) | `docs/REGRAS_CFGR700.md` | em uso desde a 1.0.0 |
| `ct2Integrity` — Integridade da CT2 | Extração da tabela CT2 (lançamentos) | `docs/REGRAS_CT2_INTEGRIDADE.md` | em uso desde a 2.1.0 (prévia na 2.0.0; conferida com extração real em 30/10/2026) |
| `chartOfAccounts` — Plano de contas | CSV do plano de contas exportado do Protheus (tabelas CT1 + CVD) | `docs/REGRAS_PLANO_DE_CONTAS.md` | em uso desde a 2.7.0 (30/11/2026; conferido com o arquivo real; sem parâmetros) |
| `reconciliation` — Conciliador | Relatórios de origem (folha GPER040) e razão analítico (CTBR400), no TXT do spool ou, o razão, em XML; perfil de contas importado na Configuração | `docs/REGRAS_CONCILIADOR.md` | prévia na 2.5.0, disponível desde 12/12/2026 (Fase 15: folha de pagamento, Padrão A); PDF da folha e do razão na 2.6.0; provisões (Padrão B: férias e 13º, GPER070/GPER090) na 2.13.0 (Fase 16); mesa de conciliação e exportação simples das diferenças na 2.14.0 |

**Decisão (20/10/2026):** revoga a decisão de 26/09/2026 registrada na Fase 6 do roteiro ("a generalização saiu do
escopo; outra área = ferramenta própria"). Novas análises entram como módulos desta plataforma, não como ferramentas
separadas, para reaproveitar leitura, worker, exportação, identidade visual e rastreabilidade. A generalização é
**por módulo**, não por configuração: um módulo novo tem motor e regras próprias; não se tenta fazer o motor do
CFGR700 ler outras tabelas.

---

## 1. Princípios

1. **O módulo CFGR700 não muda de comportamento.** A Fase 8 só o registra como módulo. `generalMode.test.ts`,
   os testes de exportação e os testes de ponta a ponta continuam passando sem alteração de expectativa.
2. **Compartilhado é infraestrutura; regra de negócio é do módulo.** Nada de `if (module === ...)` no código
   compartilhado.
3. **Um worker por sessão, um módulo por sessão.** Trocar de módulo encerra a sessão, como "Encerrar sessão": descarta
   a análise e limpa a lista de arquivos (os arquivos de uma análise não servem à outra). "Nova análise" mantém o
   módulo e os arquivos.
4. **Configuração por módulo**, validada por zod, com `schemaVersion` próprio, hash e diferenças em relação ao padrão
   na Rastreabilidade. Feriados são configuração **da plataforma** (usados por mais de um módulo).

## 2. O que é compartilhado

| Camada | Itens | Onde fica |
|---|---|---|
| Leitura | ZIP com acesso aleatório, inflate, CRC32, SHA-256, sharedStrings, leitura da aba em fluxo (`.xlsx`, ou o XML Spreadsheet 2003 do sistema, puro ou em `.zip`, reconhecido pelo conteúdo), dicionário, colunas | `src/worker/ingest/`, `src/worker/store/` |
| Exportação | gerador XLSX em fluxo, tema, mesclagens validadas, nomes definidos, formatação condicional, aba Rastreabilidade | `src/worker/export/` |
| Utilitários | datas sem fuso, centavos, formatação pt-BR, hash da configuração | `src/shared/` |
| Tela | Arquivos, Processamento (etapas), Leitura, Análise (filtro Teste, detalhe da linha: `AnalysisLayout`, `DetailPane`), resultado da análise na Visão geral (`AnalysisResult`), tabelas virtualizadas, Exportação, Configuração, tema, ajuda, cópia de segurança | `src/app/`, `src/components/` |

## 3. Contrato de um módulo

Cada módulo declara, em `src/modules/<id>/module.ts` (lado da tela) e `src/worker/modules/<id>/index.ts` (lado do
worker):

```ts
interface ModuleDescriptor {            // tela e worker
  id: 'cfgr700' | 'ct2Integrity' | 'reconciliation';
  title: string;                        // "Log de auditoria", "Integridade da CT2"
  description: string;                  // uma frase no seletor de análises
  icon: 'auditLog' | 'ledger' | 'reconcile';   // ícone do cartão no início (components/Icon)
  highlights: string[];                 // dois ou três destaques curtos do cartão
  accent?: 'steel' | 'teal' | 'ochre';  // acento discreto do cartão (tokens --tool-* da plataforma; padrão steel)
  accepts: { extensions: string[]; maxFiles: number };  // CFGR700 ['.xlsx']; CT2 ['.xlsx', '.xml', '.zip'] (2.3.0)
  detect(headerSample: string[][]): 'match' | 'maybe' | 'no';   // aviso de arquivo trocado, nunca bloqueia sozinho
  configSchema: ZodType;                // schema próprio
  defaultConfig: unknown;               // config/defaults/<id>.json
  helpAnchor: string;                   // seção do manual (ajuda.html#<id>)
}

interface WorkerModule {                // só no worker; funções puras + estado da sessão
  ingest(files: { name; blob; sheet?: string }[], config, progress): Promise<Reconciliation>;   // sheet: escolhida na tela
  analyze(config, progress): Promise<{ summary: Summary; checks: CheckResult[] }>;
  panel(query): PanelData;              // agregados pequenos
  page(query): { rows; total };         // páginas de até 2.000 linhas
  export(options, progress): Promise<Blob>;
  tables: TableDefinition[];            // colunas e tipos exibidos na tela
}
```

- O protocolo (`src/shared/protocol.ts`) ganha `module: ModuleId` no comando `ingest`; as demais mensagens seguem o
  módulo da sessão. Tipos de painel e de tabela de cada módulo ficam em `src/shared/modules/<id>.ts`.
- Configuração no IndexedDB: chave `analyzerConfig:<id>` (a chave atual `analyzerConfig` é migrada para
  `analyzerConfig:cfgr700` na primeira abertura, sem perda). A cópia de segurança passa a guardar todas as
  configurações e as justificativas, com `schemaVersion` da cópia incrementado e leitura das cópias antigas.
- Invariantes: cada módulo numera os seus com prefixo (`CI-1`, `CI-2`… no `ct2Integrity`); os do CFGR700 mantêm a
  numeração atual.

### 3.1 Contrato implementado (Fases 8 e 9)

O código é a referência (`src/modules/types.ts` e `src/worker/modules/types.ts`):

```ts
// Tela — descritor sem React (o worker também pode importar)
type ModuleDescriptor = AvailableModule | ComingSoonModule;
interface AvailableModule<C> {
  status: 'available'; id: ModuleId; title; shortTitle; description; input; brandSubtitle;
  preview: string | null;                               // Fase 9: selo "Prévia" e aviso enquanto o módulo é parcial
  start: { heading; headingDescription; uploadTitle; uploadDescription; dropTitle; guide };   // tela inicial
  progress: { stages: { id: Stage; label }[]; perFile: number };   // etapas do processamento
  accepts: { extensions: readonly string[]; maxFiles: number }
         | { extensions: 'any'; hint: string; maxFiles: number };   // Fase 15: qualquer arquivo, decidido pelo conteúdo
  helpAnchor: string;                                   // public/ajuda.html#<anchor>
  views: readonly ToolView[];                           // visões, na ordem do trilho (21/12/2026; antes, features)
  landing: View;                                        // onde a análise pronta abre
  config: { defaults(): C; read(input: unknown): ModuleConfigRead<C>; saved: boolean };   // read: ok com warnings? (Fase 15)
  notReady?(config: C): string | null;                  // Fase 15: o que falta na configuração para Analisar (dica), ou null
  detect(sheets: SheetSample[], config: C): 'match' | 'maybe' | 'no';   // Fase 9; nunca bloqueia
}
interface ComingSoonModule { status: 'comingSoon'; id; title; description; input; helpAnchor: null }

// Worker
interface WorkerModule {
  configure(config: unknown): Ingest;                   // valida (lança se inválida) e devolve a ingestão
}
type Ingest = (inputs, post, options) => Promise<{ reconciliation; summary; checks; session: ModuleSession }>;
interface ModuleSession {                               // objeto novo a cada ingestão; nada fica guardado no módulo
  panel(scope, period, cutoffDay): PanelData;
  page(scope, table, filter, sort, offset, limit): { columns; rows; total };   // limit ≤ 2.000 (handler)
  export(options, onProgress): Promise<{ blob; fileName } | { blocked: CheckResult[] }>;
  settings?: { update(settings): PanelSettings };       // atalhos e feriados durante a sessão
  justifications?: { set(items, replace); preview(file) };
}
```

**Decisões de 20/10/2026 em relação ao contrato acima (aprovadas pelo usuário):**
- `module` é **opcional** no `ingest` (ausente = `cfgr700`): os testes que enviam `ingest` sem módulo continuam
  compilando no `npm run build`; a tela sempre envia o campo.
- Leitura e análise numa chamada só (`Ingest`), como o `runIngestion` já faz; um `analyze()` vazio seria código morto.
  A separação entra na Fase 12, com os parâmetros de execução da CT2.
- `page` devolve também as colunas; `export` devolve o nome do arquivo ou o bloqueio por verificação.
- A lista de tabelas continua do lado da tela (`TablesView`); a definição por módulo entra nas Fases 9 e 12.
- `detect()` e o aviso "Este arquivo parece ser…" ficam para a **Fase 9**: o cabeçalho só é lido no worker, então
  precisa de um comando de sondagem; com um único módulo disponível, o aviso não teria para onde mandar. Quando vier,
  `detect` recebe também a configuração salva (os títulos do CFGR700 são configuráveis) e nunca bloqueia.
  **Implementado na Fase 9:** comando `probe` (primeiras 30 linhas de cada aba, lendo só o começo das abas e da
  sharedStrings; nunca responde erro); `detect(sheets, config)` em cada descritor, com a configuração com que a
  análise rodaria (salva, `config.saved`, ou o padrão do módulo); `suggestModule` (`src/modules/registry.ts`) escolhe
  o primeiro outro módulo que reconhece um arquivo que o escolhido não reconhece (`no`). O aviso mantém a lista de
  arquivos ao trocar e nunca impede de analisar.
- **Fase 9:** a tela envia a cada módulo a própria configuração: a salva no computador quando `config.saved` (hoje só
  o CFGR700) ou o padrão do módulo; só a salva pode pedir reprocessamento. As visões que o módulo não oferece
  (`features`) aparecem bloqueadas no menu, e o botão "Exportar planilha" some. Etapas do processamento, passos de
  "Como funciona" e tela de reconciliação são do módulo (`StageProgress` recebe `progress`; a CT2 tem
  `Ct2ReconciliationView`, que reaproveita as partes comuns da do CFGR700).
- Os tipos de painel e de tabela do CFGR700 continuam em `src/shared/protocol.ts`; mudam para
  `src/shared/modules/cfgr700.ts` na Fase 9, com reexportação.
- Configuração: a chave `analyzerConfig` é **copiada** para `analyzerConfig:cfgr700` e mantida como espelho, gravada
  junto em todo salvamento (uma aba com a versão anterior continua com as regras atuais). Detalhes em
  `docs/ARQUITETURA.md`, seção 6.
- Feriados da plataforma: chave `platformConfig`, copiados sem reordenar para `calendar.holidays` da configuração do
  CFGR700, que continua no mesmo esquema (versão 2): o SHA-256 e as diferenças da Rastreabilidade não mudam.
- Cópia de segurança: o campo continua `version` (uma versão anterior leria `schemaVersion` como "Versão undefined"),
  `2` com `platform` (feriados) e, a partir da Fase 10, `3` com `modules` (configuração de cada outro módulo, por id,
  validada e migrada pelas regras do módulo; um id desconhecido é ignorado). As versões 1 e 2 continuam sendo lidas,
  sem os outros módulos (a configuração deles fica como está).
- **Fase 10:** a configuração de cada módulo além do CFGR700 fica na chave própria `analyzerConfig:<id>` (sem chave
  antiga para migrar; `planModuleConfigLoad` em `src/shared/configStorage.ts`): ausente = padrão, sem gravar; versão
  anterior = migrada e regravada; ilegível = padrão com aviso, sem sobrescrever. O comando `ingest` leva `platform`
  (feriados) e `WorkerModule.configure(config, platform)` recebe os dois; o CFGR700 continua com os feriados dentro da
  própria configuração. A tela Configuração tem uma aba por análise com regras salvas e a cópia de segurança abaixo
  (`BackupCard`); a tela de cada módulo além do CFGR700 é achada pelo descritor (`src/app/moduleViews.tsx`), nunca
  pelo id. Mudar a configuração ou os feriados depois da análise oferece reprocessar.
- Imports estáticos nos dois registros: a CSP não muda e nada é buscado depois do carregamento.
- **Fase 12:** comandos `analyze` (reaplica a análise com os parâmetros informados, validados pelo módulo; responde
  `analyzed` com o resumo e as verificações novas) e `segmentPanel` (painel recortado por segmento); `page` aceita as
  tabelas e filtros de cada módulo (`AnyTableId`, `AnyTableFilter`). Na tela, cada módulo tem a sua área de trabalho
  depois da análise (`src/app/modules/<id>/`, contrato em `src/app/modules/workspace.ts`), achada pelo descritor em
  `workspaceOf` (`src/app/moduleViews.tsx`); o `App.tsx` ficou com a casca (arquivos, processamento, barra lateral,
  configuração). As visões oferecidas seguem `features` do descritor.
- **Fase 11:** a parte comum das planilhas fica em `src/worker/export/common/` (aba Rastreabilidade, SHA-256 e diferenças
  da configuração, verificações bloqueantes com confirmação, CI-7 de datas); a mesclagem sobreposta continua barrada
  pelo próprio `XlsxWriter`. A visão Exportação mostra o conteúdo de cada módulo (`ExportContent`).

- **Fase 14 (capacidades opcionais da sessão, CT2):** `ModuleSession` ganha `overview(filter)` (composição da extração
  sob o filtro comum: contagens, origem dos documentos, rotinas, dias e lotes com intervenção manual; resposta pequena,
  sem linhas) e `document(index)` (todas as linhas de um bloco de documento, nos segmentos em que aparece, para o painel
  lateral), com os comandos `overview` e `document` no protocolo (`src/shared/protocol.ts`) e as respostas de mesmo
  nome. `segmentPanel` recebe o **filtro comum** (`Ct2Filter`: segmento, origem, rotina, lote, dia) em vez de só o
  segmento, e `page` aceita `Ct2TableFilter` (o filtro comum mais busca, teste, grupo, intervenção e documento).
  O descritor ganha a visão **Achados** em `features.findings` (CT2: `true`; CFGR700: `false`); o trilho
  (`src/app/rail.ts`, `VIEWS` e `railViews`) fica Reconciliação · Painel · Achados · Tabelas · Justificativas ·
  Exportação, mostrando só o que `features` oferece (a Reconciliação sempre), nunca pelo id do módulo.
  Como as demais, são opcionais: um módulo que não as oferece recebe o erro "não oferecido" do despacho
  (`src/worker/handler.ts`) e a tela não as chama; o filtro comum e os tipos ficam em `src/shared/modules/ct2Integrity.ts`.

- **Fase 15 (Conciliador):** `MODULE_IDS` ganha `reconciliation` (descritor em `src/modules/reconciliation/`,
  configuração em `src/config/reconciliationSchema.ts` e `src/config/defaults/reconciliation.json`, módulo do worker em
  `src/worker/modules/reconciliation/`). Mudanças do contrato, todas opcionais para os outros módulos:
  - `accepts.extensions: 'any'` com `hint`: a área de arquivos (`FileDrop`) aceita qualquer arquivo e mostra a dica no
    lugar das extensões (o spool do Protheus vem como `.##r`/`.__r`); quem decide é o conteúdo (`detect`). Os outros
    módulos continuam filtrando pela extensão.
  - `notReady(config)`: o que o módulo ainda precisa da sua configuração para analisar (Conciliador: um perfil com
    contas). Enquanto não for `null`, o botão Analisar fica desabilitado com essa dica; a casca nunca compara ids.
  - `config.read` pode devolver `warnings` (válido, mas para conferir; no Conciliador, verba em mais de uma conta
    `verbas`), mostrados na aba de Configuração sem impedir salvar.
  - `probe`: cada `SheetSample` traz `format` (`xlsx`, `xml`, `xmlZip` ou `text`). Um arquivo que não é ZIP nem XML é
    lido como **spool de texto** só pelos primeiros 64 KB, normalizados (seção 4.1 de `REGRAS_CONCILIADOR.md`,
    `src/worker/ingest/spoolText.ts`), e só quando traz o identificador `SIGA /<ROTINA>/` (`src/shared/spool.ts`): uma
    amostra sem nome, com as primeiras linhas não vazias (`titles[0]` = a linha inteira) e a linha do identificador.
    Qualquer outro conteúdo segue como antes (resposta `null`).
  - A área de trabalho (`workspaceOf`) só é pedida com uma análise na tela.
  - Ícone `reconcile` (dois lados que se encontram) no `ModuleIcon`.
  - Comando `account` (opcional, só o Conciliador): devolve o detalhe de uma conta do perfil (`ReconciliationAccountDetail`:
    critério, ponte com as linhas de cada parcela, baixa do saldo anterior, texto do critério e achados) para o painel
    lateral da conta; a resposta de mesmo nome leva os dados. Um módulo que não o oferece recebe o erro "não oferecido"
    do despacho.
  - `ExportOptions.conc` (opcional): as justificativas da tela da competência da sessão (`ReconciliationExportOptions`),
    levadas para a planilha; os outros módulos ignoram o campo. `AnyTableFilter` ganha `conc` para os filtros das tabelas
    do Conciliador.
  - Guardas de tipo compartilhadas `isLogSummary` e `isLogReconciliation` (`src/shared/protocol.ts`): o código comum
    estreita o resumo e a reconciliação do CFGR700 pelo formato do objeto, nunca pelo id do módulo.

- **Revisão do fluxo e do layout (decisões do usuário de 25/11/2026):** as três ferramentas têm as mesmas visões —
  **Leitura · Visão geral · Análise · (Justificativas) · Exportação**. Mudanças do contrato:
  - `View` (`src/app/modules/workspace.ts`) passa a `'reading' | 'overview' | 'analysis' | 'justifications' | 'export'`,
    e `features` do descritor a `{ overview, analysis, justifications, export }` (`panel`, `findings` e `tables` saem:
    Achados e Tabelas viraram a Análise). O trilho (`src/app/rail.ts`) segue `features`, nunca o id do módulo; a Leitura
    é de todos.
  - **Leitura:** `RunStatus` (`src/components/ReconciliationParts.tsx`) recebe o resto da tela como filhos: com todas as
    verificações OK, uma linha verde ("Integridade confirmada · N/N verificações OK") que abre os detalhes ("Ver
    detalhes"); com falha ou alerta, o veredito e os detalhes abertos, como antes.
  - **Análise:** `AnalysisLayout` (`src/components/AnalysisLayout.tsx`) é comum: recebe a lista de testes do módulo
    (`AnalysisTest`: chave, código, nome, nível Erro/Alerta/Conferir com aprovação/Informativo, número de linhas que o
    clique abre, texto do número, regra), o selecionado e o que o clique faz; desenha a lista agrupada (os sem
    ocorrência recolhidos), a tabela no centro e o detalhe à direita. `TestSelect` é o filtro **Teste** da barra e
    `TestNote` a linha com a regra do teste escolhido. Cada módulo monta a sua lista com uma função pura
    (`src/app/modules/<id>/analysisTests.ts`): CT2, os testes do quadro; CFGR700, as sinalizações e os resultados da
    análise segregada do período; Conciliador, os códigos de achado do resumo.
  - **Detalhe da linha:** `DetailPane` (`src/components/DetailPane.tsx`) é o diálogo do documento (CT2) e da conta
    (Conciliador): ao lado da tabela em tela larga (`WIDE_QUERY`, 1360 px; diálogo não modal) e por cima em tela estreita
    (modal, foco preso); nos dois, o foco vai ao botão de fechar, Esc fecha e o foco volta a quem abriu.
  - **Comando `tests`** (opcional, só a CT2; `ModuleSession.tests(filter)`, resposta `tests` com `Ct2TestsData`): os
    testes do quadro com, sob o filtro comum, as ocorrências e as linhas de cada tabela que os lista
    (`Ct2TestEntry.tables`: Ocorrências e a tabela do nível), a regra (`CT2_RULES`) e os documentos mistos. É o que a
    lista e o filtro Teste mostram; um módulo que não o oferece recebe "não oferecido" do despacho. O CFGR700 e o
    Conciliador montam a lista com o que já recebem (`panel` e o resumo).
  - **Comando `fields`** (opcional; `ModuleSession.fields(table, column?)`, resposta `fields` com `TableFields`,
    `src/shared/advancedFilter.ts`; 11/12/2026): as colunas que o filtro avançado pode usar numa tabela e, com
    `column`, os valores distintos daquela coluna de texto com as linhas de cada um (`null` quando passa do limite).
    A tabela aplica o filtro avançado recebido em `filter.advanced` (`Ct2TableFilter`); o comando `tests` aceita
    `advanced` (um filtro por tabela) para contar com ele. A CT2 e o Plano de contas oferecem; o componente e o estado da tela são comuns
    (`AdvancedFilterPanel`, `useAdvancedFilters`).
  - A tabela "Exceções" da CT2 aparece na tela como **Ocorrências** (o id `ct2Exceptions` e a planilha não mudam).

- **Segunda revisão do fluxo (decisões do usuário de 26/11/2026):** a Análise não tem mais coluna à esquerda e o detalhe
  da linha abre por cima. Mudanças do contrato (nenhuma no worker, no motor ou na planilha):
  - **Análise:** `AnalysisLayout` passa a ser só o contêiner que ocupa a tela (`top`: um aviso; filhos: a barra e a
    tabela). O teste é um filtro da barra: `TestFilter` (substitui a lista e `TestSelect`) recebe os `AnalysisTest`, o
    escolhido e o que a escolha faz, e desenha o botão "Teste", a lista agrupada por nível (`testGroups`, puro; os sem
    ocorrência atrás de "Mostrar sem ocorrência") e, escolhido, o chip "Remover filtro Teste"; `TestNote` continua a
    linha da regra. `WIDE_QUERY`, `NARROW_QUERY` e `useMedia` saem.
  - **Tabela na tela inteira:** `TablesView` ganha `fill` (a altura que sobra; o shell marca a Análise com
    `data-fill` em `App.tsx` e deixa de limitar a largura a 1400 px), `lead` (primeiros controles da barra: Teste,
    período), `note` (entre a barra e as abas), `tableTools` (controles da tabela ao lado das abas) e `panelChip`
    (esconde o chip do filtro do painel do CFGR700 quando o do teste já o nomeia). `stretchColumns` (puro) alarga a
    coluna de texto mais larga quando a tabela é mais estreita que a tela. Sem `fill` (Justificativas), nada muda.
  - **Detalhe da linha:** `DetailPane` é sempre modal (painel lateral por cima, `DetailPane.module.css`); saem
    `docked` e `classes` (o módulo passa só `bodyClassName`).
  - **Visão geral:** `ResultLevels` (`src/components/AnalysisResult.tsx`) desenha o resultado da análise de qualquer
    módulo a partir dos mesmos `AnalysisTest` (com `onOpen`, ou `null` para um resultado sem tabela). CT2:
    `ct2AnalysisResult` (puro, em `analysisTests.ts`) separa B1, B2 e B3 e diz, para cada teste, a tabela que o
    número abre (a do nível do teste quando ela o lista; Ocorrências nos demais) — o número é o total dela sob o mesmo
    filtro (`tests/unit/ct2Tests.test.ts`). `Ct2OverviewView` ganha `onOpenTest(key, table)`; `PeriodFields` ganha
    `bar` (o período numa linha, na barra da Análise do CFGR700) e perde `compact`; `Ct2Parameters` vira o botão
    "Parâmetros" da barra com o seu painel (sai `compact`); `Ct2FilterBar` troca `extra` por `lead` e `tools`.

- **Plano de contas (25/11/2026):** `MODULE_IDS` ganha `chartOfAccounts` (descritor em `src/modules/chartOfAccounts/`,
  configuração em `src/config/chartOfAccountsSchema.ts` e `src/config/defaults/chart-of-accounts.json`, `saved: false`,
  sem tela de Configuração; worker em `src/worker/modules/chartOfAccounts/`). Mudanças do contrato, opcionais para os
  outros módulos:
  - etapa `transform` em `Stage`; payloads marcados `module: 'chartOfAccounts'` (`isChartReconciliation`,
    `isChartSummary`);
  - `probe`: um texto que é exportação de tabelas do sistema (`0;CT1;CVD`, ou cabeçalho `n;<TABELA>_FILIAL;…`,
    `src/shared/tableExport.ts`) vira uma amostra `text`, como o spool;
  - `features = { overview: true, analysis: true, justifications: false, export: false }` (visões da revisão do fluxo:
    Leitura, Visão geral e Análise, com `TestFilter` montado por `chartAnalysisTests` e o detalhe no `DetailPane`); sem
    a visão Exportação, a área de trabalho pede a exportação (comando `export`) pelo botão da Leitura e da Visão geral;
    a sessão recusa exportar com erro bloqueante mesmo com `confirmFailures`;
  - tabelas `chartAccounts`, `chartCvd` e `chartIssues` em `AnyTableId`, com o filtro do módulo em
    `AnyTableFilter.chart` (`ChartTableFilter`: os filtros da conta da linha, `CHART_ACCOUNT_FILTERS`, valem nas três
    tabelas; `code`, `severity` e `cvdUse` são de cada tabela); `ChartSummary.planCodes` para o painel Filtros; aba
    `Integridade` da planilha com o `TraceSheet` comum; comando `chartAccount` (opcional, só este módulo) com o detalhe de uma
    conta para o painel lateral (`ChartAccountDetail`), resposta de mesmo nome;
  - `XlsxWriter`: fonte padrão da pasta (`defaultFontSize`), nível de tópicos por linha (`row(..., { outlineLevel })`),
    `outline` (`outlineLevelRow` e `summaryBelow`) e `margins` nas opções da aba, e `@` como formato embutido 49. Saída
    dos outros módulos inalterada;
  - ícone `accounts` (hierarquia) no `ModuleIcon`.

- **Fluxo por ferramenta (decisão do usuário de 21/12/2026: "nem todas as ferramentas devem ter a mesma sequência de
  módulos ou navegações"):** substitui, onde diferem, as revisões de 25 e 26/11/2026. Mudanças do contrato:
  - `features` sai do descritor; entram `views` (`ToolView[]`: papel `id`, nome `label`, ícone, dica e `wide`, na ordem do
    trilho; a primeira é sempre a leitura) e `landing` (a visão em que a análise pronta abre). `landingView`
    (`src/app/rail.ts`) abre na leitura quando alguma verificação não passou; observações da leitura (coluna opcional
    ausente, plano de contas não carregado) não seguram o usuário nela.

    | Ferramenta | Visões | Abre em |
    |---|---|---|
    | Log de auditoria | Leitura · Visão geral · Análise · Justificativas · Exportação | Visão geral |
    | Integridade da CT2 | Leitura · Visão geral · Análise · Exportação | Visão geral |
    | Conciliador | Arquivos · Conciliação (23/12/2026: fluxo próprio, exportação num botão) | Conciliação |
    | Plano de contas | Resultado · Contas | Resultado |

  - Diferenças que são de propósito: Justificativas é visão só no Log de auditoria (lista grande, trabalhada em
    sequência); o Conciliador não tem justificativa desde 23/12/2026 (concilia; o papel de trabalho é montado fora) e
    troca, adiciona ou remove arquivo da sessão pela barra dos arquivos (`WorkspaceProps.files`). "Parâmetros" só na
    CT2; Geral/Segregado e Escopo só no Log de auditoria; Plano de contas sem Exportação (nada a escolher).
  - Comando `logDocument` (opcional, só o CFGR700; `ModuleSession.logDocument(scope, index)`, `LogDocumentDetail`): o
    documento de uma linha para o painel lateral. `page` devolve o índice do documento de cada linha em `documents`;
    `fields` recebe também o escopo e o CFGR700 passa a oferecê-lo (filtro avançado).
  - Componentes comuns novos: `ResultHighlights` (os números de destaque do resultado), `ScrollBox` (tabela larga que
    rola dentro do cartão e só então entra na ordem do teclado), `ConfirmDialog`/`useConfirm`, rascunhos
    (`src/app/drafts.ts`, só em memória) e histórico do navegador (`src/app/useHistory.ts`).

## 4. Tela

- **Início da plataforma (Ferramentas):** um ladrilho de aplicativo por módulo (`src/components/ToolHome.tsx`, desde
  11/12/2026: ícone, título, descrição de uma frase, rodapé com código curto e situação "Prévia"/"Em breve", e botão
  pequeno do manual; `highlights` e `input` ficam no descritor, fora do ladrilho); o cartão abre o espaço de trabalho do módulo. O acento do cartão vem do descritor
  (`accent`, uma das cores da plataforma, nunca vermelho), sem comparar ids de módulo. A última usada (chave `lastModule` do store `config`, gravada ao clicar em Analisar) e
  a análise aberta são marcadas na linha. Voltar às Ferramentas mantém a análise; abrir outro módulo a encerra.
- No espaço de trabalho: Arquivos → Processamento → visões do módulo, na sequência que ele declara (`views`), abrindo em
  `landing` (ou na leitura, com verificação que não passou). A trilha no topo mostra "Ferramentas › módulo | arquivos"; o trilho à esquerda mostra só as visões
  oferecidas. Com a análise pronta, a faixa de indicadores-chave vem da função do módulo achada pelo descritor em
  `figuresOf` (`src/app/moduleViews.tsx`; contrato `KeyFigures` em `src/app/modules/workspace.ts`).
- **Uma ferramenta nova na tela** precisa de: código curto (`shortTitle`, 2 a 8 maiúsculas, algarismos ou hífen, para
  caber no trilho de 100 px; testado em `moduleRegistry.test.ts`), título, descrição (uma frase), destaques e arquivo
  esperado (curto, em formato de linha) para o cartão do início, a seção do manual (`helpAnchor`), as visões que
  oferece (`views`, com nomes pela tarefa da ferramenta, e `landing`) e, com a análise pronta, até sete indicadores-chave (`KeyFigures`). Cores, fontes, logo e
  componentes são os da plataforma: a ferramenta não traz marca própria (o `accent` só escolhe uma das cores da
  plataforma).
- Se `detect` disser `no` para o arquivo solto e outro módulo disser `match`, a tela avisa ("Este arquivo parece ser
  … Trocar de análise?", botão "Mudar para …", que mantém a lista) e deixa seguir. (Fase 9; ver 3.1.)
- O que já está em `docs/INTERFACE.md` continua obrigatório para o módulo CFGR700; os comportamentos do novo módulo
  estão na seção 9 de `docs/REGRAS_CT2_INTEGRIDADE.md`.

## 5. Estrutura de pastas (alvo)

```
src/
  shared/modules/index.ts    # MODULE_IDS, ModuleId, DEFAULT_MODULE_ID (Fase 8)
  config/platform.ts         # feriados da plataforma (Fase 8)
  modules/
    registry.ts              # lista de ModuleDescriptor
    cfgr700/module.ts
    ct2Integrity/module.ts   # + views próprias do painel
  worker/
    modules/
      cfgr700/index.ts       # adaptador fino sobre o motor atual (engine/, export/paperwork.ts ficam onde estão)
      ct2Integrity/
        ingest.ts  normalize.ts  aggregate.ts  tests.ts  checks.ts  panel.ts  tables.ts
        export/workbook.ts
  config/defaults/
    ct2.json                 # CFGR700 (não muda)
    ct2-integrity.json       # novo módulo
```

Mover o motor do CFGR700 para `worker/modules/cfgr700/` não é objetivo da Fase 8; pode ser feito depois, isolado, com
os testes como rede de segurança.
