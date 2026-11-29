# Runbook: central de administração publicada contra o `civico_ensaio` (F4)

> **Atualização de 29/11/2026 (D360):** a passkey (D337) entrou na `main`. A numeração mudou: **a passkey é a `0161_login_passkey.sql`** (antes `0159_login_passkey.sql`); a `0159` é a do M12 (`0159_login_central_origem.sql`). Onde este texto diz "`0159`" referindo-se à passkey, leia `0161`. O banco que recebeu a passkey com o nome antigo precisa de `central-ensaio.sh renumerar` antes de qualquer `migrar` (§0). O "host provisório" (`ADMIN_HOST_PROVISORIO`, §4) **não existe na `main`**: ignore essas menções. Os comandos `web/scripts/central-vercel.sh` (§3 em diante) são do F4 e **não estão na `main`**: publique pelo `replica/runbook-central-deploy.md`.

## 0. Passo a passo do dono para publicar a central a partir da `main` (D360)

Nada disto foi executado pelo agente. Pré-condição: a PR da D360 mesclada e o `main` local atualizado. Tudo com `~/.config/segueovoto/railway-roles.env` (`civico_etl_URL`, `admin_central_URL`).

```bash
bash web/scripts/central-diagnostico.sh        # 1. só leitura: o banco tem as tabelas da 0159 e da 0161? (blocos 2 e 3)
bash db/railway/central-ensaio.sh renumerar    # 2. SÓ se o banco registra `0159_login_passkey.sql`: renomeia o registro para `0161_login_passkey.sql` (compara checksum; recusa se divergir)
bash db/railway/central-ensaio.sh migrar       # 3. aplica o que faltar (0159 origem e/ou 0161 passkey); mostra as pendentes e pede confirmação
bash web/scripts/central-grants.sh             # 4. reaplica os grants (idempotente; NÃO devolve insert/update em central_fatores)
bash db/railway/central-ensaio.sh verificar    # 5. só leitura: esperado 11 migrações (0150..0159, 0161), total 0 de objetos com dono errado
bash web/scripts/central-m12.sh                # 6. publica a central a partir de HEAD (exige a 0161), espera, confere e pede o teste de login; volta sozinho se falhar
```

Depois do deploy:

```bash
bash db/railway/central-ensaio.sh revogar    # 7. derruba as sessões de nível 2 (cookie emitido por um build de TOTP não vale; a central de 28/11 rodou TOTP no civico_ensaio)
bash db/railway/central-ensaio.sh verificar  # 8. confira a coluna passkey_desde de cada admin
```

SÓ se o `verificar` mostrar um admin SEM passkey (`passkey_desde` vazio): `bash db/railway/central-ensaio.sh reabrir` (apaga a passkey que houver e abre 30 min de cadastro para quem entrar primeiro; não rode se o admin já tem passkey). Entre em `https://admin.segueovoto.com.br/admin/entrar`: e-mail, código, passkey.

Antes do passo 6, confira em `web/scripts/central-m12.sh` que `ROLLBACK_URL` (`…i1u3dibwz…`) é um deploy COM passkey; se for de TOTP, voltar para ele depois da 0161 tranca a central (sem INSERT/UPDATE em `central_fatores`).

Se o passo 2 recusar por checksum diferente: o banco aplicou a versão da passkey anterior às correções da revisão (sem `passkey_cadastro_ate`). Pare e peça a migração delta; não edite a 0161.

Estado do `civico_ensaio` segundo o relatório da auditoria (`replica/auditoria-completa-2026-11/RELATORIO.md` §9): tem a tabela da 0159 (origem) e roda a passkey do deploy de 20/11. Não foi verificado qual versão do arquivo da passkey está registrada: é o que o passo 2 decide.

Estado desta sessão (não verificado contra banco algum): o Supabase `bigdata` recebeu por engano 0150..0159 (origem) e **não** tem a passkey; não aplique a 0161 lá: o `prod-migrate.sh` do site, ao rodar a próxima migração, a levaria junto. Use `MIGRATE_PULAR=0161 bash etl/deploy/prod-migrate.sh` (o `migrate.sh` ignora os prefixos listados).

