# Runbook: sair do Supabase para o Postgres central do Railway (corte do Segue o Voto)

Estado: **não executado** (atualizado em 29/11/2026). P1 (código, scripts e testes locais) entregue na D332; o ensaio (P2) e o corte (P3) são do dono. Hoje site, ETL e login do site seguem no Supabase; só a central admin usa o Railway (database `civico_ensaio`, migrações 0150..0161). Os scripts novos só foram exercitados em databases do Postgres local; nada aqui foi rodado contra Railway ou Vercel pelo agente. A medição de memória, disco e tamanho de 29/11 está no §4b; o checklist do corte está no §7; o ensaio roda com um comando só (§2, `db/railway/ensaio-p2.sh`, D361).

Premissas declaradas (corrija se alguma estiver errada):
- Destino: database próprio do Segue o Voto no Postgres 18 central do Railway, que também serve `mydata` e `casacheia`. O database do corte se chama `civico`; o do ensaio, `civico_p2` (`ensaio-p2.sh`; **não** `civico_ensaio`, que desde 28/11 é o banco em uso da central, ver §2). Nenhum script grava o nome `civico` fixo: tudo vale para o database de `--db`.
- Origem: Supabase `bigdata` (Postgres 17, ~4,2 GB medidos em 10/11). Só leitura durante a cópia.
- Cliente: `pg_dump` e `pg_restore` 17 ou mais novos (o script recusa cliente mais velho que o servidor de origem). `brew install postgresql@17`.

## 0. O que existe agora
| Arquivo | Para quê |
|---|---|
| `db/migrations/0143_login_pg.sql` | schema `login`: `codes` (códigos de acesso) e `sessoes_validas_desde` (revogação de sessão). Só aditiva, inofensiva no Supabase |
| `web/src/lib/auth/pg.ts` (+ `pg-core.ts`, `pg-store.ts`) | provedor `AUTH_PROVIDER=pg` |
| `db/railway/bootstrap.sql` | prepara o database de destino (roles, config, extensões, stub de `auth`, grants). Idempotente, uma transação, com guarda contra colisão |
| `db/railway/railway-copy.sh` | dump, preparação, restore como `civico_etl`, ANALYZE, com o tempo de cada etapa |
| `db/railway/ensaio-p2.sh` | o ensaio inteiro em UM comando (D361): pré-checagens na origem, foto das outras apps, `railway-copy.sh --refazer` em `civico_p2`, `ensaio-validar.sh`, registro do §2 para colar de volta; `limpar` apaga o database de ensaio |
| `db/railway/ensaio-validar.sh` | validação do ensaio (PASS/FAIL), usada pelo `ensaio-p2.sh` |
| `db/railway/railway-verify.sql` | contagens exatas e objetos, para `diff` entre origem e destino; seção `ambiente` só no destino |
| `etl/civico_etl/schedule.py` | a trava contra pooler agora também detecta mudança de `pg_backend_pid()` entre transações |

O provedor `supabase` continua intacto: a volta do corte é trocar `AUTH_PROVIDER`.

## 1. Ações do dono antes do ensaio
`bash db/railway/configurar-dono.sh --db civico_ensaio` faz os itens 1, 2 e 4 abaixo de forma guiada (senhas dos roles geradas e guardadas em `~/.config/segueovoto/railway-roles.env`, 0600; precisa do database já com o bootstrap, ou seja, depois do primeiro `railway-copy.sh`; os roles são do cluster, então valem para qualquer database do Segue o Voto). Não foi executado no P1.

1. **Roles com login e senha**, no Railway, fora de qualquer arquivo versionado. Depois do bootstrap os roles nascem `nologin`:
   ```sql
   alter role web_reader  login password '<gerada>';
   alter role web_writer  login password '<gerada>';
   alter role civico_etl  login password '<gerada>';
   alter role admin_central login password '<gerada>';  -- só quando a Central admin for ligada
   ```
   Se houver pooler (ver §4), o role dele entra por `--pooler-role <role>` no `railway-copy.sh` (CONNECT no database; nada mais).
2. **Resend**: domínio do remetente verificado; chave com permissão só de envio. Vercel (Production): `RESEND_API_KEY`, `AUTH_EMAIL_FROM`. `AUTH_PROVIDER_ALVO=pg bash etl/deploy/config-producao.sh` guia isso (e pula os estágios do Supabase Auth). `SESSION_SECRET` já tem 64 hex (mínimo do `pg` é 32).
3. **Turnstile continua em `account.ts`** (ver §8, ponto 1).
   - A central de administração (`admin.segueovoto.com.br`, projeto Vercel próprio) não depende do Supabase nem deste corte para autenticar: tem login próprio em Postgres (D335, migração `0157`). Ela só é publicada depois do corte, com `ADMIN_DATABASE_URL` apontando para o `civico` do Railway; a `0150` a `0157` entram no Railway depois do corte, por `prod-migrate.sh`.
4. **`0143` no Supabase antes do corte** (`MIGRATE_ATE=0144 bash etl/deploy/prod-migrate.sh`, que aplica a 0142, a 0143 e a 0144: sem o `MIGRATE_ATE`, o script aplicaria também a 0150 a 0158, que são do Railway depois do corte; ver `replica/runbook-migracoes-producao.md`). A 0144 é obrigatória antes de trocar para `AUTH_PROVIDER=pg`: o provedor lê `login.codes.nonce_hash`. Sem ela o script cria o schema `login` no destino a partir do arquivo, mas `schema_migrations` do dump diria "pendente" e o `diff` do `verify` mostraria o `login.*` só no destino.
5. Cliente `railway` logado e ligado ao projeto (`railway login && railway link`). O script lê a URI com `railway variables --service "${RAILWAY_PG_SERVICE:-Postgres}" --kv` (`DATABASE_PUBLIC_URL`, senão `DATABASE_URL`), sem imprimir. A URI é de superusuário do cluster: o bootstrap precisa disso (cria extensões, troca o dono do database).

## 2. Ensaio (P2), repetível quantas vezes for preciso

