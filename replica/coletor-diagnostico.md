# Coletor · diagnóstico (2026-11-20)

Premissas:
- Esta sessão entrega diagnóstico, ADR (`replica/adr-d338-coletor.md`), especificação de UX (`replica/coletor-ux-spec.md`) e prompt de execução (`replica/prompts/coletor-redesenho.md`). Não implementa nada.
- Base: `c6eac57`. Não inclui o branch `claude/f4-central-ensaio-46fbc4` (passkey, migração 0159, D337), que ainda não teve push. Toda migração nova começa em **0160**.

Método:
- Três levantamentos independentes: legado do Politicômetro, arquitetura atual e auditoria heurística de UX.
- As afirmações de maior peso foram reconferidas no código, com arquivo e linha.
- Uma afirmação foi cortada por não se sustentar: a de que D07, D14 e D15 teriam sido "fechados até bater com o original". Foram cargas reais de anos do TSE que faltavam.

## 1. Em uma frase

O coletor tem um motor de carga razoável (lock, checksum, rollback, `ingest_runs`), mas três coisas não existem:
- **fonte como entidade**: não há cadastro de fontes;
- **contrato de dado**: não há dicionário de dados nem contrato de entrada;
- **portão de publicação**: o `check` só alerta.

A central foi desenhada para provar rastro de decisão em 4 classes de campo, não para operar coleta. A UX ruim decorre disso: a cerimônia do contrato de segurança foi migrada literalmente para a tela.

## 2. O que veio do Politicômetro

Não veio dado nem pipeline: raspar o original é proibido (`replica/recon.md:12`, `:237`; `replica/integration.md:7`). Vieram o escopo de produto e um modelo conceitual inferido das páginas públicas:
- `SourceStamp`, que virou `dataset_stamps`;
- `DataCoverage`, que virou `data_coverage`;
- `PersonExternalId(match_confidence)`, que virou `person_external_ids`.

| Herança | Avaliação | Ação |
|---|---|---|
| Régua de paridade por contagem (937 câmaras SAPL, 70.798 pessoas na home) | Métrica do original, não do nosso produto ("No seu bolso"). Gerou D06 e mais de 13 bugs de vacância | Medir cobertura por território com pauta relevante, não por contagem bruta |
| Selo "Fonte · atualizado em" por bloco | Bom para o público e pobre para operar: só mede frescor | Manter na tela pública; o console mede qualidade (seção 4) |
| `data_coverage` com 5.571 municípios `desconhecido` em 4 datasets (`replica/data-diff.md`, D19) | Curadoria manual tratada como processo, não como dado | Vira fonte do tipo `curadoria` no cadastro, com responsável e prazo |
| Pessoa única com criação só para quem tem mandato (D34) | Cascata de 11 bugs de identidade (BUG-032 a BUG-053) | Fora do escopo deste ADR. Registrado como risco |
| Cadência do original (04h, 00h30, dia 5) | Copiada como alvo sem SLA próprio | O SLA passa a ser atributo da fonte no cadastro |

Mérito nosso, que não veio do original: a regra "nunca casa por nome sozinho" e o fluxo de pedidos com executor (AC-19). Os dois ficam.

## 3. Fluxo atual, conferido

Uma fonte aparece hoje em **listas sobrepostas, com chaves diferentes**:
- `jobs/seed.py:18`: `SOURCES`, incompleta (não tem alesp, ibge-sidra nem bcb-sgs);
- `insert into sources` nas migrações 0040, 0082 e 0150, e por job (`sapl.py`, `assembleias.py`);
- `schedule.py:66-84`: `MAX_AGE_H` e `SOURCE_ENV`;
- `web/src/lib/sources.ts:8`: `SOURCE_META`;
- `etl/civico_etl/catalogo/`: 24 coletores e 48 comandos.

`test_schedule.py:37-55` confere parte dessas listas, mas não há entidade que reúna tudo. O catálogo chega à web como cópia congelada em `web/src/lib/admin/catalogo.json`.

Sequência de uma carga:
1. Coleta, interpretação, identidade e carga acontecem num único `run()` por job, na mesma transação (`db.py:134-205`).
2. Não há área de preparação persistente (staging). Há só a tabela temporária do `upsert` e o `rawstore`, desligado por padrão.
3. `run-due` roda cada tarefa num subprocesso, que já grava no banco (`schedule.py:637`).
4. O cache é invalidado dentro de `run_derive` (`derive_stats.py:521-531`). `run_derive` é chamado pela própria tarefa (`cli.py:223-226`) e de novo por `derive.stats` (`schedule.py:651`).
5. Só então roda o `check` (`schedule.py:653`). O resultado só entra em `rep.check_ok`, que vira alerta e saída 2.
6. O dado errado já está gravado e publicado quando o `check` falha.

