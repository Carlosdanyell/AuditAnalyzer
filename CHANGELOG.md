# Histórico de versões

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/); as versões seguem SemVer.

## [Não publicado]

## [2.14.1] — 2026-12-23

### Conciliador
- **Verba da folha sem integração (F1c) é erro de integração** (D-15, decisão do usuário): a verba esperada que está
  na folha e não foi contabilizada pela integração deixa a conta em "Erro de integração" e conta em "Erros de
  integração", mesmo quando um lançamento manual compensa o valor e a diferença é zero.
- **Mesa mais leve:** quatro indicadores (Competência, Contas, Com diferença, Erros de integração); situação como ponto
  colorido e texto curto na lista e nos arquivos; códigos e valores em Geist com algarismos alinhados; exportação na
  barra de arquivos; itens zerados esmaecidos; achados informativos e tabelas da baixa recolhidos; tabela da conta com a
  altura das linhas.

## [2.14.0] — 2026-12-23

### Conciliador
- **Mesa de conciliação**, com fluxo próprio: **Arquivos · Conciliação**. As contas à esquerda, com o status e a
  diferença (erros e diferenças primeiro); ao centro, a conta aberta com suporte × contábil × diferença, os itens de
  conciliação com os seus lançamentos e os itens a investigar; abaixo, a conferência por chave (só as divergentes, ou
  todas), os lançamentos, o suporte e os achados da conta.
- **Substituir, adicionar ou remover arquivo** sem recomeçar a sessão: a análise refaz na hora e a conta aberta
  continua aberta.
- **Exportar diferenças:** Excel simples com Contas, Itens, Divergencias, Lancamentos e Arquivos, no lugar do papel de
  trabalho amarrado por fórmulas.
- **Retirados:** o texto do critério, as justificativas, a situação do papel de trabalho (`workpaperStatuses`, aceito
  e descartado ao ler um perfil antigo), as visões Contas, Tabelas e Exportação e o painel lateral da conta.

## [2.13.0] — 2026-12-23

### Conciliador
- **Provisões de férias e 13º (Padrão B):** as contas de provisão com o GPER070 ou o GPER090 na sessão são analisadas.
  O esperado é o saldo atual do grupo na coluna da conta; a integração é conferida por filial e linha da ponte
  (provisão do mês, baixa por férias, baixa por rescisão), com os achados B1a a B3 e a ponte do relatório ao razão.
- **Tela:** tabela **Provisões** (totais por filial e do grupo, as 8 colunas); no detalhe da conta, o total do grupo,
  as listas de verbas e o **quadro por filial**; as chaves das provisões também na tabela Integração.
- **Planilha:** aba **Provisoes** com as amarrações P-5 e P-2 por fórmula e as contas de provisão no Resumo, Criterios,
  Integracao e Ponte, amarradas por fórmula ("Confere").
- **Linha de fim** dos relatórios de provisão reconhecida como o Protheus a imprime (emoldurada no TXT, texto do pé da
  página no PDF).
- **Texto do critério** das provisões no padrão do papel de trabalho: créditos e estornos da provisão do mês, saldo
  anterior igual ao do razão, "à verba"/"às verbas".
- Validado com os relatórios reais de 10/2026: as seis contas de provisão sem diferença e iguais ao papel de trabalho.

## [2.12.0] — 2026-12-22

### Integridade da CT2
- **Exportar seleção:** na Análise, um Excel só com as linhas da tabela aberta, com os filtros, os totais conferidos por
  fórmula, os parâmetros e o SHA-256 dos arquivos. A planilha completa continua na Exportação.
- **Totais da seleção:** débito, crédito e diferença das linhas filtradas, por tipo de saldo e moeda.
- **Contas:** tabela com o movimento por conta, centro de custo ou item contábil (filial); a conta abre as linhas dela na
  Base.
- **Conclusão automática** na Visão geral, com o mesmo texto da planilha e o botão de copiar.

### Planilhas exportadas
- **Identidade do AuditAnalyzer** no Excel das quatro ferramentas: logo e nome no topo da aba de resumo (no Plano de
  contas, a aba Integridade) e, no rodapé de impressão de todas as abas, a ferramenta, a versão e a página. As abas de
  dados não recebem logo.
- O Resumo do Log de auditoria passa a imprimir em paisagem, ajustado à largura da página, como os demais.

## [2.11.0] — 2026-12-21

### Navegação
- **Cada ferramenta com a sua sequência de telas**, pela tarefa dela: Log de auditoria — Leitura, Visão geral, Análise,
  Justificativas, Exportação; Integridade da CT2 — Leitura, Visão geral, Análise, Exportação; Conciliador — Leitura,
  Contas, Tabelas, Exportação; Plano de contas — Resultado, Contas.
- A análise **abre no resultado**; abre na Leitura só quando uma verificação falha ou gera alerta.
- O botão **Voltar do navegador** anda pelas telas da ferramenta.
- A Configuração mantém a ferramenta aberta no trilho e na trilha, e os feriados passam para a aba própria **Geral**.
- O aviso "Monte ou importe o perfil…" virou botão que leva à Configuração.

### Proteção do trabalho
- **Justificativa não salva não se perde** ao trocar de tela, de linha ou de conta: fica como rascunho na memória, com
  a marca "Não salva".
- **Confirmação** antes de descartar uma análise, rascunhos ou uma configuração alterada (abrir outra ferramenta, Nova
  análise, Encerrar sessão, Voltar, fechar a aba).