**Um comando (D361, 29/11/2026).** Do terminal do Mac, na raiz do repositório, com `railway login && railway link` feitos e `brew install postgresql@17`:
```bash
bash db/railway/ensaio-p2.sh
```
Ele pergunta a URI de leitura do Supabase (oculta), mostra só `host:porta/banco`, confere na origem (e-mail duplicado por caixa = 0; 0142, 0143 e 0144 aplicadas), tira a foto das outras apps do cluster, roda `railway-copy.sh --db civico_p2 --refazer` (pede o nome do database digitado), roda `ensaio-validar.sh validar` com os critérios abaixo e grava o **registro** (tabela "Medido" já preenchida, janela UTC da cópia, PASS/FAIL) em `~/.config/segueovoto/ensaio-p2-AAAA-MM-DD-HHMM-registro.md`, que você cola de volta no chat. Log sem segredo na mesma pasta. Quando aprovado e registrado: `bash db/railway/ensaio-p2.sh limpar --db civico_p2` (apaga só o database de ensaio, com confirmação digitada).

**Por que `civico_p2` e não `civico_ensaio`.** Desde a publicação da central (28/11/2026) o database `civico_ensaio` é o banco em uso da central admin (migrações 0150..0161, `admin_central`, passkey cadastrada). O `--refazer` apaga o database inteiro: derrubaria a central e perderia o cadastro da passkey. O script recusa `civico_ensaio` enquanto ele tiver `login.central_passkeys` (a 0161, que o Supabase não tem; assim a cópia do Supabase em `civico_p2` não dispara a guarda e o ensaio se repete), e recusa `civico` (é do corte). A mesma guarda está no `--refazer` do `railway-copy.sh` e no `ensaio-validar.sh` (o padrão deste agora é `civico_p2`); `ENSAIO_APAGA_CENTRAL=sim` passa por cima, só com a central fora do ar de propósito.

**Antes de rodar:** o Postgres do Railway é compartilhado e hoje está com limite de 2 GB (§4b). A cópia grava ~5 GB e reconstrói índices; a memória ficou em 2 GB por decisão do dono (§4b); os critérios de parada do §4c valem durante o ensaio (o script amostra o postmaster e avalia restore e tempo total), e **pause os escritores (§3) durante o ensaio**: a madrugada é a janela do ETL, e um escritor na origem dá FALSO FAIL no diff (e o `railway-copy.sh` recusa se vir conexão). Rode fora do horário do `run-due`. Pré-requisito do §1 que o ensaio exige: roles com senha (`configurar-dono.sh --etapa roles`; o validar troca o caminho da URI guardada para o database do ensaio; sem as três URIs a seção 4 do validar é pulada e o registro sai "INCOMPLETO").

Por baixo, o que o script chama (use direto só para depurar):
```bash
# origem: URI de leitura do Supabase, pedida oculta (ou ORIGEM_URL no ambiente do shell, nunca em arquivo)
bash db/railway/railway-copy.sh --db civico_p2 --refazer 2>&1 | tee ensaio-$(date +%F-%H%M).log
```
`--refazer` apaga **só** o database indicado (confirmação digitada; só se estiver marcado `segueovoto`), recria, roda o `bootstrap.sql`, copia `auth.users`, restaura e roda ANALYZE. O script recusa se houver conexão de escritor conhecido na origem (roles `web_writer`, `web_reader`, `admin_central`, `civico_etl`, `application_name` com "civico", ou qualquer sessão com trava consultiva: a agenda do ETL segura uma) e lista as conexões. Sem `--refazer` ele reaproveita o database, mas apaga `public` e `login` antes (confirmação digitada).

Conferência (origem e destino com a mesma saída):
```bash
psql "$ORIGEM"  -X -At -f db/railway/railway-verify.sql > origem.txt
psql "$DESTINO" -X -At -f db/railway/railway-verify.sql > destino.txt
diff origem.txt destino.txt && echo IDÊNTICO
psql "$DESTINO" -X -At -v ambiente=on -f db/railway/railway-verify.sql   # config por database, datacl, dono
```
**Atalho:** `bash db/railway/ensaio-validar.sh snapshot antes.txt` **antes** da cópia e, depois dela, `bash db/railway/ensaio-validar.sh validar --db civico_p2 --antes antes.txt` roda tudo abaixo (outras apps intactas, diff origem×destino, ambiente, testes por role com o timeout de 3 s de verdade, tamanho, conexões e tempo de consulta fria) e sai com 1 se algo falhar. O login ponta a ponta e o preview da Vercel continuam manuais.

Pré-checagem na origem, antes da primeira cópia (§8, ponto e): o stub `auth.users` do destino tem `email unique` e quebra no `COPY` com e-mail repetido por caixa.
```sql
-- esperado 0; se não for, liste e resolva na origem antes de copiar:
select count(*) - count(distinct lower(email)) as duplicados from auth.users where email is not null;
select lower(email), array_agg(id) from auth.users where email is not null group by 1 having count(*) > 1;
```

Critérios de aceite do ensaio (todos):
- `diff` vazio, ou toda linha diferente explicada por escrito (ver §5);
- `ambiente`: `public_pode_conectar false`, `datacl` sem `=...` de PUBLIC, `search_path`, `statement_timeout` 3 s (`web_reader`) e 8 s (`web_writer`) e `idle_in_transaction_session_timeout` presentes, `dono_do_database civico_etl`, `objetos_de_public_com_outro_dono 0`;
- cópia de outra app intacta: comparar `pg_roles`, `pg_auth_members` e `pg_db_role_setting` dos roles que não são do Segue o Voto antes e depois (o bootstrap só toca nos seus roles);
- login ponta a ponta contra o destino (e-mail real, código, cookie, sair, apagar a conta de teste);
- site de preview da Vercel apontando para o destino (`DATABASE_URL` do Preview): páginas principais sem timeout de 3 s (ver §4, aquecimento).

