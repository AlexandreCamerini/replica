# F5b · Telas Fontes, Execuções e Dicionário · evidências (20/11/2026)

Branch `worktree-agent-a720aa304d82d861a`, base `c66cf48` (F4 integrada). Decisões: `replica/decisions.md` D338.F5b.a a e.

Gates rodados no sandbox: ver a tabela no relatório final da sessão e os resultados registrados abaixo.

| Gate | Resultado |
|---|---|
| `tsc` só em `src` (tsconfig fora do repositório, por causa dos erros antigos de `.next*`) | limpo |
| `eslint src` | 0 erros |
| `npm run test:unit` | 480 passam, 0 falham (inclui o diferencial TS x Python do pedido de fonte, que usa `etl/.venv`) |
| `ADMIN_CENTRAL=1 NEXT_DIST_DIR=.next-f5b next build` | compila; rotas `/admin/fontes`, `/admin/fontes/[slug]`, `/admin/execucoes`, `/admin/execucoes/run/[id]`, `/admin/dicionario` (`web/tsconfig.json` restaurado com `git checkout`) |
| Migração 0190 do zero e em banco já migrado | ok; `pytest tests/test_admin_grants.py tests/test_admin_migracao.py`: 61 passam (banco isolado) |
| Consultas novas | executadas como `postgres` e como `admin_central` (`set local role`), com dado semeado em transação com rollback |
| Pedido de fonte como `admin_central` | dedupe por `chave_idem`, `por_nome` sobrescrito pelo gatilho, 21º pedido recusado (54000) |
| `sem-rede-externa.mjs`, `sem-navegador.mjs --sem-build` | ver o relatório final |
| Playwright (`fontes`, `execucoes`, `dicionario`, `visao-geral` atualizada, `estados` ajustada) | escritas, **não executadas** (sandbox). O dono roda fora dele |

## Critérios 3.2 (Fontes)
Lista com as colunas da spec e as 5 medidas em mini barras (medida nula = "sem dado"): cumprido no código, não visto em tela. Filtros órgão, estado, nível e acesso na URL: cumprido (unitário). Ficha em 5 abas: cumprido. Ações só como pedido (Suspender/Reativar com justificativa e confirmação; responsável, SLA, anotação): cumprido. Aviso de criar fonte/coletor: cumprido. "Da falha na Visão geral à etapa e ao motivo em até 2 cliques": cumprido por construção (alerta -> ficha na aba Execuções, que já traz etapa e motivo; "Ver o run" é o 2º clique); spec escrita, não executada.
## Critérios 3.3 (Execuções)
Linha do tempo de `col_etapas`, aba Delta de `col_deltas` (apagadas, desfeito, forçado), run `bloqueado` com regra, medido e esperado no topo e nas listas sem abrir log, `col_publicacoes` com publicação retida, "Coletar de novo" sem confirmação: cumpridos no código. "Restaurar" não existe (fora da v1). Amostra de chaves alteradas: o banco só guarda as apagadas.
## Critérios 3.6 (Dicionário)
Árvore tabela -> coluna, busca por coluna, aba Referências com vencidas em destaque e `adm_alertas_referencia`: cumprido. Conjunto e fonte de origem e versão da regra de normalização: a tela existe, mas `tabela_destino` e `regras_normalizacao` estão nulos no cadastro: mostra "ainda não declarada" (parcial por falta de dado, não de tela).

## Avaliação heurística independente (Opus)
C1, C2 e C3 não foram reabertos. Achados confirmados e corrigidos: `sem-rede-externa.mjs` (justificativas e páginas dinâmicas novas), referência vencida na Visão geral (agora pela view), botões de "Coletar de novo" duplicados (`semRepetir` e `exact` nas specs), rótulo de alerta, surrogate isolado no pedido de fonte (400 em vez de 503). Não corrigidos (registrados em D338.F5b.e): fuso de `current_date`, desempate da etapa reprovada, filtro Fonte por igualdade, vocabulário residual, dono da view sem teste com `SELECT` real em produção.
