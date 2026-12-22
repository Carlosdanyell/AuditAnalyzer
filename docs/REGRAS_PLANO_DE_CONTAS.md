# Regras do módulo Plano de contas (`chartOfAccounts`)

> Recebe o CSV do plano de contas exportado do Protheus (tabelas CT1 + CVD), valida a integridade do arquivo e gera a
> planilha no padrão da aba **"Doc-01-Plano de Contas"**. É uma conversão e formatação do arquivo: **nenhum parâmetro**
> (sem período, idioma ou opção de exportação); importar o CSV, conferir a análise e baixar a planilha.
> Situação: **em uso** desde 30/11/2026, conferido com o arquivo real (seção 9). Números de referência reais e arquivos
> reais ficam em `local/plano-de-contas/` (fora do git).

Código: `src/worker/modules/chartOfAccounts/` (parse, validate, transform, layout, workbook, ingest, index),
`src/modules/chartOfAccounts/module.ts` (descritor), `src/app/modules/chartOfAccounts/` (telas),
`src/config/chartOfAccountsSchema.ts` e `src/config/defaults/chart-of-accounts.json` (domínios).

---

## 1. Objetivo e critério de pronto

1. Ler o CSV (CT1 + CVD) exportado do Protheus;
2. validar a integridade (seção 4);
3. devolver um `.xlsx` no layout da seção 6.

**Pronto:** a planilha gerada a partir do CSV real tem os mesmos valores e a mesma formatação da planilha de referência
(seção 9.4), sem divergências.

## 2. Restrições (além das do `CLAUDE.md`)

- Tudo no navegador, em Web Worker, com progresso por etapa; nenhuma chamada de rede com dados.
- O CSV nunca é gravado no navegador (nem `localStorage`, `IndexedDB` ou cache) e nunca entra no repositório (`*.csv`
  no `.gitignore`).
- **Gerador XLSX:** o próprio da plataforma (`src/worker/export/xlsxWriter.ts`), não ExcelJS. Decisão de 25/11/2026: o
  `CLAUDE.md` manda usar o gerador próprio quando ele existe, e ele cobre tudo o que o layout pede depois de receber
  nível de estrutura de tópicos por linha, `summaryBelow`, `outlineLevelRow`, margens de página, fonte padrão da pasta
  e o formato `@` como formato embutido (id 49). Nenhuma dependência nova.

## 3. Arquivo de entrada

### 3.1 Formato físico

| Item | Regra |
|---|---|
| Codificação | UTF-8 quando a decodificação estrita (`fatal: true`) passa; senão windows-1252. A escolhida aparece no Resumo. |
| Separador | `;` |
| Quebra de linha | CRLF ou LF |
| Aspas | Aceitas: campo entre aspas pode ter `;`, aspas duplicadas (`""`) e quebra de linha. A numeração de linhas é a física. |
| Espaços | `trim()` em todo valor (campos de largura fixa). |
| Quantidade | Um único `.csv` por análise (a tela e o worker recusam outros). |

### 3.2 Estrutura lógica

A primeira coluna dá o tipo do registro: `0` linha de controle (`0;CT1;CVD`), `1` CT1, `2` CVD. Cada cabeçalho é achado
pelo conteúdo (`CT1_FILIAL` ou `CVD_FILIAL` na segunda coluna), nunca pela posição da linha; os campos são lidos **pelo
nome** do cabeçalho. Linhas em branco são ignoradas (e contadas).

Ficam de fora, com aviso na Leitura (não bloqueiam): linhas de tipo desconhecido, registros antes do cabeçalho da
sua tabela e um segundo cabeçalho da mesma tabela. Registro com **menos** campos que o cabeçalho, ou com campos a mais
preenchidos, também gera aviso (os campos são lidos pela posição do cabeçalho; campos vazios no fim são aceitos).

A tela inicial reconhece o arquivo pela linha de controle ou pelo cabeçalho da CT1 (`src/shared/tableExport.ts`), para o
aviso "Este arquivo parece ser…" quando carregado em outra análise.