### Log de auditoria
- **Detalhe do documento:** a linha da Análise abre um painel lateral com valores, histórico no log, linhas e a
  justificativa.
- **Filtro avançado** nas tabelas da Análise, o mesmo da CT2.
- O escopo aparece na faixa de indicadores; o resultado da análise destaca os documentos desbalanceados e as exclusões
  e alterações sem justificativa.

### Conciliador
- A justificativa e a situação do papel de trabalho são escritas **no detalhe da conta**; a tabela "Contas do perfil"
  mostra a situação de cada uma e usa a largura toda.

### Plano de contas
- Duas telas; a leitura e os totais do plano ficam juntos em Resultado, e **Baixar planilha** fica no topo.

### Interface
- Escala única de seis tamanhos de fonte (o tamanho no zoom 100% continua o mesmo, com arredondamentos de até 2 px),
  plurais corretos, contraste e áreas de clique maiores, campos de data sem o calendário fora do lugar.
- Celular: menu recolhível, indicadores numa linha com rolagem e telas sem rolagem lateral da página.
- Teclado e leitor de tela: "Ir para o conteúdo", tabelas largas alcançáveis pelo teclado, e Esc fecha o painel lateral
  também logo depois de salvar.

## [2.10.0] — 2026-12-11

### Interface
- **Tamanho padrão menor no computador:** o 100% passa a ser o antigo 80% (o tamanho em que a ferramenta vinha sendo
  usada em telas pequenas). Todos os níveis acompanham, e entra o nível 150% no topo. O zoom escolhido antes é mantido
  com o mesmo tamanho na tela (80% de antes aparece como 100%). No celular (janela com menos de 768 px), o tamanho
  continua o das folhas de estilo. Painéis laterais e listas que dependem da largura da janela acompanham o zoom.

## [2.9.1] — 2026-12-11

### Plano de contas
- **Filtro avançado** nas tabelas da Análise (Plano de contas, Vínculos CVD e Ocorrências), o mesmo da CT2: condições
  sobre qualquer coluna, com E e OU, contagem antes de aplicar, filtros salvos; soma com os filtros das contas e a
  busca por E; cada tabela guarda o seu.

### Integridade da CT2
- **Detalhe do lançamento sem redundância:** cada informação aparece uma vez. Saem os blocos Identificação (repetia o
  título) e Origem das linhas (repetia a etiqueta), a etiqueta de linhas (a contagem fica ao lado da tabela) e as
  colunas de origem e B1 da tabela por segmento. Com um segmento, os valores aparecem como números (débito, crédito
  e a diferença só se houver); com mais de um, a tabela. Achados só quando há. Na tabela de linhas, só as colunas que
  dizem algo no documento (entidades com valor, rotina com mais de uma, origem quando as linhas diferem).

## [2.9.0] — 2026-12-11

### Integridade da CT2
- **Filtro avançado** nas tabelas da Análise, num painel à parte (como o filtro do browse do sistema): condições sobre
  qualquer coluna da tabela — na Base, também as demais colunas da extração e as colunas Sim/Não dos testes —, com E e
  OU dentro de cada grupo e entre os grupos (um nível de parênteses). Operadores por tipo: igual, diferente, contém, não
  contém, começa com, na lista (com os valores da coluna e as linhas de cada um), vazio, não vazio; para valor, número e
  data, maior, menor, entre. Mostra a expressão por extenso e quantas linhas passam antes de aplicar; soma com os
  filtros da barra por E; cada tabela guarda o seu; o filtro Teste conta com ele. Filtros podem ser salvos com nome no
  navegador (só a definição, nunca dados).
- **Motivo do I1 (tipo de lançamento incoerente com as contas)** cita só o que o tipo contraria: "Tipo Credito sem
  conta C" em vez de "Tipo Credito com conta D (vazio) e conta C (vazio)" — no crédito, a conta D vazia é o esperado.
  Débito: "sem conta D" e/ou "com conta C …"; Crédito: "sem conta C" e/ou "com conta D …"; Partida Dobrada: a conta que
  falta; continuação de histórico: a conta ou o valor que não deveria ter; tipo fora das listas: "não reconhecido".
  Mesmo texto no painel, no detalhe do lançamento e na coluna Motivo da aba Excecoes (por fórmula, pt e en).
- **Motivo do I3a** nomeia o lado de cada entidade ("CC D CC01, C CC02") em vez da seta ("CC CC01 → CC02"), que se
  lia como alteração de valor.

### Interface
- **Linha selecionada destacada** em todas as tabelas: a linha clicada (ou aberta com Enter) fica marcada enquanto o
  detalhe está aberto e depois de fechá-lo; outra tabela, filtro ou ordenação tira o destaque.
- **Explicações longas recolhidas** em "Saiba mais" (abre com um clique ou pelo teclado): no filtro avançado, no quadro
  de contas e no razão do Conciliador e nos totais da leitura da CT2, como já era na Visão geral da CT2. Avisos e erros
  continuam visíveis.

## [2.8.0] — 2026-12-01

### Integridade da CT2
- **Novo teste C6 — conta fora do plano de contas** (Alerta, com o plano carregado junto com a extração): o lado do
  lançamento cuja conta não está no plano vira exceção, porque o plano está desatualizado ou houve lançamento em conta
  inválida. Antes era só um aviso na Leitura. Motivo "Conta D … fora do plano de contas"; na planilha, por fórmula, com
  o quadro de testes e o Resumo amarrados.
- Configuração na versão 6: a salva recebe o C6 ligado, como Alerta.

