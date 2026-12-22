# Regras de negócio — Integridade da CT2 (módulo `ct2Integrity`)

Especificação do segundo módulo da plataforma (ver `docs/MODULOS.md`). A lógica foi validada manualmente em Python
contra uma extração real de um mês (números de referência em `local/golden-ct2-integrity.json`, fora do
repositório). Qualquer divergência entre esta especificação e o código é defeito no código, salvo decisão registrada
aqui. Pontos ainda abertos estão na seção 12 e **não podem ser decididos pelo agente**.

---

## 1. Objetivo

Receber a extração da tabela CT2 (lançamentos contábeis) de um período, **aglutinar** os lançamentos por documento,
lote e dia, **testar o balanceamento** em cada nível e **aspectos gerais de integridade** das linhas, e devolver um
papel de trabalho em Excel **inteiramente amarrado por fórmulas**: cada total, cada status e cada contagem de
exceção é recalculado pelo Excel a partir da aba Base, e a planilha prova sozinha que nada ficou de fora.

O módulo não presume a causa de um desbalanceamento. Ele mede, classifica e mostra os indícios (documento vizinho que
compensa, documento no limite de linhas, mesma contabilização em mais de um documento) para o analista concluir.

## 2. Arquivo de entrada

- `.xlsx` exportado da CT2 pelo Protheus (exportação de planilha da consulta/browse da tabela), ou o XML que o sistema
  grava antes da conversão, puro ou dentro de um `.zip` (seção 2.1). Um ou mais arquivos, de formatos misturados ou não;
  com mais de um, as linhas são unidas numa base só (ex.: meses seguidos) e a duplicidade entre arquivos é coberta
  pelo teste E1.
- Estrutura observada: uma aba (nome irrelevante, ex. `SCACKST0.XML`); linha 1 com o nome da tabela, linha 2 em
  branco, **linha 3 com os títulos**, dados a partir da linha 4; ~80 colunas. Não presumir posições.
- **Linha de cabeçalho:** a primeira linha, entre as 30 primeiras, que contém todos os títulos obrigatórios
  (comparação após `trim` e com espaços internos repetidos reduzidos a um). Os títulos vêm com espaços à direita
  (ex.: `"Data Lcto   "`).
- **Linha de detalhe:** qualquer linha após o cabeçalho com algum valor (célula não vazia depois de tirar os espaços
  das pontas, inclusive em coluna não mapeada, ou referência inválida às strings compartilhadas). Linhas totalmente
  vazias e lacunas do atributo `r` contam como **em branco**. Linha com parte da chave vazia, ou sem nenhum campo da
  chave, é detalhe e falha o invariante CI-4 (regra conservadora, decisão de 21/10/2026): nenhuma linha com conteúdo
  sai da conta sem aviso.
- **Abas:** com várias abas, vale a aba escolhida na lista de arquivos; na escolha automática (padrão), a que tem o
  cabeçalho nas primeiras linhas. Duas abas com o cabeçalho na escolha automática: a tela pede a escolha antes de
  analisar (e a leitura dá erro, se chegar a ela), assim como coluna mapeada repetida (título ou alias de um campo, obrigatório ou opcional, em duas colunas:
  não haveria como escolher qual vale). Coluna obrigatória ausente: erro
  com a lista do que faltou e dos títulos encontrados.
- **Valores fora das colunas:** valor numa coluna sem título (ou além da coluna 256) não entra na base e falha CI-1.
  Célula só com formatação ou só com espaços não é valor: as células além da coluna 256 são lidas como as demais
  (string compartilhada, string inline, fórmula) e julgadas pelo texto. XML malformado (célula sem `</c>`) é erro
  de leitura com o nome do arquivo e da aba.
- **Reconciliação de leitura (por arquivo):** linhas após o cabeçalho − linhas em branco = linhas de detalhe.
- SHA-256 do arquivo, CRC32 e tamanho de cada parte do ZIP: mesma rotina do módulo CFGR700.

### 2.1 Formatos aceitos: `.xlsx`, XML do sistema e XML em `.zip` (17/11/2026)

O Protheus grava a extração no formato **XML Spreadsheet 2003** do Excel (o arquivo `.XML` que o sistema gera, sem a
conversão para `.xlsx`): um único documento XML, `<Workbook>` → `<Worksheet ss:Name>` → `<Table>` → `<Row>` →
`<Cell>` → `<Data ss:Type>`, com a mesma disposição do `.xlsx` (título na linha 1, linha 2 em branco, títulos na
linha 3). A ferramenta lê os três formatos; o formato é reconhecido pelo **conteúdo** (ZIP começa por `PK`), nunca
pela extensão:

| Formato | Como é lido | Integridade conferida |
|---|---|---|
| `.xlsx` | como antes (seção 2) | SHA-256; CRC32 e tamanho de cada parte do ZIP |
| XML do sistema (`.xml`) | em fluxo, decodificado na codificação da declaração (`UTF-8`, `ISO-8859-1`…) | SHA-256; XML bem formado e **completo até `</Workbook>`** |
| XML dentro de um `.zip` | o único `.xml` do `.zip`, descompactado em fluxo (nada é gravado em disco) | SHA-256 do `.zip`; CRC32 e tamanho de cada entrada; XML completo |

- **Mesma leitura do `.xlsx`.** Cada célula vira o que o Excel gravaria ao converter o arquivo: `String` → texto (texto
  vazio = célula vazia; quebras de linha `\r\n` lidas como `\n`), `Number` → número como escrito, `DateTime`
  (`aaaa-mm-ddThh:mm:ss.fff`) → número de série do Excel (dia inteiro à meia-noite; a hora vira fração e a data é
  rejeitada pelo CI-4, como no `.xlsx`), `Boolean`/`Error` → outro valor. Posição da linha e da célula por `ss:Index`
  ou pela anterior; `ss:MergeAcross` ocupa as colunas seguintes; CDATA, entidades, texto formatado (marcas dentro de
  `<Data>`), comentários e o prefixo `ss:` nos elementos são aceitos. `ss:ExpandedRowCount` faz o papel do
  `<dimension>` (o sistema não o grava).
- **Arquivo incompleto.** Sem ZIP não há CRC32: o que prova que o XML veio inteiro é o fim do documento. Arquivo que
  termina antes de `</Workbook>` (transferência interrompida), linha sem `</Row>`, célula sem `</Cell>` ou células fora
  de ordem são **erro de leitura** com o nome do arquivo; a análise não começa.
- **Abas.** O XML não tem diretório: a primeira passada (a do SHA-256, no XML puro) lista as abas e guarda as primeiras
  linhas de cada uma para a escolha automática ou para a aba escolhida na lista de arquivos; a segunda lê as linhas da
  aba escolhida.
- **`.zip`.** Deve conter um único `.xml` (pastas e a pasta `__MACOSX/` do Mac são ignoradas); dois ou nenhum é erro.
  ZIP64 (arquivo compactado com mais de 4 GB) não é suportado, como no `.xlsx`.
- **Na tela e na planilha.** A Reconciliação mostra o formato de cada arquivo; no XML puro, no lugar da tabela de
  integridade do ZIP, a frase de que o SHA-256 e o fim do arquivo foram conferidos. A Rastreabilidade ganha a coluna
  "Formato" e, no XML puro, "Sem ZIP (fim do XML conferido)" em "Partes do ZIP conferidas". O texto do CI-1 diz o que
  provou cada arquivo inteiro (CRC32 das partes compactadas e/ou o fim do XML).
- **Tamanho.** O XML não é compactado: cerca de 7 KB por linha (um ano com ~340 mil linhas tem ~2,4 GB). A leitura é
  em fluxo e a memória não depende do tamanho do arquivo (`docs/MEDICOES.md`, 17/11/2026); o `.zip` reduz o arquivo
  cerca de 30 vezes para guardar e enviar.

### Colunas (localizar pelo título; aliases na configuração)

| Campo lógico | Título na extração | Alias aceito | Obrigatório |
|---|---|---|---|
| `date` | Data Lcto | CT2_DATA | sim |
| `batch` | Numero Lote | CT2_LOTE | sim |
| `subBatch` | Sub Lote | CT2_SBLOTE | sim |
| `document` | Numero Doc | CT2_DOC | sim |
| `line` | Numero Linha | CT2_LINHA | sim |
| `balanceType` | Tipo do Sld | CT2_TPSALD | sim |
| `currency` | Moeda Lancto | CT2_MOEDLC | sim |
| `entryType` | Tipo Lcto | CT2_DC | sim |
| `debitAccount` | Cta Debito | CT2_DEBITO | sim |
| `creditAccount` | Cta Credito | CT2_CREDIT | sim |
| `amount` | Valor | CT2_VALOR | sim |
| `history` | Hist Lanc | CT2_HIST | sim |
| `amountCurrency1` | Valor Moeda1 | — | não (I4a, I4b e I4c desligados se ausente) |
| `routine` | Rotina | CT2_ROTINA | não |
| `standardEntry` | Lanc Padrao | CT2_LP | não |
| `ctkSequence` | Seq CTK | CT2_SEQUEN | não (P3 desligado se ausente) |
| `manual` | Lcto Manual? | CT2_MANUAL | não |
| `origin` | Origem | CT2_ORIGEM | não |
| `companyOrigin` | Empresa Orig | CT2_EMPORI | não |
| `branchOrigin` | Filial Orig | CT2_FILORI | não |
| `costCenterDebit` | C Custo Deb | CT2_CCD | não (entidades de I3a e I3b, ver abaixo) |
| `costCenterCredit` | C Custo Crd | CT2_CCC | não |
| `itemDebit` | Item Debito | CT2_ITEMD | não |
| `itemCredit` | Item Credito | CT2_ITEMC | não |
| `valueClassDebit` | Cl Vlr Deb | CT2_CLVLDB | não |
| `valueClassCredit` | Cl Vlr Cred | CT2_CLVLCR | não |

As seis colunas de **entidade** (centro de custo, item contábil e classe de valor, de cada lado) são opcionais, vêm
como texto (guardado por dicionário, como as demais colunas de texto) e servem à comparação de I3a e I3b (seção 6.2);
a coluna ausente conta como vazia nos dois lados. Nenhuma delas pode fazer parte da chave do documento.

Coluna obrigatória ausente: erro na etapa de leitura, com a lista do que faltou e do que foi encontrado. Colunas não
mapeadas são lidas e exportadas na Base como texto/número, na ordem original; um título não mapeado repetido ganha o
número da ocorrência entre colchetes (`Filial [2]`), o mesmo em todos os arquivos, para que a enésima ocorrência
se una entre eles (próximo número livre no caso improvável de o arquivo já ter uma coluna com esse título). Com vários arquivos, as colunas são unidas pelo título, com alerta quando os
conjuntos diferem; coluna opcional ausente gera alerta (os testes que dependem dela ficam desligados, CI-9). Campos
da chave do documento precisam ser colunas obrigatórias (a configuração recusa outro caso).

### Valores e datas

- `amount` e `amountCurrency1`: célula numérica → centavos com `Math.round(v * 100)`; texto → parse pt-BR
  (`1.234,56`: sinal de menos opcional, milhares com ponto, até duas casas depois da vírgula; outro formato nunca é
  adivinhado). Ilegível = CI-4. `amount` vazio vale 0 só na continuação de histórico; nas demais linhas, CI-4.
  `amountCurrency1` vazio fica sem valor; ilegível gera alerta (a linha fica fora dos testes I4a, I4b e I4c).
- `date`: número serial do Excel inteiro (sistema 1900 ou 1904, conforme a pasta), entre 1932 e 2067, ou texto
  `dd/mm/aaaa`. Guardar como número de dia, sem fuso. Serial com fração, data inexistente ou fora do intervalo = CI-4.
- Códigos (`batch`, `document`, `line`, `balanceType`, `currency`…) são **texto**: zeros à esquerda preservados, espaços
  das pontas retirados; célula numérica é convertida para texto com a largura da configuração (`codeWidths`, ex.:
  lote 6, doc 6, linha 3). Célula numérica que não é inteiro = CI-4. Linha, tipo de saldo ou moeda vazios = CI-4.
  Os demais códigos (contas, origem) não são completados com zeros.

## 3. Chaves e ordenação

