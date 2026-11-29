# Auditoria completa: Segue o Voto (28/11/2026)

Base: `aebdbc0` (main, PRs #88 e #89). Profundidade padrão: mapa, 4 finders (correção, segurança, testes/builds, consistência/produto) e 2 verificadores independentes para os achados altos. Nada foi corrigido, commitado ou alterado fora deste diretório.

## 1. Sumário executivo

Veredito: **pronto com condições**. Não há achado crítico, nem segredo exposto, nem violação de D80–D84 e D340–D344 no código e na UI. Lint, tsc, 422 testes unitários e o build passam. Os totais de 10 votações conferidas contra a Câmara e o Senado batem.

O achado mais grave é o cache de 24 h da D359 sem invalidação depois de `pauta`, `revisar` e `verificar`: o aviso "pauta desatualizada" acende cerca de 21 h por dia, e correções publicadas podem levar até 24 h para aparecer. Condições antes da eleição: A1, M1 a M4 e M12. **Atualização de 28/11/2026: A1, M1, M2, M3, M4 e M12 foram corrigidos em quatro commits (ea59690, 6c2a4b9, 11912f8, 5bf829d), mescladas no `main` pelas PRs #90, #91, #92 e #93 (CI verde); o M12 NÃO está em produção na central; ver as seções 8 e 9.**

Limite desta auditoria: os testes do MCP não rodaram, o pytest do ETL e o e2e rodaram depois, a pedido, fora da análise dos finders (resultados na seção 5), e só 10 dos 30 registros pedidos foram reconciliados.

## 2. Achados confirmados (ordem de severidade)

Legenda: V = verificado por verificador independente; C = confirmado por mim lendo a linha/curl; F = reportado pelo finder e lido por ele, não reconferido por mim.

### Alto
**A1 (V). Cache `data` não é invalidado por `pauta`, `revisar` e `verificar`.** `etl/civico_etl/cli.py:223-245`; só `derive_stats.py:521-531` chama o revalidate. TTL 86400 em `web/src/lib/data/index.ts:30`. Pauta lida às ~11:00 UTC (`etl-pauta.yml`) só aparece no derive das 08:01 UTC do dia seguinte. `web/src/components/sv/pauta-velha.ts:6` ainda tem `LIMITE_HORAS = 24` (D359 registrou 36 h; `web/src/lib/pauta.ts:78` já usa 36), então o aviso acende todo dia. Subcaso que o verificador trata como alto: resposta reprovada ou corrigida em `revisar`/`verificar` fica publicada até 24 h depois de corrigida no banco. Correção: helper de revalidate chamado ao fim dos três comandos quando houver escrita; `LIMITE_HORAS = 36` e testes alinhados. Esforço P.

### Médio
- **M1 (V, rebaixado de alto). Revalidate falha em silêncio.** `derive_stats.py:521-530`: sem `REVALIDATE_*` nada é logado; resposta != 200 ou erro de rede vira `warning` e exit 0. `httpx.post` não segue 308 (`replica/reavaliacao-central-e-dominio.md:151` já registra o risco). Os secrets são passados como `secrets.*` nos workflows, então o caso ausente é improvável; o 308 é o provável. Não vi os secrets reais. A tarefa SAPL do Mac (`run-due-sapl-prod.sh`) nunca revalida. Correção: `else: log.warning`, tratar 3xx como falha, incluir no `rep.alert`. P.
- **M2 (C). Hora inventada no Senado.** `/votacao/04e4e4b2-…` exibe "votação nominal de 18/11/2026, 00:00"; a fonte entrega só `dataSessao` (`etl/civico_etl/jobs/senado_diario.py:252`). Mesmo padrão em 11/11 e 10/11. Mostrar só a data. P.
- **M3 (C). Números divergentes sem reconciliação visível.** `/pessoa/arthur-lira`: "418 votos nominais no mandato" e "933 votos nominais em leis"; `/votos` mostra "1 a 50 de 933", com 454 de procedimento escondidos. Explicar a diferença na tela. M.
- **M4 (C). Sem `rel="canonical"` nas páginas do site novo** (contagem 0 em `/votacao/<id>`; 20 páginas amostradas pelo finder). `/votacoes` linka 34 variantes (`?uf=ES#vt-3`) que duplicam a URL. P.
- **M5 (C). Camada de consultas sem teste unitário.** `web/src/lib/data/pg.ts` (1.954 l.) e `pg-w4.ts` não são importados por nenhum teste; os 30 `test.skip(!E2E_PG…)` pulam no CI porque `E2E_PG` não existe em `.github`. Os números reais só são testados na máquina do dono. M.
- **M6 (C). `ler()` engole erro sem log.** `web/src/components/sv/pessoa/format.ts:50-56`: pool esgotado (EMAXCONNSESSION), timeout e coluna ausente viram "lacuna" na tela e não aparecem nos logs. Mesmo padrão em vários `.catch(() => null)`. Registrar o erro no servidor. P.
- **M7 (F+C parcial). Contagem pode dobrar em partidos.** `web/src/lib/data/pg-w4.ts:160,164` usam `select distinct` sem colapsar atores do mesmo partido com orientações diferentes; `derive_stats.py:75-82` já corrige o mesmo caso com `distinct on`. Efeito não reproduzido. M.
- **M8 (C). Consultas relativas a "agora" ficam em cache de 24 h.** `pg.ts:1400-1401` (`getAgenda`) e `0076_pauta.sql:91-95` (semana). Após 00:00 BRT a agenda mostra sessões de ontem como futuras; na segunda, "esta semana" é a anterior. P.
- **M9 (F). `source_stamps` mascara fonte parada.** `schedule.py:406-411` pega o max incluindo `pauta.*`, `agenda.*` e `*.noturna.*`; o "FORA DO PRAZO" nunca dispara com a pauta rodando, contra o que `health.ts:22-25` documenta. M.
- **M10 (F). `getStamp` cai no carimbo mais novo da fonte** (`pg.ts:1518-1522`): a página da pessoa pode dizer "lida em <hoje>" para um conjunto parado. P.
- **M11 (C). `verificar.py:193`:** o regex `maximum|exceed` trata qualquer 400 como falha da proposta (`AgentFailed`, irreversível), em vez de parar o run por configuração errada. Só no modo live. P.
- **M12 (C). DoS do login da central.** `web/src/lib/admin/login-store.ts:8-19`: quem passa o Turnstile pode pedir 3 códigos por hora para o e-mail do admin; cada pedido sobrescreve o código pendente e trava o login real por 1 h. O mesmo vale para o login do site (`pg-store.ts:10-23`, baixo). M.
- **M13 (C). `etl-pauta.yml:45,47,53`:** actions por tag mutável (`checkout@v4`, `setup-uv@v6`, `cache@v4`) num job com URL de escrita do banco e `REVALIDATE_SECRET`. Os outros workflows usam SHA. P.
- **M14 (C). Build do SITE sem `X-Frame-Options` nem CSP** (`web/next.config.ts:36-53`; só a central os tem). O site tem login e exclusão de conta. P.
- **M15 (C no ponto de uso). `LIKE` sem escapar `%` e `_`** em `pg.ts:380,641`; o MCP escapa (`likeEsc`, `mcp/src/tools.ts:27`). `q=%%` casa todos os municípios com subconsulta por linha; variar `q` fura o cache. Não verifiquei limpeza a montante. P.
- **M16 (F). `npm audit --omit=dev`** aponta `next` 15.5.28 (GHSA-7qx7-33qx-rqx2, f3mh-rxg3-f5g2, pc58-hwjq-p385) e `postcss` (GHSA-qx2v-qp2m-jg93). A advisory de Edge provavelmente não se aplica (middleware em nodejs). `mcp/`: 0. Não reexecutei. P.
- **M17 (C). Pool, contexto do EMAXCONNSESSION** (`pg.ts:85-91`, `writer.ts:9`): teto = instâncias × 3; `idle_timeout: 20` sem `max_lifetime` mantém sockets após o congelamento; o pool do writer tem default 5; sem timeout de fila, a consulta fica pendurada sob saturação. O `Promise.all` não abre mais que `max` (o postgres.js enfileira). Insumo para a reconferência das 08:00. M.
- **M18 (C). Documentação normativa contraditória.** `replica/decisions.md:1179-1187` registra só a fatia 1 da D359 ("Não feito: 301…") enquanto `DECISIONS.md:103-136` registra o que já está no ar; `replica/architecture.md:177,234,245` descreve `/api/beacon`, "Mais vistos" e `page_views`, que não existem (um ranking violaria a D82). P.
- **M19 (F). CI incompleto:** `mcp/test` não roda (`ci.yml:7,67`), nem `web/e2e-admin`, nem `npm run contrast`. `pg-auth.test.ts:9` troca o `pg-store.ts` por um `memStore`: o SQL real de limite de envios e tentativas não é exercido. M.
- **M20 (F). Páginas (sv) com `cache-control: private, no-cache, no-store`** e `x-vercel-cache: MISS`: robô sem UA declarado ainda renderiza função e banco a cada pedido (risco aceito na D359). Decisão do dono (fatia 2). —

### Baixo (resumo, todos F salvo indicação)
`revalidate/route.ts:9` devolve 500 (RangeError) com Bearer multibyte (C); `account.ts:27,149` confia no `x-forwarded-for` e o sal do `ip_hash` cai em "sal" sem `SESSION_SECRET`; `mcp/src/http.ts` sem checagem de `Host`/`Origin` (DNS rebinding, impacto limitado, só leitura); credencial de desenvolvimento fixa em `mcp/src/db.ts:6`; senha em argv do `psql` em dois scripts de deploy; `vercel-env-fix.sh:42` só avisa se o role não é `web_reader`; `AUTH_PROVIDER=dev` com `ALLOW_DEV_AUTH=1` loga o código; `remotePatterns` permite `http://www.senado.leg.br`; `getHealth` do vigia do Actions lê com cache (`health.ts:59-62`), com comentário velho; ano em UTC no derive contra `America/Sao_Paulo` na web (`derive_stats.py:60,84,116`); três definições de "registrados"; `ends_on` exclusivo usado como inclusivo (`mandato-dados.ts:68,73`); `db.py:282` sem desempate no `distinct on`; `pauta.py` mistura falhas de agenda mensal com eventos; `SkipUnchanged` sem `rawstore.reset()` (impacto atual nulo); sitemap sem `/pessoa/*`, `/votacao/*`; `(v1)/votacoes/[id]` sem canonical; Disallow e noindex redundantes em `/acompanhando`, `/comecar`; `/votos` do Lira com duas linhas idênticas (1º e 2º turno sem o turno); títulos idênticos em duas votações; HTML de 417–495 KB; 404 de pessoa sem `<h1>`; "nº?200" vem da ementa da Câmara; `waitForTimeout` fixo em e2e; testes do ETL com `sleep`/relógio real; avisos `MODULE_TYPELESS_PACKAGE_JSON`; `.venv` do ETL em Python 3.13 sem pytest; D342 sem teste unitário direto; dependência `@supabase/*` possivelmente aposentada pela D335; (v1) com 31 páginas vivas e links na home.

## 3. Refutados, rebaixados e descartados

- "Promise.all sem limite abre conexões demais" (suspeita inicial): refutado, o postgres.js enfileira acima de `max`.
- M1: rebaixado de alto para médio-baixo (verificador): variáveis não são opcionais, são secrets; vigia sem cache cobre a causa principal; a premissa sobre `derive` do SAPL estava errada.
- "D13 = IA nunca publica": numeração do briefing errada; a regra vigente é a D293 e o código a respeita (`verificar.py:11`, duas chaves).
- Violações de D82, D84, D340–D344, D80/D81: nenhuma encontrada. Cron, constantes `TICK_*` e prazo de 60 h batem entre `etl.yml`, `schedule.py` e `sources.ts`. Contraste: 64 pares, 0 falhando AA.
- Segurança: guarda e sessão da central, CSRF, cookie, TOTP, CSP com nonce, grants/RLS (0143, 0153, 0156–0158), anti-SSRF do ETL e varredura de segredos: sem achado.

## 4. Reconciliação (10 de 30 pedidos)

| # | Registro | Site | Fonte | Confere |
|---|---|---|---|---|
| 1 | Câmara PLP 299/2026, 23/11 22:33 | 353/128/5/10, total 486 | 353/128/5/10 + Art. 17 | sim |
| 2 | Câmara PLP 299/2026, 23/11 23:13 | 146/315/1, total 462 | 146/315/1 | sim |
| 3 | Câmara PLP 74/2026, 03/09 | 346/46/3, total 395 | 346/46/3 + presidente | sim |
| 4 | Câmara PL 424/2015, 17/06 | 285/106/1, total 392 | 285/106/1 + presidente | sim |
| 5 | Câmara PEC 5/2023, 28/05 | 368/96/7, total 471 | 368/96/7/471 | sim |
| 6 | Câmara PL 4887/2023, 25/11 | 320/102, total 422 | 320/102 + presidente | sim |
| 7 | Senado 18/11, Art. 6º-F PLP 299/2026 | 49/31, hora 00:00 | 49/31, só data | totais sim, hora não (M2) |
| 8 | Senado 11/11, PLP 230/2025 | 68/0, sem voto 13 | 68; ausentes 12 + presidente | sim |
| 9 | Senado 10/11, PLP 109/2025 | 72/0, sem voto 9 | 72; ausentes 8 + presidente | sim |
| 10 | Arthur Lira, PEC 221/2019, 27/05 | Sim (2 linhas) | Sim em ambos os turnos | sim (turno omitido) |

Divergências: M2 e o turno omitido. Totais de votos: 9 de 9 conferidos batem.

## 5. Cobertura declarada (o que NÃO foi feito)

- **ETL pytest (88 arquivos):** rodou depois, em Postgres 17 descartável na porta 54329 (migrações `db/migrate.sh --local`, seed e `tests/fixtures/base.sql`, como no CI). Rodada limpa: 1506 passaram, 33 ignorados, 4 xfail, 0 falharam (3 min 39 s). Uma segunda rodada, possivelmente concorrente com outra suíte no mesmo cluster, deu 1499 passaram e 7 erros, todos `tuple concurrently updated` em `db/local/post_0001_roles.sql:2` (papéis são globais do cluster); não se repete em execução isolada e o CI roda sequencial. Os 33 ignorados são regressões sobre dado real (BUG-032 a BUG-042, cota, governadores, identidade) que exigem carga que o banco local não tem; o CI também as ignora. Sem execução contra dado real.
- **E2E Playwright:** `cd web && npx playwright test e2e/v2-d2-aceite.spec.ts --project=desktop` rodou fora do sandbox: 660 passaram, 0 falharam (3,2 min). Não rodaram o projeto `mobile`, `E2E_PG=1`, `e2e-admin` nem `contrast`. Nenhum desses specs exercita A1, M1, M2, M3, M4 ou M12.
- **MCP:** typecheck e testes não rodaram (sem `node_modules`).
- **Reconciliação:** 10 de 30 registros; agregados da pessoa (418, 933, presença, gastos) e placar por UF não reconciliados.
- **Produção:** só `www`; `*.vercel.app` (noindex, robots) verificado só no código. Link-check de ~25 links, não sistemático; rótulos de formulário por inspeção superficial, sem axe nem leitor de tela; contraste só por `tokens.json`.
- **Configuração real:** secrets (`REVALIDATE_*`), env da Vercel e do Railway, SSL do pool e log do pooler não foram vistos. O `.env.example` foi bloqueado pelo sandbox. `pip-audit` do ETL não rodou; `npm audit` não foi reexecutado por mim.
- **Código lido por amostragem:** jobs `camara_diario`, `senado_diario`, `tse_*`, `revisar.py`, `rascunho.py`, `http.py`, `getAssembly`, migrações 0001–0142, server actions além de `account.ts`, imagem Docker em runtime.
- **Médios M7, M9, M10, M16, M19 e os baixos:** reportados e lidos pelos finders; não reconferidos por mim linha a linha.

## 6. Próximos passos (máx. 3)

1. Corrigir A1 e M1 juntos: helper de revalidate em `pauta`/`revisar`/`verificar`, log e alerta quando faltar variável ou vier 3xx, `LIMITE_HORAS = 36`.
2. Corrigir os itens de integridade de exibição antes da eleição: M2 (hora do Senado), M3 (418 × 933), M6 (log do erro engolido) e M4 (canonical).
3. Rodar `npm test` do MCP e o e2e `E2E_PG=1`, repetir o pytest do ETL isolado para confirmar o erro de concorrência, e decidir sobre M5 (E2E_PG no CI); completar a reconciliação dos 20 registros que faltam.

## 7. Decisões do orquestrador

Profundidade padrão (não `profunda`); verificadores só para os dois altos do finder; reconciliação reduzida a 10 por tempo, declarada acima; M1 reclassificado após verificação; nenhuma correção aplicada (escopo de auditoria).

## 8. Correções aplicadas (28/11/2026)

| Achado | Commit | O que mudou | Verificação |
|---|---|---|---|
| A1 e M1 | `ea59690` | `etl/civico_etl/revalidate.py`: helper único chamado por derive.stats, pauta (depois do derive no `all`), revisar e verificar; variável ausente, 3xx e 4xx/5xx viram WARNING; não segue redirecionamento. `LIMITE_HORAS` 24 → 36 na web. | `tests/test_revalidate.py` (7), unit web 422, pytest completo do ETL. Falta: secret `REVALIDATE_URL` apontando para o host final (`www`), que só o dono vê. |
| M2 e M3 | `6c2a4b9` | `fmtDateTimeOuDia`: meia-noite de Brasília mostra só a data na votação; a pessoa explica o recorte de "Como vota?" × painel do mandato. | unit web 423, tsc, eslint. E2E não rodou depois da mudança (Chromium no sandbox). |
| M4 | `11912f8` | `alternates.canonical` nas páginas indexáveis do site novo. | tsc, eslint, unit web. Conferir em produção com `curl`. |
| M12 | `5bf829d` | Migração 0159 (`login.central_envios_origem`); 3 envios por origem e 6 por e-mail por hora, decididos em uma instrução SQL. | unit web 426, prova `e2e-admin/login-banco.mjs` contra Postgres real (9 passos), pytest completo do ETL (1513 passaram). **Aplicar a 0159 em produção ANTES do deploy.** |

Pytest do ETL com banco migrado (rodada limpa): 1506 passaram, 0 falharam, 33 ignorados (regressões que pedem dado real). E2E `v2-d2-aceite` no desktop: 660 de 660, antes das correções M2 a M4; precisa repetir depois.

PRs abertas em 28/11/2026, todas com os checks do CI verdes (inclui `web-e2e`): #90 (A1, M1), #91 (M2, M3), #92 (M4), #93 (M12, risco alto). As quatro foram mescladas pelo dono em 28/11/2026 (nenhuma por este agente). Estado real em produção: seção 9.


## 9. Publicação em produção e incidentes (28/11/2026)

Registro do que aconteceu depois que as correções foram mescladas. Fatos verificados na Vercel (deploys e logs de runtime), no Supabase (consultas só de leitura) e na saída que o dono colou do terminal dele.

### 9.1 O que está no ar agora

| Parte | Estado |
|---|---|
| www.segueovoto.com.br (projeto `replica`) | 4 deploys de produção, todos READY, o último com a #92. A1, M1, M2, M3 e M4 no ar. `rel="canonical"` conferido por `curl` em `/`, `/pessoas`, `/votacoes` e `/votacao/<id>`. |
| admin.segueovoto.com.br (projeto `segueovoto-admin`) | **Deploy de 20/11** (`dpl_AbDP8…`, o da autenticação por passkey). O M12 e o autenticador por app (TOTP) do código novo foram revertidos a pedido do dono. |
| Banco do site (Supabase `bigdata`) | Recebeu por engano as migrações 0150 a 0159 (ver 9.3). Aditivas e sem uso lá. |
| Banco da central (Railway `civico_ensaio`) | Tem a 0159. Os grants de `login.central_fatores` foram reaplicados à mão (9.4). |

### 9.2 Sequência dos fatos

1. Mescladas #90, #91, #93 e #92. O `etl/deploy/prod-migrate.sh` foi rodado sem que o banco de destino fosse confirmado antes (a pergunta de destino é minha: eu devia ter pedido essa confirmação antes de sugerir o comando).
2. A central NÃO é republicada pelo merge: o projeto `segueovoto-admin` não está ligado ao Git (deploys por CLI, `meta` vazio, último de ~20/11).
3. Três deploys da central saíram em **404 da plataforma** (`x-vercel-error: NOT_FOUND`, prontos em 5 a 7 s): foram feitos da raiz do repositório, sem o `vercel.json` da central. O projeto tem `framework: null` e nenhum comando de build; o build certo é `next build && node scripts/manifestos-rotas-central.mjs` (o Next 15.5 não emite o manifesto de cliente dos route handlers do build `.admin.*`; o builder da Vercel exige). Esse procedimento só existia em branches (`central-vercel.sh`, `manifestos-rotas-central.mjs`), não na `main`.
4. Depois de um `vercel rollback`, a Vercel desliga a promoção automática de domínio; um `vercel promote` religou. Resultado: um deploy novo passou a ir sozinho para o domínio ao terminar, antes de qualquer teste.
5. Com o build certo, o login por e-mail passou a funcionar no código do M12 (o código chegou e a tela avançou), e o cadastro do autenticador falhou com `42501`.
6. O dono pediu para voltar à autenticação antiga (passkey): `dpl_AbDP8…` promovido de volta.

### 9.3 Banco errado (erro de procedimento, sem dano ao www)

- O `prod-migrate.sh` pede a URI de escrita e lista as pendentes. Foi rodado com a URI do Supabase do site, e aplicou as 0150 a 0159 nele. O segundo passe listou **nenhuma pendente**, o sinal de que o banco já tinha tudo.
- Sinais de que o Supabase `bigdata` não é o banco da central: `admin_central` tem `rolcanlogin = false` lá; as três tabelas `login.central_*` têm `n_tup_ins = 0`; os usuários são os do site (`web_reader`, `supabase_admin`, `pgbouncer`).
- A central usa o Railway `civico_ensaio` (lido do arquivo local de credenciais, só host e banco). A 0159 chegou a esse banco por um caminho que este registro não captura; o diagnóstico o mostrou com a tabela presente.
- Pendência: decidir se as 0150 a 0159 saem do Supabase do site (aditivas; o runbook previa essas migrações no banco que fica após o corte). Nada foi apagado.

### 9.4 Causas do login quebrado, em ordem

| Sintoma | Causa verificada | Correção |
|---|---|---|
| "Não encontrado" depois do código | `SQLSTATE 53300` na conferência de identidade (`[admin] identidade: 53300`): banco sem conexão livre; a central responde 404 de propósito. Janela 16:31 a 16:50 UTC, no deploy de 20/11. | Pool do `admin_central` de 3 para 2 e `idle_timeout` de 20 para 5 s (commit `576b82d`, PR #94). Efeito modesto: o teto do Supabase é 60. |
| `sendCode: f` no M12 | `f` é o nome do `PostgresError` minificado. Erro de banco, sem relação com conexão. | Log com o SQLSTATE (commit `2524023`). |
| "Não foi possível preparar o cadastro" (`enroll: code 42501`) | No `civico_ensaio`, `admin_central` tinha só `SELECT` em `login.central_fatores` (sem `INSERT` e `UPDATE`). O grant da 0157 não estava no banco. | `web/scripts/central-grants.sh` reaplica os grants da 0157 e da 0159 (idempotente, sem `delete`). Rodado pelo dono; o diagnóstico depois dele passou (`OK: o insert de um fator novo passa`). |

Lacuna que fica: **o cadastro de TOTP e o login completo com o M12 nunca foram vistos funcionando em produção**; o dono reverteu para a passkey antes de testar de novo depois do ajuste de grants. O M12 só está provado em teste (unitário e contra Postgres local), não na central real.

### 9.5 Erros deste agente, para registro

- Apostei duas vezes na causa errada: primeiro "0159 ausente no banco da central" (a tabela existia), depois "banco sem conexão" para o `sendCode: f` (o `53300` só aparecia no deploy antigo). Cada hipótese tinha evidência parcial e foi dita com mais confiança do que merecia.
- Pedi `vercel deploy` da raiz e depois de `web/` sem conhecer o procedimento real de publicação da central; custou três deploys quebrados e um período em que o alias apontou para um deploy sem rotas.
- O teste do `central-deploy.sh` (por `vercel curl`) deu falso negativo e abortou com o deploy já no domínio; corrigido no commit `41afd8c`.
- Passei um comando com o marcador `NOME_URL`, que o dono rodou literalmente: a área de transferência ficou sem a URI, e o migrador ainda assim continuou até a pergunta de aplicar.

### 9.6 Entregas e pendências

Entregas por PR (estado conferido pela API pública do GitHub e pelo `origin/main` em 29/11/2026; checks todos verdes onde indicado):

| PR | Conteúdo | CI | Estado |
|---|---|---|---|
| #94 | Pool do `admin_central` de 3 para 2 conexões, `idle_timeout` 5 s (`576b82d`) | verde | mesclada em 29/11/2026 (`08540b7`) |
| #96 | Scripts da central: `central-deploy.sh`, `central-m12.sh`, `central-diagnostico.sh`, `central-grants.sh`, `manifestos-rotas-central.mjs` e runbook (`958f6ed`) | verde (6/6) | mesclada em 29/11/2026 (`bb4d666`) |
| #97 | Log de erro da entrada com o SQLSTATE (`2524023`) | verde | mesclada em 29/11/2026 (`5888f88`) |
| #98 | `entregar-fatia.sh` espera os checks aparecerem; sem checks no prazo sai com 8 (indeterminado) em vez de 7 (`70cd4fa`) | verde (6/6) | mesclada pelo dono em 29/11/2026 |
| #99 | Relatório da auditoria e evidências (`ea701ad`) | verde (6/6) | mesclada em 29/11/2026 (`968d431`) |
| #100 | Passkey (D337) integrada ao `main` com o M12; migração da passkey renumerada para `0161` (D360) | verde (6/6) | mesclada em 29/11/2026 (`631d3ec`) |

Motivo da #98: o lote de #96/#97 reportou "CI vermelho" para a #96 porque olhou os checks antes de o GitHub registrá-los (`no checks reported`); a #96 fechou 6/6 verde. Nenhuma das PRs publica a central, que não está ligada ao Git.

Os branches `claude/handoff-segueovoto-pool-7b5892` (10 commits, arquivo da sessão) e `claude/entregar-espera-checks-pr` seguem no remoto; o `claude/entregar-espera-checks`, criado por engano, foi apagado.

### 9.7 Decisões do dono e publicação da central com passkey (29/11/2026)

**Decisões.** (1) Segundo fator da central: **passkey**, não TOTP. (2) Sair do **Supabase** e consolidar no Railway ("não faz sentido pagar os dois"); isso retoma a D332 (17/11), cujo corte (P3, `replica/runbook-railway.md` §7) nunca foi executado.

**Achado.** A passkey (D337, `22dee8e`) nunca tinha entrado no `main`: vivia só nos branches `claude/f4-central-ensaio-46fbc4` e `ensaio/d338-passkey`. O deploy de 20/11 saiu desses branches; o `main` só tinha TOTP. Um deploy da central a partir do `main` teria derrubado a passkey. A migração da passkey também usava o número 0159, o mesmo da M12.

**Entrega (PR #100, D360).** D337 integrada ao `main` com o M12 preservado; migração da passkey renumerada para `0161`; revisão independente (Opus) sem bloqueante de código e com achados de processo corrigidos: etapa `revogar` (cookies de nível 2 do build de TOTP deixam de valer), `MIGRATE_PULAR=0161` para a migração não vazar ao Supabase do site, `central-m12.sh` que pergunta se a passkey entrou e volta sozinho, `central-grants.sh` convergindo para a 0161. Provas: `tsc` limpo, 426 testes unitários, `pytest` de grants 34, e2e `login-banco` 10 passos, CI 6/6.

**Publicação (feita pelo dono, 29/11, no `civico_ensaio`).** Ordem do `replica/runbook-central.md` §0:
1. `central-diagnostico.sh` (antigo, pois o checkout local estava defasado; atualizado com `git pull --ff-only`). O banco já tinha as tabelas da passkey, da 0159 e a janela de cadastro.
2. `central-ensaio.sh renumerar`: `0159_login_passkey.sql` passou a `0161_login_passkey.sql`; checksum registrado e do arquivo idênticos (`ebb66add…`). Só `schema_migrations` mudou.
3. `central-grants.sh`: `central_fatores` deixou de ter `INSERT,UPDATE` para o `admin_central` (só leitura); passkeys, desafios, sessões e origem (M12) como previsto.
4. `central-ensaio.sh verificar`: 12 migrações (as 11 esperadas mais a 0160, de outra frente), 20 tabelas, 0 objetos com dono errado, `admin_central` sem superusuário nem membro de outro role.
5. `central-m12.sh`: deploy `dpl_6kPPvS58tMuYZYWbLzSWVFKqnANL`, alias `admin.segueovoto.com.br`, `/admin/entrar` 200. O script não precisou voltar.
6. Passkey em produção: `ultimo_uso` do admin passou de 28/11 16:59 para 29/11 01:50 UTC.
7. `central-ensaio.sh revogar` (01:54 UTC, depois de uma primeira tentativa em que o prompt ficou sem confirmação e nada mudou): sessões de nível 2 antigas derrubadas. `reabrir` não foi rodado: o admin já tinha passkey.

**Incidente depois do `revogar`: o e-mail do código não chegou.** O log do deploy mostrou `53300` em `POST /admin/api/entrar/codigo` (e na checagem de identidade) a partir de 01:52, antes do `revogar`, em pico de requisições simultâneas do painel (`/admin/fila`, `/admin/registros`, `/admin/api/estado`). Quando consultei o banco, o `admin_central` tinha 3 conexões (1 ativa, 2 ociosas há 6 min), abaixo do limite de 5 do role: o pico já tinha passado. As 2 ociosas foram encerradas (`pg_terminate_backend` do próprio role), o código chegou e a passkey entrou. **Causa não confirmada:** limite do role (5) ou do cluster compartilhado do Railway; o log não distingue os dois.

Pendências, na ordem em que eu as faria:
1. ~~Autenticação da central~~ decidido e publicado em 29/11: passkey com o M12 no ar (§9.7). **Aberto:** evitar a volta do `53300` (código: pool de 1 conexão por instância e menos requisições paralelas no painel; banco: `idle_session_timeout` curto para o `admin_central`, que exige superusuário do Railway e é do dono) e medir `max_connections` do cluster.
2. ~~Mesclar #96 e #97~~ feito em 29/11: scripts, runbook e log do SQLSTATE estão no `main`. Resta decidir a #95 (parece duplicar a #96: fechar ou revisar) e as #63 e #64, que não são desta auditoria. Nunca publicar a central sem o `vercel.json` dela.
3. Transformar os grants de `central-grants.sh` em verificação do `prod-migrate.sh` ou em migração, para que o drift entre bancos não volte.
4. As 0150 a 0159 aplicadas por engano no Supabase do site: a saída do Supabase (decisão de 29/11) as resolve; o ensaio do corte ao Railway (`runbook-railway.md` §7; no-go registrado: memória do Postgres do Railway no teto, D-A11; sem pooler gerenciado; `pg_dump` lógico não agendado) é a próxima frente.
5. Rodar `npm test` do MCP e o e2e com `E2E_PG=1`, ainda sem execução.
6. Limpar o worktree temporário `/private/tmp/deploy-central` (contém um `.env.local` com token OIDC) e parar o Postgres de teste da porta 54329.