---

Estado em 19/11/2026: **preparado, não executado.** A sessão que escreveu isto rodou em modo autônomo, sob a regra do hook (DECISIONS.md, seção F4). Nada foi aplicado no Railway nem na Vercel, e nada foi enviado ao GitHub. Os comandos abaixo são do dono. Cada um confere o database e o role antes de escrever e registra o horário em `~/.config/segueovoto/central-ensaio.log`, sem segredo.

Decisão do dono: publicar a central já contra o `civico_ensaio`, para usá-la no banco novo e não aplicar as migrações duas vezes. No corte, só a URL do banco muda (§7). O executor de pedidos (F5) fica fora.

## 1. O que existe

| Peça | Onde | Faz |
|---|---|---|
| Banco do ensaio | `db/railway/central-ensaio.sh migrar\|renumerar\|role\|admin\|reabrir\|verificar` | Migrações 0150–0159 e 0161, login do `admin_central`, primeiro admin, reabertura da passkey, conferência |
| Segundo fator: passkey (D337) | migração `0161` (era `0159`), `web/src/lib/admin/passkey-core.ts`, rotas `/admin/api/entrar/fator/opcoes` e `/fator/confirmar` | WebAuthn com `@simplewebauthn/server` 14.0.3 e `@simplewebauthn/browser` 14.0.0, versões fixas. O TOTP saiu |
| Projeto Vercel | `web/scripts/central-deploy.sh` e `central-m12.sh` (ver `replica/runbook-central-deploy.md`) | Projeto `segueovoto-admin`: deploy por CLI a partir de uma cópia isolada de `web/`. O `central-vercel.sh` do F4 não está na `main`; as variáveis do projeto já estão cadastradas |

O projeto `segueovoto-admin` está no time **`sementedev`** da Vercel (criado assim em 19/11/2026; os comandos usam `--scope sementedev`, e o script aceita `VERCEL_SCOPE`). O site `replica` fica no escopo dele, que não é tocado.

Build da central na Vercel: `next build && node scripts/manifestos-rotas-central.mjs` (vem no `vercel.json` que o script grava na cópia). O Next 15.5 não emite `route_client-reference-manifest.js` para os route handlers no build `.admin.*`, e o builder da Vercel exige o arquivo (falha `ENOENT … api/decisoes/route_client-reference-manifest.js` no primeiro deploy). O script cria só os que faltam, com mapeamentos vazios (route handler não renderiza componente de cliente), e falha se ainda faltar algum. Retirar quando um Next mais novo emitir o manifesto.

O projeto da central **não fica ligado ao Git.** O deploy é por CLI, a partir do **commit** em que o checkout está (`git archive HEAD web`: mudança não commitada, arquivo não rastreado, `.env*` e `.vercel` não sobem). Assim um push na `main` não publica a central, e o ajuste de host não precisa de merge para chegar à Production dela.

O preço disso: a central só muda quando alguém roda `deploy`. Ligar o Git depois exige dois passos:
- configurar Root Directory = `web` e `ADMIN_CENTRAL=producao` no painel;
- fazer o merge do PR antes.

## 2. Banco: `civico_ensaio`

Pré-requisitos:
- o `bootstrap.sql` foi rodado e o restore do ensaio feito (`railway-copy.sh --db civico_ensaio`);
- `~/.config/segueovoto/railway-roles.env` tem `civico_etl_URL` (`configurar-dono.sh --etapa roles`);
- `railway login && railway link` estão feitos.

**Antes de começar, confirme que nenhum `railway-copy.sh --refazer` (nem a cópia sem `--refazer`) está rodando ou previsto no `civico_ensaio`.** Os dois apagam `public` e `login`, e com eles as tabelas da central, o admin e a passkey. Se isso acontecer, rode o §2 inteiro de novo e cadastre a passkey outra vez.