- **Chave do documento** (configurável, padrão): `date + batch + subBatch + document`. Tipo de saldo e moeda **não**
  fazem parte da chave (decisão de 20/10/2026, seção 13).
- **Segmento:** `balanceType + currency`. Tipo de saldo e moeda ficam em colunas próprias e separam a análise: todo
  balanceamento (documento, lote, dia) é medido **dentro de cada segmento**, nunca somando moedas ou tipos de saldo
  diferentes. Um documento com linhas em dois segmentos (ex.: moeda `01` e `02`) aparece uma vez em cada segmento,
  com o próprio balanceamento. Na extração mais comum (um tipo de saldo e uma moeda) existe um único segmento.
- **Chave da linha** (teste E1): segmento + chave do documento + `line` + `companyOrigin` + `branchOrigin` (as duas
  últimas só se existirem). O segmento entra para que a mesma linha em duas moedas não seja apontada como duplicada.
- **Ordenação da Base:** estável, pela chave da linha completa: segmento, chave do documento, `line` (na ordem de
  numeração da seção 4), `companyOrigin` e `branchOrigin`; empates na ordem de leitura (arquivo, linha de origem).
  Textos comparados pelas unidades de código, sem regras de idioma (`0` < `9` < `A` < `a`); datas pelo número do dia.
  Assim linhas com a mesma chave ficam adjacentes, como o teste E1 exige. Consequência obrigatória: **cada documento
  de um segmento ocupa um bloco contíguo de linhas da Base**, cada lote um bloco contíguo de documentos e cada dia um
  bloco contíguo de lotes, sempre dentro do segmento. Toda a amarração da planilha (seção 7) depende disso e o
  invariante CI-2 confere.
- A Base guarda a **linha de origem** (arquivo + número da linha na planilha de entrada) para rastreabilidade.

## 4. Lado do valor e numeração das linhas

| `entryType` (padrão) | Significado | Débito | Crédito |
|---|---|---|---|
| Partida Dobrada | conta débito e conta crédito na mesma linha | valor | valor |
| Debito | linha só a débito | valor | 0 |
| Credito | linha só a crédito | 0 | valor |
| Cont.Hist | continuação de histórico; sem valor | 0 | 0 |

Os textos vêm da configuração (`entryTypes`); extrações com o código CT2_DC (`3`, `1`, `2`, `4`) usam o mapa
alternativo. Tipo não reconhecido: linha entra com débito e crédito 0 e falha o teste I1.

**Numeração das linhas:** três caracteres. A sequência observada é `001`…`999` e, em seguida, `A00`. O usuário
acredita que a sequência continua `A00`, `A01`, …; a regra depois de `A00` (função Soma1 do Protheus) ainda não está
confirmada (seção 12). Na ordenação, as linhas seguem a **ordem do texto** (decisão de 21/10/2026): `001` < … <
`999` < `A00` < `A01` < … < `A99` < `B00`. O ordinal numérico (E2) vale só para `001`–`999`.

## 5. Aglutinação

| Nível | Chave | Medidas |
|---|---|---|
| Documento | segmento + chave do documento (seção 3) | linhas, débito, crédito, diferença, linhas com exceção, 1ª linha (rotina, LP, Seq CTK, histórico), última linha, ordinal da última linha, Seq CTK distintos |
| Lote | segmento + `date + batch + subBatch` | documentos, linhas, débito, crédito, diferença, documentos desbalanceados |
| Dia | segmento + `date` | lotes, documentos, linhas, débito, crédito, diferença, dia não útil |
| Segmento | `balanceType + currency` | dias, lotes, documentos, linhas, débito, crédito, diferença |
| Total | extração inteira | contagens e somas usadas só na amarração (seção 7) |

Somas em centavos inteiros. Diferença = débito − crédito. Valores de segmentos diferentes (moedas ou tipos de saldo)
não são somados para fins de balanceamento nem de indicadores de valor; o total da extração serve só para provar que
nada ficou de fora (matriz de amarração). Detalhe da apresentação por segmento: Fase 11.

## 6. Testes

Todo teste tem código, nível, severidade e regra; liga/desliga e severidade vêm da configuração. **Erro** e
**Alerta** são achados da análise (não bloqueiam a exportação); **Info** é perfil ou apoio à conferência (os testes Info
com nível aparecem no filtro Teste da Análise, seção 6.6). Nenhum teste altera ou exclui linhas.

### 6.1 Balanceamento

| Código | Nível | Severidade | Regra |
|---|---|---|---|
| B1 | Documento | Erro | \|débito − crédito\| > tolerância (padrão 0,00) |
| B2 | Lote | Erro | idem, no lote |
| B3 | Dia | Erro | idem, no dia |
| B4 | Documento | Info (diagnóstico de B1) | documento com B1 cuja diferença é compensada exatamente pelo documento **seguinte ou anterior** do mesmo lote (soma das diferenças = 0); resultado "Compensa doc NNNNNN" ou "Sem compensação" |
| B5 | Documento | Alerta | documento com B1 e **sem** compensação adjacente (B4 = "Sem compensação") |

### 6.2 Consistência da linha

| Código | Severidade | Regra (exceção quando verdadeira) |
|---|---|---|
| I1 | Erro | tipo de lançamento incoerente com as contas: Partida Dobrada sem as duas contas; Debito sem conta débito ou com conta crédito; Credito sem conta crédito ou com conta débito; Cont.Hist com conta ou com valor ≠ 0; tipo não reconhecido |
| I2 | Erro | linha com valor (tipo ≠ Cont.Hist) e valor ≤ 0 |
| I3a | Info | Partida Dobrada com a mesma conta (não vazia) no débito e no crédito e **ao menos uma** entidade diferente entre débito e crédito: reclassificação entre entidades |
| I3b | Alerta | Partida Dobrada com a mesma conta (não vazia) no débito e no crédito e **todas** as entidades iguais: lançamento sem efeito contábil |
| I4a | Info (grupo "Conferir com documento de aprovação") | moeda = moeda local da configuração, `amountCurrency1` legível e ≠ 0, `amount` legível e ≠ `amountCurrency1`: valor alterado depois da geração; vale para qualquer tipo de lançamento |
| I4b | Info | moeda = moeda local, tipo ≠ Cont.Hist, `amount` ≠ 0, `amountCurrency1` = 0 e linha **manual** (código em `manualFlag.manual`): campo não preenchido pela rotina manual |
| I4c | Alerta | como I4b, mas linha **não manual** (automática, não identificada ou coluna "Lcto Manual?" ausente): não esperado em rotina automática |
| I5 | Alerta | histórico vazio (após `trim`) |

Os testes de linha são 23 códigos no total (B1–B5, I1, I2, I3a, I3b, I4a–I4c, I5, E1–E6, P1–P4; Fase 14: I3a e I3b
substituem o I3, e I4a, I4b e I4c o I4). "Entidades" são centro de custo, item contábil e classe de valor (seção 2);
a comparação é exata, texto contra texto, e a coluna ausente conta como vazia. Sem nenhuma coluna de entidade
mapeada, toda mesma conta cai em I3b (seção 10). `amountCurrency1` vazio ou ilegível deixa a linha fora de I4a–I4c
(o aviso de valores ilegíveis é do CI-4). Valores comparados em centavos, de forma exata. A severidade e o liga/desliga
de cada subtipo são editáveis na Configuração; I4a é **Info** por padrão e aparece na Análise, no grupo "Conferir com aprovação" (seção 6.6), porque
a alteração de um lançamento automático deve ter documento de aprovação.

### 6.3 Integridade estrutural

| Código | Nível | Severidade | Regra |
|---|---|---|---|
| E1 | Linha | Erro | chave da linha igual à da linha anterior na Base ordenada (duplicidade; a 2ª e seguintes são exceção) |
| E2 | Documento | Info | lacuna na numeração: ordinal da última linha ≠ quantidade de linhas do documento |
| E3 | Linha | Info | tipo de saldo ≠ esperado (parâmetro); Info desde 30/11/2026: durante o mês a extração pode ter o tipo esperado e outros (pré-lançamentos); só no fechamento se espera apenas o tipo 1 |
| E4 | Linha | Alerta | moeda ≠ esperada (parâmetro) |
| E5 | Linha | Erro | data fora do período informado (parâmetros data inicial e final) |
| E6 | Dia | Info | dia não útil (sábado, domingo ou feriado da configuração da plataforma) |

### 6.3.1 Cadastro do plano de contas (C1–C5 a partir de 18/11/2026; C6 a partir de 01/12/2026)

Testes que só rodam quando o **plano de contas** é carregado junto com a extração (mesma lista de arquivos; `.xlsx` ou
XML do sistema, puro ou em `.zip`). O plano é a exportação da CT1, reconhecida pelo cabeçalho: a linha, entre as
primeiras da aba, que tem `Conta`, `C. Custo Obrig.` e `Item Obrig.` (ou os nomes de campo `CT1_CONTA`, `CT1_CCOBRG`,
`CT1_ITOBRG`); opcionais `Aceita C. Custo`, `Aceita Item` e `Aceita Cl. Valor` (`CT1_ACCUST`, `CT1_ACITEM`,
`CT1_ACCLVL`). Marcas "Sim"/"Não" (ou 1/2), comparadas sem espaços nas pontas e sem distinção de maiúsculas
(configuração `chart`). O plano fica só na memória da sessão; o SHA-256 dele vai para a Reconciliação e a
Rastreabilidade.

**Item contábil = filial** (decisão de 18/11/2026): a "filial obrigatória" da conta é o Item Contábil ("Item Obrig."
do plano, "Item Debito"/"Item Credito" da extração).

Cada **lado** da linha é conferido pela conta dele: lado do débito em Débito e Partida Dobrada, lado do crédito em
Crédito e Partida Dobrada, nenhum em continuação de histórico. O lado entra quando a conta não está vazia e está no
plano com a marca conhecida. A linha é exceção uma vez por teste, se um dos lados falhar.

| Código | Nível | Severidade | Regra (por lado) |
|---|---|---|---|
| C1 | Linha | Alerta | a conta exige centro de custo (`C. Custo Obrig.` = Sim) e o centro de custo do lado está vazio |
| C2 | Linha | Alerta | a conta exige item contábil / filial (`Item Obrig.` = Sim) e o item do lado está vazio |
| C3 | Linha | Alerta | a conta não aceita centro de custo (`Aceita C. Custo` = Não) e o lado tem centro de custo |
| C4 | Linha | Alerta | a conta não aceita item contábil (`Aceita Item` = Não) e o lado tem item |
| C5 | Linha | Alerta | a conta não aceita classe de valor (`Aceita Cl. Valor` = Não) e o lado tem classe de valor |
| C6 | Linha | Alerta | a conta do lado está preenchida e **não está no plano de contas** (plano desatualizado ou lançamento em conta inválida; 01/12/2026) |

- **Por que:** centro de custo ou filial ausente (ou informado onde a conta não aceita) distorce os saldos por
  entidade na efetivação; o caso típico é o centro de custo informado no débito e ausente no crédito obrigatório.
- **Motivo:** `Conta D <conta> exige centro de custo; C Custo Deb vazio`, `Conta C <conta> não aceita centro de custo;
  C Custo Crd <cc>` e assim por diante (os dois lados juntos por "; ").
- **Sem plano de contas:** C1–C6 não rodam (estado desligado no quadro) e a tela avisa. Coluna opcional ausente do
  plano: os testes que dependem dela aparecem "sem a coluna". Coluna de entidade ausente da extração: conta como
  vazia, como em I3a/I3b; o CI-9 diz quais testes consideram o lado vazio e quais ficaram desligados.
- **Conta fora do plano (C6, desde 01/12/2026):** o lado cuja conta está preenchida e não está no plano é exceção de
  C6 (Alerta): ou o plano carregado está desatualizado, ou houve lançamento em conta inválida. Motivo: `Conta D <conta>
  fora do plano de contas` (os dois lados juntos por "; "). C1–C5 não se aplicam a esse lado (não há marcas para ler).
  A Reconciliação continua listando as contas distintas fora do plano (as dez primeiras pelo texto). Comparação exata
  do texto da conta, como em C1–C5; o lado que não vale para o tipo de lançamento não é conferido.
- **Conta repetida no plano:** com as mesmas marcas, vale uma vez; com marcas diferentes, as marcas ficam
  desconhecidas (nunca adivinhadas) e a conta não é conferida. As duas situações e as marcas que não são Sim/Não são
  contadas pelo CI-11.

