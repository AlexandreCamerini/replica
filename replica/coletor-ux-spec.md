# Console de coleta · especificação de UX/UI (D338, fase F5)

Este documento substitui a apresentação da central atual (`web/src/app/(admin)/admin/`), e só ela. O backend e as regras da central continuam como estão. Diagnóstico: `replica/coletor-diagnostico.md` §5. Modelo de dados: `replica/adr-d338-coletor.md`.

## 0. Restrições que nenhuma tela pode quebrar

| Regra | Origem | Efeito na tela |
|---|---|---|
| A tela só grava pedido; o executor aplica | AC-19 | Não existe "salvar" direto. Toda ação mostra o estado do pedido (na fila, executando, concluído ou falhou) num **centro de atividade** persistente, não em parágrafos |
| Sem `update` para o `admin_central` | 0153 | Mudar estado, responsável, SLA ou anotação de fonte = pedido em `adm_pedidos_fonte` (tabela nova, ADR D338.7) |
| A fila não ordena nem filtra por pessoa, partido ou popularidade; a ordem é fixa (restrição 7) | 0150:111-113; ADR D338.7 item 3 | A ordem continua classe, tipo, vencimento, cobertura. Entram **filtros**, não ordenação nova: tipo, vencimento, "só reabertas" e, depois das colunas `uf` e `fonte_slug` em `adm_pendencias` (migração aditiva da F5), UF e fonte. Nome e partido nunca são coluna ordenável nem filtro |
| Limite de 20 pedidos por admin por minuto | `admin-coleta.md` §6 | O lote acima de 20 vai para uma fila no cliente: envia 20 por minuto, mostra "12 de 45 enviados" e respeita o `Retry-After` |
| Coleta e Revisão nunca são somadas | plano §4.2 | Números em blocos separados, sem total agregado |
| Decisão aplicada não tem desfazer | AC-19 | Só ação idempotente pula a confirmação. "Aplicar" sempre confirma |
| Decisão em lote mantém autoria e justificativa por pendência | `adm_pedidos_decisao` | O lote replica `por` e a justificativa em cada pedido. A justificativa pode vir de um modelo pré-preenchido por motivo e é editável |
| Acessibilidade atual (regiões, aria-live, foco) | specs `e2e-admin/acessibilidade` | Mantida e reforçada para tabela e atalhos |
| Login (`entrar/`, `entrar/fator`) | D335 e D337 | **Fora de escopo.** Não tocar |

## 1. Vocabulário (PT-BR de operador)

| Hoje | Passa a ser | Observação |
|---|---|---|
| executor | **processador** | Indicador fixo no topo: "Processador: em dia, ocupado ou parado" |
| pedido | **ação** | "Ação na fila", "Ação concluída" |
| rodada | **execução** | Uma execução de um coletor sobre um escopo |
| recorte | **escopo** | UFs, anos, casas, municípios |
| ficha | **registro** | |
| classe | **tipo de revisão** | |
| coletor (id cru) | **nome legível** + id em mono, copiável | O rótulo vem do cadastro (`etl/cadastro/`) |
| recoleta, repetir, repetir só pendências | **Coletar agora**, com escopo: tudo · esta fonte · este território · só pendências | Um verbo e um diálogo |
| SIMULADO, ensaio | **Parecer automático (teste)** | Aparece só dentro do parecer, nunca como bloco fixo |
| hash, `conteudo_sha256` | **impressão digital** (8 caracteres + copiar) | Hash completo só no detalhe |

Os termos SAPL, TSE e IBGE têm glossário em tooltip, que vem de `cad_orgaos.descricao`.

## 2. Estrutura

Navegação lateral fixa, recolhível em telas abaixo de 1024 px:

1. **Visão geral**
2. **Fontes**
3. **Execuções**
4. **Revisão**
5. **Registros**
6. **Dicionário**
7. **Atividade**

Topo:
- trilha de navegação (breadcrumb);
- indicador do processador;
- busca/⌘K por fonte, conjunto, registro, município e id de execução, conforme a exceção registrada no ADR D338.

Filtros, ordenação e aba ficam sempre na URL.