```bash
bash db/railway/central-ensaio.sh migrar      # como civico_etl; aceita só: a 0161, a 0159 ou as duas (ensaio já na 0158), 0150..0161 sem a 0160, ou 0144 + 0150..0161
```

```bash
bash db/railway/central-ensaio.sh role        # superusuário do cluster (via railway variables): LOGIN, senha gerada, connection limit 5, timeouts 20s/30s no civico_ensaio
```

```bash
bash db/railway/central-ensaio.sh admin       # como civico_etl: o seu e-mail em adm_admins (o da conta Resend; ver §6) e abre a janela de cadastro da passkey por 30 min
```

**Passkey (D337), no ensaio que já estava na 0158, nesta ordem e sem intervalo:**

```bash
bash db/railway/central-ensaio.sh migrar      # aplica só a 0161 (ou a 0159 + 0161)
```

```bash
bash web/scripts/central-m12.sh               # deploy LOGO depois de migrar (ou central-deploy.sh); não promova de volta um deploy anterior à D337
```

```bash
bash db/railway/central-ensaio.sh reabrir     # abre a sua janela de cadastro (30 min): ninguém tem passkey depois da 0161
```

Depois, entre em `https://admin.segueovoto.com.br/admin/entrar` e cadastre a passkey dentro dos 30 min (§6). A 0161 já derruba as sessões de nível 2 do TOTP, inclusive para um build antigo. Entre a migração e o deploy, a central antiga fica sem segundo fator utilizável: ninguém entra até o deploy.

```bash
bash db/railway/central-ensaio.sh verificar   # só leitura
```

Aceite do §2 (saída do `verificar`):
- 11 linhas de migração (`0150` a `0159` e `0161`), com `applied_at` (mais a `0144`, se ela estava pendente);
- **total 0** em "dono diferente de `civico_etl`";
- 20 tabelas da central (com `login.central_envios_origem`);
- `admin_central` com `rolcanlogin=t`, `rolconnlimit=5`, nenhum atributo especial e marca `segueovoto`;
- `admin_central` membro de nenhum role;
- nenhuma função SECURITY DEFINER executável, ou só as que você conferir uma a uma;
- escrita efetiva do `admin_central` (inclusive por PUBLIC e por coluna) só nestes pontos:
  - `INSERT` em `adm_pedidos` e `adm_pedidos_decisao`;
  - `INSERT,UPDATE` em `login.central_codigos`;
  - `INSERT,UPDATE`, só nas colunas concedidas, em `login.central_passkeys`, `login.central_passkey_desafios` e `login.central_sessoes`;
  - nada em `login.central_fatores` (o TOTP foi aposentado pela 0161);
  - `INSERT` em `login.central_envios_origem` (M12);
- o seu e-mail ativo em `adm_admins`.

O script aceita estes conjuntos de pendentes: a `0161`, a `0159`, as duas (ensaio na `0158`), as onze de `0150` a `0161` (sem a `0160`, que é de outra frente), ou a `0144` mais as onze. Qualquer outro conjunto o faz parar sem aplicar nada. A `0144` aparece quando a cópia do ensaio veio de um Supabase sem ela (D336, `login.codes.nonce_hash`). Nesse caso o script pede uma confirmação separada só para ela, e as onze entram na mesma execução. Decisão do orquestrador, em 19/11/2026: aplicar a `0144` no `civico_ensaio`. Ela é aditiva, o provedor `pg` da `main` já lê a coluna, e sem ela o login do site no ensaio não reflete o pós-corte. Ela é migração do **site**: continua obrigatória no Supabase antes do corte (`MIGRATE_ATE=0144 bash etl/deploy/prod-migrate.sh`, item 1 do pré-voo do runbook-railway.md).