### O que medir no ensaio (preencher as colunas)
| Item | Como | Medido |
|---|---|---|
| Tempo por etapa e total | a tabela que o script imprime no fim (entra no registro) | **pendente do ensaio** |
| Tamanho do dump | linha do dump no log (entra no registro). Referência: o dump lógico diário do Mac (`backup-launchd.sh`, `-Fc`) tem ~352 MB com 152 tabelas, 262 s (29/11) | **pendente do ensaio** |
| Conexões do site | durante carga (navegar 5 min, ou um teste de carga curto): `select usename, count(*) from pg_stat_activity where datname = current_database() group by 1`. Referência na origem (29/11): 12 conexões de `max_connections` 60, 6 delas `web_reader` via Supavisor ociosas; o pico histórico não sai por SQL | **pendente do ensaio** |
| Crescimento de disco de um `run-due` completo | `select pg_database_size(current_database())` antes e depois de `civico-etl run-due` contra o `civico_p2`; some o WAL (volume do Railway) | **pendente do ensaio** |
| Folga de disco do volume | MCP do Railway (`DISK_USAGE_GB`) ou painel. 29/11: 12,91 de 50 GB; +4,5 GB por cópia do banco | 12,91 de 50 GB (29/11) |
| Memória do serviço durante a cópia | o agente lê `MEMORY_USAGE_GB` e `MEMORY_LIMIT_GB` na janela UTC do registro | **pendente do ensaio** |
| Tamanho de cada database do cluster | `ensaio-p2.sh` imprime (precisa da URI de superusuário). Sem ela, como `civico_etl`: `select datname, pg_size_pretty(pg_database_size(datname)) from pg_database where datallowconn order by pg_database_size(datname) desc` | **pendente do ensaio** |

### Resultado do 1º ensaio real (29/11/2026, `civico_p2`, janela 17:40 a 18:31 UTC)
Registro: `~/.config/segueovoto/ensaio-p2-2026-11-29-1438-registro.md`. Veredito automático **REPROVADO por um único FAIL, que era do verificador e não da cópia**: todo o resto do diff (contagens exatas de 107+5 tabelas, índices, policies, RLS, grants, funções, views, sequences, triggers) ficou idêntico, e o `constraints` diferiu (482 na origem, 1268 no destino) porque o PG 18 grava NOT NULL em `pg_constraint` (`contype 'n'`) e o PG 17 não. Corrigido no `railway-verify.sql` (filtra `contype <> 'n'`); para reavaliar sem refazer a cópia: `bash db/railway/ensaio-validar.sh validar --db civico_p2` (pede a URI do Supabase; sem `--antes`, a seção das outras apps é pulada).
| Medido | Valor |
|---|---|
| Dump (`-Fc`) | 352 MB, 151 s |
| Restore (single-transaction, como `civico_etl`) | 680 s (11 min); teto do corte = 1,5× = 1020 s |
| ANALYZE | 146 s |
| Etapa "destino" (create + bootstrap) | 2078 s, **mas inclui a confirmação digitada**: é tempo humano, não do banco (agora fica fora do limite total) |
| Tempo útil total (sem a etapa destino) | ~1009 s (17 min) |
| Tamanho no destino | 2.877 MB (a origem mede 4,3 a 4,5 GB: o destino não tem o inchaço da origem; contagens iguais) |
| Disco do volume | 12,91 → 16,19 GB (+3,28 GB entre o início e o fim da cópia) |
| Conexões | pico no cluster 5, ativas 2; `max_connections` do Railway = **50** (o Supabase tem 60) |
| Reinício do Postgres | nenhum (190 amostras, 1 postmaster; nenhum `signal`/`FATAL`/OOM nos logs da janela) |
| Memória | encostada no limite: máximo 2,00 GB, média 1,73 GB na última hora, 1,99 GB 7 min depois do fim da cópia. **Alerta E3 (cache ou processo, a métrica não separa), sem E1, E2 nem E4: não é parada pelo §4c** |
| CPU | máximo 0,75 vCPU |
| Consulta fria | `count(*)` em `people` 1,9 s e em `votes` 1,95 s: abaixo do limite de 3 s do reader, mas sem muita folga (são varreduras completas, não as consultas do site) |
| Testes por role | todos PASS (seção 4 do validar rodou) |
Pendente do ensaio: login ponta a ponta, preview da Vercel no `civico_p2` (aquecimento do §4), conexões sob carga, crescimento de um `run-due`.

Regra para a janela do corte: reservar 2× o total medido, e abortar (voltar, ver §7) se o restore passar de 1,5× o medido.

## 3. Escritores a pausar e reativar
Pausar **antes** de rodar a cópia do corte; reativar **depois** de trocar as URLs (e, na volta, depois de reverter as URLs).

| Escritor | Pausar | Reativar |
|---|---|---|
| `etl.yml` | `gh workflow disable etl.yml` | `gh workflow enable etl.yml` |
| `etl-pauta.yml` (cron de 30 em 30 min, seg-sex 08:00-22:30 BRT) | `gh workflow disable etl-pauta.yml` | `gh workflow enable etl-pauta.yml` |
| `etl-rascunho.yml` | `gh workflow disable etl-rascunho.yml` | `gh workflow enable etl-rascunho.yml` |
| `vigia.yml` (não escreve, mas alarmaria com o banco em trânsito) | `gh workflow disable vigia.yml` | `gh workflow enable vigia.yml` |
| Variável `ETL_SCHEDULE_ENABLED` (cinto e suspensório) | `gh variable set ETL_SCHEDULE_ENABLED --body false` | `gh variable set ETL_SCHEDULE_ENABLED --body true` |
| **Site em modo manutenção**: `MAINTENANCE=1` em Production na Vercel e redeploy (`web/src/lib/manutencao.ts`). As server actions que gravam dado copiado (`web/src/lib/account.ts`: código, login, acompanhar, resumo, apagar conta, sugestão) recusam com aviso, e o topo do site mostra o aviso nos dois desenhos; a leitura continua no ar. "Sair" continua funcionando: só grava sessão, que não é copiada. Sem isso, um cadastro ou login durante a cópia grava `auth.users`/`profiles` depois do dump e se perde | `MAINTENANCE=1` + redeploy | apagar `MAINTENANCE` + redeploy, ao fim do passo 5 do §7 |
| Cron da Vercel `/api/cron/vigia` (`45 0 * * *` = 21:45 BRT) | não há botão: fazer o corte **fora** desse horário (janela seg-sex 23:00-08:00 BRT, ver `runbook-pg-repack.md`) e conferir no painel da Vercel que não há execução em curso. Se cair dentro, ele lê `DATABASE_URL`, não escreve | nada |
| launchd `org.civico.etl.sapl-prod` (Mac, minuto 47 de hora em hora) | `launchctl bootout "gui/$(id -u)/org.civico.etl.sapl-prod"` | `launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/org.civico.etl.sapl-prod.plist"` (ou `bash etl/deploy/launchd-sapl-prod.sh install` depois de trocar a URI do Keychain) |