Componente base: **TabelaConsole**, com:
- cabeçalho fixo;
- ordenação por coluna permitida;
- filtro por coluna;
- seleção em lote onde há ação em lote;
- linha expansível;
- densidade compacta ou confortável;
- status com cor, ícone e texto curto;
- paginação por cursor (sem corte em 200);
- id copiável.

Um único nível de contêiner. Sem moldura dupla nem selos carimbados.

## 3. Telas

### 3.1 Visão geral: "o que está quebrado, o que espera por mim"

Ordem fixa de cima para baixo:
1. **Alertas**: fontes `degradada` ou `suspensa`, execuções `bloqueado` pelo portão, referências vencidas e processador parado. Cada alerta é um link para a causa.
2. **Em andamento**: execuções ativas, com barra "X de N etapas", tempo decorrido e última mensagem.
3. Dois blocos lado a lado, nunca somados:
   - **Coleta**: fontes por estado;
   - **Revisão**: pendências por tipo, das quais N vencem em 24 h.
4. **Mapa** reduzido, como filtro territorial: clicar abre Registros filtrado.

Critério de aceite: com 1 fonte degradada e 1 execução bloqueada, as duas aparecem acima da dobra, em 1366×768, com link para a causa.

### 3.2 Fontes (nova)

Lista em TabelaConsole. Colunas:
- órgão;
- fonte;
- nível de confiança;
- estado;
- nota (as 5 medidas em mini barras);
- última leitura boa;
- próxima prevista;
- SLA;
- falhas em 30 dias.

Filtros: órgão, estado, nível e acesso.

Ficha da fonte, em abas:

| Aba | Conteúdo |
|---|---|
| Resumo | Estado e histórico de estado (`cad_fonte_eventos`), responsável, SLA, licença, URL (link) e coletores que a usam |
| Conjuntos | Conjuntos que ela alimenta: tabela de destino, política de ausentes, faixa de volume e último delta |
| Execuções | Execuções desta fonte, com etapa de falha |
| Qualidade | Série de 30 dias das 5 medidas; runs bloqueados com o motivo do portão |
| Contrato | Campos esperados na entrada; última mudança de layout detectada |

Ações, todas como pedido:
- Coletar agora (escopo desta fonte);
- Suspender ou Reativar (com justificativa; confirmação);
- Registrar anotação, que é texto livre. A nota da fonte é calculada e nunca editada.

Fica fora: criar fonte ou coletor pela tela. Um aviso explica que isso exige adaptador em código, com link para `etl/cadastro/`.

Critério de aceite: partindo de uma falha na Visão geral, o operador chega à etapa e ao motivo da falha em no máximo 2 cliques.

### 3.3 Execuções (substitui Rodadas)

Lista com colunas: coletor (nome), escopo, situação, etapa atual ou de falha, linhas (entrada, saída, rejeitadas), delta (+inseridas, ~atualizadas, −apagadas), início e duração. Filtro por situação, incluindo `bloqueado`.

Detalhe da execução: **linha do tempo das etapas** (extrair → receber → validar contrato → normalizar → portão → carregar → derivar → publicar). Cada etapa mostra contagens, duração e motivo.
- Uma etapa reprovada abre expandida, com:
  - a regra do portão que falhou;
  - os valores medidos contra o esperado;
  - o trecho de log.
- Aba **Delta**, a partir de `col_deltas`: chaves apagadas (com "restaurar" só como pedido futuro, fora da v1) e amostra de chaves alteradas.
- Ações:
  - **Coletar de novo**: sem confirmação, porque é idempotente; vira um toast que linka para Atividade;
  - **Só pendências**.

Critério de aceite: uma execução `bloqueado` mostra a regra, o medido e o esperado sem abrir log bruto.

### 3.4 Revisão (substitui Fila e Ficha)

Layout dividido: lista à esquerda (TabelaConsole) e registro à direita.

**Lista.**
- Filtros: tipo de revisão, vencimento, "só reabertas" e, depois da migração aditiva, UF e fonte.
- Ordem fixa da restrição 7 (classe, tipo, vencimento, cobertura), sem ordenação por coluna.
- Paginação por cursor, sem o corte em 200.

**Painel do registro.**
- Campos com pendência no topo e os demais recolhidos.
- Por campo: **valor vigente | valor proposto** lado a lado, com diff destacado.
- Evidência como link: URL, trecho com o termo destacado, impressão digital e data de leitura.
- Parecer automático (teste) recolhido.
- Histórico em linha do tempo.
- Seções vazias não aparecem.