### 6.4 Perfil (Info)

| Código | Regra |
|---|---|
| P1 | linhas, débito e crédito por rotina e por lançamento padrão |
| P2 | linhas e valor por "Lcto Manual?", com a mesma regra do módulo CFGR700 (`REGRAS_CFGR700.md`, seção 5, "origem"): `1` = Manual, `2` = Automático, qualquer outro valor ou vazio = Não identificado; códigos na configuração |
| P3 | documento com mais de um Seq CTK, e Seq CTK presente em mais de um documento |
| P4 | documento com quantidade de linhas ≥ limite de linhas por documento (parâmetro `MV_NUMLIN` do Protheus) e os 10 maiores documentos |

### 6.5 Parâmetros da execução (informados na tela antes de processar; gravados na Critérios)

| Parâmetro | Padrão |
|---|---|
| Data inicial / final do período | todos os meses lidos: 1º dia do mês da menor data e último dia do mês da maior data lida (editável; decisão de 29/10/2026) |
| Tipo de saldo esperado | `1` |
| Moeda esperada / moeda local | `01` / `01` |
| Tolerância de balanceamento (R$) | 0,00 |
| Limite de linhas por documento | 1.000 (valor do parâmetro `MV_NUMLIN` do Protheus na extração observada; pode ser aumentado no Protheus, e então o parâmetro da execução acompanha) |

### 6.6 Atributos derivados e achados (Fase 14)

**Origem do documento.** Calculada uma vez na análise, por **bloco de documento** (o documento dentro do seu tipo de
saldo e moeda, seção 3), a partir de "Lcto Manual?" de todas as suas linhas, com os códigos de `manualFlag`:

| Origem | Regra |
|---|---|
| Automático | só códigos automáticos |
| Manual | só códigos manuais |
| Misto | códigos manuais e automáticos no mesmo documento (lançamento automático com intervenção manual) |
| Não identificado | nenhum código reconhecido; inclui a coluna "Lcto Manual?" ausente |

Linhas sem código reconhecido (vazio ou outro valor) são **ignoradas** quando o documento tem ao menos um código
reconhecido: nunca mudam a origem de um documento que tem um. A origem **da linha** (manual, automática ou não
identificada) é o código da própria linha.

**Lote com intervenção manual:** lote (segmento + data + lote + sub-lote, as mesmas linhas da tabela Lotes) com ao
menos um documento Manual ou Misto.

**Lançamentos (linhas com valor):** linhas cujo tipo **não** é continuação de histórico (Cont.Hist); linha de tipo
desconhecido conta como lançamento. Somado às "linhas de continuação de histórico", dá as linhas da extração.

**Grupos de achados.** Cada ocorrência de teste com nível (todos menos P1 e P2) pertence a um grupo:

| Grupo | Quais testes | Na tela | Na planilha (Excecoes) |
|---|---|---|---|
| Exceção | severidade Erro ou Alerta (inclusive I4a, se a severidade for elevada) | Análise › grupos Erro e Alerta | sim |
| Conferir com aprovação | Info com o atributo `review: 'approval'` em `CT2_TEST_INFO` (hoje, I4a) | Análise › grupo "Conferir com aprovação" | sim |
| Informativo | os demais Info com nível | Análise › grupo Informativo | não: ficam nas colunas de teste e no Resumo |

A lista de achados segue a ordem: Exceção (Erro, depois Alerta), Conferir com aprovação, Informativo; dentro do grupo,
a ordem dos testes e a do nível. A Excecoes da planilha é um prefixo dessa lista (CI-5 continua valendo para Erro e
Alerta).

**Motivo.** Cada ocorrência tem um texto em pt-BR, gerado pelo motor (`findings.ts`) com os valores formatados por
`src/shared/format.ts`; texto vazio aparece como "(vazio)". A planilha reproduz o mesmo texto por fórmula (seção 7.10).

| Teste | Motivo |
|---|---|
| B1, B2, B3 | `Débito <D> e crédito <C>; diferença <D−C>` |
| B4, B5 | `Diferença <D−C>; <resultado de B4>` / `Diferença <D−C> sem compensação pelo documento vizinho do lote` |
| I1 | `Tipo <tipo> ` seguido só do que o tipo contraria, unido por " e ": Partida Dobrada `sem conta D` / `sem conta C`; Débito `sem conta D` / `com conta C <conta>`; Crédito `sem conta C` / `com conta D <conta>`; continuação de histórico `com conta D <conta>` / `com conta C <conta>` / `com valor <v>`; tipo fora das listas `Tipo <tipo> não reconhecido`. O lado que o tipo deixa vazio por definição não é citado (ex.: `Tipo Credito sem conta C`, nunca "conta D (vazio)") |
| I2 | `Valor <v>` |
| I3a | `Conta <conta> em D e C; CC D <ccD>, C <ccC>`: só as entidades que diferem, item (`Item D <iD>, C <iC>`) e classe (`Classe D <cD>, C <cC>`) na mesma forma, separados por "; " (cada lado nomeado; sem seta, que se lia como alteração de valor) |
| I3b | `Conta <conta> em D e C com as mesmas entidades` |
| I4a | `Valor gerado <Valor Moeda1> → atual <Valor>; documento com <n> linha(s) manual(is)` |
| I4b, I4c | `Valor Moeda1 não preenchido (<origem da linha>)`, com a origem da linha manual, automática ou não identificada |
| I5 | `Histórico vazio` |
| E1 a E6, P3, P4 | descrição curta da condição com os seus valores (linha repetida, lacuna, tipo de saldo ou moeda esperados, período, dia não útil, Seq CTK, limite de linhas) |

## 7. Planilha exportada — amarração por fórmulas

### 7.1 Princípio

Os **dados** de entrada ficam como valores na aba Base (evidência). **Tudo o que é derivado é fórmula**, em cadeia:

```
Criterios (parâmetros, nomes definidos)
      │
Base (valores + colunas de teste por fórmula)
      │  SUM/ROWS sobre o bloco contíguo do documento
Documentos ──► Lotes ──► Dias ──► Resumo
      │                              ▲
      └──► Excecoes (confirmação por INDEX) ┘   Perfil (COUNTIF/SUMIF na Base) ┘
```

Regras:
- **Proibido SUMIFS/COUNTIFS sobre a coluna inteira por linha de agregação** (custo linhas × documentos; com ~40 mil
  linhas e ~5 mil documentos o recálculo não termina em tempo razoável). A agregação usa **intervalos de bloco**
  calculados pelo motor: `=SUM(Base!$X$a:$X$b)`, `=ROWS(Base!$A$a:$A$b)`. O motor grava `a` e `b` também como valores
  visíveis (colunas "Linha inicial na Base" e "Linha final na Base"), para o revisor conferir o bloco.
- Fórmulas de linha da Base só podem ler a própria linha, a linha anterior (E1) e nomes definidos: custo O(1).
- Toda fórmula usa as funções aceitas pelo `tests/support/xlsxEval.ts`. As novas (`ROWS`, `COUNTA`, `WEEKDAY`,
  `COUNTIF`, `SUMIF`) entram no avaliador na Fase 11, com testes.
- Valores calculados pela ferramenta que **não** têm fórmula (lista abaixo) aparecem com cabeçalho cinza e a nota
  "calculado pela ferramenta" na Critérios.

### 7.2 Nomes definidos (aba Criterios)

`P_DATA_INI`, `P_DATA_FIM`, `P_SALDO`, `P_MOEDA`, `P_MOEDA_LOCAL`, `P_TOL`, `P_LIMITE_LINHAS`, `P_TIPO_PD`,
`P_TIPO_DEB`, `P_TIPO_CRED`, `P_TIPO_HIST`, `P_COD_MANUAL`, `P_COD_AUTO` (listas dos códigos de "Lcto Manual?" de
`manualFlag`, usadas por I4b, I4c e pela origem do documento; lista vazia mantém uma célula vazia, que nunca confere),
`P_FERIADOS` (intervalo). Células de parâmetro com texto azul e
preenchimento de entrada; alterar um parâmetro recalcula testes e status. A estrutura (blocos, ordenação) não muda
com parâmetros.

### 7.3 Abas

| # | Aba (pt / en) | Conteúdo |
|---|---|---|
| 1 | Resumo / Summary | indicadores, matriz de amarração, quadro de testes, documentos desbalanceados, conclusão automática |
| 2 | Criterios / Criteria | objetivo, fonte, parâmetros (nomes definidos), regra de cada teste, colunas por fórmula × calculadas, limitações, glossário |
| 3 | Documentos / Documents | uma linha por documento |
| 4 | Lotes / Batches | uma linha por lote |
| 5 | Dias / Days | uma linha por dia |
| 6 | Excecoes / Exceptions | uma linha por ocorrência dos grupos Exceção (Erro ou Alerta) e Conferir com aprovação (I4a); os demais Info ficam nas abas de nível e nas colunas de teste |
| 7 | Perfil / Profile | P1, P2, P3, P4 |
| 8 | Base / Base | extração ordenada + colunas de teste |
| 9 | Rastreabilidade / Traceability | versão, data, configuração (SHA-256 e diferenças), arquivos (nome, tamanho, SHA-256, cabeçalho encontrado, mapeamento de colunas, reconciliação de leitura), parâmetros, invariantes |

### 7.4 Base

Colunas, nesta ordem: `Arquivo`, `Linha na origem`, todas as colunas da extração (valores, títulos sem os espaços à
direita), e as colunas de fórmula (cabeçalho cinza, título explícito, resultado Sim/Não):

| Coluna | Fórmula (linha r; nomes das colunas de dados entre chaves) |
|---|---|
| Débito | `=IF(OR({Tipo}=P_TIPO_PD,{Tipo}=P_TIPO_DEB),{Valor},0)` |
| Crédito | `=IF(OR({Tipo}=P_TIPO_PD,{Tipo}=P_TIPO_CRED),{Valor},0)` |
| I1 Exceção? | `=IF(IF({Tipo}=P_TIPO_PD,AND({Deb}<>"",{Cred}<>""),IF({Tipo}=P_TIPO_DEB,AND({Deb}<>"",{Cred}=""),IF({Tipo}=P_TIPO_CRED,AND({Deb}="",{Cred}<>""),IF({Tipo}=P_TIPO_HIST,AND({Deb}="",{Cred}="",{Valor}=0),FALSE)))),"Não","Sim")` |
| I2 Exceção? | `=IF(AND({Tipo}<>P_TIPO_HIST,{Valor}<=0),"Sim","Não")` |
| I3a Exceção? | `=IF(AND(COUNTIF(P_TIPO_PD,{Tipo})>0,{Deb}<>"",EXACT({Deb},{Cred}),OR(NOT(EXACT({CCD},{CCC})),NOT(EXACT({ItemD},{ItemC})),NOT(EXACT({ClD},{ClC})))),"Sim","Não")` (só com as colunas de entidade mapeadas; sem nenhuma, a coluna vale "Não") |
| I3b Exceção? | `=IF(AND(COUNTIF(P_TIPO_PD,{Tipo})>0,{Deb}<>"",EXACT({Deb},{Cred}),NOT(OR(<mesmas comparações>))),"Sim","Não")` (sem coluna de entidade: a condição de entidades some e toda mesma conta é "Sim") |
| I4a Exceção? | `=IF(AND(EXACT({Moeda},P_MOEDA_LOCAL),{VlrMoeda1}<>"",{Valor}<>"",{VlrMoeda1}<>0,ROUND({Valor}-{VlrMoeda1},2)<>0),"Sim","Não")` |
| I4b Exceção? | `=IF(AND(EXACT({Moeda},P_MOEDA_LOCAL),{VlrMoeda1}<>"",{Valor}<>"",NOT(<tipo = Cont.Hist>),{Valor}<>0,{VlrMoeda1}=0,{Manual}<>"",COUNTIF(P_COD_MANUAL,{Manual})>0),"Sim","Não")` (sem a coluna "Lcto Manual?": sempre "Não") |
| I4c Exceção? | igual a I4b, com `OR({Manual}="",COUNTIF(P_COD_MANUAL,{Manual})=0)` no lugar das duas últimas condições (sem a coluna "Lcto Manual?": toda linha que cumpre as demais condições) |
| I5 Exceção? | `=IF(TRIM({Hist})="","Sim","Não")` |
| E1 Exceção? | `=IF(AND({chave da linha r} = {chave da linha r−1}, campo a campo),"Sim","Não")` (1ª linha de dados: "Não") |
| E3 Exceção? | `=IF({Saldo}<>P_SALDO,"Sim","Não")` |
| E4 Exceção? | `=IF({Moeda}<>P_MOEDA,"Sim","Não")` |
| E5 Exceção? | `=IF(OR({Data}<P_DATA_INI,{Data}>P_DATA_FIM),"Sim","Não")` |
| Exceções na linha | `=COUNTIF({I1}r:{E5}r,"Sim")` |