## [2.7.2] — 2026-11-30

### Correções
- **Campos de data dos filtros** (Período e Dia da CT2, Início existência do Plano de contas, período e data de corte
  do CFGR700): o navegador informa o ano dígito a dígito (0002, 0020, 0202…) e o campo era apagado ou voltava à data
  anterior enquanto o ano era digitado. Agora o campo guarda o que é digitado e só aplica a data completa.

### Integridade da CT2
- **E3 (tipo de saldo diferente do esperado) passa a Info** por padrão: durante o mês a extração pode ter o tipo 1 e
  outros (pré-lançamentos); no fechamento se espera só o tipo 1. As linhas ficam no grupo Informativo, fora das
  exceções e da aba Excecoes; o motivo diz "no fechamento, esperado 1". A severidade continua editável.
- Configuração na versão 5: a salva com o E3 no padrão antigo (Alerta) é migrada para Info; Erro é mantido.

### Interface
- **Largura das colunas** ajustável em todas as tabelas, como no browse do sistema: arrastar a borda do cabeçalho,
  setas pelo teclado, duplo clique para a largura automática e "Larguras automáticas" para desfazer todas (nesta
  sessão; a planilha não muda).
- **Zoom da interface** na barra de status (70% a 125%), lembrado neste computador: para telas pequenas, sem depender
  do zoom do navegador.

## [2.7.1] — 2026-11-30

### Plano de contas: filtros, detalhe da conta e aba Integridade
- Análise: barra de filtros como a da CT2, com o painel **Filtros** em quatro grupos (hierarquia e conta,
  classificação, plano referencial, controles e datas), etiquetas removíveis, "Limpar filtros" e a busca. Os filtros
  valem para as três tabelas (Plano de contas, Vínculos CVD, Ocorrências) e continuam ao trocar de aba.
- Botão **Baixar planilha** também na barra da Análise.
- Detalhe da conta reorganizado: cabeçalho com código, descrição e etiquetas (tipo, nível, situação, natureza, erros e
  alertas), a estrutura clicável e blocos Identificação, Classificação, Situação e datas, Controles de lançamento,
  Plano referencial, Erros e alertas e Contas abaixo.
- Planilha: nova aba **Integridade** com a versão e os detalhes da ferramenta, o arquivo lido (SHA-256), a
  reconciliação das linhas e todas as verificações. A aba do plano não muda (equivalência com a referência mantida).

### Integridade da CT2: detalhe do documento reorganizado
- Mesmos princípios do detalhe da conta, com as peças comuns (`DetailParts`): etiquetas de resumo (origem,
  "Débito = crédito" ou "Desbalanceado (B1)", linhas, linhas com achado), blocos Identificação e Origem das linhas
  (contadores), totais por tipo de saldo e moeda com a **diferença**, os **achados reunidos** (código, teste, motivo e
  "linha N", que leva à linha na tabela) e as linhas sem as faixas de motivo intercaladas. Nada muda no worker.

## [2.7.0] — 2026-11-30

### Plano de contas
- Quarta ferramenta da plataforma (`chartOfAccounts`, código `CT1`): lê o CSV do plano de contas exportado do Protheus
  (tabelas CT1 + CVD; ANSI ou UTF-8; campos pelo nome do cabeçalho), valida (erros bloqueantes E01–E07, alertas
  A01–A09, cada um com a conta e a linha do arquivo) e gera a planilha "Doc-01-Plano de Contas": uma aba, contas
  sintéticas destacadas, descrição recuada pelo nível, estrutura de tópicos com o botão na linha sintética, códigos como
  texto e datas sem fuso. Sem nenhum parâmetro: importar o CSV, conferir a análise e baixar a planilha; com erro
  bloqueante ela não é gerada.
- Visões da plataforma, como a CT2 e o Conciliador: Leitura, Visão geral (indicadores, contas por nível e por natureza
  SPED, maiores grupos), Análise (as validações no filtro Teste; tabelas Plano de contas, Vínculos CVD e Ocorrências) e
  o painel lateral da conta (estrutura, colunas, linha do arquivo, CVD, erros e alertas, contas abaixo). Cada número
  abre a Análise com exatamente aquelas contas. Planilha pelo botão "Baixar planilha" da Leitura e da Visão geral.
  Conferido em 30/11/2026 com o arquivo real: números de controle, amostras e 0 divergências célula a célula com a
  planilha de referência.
  Regras em `docs/REGRAS_PLANO_DE_CONTAS.md`.
- Gerador XLSX: fonte padrão da pasta, nível de tópicos por linha, `summaryBelow`, margens e o formato `@` embutido.
- Sondagem da tela inicial reconhece exportações de tabelas do sistema (`0;CT1;CVD`).
- Teste local de equivalência com a planilha de referência (`tests/local/chartOfAccounts.test.ts`).

## [2.6.1] — 2026-11-26

### Análise e Visão geral, segunda revisão (26/11/2026)
- Análise: sem a coluna da esquerda nas três ferramentas. O teste virou um filtro da barra: o botão **Teste** abre a
  lista agrupada por nível (Erro, Alerta, Conferir com aprovação, Informativo), com o número de linhas de cada um e os
  sem ocorrência em "Mostrar sem ocorrência"; funciona pelo teclado. O teste escolhido aparece como etiqueta removível
  e a regra numa linha abaixo da barra ("Tirar o filtro de teste" continua).
