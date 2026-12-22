# Regras de negócio — log de auditoria CFGR700 (tabela CT2)

Especificação da lógica já validada contra entregas reais. Qualquer divergência entre esta especificação e o
código é um defeito no código, salvo decisão registrada aqui.

---

## 1. O arquivo de entrada

Arquivo `.xlsx` gerado pelo relatório CFGR700 do Protheus. Estrutura observada:

| Parte do ZIP | Conteúdo | Tamanho típico |
|---|---|---|
| `xl/workbook.xml` + rels | Duas abas: `Parametros` e `15-01 - Relatório de auditoria` | pequeno |
| `xl/sharedStrings.xml` | Tabela de strings compartilhadas; ~30 a 45 mil strings únicas | 1–2 MB descomprimido |
| aba de parâmetros | Pares "Pergunta NN : texto ?" → valor, mais Dt.Ref, Hora, Emissão | pequeno |
| aba do relatório | ~600 mil a ~1 milhão de linhas, 10 colunas | 230–360 MB descomprimido (22–34 MB no ZIP) |

Observações:
- Quase todas as células são `t="s"` (índice na sharedStrings). A coluna Recno vem como número (`<v>` sem `t`).
- Resolver as abas pelo `workbook.xml` + `workbook.xml.rels` (nome da aba → arquivo). Não assumir `sheet2.xml`.
- A aba do relatório é a escolhida na lista de arquivos; na escolha automática (padrão), a primeira cujo nome contém
  o texto da configuração (`workbook.reportSheetContains`). Se mais de uma aba tem o cabeçalho do relatório, a tela
  pede a escolha antes de analisar (decisão de 30/10/2026). A aba de parâmetros continua achada pelo nome.
- A tag `<dimension ref="A1:J960516"/>` informa o total de linhas: usar para pré-alocar os typed arrays e para
  calcular o progresso. Se ausente, crescer em blocos.
- **Linhas podem não existir no XML** (lacunas no atributo `r`). Linhas ausentes contam como linhas em branco.
- sharedStrings: um `<si>` pode ter texto simples (`<t>`) ou vários trechos (`<r><t>`); concatenar todos os
  `<t>` e ignorar `<rPh>`. Decodificar entidades XML e escapes `_xHHHH_`.

### Colunas do relatório (localizar pelo texto do cabeçalho, não pela posição)

`Campo`, `Vlr Antigo`, `Vlr Atualizado`, `Tipo Dados`, `Recno`, `Usuario`, `Operacao`, `Data Hora`, `Situacao`,
`Tipo Dado Protegido`.

### Classificação das linhas da aba do relatório

- Linha 1: primeiro cabeçalho (`Campo` na coluna A).
- **Cabeçalho repetido**: coluna A = `Campo` (o relatório repete o cabeçalho a cada página).
- **Linha em branco**: coluna A vazia (inclui linhas ausentes no XML).
- **Linha de detalhe**: todas as demais.

Reconciliação obrigatória, exibida na tela e gravada na exportação:
`linhas após o 1º cabeçalho − cabeçalhos repetidos − linhas em branco = linhas de detalhe`.

Decisões de leitura (Fase 1):
- **Total de linhas da planilha** = maior entre a última `<row>` do XML e a última linha do `<dimension>`.
  Se o `<dimension>` for além da última `<row>`, as linhas finais contam como ausentes no XML (em branco) e a
  diferença aparece como alerta informativo.
- **Linha com `Campo` vazio e outras colunas preenchidas** conta como em branco (a regra é pela coluna A);
  a quantidade é exibida à parte na reconciliação.
- **Recno** como número ou como texto só com dígitos é aceito. Recno não numérico, `Operacao` fora das quatro
  operações configuradas, `Data Hora` inválida e referência a string compartilhada inexistente são contados por
  arquivo e fazem falhar o invariante "Valores legíveis" (seção 11).
- A primeira linha da aba precisa conter todos os cabeçalhos configurados; senão a leitura é interrompida.
- O CRC32 e o tamanho de **todas** as entradas do ZIP são conferidos; qualquer divergência interrompe a leitura.

### Aba de parâmetros

Ler e exibir todos os pares. Validar e alertar se:
- Tabela início/fim ≠ tabela configurada (CT2).
- Operações de inclusão, alteração, exclusão ou recuperação ≠ `Sim`.
- `Exclui campos não alterados` ≠ `Sim` (as regras abaixo pressupõem `Sim`).
- Datas inicial/final: exibir; comparar com o primeiro e o último evento efetivamente gravados.

**Atenção:** o filtro de data do CFGR700 é pela **data do evento**, não pela data contábil do lançamento.

---

## 2. Valores monetários e datas

- `CT2_VALOR` vem como texto com ponto decimal (`1234567.89`). Converter para centavos inteiros.
  **Decisão registrada (Fase 2):** formatos aceitos são inteiro (`1234`) e até duas casas decimais com ponto
  (`1234.56`); espaços nas pontas são ignorados. Valor vazio é esperado só em registros "Não identificado":
  ficam sem valor e não falham nenhum invariante. Qualquer outro formato (vírgula, mais de duas casas, texto não
  numérico, sinal) ou valor vazio em registro identificado é **ilegível**: conta no invariante 11 e bloqueia a
  exportação. Nunca arredondar nem corrigir silenciosamente.
- `Data Hora` no formato `dd/mm/aaaa hh:mm:ss`; `CT2_DATA` no formato `dd/mm/aaaa`. Parse manual, sem fuso.
- Parsear cada string de data uma única vez (cache por id do dicionário).

---

## 3. Várias extrações

O usuário pode carregar mais de um arquivo (ex.: 15–31/08 e 01–04/09). Regras:
- Cada arquivo recebe um índice de fonte (ordem de carregamento) e mantém suas próprias contagens de reconciliação.
- Os detalhes são unidos numa só base; `ord` é um contador global crescente na ordem de leitura (arquivo 1 inteiro,
  depois arquivo 2...).
