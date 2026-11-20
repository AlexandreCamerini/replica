# Coletor D338 · relato de execução (20/11/2026)

Branch: `claude/coletor-ux-review-93a2b1`. Todas as frentes estão integradas. Nada foi publicado: sem push, sem PR, sem migração aplicada em produção.

Documentos de origem:
- diagnóstico: `replica/coletor-diagnostico.md`;
- decisão: `replica/adr-d338-coletor.md`;
- especificação do console: `replica/coletor-ux-spec.md`;
- plano e donos de arquivo: `replica/coletor-execucao.md`;
- decisões tomadas durante a execução: D338.9 a D338.14 e as linhas D338.F2 a D338.F6 em `replica/decisions.md`;
- evidências por frente: `replica/prompts/evidencias/coletor-v2/`.

## 1. Resultado final, no HEAD integrado

| Verificação | Comando | Resultado |
|---|---|---|
| Suíte do ETL | `cd etl && uv run --frozen --extra dev pytest -q -rs`, banco preparado como o CI (migrações, `seed`, `base.sql`) | **1784 passed**, 33 skipped, 4 xfailed |
| Linha de base antes da D338 | mesmo comando, commit `376cdfc` | 1502 passed; 1 falha de ambiente (cópia sem `.git`, `code_version` nulo) |
| Web: tipos | `tsc` sobre `src`, `e2e` e `e2e-admin` | limpo |
| Web: testes unitários | `npm run test:unit` | 480 de 480 |
| Web: lint | `eslint src` | 0 erros |
| Build da central | `ADMIN_CENTRAL=1 next build`, a partir de uma cópia limpa do `HEAD` | exit 0, com as rotas novas |
| Conferência do fluxo de dados | `python3 -I replica/tools/fluxo_confere.py` | 21 problemas, os mesmos da linha de base |

## 2. Fases

| Fase | O que entregou | Prova | Situação |
|---|---|---|---|
| **F1 · portões** | `portao.py`; migração 0160 (`col_etapas`, `col_deltas`, `col_publicacoes`, status `bloqueado`); trava de proporção nos deletes de ausentes; contrato de volume; passo `publicar`; `--forcar-delete` e `--aceitar-volume` por dataset | `test_portao.py`, `test_deletes.py`, `test_codigos_saida.py` | Feita. 1 revisão Opus: 4 defeitos confirmados e 6 plausíveis, todos corrigidos (D338.13). |
| **F3a · referência** | 7 tabelas `ref_*` com evidência e validade; `checks.py` sem dado literal; alerta de referência vencida | `test_referencia.py`; saída do `civico-etl check` idêntica antes e depois | Feita. |
| **F2 · cadastro** | `etl/cadastro/*.toml`; gerador (`gerar`, `conferir`, `projetar`); `cad_*`; listas de fontes geradas; rótulos legíveis dos 24 coletores | `test_cadastro.py` (inclui `test_cadastro_unica_fonte`) | Feita. `schedule.py` já lê prazos e chaves do módulo gerado. |
| **F5a · casca do console** | navegação, `TabelaConsole`, Visão geral, Revisão dividida com atalhos e lote, Atividade, "Coletar agora", migração 0175 (`uf`, `fonte_slug`) | testes unitários, `sem-navegador`, `sem-rede-externa`, build | Feita. Playwright escrito e **não executado**. |
| **F3b · dicionário** | 82 TOML (846 colunas legíveis); `dicionario.py`; `cad_colunas`; `comment on` gerado; `dicionario-gerado.ts` | `test_dicionario.py` (29 testes) | Feita. Deixou pendências de privacidade (seção 4). |
| **F4 · avaliação** | `cad_fonte_metricas` (5 medidas); transições automáticas; `adm_pedidos_fonte`; pedido de fonte no executor e na CLI | `test_avaliacao.py`, `test_admin_pedidos_fonte.py` | Feita. 12 achados Opus incorporados antes, 7 confirmados depois e corrigidos. |
| **F5b · telas** | Fontes, Execuções (etapas, Delta, publicação retida), Dicionário, alertas na Visão geral, lado TS do pedido de fonte | 480 testes web; vetores de ouro iguais em Python e TS | Feita. Playwright escrito e **não executado**. Nada foi visto em navegador. |
| **F6 · normalização** | `normalizar.py` com 4 regras versionadas; adoção em `camara.equipe`, `tse.candidatos` e `receita.arrecadacao`; `col_amostras_brutas` | `test_normalizar.py` (cerca de 100 casos); retratos sem diff | Feita. A adoção é parcial (seção 4). |
| **Agenda e fonte suspensa** | `schedule.plan` pula tarefa de fonte suspensa ou aposentada (D338.14); o run-due não alerta prazo nem janela perdida dessa fonte (D338.15) | `test_agenda_fonte_suspensa.py`, `test_codigos_saida.py` | Feita. |
| **Revisão Opus da integração** | 4 defeitos confirmados e 6 plausíveis entre as frentes | 5 novos testes em `test_portao.py` e `test_codigos_saida.py` | Corrigidos (D338.15), exceto 3 pendências registradas (abaixo). |

## 3. Os riscos do diagnóstico, hoje