- A tabela ocupa toda a largura e a altura que sobra na tela (cabeçalho fixo, rolagem por dentro); acima dela, no
  máximo duas linhas: a barra de filtros e as abas com o número de linhas. Tabela mais estreita que a tela é alargada
  pela coluna de texto mais larga. As fontes não mudaram.
- CT2: "Parâmetros da execução" e "Reaplicar os testes" no botão **Parâmetros**, no fim da barra. CFGR700: o período
  é um campo da barra; a sinalização sem tabela mostra o seu texto quando escolhida.
- Detalhe da linha (documento da CT2, conta do Conciliador): painel lateral por cima da tabela em qualquer largura
  (cerca de 60% da tela; a tela inteira no celular), fundo escurecido, foco preso; Esc, clique fora ou o botão de
  fechar devolvem o foco à linha. A tabela não muda mais de tamanho.
- Visão geral da CT2 na ordem de importância: **Resultado da análise** primeiro (documentos, lotes e dias
  desbalanceados em destaque e os testes com ocorrência por nível, cada número abrindo a Análise filtrada por ele),
  depois **Intervenção manual** (origens, lotes com intervenção, % do débito em linhas manuais), **Valores por
  segmento**, os gráficos e a tabela de lotes; as linhas de histórico viraram uma nota de rodapé.
- Visão geral do CFGR700: o **Resultado da análise** logo depois do período (sinalizações que exigem ação e exceções da
  fase Postado em destaque, Informativo recolhido). Conciliador: os **achados por gravidade** abaixo das contas.
- Sem mudança no worker, no motor ou na planilha. Contrato em `docs/MODULOS.md`; comportamentos em
  `docs/INTERFACE.md`.

### Corrigido
- Painel do documento da CT2: a tabela "Por tipo de saldo e moeda" aparecia sem altura (vazia).

## [2.6.0] — 2026-11-26

### Fluxo das ferramentas: Leitura, Visão geral, Análise e Exportação (25/11/2026)
- As três ferramentas têm as mesmas visões: **Leitura** (antes Reconciliação), **Visão geral** (antes Painel),
  **Análise** (Achados e Tabelas juntos), **Justificativas** (CFGR700 e Conciliador) e **Exportação**.
- Leitura: com tudo conferindo, uma linha verde com "Ver detalhes"; com falha, os detalhes abertos. O quadro de testes
  da CT2 saiu da Leitura (está na Análise).
- Visão geral: sem repetir a faixa de indicadores-chave (CFGR700: sem os cartões por categoria; CT2: lançamentos,
  documentos e lotes só com filtro).
- Análise: à esquerda, os testes (CT2), as sinalizações e os resultados da análise segregada (CFGR700) ou os códigos de
  achado (Conciliador), em grupos Erro, Alerta, Conferir com aprovação e Informativo, cada um com o número de linhas
  que abre; os sem ocorrência recolhidos. Clique ou filtro **Teste** filtram a tabela; a regra aparece numa linha. No
  centro, as tabelas (CT2: Ocorrências, a antiga Exceções, primeiro); à direita, em tela larga, o documento (CT2) ou a
  conta (Conciliador) da linha escolhida; em tela estreita, por cima.
- Worker: comando `tests` (CT2) com as linhas de cada tabela por teste sob o filtro comum. Contrato em
  `docs/MODULOS.md`; comportamentos em `docs/INTERFACE.md`.

### Conciliador: perfil montado na tela e leitura de PDF
- Configuração → Conciliador: o perfil de contas pode ser montado campo a campo (contas, verbas com sinal, conta de
  líquido a pagar, verbas de baixa e classes de lote), além de importado e exportado em JSON. **Baixar modelo do
  perfil** traz um exemplo sintético de cada tipo de conta.
- A folha (GPER040) e o razão (CTBR400) também são lidos em **PDF**, com o mesmo resultado do TXT (regras 3.3 e 3.4 de
  `docs/REGRAS_CONCILIADOR.md`). O PDF é lido pelo pdf.js (`pdfjs-dist`, Apache-2.0, licença em `public/licencas`),
  carregado só quando um PDF é recebido e executado no worker do próprio app, sem rede e sem mudar a
  Content-Security-Policy. Um PDF fora da grade do relatório para a leitura (V-1); o mesmo relatório em formatos
  diferentes é conferido (V-3).
- Configuração das provisões (Fase 16, etapa 1): contas de provisão no perfil e marcador de fim dos relatórios
  GPER070/GPER090 (`provisionReports.endMarker`, opcional). Os relatórios de provisão são reconhecidos, mas a análise
  das provisões (Padrão B) chega na Fase 16 (versão 2.7.0): a conta de provisão aparece como não analisada, com o
  motivo.

## [2.5.0] — 2026-11-24

### Tela mais limpa e filtros novos na CT2 (25/11/2026)
- Início: cartões das ferramentas mais curtos (título, uma frase, destaques curtos, linha "Lê" compacta, marcas de
  situação discretas, "Abrir"), três lado a lado em tela larga, com um acento próprio de cada ferramenta (`accent` do
  descritor). Textos dos descritores encurtados.
- Integridade da CT2: barra de filtros compacta com o botão "Filtros" (contagem dos ativos), os chips e, em Tabelas, a
  busca; o painel de filtros agrupa os campos e ganha **Período** (de/até), **Conta** (débito ou crédito, exata ou
  "Começa com") e **Valor** (mínimo e máximo, em centavos a partir do texto pt-BR). Conta e valor olham a linha, como a
  rotina: Lotes e Dias os ignoram e os achados de lote e de dia saem da contagem. Regras em
  `docs/REGRAS_CT2_INTEGRIDADE.md`, seção 9.