- Alertar se os intervalos de evento se sobrepõem ou se há intervalo descoberto entre eles (dias úteis).
  Dias úteis = segunda a sexta, exceto os feriados da configuração (seção 8); o alerta lista as datas descobertas.
- A informação de um arquivo completa registros do outro (ex.: exclusão em setembro revela os dados de um registro
  que em agosto só aparecia por alteração).

---

## 4. Eventos

Um **evento** é o conjunto de linhas de detalhe com o mesmo `(Recno, Operacao, Usuario, Data Hora)`.
Para agrupar, ordenar por `(Recno, dataHora, Operacao, Usuario, ord)` e agrupar os consecutivos iguais.
(Inclusão e Recuperação costumam ocorrer no mesmo segundo para o mesmo Recno: por isso Operacao entra na ordenação.)

Usuário vazio no log é substituído pelo rótulo `(sem usuário no log)` (ocorre em rotinas executadas no servidor).

Operações: `Inclusão`, `Alteração`, `Exclusão`, `Recuperação`.

Na base consolidada (vários arquivos), linhas de arquivos diferentes com a mesma chave formam um único evento;
nas contagens por arquivo, cada arquivo é agrupado separadamente. Confirmado contra o `golden.json` consolidado.
- Recuperação grava valor anterior igual ao atualizado e não é alteração; não entra nas categorias.
- Um mesmo Recno pode ter mais de uma Inclusão (a gravação ocorre em etapas); usar a primeira.
- Um mesmo Recno pode ter duas Exclusões no mesmo segundo; tratar como um evento de exclusão (usar a última).

---

## 5. Registros (estado de cada Recno)

Para cada `(Recno, Campo)` com Campo na lista `keepFields`, o valor do registro é o **último** valor na ordem
`(Recno, dataHora, ord)`, onde valor = `Vlr Antigo` se a operação é Exclusão, senão `Vlr Atualizado`.

`keepFields` (CT2): CT2_DATA, CT2_LOTE, CT2_SBLOTE, CT2_DOC, CT2_LINHA, CT2_MANUAL, CT2_VALOR, CT2_DEBITO,
CT2_CREDIT, CT2_DC, CT2_HIST, CT2_ROTINA, CT2_LP, CT2_ORIGEM, CT2_INCONS, CT2_TPSALD, CT2_ESTCAN, CT2_MOEDLC,
CT2_CCD, CT2_CCC, CT2_ITEMD, CT2_ITEMC.

Recno que aparece no log apenas com campos fora de `keepFields` (ex.: só CT2_USERGA) **também vira registro**,
sem documento, origem ou valor.

Atributos derivados por registro:

| Atributo | Regra |
|---|---|
| excluido | existe evento de Exclusão |
| incluido | existe evento de Inclusão |
| alterado | existe evento de alteração efetiva (seção 6) |
| origem | CT2_MANUAL 1 = Manual; 2 = Automático; vazio = Não identificado |
| natureza | CT2_DC 1 Débito; 2 Crédito; 3 Débito e Crédito; 4 Complemento de histórico |
| tipo de linha | DC 4 = Complemento; DC 1/2/3 = Contábil; outro = Indefinido |
| débito / crédito | débito = valor se DC ∈ {1,3}; crédito = valor se DC ∈ {2,3}; DC 4 não tem valor |
| usuário/data de inclusão | do primeiro evento de Inclusão |
| usuário/data de exclusão | do último evento de Exclusão |
| qtde alterações | número de eventos de alteração efetiva |
| chave do documento | `CT2_DATA|CT2_LOTE|CT2_SBLOTE|CT2_DOC` se origem identificada; senão `SEM IDENTIFICACAO` |
| inconsistência | CT2_INCONS na inclusão = 1 e valor final = 1 → "pendente"; na inclusão = 1 e final ≠ 1 → "corrigido"; senão "Não" |
| partidas excluídas | registros com evento de Exclusão, **de qualquer tipo de linha** (inclui complemento de histórico, DC 4) |

Decisões registradas (Fase 2):
- **CT2_INCONS "na inclusão"**: primeiro valor de CT2_INCONS nas linhas de Inclusão, em ordem cronológica
  (data/hora do evento e, no mesmo segundo, ordem de leitura). Vale também quando a inclusão é gravada em etapas.
- **Partidas excluídas** (número comparado com o `golden.json`): todos os registros com evento de Exclusão,
  inclusive linhas de complemento de histórico. As linhas contábeis excluídas são exibidas à parte, como detalhe.
- Primeira Inclusão e última Exclusão: por data/hora do evento e, no mesmo segundo, pela ordem de leitura.
- Débito e crédito usam o valor final do registro; linha com valor ilegível entra com zero (e o invariante 11 falha).

---

## 6. Critério de corte das alterações

Campos de ruído (`noiseFields`): `CT2_TPSALD`, `CT2_USERGA`.

Para cada evento de Alteração, `ef` = campos do evento que não são ruído.

| Tipo | Regra | Tratamento |
|---|---|---|
| Efetivação do tipo de saldo (9 → 1) | `ef` vazio e o evento contém CT2_TPSALD, com todas as transições `9 → 1` | Descartado |
| Somente carimbo de usuário (CT2_USERGA) | `ef` vazio e não contém CT2_TPSALD | Descartado |
| Alteração efetiva | `ef` não vazio, **ou** CT2_TPSALD com transição diferente de `9 → 1` | Considerado |

**Decisão registrada (Fase 2):** só a transição `9 → 1` de CT2_TPSALD é descartada como efetivação. Qualquer
outra transição é tratada como campo alterado: o evento é "Alteração efetiva", a linha de CT2_TPSALD entra na aba
Alteracoes e o registro entra nas contagens de alterados do painel. Além disso, gera um alerta não bloqueante
("Outras transições do tipo de saldo"), com a quantidade por arquivo.

