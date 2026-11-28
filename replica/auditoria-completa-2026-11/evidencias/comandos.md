# Evidências de execução (28/11/2026, worktree replica-current-architecture-6e591c, base aebdbc0)

Executados pelo finder de testes (sandbox; ruído "failed to copy trust settings" ignorado):

| comando | exit | resultado |
|---|---|---|
| web: `npx eslint src` | 0 | limpo, 0 avisos |
| web: `npx tsc --noEmit --incremental false` | 0 | limpo |
| web: `npm run test:unit` | 0 | 422 testes, 422 passam, 0 falham, 0 pulados |
| web: `npx next build` (fonte demo) | 0 | build concluído, todas as rotas listadas |
| etl: `pg_isready -h localhost -p 54329` | 2 | sem banco |
| etl: `uv run --frozen --offline pytest --co` | erro | rede bloqueada (pypi.org) |
| etl: `uv sync --frozen --extra dev` (rodado pelo dono) | 0 | 29 pacotes instalados |
| etl: pytest sem banco | 1 | 886 passam, 281 ignorados, 108 falham, 371 erros: todos conexão recusada em 127.0.0.1:54329 |
| etl: pytest com Postgres 17 migrado (migrate.sh --local + seed + base.sql) | 0 | 1506 passam, 33 ignorados, 4 xfail, 0 falham, 3 min 39 s |
| etl: pytest, segunda rodada (possível suíte concorrente) | 1 | 1499 passam, 7 erros `tuple concurrently updated` em db/local/post_0001_roles.sql:2 |
| web: `npx playwright test e2e/v2-d2-aceite.spec.ts --project=desktop` (fora do sandbox) | 0 | 660 passam, 0 falham, 3,2 min |
| etl: `python3.12 -m pytest -q -rs` | erro | 68 erros de coleta: falta `psycopg` |
| web: playwright no sandbox (v2-d2-aceite) | 1 | Chromium não abre no sandbox (Mach port); inconclusivo (substituído pela linha fora do sandbox acima) |
| mcp: typecheck/test | não rodou | sem node_modules |

Confirmados por mim (grep/curl/leitura):
- `grep -ln "data/pg" web/src/lib/__tests__/*` -> vazio
- `grep -rn E2E_PG .github` -> vazio; `grep -rn "test.skip(!" web/e2e | wc -l` -> 30
- `grep -rln "beacon\|page_views\|Mais vistos" web/src db` -> só db/migrations/0001_init.sql
- curl /votacao/04e4e4b2-f21e-4bad-8df7-e8ca7007a912: 200, contém "00:00", 0 `rel="canonical"`
- curl /pessoa/arthur-lira: 200, contém "418 votos" e "933 votos"