- Tabelas: linha de resumo (linhas e filtros em vigor), números em Geist Mono alinhados à direita, zebra mais leve,
  densidade Confortável/Compacta lembrada no computador (chave `uiTableDensity`), "Colunas" para mostrar ou ocultar
  colunas na tela, histórico longo inteiro ao passar o mouse ou com o foco na linha, estado vazio mais limpo.
- Painel e Achados: indicadores em blocos, menos bordas e explicações secundárias em "Saiba mais".

### Conciliador (prévia): folha de pagamento, Padrão A
- Terceira análise da plataforma (`reconciliation`): confronta o relatório de origem da folha (GPER040, em TXT do spool)
  com o razão analítico (CTBR400, em TXT ou XML), conta a conta, com o perfil de contas importado na Configuração
  (verbas de cada conta, conta de líquido a pagar, verbas de baixa). Regras em `docs/REGRAS_CONCILIADOR.md`.
- Os arquivos são reconhecidos pelo conteúdo, com qualquer extensão (o spool vem como `.##r` ou `.__r`); razão real e
  pré-lançamento da mesma conta são combinados, e dois meses seguidos são aceitos.
- Conferências da leitura bloqueantes: totais da folha (L), razão (R), tipos de saldo (T) e o mesmo relatório em dois
  arquivos (V-3), com SHA-256 de cada arquivo.
- Motor: esperado por conta; integração (F1a–F1e) em valores absolutos, com toda linha de integração conferida com a
  folha; baixa do saldo anterior (F3) por combinação exata; ponte do saldo contábil; situação sugerida por conta,
  incluindo "Sem diferença — conferir alertas". Sem limite de materialidade: qualquer diferença é sinalizada.
- Telas: Reconciliação, Painel, Achados, Tabelas, painel lateral da conta, Justificativas e Exportação.
- Planilha amarrada por fórmulas (Resumo, Criterios, Folha_Escopo, Folha_Filial, Integracao, Razao, Ponte,
  Rastreabilidade), com "Confere" por conta quando a ponte fecha e a integração bate com a folha e o razão.
- Contrato dos módulos: arquivos de qualquer extensão (`extensions: 'any'`), `notReady(config)`, avisos da configuração
  (`warnings`), sondagem de spool de texto, comando `account` e `ExportOptions.conc`.
- Fora desta versão: provisões (Padrão B) e leitura de PDF (Fase 16); razão em `.xlsx` não é lido.

## [2.4.0] — 2026-11-18

### Início da plataforma em cartões
- Cada ferramenta ganha um cartão com ícone próprio (prancheta de auditoria no CFGR700, balança de débito e crédito na
  CT2), destaques do que ela responde, o arquivo esperado e o botão "Abrir"; lado a lado na tela larga, um por linha
  no celular, nos temas claro e escuro.

## [2.3.0] — 2026-11-18

### Integridade da CT2: testes contra o plano de contas (C1–C5)
- O plano de contas (exportação da CT1) pode ser carregado junto com a extração, em `.xlsx` ou XML; é reconhecido
  pelo cabeçalho e fica só na memória da análise, com o SHA-256 na Reconciliação e na Rastreabilidade.
- Cada lado do lançamento é conferido contra o cadastro da conta: **C1** centro de custo obrigatório não informado;
  **C2** item contábil (filial) obrigatório não informado; **C3**, **C4** e **C5** centro de custo, item ou classe de
  valor informados em conta que não aceita. Alerta por padrão, com o motivo de cada ocorrência (ex.: centro de custo no
  débito e ausente no crédito obrigatório).
- Reconciliação: cartão do plano de contas, verificação CI-11 "Plano de contas legível" (alerta) e a lista das contas
  da extração que não estão no plano.
- Planilha: aba PlanoContas, colunas de C1–C5 por fórmula na Base, quadro de testes, Excecoes com o motivo.
- Configuração versão 4 (migração automática das anteriores e das cópias de segurança).

### Integridade da CT2: leitura do XML gerado pelo Protheus
- A ferramenta lê a extração no XML que o sistema grava (formato XML Spreadsheet 2003), sem a conversão para `.xlsx`,
  e também esse XML dentro de um `.zip`. O formato é reconhecido pelo conteúdo; o resultado é o mesmo do `.xlsx`
  (conferido com uma extração real, em XML, em `.zip` e convertida para `.xlsx`).
- Integridade do XML: SHA-256, XML bem formado e arquivo completo até o fim da planilha (sem ZIP não há CRC32); um
  arquivo cortado não é analisado. No `.zip`, CRC32 e tamanho de cada entrada, como no `.xlsx`.
- A Reconciliação mostra o formato de cada arquivo; a Rastreabilidade da planilha ganha a coluna "Formato".
- Um ano em XML (~340 mil linhas, ~2,4 GB) é lido em cerca de 50 s, com ~90 MB de memória no worker.

## [2.2.0] — 2026-11-11

### Integridade da CT2: painel de composição, Achados e subtipos de I3 e I4 (Fase 14)
- **Testes mais específicos.** "Mesma conta no débito e no crédito" (I3) agora distingue a reclassificação entre
  centros de custo, itens ou classes de valor (I3a, informativo) do lançamento sem efeito contábil (I3b, alerta). A
  diferença entre "Valor" e "Valor Moeda1" (I4) vira três testes: valor alterado depois da geração (I4a, informativo,
  para conferir com o documento de aprovação), "Valor Moeda1" não preenchido em linha manual (I4b, informativo) e em
  linha não manual (I4c, alerta). A rotina manual deixa de gerar uma exceção por linha.