Conferir: `gh run list --limit 5` sem execução em andamento; `launchctl list | grep civico` sem o `sapl-prod`. A trava do `railway-copy.sh` é a segunda barreira: ela olha as conexões na origem e para.

## 4. Conexões do site: pooler ou pool pequeno
Na Vercel cada função abre as suas conexões; sem pooler, o limite de conexões do Postgres central (dividido com as outras apps) é o teto. Duas saídas:
- **Pooler (PgBouncer) em modo transação para o site**: serve a `web_reader`/`web_writer` (o site usa `prepare: false`, compatível). O ETL **não** passa por ele (trava de sessão); o `schedule.py` agora recusa quando o `pg_backend_pid()` muda entre transações. O role do pooler entra com `--pooler-role`.
- **Sem pooler**: `PG_POOL_MAX` e `PG_WRITE_POOL_MAX` em 1 ou 2 por função (`PG_POOL_MAX=2 PG_WRITE_POOL_MAX=1 bash etl/deploy/vercel-env-fix.sh` grava em Production). Meça no ensaio o pico de `count(*)` em `pg_stat_activity` e multiplique pelo número de instâncias simultâneas da Vercel; compare com `show max_connections` menos o que as outras apps usam. O número vira a decisão.
- **Aquecimento**: depois do restore o cache está frio e `statement_timeout = 3s` em `web_reader` derruba consulta lenta. Antes de anunciar: abrir 2 vezes as páginas principais (home, lista de pessoas, uma página de pessoa, estados) e conferir ausência de erro 500; consultas que estourarem 3 s a frio são achado do ensaio.

## 4b. Memória, disco e tamanho: medição de 29/11/2026 (só leitura) e as duas opções
**Railway, serviço `Postgres` (projeto `mydata`; imagem `postgres-ssl:18`, 1 réplica, limite de memória configurado em 2.000.000.000 bytes, CPU 24, volume de 50 GB), últimos 7 dias, 169 amostras horárias:**
| Métrica | Medido |
|---|---|
| Memória usada | média 1,48 GB; mínimo 0,65; máximo 1,98; agora 1,50 (limite 2,00) |
| CPU | média 0,0035 vCPU; máximo 0,046 (limite 24) |
| Disco | 12,23 a 12,92 GB; agora 12,91 de 50 GB (+0,7 GB na semana) |
| Reinício ou OOM | nenhum sinal: o único `starting PostgreSQL` dos logs é de 09/11/2026 01:29 UTC; nenhum `killed`, `signal 9` ou `out of memory` desde 01/11. Os `FATAL` do período são `too many connections for role "admin_central"` (teto de 5 do role, não do cluster; é o 53300 da central) e uma senha errada de `postgres` em 25/11 |
Ressalva: a métrica não separa memória de processo (RSS) de cache de página do kernel, que conta no limite do contêiner e é devolvido sob pressão. Encostar em 1,98 GB sem nenhum reinício em 7 dias é compatível com cache, mas não prova.

**Supabase (Postgres 17.11, database `postgres`, apelidado `bigdata`):** 4.332 MB (`pg_database_size`); `public`+`login` 4,52 GB = 2,32 GB de tabela + 2,20 GB de índices, 107 tabelas em `public`; `shared_buffers` 256 MB, `max_connections` 60, 12 conexões agora; cache hit acumulado 94,93% (tabelas) e 99,94% (índices). 15 maiores tabelas (total/índices, linhas): `expenses` 1.041/398 MB, 1,84 M; `candidacy_place_votes` 653/377, 3,11 M; `campaign_finance_entries` 492/261, 788 k; `votes` 356/209, 1,05 M; `person_period_stats` 207/37, 510 k; `proposals` 206/121, 167 k; `attendance` 188/134, 400 k; `candidacies` 172/118, 183 k; `sapl_votos` 128/17, 362 k; `proposal_authors` 100/43, 502 k; `mandates` 98/64; `party_memberships` 85/58; `person_external_ids` 69/38; `tse_titulo_candidatura` 63/25; `asset_declarations` 62/38 (juntas 3,9 GB, 87%). `people`: 71.637. Maiores índices: `expenses_body_id_source_key_key` 259 MB, `candidacy_place_votes_candidacy_id_place_id_key` 236, `campaign_finance_entries_source_key_key` 189, `votes_voting_event_id_person_id_key` 85, `proposals_summary_trgm` 81 (0 varreduras: candidato a remoção, fora desta tarefa), `votes_person_recent` 71 (41,8 M varreduras, o mais quente). O pico de conexões do site não é obtenível por SQL (só o estado de agora); o ensaio mede.

**Cabe em 2 GB?** (Atualização do ensaio de 29/11: depois do restore o banco ocupa 2,88 GB, não 4,5 GB; o Supabase carrega inchaço. Isso é 1,4× o limite, não 2,25×.) O conjunto inteiro (4,5 GB na origem) é 2,25× o limite e não precisa caber: o site lê o núcleo quente (índices `votes_person_recent`, `attendance_person_id_session_id_idx`, `person_period_stats` pkey e tabela, `expenses_person_id_occurred_on_idx` e as tabelas dessas leituras), estimado em 0,5 a 0,8 GB (estimativa por contagem de varreduras, não medida; o ensaio mede pelo cache hit). O `run-due` do ETL passa pelos três índices de upsert (684 MB) mais as tabelas. O `shared_buffers` padrão da imagem é pequeno (o valor real do cluster aparece no cabeçalho do `ensaio-p2.sh`; não consegui lê-lo sem credencial) e o resto é cache de página. Conta: base de hoje (`mydata`, `casacheia`, central) entre 0,65 e 1,5 GB + núcleo quente do site 0,5 a 0,8 GB + backends, restore (`maintenance_work_mem` 64 MB por índice em construção) e ETL = 1,6 a 2,4 GB. **Conclusão: não cabe com folga; funciona só encostado no teto, tolerável se for cache, fatal se for processo (OOM-kill do Postgres compartilhado derruba site, central, `mydata` e `casacheia` juntos).** Disco não é o problema: +4,5 GB por cópia do banco (+WAL transitório) sobre 12,9 de 50 GB.