### 3.3 Campos usados

**CT1:** `CT1_CONTA`, `CT1_DESC01`, `CT1_DESC02`, `CT1_CLASSE`, `CT1_NORMAL`, `CT1_CTASUP`, `CT1_RES`, `CT1_NTSPED`,
`CT1_BLOQ`, `CT1_DTBLIN`, `CT1_DTBLFI`, `CT1_DC`, `CT1_ACCUST`, `CT1_CCOBRG`, `CT1_ACITEM`, `CT1_ITOBRG`, `CT1_ACCLVL`,
`CT1_DTEXIS`. **CVD:** `CVD_CONTA`, `CVD_CTAREF`, `CVD_CTASUP`, `CVD_CODPLA`. Os demais campos não são guardados.

## 4. Validações

Todas rodam antes de gerar o arquivo e aparecem no Resumo, cada uma com a lista de ocorrências (linha do arquivo, conta(s)
e o que foi achado; até 500 por código na tela, contagem sempre completa).

### 4.1 Bloqueantes — impedem a planilha, **sem opção de confirmar**

| Código | Regra |
|---|---|
| E01 | Arquivo sem cabeçalho CT1. Sem ele, nada mais é avaliado. |
| E02 | Ausência de algum campo CT1 da 3.3 (ocorrência na linha do cabeçalho). Sem eles, nada mais é avaliado. |
| E03 | `CT1_CONTA` vazio. |
| E04 | `CT1_CONTA` repetido (ocorrência na linha da repetição; a primeira é a usada). |
| E05 | `CT1_CTASUP` com conta inexistente no CT1. |
| E06 | Ciclo na hierarquia (inclui conta superior de si mesma); uma ocorrência por ciclo, a partir da conta que vem primeiro no arquivo. |
| E07 | Data em `CT1_DTBLIN`, `CT1_DTBLFI` ou `CT1_DTEXIS` fora de `AAAAMMDD` ou inexistente (ex.: 20250231). Vazio é aceito. Ano antes de 1901 também é E07 (fora do intervalo de datas do Excel; regra da plataforma). |

Diferente das invariantes dos outros módulos (que permitem exportar com confirmação registrada), aqui a especificação
diz que o erro bloqueante impede a geração: o botão fica desabilitado e o worker recusa a exportação mesmo com
`confirmFailures`.

### 4.2 Alertas — não impedem

| Código | Regra |
|---|---|
| A01 | Cabeçalho CVD ausente, ou sem algum campo CVD da 3.3: as colunas S, T e U ficam vazias e A02–A05 e A09 não têm o que ver. |
| A02 | Conta analítica sem vínculo CVD. |
| A03 | Conta sintética com vínculo CVD (a conta referencial é escrita assim mesmo). |
| A04 | Registro CVD de conta inexistente no CT1 (órfão), na linha do registro CVD. |
| A05 | Mais de um registro CVD para uma conta do CT1: vale o primeiro; os demais são listados. |
| A06 | Conta filha antes da conta superior no arquivo. |
| A07 | Código fora do domínio (seção 5.2) em `CT1_CLASSE`, `CT1_NORMAL`, `CT1_NTSPED`, `CT1_BLOQ` ou nos campos Sim/Não; o código é gravado como veio. |
| A08 | Conta sintética com código reduzido (`CT1_RES`) preenchido. |
| A09 | Mais de um código de plano referencial (`CVD_CODPLA`) no arquivo: listados os registros com código diferente do mais frequente (empate: o que aparece primeiro). Código vazio não conta. |

**Decisão D-1 (25/11/2026, a confirmar pelo usuário):** em A07, `CT1_CLASSE` e `CT1_NORMAL` **vazios** são alerta (toda
conta tem tipo e natureza do saldo); `CT1_NTSPED`, `CT1_BLOQ` e os campos Sim/Não vazios viram célula vazia, sem alerta
(vazio não é um código). Conta com tipo fora do domínio não entra em A02, A03 nem A08 e sai sem preenchimento.