- **Novas colunas opcionais** da extração: centro de custo, item e classe de valor, de débito e de crédito. Sem elas,
  toda mesma conta cai em I3b, e a tela e a planilha avisam.
- **Origem do documento:** Automático, Manual, Misto (automático com linha manual) ou Não identificado, pelos códigos
  de "Lcto Manual?" das linhas. Lote com intervenção manual é o que tem ao menos um documento Manual ou Misto.
- **Painel** passa a mostrar a composição da extração: lançamentos (linhas com valor) e linhas de continuação de
  histórico, documentos por origem, lotes com intervenção manual, débito por segmento e % em linhas manuais, barras por
  rotina e por dia (dias não úteis marcados) e a lista dos lotes com intervenção manual.
- **Achados**, visão nova, separa o que verificar: exceções (Erro e Alerta) com o motivo de cada ocorrência, "Conferir
  com documento de aprovação" (I4a e documentos mistos), informativos, testes sem ocorrência, documentos
  desbalanceados e maiores documentos. A matriz de amarração passou para a Reconciliação.
- **Painel lateral do documento:** clicar num documento mostra as linhas com contas, entidades, "Valor Moeda1",
  "Lcto Manual?", marcas dos testes e motivo, com "Ver na Base".
- **Filtros comuns** a Painel, Achados e Tabelas: segmento, origem, rotina, lote e dia, como chips removíveis; clicar
  num gráfico ou num número cria o filtro. O filtro que não se aplica a uma tabela aparece esmaecido.
- **Tabelas:** Documentos ganha "Origem do documento"; Lotes, "Documentos manuais" e "Documentos mistos"; Exceções,
  contas, entidades, valores, histórico, rotina, "Lcto Manual?", motivo e grupo.
- **Planilha exportada:** colunas de entidade e dos testes novos na Base; "Origem do documento" em Documentos;
  "Documentos manuais", "Documentos mistos" e "Intervenção manual?" em Lotes; contexto, "Motivo" e "Grupo" em
  Excecoes (que lista as exceções e o grupo "Conferir com aprovação"); bloco "Composição por origem" no Resumo; nomes
  `P_COD_MANUAL` e `P_COD_AUTO` na Critérios. Tudo por fórmula; o limite continua em 600.000 linhas.
- **Configuração migrada sozinha** (versão 3): o liga/desliga do I3 e do I4 antigos passa para os novos testes, com as
  severidades padrão; cópias de segurança antigas são restauradas do mesmo modo.

## [2.1.0] — 2026-10-30

A Integridade da CT2 deixa de ser prévia: conferida no Excel com uma extração real de nove meses (matriz de
amarração toda "OK" e quadro de testes todo "Confere").

### Um ano numa exportação da Integridade da CT2
- A planilha amarrada aceita até 600.000 linhas (antes, 300.000): um ano de uma extração típica, com folga. Depois de
  300.000 linhas a Base continua nas abas "Base (2)", "Base (3)"…, sempre no início de um dia; todas as colunas e
  todas as fórmulas são mantidas e a matriz, o quadro de testes, as exceções e o perfil somam todas as abas.
- Documentos ganha a coluna "Aba da Base" quando a Base ocupa mais de uma aba.

### Escolha da aba a analisar
- Arquivo com mais de uma aba ganha o campo "Aba" na lista de arquivos ("Automática" ou uma aba), nas duas análises.
- Se mais de uma aba parece ser da análise na escolha automática, a tela pede a escolha em vez de dar erro.

## [2.0.0] — 2026-10-30

O AuditAnalyzer passa a ser uma plataforma de ferramentas: o log de auditoria (CFGR700) continua igual e ganha a
companhia da **Integridade da CT2**, em prévia até a conferência com extrações reais. Nova interface (console),
nova logo e cópias de segurança da 1.0.0 restauradas sem perda.

### Nova interface: console corporativo
- Trilho azul-marinho estreito com ícone e rótulo em cada item, marca vermelha na visão ativa e contagem das
  verificações bloqueantes; topo com a trilha e as ações; faixa de indicadores-chave da análise (linhas, documentos,
  achados e período; no CFGR700, pelo escopo escolhido); barra de status com o aviso de privacidade, a versão, a
  autoria e o tema.
- Início das ferramentas como uma lista com colunas (código, descrição, arquivo esperado, situação), no lugar dos
  cartões.
- Cores azul-marinho, azul-aço e vermelho só para marcas; superfícies planas com cantos pequenos, sem sombras nem
  ícones em ladrilho; contraste do texto secundário reforçado.
- Nova logo, o "tique de auditoria" (linhas do razão e o tique vermelho de item conferido), no trilho e no favicon;
  ela vale para a plataforma inteira, que deve receber outras ferramentas (por exemplo, conciliações).
- Fontes Sora, Geist e Geist Mono servidas pelo próprio app (licença SIL OFL, nada baixado de fora); números com
  algarismos tabulares.

### Integridade da CT2: painel e tabelas (Fase 12, docs/REGRAS_CT2_INTEGRIDADE.md, seção 9)
- Painel com seletor de segmento (tipo de saldo e moeda), indicadores, quadro de testes em que cada número abre a
  tabela com exatamente aquelas linhas, documentos desbalanceados com a compensação, os 10 maiores documentos, perfil
  e matriz de amarração.