**Duas opções (preços: doc do Railway, "Railway bills per minute of resource consumption"; US$ 10 por GB de memória por mês e US$ 20 por vCPU por mês, cobrados pelo consumo medido; o limite configurado é teto e não é cobrado. A página de planos não abriu pela ferramenta, então o máximo de memória por serviço do seu plano não foi confirmado):**
| | A. Manter o limite em 2 GB | B. Subir o limite para 4 GB (recomendada) |
|---|---|---|
| Custo (não verificado) | US$ 0 de aumento; hoje média 1,48 GB ≈ US$ 15/mês de memória do serviço | teto não cobrado; paga-se o que usar: média em 2,5 GB ≈ US$ 25/mês (+US$ 10); pior caso teórico 4 GB contínuos = US$ 40/mês (+US$ 25). Realista: +US$ 5 a 10/mês |
| Como | nada | é um `limitOverride` explícito de 2 GB no serviço (confirmado em `get-service-config`): Settings do serviço `Postgres` no Railway, limite de memória 4 GB; reversível na hora |
| Risco (limite do plano não confirmado) | OOM-kill no restore, no `run-due` ou em pico do site, correlacionado entre 4 apps; sem pooler, cada função da Vercel abre conexões próprias; sem margem para medir o ensaio sem arriscar as outras apps | custo sobe se o uso subir (não verificado se a cobrança conta cache); limite maior esconde vazamento; 4 GB pode exceder o máximo do plano (não confirmado) |
| Mitigação | `PG_POOL_MAX` 1 a 2 por função, ETL só na janela noturna, restore fora do horário, alerta de memória a 85% | revisar em 7 dias do corte: média < 2 GB e pico < 2,5 GB, voltar a 3 GB |
**Decisão do dono em 29/11/2026: opção A (manter 2 GB), com critério de parada (§4c).** A recomendação do agente era B, antes do ensaio, e permanece válida como saída: subir o limite é reversível na hora. Registro da recomendação original: **B, antes do ensaio**, para o ensaio medir já com margem e sem arriscar as outras apps. A falha de A é grande e correlacionada; o custo de B é pequeno, limitado e reversível. O `shared_buffers` não se mexe agora (mudá-lo exige reinício do cluster inteiro e afeta `mydata` e `casacheia`): reavaliar com o cache hit medido no ensaio.

## 4c. Critérios de parada (opção A: 2 GB é a opção de maior risco; cada critério é mensurável e tem ação)
Ação padrão ao bater qualquer um: **subir o limite do serviço `Postgres` para 4 GB** (Railway, Settings do serviço, limite de memória; reversível na hora, sem reinício de dados) e repetir a etapa. **Não** reverter o corte por memória: a volta do §7 só vale até 1 h depois do passo 5 (depois há escrita só no Railway). Os limites numéricos abaixo são escolhas do agente, sem medição prévia; ajuste-os com o primeiro ensaio (no corte, o restore usa 1,5× o medido).

**Ensaio (P2):**
| # | Critério | Como medir | Quem | Ao bater |
|---|---|---|---|---|
| E1 | Qualquer reinício do Postgres ou OOM na janela | `ensaio-p2.sh` amostra `pg_postmaster_start_time()` a cada 15 s (sem credencial nova) e o registro diz "reinício: SIM/NÃO"; o agente confere `signal 9` / `out of memory` nos logs do Railway na janela UTC | script + agente | PARADA: subir para 4 GB e refazer o ensaio inteiro |
| E2 | Restore (etapa do `railway-copy.sh`) acima de `PARADA_RESTORE_S` = 2700 s (45 min), ou cópia total acima de `PARADA_TOTAL_S` = 3600 s | o quadro de tempos; o registro compara | script | PARADA: investigar I/O e memória na janela; se a memória estava no teto, subir para 4 GB e refazer |
| E3 | Memória do serviço >= 1,95 GB por >= 15 min seguidos dentro da janela, sendo que a média dos 7 dias antes foi 1,48 GB | o agente lê `MEMORY_USAGE_GB` (`get-service-metrics`) na janela do registro | agente | ALERTA (não é parada por si, porque cache pode ocupar o limite): se vier com E1, E2, consulta fria >= 3 s ou erro de conexão, vira PARADA; senão registrar e seguir |
| E4 | Qualquer FAIL do `ensaio-validar.sh`, ou consulta fria >= 3 s nas páginas principais no aquecimento (§4) | registro e preview da Vercel | script + dono | PARADA do corte até explicar |
| E5 | Conexões: `max_connections` do cluster atingido (`too many clients`) ou pico de conexões do cluster acima de 80% do `max_connections` | amostras do registro e logs | script + agente | reduzir `PG_POOL_MAX`; se persistir, pooler |

**24 h depois do corte (e a janela do passo 9 do §7):**
| # | Critério | Como medir | Ao bater |
|---|---|---|---|
| C1 | Qualquer reinício ou OOM do Postgres do Railway | `bash db/railway/ensaio-p2.sh vigiar --db civico --horas 24` (só leitura, 1 linha por minuto; imprime `!!! REINÍCIO` se o postmaster mudar; o Mac precisa ficar ligado) e `signal 9` nos logs do Railway | subir para 4 GB na hora; 2 reinícios em 24 h com 4 GB já aplicado: parar e decidir a volta (só até 1 h depois do passo 5) ou isolar o Postgres do Segue o Voto |
| C2 | Memória >= 1,95 GB por >= 30 min seguidos | o agente lê `MEMORY_USAGE_GB` às +1 h, +6 h e +24 h; ou o painel do Railway | subir para 4 GB |
| C3 | Erro de timeout de 3 s (`statement_timeout`) em home, lista de pessoas ou página de pessoa em 2 aberturas seguidas, ou `vigia` vermelho | aquecimento do §4 e `vigia.yml` | subir para 4 GB; se persistir, índice/consulta, não memória |
| C4 | `civico-etl run-due` falha por conexão ou memória, ou `mydata`/`casacheia` com erro de conexão | `gh run list`, log do launchd, logs do Railway dessas apps | pausar o ETL, subir para 4 GB, reativar |
| C5 | Disco do volume >= 70% (35 GB) | `DISK_USAGE_GB` | alerta do Railway em 70% e 85%; pedir mais volume |
O comando do dono durante o ensaio é o próprio `ensaio-p2.sh` (a amostra roda dentro dele). Memória em tempo real, sem credencial nova: painel do Railway, serviço `Postgres`, aba Metrics; o agente lê as mesmas séries pela MCP.