## 5. Transformação

### 5.1 Colunas

Uma linha por registro CT1, **na ordem do arquivo**.

| Col. | Cabeçalho | Origem | Regra |
|---|---|---|---|
| A | Conta | `CT1_CONTA` | Texto |
| B | Descrição | `CT1_DESC01` | Texto, recuo = nível − 1 |
| C | Nível | calculado (5.3) | Número inteiro |
| D | Tipo | `CT1_CLASSE` | domínio `class` |
| E | Natureza do Saldo | `CT1_NORMAL` | domínio `balance` |
| F | Conta Superior | `CT1_CTASUP` | Texto |
| G | Cód. Reduzido | `CT1_RES` | Texto (zeros à esquerda preservados) |
| H | Natureza SPED | `CT1_NTSPED` | domínio `sped` |
| I | Situação | `CT1_BLOQ` | domínio `situation` |
| J, K | Bloqueio Início, Bloqueio Fim | `CT1_DTBLIN`, `CT1_DTBLFI` | Data |
| L | Dígito Controle | `CT1_DC` | Texto |
| M–Q | Aceita C. Custo, C. Custo Obrig., Aceita Item, Item Obrig., Aceita Cl. Valor | `CT1_ACCUST`, `CT1_CCOBRG`, `CT1_ACITEM`, `CT1_ITOBRG`, `CT1_ACCLVL` | domínio `yesNo` |
| R | Início Existência | `CT1_DTEXIS` | Data |
| S, T, U | Conta Referencial (ECD), Conta Ref. Superior, Cód. Plano Ref. | `CVD_CTAREF`, `CVD_CTASUP`, `CVD_CODPLA` | **Valores** do primeiro CVD da conta (sem as fórmulas da planilha manual antiga) |
| V | Descrição Complementar | `CT1_DESC02` | Texto |

### 5.2 Domínios (configuração do módulo)

Em `src/config/defaults/chart-of-accounts.json` (validados por zod): `class` 1 Sintética / 2 Analítica; `balance`
1 Devedora / 2 Credora; `situation` 1 Bloqueada / 2 Ativa; `yesNo` 1 Sim / 2 Não; `sped` 01 Ativo, 02 Passivo,
03 Patrimônio Líquido, 04 Resultado, 05 Compensação, 09 Outras (texto "01 - Ativo" etc.). O módulo não tem tela de
Configuração: roda sempre com o padrão versionado.

### 5.3 Nível

Profundidade na cadeia de `CT1_CTASUP`: sem conta superior = 1; demais = nível da superior + 1. Uma passada com
memoização; cada cadeia é percorrida uma vez e um nó revisitado no mesmo percurso fecha um ciclo (E06). Conta num ciclo,
abaixo de um ciclo ou abaixo de conta superior inexistente fica sem nível (o Resumo mostra "sem nível"; a planilha não é
gerada). Exemplo: `9 → 900 → 90001 → 90001001` dá níveis 1 a 4, embora `90001001` tenha oito dígitos.

### 5.4 Datas

`AAAAMMDD` vira número de dia sem fuso (`parseCompactDate`, `src/shared/dates.ts`) e é gravado como serial do Excel
(dia + 36526): `20030101` = 37622 = 01/01/2003, em qualquer fuso. Vazio = célula vazia. Nunca `new Date(string)`.

## 6. Saída

### 6.1 Arquivo e aba

| Item | Valor |
|---|---|
| Arquivo | `Plano_de_Contas_{nome do CSV sem extensão}.xlsx`; se o nome do CSV já começa com `Plano_de_Contas_`, o prefixo não se repete |
| Abas | `Doc-01-Plano de Contas` (a da planilha de referência) e `Integridade` (D-4) |
| Fonte padrão | Aptos 10 |

**Decisão D-3 (30/11/2026, do usuário):** sem nenhuma parametrização. O período (MM.AAAA) opcional da especificação
saiu da tela; a aba tem o nome da planilha de referência.