`admin_central` é role **do cluster**. Com LOGIN, a mesma senha também abre o `civico`, assim que esse database existir com o bootstrap. Lá ela só tem CONNECT e os grants que as migrações derem. É por isso que, no corte, basta trocar o database da URL (§7). Nos outros databases do cluster (`postgres`, `railway`, `mydata`, `casacheia`), ele conecta se eles mantêm o CONNECT e o TEMP padrão de PUBLIC: o `bootstrap.sql` só revoga esses privilégios no database do Segue o Voto. Lá ele pode criar tabela temporária. Se um database veio de um dump anterior ao PG 15 com CREATE de PUBLIC em `public`, ele pode até criar objetos. Não lê nada que não esteja concedido a PUBLIC. É a mesma situação de `web_reader`, `web_writer` e `civico_etl` hoje. A etapa `role` lista esses databases e pede confirmação antes do LOGIN. O certo é o dono do cluster rodar, em cada um, `revoke connect, temporary on database <db> from public` e conceder aos roles daquela app.

## 3. Vercel: projeto `segueovoto-admin`

```bash
bash web/scripts/central-vercel.sh projeto
```

```bash
bash web/scripts/central-vercel.sh variaveis
```

```bash
bash web/scripts/central-vercel.sh deploy
```

Variáveis do projeto da central (**só Production**; nenhuma variável do site, nenhuma em Preview):

| Nome | Tipo | Valor |
|---|---|---|
| `ADMIN_CENTRAL` | config | `producao` (lida também no **build**: define as extensões `.admin.*`) |
| `AUTH_PROVIDER` | config | `pg` |
| `SESSION_SECRET` | secret | gerado pelo script, 64 hex; próprio da central |
| `ADMIN_DATABASE_URL` | secret | `admin_central@…/civico_ensaio?sslmode=require` (de `railway-roles.env`) |
| `RESEND_API_KEY` | secret | chave do Resend, de preferência só de envio |
| `AUTH_EMAIL_FROM` | config | `onboarding@resend.dev` (§6) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | config | site key do widget **novo** da central (entra no build) |
| `TURNSTILE_SECRET_KEY` | secret | secret do widget novo |
| `ADMIN_HOST_PROVISORIO` | — | **não cadastrar**: o domínio próprio já resolve (§4) |

Fora da lista, de propósito: `DATABASE_URL`, `DATABASE_WRITE_URL`, `DATA_SOURCE`, `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SERVICE_ROLE_KEY`, `REVALIDATE_SECRET`, `CRON_SECRET`, `SITE_URL`. A central não importa nada do site (só `@/lib/admin/*` e `@/components/admin*`).

Turnstile: crie no painel da Cloudflare um widget novo para a central, com o hostname **`admin.segueovoto.com.br`**. Não cadastre o alias `*.vercel.app` nem `vercel.app`: a central não usa o host provisório, e o Turnstile não aceita curinga. A conferência no servidor só aceita o token resolvido num dos hosts da central (`captchaOk`). O widget do site não serve, e a chave secreta dele é variável de Production do site. Sem `TURNSTILE_SECRET_KEY`, a central falha fechada: nenhum código é enviado, nem para admin.

Deployment Protection: deixe em Standard. Ela protege as URLs por deploy, não o alias de produção. Confirme com a etapa `fumaca`, sem deduzir.

## 4. Host: `admin.segueovoto.com.br`

`admin.segueovoto.com.br` está no ar no `segueovoto-admin` e é o único host aceito pela trava. O "host provisório" do F4 não foi trazido para a `main`.

Ligar a variável expõe a central num alias público e adivinhável, e a barreira passa a ser só o login. Não ligue enquanto o domínio resolver. O código pode ser retirado num PR futuro.

O cookie de sessão é `__Secure-adm-sessao` (Secure, `path=/admin`, sem `Domain`, portanto host-only).

## 5. Domínio

Estado em 20/11/2026:
- os NS de `segueovoto.com.br` já são `ns1.vercel-dns.com` e `ns2.vercel-dns.com`, ou seja, o DNS está na Vercel e não no registro.br;
- `admin.segueovoto.com.br` foi adicionado ao `segueovoto-admin` pela API e verificado na hora, com o registro criado automaticamente;
- conferência por curl: `/admin/entrar` dá 200; `/`, `/admin`, `/admin/api/estado` e `/sobre` dão 404.