## 5. A 94ª tabela (93 de 94 idênticas no ensaio de 17/11)
Pendente de explicação **antes** do corte. Não sei qual era: o ensaio externo não guardou o nome. Como achar com o que existe agora: `diff origem.txt destino.txt` aponta a linha `public.<tabela> <contagem>`. Hipóteses em ordem de probabilidade, todas escritas por processo vivo durante ou depois do dump:
1. ~~`page_views`~~ descartada em 19/11/2026: a tabela existe desde a `0001`, mas nenhum código do site, do MCP ou do ETL grava nela. Para achar a tabela de verdade, rode na origem, duas vezes com 10 min de intervalo, `select relname, n_tup_ins + n_tup_upd + n_tup_del as escritas from pg_stat_user_tables where schemaname = 'public' order by 2 desc limit 15;`: a que mudou entre as duas leituras tem escritor vivo;
2. `etl_schedule_attempts`, `ingest_runs` ou `dataset_stamps` (agenda do ETL ou o launchd do SAPL rodaram entre o dump e a contagem);
3. `suggestions` ou `digest_deliveries` (formulário público e digest).
Regra: contagem diferente em tabela que **nenhum escritor toca** é falha da cópia e bloqueia o corte; em tabela de escritor, só vale com a janela de escritores pausados provada (`railway-copy.sh` recusa se houver conexão) e o `diff` vazio no ensaio feito sob essa condição. Se a diferença for de **estrutura** (contagem igual, `indices`/`policies` com outro hash), compare as definições: PG 17 e PG 18 podem deparsear diferente; confirme que é só formatação.

## 6. Backup e disco (o backup do Railway é do volume inteiro)
Restaurar o backup do volume voltaria também `mydata` e `casacheia`. Por isso o seguro do Segue o Voto é **lógico, por database**:
```bash
pg_dump "$DESTINO_CIVICO" -Fc --no-owner -f civico-$(date +%F-%H%M).dump   # antes do corte, e todo dia depois
pg_restore --list civico-*.dump | head                                      # conferir que abre
```
- Antes do corte: um dump do `civico` de destino (ele tem de estar vazio ou ser o ensaio promovido) **e** a origem continua intacta no Supabase (não apagar por pelo menos 14 dias; Supabase Pro tem PITR).
- Diário depois do corte: agendar fora do Railway (Mac via launchd ou GitHub Actions com a URI em secret), guardar 7 dias em disco local e 1 por semana fora da máquina. Agendamento pronto: `bash db/railway/backup-launchd.sh install` (URI do `civico_etl` no Keychain, agente `org.civico.backup.railway` às 03:20, dumps em `~/Backups/segueovoto`, confere cada dump com `pg_restore --list`, rotação de 7 diários + 4 domingos, alerta pelo webhook do ETL; `status` e `run-now` para acompanhar). **Instalado e rodando** (verificado em 29/11/2026: agente `org.civico.backup.railway` presente, um dump por dia às 03:20 até 29/11, ~352 MB, 152 tabelas, ~262 s, rotação ativa). Qual banco ele dumpa é a URI do Keychain (`civico-backup`), que o agente não lê: depois do corte, trocar para a URI do `civico_etl` do `civico` com `bash db/railway/backup-launchd.sh install` e conferir o próximo dump. Cópia semanal fora da máquina continua manual.
- Alerta de disco: alerta do Railway no volume em 70% e 85%. Medir no ensaio quanto um `run-due` completo cresce o banco e o WAL (tabela do §2). Fazer conta: `folga / crescimento por run-due completo` em runs; se for menos que um mês de runs, pedir mais volume antes do corte.
- Tabelas que mais crescem: `expenses`, `votes`, `raw_*` (`replica/runbook-raw-storage.md`) e o `identity_repair_log`.

## 7. Sequência do corte (P3) e a volta

### Pré-voo: go/no-go (conferido na véspera; qualquer "não" adia o corte). Estado de 29/11/2026

Legenda: feito, pendente, bloqueado. Quem: dono (faz no Mac ou nos painéis), agente (o Claude, só com leitura ou com o "vai" do dono).

