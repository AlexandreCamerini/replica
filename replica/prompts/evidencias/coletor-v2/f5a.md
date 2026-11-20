# F5a · Console, casca · evidências (20/11/2026)

Gates rodados no sandbox, branch `claude/d338-f5a-console-a9f46d`:

| Gate | Resultado |
|---|---|
| `npx tsc --noEmit` | limpo |
| `npx eslint .` | 0 erros, 6 avisos antigos em `e2e-admin/*.mjs` |
| `npm run test:unit` | 409 passam, 0 falham |
| Migração 0175 aplicada do zero em banco descartável | ok |
| 13 consultas novas (`sql-visao.ts`, `sql-revisao.ts`) com `PREPARE` no Postgres local | ok; paginação por cursor da Revisão conferida em transação contra `SQL_FILA` |
| `ADMIN_CENTRAL=1 NEXT_DIST_DIR=.next-admin-local npx next build` | compila; rotas `/admin/{atividade,dicionario,execucoes,fontes,registros,revisao}` |
| `node e2e-admin/sem-navegador.mjs --sem-build` | tudo passou (precisa de `pypi.org` e `files.pythonhosted.org` para o seed do ETL) |
| `node e2e-admin/sem-rede-externa.mjs` | tudo passou |
| Playwright (`revisao`, `visao-geral`, `atividade`, `coletar-agora` e as antigas atualizadas) | escritas, **não executadas** (sandbox). O dono roda fora dele |

Avaliação heurística independente (Opus): C1 e C2 reabertos nos pontos originais e Coleta somada com Revisão; corrigidos (link de fonte único, link "Ver a execução", bloco Coleta só com `adm_pedidos`, Execuções com a lista real). C3 resolvido por construção, não verificado em tela. Itens não corrigidos: specs que pulam sem dado semeado; ETL sem preencher `uf`/`fonte_slug`.

Capturas: não geradas (sem navegador no sandbox).