- Parâmetros da execução no painel: alterar e reaplicar os testes em segundos, sem reler os arquivos; o painel, as
  tabelas e a planilha seguem os parâmetros em vigor.
- Tabelas Documentos, Lotes, Dias, Exceções e Base (colunas mapeadas e de teste, com a opção de todas as colunas),
  com busca, ordenação e segmento.
- Por dentro: cada análise tem a sua área de trabalho (o `App.tsx` ficou com a casca); a tela do CFGR700 não mudou.

### Integridade da CT2: planilha amarrada por fórmulas (Fase 11, docs/REGRAS_CT2_INTEGRIDADE.md, seção 7)
- Exportação disponível na prévia, em português e inglês: Resumo (indicadores por tipo de saldo e moeda, matriz de
  amarração, quadro de testes, documentos desbalanceados, conclusão automática), Criterios (parâmetros editáveis como
  nomes definidos), Documentos, Lotes e Dias somados por bloco, Excecoes confirmadas na origem, Perfil, Base com as
  colunas de teste e Rastreabilidade.
- Mudar um parâmetro na planilha (tolerância, período, tipo de saldo, moeda, limite de linhas) recalcula testes e
  status como a ferramenta.
- Exceções acima do limite de linhas do Excel continuam em outra aba. Até 300.000 linhas por exportação (acima disso
  o recálculo não é viável): a tela avisa e pede para dividir a extração.
- Nome do arquivo com o primeiro e o último mês quando a extração tem mais de um mês.

### Integridade da CT2: motor e quadro de testes, em prévia (Fase 10, docs/REGRAS_CT2_INTEGRIDADE.md)
- Aglutinação por documento, lote e dia dentro de cada tipo de saldo e moeda, em centavos, e os testes de
  balanceamento (B1–B5, com a compensação pelo documento vizinho), de consistência da linha (I1–I5), de estrutura
  (E1–E6) e de perfil (P1–P4).
- Quadro de testes na reconciliação: ocorrências de cada teste e resultado de B4, P1–P4; testes sem ocorrência
  recolhidos.
- Novas verificações: débito e crédito iguais em todos os níveis (CI-3), exceções conferidas com as marcas (CI-5) e
  contagens de documentos, lotes e dias (CI-6), bloqueantes; colunas opcionais (CI-9) e período (CI-10), alertas.
- Configuração da CT2 editável e salva neste computador: cada teste ligado ou desligado com a severidade, parâmetros
  padrão e códigos do Lcto Manual?; aba por análise na tela Configuração.
- Cópia de segurança versão 3, com a configuração da CT2; as versões anteriores continuam sendo restauradas.
- Extrações com mais de um mês: o período da análise cobre todos os meses lidos e aparece na tela, com a quantidade
  de meses.

### Interface: plataforma de ferramentas, menos ruído
- Início com um cartão por ferramenta; a ferramenta abre o próprio espaço de trabalho. A análise continua aberta ao
  voltar às Ferramentas e termina ao abrir outra ferramenta (substitui "Trocar análise").
- Barra lateral enxuta (só as visões da ferramenta aberta, tema como ícone) e topo com trilha e título numa linha.
- Verificações e sinalizações OK recolhidas; quadros de consulta do painel recolhidos com o status no título.
- Visual neutro (sem gradientes e brilhos) e animações curtas só onde dão retorno; números do painel não são mais
  animados.

### Integridade da CT2: leitura, em prévia (Fase 9, docs/REGRAS_CT2_INTEGRIDADE.md)
- Nova análise disponível como **prévia**: lê uma ou mais extrações da tabela CT2 (cabeçalho localizado pelos títulos
  nas primeiras 30 linhas, aliases `CT2_*`, códigos como texto, valores em centavos, datas do Excel ou `dd/mm/aaaa`),
  confere SHA-256, CRC32 e tamanho, reconcilia as linhas de cada arquivo e mostra linhas, documentos, lotes, dias e
  débito e crédito por tipo de saldo e moeda.
- Verificações bloqueantes: linhas da extração conferidas (CI-1), base em blocos contíguos (CI-2) e valores legíveis
  (CI-4, com as primeiras linhas com problema de cada arquivo). Painel, tabelas e exportação chegam na Fase 10.
- Aviso na tela inicial quando um arquivo parece ser de outra análise, com a troca mantendo a lista de arquivos.
- Leitura de extrações largas: colunas em blocos fixos e compactadas (textos quase todos distintos guardados como
  bytes), strings compartilhadas decodificadas item a item e atalho do parser para a célula usual (o CFGR700 também
  usa o atalho, com saídas idênticas). 1,3 milhão de linhas sintéticas em ~56 s, pico de 220 MB.
- Ajuda: seção da Integridade da CT2.

### Plataforma de módulos (Fase 8, docs/MODULOS.md)
- Tela inicial com o seletor de análises: Log de auditoria (CFGR700), marcado por padrão, e Integridade da CT2
  ("Em breve"). A última análise usada volta marcada; o nome da análise aparece no topo; **Trocar análise** encerra a
  sessão e volta ao seletor (**Nova análise** continua mantendo os arquivos).
- Processamento: o comando `ingest` informa a análise; o worker despacha para o módulo por um registro, com uma
  sessão nova por ingestão. O CFGR700 roda pelo mesmo motor, sem mudança de resultado, painel ou planilha.
- Configuração por análise no IndexedDB (`analyzerConfig:cfgr700`), migrada da chave da versão 1.0.0 sem perda; a
  chave antiga continua gravada como espelho. Os feriados passam a valer para todas as análises (`platformConfig`),
  com o mesmo hash de configuração na Rastreabilidade.