Teste desligado na configuração: a coluna não é gerada e o teste sai do quadro do Resumo. As colunas de entidade
mapeadas entram na Base com as demais colunas mapeadas (seção 7.8.1).

`COUNTIF(P_COD_MANUAL, <Lcto Manual?>)` compara como o Excel: sem distinção de maiúsculas e, para códigos só com
dígitos, como número (seção 10); o motor compara o texto exato.

### 7.5 Documentos

Valores: segmento (tipo de saldo, moeda) e chave (data, lote, sub-lote, documento); **valores do motor**: linha inicial e final
na Base, ordinal da última linha, Seq CTK distintos, "Seq CTK em outro documento?". Fórmulas:

| Coluna | Fórmula |
|---|---|
| Linhas | `=ROWS(Base!$A$a:$A$b)` |
| Débito / Crédito | `=SUM(Base!{Débito}$a:{Débito}$b)` / idem Crédito |
| Diferença | `=ROUND(Débito−Crédito,2)` |
| B1 Desbalanceado? | `=IF(ABS(Diferença)>P_TOL,"Sim","Não")` |
| B4 Compensação adjacente | `=IF(B1="Não","",IF(AND(mesmo lote na linha seguinte,ROUND(Dif+Dif_seguinte,2)=0),"Compensa doc "&Doc_seguinte,IF(AND(mesmo lote na linha anterior,ROUND(Dif+Dif_anterior,2)=0),"Compensa doc "&Doc_anterior,"Sem compensação")))` |
| B5 Exceção? | `=IF(B4="Sem compensação","Sim","Não")` |
| E2 Lacuna na numeração? | `=IF(OrdinalÚltima<>Linhas,"Sim","Não")` |
| P4 Atingiu limite de linhas? | `=IF(Linhas>=P_LIMITE_LINHAS,"Sim","Não")` |
| Linhas com exceção | `=COUNTIF(Base!{Exceções na linha}$a:$b,">0")` |
| Rotina, LP, Seq CTK, Histórico (1ª linha) | `=IF(Base!{col}a="","",Base!{col}a)` |
| Linhas manuais / Linhas automáticas (Fase 14) | `=SUMPRODUCT(COUNTIF(Base!{Lcto Manual?}$a:{Lcto Manual?}$b,P_COD_MANUAL))` e o equivalente com `P_COD_AUTO` (`0` sem a coluna ou sem códigos) |
| Origem do documento (Fase 14) | `=IF(Manuais>0,IF(Automáticas>0,"Misto","Manual"),IF(Automáticas>0,"Automático","Não identificado"))`; linha sem código reconhecido não entra nas duas contagens |

"Mesmo lote" compara o segmento (tipo de saldo e moeda) e data, lote e sub-lote das duas linhas: a compensação
adjacente nunca cruza segmentos.

### 7.6 Lotes e Dias

- **Lotes:** linha inicial/final em Documentos (valores); `Documentos =ROWS(Documentos!$A$x:$A$y)`;
  `Linhas`, `Débito`, `Crédito` = `SUM` do bloco em Documentos; `Diferença`; `B2 Desbalanceado?`;
  `Documentos desbalanceados =COUNTIF(Documentos!{B1}x:{B1}y,"Sim")`; Fase 14: `Documentos manuais` e `Documentos mistos
  =COUNTIF(Documentos!{Origem do documento}x:{Origem do documento}y,"Manual"|"Misto")` e `Intervenção manual? =IF(manuais+mistos>0,"Sim","Não")`.
- **Dias:** mesmo esquema sobre Lotes; `Lotes =ROWS(...)`; `B3 Desbalanceado?`;
  `E6 Dia não útil? =IF(OR(WEEKDAY(Data,2)>5,COUNTIF(P_FERIADOS,Data)>0),"Sim","Não")`.

### 7.7 Exceções

Uma linha por ocorrência dos grupos **Exceção** (Erro ou Alerta) e **Conferir com aprovação** (I4a; seção 6.6), nesta
ordem; os demais Info não vão para Excecoes. Valores: código, nível, severidade, **grupo**, aba de origem, linha na aba
de origem, chave (data, lote, sub-lote, documento, linha), valor, descrição. Fase 14, por fórmula: as colunas de
**contexto** da linha (Conta D, Conta C, as entidades mapeadas, Valor, Valor Moeda1, Histórico, Rotina, Lcto Manual?)
lidas da Base por `INDEX` (vazias para documento, lote e dia) e o **Motivo**, texto montado por fórmula com o mesmo
texto do motor (seção 6.6). Coluna de fórmula **"Confirmada na origem?"**:
`=IF(INDEX(<aba>!<coluna do teste>:<coluna>, <linha>)="Sim","Sim","Não")`, uma fórmula por linha apontando para a
coluna do teste na aba de origem (Base para linha; Documentos, Lotes, Dias para os demais). Ordenação: severidade,
código, chave.

### 7.8 Resumo

1. **Indicadores:** documentos, linhas, lotes, dias, débito, crédito, diferença líquida, documentos desbalanceados,
   exceções Erro, exceções Alerta — todos por fórmula sobre Dias/Documentos/Excecoes. Débito, crédito e diferença
   aparecem por segmento (seção 5); contagens podem ter também o total da extração.
2. **Matriz de amarração** (cada célula fórmula; diferença = 0 → "OK", senão "Verificar"):

   | Nível | Linhas | Documentos | Lotes | Débito | Crédito |
   |---|---|---|---|---|---|
   | Base | `COUNTA` da chave | — | — | `SUM` Débito | `SUM` Crédito |
   | Documentos | `SUM` Linhas | `ROWS` | — | `SUM` | `SUM` |
   | Lotes | `SUM` | `SUM` Documentos | `ROWS` | `SUM` | `SUM` |
   | Dias | `SUM` | `SUM` | `SUM` Lotes | `SUM` | `SUM` |
   | **Ferramenta** (valor do motor) | valor | valor | valor | valor | valor |
   | Diferenças (cada nível − Base; Ferramenta − Base) | | | | | |

   A linha Ferramenta prova que o Excel recalculou o mesmo que o motor; é a única linha de valores do quadro.
3. **Quadro de testes:** código, teste, nível, severidade, ocorrências por fórmula (`COUNTIF` na coluna do teste),
   ocorrências em Excecoes (`COUNTIF` do código), ocorrências pela ferramenta (valor), "confirmadas na origem"
   (`COUNTIFS` código + "Sim"), conferência (`"Confere"` quando as quatro contagens são iguais), status
   (`OK` / `Verificar` / `Info`). Info não vai para Excecoes: as duas colunas de Excecoes ficam "—". **Exceção:** as
   linhas do grupo Conferir com aprovação (I4a) estão em Excecoes e são conferidas como as exceções (as quatro
   contagens iguais), mas o status continua "Info" (nunca "Verificar"); os indicadores trazem a contagem do grupo.
4. **Composição por origem (Fase 14):** documentos e linhas por origem do documento (`COUNTIFS` e `SUMIFS` sobre
   Documentos), lotes com intervenção manual (`COUNTIF` em Lotes), lançamentos e linhas de continuação de histórico
   (`COUNTA` e `COUNTIF` sobre a Base) e, **por segmento**, o débito das linhas manuais e das automáticas (`SUMIFS` na
   Base pelos códigos de "Lcto Manual?"); cada número ao lado do valor da ferramenta, com a coluna "Conferência".
   Valores nunca são somados entre tipos de saldo e moedas.
5. **Documentos desbalanceados:** até 50 linhas com `INDEX` sobre Documentos (lista gerada pelo motor como números de
   linha, com tratamento de vazio); nota com o total quando passar de 50.
6. **Conclusão automática** (texto montado pelo motor, na língua da exportação), com as frases condicionadas:
   balanceamento por nível; quantos desbalanceados têm compensação adjacente; quantos documentos atingiram o limite
   de linhas; testes com Erro. Sem juízo de causa: "indícios" e "a confirmar pelo analista".

### 7.8.1 Como foi implementado (Fase 11, `src/worker/modules/ct2Integrity/workpaper.ts`)

- Ordem das abas: Resumo, Criterios, Documentos, Lotes, Dias, Excecoes (e `Excecoes (2)`… acima do limite), Perfil,
  Base, Rastreabilidade; em inglês, Summary, Criteria, Documents, Batches, Days, Exceptions, Profile, Base, Traceability.
- **Coluna Segmento** (texto "Saldo 1 · Moeda 01") na Base, em Documentos, Lotes e Dias: o Resumo e o Perfil filtram por
  ela, porque um critério só com dígitos ("01") é tratado como número pelo COUNTIFS do Excel.
- Base: Arquivo, Linha na origem, Segmento, as colunas mapeadas (ordem da seção 2) e as demais colunas da extração
  (ordem de primeira aparição), depois as colunas de fórmula. Textos comparados com `EXACT` (o "=" do Excel ignora
  maiúsculas; o motor não). Tipos de lançamento comparados por `COUNTIF(P_TIPO_xx, tipo)`.
- Documentos: valor "Linha do lote na aba Lotes" — B4 compara essa linha com a do documento vizinho (mesmo segmento,
  data, lote e sub-lote), em vez de repetir os quatro campos. E2 fica vazio quando a última linha não é numérica.
- Matriz: cada coluna tem um nível de referência (linhas, débito e crédito: Base; documentos: Documentos; lotes:
  Lotes); o próprio nível de referência é comparado com a linha Ferramenta. Linha "Maior diferença" por coluna.
- Quadro de testes: ocorrências de B4 = documentos com B1 (todo B1 é diagnosticado); P1 e P2 = grupos do Perfil.
  "Situação" é OK sem ocorrências, Verificar com ocorrências, Info para testes Info; a conferência é a coluna
  "Conferência".
- Perfil: COUNTIFS/SUMIFS sobre a Base por segmento e valor (critério `"=valor"`); cada grupo tem a contagem da
  ferramenta e "Conferência". Limitação declarada na aba: códigos só com dígitos que diferem nos zeros à esquerda
  são somados juntos pelo Excel.
- Abas de resumo (Resumo, Criterios, Perfil, Rastreabilidade) impressas em paisagem, ajustadas à largura.

### 7.9 Limites

- **Até 600.000 linhas por exportação** (CI-8; decisão de 30/10/2026, que substitui o teto de 300.000 de 29/10/2026):
  um ano de uma extração típica (cerca de 450 mil linhas) com folga. Acima disso a exportação é bloqueada, com a
  mensagem para dividir a extração (por exemplo, por semestre ou trimestre) e analisar cada parte; a tela já avisa
  antes do clique. A leitura, os testes e o quadro de testes valem para qualquer tamanho.
- **Base em abas de dias inteiros:** depois de 300.000 linhas, a Base continua em "Base (2)", "Base (3)"…, sempre no
  início de um dia (segmento + data). Documentos e lotes estão dentro de um dia, então nenhum bloco fica dividido;
  Documentos ganha a coluna "Aba da Base"; as fórmulas da matriz, do quadro de testes e do Perfil somam todas as abas;
  Excecoes aponta a aba e a linha de cada linha com exceção. Um dia maior que uma aba do Excel não pode ser gravado
  (CI-8, mensagem clara). E1 na primeira linha de uma aba é "Não": a chave da linha começa pela data.
- Medido na Fase 11 (`docs/MEDICOES.md`): 40 mil linhas, 29 MB e 14 s de recálculo; 300 mil, 218 MB e 140 s; 1 milhão
  não é viável (com ~80 colunas a Base passa de 4 GB sem compressão, o limite de uma parte do ZIP sem ZIP64; só com
  as colunas mapeadas, 465 MB e o LibreOffice esgota 15 GB de memória ao recalcular). Excel: 1.048.576 linhas por aba.