| Risco (§6 do diagnóstico) | Estado |
|---|---|
| Publicar dado errado (`check` não era portão; delete sem trava) | **Contido, não eliminado.** O arquivo vazio ou truncado deixou de apagar o escopo (fecha o 10.3). O `check` global retém o revalidate, mas o dado gravado aparece quando o cache expira, em até 1 h (10.1). Isolamento total exigiria staging com troca de tabela, que ficou reservado. |
| Listas sobrepostas do cadastro | Fechado para o que o cadastro cobre. As fontes criadas por migração (0040, 0082, 0150) continuam lá, e o cadastro confere que existem. |
| Operador sem visão de fonte | Fechado no código. **Falta ver a tela funcionando.** |
| Dado de referência no código | Fechado para as constantes de `checks.py`. Resta `derive_stats.EXECUTIVO_FORA_DO_TSE`, que ainda duplica a lista de governo. |

## 4. Pendências, por prioridade

**Exposição de dado pessoal, para você decidir (F3b):**
1. `expenses.supplier_doc` pode ser CPF de pessoa física e é legível pelo `web_reader`. O servidor MCP a lê (`mcp/src/tools.ts:432`), então a revogação foi desfeita. O caminho seguro é uma visão só com CNPJ para o MCP, depois revogar a coluna e marcar `sensivel = true`.
2. `expenses.supplier_name` (MEI com CPF no nome) e `campaign_finance_entries.counterpart_doc` seguem abertos.
3. `sanctions.name` guarda nome de pessoa física: confirmar a política LGPD.
4. `schema_migrations` é legível pelo `web_reader`.

**O que não foi provado:**
- **Playwright:** as specs de `visao-geral`, `atividade`, `coletar-agora`, `revisao`, `fontes`, `execucoes` e `dicionario` estão escritas e nunca rodaram. Várias pulam se o banco não tiver dado semeado, então uma suíte verde pode não provar nada.
- **Capturas de tela:** não geradas. Layout, contraste e 390 px não foram vistos.
- **UX:** a avaliação é do Opus lendo o código. O critério "do alerta à etapa e ao motivo em até 2 cliques" é cumprido por construção, não por teste de uso.

**Lacunas de funcionalidade, registradas nas decisões:**
- **`parlamento.extras`** consta só na fonte `camara` no cadastro, mas grava dado do Senado: suspender a Câmara pula o Senado junto (D338.15).
- **Bloqueio do portão aborta a tarefa inteira** em `ale.todas`, `sancoes.cgu` e `tse.contas`: um ano ou lista bloqueada impede os seguintes (só `camara.diario` segue o ciclo).
- **Amostrador de normalização (F6):** desligado por padrão (`ETL_AMOSTRAS_BRUTAS=1`) e, hoje, só útil em `camara.equipe`. `data_fuso_brasilia@1` ficou sem adoção: `camara_equipe` grava `as_of = date.today()` no relógio do contêiner.
- **Conformidade (F4):** a medida está inerte, porque nada grava a etapa `validar_contrato`.
- **SLA vencido (F4):** a varredura só roda quando um run fecha. Com o ETL parado nada degrada; o console calcula na hora.
- **Dois fechamentos fora de `db.run`** não disparam o gancho de estado: o `skipped_unchanged` direto de `sapl.py` e o órfão fechado por `schedule.py`.
- **Dicionário:** `tabela_destino` e `regras_normalizacao` estão nulos nos 40 conjuntos, então a tela diz "ainda não declarada". `agenda_events.kind`, `agenda_events.status` e `proposals.status` ficaram como categoria, mas a fonte pode escrever texto livre.
- **Amostra de 100 chaves alteradas** (D338.4): não implementada. `col_deltas` guarda só as chaves apagadas.
- **`derive_stats.py:196`** reconstrói `party_memberships` sem passar pela trava (derivado, fora de `run`).
- **Restaurar delete** pela tela: fora da v1.
- **NFC** no pedido de fonte: não aplicado nos dois lados. Se quiser, tem de entrar no Python e no TS juntos.
- **Fuso de `current_date`** na view da 0190 e nas consultas do Dicionário (3 h de diferença com o banco em UTC). Corrigir em migração nova.

## 5. Passos que são seus

1. **Push e PR** do branch. O sandbox bloqueia o GitHub.
2. **Ordem das migrações em produção.** A 0159 (passkey) entra antes. Depois: 0160, 0165–0167, 0170–0173 (as `ref_*` antes do código novo, senão o `check` quebra com `UndefinedTable`), 0175, 0180–0181, 0185–0186, 0190, 0195–0197. Aplicar em produção é decisão sua (`replica/runbook-migracoes-producao.md`).
3. **Playwright** fora do sandbox, com banco semeado e o executor rodando.
4. **Limpeza de máquina**, que a regra autônoma proíbe apagar:
   - pastas de build soltas: `web/.next-f5a*`, `web/.next-rev-check`, `web/.next-int`, `web/.next-e2e`;
   - bancos locais no Postgres do socket `/tmp/claude/pgs`: `d338_*` (incluindo `d338_f2`, `d338_f3a*`, `d338_f3b_*`, `d338_f4_*`, `d338_f5b*`, `d338_f6_*`, `d338_int*`, `d338_base`, `d338_novo*` e `admin_coleta_c7`, recriado pelo teste).
5. **Reservado, não feito:** staging com troca de tabela para conjunto em que 1 h de dado errado é inaceitável.