Delete sem trava: `camara_equipe.py:52` apaga toda a equipe da Câmara se o CSV vier vazio, se o cabeçalho mudar ou se o mapa de ids vier vazio. Nenhum job chama `Run.deleted()`, então `rows_deleted` nunca é preenchido e o apagão não aparece em `ingest_runs`.

## 4. Lacunas pelos cinco requisitos

| Requisito | Hoje | Lacuna |
|---|---|---|
| (a) Cadastro de origens e fontes | `sources` magra (`0001_init.sql:38`); coletor como dataclass Python (`catalogo/modelo.py:153`) | Não há "órgão → fonte → conjunto de dados". Não há formato, tipo de acesso, SLA, responsável, estado operacional nem histórico de mudança. Quatro cópias, mantidas por teste de divergência |
| (b) Avaliação da fonte | Só frescor, com duas réguas (48 h em `checks.py:445`, 36 h em `schedule.py:66`) | Nenhuma medida de completude, estabilidade de volume, taxa de falha, mudança de layout nem nível de confiança. `adm_tentativas` só cobre rodadas da central |
| (c) Normalização | Espalhada: `identity.py` (604 linhas), `parties.py`, `util.py`, o parse dentro de cada job e reparos a posteriori (`*_bug0NN.py`) | Não há regra declarada e versionada por campo. Não há de-para. Não há valor bruto e valor normalizado lado a lado |
| (d) Coleta, transformação e carga com etapas claras | `ingest_runs` registra o run inteiro, com `rows_read`, `rows_upserted`, `rows_rejected` e `rows_deleted` (0131) | Não se sabe em que etapa falhou nem quantas linhas passaram em cada uma. O encadeamento é feito com `if` em `cli.py` e `schedule.py`. Há dois orquestradores (GitHub Actions e launchd), separados só por variável de ambiente |
| (e) Dicionário e consistência | Comentários esparsos (9 migrações com `comment on`); cerca de 36 invariantes em `checks.py` com dado de referência escrito no código (`GOVERNO_POR_UF`, `PRESIDENTE_TSE`, `PREFEITO_EXCECOES`) | Não há dicionário por coluna. Não há contrato de schema na entrada. Não há comparação de volume entre runs. Não há trava de proporção em delete (`camara_equipe.py:52`). Não se sabe que run gravou cada linha. O `check` não bloqueia |

## 5. UX da central (auditoria, reconferida)

Problemas críticos:
1. **Não existe tela de fontes.** O menu tem só Início, Fila e Rodadas (`web/src/components/admin/blocos.tsx:46-50`). Fonte aparece como texto corrido sem link (`ficha/.../page.admin.tsx:47`).
2. **A cadeia de erro é cega.** A ficha manda o operador ao "relatório da rodada" (`:59`) e não dá o link. A falha de rodada aparece só como um selo.
3. **A revisão não tem ritmo.** Cada decisão exige escolher a ação, escrever a justificativa, abrir o painel de confirmação, confirmar e voltar à fila. Não há "próxima pendência", atalho de teclado nem decisão em lote.

Problemas altos:
- A fila corta em 200 itens sem paginação (`fila/page.admin.tsx:14`).
- A home é um mapa, e não responde à pergunta "o que está quebrado e o que espera por mim".
- O coletor aparece pelo id cru (`lib/admin/catalogo.ts:7`: "o catálogo não tem rótulo legível").
- O bloco "Parecer é ensaio" fica fixo em toda ficha (`:49-54`).
- O jargão interno vai para a tela: executor, pedido, ficha, classe, recorte, `hash`, `SIMULADO`.
- Há quatro verbos para "coletar de novo": rodada, recoleta, repetir e repetir só pendências.

O que já está certo e fica:
- acessibilidade;
- polling com pausa quando a aba está oculta;
- rascunho local;
- falha que preserva a última leitura;
- painéis Coleta e Revisão nunca somados;
- fila sem ordenação por pessoa ou partido.

## 6. Riscos ordenados (estado em 20/11/2026, depois da execução; detalhe em `replica/coletor-relato.md`)

1. **Publicar dado errado.** Contido, não eliminado. O delete sem trava foi fechado (10.3). O `check` global retém o revalidate, mas o dado gravado aparece em até 1 h (10.1).
2. **Listas sobrepostas do cadastro.** Fechado: geradas de `etl/cadastro/`, com teste.
3. **Operador sem visão de fonte.** Fechado no código (Fontes, Execuções, Dicionário); falta ver a tela funcionando.
4. **Dado de referência no código.** Fechado para `checks.py`; resta `derive_stats.EXECUTIVO_FORA_DO_TSE`.