**Decisão D-4 (30/11/2026, do usuário):** depois da aba do plano, uma aba **Integridade** com a versão e os detalhes da
ferramenta, no padrão da aba Rastreabilidade das outras ferramentas (`TraceSheet` comum): ferramenta e versão
(`APP_VERSION_LABEL`), data e hora da geração, documento de regras, configuração (padrão do módulo, SHA-256) e onde o
processamento ocorre; o arquivo lido (nome, tamanho, SHA-256, codificação, linhas, linha de controle e cabeçalhos);
a reconciliação (contas lidas × linhas da aba, sintéticas, analíticas, bloqueadas e com conta referencial, arquivo ×
planilha, "Confere?"); as verificações E01–E07 e A01–A09 com resultado e detalhe; e os avisos da leitura. A aba do
plano não muda: o teste de equivalência (9.4) compara só a primeira aba.

### 6.2 Títulos

| Linha | Conteúdo | Fonte | Altura |
|---|---|---|---|
| 1 | `Plano de Contas Contábil — Protheus (CT1)` | Aptos 14, negrito, `#1F3864` | 18,75 |
| 2 | `Fonte: {nome do arquivo} (exportação CT1 + CVD). Linhas sintéticas destacadas; use os botões de nível (+/-) à esquerda para recolher a estrutura.` | Aptos 9, itálico, `#595959` | 12 |
| 3 | vazia | — | padrão |
| 4 | Cabeçalhos A–V | Aptos 10, negrito, branco; fundo `#1F3864`; centralizado h/v; quebra de texto | 30 |

### 6.3 Dados (a partir da linha 5, altura 13,5)

| Condição | Preenchimento A:V | Fonte |
|---|---|---|
| Sintética, nível 1 | `#B4C3DE` | Aptos 10, negrito |
| Sintética, nível ≥ 2 | `#DDE4F0` | Aptos 10, negrito |
| Analítica | — | Aptos 10 |
| Situação "Bloqueada" | mantém o da linha | `#C00000` **na célula I** |

Células vazias levam o estilo da coluna (o preenchimento da linha sintética cobre A:V). Estrutura de tópicos: nível do
grupo = nível − 1 (até 7, limite do Excel; acima disso, aviso), `outlineLevelRow` = maior nível usado,
`summaryBelow = 0` (botão +/- na linha sintética, acima do grupo).

| Colunas | Formato | Alinhamento |
|---|---|---|
| A, F, G, S, T | `@` | padrão |
| U | `@` | centralizado (horizontal) |
| B | Geral | padrão, com **recuo = nível − 1** |
| H, V | Geral | padrão |
| C, D, E, I, L, M–Q | Geral | centralizado h/v |
| J, K, R | `dd/mm/yyyy` | centralizado h/v |

**Decisão D-2 (30/11/2026):** o recuo é gravado com o alinhamento horizontal "Geral", como na planilha de referência
(conferida célula a célula com o arquivo real). A versão de 25/11 usava "esquerda + recuo" e divergia da referência em
todas as contas de nível ≥ 2.

Códigos (A, F, G, S, T, U) são gravados como texto; o nível, como número.

### 6.4 Larguras

A 17 · B 52 · C 7 · D 11 · E 11 · F 15 · G 13 · H 21 · I 11 · J 11 · K 11 · L–Q 9 · R 12 · S 21 · T 18 · U 9 · V 34.

### 6.5 Página

A4, paisagem, ajustada à largura de uma página (`fitToPage`, `fitToWidth = 1`, `fitToHeight = 0`: o plano inteiro
numa página só ficaria ilegível), margens 0,79" (esquerda/direita) e 0,98" (superior/inferior). Sem painéis congelados
e sem autofiltro. Na exportação do app, o rodapé de impressão traz a ferramenta, a versão e a página; a logo fica só na aba
Integridade (22/12/2026), e a aba do plano continua igual à referência, célula a célula.