**Decisão.**
- Botões Aprovar, Corrigir, Descartar e Pedir confirmação.
- Justificativa com modelos por motivo, editável.
- "Corrigir" valida o valor pelo tipo do dicionário (data, moeda, UF, URL).

**Atalhos.**
- `J`/`K` navegam;
- `A`, `C`, `D` e `P` escolhem a ação;
- `Enter` confirma;
- depois de decidir, avança para a próxima pendência sozinho.

**Lote.** Seleção na lista, para propostas do mesmo tipo e do mesmo campo. Um pedido por pendência, com autoria e justificativa replicadas. Acima de 20 itens, a fila no cliente respeita o limite de 20 pedidos por minuto e mostra o progresso.

"Aplicar ao decidir" exige confirmação e explica que não há desfazer.

Critério de aceite:
- 20 pendências homogêneas decididas em lote em no máximo 6 interações, sem nenhum 429;
- uma pendência isolada decidida só pelo teclado em no máximo 4 teclas, mais a justificativa.

### 3.5 Registros

Navegação territorial: Brasil → UF → município, como trilha de navegação e não como chips soltos. A TabelaConsole lista os registros com tipo, estado e fontes vinculadas (links). A ação Coletar agora, no escopo do território, abre o diálogo único.

### 3.6 Dicionário (nova, somente leitura)

Árvore Tabela → coluna. Por coluna:
- tipo de negócio;
- domínio;
- unidade;
- regra de normalização (com versão);
- conjunto e fonte de origem;
- sensível ou não.

Busca por nome de coluna. Aba **Referências** (`ref_*`): valor, evidência e data de conferência, com destaque para as vencidas.

### 3.7 Atividade (centro de atividade)

Todas as ações (pedidos) com filtro por tipo, estado, autor e período, sem limite de 20.

O toast de cada ação linka aqui. O painel lateral recolhível mostra as 5 últimas ações e fica em qualquer tela. Erro de ação mostra a causa legível, um detalhe técnico expansível e "Tentar de novo" quando a ação é idempotente.

## 4. Diálogo único "Coletar agora"

Campos:
- coletor (nome legível; pré-preenchido pelo contexto);
- escopo (tudo, esta fonte, este território ou só pendências);
- recortes que o coletor suporta (UF com "todas" e "limpar"; anos como seletor de intervalo; municípios por busca, não por código digitado);
- modo, como opção avançada recolhida.

Resumo do efeito, em uma linha: "Coleta TSE · candidatos, SP e MG, 2024–2026; não apaga ausentes."

Confirmação proporcional: escopo nacional ou coletor com política "apaga" pede confirmação; o resto envia direto.

## 5. Estados obrigatórios por tela

Cada tela trata:
- `carregando` (esqueleto, não texto);
- `vazio` (com a próxima ação sugerida);
- `erro_leitura` (com "tentar de novo");
- `parcial` (dados com aviso, nunca escondidos).

Os atributos `data-estado` atuais ficam, para as specs.

## 6. Visual

- Tokens do design v1 (`--ds-*`), com escala densa própria do console: corpo de 14 px, linha de tabela de 32 px compacta e 40 px confortável.
- Status sempre com cor, ícone e texto. Nunca só cor.
- Uma cor de alerta e uma de sucesso.
- Monoespaçada só para ids e impressões digitais.
- Modo escuro via os tokens existentes.

## 7. Aceite da fase F5

1. As specs atuais de `web/e2e-admin/` (acessibilidade, ações, estados, rede, central-desligada) passam, com os seletores atualizados.
2. Specs novas cobrem:
   - os critérios de aceite de 3.1 a 3.4;
   - a fila sem nome ou partido como coluna ordenável ou filtro;
   - a URL que preserva filtros.
3. `sem-rede-externa.mjs` passa: o console continua sem recurso remoto.
4. Avaliação heurística refeita por agente independente, sem nenhum dos achados críticos C1 a C3 de `replica/coletor-diagnostico.md` §5 reaberto.
5. As specs Playwright são escritas na sessão. O dono as roda fora do sandbox.