A etapa `dominio` do script (`bash web/scripts/central-vercel.sh dominio`) só serve para conferir. Ela mostra o domínio no projeto e o DNS atual.

## 6. Primeiro acesso (dono)

1. Abra `https://admin.segueovoto.com.br/admin/entrar`, informe o e-mail cadastrado e resolva o Turnstile.
2. Digite o código que chega por e-mail. Com `onboarding@resend.dev`, o Resend **só entrega ao e-mail dono da conta Resend**. Isso não serve para produção. Para outro admin, verifique o domínio no Resend e troque `AUTH_EMAIL_FROM`.
3. Cadastre a passkey: a página `/admin/entrar/fator` mostra "Cadastrar passkey" só se o dono abriu a janela (etapas `admin` ou `reabrir`, 30 min). Fora dela a página diz "Cadastro da passkey fechado". O navegador abre o autenticador do aparelho (Touch ID, Face ID, PIN do Windows, chave de segurança ou celular por QR). A verificação do usuário é obrigatória. A sessão passa ao nível 2 e a central abre.
   Nas entradas seguintes: código por e-mail, depois "Entrar com a passkey".
   A passkey é amarrada ao domínio `admin.segueovoto.com.br`: não funciona em `*.vercel.app` nem em `localhost`. Use um navegador atual; se o aparelho sincroniza passkeys (iCloud, Google, 1Password), ela vale nos outros aparelhos da mesma conta.
4. Confira:
   - home com o mapa e as contagens do `civico_ensaio`;
   - `/admin/fila`;
   - `/admin/rodadas`;
   - `/admin/registros`.
   
   Sem executor (F5), os botões gravam pedidos que ficam na fila ("executor parado"). É o esperado.
5. Não admin: numa janela anônima, `/admin` e `/admin/fila` dão 404. Na entrada, um e-mail fora de `adm_admins` recebe a mesma resposta, e nenhum código é enviado.

Teste de fumaça sem login:

```bash
bash web/scripts/central-vercel.sh fumaca
```

Esperado:
- `/` dá 404, assim como `/admin` e `/admin/fila` sem sessão;
- `/admin/entrar` dá 200;
- `/api/cron/vigia` e `/robots.txt` dão 404;
- todas as respostas trazem `x-frame-options` e `content-security-policy`.

### Recuperação: perdeu o aparelho da passkey

Não há "pular o fator". O dono do banco reabre o cadastro, que fica aberto por 30 min:

```bash
bash db/railway/central-ensaio.sh reabrir
```

A etapa roda como `civico_etl`, o dono das tabelas. É menos privilégio que um superusuário e basta para isto. Ela faz, numa transação:
- apaga a passkey e o desafio pendente do admin;
- grava `adm_admins.passkey_reaberta_em` e `adm_admins.passkey_cadastro_ate` (agora + 30 min), que ficam em `adm_admins_log` pelo gatilho da 0156.

As sessões de nível 2 da pessoa caem. No próximo login (código por e-mail), dentro dos 30 min, a página oferece "Cadastrar passkey"; depois disso o cadastro fecha (o gatilho do banco também recusa). Quem tiver a caixa de e-mail do admin durante a janela também cadastra: abra a janela só quando a pessoa estiver pronta para entrar, e confira em `verificar` que a passkey cadastrada é de agora.

## 7. Corte: apontar a central para o `civico`

Depois do corte (runbook-railway.md §7), com o `civico` já restaurado e o site no ar:

1. `0150`–`0159` e `0161` no `civico`: `bash db/railway/central-ensaio.sh --db civico migrar`. Pede o nome digitado, usa a URI do `civico_etl` com o caminho trocado para `/civico`, confere `current_database()` e a marca, e recusa pendentes diferentes das onze (ou da `0144` + as onze). Não use o `prod-migrate.sh`: ele põe a senha em argv e não confere o database.
2. Primeiro admin no `civico`: `bash db/railway/central-ensaio.sh --db civico admin`, depois `--db civico verificar`.
3. Timeouts do role no database novo: `bash db/railway/central-ensaio.sh --db civico role` (responda "não" para gerar senha nova: o LOGIN e o limite são reaplicados). Equivale, como superusuário, a:

   ```sql
   alter role admin_central in database civico set statement_timeout = '20s';
   alter role admin_central in database civico set idle_in_transaction_session_timeout = '30s';
   ```

