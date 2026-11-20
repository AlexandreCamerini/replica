# Coletor D338 · plano de execução paralela (2026-11-20)

Decisão do dono: propostas do ADR aceitas, com execução rápida, Opus nas tarefas importantes, modelos menores na construção e o máximo de paralelismo que não custe desempenho.

## Ondas

| Onda | Frente | Onde | Modelo | Depende de |
|---|---|---|---|---|
| 1 | **F1 · Portões** (caminho crítico, alto risco) | sessão orquestradora | Opus orquestra; Sonnet para testes e mudanças mecânicas; Opus verifica | — |
| 1 | **F2 · Cadastro** | sessão própria, worktree próprio | Sonnet constrói; Opus revisa o gerador e verifica | — |
| 1 | **F3a · Referência** (`ref_*` fora de `checks.py`) | sessão própria, worktree próprio | Sonnet constrói; Opus verifica | — |
| 1 | **F5a · Console, casca** (navegação, vocabulário, TabelaConsole, Visão geral com dado atual, Revisão dividida, Atividade, diálogo "Coletar agora") | sessão própria, worktree próprio | Sonnet constrói; Opus faz a avaliação heurística | — |
| 2 | F3b · Dicionário TOML | depois do merge da F2 | Sonnet; Opus verifica | F2 (estrutura de `etl/cadastro/`) |
| 2 | F4 · Avaliação | depois do merge de F1 e F2 | Sonnet; Opus verifica | F1 (`bloqueado`, `col_etapas`), F2 (`cad_fonte_estado`) |
| 2 | F5b · Telas Fontes, Execuções e Dicionário | depois de F1, F2 e F3b | Sonnet; Opus verifica | `cad_*`, `col_*`, `cad_colunas` |
| 3 | F6 · Normalização | depois de F3b | Sonnet; Opus verifica | F3b |

## Dono de cada arquivo (onda 1)

Duas frentes nunca editam o mesmo arquivo. Se uma frente precisar de um arquivo que pertence a outra, para e registra a pendência.

| Frente | Arquivos que só ela edita | Migrações |
|---|---|---|
| F1 | `etl/civico_etl/db.py`, `cli.py`, `schedule.py` (função `run_due` e o passo `publicar`), `jobs/derive_stats.py`, todo `jobs/*.py` que tem delete de ausentes, `etl/tests/test_portao*.py`, `etl/tests/retratos/` | 0160–0164 |
| F2 | `etl/cadastro/` (exceto `dicionario/`), o gerador, `jobs/seed.py`, `web/src/lib/sources.ts`, `web/src/lib/admin/catalogo.json`, `web/e2e-admin/gerar-catalogo.mjs`, `etl/civico_etl/catalogo/`, `etl/tests/test_cadastro*.py` | 0165–0169 |
| F3a | `jobs/checks.py`, `etl/tests/test_referencia*.py` | 0170–0174 |
| F5a | `web/src/app/(admin)/admin/**` (exceto `entrar/**`), `web/src/components/admin/**`, `web/src/styles/admin.css`, `web/src/lib/admin/` (exceto `catalogo.json`, `passkey*`, `login*`, `entrada*`), `web/e2e-admin/*.spec.ts` | 0175–0179 |

Exceções pontuais declaradas:
- `MAX_AGE_H` e `SOURCE_ENV` ficam em `schedule.py:66-84`, que é da F1. A F2 as gera num módulo novo (`etl/civico_etl/cadastro_gerado.py`). A troca do `import` em `schedule.py` é uma linha, que a F2 deixa anotada como pendência para a integração.
- `replica/decisions.md`: cada frente acrescenta só as suas linhas D338.x, ao fim do arquivo. O conflito de merge é resolvido na integração.

## Integração

A sessão orquestradora faz o merge na ordem F1 → F3a → F2 → F5a. Depois de cada merge, roda a suíte do ETL, `tsc`, `eslint`, os testes web e o `fluxo_confere`. Em seguida, um agente Opus tenta refutar o aceite. Push e PR são do dono.

## Onda 2 (aberta em 20/11/2026, na base `2ea2d62`, com F1, F3a e F2 integradas)

| Frente | Arquivos que só ela edita | Migrações |
|---|---|---|
| F3b · Dicionário | `etl/cadastro/dicionario/**`, `etl/civico_etl/dicionario.py` (novo), `etl/tests/test_dicionario*.py`, `web/src/lib/admin/dicionario-gerado.ts` (novo, gerado) | 0180–0184 |
| F4 · Avaliação | `etl/civico_etl/avaliacao.py` (novo); em `etl/civico_etl/portao.py` e `db.py`, só o gancho de transição de estado; `etl/civico_etl/admin/executor.py`, `admin/cli.py` (pedido `fonte`), `etl/tests/test_avaliacao*.py`, `etl/tests/test_admin_pedidos_fonte*.py` | 0185–0189 |
| F5b · Telas Fontes, Execuções e Dicionário | depois da integração da F5a, da F3b e da F4 | 0190–0194 |
| F6 · Normalização | depois da F3b | 0195–0199 |

Regras da onda 2:
- **Lado TS do pedido de fonte:** a normalização e o vetor de ouro do pedido em `adm_pedidos_fonte` (`web/src/lib/admin/sql.ts`) ficam para a F5b, porque `web/src/lib/admin/**` está com a F5a. A F4 entrega o vetor de ouro no Python e o documenta.
- **Matriz de grants:** a F4 e a F3b podem acrescentar linhas a `test_admin_grants.py` e `test_admin_migracao.py`. O conflito se resolve na integração.