- Cópia de segurança versão 2, com os feriados da plataforma; as cópias feitas pela versão 1.0.0 continuam sendo
  restauradas.
- Ajuda: seção "Escolher a análise"; o manual do CFGR700 agrupado sob a âncora `#cfgr700`.
- Especificação do módulo Integridade da CT2 (`docs/REGRAS_CT2_INTEGRIDADE.md`) com as decisões do usuário sobre o
  limite de linhas por documento (`MV_NUMLIN`), "Lcto Manual?", usuário em "Origem" e a separação da análise por tipo
  de saldo e moeda.

### Análise segregada por tipo de saldo (seção 13 de REGRAS_CFGR700.md)
- Especificação: nova seção 13 e decisões registradas; invariantes 12 a 15 na seção 11.
- Motor: tipo de saldo (CT2_TPSALD) no momento de cada evento, com a fonte (Direta, Reconstruída, Não determinado),
  reconstruído sempre sobre a base consolidada; fases Pré-lançamento (9), Efetivação, Postado (1), Outro tipo de saldo
  e Não determinado; exceções da fase Postado (1), reabertura e eventos após reabertura, marcações "Efetivação com
  alteração de conteúdo" e "Ordem no mesmo segundo"; segregação de funções por documento. O modo Geral não muda.
- Verificações: soma das fases, fase Efetivação com `9 → 1` e tipo de saldo não presumido (bloqueantes); exceções da
  fase Postado (1) (alerta).
- Painel: seletor Geral / Segregado; categorias por fase com total igual ao modo Geral, eventos por fase e operação,
  exceções em destaque, segregação de funções, orientação para eventos não determinados e limitações. Nova tabela
  "Tipo de saldo" (uma linha por evento) e filtro por fase nas tabelas abertas pelo painel.
- Planilha: aba Segregacao, quadro "8. Análise por tipo de saldo" no Resumo (fórmulas), colunas de segregação de
  funções e colunas auxiliares "Fase" e "Exceção em saldo 1?" em Documentos e Base_Linhas, regras e limitações na aba
  de critérios (português e inglês).
- Importação de justificativas lê só as abas que usa.
- Rodapé: linha de autoria abaixo da versão.
- Verificações da reconciliação com nomes e mensagens em linguagem direta: o que foi conferido, o que foi encontrado e,
  quando houver problema, onde ver e o que fazer. Regras, níveis e resultados não mudam.
- Testes: casos sintéticos da seção 13, regressão do modo Geral contra o registro anterior à mudança e teste de ponta
  a ponta do seletor.

## [1.0.0] — 2026-09-27

Primeira versão para uso da contabilidade.

### Leitura (Fase 1)
- Leitura em fluxo do `.xlsx` do CFGR700 (ZIP com acesso aleatório, descompressão nativa, XML em partes) e
  armazenamento colunar; SHA-256 de cada arquivo, CRC32 e tamanho de cada parte, reconciliação das linhas do relatório.

### Motor (Fase 2)
- Eventos, estado final de cada registro, critério de corte das alterações (efetivação 9 → 1 e carimbo de usuário
  descartados), documentos, balanceamento, base parcial e invariantes, para cada arquivo e no consolidado.

### Painel e tabelas (Fase 3)
- Painel por período (atalhos, datas livres, atalhos próprios), data de corte, competência, sinalizações, feriados e
  movimento diário; tabelas virtualizadas com busca, ordenação e filtros vindos do painel.

### Justificativas (Fase 4)
- Uma justificativa por documento e tipo, com cobertura (arquivos e último evento) e situação; importação de planilha
  anterior ou JSON, conflitos lado a lado, cópia em JSON.

### Planilha (Fase 5)
- Papel de trabalho em Excel (português ou inglês) com Resumo por fórmulas, justificativas editáveis, dados,
  critérios e rastreabilidade; valores codificados legíveis, identificação das justificativas pelo valor e histórico,
  padrão visual da equipe; orientação no painel para alterados sem documento.

### Configuração (Fase 6)
- Tela de configuração da CT2 com validação por campo, importar/exportar JSON, restaurar padrão, versão 2 do
  esquema com migração e diferenças em relação ao padrão na rastreabilidade.

### Nova interface
- Layout com barra lateral (sessão, visões, configuração, ajuda, tema) e barra superior fixa com escopo e ações.
- Tema claro (padrão) e escuro, com troca animada; preferência salva no IndexedDB.
- Tela inicial com área de envio, ordem dos arquivos ajustável (subir/descer) e guia do fluxo.
- Processamento com percentual geral, linha do tempo das etapas e situação de cada arquivo.
- Reconciliação com veredito de integridade, indicadores e verificações com falhas e alertas primeiro.
- Painel com indicadores por categoria (divisão manual/automático/misto), gráfico diário empilhado com dica e
  tabela alternativa, cobertura das justificativas em anéis, sinalizações com ícones e níveis.
- Justificativas com editor lateral e importação em janela modal; exportação com escolha de idioma em cartões.
- Componentes compartilhados (`src/components/ui.module.css`, ícones SVG próprios), sem novas dependências.

### Entrega (Fase 7)
- Testes de ponta a ponta no navegador (Playwright) no CI, com guarda contra qualquer requisição externa.
- Manual do usuário dentro do app (Ajuda), versão no rodapé e na rastreabilidade, cópia de segurança única da
  configuração e das justificativas.