Invariantes:
- Todo evento descartado como efetivação tem CT2_TPSALD `9 → 1` (vale por construção da classificação acima).
- `descartados + efetivos = total de eventos de Alteração`, por arquivo e no total.

Aba "Alteracoes" da exportação: uma linha por **campo** alterado (não por evento), apenas campos fora do ruído,
mais as linhas de CT2_TPSALD com transição diferente de `9 → 1`.

---

## 7. Documentos

Agrupar registros identificados pela chave do documento. Por documento:

| Coluna | Regra |
|---|---|
| Linhas contábeis / de complemento | contagem por tipo de linha |
| Linhas excluídas / alteradas | contagem |
| Débito/crédito registrado | soma de todas as linhas |
| Débito/crédito vigente | soma das linhas não excluídas |
| Origem | Manual, Automático, ou **Misto** se houver as duas |
| Base de avaliação | Parcial se alguma linha não tem Inclusão no log; senão Completa |
| Excluído | Não (0 linhas), Total (todas as linhas), Parcial |
| Desbalanceado | Não avaliável se base Parcial; Sim se |débito − crédito| ≥ R$ 0,01 (registrado ou vigente); senão Não |
| Data da 1ª exclusão / última exclusão | mín./máx. das datas de exclusão das linhas |
| Data da última alteração efetiva | **uma coluna por arquivo de origem**: máx. da data das alterações efetivas daquele arquivo |
| Data da 1ª postagem | mín. da data de inclusão das linhas |

"Desbalanceados de base completa" (comparado com o `golden.json`) = documentos com Desbalanceado = Sim, o que
já pressupõe base Completa.

Ordenação: por data do lançamento, lote, sublote, documento. Na Base_Linhas, os registros de um documento ficam
contíguos (as fórmulas do Excel usam o intervalo inicial–final de cada documento).

---

## 8. Categorias do painel e filtro de período

O filtro usa a **data do evento**. Presets configuráveis + período personalizado.

| Categoria | Lançamentos no período | Documentos no período |
|---|---|---|
| Excluído | data da exclusão da linha no período | data da **1ª** exclusão do documento no período |
| Alterado | data da alteração (coluna de qualquer arquivo) no período — soma das colunas | idem, por documento |
| Desbalanceado | linha de documento desbalanceado com inclusão no período | documento desbalanceado com 1ª postagem no período |
| Postado | data de inclusão no período | data da 1ª postagem no período |

Regras de alocação (decisões registradas):
- Exclusões e postagens: o documento é contado no período do seu **primeiro** evento, para não contar duas vezes
  (ex.: documento com exclusões em 19/08 e 26/08 conta só em 17–24/08).
- Alterações: **cada arquivo de origem tem sua própria data**. Um registro alterado nos dois arquivos aparece
  nos dois períodos; a soma dos períodos é igual ao total.
- Valores: "valor debitado" = soma dos débitos das linhas da categoria.
- Colunas por origem: Manual, Automático; documentos Mistos em coluna própria; total de documentos inclui todos.
- Registros "Não identificado" não entram nas colunas Manual/Automático; aparecem na sinalização e no quadro de competência.

### Composição por data contábil
Para o período filtrado, separar lançamentos, documentos e valor por data contábil ≤ data de corte
(configurável, ex.: último dia do mês de fechamento) e > data de corte, mais "Sem identificação".

### Sinalizações (configuráveis: rótulo, se exige ação, texto da situação)
- Documentos desbalanceados (ação).
- Documentos excluídos ou alterados sem justificativa (ação).
- Registros alterados sem identificação de documento (informativo).
- Lançamentos gravados como inconsistentes (informativo; ação se algum "pendente").
- Lançamentos incluídos sem usuário no log (informativo).
- Dias úteis do período sem nenhum evento (ação).

Redação das situações: neutra e factual (ex.: "3 documento(s) com justificativa pendente"), sem verbos como
"investigar" ou "requer".

### Decisões registradas (Fase 3)

**Validado em 26/09/2026:** com os dois arquivos, o teste local confere com o `golden.json` a leitura, a análise e
os painéis de agosto sozinho, de setembro sozinho e do consolidado (17–24/08, 25–31/08, 01–04/09 e log completo),
pelo mesmo caminho que a tela usa (`Session.panel`), e os três casos pontuais. Nenhuma regra foi alterada para isso;
a única divergência encontrada estava na referência (número do documento de um caso pontual) e foi corrigida no
`golden.json` pelo usuário. Com um arquivo só, o teste local também confere a consistência interna: cada número do
painel é igual ao total da tabela aberta por ele, em todos os presets, e a composição fecha.

- **Atalhos de período** gerados a partir dos arquivos carregados: "Log completo" (do primeiro ao último evento do
  escopo); um por extração, com o intervalo pedido nos parâmetros do arquivo (na falta, do primeiro ao último evento
  do arquivo); e "Personalizado". O usuário pode salvar atalhos próprios (nome + período), guardados na configuração
  (`panel.periodPresets`) em IndexedDB neste computador. **Nenhum recorte fixo no padrão.**
- **Data de corte da competência:** padrão = último dia do mês do primeiro evento do escopo. Exibida e editável no
  painel; o valor usado é guardado na sessão e gravado na aba Rastreabilidade da exportação (Fase 5).
- **Composição por data contábil:** linhas pela CT2_DATA do registro; documentos pela CT2_DATA do documento.
  Linhas identificadas com CT2_DATA ilegível aparecem numa coluna própria ("Data contábil ilegível").
- **Período × demais dias × log completo:** demais dias = log completo − período, categoria por categoria.
- **Feriados:** lista editável na configuração (`calendar.holidays`, dd/mm/aaaa; vazia por padrão), guardada em
  IndexedDB. Desde a Fase 8 os feriados são configuração da plataforma (valem para todas as análises; chave
  `platformConfig`) e são copiados, sem reordenar, para `calendar.holidays`: o hash e as diferenças da configuração
  não mudam (`docs/ARQUITETURA.md`, seção 6). Feriados não contam como dias úteis nas sinalizações nem nos alertas de cobertura entre extrações
  (seção 3; estes valem a partir da análise seguinte à mudança).