- A gravação para com erro claro se uma aba passar de 4 GB sem compressão (nunca um arquivo corrompido).
- Fórmula nunca trocada por valor para caber: decisão do usuário.
- **Fase 14 (medições em `docs/MEDICOES.md`, 11/11/2026):** com as colunas novas (três de fórmula a mais por linha da
  Base, entidades e contexto da Excecoes) o recálculo no LibreOffice ficou em 169 s com 300 mil linhas (251 MB, maior
  aba 2,2 GB sem compressão, geração em 60 s) e 301 s com 600 mil (502 MB, duas abas da Base, cerca de 2 min de
  geração); matriz e quadro todos OK/Confere. O LibreOffice usou cerca de 11,4 GB recalculando 600 mil linhas e uma
  tentativa foi encerrada por falta de memória na máquina de 15 GB: **o teto continua em 600.000 linhas** (CI-8) e a
  conferência no Excel com uma extração real fica pendente.

### 7.10 Como foi implementado (Fase 14, `workpaper.ts`, `workpaperLabels.ts`)

- **Base:** as seis colunas de entidade mapeadas entram com as demais colunas mapeadas; as colunas de teste I3a, I3b,
  I4a, I4b e I4c ocupam o lugar das de I3 e I4 (seção 7.4).
- **Documentos:** `Linhas manuais`, `Linhas automáticas` e `Origem do documento` por fórmula sobre o bloco contíguo da
  Base (`SUMPRODUCT(COUNTIF(<bloco>, P_COD_MANUAL))`). **Lotes:** `Documentos manuais`, `Documentos mistos` e
  `Intervenção manual?` por `COUNTIF` sobre o bloco de Documentos.
- **Excecoes:** `Grupo`, contexto por `INDEX` na Base, `Motivo` e `Confirmada na origem?` (seção 7.7). O `Motivo` usa
  `FIXED(valor, 2)` para os valores e `RIGHT("0"&DAY(x),2)&"/"&RIGHT("0"&MONTH(x),2)&"/"&YEAR(x)` para as datas;
  **nunca `TEXT`**, cujo código de formato depende do idioma do Excel. Os separadores decimais saem como os do Excel de
  quem abre a planilha; o texto dos rótulos é o do idioma escolhido na exportação (pt/en).
- **Resumo:** bloco "Composição por origem" (seção 7.8, item 4). As linhas de I4a entram no quadro de testes como o
  grupo Conferir com aprovação: contadas na Base, em Excecoes e "confirmadas na origem", com status "Info".
- **Criterios:** nomes `P_COD_MANUAL` e `P_COD_AUTO`, descrição dos testes novos, da origem do documento e das
  limitações da seção 10.
- `tests/support/xlsxEval.ts` avalia as funções novas; o determinismo byte a byte continua.

### 7.11 Plano de contas e C1–C6 na planilha (18/11/2026; C6 em 01/12/2026; `workpaper.ts`, `workpaperLabels.ts`)

- **Aba PlanoContas** (em inglês, ChartOfAccounts), depois da Criterios, só quando um plano foi carregado: uma linha
  por conta distinta, na ordem de leitura, com Conta e as colunas de marca lidas, gravadas "Sim", "Não" ou vazio
  (desconhecida ou com marcas diferentes): exatamente o que o motor usou. Nomes definidos `PC_CONTA`, `PC_CC_ACEITA`,
  `PC_CC_OBRIG`, `PC_ITEM_ACEITA`, `PC_ITEM_OBRIG`, `PC_CLVL_ACEITA` (só os das colunas lidas).
- **Base:** duas colunas auxiliares, "Linha da conta D na aba PlanoContas" e a do C:
  `=IF(AND({Deb}<>"",OR(COUNTIF(P_TIPO_PD,{Tipo})>0,COUNTIF(P_TIPO_DEB,{Tipo})>0)),IFERROR(MATCH({Deb},PC_CONTA,0)+1,""),"")`
  (vazia quando o lado não vale para o tipo de lançamento ou a conta não está no plano), e uma coluna por teste C
  ligado: `"Sim"` se um dos lados falha, com `INDEX(PC_<marca>, linha − 1)` = Sim ou Não e a entidade do lado vazia ou
  preenchida, como no motor; coluna de entidade ausente da extração vale `""`. Sem plano, ou teste desligado, a coluna
  não é gerada. As colunas entram nas contagens de Documentos e do Resumo e no quadro de testes como os demais testes
  de linha (fórmula = lista = confirmada = ferramenta). **C6:** `"Sim"` quando um lado vale para o tipo de lançamento,
  tem a conta preenchida e a sua "Linha da conta … na aba PlanoContas" está vazia (conta fora do plano).
- **Excecoes:** "Motivo" por fórmula com o texto do motor (`Conta D … exige centro de custo; C Custo Deb vazio`),
  montado a partir das colunas de contexto, nunca com `TEXT`.
- **Criterios:** a descrição de C1–C6, o arquivo do plano e o número de contas; sem plano, C1–C6 aparecem "Sem plano
  de contas". **Rastreabilidade:** a linha do plano (arquivo, tamanho, aba, linha do cabeçalho, linhas, contas, com
  marcas diferentes, marcas desconhecidas, formato, partes do ZIP, SHA-256); o CI-11 entre as verificações.
- **Teto:** continua 600.000 linhas, também com o plano (decisão de 18/11/2026). No LibreOffice, 300 mil linhas com o
  plano recalculam em 274 s com 13,2 GB de memória (sem o plano, 155 s e 5,8 GB; `docs/MEDICOES.md`); a conferência no
  Excel com uma extração grande e o plano fica com o usuário.

### 7.12 Exportação da seleção (22/12/2026; `selection.ts`)

O botão **Exportar seleção** da Análise gera um Excel só com as linhas da tabela aberta, com os filtros e a ordem da
tela. Não substitui a planilha das seções 7.1 a 7.11, que continua a prova de que nada ficou de fora.

- **Selecao:** a tabela, cada filtro em vigor (os que a tabela ignora não aparecem), a ordenação, os totais por
  segmento, os parâmetros, os arquivos com SHA-256, o SHA-256 da configuração e as verificações da análise completa.
- **Linhas:** todas as colunas da tabela (também as escondidas em "Colunas"; na Base, as demais da extração só com
  "Mostrar todas as colunas"), como **valores**: um recorte não tem os blocos completos da Base para recalcular.
- **Conferência:** a contagem de linhas e o débito e o crédito por segmento são fórmulas sobre Linhas, ao lado dos números da
  ferramenta ("Confere"/"Verificar"). Em Ocorrências, onde a mesma linha pode se repetir, débito e crédito são os das
  linhas distintas, calculados pela ferramenta e sem fórmula.
- **Regras comuns:** verificação bloqueante que falha exige confirmação, gravada no arquivo; nenhuma data anterior a
  1901 (CI-7); mesmos bytes para a mesma entrada; até 600.000 linhas; seleção vazia não é exportada. Só em português.
- **Nome:** `CT2_Selecao_<Tabela>_<data da execução>.xlsx`.

## 8. Invariantes (verificados a cada execução)

| Código | Regra | Bloqueia exportação |
|---|---|---|
| CI-1 | Reconciliação de leitura por arquivo (seção 2), nenhum valor fora das colunas com título; SHA-256, CRC32 e tamanho de cada entrada do ZIP | sim |
| CI-2 | Base ordenada por segmento e chave da linha; cada documento de um segmento em um único bloco contíguo; blocos de documento cobrem todas as linhas sem sobreposição; idem lotes sobre documentos e dias sobre lotes | sim |
| CI-3 | Σ débito e Σ crédito (centavos) iguais em Base, Documentos, Lotes, Dias e total | sim |
| CI-4 | Valores legíveis em toda linha de detalhe: chave completa, linha, tipo de saldo e moeda preenchidos, data válida, valor legível (vazio só em continuação de histórico), códigos numéricos inteiros, referências de string válidas. A tela lista as 5 primeiras linhas de origem com problema de cada arquivo | sim |
| CI-5 | Para cada teste, ocorrências pelas marcas de linha/nível = linhas da Excecoes (Erro/Alerta) | sim |
| CI-6 | Contagens: documentos = pares segmento + chave distintos; lotes e dias idem | sim |
| CI-7 | Exportação: nenhuma data zero ou anterior a 1901; nenhuma mesclagem sobreposta (mesmas regras 9 e 10 do CFGR700) | sim |
| CI-8 | Base com até 600.000 linhas (limite da planilha amarrada, seção 7.9), em abas de dias inteiros que cabem numa aba do Excel | sim |
| CI-9 | Alerta: coluna opcional ausente (lista dos testes desligados por isso; desde a Fase 14 também as colunas de entidade ausentes, com o aviso de que toda mesma conta cai em I3b quando nenhuma está mapeada) | não |
| CI-10 | Alerta: período informado não cobre todas as datas lidas (as fora do período viram E5) | não |
| CI-11 | Alerta: plano de contas legível (seção 6.3.1): nenhuma conta repetida com marcas diferentes e nenhuma marca que não seja Sim/Não nas colunas lidas; passa quando não há plano | não |

Exportação com invariante bloqueante falhando: mesma regra do CFGR700 (confirmação explícita registrada no Resumo e
na Rastreabilidade).

**Versão da configuração (01/12/2026):** `schemaVersion` 6: o teste C6 (ligado, Alerta) entra com o padrão, logo
depois do C5, ao migrar das versões 4 e 5 (as anteriores recebem todos os testes C pela migração da versão 4); o resto
não muda. As cópias de segurança antigas são restauradas pela mesma migração.

**Versão da configuração (30/11/2026):** `schemaVersion` 5: E3 passa a **Info** por padrão. Ao migrar das versões 2, 3
e 4, o E3 com a severidade do padrão antigo (Alerta) passa a Info; Erro, escolhido de propósito, é mantido; o resto não
muda. As cópias de segurança antigas são restauradas pela mesma migração.

**Versão da configuração (18/11/2026):** `schemaVersion` 4: os testes C1–C5 (ligados, Alerta) e o bloco `chart`
(títulos das colunas do plano, aliases e valores Sim/Não) entram com os padrões ao migrar das versões 1, 2 e 3; o
resto é mantido. As cópias de segurança antigas são restauradas pela mesma migração.

**Versão da configuração (Fase 14):** `schemaVersion` 3. A versão 2 (e a 1, que antes já migrava para a 2) é migrada ao
ler (`readCt2Config`, `src/config/ct2IntegritySchema.ts`): as seis colunas de entidade entram com os padrões; o
`enabled` do I3 antigo passa para I3a e I3b e o do I4 para I4a, I4b e I4c; **as severidades vêm do padrão**
(I3a Info, I3b Alerta, I4a Info, I4b Info, I4c Alerta), o "Alerta" do I4 antigo não é herdado. As cópias de segurança
com a configuração da versão anterior são restauradas pela mesma migração; a configuração salva no computador é
migrada ao abrir e regravada na versão 3.

**Como são conferidos (Fase 10, `src/worker/modules/ct2Integrity/checks.ts`):** cada invariante reconta por um
caminho próprio. CI-3 soma as linhas na ordem de leitura (sem a ordem da base) e compara com a base ordenada, os
documentos, os lotes, os dias, os segmentos e os totais da leitura. CI-5 conta, para cada teste de Erro ou Alerta, as
marcas do nível e as linhas da lista de exceções. CI-6 conta as chaves distintas (segmento + chave) com uma tabela de
dispersão, sem a ordem da base, e compara com os blocos e com as contagens da leitura. CI-9 lista as colunas
opcionais ausentes de todos os arquivos (teste desligado) e de parte deles (essas linhas ficam fora do teste ou com o
campo vazio). CI-10 conta as linhas com data válida fora do período.

**Detalhes da aplicação dos testes (Fase 10):** valor ilegível (CI-4) conta 0 nas somas e fica fora de I2 e da parte
de valor de I1 e de I4a–I4c; data inválida fica fora de E5 e o dia sem data válida, de E6; Seq CTK vazio não é sequência
(P3); grupo de rotina ou de lançamento padrão vazio é um grupo próprio (P1); B4 só diagnostica documentos com B1, e
B5 só existe com B4 ligado (a configuração recusa B4 sem B1 e B5 sem B4). O teste ligado cuja coluna opcional falta em
todos os arquivos aparece como "sem a coluna" no quadro de testes.