| # | Condição | Como conferir | Estado em 29/11/2026 | Quem |
|---|---|---|---|---|
| 1 | Supabase com a 0142, a 0143 e a 0144 | `select count(*) from schema_migrations where filename in ('0142_drop_expenses_supplier_doc_idx.sql','0143_login_pg.sql','0144_login_codes_nonce.sql')` = 3 | **feito**: 3 (0144 em 19/11). Mudou: o `MIGRATE_ATE=0144` ficou obsoleto, porque em 28/11 15:40 UTC a 0150..0159 também foram aplicadas no Supabase (50 migrações; falta a 0161). O dump leva essas tabelas da central junto | agente (reconferir na véspera; o `ensaio-p2.sh` também confere) |
| 2 | Origem sem e-mail duplicado por caixa (§2) | consulta do §2 = 0 | **feito**: 0, 1 usuário (29/11). O `ensaio-p2.sh` confere de novo | agente |
| 3 | Ensaio aprovado pelos critérios do §2, com as medições preenchidas | registro do `ensaio-p2.sh` colado de volta | **pendente**: ensaio sem registro de resultado | dono roda `bash db/railway/ensaio-p2.sh`; agente lê o registro |
| 4 | Memória do Postgres do Railway | `get-service-metrics` (serviço `Postgres`, projeto `mydata`) | **decidido: dono, 29/11/2026**: manter 2 GB (opção A), aceito com critério de parada (§4c). Medido 29/11: média 1,48, máximo 1,98 de 2,00 GB em 7 dias, sem reinício (§4b). Vira go/no-go por E1 a E5 no ensaio; no corte, C1 a C5 | dono decidiu; agente mede na janela do ensaio e a cada +1 h, +6 h e +24 h |
| 5 | Disco do volume com folga | `DISK_USAGE_GB` contra 50 GB | **feito**: 12,91 de 50 GB (29/11); +4,5 GB por cópia | agente |
| 6 | Roles com senha e login no Railway (§1) | `configurar-dono.sh --etapa roles` | **parcial**: `admin_central` já loga (a central está no ar); o agente não lê o arquivo de credenciais, então `web_reader`, `web_writer` e `civico_etl` não foram verificados. Sem as três URIs o validar do ensaio pula a seção 4 e o registro sai "INCOMPLETO" | dono |
| 7 | Resend: domínio verificado, `RESEND_API_KEY` e `AUTH_EMAIL_FROM` em Production | painel do Resend e variáveis da Vercel (por nome) | **pendente, não verificado nesta sessão** (o DNS vem antes: `runbook-dominio.md`) | dono |
| 8 | Limite por IP em `/entrar` no firewall | `replica/firewall-regras.md`, regra 1, ativa | **pendente, não verificável**: a API de firewall da Vercel devolveu 404 para a conexão do agente. Conferir no painel | dono |
| 9 | Modo manutenção em produção | código no `main`; na janela, com `MAINTENANCE=1` em Production: `curl -s https://www.segueovoto.com.br/ \| grep 'em manutenção'` e o login recusado em `/entrar` | **código feito** (`web/src/lib/manutencao.ts` no `main`); falta provar em produção na janela | dono liga a variável; agente confere |
| 10 | Deploy de produção atual anotado para Instant Rollback | `list_deployments` (Vercel) | **pendente** (anotar na véspera) | agente anota; dono confirma |
| 11 | Backup lógico diário (§6) | `ls -l ~/Backups/segueovoto`; `launchctl list \| grep backup` | **feito**: agente `org.civico.backup.railway` roda, dump de 29/11 03:24 (~352 MB). Depois do corte, apontar para o `civico` (`backup-launchd.sh install`). Cópia semanal fora da máquina segue manual | dono |
| 12 | Central admin no corte | o banco em uso da central é o `civico_ensaio`; o `civico` nasce da cópia do Supabase, onde as tabelas da central existem sem esses dados | **decidido: dono, 29/11/2026**: a central passa para o `civico` no corte e a passkey é recadastrada. O passo 4b do §7 é **obrigatório**; a volta 2b também | dono executa o 4b; agente prepara e confere |
| 13 | Conexões do site no Railway (sem pooler gerenciado) | medir no ensaio (§4); decidir `PG_POOL_MAX` | **pendente**: origem hoje 12 de 60 conexões; pico não obtível; sem pooler a decisão é `PG_POOL_MAX=2`, `PG_WRITE_POOL_MAX=1` | agente mede no ensaio; dono aplica |
| 14 | A 94ª tabela explicada (§5) | `diff` do ensaio | **pendente**: o registro do ensaio diz qual é | agente |
| 15 | `civico` antigo no Railway removido ou renomeado antes do passo 2 | `psql <admin>/civico -c "select max(filename) from schema_migrations"` e `select shobj_description(oid,'pg_database') from pg_database where datname='civico'` | **pendente (achado de 29/11/2026)**: já existe um `civico` de 2,8 GB, 93 tabelas em `public`, sem schema `login`, última migração 0142, **sem a marca `segueovoto`** (cópia manual antiga, provavelmente o ensaio externo de 17/11). Sem conexões nele em 29/11. O `railway-copy.sh --refazer` e o `bootstrap.sql` o recusam (sem a marca): sem removê-lo, o passo 2 trava. Remover é do dono, na janela, com os escritores pausados: `psql <admin>/postgres -c 'drop database civico with (force)'` (irreversível: confirme antes que ninguém o usa). Alternativa reversível: `alter database civico rename to civico_antigo_1117` | dono decide e executa |
Janela: dia útil, 23:00-08:00 BRT, fora de 21:45 BRT. Antes (véspera): 0142, 0143 e 0144 aplicadas no Supabase (a 0161 não está lá: passo 4b, obrigatório); dump lógico do Supabase feito fora do Supabase, imediatamente antes do passo 2 (dono; o backup do item 11 dumpa a URI do Keychain, não verificada); ensaio final com tudo verde; dump lógico do Supabase fora do Supabase; Resend testado; senhas dos roles criadas; anotar a versão atual do deploy de produção (para o Instant Rollback) e **como restaurar cada variável antigas** (as URIs do Supabase ficam no gerenciador de senhas, não em arquivo).

| # | Passo | Tempo (preencher com o ensaio) |
|---|---|---|
| 1 | Pausar escritores (§3) e conferir | ~5 min |
| 2 | `bash db/railway/railway-copy.sh --db civico` (use `--refazer` só se `civico` for do Segue o Voto e estiver vazio ou for o do ensaio) | restore medido × 1,5 de teto |
| 3 | `railway-verify.sql` nos dois lados, `diff` vazio, seção `ambiente` ok | ~3 min |
| 4 | Senhas e `login` dos roles (§1); testar `psql` como `web_reader`, `web_writer`, `civico_etl`: `show statement_timeout` (3s, 8s, vazio) | ~5 min |
| 4b | **Obrigatório (decisão de 29/11/2026).** Central para o `civico` e as migrações que o Supabase não tem (a 0161) | `bash db/railway/central-ensaio.sh --db civico migrar` (aplica só o que falta, a 0161), depois `role`, `admin`, `reabrir` (passkey recadastrada), e trocar `ADMIN_DATABASE_URL` da central para o `civico`. Antes de trocar `ADMIN_DATABASE_URL`, a central do `civico_ensaio` segue no ar; a troca é a última ação do 4b. O `civico_ensaio` fica intacto como volta. Não rodar `role` de novo sem querer: gerar outra senha de `admin_central` derruba a central de `civico_ensaio` | ~10 min |
| 5 | `DB_URL=<web_reader> bash etl/deploy/vercel-env-fix.sh` e a URI de escrita do `web_writer` em `DATABASE_WRITE_URL`; `AUTH_PROVIDER=pg`; `PG_*_POOL_MAX` (§4); redeploy de produção | ~10 min |
| 6 | Verificação ao vivo: home e pessoa sem erro, aquecimento (§4), login real, seguir e deixar de seguir, sair, apagar conta de teste | ~15 min |
| 7 | ETL: `bash etl/deploy/etl-db-secret.sh` (URI do `civico_etl`, com `?sslmode=require`), `launchd-sapl-prod.sh install` (Keychain), `civico-etl run-due --dry-run` contra o destino | ~10 min |
| 8 | Reativar escritores (§3) | ~3 min |
| 9 | Observação: 24 h de `vigia`, `gh run list`, log do launchd, disco, conexões; `bash db/railway/ensaio-p2.sh vigiar --db civico --horas 24` (reinício do Postgres) e os critérios C1 a C5 do §4c | 24 h |