- **Sinalizações, calculadas sobre o período selecionado:**
  - Documentos desbalanceados: documentos da categoria Desbalanceado no período.
  - Sem justificativa: documentos distintos das categorias Excluído ou Alterado no período sem justificativa.
    Enquanto as justificativas não forem carregadas (Fase 4), todos aparecem como pendentes e o painel mostra um
    aviso de que isso não é um resultado da análise.
  - Alterados sem identificação: registros não identificados distintos com alteração efetiva no período.
  - Inconsistentes: lançamentos postados no período com inconsistência "pendente" ou "corrigido"; exige ação só se
    houver algum pendente.
  - Sem usuário: lançamentos postados no período cuja inclusão não tem usuário no log.
  - **Dias sem cobertura de extração** (exige ação): dias do período, de qualquer dia da semana, fora do intervalo
    pedido nos parâmetros de todos os arquivos do escopo. Listados em intervalos (ex.: "15/08/2026 a 16/08/2026").
    No "Log completo", o exame vai do primeiro ao último dia conhecido (parâmetros e eventos).
  - Dias úteis sem evento (exige ação): dias úteis (segunda a sexta, exceto feriados) do período, cobertos por
    alguma extração, sem nenhum evento de qualquer operação.
- **Movimento diário:** por dia, as linhas contadas em Postado, Excluído e Alterado (alterações por arquivo) e o
  número de eventos distintos do dia.
- **Tabelas abertas pelo painel:** têm exatamente o número clicado. Na categoria Alterado, a tabela tem uma linha
  por (registro, arquivo) ou (documento, arquivo), com a coluna "Arquivo da alteração".

---

### Detalhe do documento e filtro avançado (21/12/2026)

- **Detalhe do documento** (só consulta; nenhuma regra nova): os valores são os da seção 7; o histórico lista os eventos
  dos registros do documento por data e hora, juntando as linhas com o mesmo instante, usuário, operação e campos
  alterados. Os
  eventos que não contam como alteração (seção 6) aparecem com o motivo: "Efetivação do tipo de saldo" ou "Somente
  carimbo de usuário".
- **Filtro avançado:** a mesma expressão e as mesmas comparações da CT2 (seção 9 de `docs/REGRAS_CT2_INTEGRIDADE.md`),
  sobre as colunas da tabela aberta, somado por E ao período, ao teste e à busca. Uma coluna de data e hora é comparada
  pelo **dia**.

## 9. Justificativas

- Vinculadas pela chave do documento, separadas em exclusão e alteração.
- Listas: todo documento com linha excluída; todo documento com linha alterada efetivamente.
- Importação: ler justificativas de uma exportação anterior (abas "Justificativa da Exclusao" e
  "Justificativa da Alteração", chave na coluna A, texto na coluna "Justificativa ...") ou de JSON.
- Documento que já tinha justificativa e voltou a ser movimentado em outro arquivo: sinalizar para o usuário
  confirmar se a justificativa cobre o novo evento; permitir marcar "abrange o novo evento".
- Cobertura por período = documentos com justificativa / documentos no período, por categoria.
- Na exportação: células vazias destacadas por formatação condicional (não por preenchimento fixo), e observação
  "Justificativa pendente" por fórmula, para sumirem quando o usuário preencher no Excel.

### Decisões registradas (Fase 4)

- **Uma justificativa por documento e por tipo** (exclusão, alteração). Um documento com exclusão e alteração
  aparece nas duas listas; a tela oferece "copiar da outra lista". Campo opcional **Responsável**.
- **Cobertura:** cada justificativa guarda os arquivos (nomes) e o último evento que cobre. Justificativa nova feita
  na tela cobre os arquivos em que o documento tem movimento daquele tipo e o último desses eventos.
- **Situação** de cada documento, por tipo: *Pendente* (sem texto); *Justificado*; *Movimentado após a justificativa*
  — o documento tem exclusão (ou alteração efetiva, conforme o tipo) num arquivo não coberto, depois do último evento
  coberto. "Abrange o novo evento" estende a cobertura aos arquivos e ao último evento atuais. Na sinalização
  "sem justificativa" e na cobertura do painel, *movimentado* conta como pendente até a confirmação.
- **Cobertura por período** (painel): documentos distintos das categorias Excluído e Alterado do período (mesma
  regra de alocação), por situação; cobertura = justificados ÷ documentos do período.
- **Importação de uma exportação anterior** (abas "Justificativa da Exclusao" e "Justificativa da Alteração"; cabeçalho
  com uma coluna "Justificativa …" além da coluna A; chave na coluna A; opcionais "Responsável" e "Observação"). A
  cobertura é deduzida da planilha: (a) arquivos listados na aba Rastreabilidade (comparados pelo nome, sem
  diferenciar maiúsculas); (b) sem Rastreabilidade, arquivos cujo primeiro evento é anterior ou igual à data do último
  evento encontrada nas colunas de data de evento de Documentos ou Base_Linhas (exclusão, alteração, inclusão,
  postagem; datas contábeis ignoradas; data sem hora vale até o fim do dia; datas seriais do Excel aceitas). O usuário
  pode alterar a escolha na tela. A observação contendo **"abrange o novo evento"** marca a cobertura como confirmada
  (todos os arquivos carregados).
- **Importação de JSON** exportado pela ferramenta: cada justificativa traz sua cobertura. Lista simples de
  {documentKey, kind, text} também é aceita (cobertura escolhida na tela).
- **Conflitos:** documento que já tem outro texto — mantém o atual e lista os conflitos com os dois textos lado a lado,
  com "substituir" por item ou todos. Diferenças só de espaços e quebras de linha não são conflito.