## 9. Tela do módulo

Segue `docs/INTERFACE.md` (arquivos, processamento, reconciliação, tabelas, exportação, configuração) com:

- **Revisão do fluxo (decisões do usuário de 25/11/2026):** quatro visões, as mesmas das três ferramentas —
  **Leitura · Visão geral · Análise · Exportação** (Configuração e Ajuda no pé). A Leitura é a integridade dos arquivos e
  da leitura, com a **matriz de amarração**; com tudo conferindo, uma linha verde com "Ver detalhes" (recolhidos), aberta
  quando algo falha; o quadro de testes saiu dela (está na Análise). A Visão geral é "o que há na extração", sem repetir
  a faixa de indicadores-chave. A Análise junta os antigos Achados e Tabelas num lugar de trabalho: os testes à
  esquerda, a tabela no centro, o documento da linha escolhida à direita. Nada do que se consultava saiu: só as
  duplicações (as "primeiras ocorrências" de cada teste são a tabela Ocorrências filtrada pelo teste; os documentos
  desbalanceados são Documentos com B1, com a compensação na coluna B4; os maiores documentos são Documentos ordenada
  por Linhas, com P4 na lista de testes). **Segunda revisão (26/11/2026):** a coluna da esquerda saiu — os testes são o
  filtro **Teste** da barra (a mesma lista, com os mesmos números) e a tabela ocupa a tela; o documento abre num painel
  por cima da tabela; a Visão geral começa pelo resultado da análise.
- **Parâmetros** da execução (seção 6.5), no botão **Parâmetros** no fim da barra da Análise (antes, no topo da lista de testes): os testes rodam com os
  padrões e são reaplicados em segundos quando um parâmetro muda, sem reler os arquivos (decisão de 29/10/2026).
- **Filtro comum** à Visão geral e à Análise, com o estado na área de trabalho do módulo (substitui o seletor de
  segmento de cada visão): Segmento, Origem do documento (uma ou mais), Rotina, Lote, Dia e, desde 25/11/2026,
  **Período** (de/até), **Conta** e **Valor**. Cada filtro ativo é um chip removível e há um botão que limpa todos;
  clicar num elemento de gráfico ou num número cria o filtro correspondente.
  Semântica (`Ct2Filter`, `src/worker/modules/ct2Integrity/filter.ts`): uma **linha** passa quando o seu bloco está no
  segmento, no dia, no período e no lote, a origem do **seu documento** é uma das escolhidas e a **sua própria** rotina,
  conta e valor são os escolhidos; um documento, lote ou dia passa quando **ao menos uma** das suas linhas passa. Todo
  número da Visão geral e da lista de testes é calculado sobre o que passa. Contagens podem somar segmentos; débito, crédito e
  percentuais em valor aparecem por segmento (seção 5).
  - **Período** (`dates`): datas de lançamento entre as duas pontas, inclusive; uma ponta vazia fica aberta. É atributo
    do bloco do dia, como o Dia (os dois podem estar ativos: valem juntos).
  - **Conta** (`account`): a conta de débito **ou** a de crédito da linha é igual ao código ou, com "Começa com"
    (padrão da tela), começa por ele. Sem plano de contas nem conta sintética: só o texto das colunas mapeadas.
  - **Valor** (`amount`): o "Valor" da linha, em centavos inteiros, entre o mínimo e o máximo, inclusive; uma ponta
    vazia fica aberta. A tela lê o texto pt-BR ("1.234,56") com `centsFromBrText` (nunca `parseFloat`) e recusa outro
    formato, com o nome do campo, e o mínimo maior que o máximo. O valor é o lido (o vazio de uma linha de continuação de histórico é 0); valor
    ilegível nunca passa.
  - Origem, rotina, conta e valor olham a **linha**; segmento, dia, período e lote, o bloco.