## 7. Telas

1. **Arquivos:** área de arrastar e soltar, só `.csv`, um arquivo.
2. **Processamento** no worker, com quatro etapas: conferência do arquivo (SHA-256 e decodificação), leitura, validação,
   transformação.
3. **Duas visões (21/12/2026; antes Leitura, Visão geral e Análise)** — **Resultado** (a Leitura e a Visão geral abaixo,
   numa tela só: validar o arquivo é a tarefa) e **Contas** (a Análise abaixo), com o painel lateral da conta;
   indicadores-chave na faixa do topo:
   - **Leitura:** veredito da leitura (recolhido numa linha verde quando tudo confere) com os erros bloqueantes e os
     alertas (cada um abre a lista com linha e contas) e o arquivo lido (SHA-256, codificação, linhas, cabeçalhos).
   - **Visão geral:** indicadores (contas, sintéticas, analíticas, bloqueadas, ativas, com e sem conta referencial,
     registros CVD, devedoras, credoras, descrição complementar), contas por nível e por natureza SPED (barras
     sintéticas × analíticas) e os maiores grupos dos níveis 1 e 2. Cada número e cada barra abre a Análise com
     exatamente aquelas contas; a conta de um grupo abre o painel lateral.
   - **Análise:** a barra de filtros (como a da CT2) tem o botão **Filtros**, o filtro **Teste**, as etiquetas
     removíveis, "Limpar filtros" e a busca (sem acento). O filtro Teste lista as validações
     E01–E07 (Erro) e A01–A09 (Alerta) com o número de ocorrências; escolhida uma, a tabela Ocorrências mostra
     exatamente as dela e a regra aparece numa linha. O painel **Filtros** tem quatro grupos — *Hierarquia e conta*
     (nível, tipo, conta começa com, estrutura de uma conta pelo código), *Classificação* (natureza do saldo, natureza
     SPED, situação, erros e alertas: com erro, com alerta, com qualquer, sem nenhum), *Plano referencial* (com ou sem
     vínculo, código do plano) e *Controles e datas* (os cinco Sim/Não, bloqueio início e fim preenchidos ou vazios,
     descrição complementar, faixa do início da existência). As escolhas valem na hora; conta e estrutura, com Enter
     ou Aplicar. Os filtros são da conta da linha (`CHART_ACCOUNT_FILTERS`): valem para as três tabelas e continuam ao
     trocar de aba; numa tabela, a linha sem conta (CVD órfão, ocorrência do arquivo) sai quando há filtro de conta.
     **Filtro avançado** (11/12/2026; o mesmo da CT2, `src/shared/advancedFilter.ts`, regras de comparação na seção 9
     de `docs/REGRAS_CT2_INTEGRIDADE.md`): condições sobre qualquer coluna da tabela aberta, com E e OU dentro de cada
     grupo e entre os grupos, num painel à parte; soma com os filtros da conta, o Teste e a busca por E; cada tabela
     guarda o seu; avaliado no worker sobre as mesmas células da tabela (`tables.ts`, comando `fields` para as colunas e
     os valores de uma coluna de texto). Testado em `tests/unit/chartOfAccountsAdvancedFilter.test.ts`.
     Tabelas (paginadas pelo worker, ordenação, colunas): **Plano de contas** (as 22 colunas, a linha do arquivo e os
     códigos de erro e alerta da conta), **Vínculos CVD** (todo registro CVD e o uso: usado, repetido A05, órfão A04)
     e **Ocorrências**. Uma linha abre a conta.
   - **Painel lateral da conta** (`DetailPane` comum; comando `chartAccount`), organizado para leitura: no topo, o
     código, a descrição (e a complementar) e etiquetas de tipo, nível, situação, natureza e do número de erros e
     alertas; a estrutura da raiz até a conta (cada superior abre); os blocos **Identificação** (conta, conta superior
     clicável, código reduzido, dígito, linha do arquivo), **Classificação** (tipo, nível, naturezas), **Situação e
     datas** e **Controles de lançamento** (os cinco Sim/Não com ✓/✕); em largura inteira, **Plano referencial (ECD)**,
     **Erros e alertas** (código, achado, texto e linha) e **Contas abaixo** (contadores e a lista das contas logo
     abaixo, cada uma abrindo). "Ver a estrutura na tabela" abre a conta e tudo abaixo dela.