- **Chaves inexistentes no log atual:** guardadas, não descartadas; voltam a valer quando os arquivos
  correspondentes forem carregados. A tela informa quantas são.
- **Guarda:** IndexedDB neste computador. A tela mostra a data da última cópia em JSON e avisa quando há alterações
  sem cópia (os dados do navegador podem ser apagados).
- **Fase 5 (exportação):** gravar, para cada justificativa, a cobertura — arquivos e último evento cobertos — além
  do texto, do responsável e da situação, para que a importação de uma exportação futura recupere a cobertura exata.
  Implementado: colunas "Arquivos cobertos" (nomes separados por "; ") e "Último evento coberto" nas abas de
  justificativa; a importação de uma planilha exportada pela ferramenta usa a cobertura de cada linha e só aplica a
  escolha da tela às justificativas sem cobertura (textos novos escritos no Excel).

---

### Decisões registradas (Fase 5)

- **Confirmação no Excel:** as abas de justificativa têm a coluna editável **"Abrange o novo evento?"** (Sim/Não).
  Com "Sim", um documento movimentado após a justificativa passa a *Justificado* na planilha; ao importar, "Sim" (ou a
  observação contendo "abrange o novo evento") estende a cobertura a todos os arquivos carregados — inclusive quando o
  texto não mudou.
- **Idioma:** a planilha pode ser gerada em português ou inglês (nomes de abas, cabeçalhos e valores). A importação
  reconhece os dois idiomas.

---

## 10. Limitações a declarar na exportação

- O log só contém o que foi movimentado no intervalo extraído; não é a população da razão.
- Com "Exclui campos não alterados = Sim", alterações trazem só o campo modificado. Consequências:
  documentos de base parcial ("Não avaliável") e registros "Não identificado" (lançados antes do início do log e
  só alterados). Para estes, informar quantos tiveram alteração de conteúdo, só efetivação e só carimbo.
- Registros "Não identificado" podem ser associados a documentos consultando a CT2 pelo Recno.
- **Análise de um arquivo só:** um lançamento incluído numa extração e alterado em outra só tem documento quando as
  duas são carregadas juntas (a chave vem da inclusão). Analisado sozinho, o arquivo mais recente mostra esses
  registros como "Não identificado", e a contagem de documentos alterados fica menor que a do consolidado. Exclusões
  não são afetadas (o evento de exclusão traz todos os campos).
- **Orientação no painel** (bloco "Sinalizações"), sempre que houver registros alterados sem documento no período:
  com um arquivo só, orienta carregar também a extração anterior; no escopo de um arquivo, com outros carregados,
  informa quantos registros e documentos o escopo Consolidado identifica e oferece abri-lo no mesmo período; os que
  nenhum arquivo identifica foram lançados antes das extrações carregadas (extração anterior ou consulta à CT2 pelo
  Recno).

---

## 11. Invariantes (todos verificados a cada execução)

1. Reconciliação de linhas por arquivo (seção 1).
2. Eventos por operação somam o número de eventos distintos.
3. Alterações: descartados + efetivos = total, por arquivo.
4. CT2_TPSALD: todo evento descartado como efetivação do tipo de saldo tem transição 9 → 1 (vale por construção;
   transições diferentes são alteração efetiva e geram alerta não bloqueante — seção 6).
5. Registros de cada documento contíguos na base de linhas.
6. Soma de lançamentos por período (presets que particionam o log) = total do log completo.
7. Totais do quadro de competência = totais das categorias + não identificados.
8. CRC32 e tamanho de cada entrada do ZIP conferem com o diretório central.
9. Nenhuma data exportada anterior a 1901 ou vazia convertida em zero.
10. Nenhuma mesclagem sobreposta na exportação.
11. Valores legíveis: nenhuma linha de detalhe com Recno inválido, operação não reconhecida, Data Hora inválida
    ou referência a string compartilhada inexistente (seção 1).
12. Fases da análise segregada: a soma das fases é igual ao total de eventos, por operação (seção 13).
13. Todo evento da fase Efetivação tem transição `9 → 1` (seção 13).
14. Nenhum tipo de saldo presumido: todo evento fora de Não determinado tem fonte Direta ou Reconstruída (seção 13).
15. Exceções da fase Postado (1) — alerta, não bloqueante (seção 13).

Implementados: 1, 2, 8 e 11 (Fase 1); 3, 4, 5 e 6 (Fase 2); 7 (Fase 3: log completo com a data de corte padrão,
por escopo, na reconciliação; e para o período e o corte escolhidos, como indicador no painel); 9 e 10 (Fase 5, na
geração da planilha: data vazia nunca é gravada como zero e a menor data gravada é conferida; mesclagem sobreposta é
recusada pelo gerador); 12, 13, 14 e 15 (análise segregada por tipo de saldo, seção 13, 29/09/2026). Os invariantes
1–8 e 11–15 são verificados por arquivo e no consolidado; 9 e 10, em cada exportação — se falharem, a planilha não é
gerada.
- Exportação com invariante bloqueante falhando: só com confirmação explícita do usuário, registrada na faixa do
  Resumo e na aba Rastreabilidade (data e hora da exportação e lista das verificações).
- Verificações de nível "alerta", que não bloqueiam a exportação: outras transições de CT2_TPSALD (seção 6),
  parâmetros do relatório (seção 1), cobertura entre extrações (seção 3) e exceções da fase Postado (1) (invariante
  15, seção 13).
- Invariante 6: o log é particionado em dias (do primeiro ao último evento); a soma dos dias deve ser igual ao
  log completo em todas as categorias, colunas (lançamentos, documentos, valor) e origens.
- Invariante 11 inclui, desde a Fase 2, CT2_VALOR ilegível (seção 2).

---

## 12. Planilha exportada (Fase 5)