**Volta** (decidir em até 1 h depois do passo 5; depois disso há escrita só no Railway):
1. **Escritores continuam pausados** durante toda a volta.
2. Vercel: Instant Rollback para o deploy anotado (ele leva a configuração com que foi construído), e **em seguida** reverter as variáveis (`DATABASE_URL`, `DATABASE_WRITE_URL`, `AUTH_PROVIDER=supabase`, pool max) para os valores do Supabase: sem isso o próximo deploy volta a apontar para o Railway.
2b. Se o passo 4b moveu a central: `ADMIN_DATABASE_URL` da central de volta para o `civico_ensaio` (que não foi tocado) e redeploy da central; a passkey de lá continua valendo.
3. GitHub: `etl-db-secret.sh` com a URI do Supabase. Mac: `launchd-sapl-prod.sh install` com a URI do Supabase (a do Keychain).
4. Só então reativar os escritores (§3), na ordem inversa da pausa.
5. O que foi escrito só no Railway **não volta**: contas criadas pelo provedor `pg` não existem no Supabase Auth (a FK de `profiles` para `auth.users` impediria copiar os perfis). Com 1 usuário que nunca entrou, o prejuízo esperado é nulo; se houver mais usuários na hora, avisar e pedir novo login. Dados do ETL entre o corte e a volta são refeitos pela agenda.
6. O Supabase não foi alterado em nenhum momento (a cópia só lê), então nada a desfazer lá.

## 8. Furos e dívidas conhecidos (expostos de propósito)
0. **Achados da revisão independente (subagente opus) e o que foi feito.** Corrigidos neste PR: guarda no nível do database (o bootstrap só aceita database vazio ou marcado `segueovoto`, recusa `postgres` e `railway`; `--refazer` só apaga database marcado; `--sim` só com destino local); `ALTER DEFAULT PRIVILEGES` do Supabase fora do restore (`pg_restore -L`), roles que só aparecem em `FOR ROLE` não contam e o teste de "é Supabase" é por objetos do database, não por role do cluster; senha fora do argv (`PGPASSFILE` 0600); `SESSION_SECRET` separado entre Production e Preview com `AUTH_PROVIDER_ALVO=pg`; `railway-verify.sql` agora compara RLS e grants de tabela e coluna; logout apaga o cookie `__Host-` com os atributos certos; `deleteUser` apaga também `login.codes`; `--manter-dump` em pasta 0700. **Abertos:** (a) checagem de escritores, reforçada em 19/11/2026. Pela lista de nomes, que ganhou `supabase_auth_admin` e perdeu `web_reader` (que não escreve), só conta a sessão que não está ociosa. Qualquer role com transação de escrita aberta (`backend_xid`) bloqueia. Além disso, `railway-copy.sh` mede as escritas concluídas em `public`, `login` e `auth.users` numa janela de 15 s (`db/railway/lib-escritores.sh`). **Limites:**
   - escrita concluída pouco antes da janela, ou escritor parado mais de 15 s entre lotes, pode passar;
   - sem `pg_read_all_stats`, o estado das sessões dos outros vem nulo e elas contam como suspeitas.
   Se a checagem travar só por conexão ociosa, encerre-as conscientemente (`pg_terminate_backend`). A pausa do §3 é a barreira principal; (b) ~~sem teto global de envio~~ fechado na D336 (300/h no site; por IP continua sem limite, fica para o firewall); (c) ~~tentativas de terceiros~~ fechado na D336 (código amarrado ao nonce do navegador; tentativa sem o nonce não conta); (d) ~~duas verificações concorrentes logam as duas~~ fechado na D336 (consumo condicional); (e) o stub `auth.users` tem `email unique`: e-mail duplicado ou com caixa diferente na origem só quebra no `COPY`, depois do drop de `public` (pré-checar `count(*) - count(distinct lower(email))` na origem); (f) a trava de pooler é detecção de melhor esforço: PgBouncer com cliente sequencial costuma devolver o mesmo backend, então o §4 não deve ser lido como garantia; a proteção real é não apontar o ETL para pooler; (g) ~~guarda de roles incompleta~~ fechado em 19/11/2026: o `bootstrap.sql` recusa role do Segue o Voto com `createrole`, `createdb`, `replication` ou `bypassrls` (exceto `service_role`) e role nosso que seja membro de role de outra app.
1. **Turnstile em dobro.** `account.ts` já chama `verifyCaptcha()` antes do provedor (e o token é de uso único; é por isso que o captcha do Supabase Auth está desligado, ver `config-producao.sh`). Chamar `verifyCaptcha` de novo dentro do `pg.sendCode`, como pediu o plano, daria `timeout-or-duplicate` em todo login. O `pg` faz só a falha fechada sem resgatar o token (`captchaPresente`: produção sem `TURNSTILE_SECRET_KEY` ou sem token recusa). Se você preferir a verificação dentro do provedor, o ajuste é de uma linha em `web/src/lib/account.ts` (fora do escopo do P1).
2. **Revogação no mesmo segundo.** `sessoes_validas_desde` compara no segundo: um cookie emitido no mesmo segundo da revogação continua valendo (pedido do plano, e é o que faz o login logo depois de "sair de todos" funcionar).
3. **`CONNECT` revogado de PUBLIC no database.** Qualquer role novo de outra app que precise acessar o `civico` precisa de `grant connect` explícito; é o desenho.
4. **Roles citados no dump e inexistentes no destino** abortam a cópia (`--criar-roles-do-dump` cria `nologin` com a marca `segueovoto:dump`). Não testado aqui: no cluster local todos existiam.
5. **Restore como `civico_etl`**: as migrações futuras também têm de rodar com esse role (`prod-migrate.sh` faz `SET ROLE civico_etl` em host que não é Supabase), senão os objetos novos nascem com dono diferente e o `verify` acusa.
6. **Extensões** `uuid-ossp`, `unaccent`, `pgcrypto`, `btree_gist`, `pg_trgm` precisam existir na imagem do Postgres 18 do Railway; o bootstrap aborta se faltar alguma.
7. **`idle_in_transaction_session_timeout`** ficou em 30 s para `web_reader` e `web_writer` (o plano não deu o valor).
8. **Guarda do bootstrap**: aceita como membro dos roles do Segue o Voto, além de `web_writer` e `civico_etl`, o próprio usuário que rodou o bootstrap (quem cria role sem ser superusuário ganha a pertença automaticamente).