4. **Baixar a planilha:** o botão **Baixar planilha** no topo, nas duas visões; nada é baixado antes do clique e nada há a escolher. A planilha é
   gerada a cada clique (menos de um segundo). Com erro bloqueante não há download; as telas continuam
   disponíveis para localizar o problema. O módulo não tem a visão Exportação (não está em `views`).
5. **Nova análise** encerra o worker e descarta os dados lidos (a lista de arquivos fica; troque o arquivo e analise).

## 8. Testes

- Fixture sintética (`tests/synthetic/chartOfAccountsFixture.ts`): 39 contas em windows-1252 com seis níveis, sintética
  e analítica no nível 4, contas bloqueadas com datas, `CT1_DESC02`, analítica sem CVD, sintética com CVD, CVD órfão,
  código reduzido com zeros, `–`, `Ç` e `º`, cadeia `9 → 900 → 90001 → 90001001`, cabeçalho com colunas extras e em
  ordem própria; variantes para E01–E07 e A01, A05–A07.
- Unidade: `chartOfAccountsParse`, `Validate`, `Transform`, `Workbook` (planilha relida célula a célula com
  `tests/support/xlsxStyles.ts`, determinismo byte a byte, comparador de equivalência), `Tables` (tabelas, filtros,
  busca, painel lateral, maiores grupos), `Screens` (telas em HTML estático) e `Module` (despacho do worker,
  sondagem, exportação, bloqueio). Ponta a ponta: `tests/e2e/modules.spec.ts` (Plano de contas), com a guarda de rede.

## 9. Conferência com o arquivo real (só na máquina do desenvolvedor)

`tests/local/chartOfAccounts.test.ts` (`npm run test:local`): CSV em `PLANO_CSV_REAL` ou em `local/plano-de-contas/`,
referência em `PLANO_XLSX_REF` ou no golden; pula sem o CSV. As falhas citam só campos e células, nunca valores.

- **9.2 Números de controle** (`golden-plano-de-contas.json`, chave `contagens`): registros, sintéticas/analíticas,
  devedoras/credoras, ativas/bloqueadas, níveis (e por tipo), natureza SPED, datas de bloqueio, descrição complementar,
  contagem de cada alerta e as contas de A04 e A09.
- **9.3 Amostras** (chave `amostras`): nível, tipo, preenchimento, agrupamento, recuo, cor da situação, valores de
  colunas (datas em `dd/mm/aaaa`).
- **9.4 Equivalência** (`tests/support/chartEquivalence.ts`): valores das 22 colunas em todas as linhas; por célula
  negrito, cor da fonte, preenchimento, formato de número, alinhamento horizontal e recuo; agrupamento e altura de cada
  linha; larguras. Diferença aceita: data no formato embutido 14 na referência × `dd/mm/yyyy` no módulo.

**Conferência de 30/11/2026 com o arquivo real** (CSV e planilha de referência do usuário, em `local/`): todos os
números de controle da 9.2 e as sete amostras da 9.3 batem; a equivalência da 9.4 dá **0 divergências** em todas as
linhas e colunas (valores, negrito, cor da fonte, preenchimento, formato de número, alinhamento, recuo, agrupamento,
alturas e larguras), também com o arquivo baixado pela tela no navegador (sem requisição de rede). Diferença conhecida fora do comparador: a referência ajusta a impressão a uma página inteira; o
módulo, à largura de uma página (6.5).

## 10. Fora de escopo

Comparação de duas versões do plano; aba de controle com totais por fórmula; aba de alertas; outros formatos de
exportação (XML, XLSX).