- **Escopo e idioma** escolhidos na tela (padrão: o escopo selecionado, normalmente o consolidado; português).
- **Resumo vivo:** todos os quadros são fórmulas (COUNTIFS/SUMIFS, compatíveis com o Excel 2016) sobre Documentos e
  Base_Linhas, com a mesma regra de alocação do painel (seção 8): exclusões e postagens pela data do primeiro evento
  do documento e pela data do evento de cada linha; alterações pela data da última alteração efetiva **de cada
  arquivo** (uma coluna por arquivo). O período vem do atalho escolhido na lista suspensa (mesmos atalhos da tela:
  "Log completo" = primeiro ao último dia com evento; um por extração; os do usuário) ou de "Personalizado" com as
  datas digitadas. A data de corte começa com a última exibida no painel para o escopo e pode ser alterada.
- **Quadros:** 1 categorias por origem; 2 período × demais dias × log completo; 3 composição por data contábil;
  4 sinalizações (as listas de dias ficam no movimento diário); 5 cobertura das justificativas; 6 critério de corte
  das alterações por extração; 7 movimento diário; 8 onde conferir.
- **Justificativas no Excel:** situação e observação por fórmula (pendente enquanto o texto estiver vazio;
  movimentado após a justificativa — calculado na exportação — até a confirmação em "Abrange o novo evento?").
  Documentos, sinalização "sem justificativa" e cobertura do Resumo seguem o que for digitado.
- **Identificação nas justificativas** (planilha e tela): além da chave, o **valor do documento** (débito de todas as
  linhas registradas no log), o **valor excluído** (débito das linhas excluídas; só na lista de exclusões) e o
  **histórico da 1ª linha** (primeiro CT2_HIST não vazio, em ordem de linha; campo `fields.history` da configuração).
- **Valores exibidos nas alterações** (configuração `valueDisplay`): códigos com descrição configurada aparecem como
  "código — descrição" (ex.: "9 — Pré-lançamento"; o tipo de lançamento usa as descrições da natureza); campos que o
  Protheus grava codificados (`encoded`, hoje CT2_USERGA — usuário e data da gravação) aparecem como "—", porque o
  conteúdo não é legível; o usuário e a data/hora do evento estão nas colunas próprias. O valor original não é alterado
  na análise.
- **Colunas auxiliares do filtro** (Documentos e Base_Linhas, cabeçalho cinza): "No período do Resumo: excluído?",
  "alterado?", "justificativa pendente?", com **Sim/Não** (nunca 0/1), recalculadas pelo Excel.
- **Padrão visual** (a partir do papel de trabalho de referência da equipe): cabeçalhos azul-marinho com texto branco
  em 9 pt, grade fina, negativos entre parênteses e zero como traço, larguras que não quebram palavras, colunas
  editáveis com cabeçalho dourado e colunas auxiliares com cabeçalho cinza; no Resumo, faixas de seção, linhas de
  total em azul-claro, notas em cinza com altura calculada e movimento diário com fins de semana/feriados em cinza e
  dias sem extração em vermelho-claro.
- **Datas** gravadas como número serial com formato de célula; dinheiro em reais a partir dos centavos; fórmulas sem
  valor em cache e recálculo ao abrir. Datas personalizadas vazias ficam vazias (nunca 00/01/1900).
- **Configuração na Rastreabilidade:** SHA-256 da configuração usada e a lista do que difere do padrão CT2 (item,
  valor padrão, valor usado), incluindo atalhos e feriados; "sem alterações" quando é o padrão.
- **Conferência automática:** os testes avaliam as fórmulas do Resumo para cada atalho e para períodos personalizados
  e comparam com o painel da ferramenta; com os arquivos reais, o teste local também abre a planilha no Excel,
  recalcula e confere célula a célula (seção 8 de ARQUITETURA.md).

---

## 13. Análise segregada por tipo de saldo

### Objetivo

Oferecer, além da análise geral (seções 4 a 12, que não mudam), uma visão que separa os eventos pelo tipo de saldo
do registro **no momento do evento**: o que ocorreu em pré-lançamento (9) e o que ocorreu no lançamento postado (1).

O usuário escolhe na tela o modo **Geral** ou **Segregado**. O modo Geral é o padrão e reproduz exatamente os números
atuais. O modo Segregado é uma decomposição do Geral, nunca um filtro que descarta eventos.

### Premissa do processo (a ser testada, não assumida)

- Todo lançamento, de qualquer rotina, é incluído em saldo 9.
- A efetivação muda CT2_TPSALD de 9 para 1.
- Em saldo 1 não há alteração nem exclusão; correções são feitas por inclusão de estorno e do lançamento correto.

A análise segregada verifica essa premissa. Tudo o que a contraria é **exceção**, exibida e exportada; nada é
corrigido ou reclassificado para caber na premissa.

### Tipo de saldo no momento do evento

Para cada evento, o tipo de saldo é o valor de CT2_TPSALD do registro **imediatamente antes** do evento, obtido na
ordem `(Recno, dataHora, ord)` da seção 5.

| Operação | Regra | Fonte |
|---|---|---|
| Inclusão | CT2_TPSALD em `Vlr Atualizado` da primeira Inclusão | Direta |
| Exclusão | CT2_TPSALD em `Vlr Antigo` | Direta |
| Alteração com CT2_TPSALD no evento | CT2_TPSALD em `Vlr Antigo` do próprio evento | Direta |
| Alteração sem CT2_TPSALD no evento | último valor conhecido de CT2_TPSALD no Recno antes do evento | Reconstruída |
| Alteração sem valor anterior conhecido | ver regra abaixo | Não determinado |

Regra para Recno sem valor anterior conhecido (lançado antes do início do log e sem Inclusão carregada):
- Se o Recno tem um evento posterior com transição `9 → 1`, o evento anterior ocorreu em saldo **9** (reconstruída).
- Caso contrário, o tipo de saldo é **Não determinado**. Nunca é presumido 9 nem 1.