4. `ADMIN_DATABASE_URL` no `segueovoto-admin`: a mesma URI com `/civico` no lugar de `/civico_ensaio`. A senha é a mesma, porque o role é do cluster.

   ```bash
   grep '^admin_central_URL=' ~/.config/segueovoto/railway-roles.env | cut -d= -f2- | sed 's#/civico_ensaio?#/civico?#' | vercel env add ADMIN_DATABASE_URL --project segueovoto-admin --environment production --sensitive --force --yes --scope sementedev
   ```

   Depois, `bash web/scripts/central-vercel.sh deploy`. O `variaveis` recusa URI fora do `civico_ensaio`, de propósito. No corte, use o comando acima.
5. **A passkey e as sessões não migram.** `login.central_passkeys` é do `civico_ensaio`. No `civico`: `bash db/railway/central-ensaio.sh --db civico reabrir` abre a janela, e o dono entra e cadastra a passkey. Como o identificador de usuário é aleatório a cada cadastro, o aparelho guarda uma passkey nova ao lado da do ensaio, sem sobrescrevê-la. Na hora de entrar, ele lista as duas: use a mais recente. A antiga pode ser apagada no gerenciador de senhas do aparelho quando o ensaio for desligado. O `SESSION_SECRET` pode continuar o mesmo.

Volta (rollback): reponha `ADMIN_DATABASE_URL` com `/civico_ensaio` e rode `deploy`. A passkey do ensaio continua no aparelho e vale de novo. Se ela tiver sido apagada do aparelho, rode `bash db/railway/central-ensaio.sh reabrir` no ensaio. As migrações são aditivas e não se desfazem no corte.

## 8. Reverter a F4 inteira

- **Central fora do ar já:** `vercel env rm SESSION_SECRET production --project segueovoto-admin --scope sementedev` e `deploy`. Sem o segredo, `decidirAcesso` fecha a central e tudo responde 404. **Não** remova `ADMIN_CENTRAL`: sem ela o build vira o do site, e uma cópia do site público subiria no host da central. Definitivo: apague o projeto no painel (Settings, Delete). O projeto `replica` não é tocado em nenhum dos casos.
- **Banco:** `alter role admin_central nologin;` como superusuário, o que derruba o acesso em todos os databases. As tabelas ficam, porque são aditivas. Para removê-las, use o "Para desfazer" de cada migração, de `0161` até `0150`, em ordem inversa (a `0161` também restaura o `adm_admins_revoga` da 0158 e devolve INSERT/UPDATE em `login.central_fatores`), e apague as linhas de `schema_migrations`.
- **Código:** o ajuste de host é opt-in. Sem a variável, nada muda. Reverter o commit desfaz tudo.

## 9. O que fica de fora e por quê

| Item | Por quê | Próximo passo |
|---|---|---|
| Executor de pedidos (F5) | Fora do escopo da F4. Sem ele, os pedidos ficam na fila | Worker em container (reavaliação §2.4) |
| Remetente próprio | `onboarding@resend.dev` só entrega ao dono da conta Resend | Domínio verificado no Resend; `AUTH_EMAIL_FROM=central@segueovoto.com.br` |
| Projeto ligado ao Git | Evita publicar a central a cada push e dispensa o merge do ajuste de host | Após o merge do PR, decidir se liga (Root Directory `web`) |
| Ensaio refeito | `railway-copy.sh` apaga a central no `civico_ensaio` | Repetir o §2 e cadastrar a passkey de novo |
| Login só com passkey, sem código por e-mail | Avaliado na D337: viável, mas fica para depois | Ver D337 em `replica/decisions.md` |