- **Aplicabilidade por tabela** (o filtro que não se aplica é ignorado e a tela o esmaece, com a dica "não se aplica a
  esta tabela"):

  | Tabela | Segmento | Dia | Período | Lote | Origem | Rotina | Conta | Valor |
  |---|---|---|---|---|---|---|---|---|
  | Documentos | sim | sim | sim | sim | sim | sim | sim | sim |
  | Lotes | sim | sim | sim | sim | não | não | não | não |
  | Dias | sim | sim | sim | não | não | não | não | não |
  | Ocorrências | sim | sim | sim | sim | sim | sim | sim | sim |
  | Contas | sim | sim | sim | sim | sim | sim | sim | sim |
  | Base | sim | sim | sim | sim | sim | sim | sim | sim |

  Em Ocorrências, com filtro de origem, rotina, conta ou valor ativo (os que olham a linha), os achados de lote e de dia
  ficam **fora** das contagens e da tabela (não têm origem, rotina, conta nem valor de linha). Além do filtro comum, as
  tabelas têm busca (na barra de filtros da Análise; mantida ao trocar de tabela), **Teste**, grupo (Ocorrências), "só
  lotes com intervenção manual" (Lotes) e documento (Base, usado por "Ver na Base").
- **Filtro avançado (11/12/2026; `src/shared/advancedFilter.ts`, aplicado em `tables.ts`):** condições "coluna, operador,
  valor" sobre **qualquer coluna da tabela aberta** (na Base, também as demais colunas da extração, mesmo com "Mostrar
  todas as colunas" desligado, e as colunas Sim/Não dos testes, o que permite combinar testes, como "I1 = Sim e I2 =
  Não"). Dentro de um grupo as condições se ligam por E (todas) ou OU (ao menos uma); os grupos se ligam entre si por E
  ou OU — um nível de parênteses. Operadores: texto — igual a, diferente de, contém, não contém, começa com, na lista,
  vazio, não vazio; valor, número e data — igual a, diferente de, maior que, maior ou igual a, menor que, menor ou igual
  a, entre (extremos incluídos), vazio, não vazio. Regras de comparação: o texto é comparado sem diferenciar maiúsculas
  e acentos (como a busca), sem os espaços das pontas; "na lista" compara o texto exato, escolhido entre os valores da
  coluna (até 300 valores distintos; acima disso a coluna não oferece lista); valores em centavos inteiros, datas como
  número de dia, sem fuso; **célula vazia passa em "diferente de" e "não contém"** e nunca em comparação de valor. O
  filtro avançado se soma ao filtro comum, ao Teste, à busca e aos filtros próprios da tabela **por E**, é avaliado no
  worker sobre as mesmas células que a tela mostra e **cada tabela guarda o seu** (as colunas diferem); o filtro Teste
  conta as linhas de cada tabela com o filtro avançado dela, e os documentos mistos com o de Documentos — o número da
  lista continua igual ao total da tabela que ele abre (`tests/unit/ct2AdvancedFilter.test.ts`). Coluna inexistente ou
  condição incompleta é recusada com mensagem. Medido com 1 milhão de linhas sintéticas: 0,1 a 0,3 s por filtro;
  "contém" no histórico, 0,9 s.
- **Filtro Teste (25/11/2026, na barra desde 26/11/2026; comando `tests`, `src/worker/modules/ct2Integrity/testList.ts`):**
  os testes com nível em grupos — Erro, Alerta (as exceções), Conferir com aprovação (I4a e os
  documentos mistos) e Informativo —, cada um com o número de linhas que a escolha abre; os sem ocorrência, desligados
  ou sem a coluna em "Mostrar sem ocorrência"; P1 e P2 ficam no perfil da Visão geral. A escolha filtra a **tabela aberta quando ela lista o
  teste** — Documentos (testes de documento, P3 e P4), Lotes (de lote), Dias (de dia), Base (de linha), pelas marcas —
  e **Ocorrências** nos demais casos; a regra do teste (a mesma da aba Criterios) aparece numa linha abaixo da barra.
  O worker conta, sob o filtro comum (a parte que cada tabela aplica), as linhas de cada tabela com cada teste: o
  número da lista é o total da tabela que ele abre (testado em `tests/unit/ct2Tests.test.ts` para seis filtros). Os
  documentos mistos abrem Documentos com a origem Misto.
- **Visão geral (tudo respeita o filtro; ordem de importância desde 26/11/2026):** (1) o **resultado da análise** —
  documentos (B1), lotes (B2) e dias (B3) desbalanceados em destaque e os demais testes com ocorrência por nível, cada
  número o total da tabela do nível do teste (Ocorrências para os de linha; Documentos com a origem Misto para os
  mistos) sob o mesmo filtro, que ele abre (`ct2AnalysisResult`, testado em `tests/unit/ct2Tests.test.ts`); (2) a
  **intervenção manual** — documentos por origem (Automático, Manual, Misto, Não identificado), lotes com intervenção
  manual e % do débito em linhas manuais por segmento; (3) débito e crédito por segmento, com as linhas de continuação de
  histórico numa nota; lançamentos, documentos e lotes **da seleção** só com filtro ativo (sem filtro, são os da faixa
  de indicadores-chave); distribuição por
  rotina (linhas, documentos ou débito, empilhada por origem); distribuição por dia (linhas ou débito; dias não úteis
  marcados pela regra do E6 e os feriados da plataforma); tabela dos lotes com intervenção manual (a lista vem
  limitada, com o total dito na tela); perfil P1/P2 recolhido. **Lotes e Dias ignoram origem, rotina, conta e valor**
  quando o filtro os traz (seção 13).
- **Documento da linha** (comando `document`), num painel lateral por cima da tabela em qualquer largura (26/11/2026): a chave, a data, a origem por segmento, as rotinas, débito e
  crédito **por segmento**, a situação de B1/B4 e as linhas do documento (limitadas, com o total dito) com as colunas
  mapeadas, as entidades, "Valor Moeda1" quando difere de "Valor", "Lcto Manual?", as marcas dos testes e o motivo;
  "Ver na Base" abre a Base da Análise filtrada pelo documento. Desde 30/11/2026, organizado como o detalhe da conta
  do Plano de contas: etiquetas de resumo, blocos Identificação e Origem das linhas, a diferença por segmento e os
  achados reunidos num bloco, cada um levando à sua linha. Detalhes de comportamento em `docs/INTERFACE.md`.
- **Faixa de indicadores-chave:** Lançamentos (linhas com valor), Documentos, Lotes, Desbalanceados, Exceções (Erro +
  Alerta), Para conferência (ocorrências de I4a + documentos mistos) e Período.
- **Tabelas da Análise:** Ocorrências (a antiga Exceções, aberta primeiro; com Conta D e C, as entidades mapeadas, Valor, Valor Moeda1, Histórico, Rotina, Lcto Manual?, Motivo e
  Grupo: Exceção, Conferir com aprovação ou Informativo; filtro por grupo; **a tela lista os três grupos**, a planilha
  só os dois primeiros), Documentos (com "Origem do documento"), Lotes (com "Documentos manuais" e "Documentos
  mistos"), Dias, Base (com as colunas de teste; as demais colunas da extração sob
  "Mostrar todas as colunas"), virtualizadas e paginadas no worker.
- **Contas (22/12/2026; `accounts.ts`):** uma linha por segmento e conta, com lançamentos e valor a débito e a crédito,
  **movimento (D − C)**, linhas manuais e linhas com exceção (Erro ou Alerta), calculados sobre as linhas que passam no
  filtro comum. "Agrupar por" troca a conta por centro de custo ou item contábil (filial), quando a extração tem a
  coluna. Cada lado da linha vai para o seu código (o débito para a conta débito, o crédito para a conta crédito);
  continuação de histórico e tipo desconhecido não têm lado. **Com filtro de conta, só o lado da conta filtrada
  entra**, sem a contrapartida. É o movimento da extração, não o saldo contábil. Código vazio aparece como "(vazio)".
  Invariante: em qualquer agrupamento, sem filtro de conta, a soma é o débito e o crédito dos segmentos. Clicar numa
  conta abre a Base com a conta exata e o segmento (a linha inteira, com os dois lados); "(vazio)" não abre. A tabela
  não tem filtro Teste nem filtro avançado.
- **Totais da seleção (22/12/2026):** acima de cada tabela, débito, crédito e diferença das linhas sob todos os
  filtros, por segmento. Documentos, Lotes e Dias somam o bloco inteiro de cada linha da tabela; Ocorrências soma cada linha
  da extração uma vez (as ocorrências de documento, lote e dia ficam fora).
- **Conclusão automática (22/12/2026):** o texto do Resumo (seção 7.8, item 6; `conclusion.ts`) aparece na Visão geral,
  com "Copiar texto". Vale para a extração inteira e não segue o filtro.
- **Exportação:** idioma pt/en; nome sugerido `CT2_Integridade_<AAAA-MM>_<data da execução>.xlsx` (com mais de um mês,
  `<AAAA-MM>_a_<AAAA-MM>`).
- **Implementado na Fase 12:** os links do quadro levam a Exceções pelo código (testes de Erro e Alerta) ou à tabela do
  nível pelo teste (Info: B4, E2, P3 e P4 em Documentos; E6 em Dias); P1 e P2 ficam no perfil do painel. A ocorrência
  de B4 é o número de documentos com B1 (todos são diagnosticados). Com um segmento escolhido, o resultado de B4 é
  recontado no segmento; os demais resultados aparecem só em "Todos os segmentos".

## 10. Limitações a declarar (Critérios e painel)

- A análise cobre só as linhas presentes na extração; lançamentos excluídos antes da extração não aparecem (ver o
  módulo CFGR700).
- A amarração depende da ordenação da Base; reordenar ou inserir linhas na Base quebra os blocos e a matriz de
  amarração passa a mostrar "Verificar".
- B4 e P4 são indícios: compensação adjacente e limite de linhas não provam a causa do desbalanceamento.
- E2 vale só para a numeração 001–999 enquanto a regra após A00 não estiver confirmada.
- **Sem coluna de entidade mapeada, toda mesma conta cai em I3b** (sem efeito contábil): I3a nunca ocorre. A
  Critérios da planilha diz isso e o CI-9 lista as colunas ausentes.
- **A origem do documento depende de "Lcto Manual?"**: sem a coluna (ou sem código reconhecido) o documento é Não
  identificado e I4b nunca marca (toda linha é não manual e cai em I4c).
- **MATCH do Excel × motor (C1–C6):** o `MATCH(…, PC_CONTA, 0)` da planilha ignora maiúsculas e minúsculas e aceita os
  curingas `*` e `?`; o motor compara o texto exato da conta. As contas são códigos de dígitos, então na prática dão o
  mesmo resultado; o quadro de testes mostra qualquer diferença.
- **COUNTIF do Excel × motor:** o `COUNTIF(P_COD_MANUAL, …)` da planilha ignora maiúsculas e minúsculas e compara como
  número os códigos só com dígitos (`01` = `1`); o motor compara o texto exato. Códigos de "Lcto Manual?" que só
  diferem nisso podem dar origens diferentes no Excel e no motor; o Resumo mostra a diferença na coluna Conferência.
- Na Visão geral (visão por documento), um documento com linhas de mais de uma rotina conta em **cada** rotina; a soma por
  rotina de documentos pode passar do total de documentos (a de linhas e a de débito não).
- O módulo não identifica o usuário que fez o lançamento (seção 12, item 4); a análise por usuário é do módulo
  CFGR700.
- **C1–C6 dependem do plano de contas carregado** e valem para a versão do plano carregada (SHA-256 na
  Rastreabilidade); o plano exportado hoje pode diferir do vigente na data dos lançamentos. Uma conta criada depois da
  exportação do plano aparece em C6 (plano desatualizado), não só um lançamento em conta inválida: exportar o plano
  vigente no período reduz esse ruído. C6 não confere se a conta é sintética, bloqueada ou de outra classe (o plano
  lido pela CT2 traz só a conta e as marcas de entidade).

## 11. Testes da ferramenta

- **Sintéticos (versionados):** gerador de extração CT2 `.xlsx` com o layout real (linha de título, linha em branco,
  cabeçalho com espaços à direita, ~80 colunas, códigos como texto e como número). Um caso por regra: documento
  balanceado; par desbalanceado que se compensa (documento com 1.000 linhas `001`–`999` + `A00` e continuação no
  seguinte); desbalanceado sem compensação; I1 em cada variação; I2; I3a (só o CC difere; só o item difere), I3b (com
  e sem colunas de entidade); I4a, I4b, I4c e "Valor Moeda1" vazio (não testado); documento de cada origem
  (Automático, Manual, Misto, Não identificado) e lote com e sem intervenção manual; I5; E1 dentro do arquivo e entre dois
  arquivos; E2; E3; E4; E5; E6 com sábado e feriado; Seq CTK em dois documentos; documento com linhas em dois
  segmentos (moedas `01` e `02`, mesmas linhas, cada segmento balanceado e sem E1); coluna opcional ausente; coluna
  obrigatória ausente; chave incompleta; valor ilegível.
- **Planilha:** `xlsxEval` avalia todas as fórmulas da exportação sintética e confere: matriz de amarração toda OK,
  quadro de testes "Confere", cada status de Documentos/Lotes/Dias = motor, Excecoes toda "Confirmada"; alterar um
  parâmetro (ex.: `P_TOL`) no avaliador muda os status como o motor muda; determinismo byte a byte.
- **Locais (fora do git):** as extrações reais em `local/ct2/` e `local/ct2/golden-ct2-integrity.json`
  (`tests/local/ct2Golden.test.ts`, formato no cabeçalho do teste): linhas, documentos e, por segmento, linhas,
  documentos, débito e crédito (Fase 9); desbalanceados, diferença e documento que compensa (B1 e B4, Fase 10). Medição de tempo
  e memória com extrações sintéticas grandes: `MEDIR_CT2=1 npm run test:local` (`tests/local/ct2Measure.test.ts`;
  os arquivos são gerados uma vez na pasta temporária do sistema).
- **Ponta a ponta:** escolher o módulo, carregar o sintético, conferir painel e exportação, sem requisição externa.
- **Motor (Fase 10, versionado):** `tests/synthetic/ct2EngineFixture.ts` tem um caso por regra e a lista exata de
  exceções esperadas, os resultados de B4 e dos testes Info; `tests/unit/ct2Analysis.test.ts` confere também a
  tolerância, testes desligados, severidade trocada, duplicidade entre arquivos, colunas opcionais ausentes e
  invariantes que falham numa análise adulterada.

## 12. Pendências (decidir com o usuário antes de implementar o item)

Situação em 20/10/2026 (decisões na seção 13):

1. **Limite de linhas por documento — decidido.** O parâmetro é o `MV_NUMLIN` do Protheus e vale por **documento**
   (P4). Ainda em aberto, sem bloquear: se o limite varia por rotina (o parâmetro da execução é editável).
2. **Numeração após `A00` — pendente.** O usuário acredita que segue `A00`, `A01`, …; confirmar `A00`–`A99` e o que
   vem depois de `A99` (função Soma1). Necessária para E2 completo; até lá, E2 vale para 001–999 (seções 4 e 10). A
   ordenação já está decidida: ordem do texto (seção 4).
   Com o `MV_NUMLIN` aumentado, linhas depois de `A00` passam a aparecer: um bom momento para obter a evidência.
3. **"Lcto Manual?" — decidido.** Mesma regra e mesmos códigos configuráveis do módulo CFGR700 (P2).
4. **Usuário em "Origem" — fora do escopo.** O usuário avalia que a CT2 não traz o nome de usuário; o texto do campo
   em lançamentos de rotina pode trazer algo no fim, mas o módulo não o interpreta e P2 não usa usuário.
5. **Chave do documento com tipo de saldo e moeda — decidido.** A chave não inclui tipo de saldo e moeda; os dois
   formam o segmento, que separa a análise (seção 3).
6. **Teto do modo amarrado — decidido.** 600.000 linhas por exportação, a Base em abas de dias inteiros a cada
   300.000 linhas; acima, bloquear e dividir (seção 7.9; decisão de 30/10/2026, que substitui a de 29/10/2026).
   Pendente, sem bloquear: o tamanho típico da extração mensal real (o usuário não sabe agora; o teste local mostra).

## 13. Decisões registradas

- 22/12/2026 — Análise na tela e exportação da seleção, pedido do usuário: "relatórios de integridade exportados conforme
  a seleção ou análise", para não depender de um Excel único, "trazendo as principais análises e conferências
  diretamente pela tela do app. E o Excel para algo específico". Escolhido o pacote com a exportação da seleção
  (seção 7.12), os totais da seleção, a visão por conta e a conclusão automática na tela (seção 9). As linhas do recorte
  saem como valores; a planilha completa por fórmulas continua disponível. Nenhum teste nem critério contábil mudou.
- 01/12/2026 — Conta fora do plano de contas (C6), pedido do usuário: a conta da extração que não está no plano deve
  ser alerta, "pois ou o plano de contas está desatualizado, ou houve um lançamento em conta inválida" (no caso real
  analisado, a segunda hipótese).
  - **Novo teste C6** (nível linha, Alerta, ligado por padrão), por lado como C1–C5; só com o plano carregado. Antes, a
    conta fora do plano só era listada na Reconciliação ("fora do escopo pedido", decisão de 18/11/2026), que continua.
  - Na planilha, por fórmula a partir das colunas auxiliares de C1–C5 (linha da conta em PlanoContas vazia com a conta
    preenchida); motivo por fórmula; quadro de testes e Resumo amarrados como os demais.
  - Configuração na versão 6 (seção 8).
- 30/11/2026 — Tipo de saldo (E3) informativo, pedido do usuário: "durante o mês pode ter os dois tipos e não
  necessariamente é um erro, mas ao finalizar é esperado só o tipo 1; se houver outro, deveria vir como informação".
  - **Severidade padrão do E3: Info** (era Alerta). As linhas com outro tipo de saldo continuam marcadas na coluna do
    teste, contadas no Resumo e listadas no grupo **Informativo** da Análise; não são exceção nem entram na aba
    Excecoes. A severidade continua editável na Configuração (quem quiser tratá-lo como exceção no fechamento sobe para
    Alerta ou Erro).
  - Motivo do achado: "Tipo de saldo X; no fechamento, esperado 1" (tela e planilha).
  - O segmento (tipo de saldo + moeda) continua separando o balanceamento; nada muda em B1–B3.
  - Configuração na versão 5 (seção 8, "Versão da configuração").
- 25/11/2026 — Filtros de período, conta e valor (passada visual antes de publicar a 2.5.0), pedido do usuário
  ("opções aprimoradas de filtros"): nenhuma regra contábil muda; os filtros só escolhem o que a tela mostra.
  - **Período** de/até ao lado do Dia (o clique numa coluna do gráfico continua criando o Dia).
  - **Conta** de débito ou de crédito, exata ou por início do código ("Começa com", padrão), e **Valor** mínimo e
    máximo da linha. Os dois olham a linha, como a rotina: Lotes e Dias os ignoram e os achados de lote e de dia saem
    das contagens (mesma regra da origem e da rotina).
  - Invariante da tela mantido e testado com os novos filtros (`tests/unit/ct2Overview.test.ts`): todo número do Painel
    e de Achados é igual ao total da tabela aberta com o mesmo filtro.
- 20/10/2026 — Módulo criado a partir da análise manual de uma extração mensal (validação em Python): aglutinação
  por documento, prova de compensação adjacente e controles de integridade; usuário pediu ferramenta geral de
  integridade (não focada no limite de linhas) e planilha **toda amarrada por fórmulas**.
- 20/10/2026 — Agregação por blocos contíguos (`SUM`/`ROWS`) em vez de `SUMIFS` por linha: na validação manual, a
  versão com `SUMIFS` sobre a base inteira (dezenas de milhares de fórmulas sobre uma base de dezenas de milhares de
  linhas) não recalculou em quase 30 minutos no LibreOffice; a versão por blocos recalculou a pasta em ~1 minuto.
- 20/10/2026 — Pendências da seção 12, respondidas pelo usuário:
  - **Limite de linhas:** o `MV_NUMLIN` do Protheus limita as linhas do **documento** e pode ser aumentado no
    Protheus para evitar o desbalanceamento causado por documentos que passam do limite (1.000 na extração
    observada). P4 mede por documento; o limite é parâmetro da execução.
  - **Numeração:** o usuário acredita que segue `A00`, `A01`, …; continua pendente de confirmação (item 2).
  - **"Lcto Manual?":** o usuário não conhecia os códigos e indicou o módulo do log como referência. Adotada a regra
    já validada no CFGR700 (`REGRAS_CFGR700.md`, seção 5): `1` = Manual, `2` = Automático, outro valor ou vazio =
    Não identificado, códigos configuráveis.
  - **Usuário em "Origem":** fora do escopo.
  - **Chave do documento:** tipo de saldo e moeda **fora da chave** e tratados em separado. Escolhida a separação
    por segmento (tipo de saldo + moeda): o balanceamento de documento, lote e dia é medido dentro de cada segmento,
    sem somar moedas ou tipos de saldo diferentes; a chave da linha (E1) inclui o segmento para não apontar como
    duplicada a mesma linha em duas moedas; a Base é ordenada por segmento para manter os blocos contíguos (CI-2).
    Alternativas rejeitadas: analisar só o tipo de saldo e a moeda esperados (as demais linhas ficariam sem
    balanceamento) e somar tudo com alerta (somaria moedas diferentes).
- 21/10/2026 — Fase 9 (leitura), respostas do usuário:
  - **Liberação:** o módulo fica disponível no site como **prévia**, com aviso de que só lê e reconcilia; painel,
    tabelas e exportação ficam bloqueados até a Fase 10.
  - **Linhas incompletas:** regra **conservadora**: linha com conteúdo e sem nenhum campo da chave é detalhe e falha
    CI-4; linha, tipo de saldo ou moeda vazios falham CI-4; valor vazio é 0 só na continuação de histórico.
  - **Linhas depois de 999:** ordenadas pela **ordem do texto** (`A00` < `A01` < … < `B00`); E2 continua valendo
    só para `001`–`999`.
  - **Padrões de leitura aprovados com o plano:** títulos comparados depois de tirar os espaços das pontas e reduzir
    os repetidos (maiúsculas e acentos contam); título repetido de coluna mapeada é erro; com várias abas vale a que tem o
    cabeçalho (duas é erro); códigos sem espaços nas pontas, célula numérica completada com zeros na largura
    configurada (lote 6, documento 6, linha 3, sub-lote 3, moeda 2, tipo de saldo 1), outros códigos não; serial do
    Excel com fração é CI-4; texto de valor só no formato pt-BR; vários arquivos unidos pelo título das colunas, com
    alerta; o aviso de arquivo trocado mantém a lista de arquivos; arquivos reais da CT2 em `local/ct2/`; arquivos
    de medição na pasta temporária do sistema.
- 29/10/2026 — Fase 10 (motor), respostas do usuário:
  - **B4, dois vizinhos:** testa primeiro o documento **seguinte** do mesmo lote e segmento (na ordem da Base) e
    depois o anterior; aponta o primeiro que compensa. A compensação é **exata**: a soma das duas diferenças é 0,00,
    sem a tolerância do B1.
  - **I4 com "Valor Moeda1" vazio:** a linha fica **fora do teste** (sem valor para comparar), como a ilegível.
  - **P3 e segmentos:** o documento é contado pela **chave do documento sem o segmento**: a mesma contabilização em
    duas moedas não aparece como Seq CTK repetido.
  - **Tela ao fim da Fase 10:** o módulo continua como prévia e a reconciliação ganha um **quadro de testes** com as
    ocorrências de cada teste e os invariantes novos.
  - **Extração com mais de um mês:** não é problema; o período padrão cobre **todos os meses lidos** (do 1º dia do
    mês da menor data ao último dia do mês da maior), e a tela **sinaliza o período analisado** com a quantidade de
    meses (reconciliação e quadro de testes). Antes, o padrão era só o mês da menor data, o que fazia as linhas dos
    meses seguintes caírem em E5. E5 e CI-10 passam a apontar só datas fora de um período informado (tela de
    parâmetros, Fase 12).
- 29/10/2026 — Fase 11 (planilha), respostas do usuário:
  - **Excecoes acima do limite do Excel:** continua em outras abas (`Excecoes`, `Excecoes (2)`, …) e o Resumo soma
    as abas, mantendo a amarração completa. Caso fora da curva: o Protheus não deixa salvar lançamento sem histórico.
  - **Liberação:** a exportação fica disponível no site já na Fase 11 (idioma pt/en e confirmação de invariante
    bloqueante); o módulo continua como prévia até a Fase 12.
  - **Nome do arquivo com mais de um mês:** primeiro e último mês, `CT2_Integridade_<AAAA-MM>_a_<AAAA-MM>_<data>.xlsx`;
    com um mês, `CT2_Integridade_<AAAA-MM>_<data>.xlsx`.
  - **Fórmulas alinhadas ao motor (ajustes técnicos à seção 7.4, aprovados com o plano):** I4 só testa com "Valor
    Moeda1" preenchido; I3 só com as contas preenchidas; `P_TIPO_PD`, `P_TIPO_DEB`, `P_TIPO_CRED` e `P_TIPO_HIST` são
    listas com os valores do tipo na configuração (texto e código), comparadas por `COUNTIF`.
  - **Teto da planilha amarrada (seção 7.9):** com 1 milhão de linhas a planilha não é viável (medições em
    `docs/MEDICOES.md`). Decidido: **bloquear acima de 300.000 linhas por exportação e dividir a extração**; a Base
    continua com **todas as colunas** da extração. Alternativas rejeitadas: Base como valores acima do limite (perderia
    o recálculo dos testes de linha), ZIP64 com 1 milhão de linhas (arquivo de ~500 MB que não recalcula em tempo
    viável) e Base só com as colunas mapeadas. O tamanho típico da extração mensal real ainda não é conhecido.
- 29/10/2026 — Fase 12 (painel e tabelas), respostas do usuário:
  - **Parâmetros da execução depois, com reaplicação:** os testes rodam com os padrões da configuração (período de
    todos os meses lidos); um quadro de parâmetros no painel permite alterar e **reaplicar os testes** em segundos, sem
    reler os arquivos. Painel, tabelas e planilha seguem os parâmetros em vigor. (Substitui "parâmetros antes de
    processar" da seção 9.)
  - **Seletor de segmento** no topo do painel: "Todos os segmentos" (padrão) ou um segmento; indicadores, quadro de
    testes, listas e tabelas seguem a escolha; em "Todos", contagens somadas e valores mostrados por segmento.
  - **Tabela Base:** por padrão as colunas mapeadas e as de teste, com a opção "Mostrar todas as colunas"; a
    planilha continua com todas.
- 30/10/2026 — depois da versão 2.0.0, respostas do usuário:
  - **Um ano numa exportação:** uma extração real de nove meses passava do teto de 300.000 linhas (um ano típico,
    cerca de 450 mil). Decidido: **600.000 linhas por exportação, com a Base
    continuando em outras abas na virada de um dia**, todas as colunas e todas as fórmulas mantidas. Alternativas
    rejeitadas: Base só com as colunas dos testes acima de 300 mil linhas e uma planilha por período (sem uma planilha
    única do ano). Medições em `docs/MEDICOES.md`.
  - **Aba a analisar:** arquivo com mais de uma aba ganha a escolha da aba na lista de arquivos, com "Automática" como
    padrão (a regra de cada análise); se mais de uma aba parece ser da análise, a tela pede a escolha em vez de dar
    erro. Vale para todas as análises.
- 30/10/2026 — conferência com extração real (computador do trabalho): a exportação de uma extração de nove meses,
  com a Base em duas abas, abriu no Excel e recalculou em alguns minutos; a matriz de amarração ficou toda "OK" e o
  quadro de testes todo "Confere". Decidido pelo usuário: **o módulo deixa de ser prévia** (versão 2.1.0).

- 10/11/2026 — Fase 14 (painel de composição, Achados e subtipos de I3 e I4), respostas do usuário
  (`docs/FASE_14_CT2_PAINEL_ACHADOS.md`, seção 2, e as decisões que completaram a especificação):
  - **Navegação:** "o que há na extração" (Painel) separado de "o que verificar" (Achados), como itens próprios do
    trilho; a matriz de amarração passa para a Reconciliação.
  - **I3 e I4 divididos:** I3a (Info, reclassificação entre entidades) e I3b (Alerta, sem efeito contábil); I4a (Info),
    I4b (Info) e I4c (Alerta). Seis colunas de entidade opcionais (seção 2).
  - **I4a não é alerta:** a alteração de um lançamento automático deve ter documento de aprovação; o teste é Info, mas
    aparece aberto em Achados, no grupo "Conferir com documento de aprovação". Vale para **qualquer tipo de
    lançamento**, como escrito, com comparação exata em centavos.
  - **Lista de exceções:** na tela, a tabela Exceções lista os três grupos (Exceção, Conferir com aprovação e
    Informativo), com filtro por grupo; na planilha, a Excecoes lista só Exceção e Conferir com aprovação (os Info ficam
    como colunas de teste da Base e contagens do Resumo).
  - **"Lançamentos (linhas com valor)":** as linhas cujo tipo não é continuação de histórico (Cont.Hist); somadas às
    "linhas de continuação de histórico" dão as linhas da extração.
  - **Origem do documento** (seção 6.6): calculada por bloco de documento (dentro do tipo de saldo e da moeda); linhas
    sem código reconhecido são ignoradas quando há ao menos um código reconhecido; só manuais = Manual, só automáticos
    = Automático, os dois = Misto, nenhum = Não identificado (inclui a coluna ausente).
  - **I4b e I4c sem a coluna "Lcto Manual?":** toda linha conta como não manual e cai em I4c.
  - **Valores nunca somados** entre tipos de saldo e moedas (débito, crédito e percentuais em valor por segmento);
    contagens podem somar.
  - **Filtro comum:** com filtro de origem ou de rotina (desde 25/11/2026, também conta e valor), os achados de lote e
    de dia ficam fora das contagens e da tabela Exceções; Lotes e Dias ignoram esses filtros (a tela esmaece o filtro
    que não se aplica).
  - **Planilha:** os subtipos, a origem do documento e as colunas de contexto entram também na planilha, por fórmula.
    O teto continua em **600.000 linhas** (medições de 11/11/2026 em `docs/MEDICOES.md`).
  - **Fora desta fase:** a conferência automática com os pacotes de lançamento manual assinados (leitura dos nomes dos
    PDFs) fica para a próxima fase; usuário a partir de "Origem" continua fora do escopo (seção 12, item 4).
- 18/11/2026 — Testes do plano de contas (C1–C5, seção 6.3.1), pedido e respostas do usuário:
  - **Pedido:** contas que obrigam centro de custo ou filial, e o lançamento com centro de custo no débito e sem ele no
    crédito obrigatório; trazer isso evita distorções na efetivação dos saldos.
  - **Filial = Item Contábil** ("Item Obrig." do plano; "Item Debito"/"Item Credito" da extração).
  - **Plano carregado junto com a extração** em cada análise, reconhecido pelo cabeçalho; nada fica gravado; o SHA-256
    prova a versão usada.
  - **Também "entidade informada em conta que não aceita"** (centro de custo, item, classe de valor). Fora: conta
    inexistente no plano, conta sintética, conta bloqueada.
  - **Severidade padrão Alerta** para os obrigatórios ausentes; também adotada para C3–C5 (editável).
  - **Teto da planilha mantido em 600.000 linhas** com o plano: no LibreOffice, 300 mil linhas com o plano usaram
    13,2 GB para recalcular; o usuário confere no Excel com uma extração grande e, se pesar, o teto com o plano é
    revisto.
- 17/11/2026 — Leitura do XML do sistema (versão 2.3.0, seção 2.1), respostas do usuário:
  - **Escopo:** só a Integridade da CT2; o leitor fica na leitura comum (`readSheet`) e o CFGR700 pode usá-lo depois,
    numa entrega própria, conferida com um XML real do relatório.
  - **`.zip`:** aceito, com o XML dentro, lido sem descompactar em disco (um único `.xml` por `.zip`).
  - **Integridade do XML puro** (proposta aprovada com o plano): sem ZIP não há CRC32; conferidos o SHA-256, o XML bem
    formado e o fim do documento (`</Workbook>`). Arquivo incompleto é erro de leitura e a análise não começa.
  - **Conferência:** uma extração real em XML (em `local/`) dá a mesma leitura e a mesma análise que o mesmo arquivo em
    `.zip` e convertido para `.xlsx`.