Eventos no mesmo segundo no mesmo Recno seguem a ordem de leitura (`ord`) e são sinalizados como
"Ordem no mesmo segundo" quando envolvem a efetivação.

A reconstrução usa sempre a base consolidada carregada. Na análise de um arquivo só vale a limitação da seção 10.

### Fases

Cada evento pertence a exatamente uma fase:

| Fase | Eventos | Natureza |
|---|---|---|
| Pré-lançamento (9) | Inclusão, Alteração e Exclusão ocorridas em saldo 9 | Informativa |
| Efetivação | evento de Alteração com transição `9 → 1` | Informativa (fronteira) |
| Postado (1) | qualquer evento ocorrido em saldo 1 | Resultado esperado: nenhum evento, exceto os listados como informativos abaixo |
| Não determinado | eventos sem tipo de saldo determinável | Informativa, com orientação |

Um evento de efetivação que também altera outros campos (`ef` não vazio, seção 6) pertence à fase **Efetivação** e
é marcado como "Efetivação com alteração de conteúdo".

### Exceções na fase Postado (1)

| Exceção | Regra | Nível |
|---|---|---|
| Inclusão direta em saldo 1 | Inclusão com CT2_TPSALD = 1 | Exceção |
| Alteração em lançamento postado | Alteração com `ef` não vazio ocorrida em saldo 1 | Exceção |
| Exclusão de lançamento postado | Exclusão com CT2_TPSALD = 1 em `Vlr Antigo` | Exceção |
| Reabertura | transição `1 → 9` ou qualquer outra diferente de `9 → 1` | Exceção |
| Evento após reabertura | eventos do Recno depois de uma reabertura; ficam na fase 9, marcados "reaberto após efetivação" | Exceção |
| Somente carimbo em saldo 1 | Alteração só com CT2_USERGA ocorrida em saldo 1 | Informativa |

A reabertura prevalece sobre a classificação por fase: um evento em saldo 9 depois de uma reabertura aparece na fase
9 **e** na lista de exceções.

### Estornos

Correções de lançamentos postados são feitas por inclusão de estorno e do lançamento correto, em regra de forma
manual. O log não permite distinguir um estorno de outro lançamento incluído: a identificação e o suporte ficam no
processo de lançamentos manuais (documento suporte elaborado e justificado pelo usuário, controle 2.04A), fora do
escopo desta ferramenta. Na análise segregada, estornos aparecem como Inclusão na fase Pré-lançamento (9), seguida da
Efetivação.

### Segregação de funções

Por documento: usuário e data da primeira Inclusão, usuário e data da Efetivação e indicador **"Mesmo usuário na
inclusão e na efetivação"** (Sim/Não/Não avaliável). Não avaliável quando a Inclusão ou a Efetivação não está no log
carregado.

### Invariantes adicionais (numeração continua a da seção 11)

12. Fases: Pré-lançamento + Efetivação + Postado + Não determinado = total de eventos, por operação, por arquivo e no
    consolidado. Bloqueante.
13. Todo evento da fase Efetivação tem transição `9 → 1`. Bloqueante.
14. Nenhum evento tem tipo de saldo presumido: todo evento fora de Não determinado tem fonte Direta ou Reconstruída.
    Bloqueante.
15. Exceções da fase Postado (1) diferentes de zero. Alerta, não bloqueante; exibido em destaque no painel e no Resumo.

### Painel e exportação

- Seletor **Geral / Segregado** no painel. No modo Segregado, as categorias da seção 8 aparecem por fase, com a linha
  de total igual ao modo Geral.
- A planilha ganha a aba **Segregacao**: uma linha por evento, com fase, tipo de saldo no momento do evento, fonte
  (Direta, Reconstruída, Não determinado) e exceção, se houver.
- No Resumo, novo quadro "Análise por tipo de saldo": eventos por fase e operação, exceções da fase Postado,
  e quantidade de documentos com o mesmo usuário na inclusão e na efetivação.
- Colunas auxiliares do filtro em Documentos e Base_Linhas: "Fase" e "Exceção em saldo 1?" (Sim/Não).

### Limitações a declarar (texto exibido no painel e gravado na aba de critérios)

**Português**
> A análise segregada classifica cada evento pelo tipo de saldo do registro no momento em que o evento ocorreu:
> pré-lançamento (9) ou lançamento postado (1). O tipo de saldo é lido diretamente do log na inclusão, na exclusão e
> na efetivação. Nas alterações, é reconstruído a partir dos eventos anteriores do mesmo registro; quando o registro
> foi lançado antes do período carregado e não há efetivação posterior, o tipo de saldo é informado como "Não
> determinado" e não é presumido. Para eliminar esses casos, extraia o CFGR700 com "Exclui campos não alterados =
> Não" ou consulte a CT2 pelo Recno. Correções de lançamentos postados são feitas por estorno e novo lançamento e
> aparecem como inclusões, não como alterações. A soma das fases é sempre igual à análise geral.

**English**
> The segregated analysis classifies each event by the balance type of the record at the time of the event:
> pre-entry (9) or posted entry (1). The balance type is read directly from the log for additions, deletions and
> posting. For changes, it is rebuilt from earlier events on the same record; when the record was entered before the
> loaded period and has no later posting event, the balance type is reported as "Not determined" and is not assumed.
> To eliminate these cases, extract CFGR700 with "Exclude unchanged fields = No" or query CT2 by Recno. Corrections
> to posted entries are made through reversal and a new entry, and appear as additions, not as changes. The sum of
> all phases always equals the overall analysis.

### Decisões registradas (implementação, 29/09/2026)

Aprovadas pelo usuário antes da implementação. Os valores 9 e 1 vêm da configuração (`balanceType.expectedFrom` e
`expectedTo`); o carimbo é o campo de ruído que não é CT2_TPSALD (`fields.noise`).

1. **Categorias da seção 8 por fase.** As categorias contam lançamentos e documentos, não eventos. Cada lançamento e
   cada documento contado numa categoria fica em uma única fase: a de maior precedência entre os eventos que o colocam
   na categoria (Excluído: a exclusão; Alterado: as alterações efetivas daquele arquivo; Postado e Desbalanceado: a
   inclusão). Precedência: Postado (1) > Outro tipo de saldo > Efetivação > Não determinado > Pré-lançamento (9).
   Documento: a de maior precedência entre as suas linhas na categoria. Assim a soma das fases é igual ao modo Geral.
2. **Nomes.** A categoria "Postado" da seção 8 (inclusão no log) mantém o nome; a fase é escrita sempre com o tipo de
   saldo: "Postado (1)".
3. **Recuperação** segue a regra da Alteração (CT2_TPSALD no evento → Direta; senão, reconstruída). Em saldo 1 é
   informativa ("Recuperação em saldo 1"), porque não altera conteúdo (seção 4). **Operação não reconhecida:** Não
   determinado (já falha o invariante 11).
4. **Tipo de saldo diferente de 9 e 1** (ex.: 3): quinta fase, **Outro tipo de saldo**, com a exceção "Tipo de saldo
   diferente de 9 e 1". Entra na soma do invariante 12 e no alerta 15.
5. **Reabertura.** Toda Alteração com transição de CT2_TPSALD diferente de `9 → 1` é a exceção "Reabertura"; a fase
   segue o `Vlr Antigo` (em `1 → 9`, fase Postado (1)). A marcação "reaberto após efetivação" (exceção "Evento após
   reabertura") vale do evento seguinte à transição para 9 até a próxima efetivação `9 → 1`, inclusive; depois dela
   voltam as regras normais. Informado pelo usuário: o processo não prevê alteração do saldo 1 para o 9; a regra
   permanece como verificação da premissa.
6. **Reconstrução para trás** (Recno sem valor anterior conhecido): os eventos anteriores são reconstruídos como 9 só
   quando o **próximo** evento do Recno com CT2_TPSALD é a efetivação `9 → 1`. Qualquer outro próximo evento com o
   campo (inclusive uma Exclusão com `Vlr Antigo` = 9 ou uma reabertura) deixa esses eventos em Não determinado.
7. **Inclusão gravada em etapas.** Todas as Inclusões do Recno usam o CT2_TPSALD da primeira linha de Inclusão que
   traz o campo (Direta); sem nenhuma, Não determinado. Uma Exclusão sem CT2_TPSALD usa a regra da Alteração.
8. **Segregação de funções (por documento).** Inclusão = a primeira Inclusão entre as linhas (mesma data da "1ª
   postagem"); Efetivação = a primeira transição `9 → 1` entre as linhas. **Sim**: algum usuário que incluiu linha do
   documento também efetivou alguma; **Não**: há usuários de inclusão e de efetivação e nenhum se repete; **Não
   avaliável**: falta Inclusão ou Efetivação no log carregado, ou um dos lados é "(sem usuário no log)" sem coincidência.
   No painel e no Resumo, Sim e Não contam pela data da primeira efetivação no período; Não avaliável, no escopo
   inteiro (não há data de efetivação).
9. **Base consolidada.** A reconstrução é feita uma vez sobre todos os arquivos carregados; o escopo de um arquivo,
   com outros carregados, usa essa reconstrução (um registro pode ter o tipo de saldo reconstruído e continuar "Não
   identificado" pela seção 10). "Análise de um arquivo só" = sessão com um único arquivo carregado.
10. **"Fase" e "Exceção em saldo 1?" em Documentos e Base_Linhas:** fase de maior precedência entre todos os eventos
    da linha (documento: entre as suas linhas) e Sim quando algum evento é exceção. Valores fixos, calculados na
    exportação e independentes do período do Resumo (um COUNTIFS por linha sobre a aba Segregacao tornaria o recálculo
    lento). Cabeçalho cinza, como as demais colunas auxiliares.
11. **Exceções por evento.** Cada evento com exceção é listado sob a primeira que se aplica, nesta ordem: reabertura,
    evento após reabertura, inclusão direta em saldo 1, alteração em lançamento postado, exclusão de lançamento
    postado, tipo de saldo diferente de 9 e 1. No painel e no Resumo, pela data do evento no período; o alerta 15
    considera o escopo inteiro, por arquivo e no consolidado.
12. **Ordem no mesmo segundo:** marca todos os eventos do Recno no mesmo segundo de uma efetivação (inclusive ela),
    quando há mais de um evento nesse segundo.
13. **Informativos da fase Postado (1):** somente carimbo (CT2_USERGA) e recuperação. "Efetivação com alteração de
    conteúdo" continua "Alteração efetiva" na seção 6 (modo Geral) e fica na fase Efetivação.
14. **Planilha.** Resumo: novo quadro "8. Análise por tipo de saldo" (eventos por fase e operação, exceções e
    informativos, segregação de funções), por fórmulas sobre a aba Segregacao e Documentos; "Onde conferir" passa a
    9. A aba Segregacao vem depois de Alteracoes_Descartadas_Resumo, em ordem (Recno, data/hora, ordem de leitura).
    Documentos ganha "Usuário da 1ª inclusão", "Data/hora da 1ª efetivação", "Usuário da 1ª efetivação" e "Mesmo
    usuário na inclusão e na efetivação?". Critérios: regras e limitações da análise segregada no idioma da exportação.
15. **Painel.** Seletor Geral / Segregado (padrão Geral, mantido ao abrir tabelas e voltar). No modo Segregado:
    exceções em destaque, categorias por fase com a linha de total igual ao modo Geral, eventos por fase e operação,
    segregação de funções, orientação para eventos Não determinados e o texto de limitações. Cada número abre a tabela
    com exatamente aquelas linhas (tabela "Tipo de saldo", uma linha por evento, e filtro por fase nas demais).
