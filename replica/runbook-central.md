# Runbook: central de administração publicada contra o `civico_ensaio` (F4)

Estado em 19/11/2026: **preparado, não executado.** A sessão que escreveu isto rodou em modo autônomo, sob a regra do hook (DECISIONS.md, seção F4). Nada foi aplicado no Railway nem na Vercel, e nada foi enviado ao GitHub. Os comandos abaixo são do dono. Cada um confere o database e o role antes de escrever e registra o horário em `~/.config/segueovoto/central-ensaio.log`, sem segredo.

Decisão do dono: publicar a central já contra o `civico_ensaio`, para usá-la no banco novo e não aplicar as migrações duas vezes. No corte, só a URL do banco muda (§7). O executor de pedidos (F5) fica fora.

## 1. O que existe

| Peça | Onde | Faz |
|---|---|---|
| Ajuste de host provisório | `web/src/lib/admin/guarda-regra.ts` (`hostProvisorio`, `hostsDaCentralProducao`), `provedores.ts` | Variável opcional `ADMIN_HOST_PROVISORIO`. Ausente, o comportamento é o de antes. Detalhes em §4 |
| Banco do ensaio | `db/railway/central-ensaio.sh migrar\|role\|admin\|verificar` | Migrações 0150–0158, login do `admin_central`, primeiro admin, conferência |
| Projeto Vercel | `web/scripts/central-vercel.sh projeto\|variaveis\|deploy\|alias\|dominio\|fumaca` | Projeto `segueovoto-admin`: variáveis só de Production, deploy por CLI a partir de uma cópia isolada de `web/`, domínio e teste de fumaça |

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

**Antes de começar, confirme que nenhum `railway-copy.sh --refazer` (nem a cópia sem `--refazer`) está rodando ou previsto no `civico_ensaio`.** Os dois apagam `public` e `login`, e com eles as tabelas da central, o admin e o TOTP. Se isso acontecer, rode o §2 inteiro de novo e recadastre o TOTP.

```bash
bash db/railway/central-ensaio.sh migrar      # como civico_etl; recusa se as pendentes não forem exatamente 0150..0158
```

```bash
bash db/railway/central-ensaio.sh role        # superusuário do cluster (via railway variables): LOGIN, senha gerada, connection limit 5, timeouts 20s/30s no civico_ensaio
```

```bash
bash db/railway/central-ensaio.sh admin       # como civico_etl: o seu e-mail em adm_admins (o da conta Resend; ver §6)
```

```bash
bash db/railway/central-ensaio.sh verificar   # só leitura
```

Aceite do §2 (saída do `verificar`):
- 9 linhas de migração, de `0150` a `0158`, com `applied_at` (mais a `0144`, se ela estava pendente);
- **total 0** em "dono diferente de `civico_etl`";
- 16 tabelas da central;
- `admin_central` com `rolcanlogin=t`, `rolconnlimit=5`, nenhum atributo especial e marca `segueovoto`;
- `admin_central` membro de nenhum role;
- nenhuma função SECURITY DEFINER executável, ou só as que você conferir uma a uma;
- escrita efetiva do `admin_central` (inclusive por PUBLIC e por coluna) só nestes pontos:
  - `INSERT` em `adm_pedidos` e `adm_pedidos_decisao`;
  - `INSERT,UPDATE` em `login.central_codigos` e `login.central_fatores`;
- o seu e-mail ativo em `adm_admins`.

O script aceita dois conjuntos de pendentes: exatamente as nove, ou a `0144` mais as nove. Qualquer outro conjunto o faz parar sem aplicar nada. A `0144` aparece quando a cópia do ensaio veio de um Supabase sem ela (D336, `login.codes.nonce_hash`). Nesse caso o script pede uma confirmação separada só para ela, e as dez entram na mesma execução. Decisão do orquestrador, em 19/11/2026: aplicar a `0144` no `civico_ensaio`. Ela é aditiva, o provedor `pg` da `main` já lê a coluna, e sem ela o login do site no ensaio não reflete o pós-corte. Ela é migração do **site**: continua obrigatória no Supabase antes do corte (`MIGRATE_ATE=0144 bash etl/deploy/prod-migrate.sh`, item 1 do pré-voo do runbook-railway.md).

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
| `ADMIN_HOST_PROVISORIO` | config | só com a sua confirmação (§4) |

Fora da lista, de propósito: `DATABASE_URL`, `DATABASE_WRITE_URL`, `DATA_SOURCE`, `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SERVICE_ROLE_KEY`, `REVALIDATE_SECRET`, `CRON_SECRET`, `SITE_URL`. A central não importa nada do site (só `@/lib/admin/*` e `@/components/admin*`).

Turnstile: crie no painel da Cloudflare um widget novo para a central, com os hostnames `admin.segueovoto.com.br` e, se ele for usado, o alias EXATO do projeto (ex.: `segueovoto-admin.vercel.app`). O Turnstile não aceita curinga, e cadastrar `vercel.app` abriria o widget para qualquer subdomínio. A conferência no servidor só aceita o token resolvido num dos hosts da central (`captchaOk`). O widget do site não serve, e a chave secreta dele é variável de Production do site. Sem `TURNSTILE_SECRET_KEY`, a central falha fechada: nenhum código é enviado, nem para admin.

Deployment Protection: deixe em Standard. Ela protege as URLs por deploy, não o alias de produção. Confirme com a etapa `fumaca`, sem deduzir.

## 4. Host: `admin.segueovoto.com.br` e o alias provisório

A trava (`hostDeRequisicaoPermitido`), a origem do CSRF (`origemRecusada`) e o hostname do Turnstile (`captchaOk`) leem a mesma lista, `hostsDaCentralProducao(env)`:
- sem variável, a lista é `[admin.segueovoto.com.br]`, exatamente como antes;
- com `ADMIN_HOST_PROVISORIO=<nome>.vercel.app` (um rótulo só, minúsculo, sem porta), entra também esse host exato;
- qualquer outro valor é ignorado;
- só vale no modo produção, e a Origin tem de ser a mesma do Host da requisição;
- as URLs por deploy (`<proj>-<hash>-<time>.vercel.app`) não passam.

**Risco aceito ao ligar:** o alias é público e adivinhável. A barreira passa a ser só o login: e-mail ativo em `adm_admins`, código de 6 dígitos com Turnstile e TOTP. Quem não for admin continua recebendo 404 em tudo. O cookie de sessão é `__Secure-adm-sessao` (Secure, `path=/admin`, sem `Domain`, portanto host-only), então a sessão de um host não vale no outro.

```bash
bash web/scripts/central-vercel.sh alias      # pede o alias e a sua confirmação; depois rode deploy de novo
```

Retirar quando o domínio resolver: `vercel env rm ADMIN_HOST_PROVISORIO production --project segueovoto-admin --scope sementedev`, seguido de `deploy`. A partir daí o alias volta a dar 404.

## 5. Domínio

```bash
bash web/scripts/central-vercel.sh dominio    # adiciona o domínio ao projeto e mostra o registro pedido e o DNS de hoje
```

O DNS de `segueovoto.com.br` está no registro.br, que hoje não está editável. O registro esperado é o `CNAME admin` que a Vercel indicar (em geral `cname.vercel-dns.com`), e é o dono quem o cria. Enquanto não resolver, use o alias (§4) ou espere.

## 6. Primeiro acesso (dono)

1. Abra `https://<alias ou admin.segueovoto.com.br>/admin/entrar`, informe o e-mail cadastrado e resolva o Turnstile.
2. Digite o código que chega por e-mail. Com `onboarding@resend.dev`, o Resend **só entrega ao e-mail dono da conta Resend**. Isso não serve para produção. Para outro admin, verifique o domínio no Resend e troque `AUTH_EMAIL_FROM`.
3. Cadastre o TOTP: a central mostra o segredo em texto e um link `otpauth:` (não há QR, porque a CSP não permite `data:`). Adicione-o ao app autenticador e confirme com um código do app. A sessão passa ao nível 2 e a central abre.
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

Perdeu o celular do TOTP? O dono do banco apaga o fator, e o próximo login cadastra outro:

```sql
delete from login.central_fatores where email = '…';
```

## 7. Corte: apontar a central para o `civico`

Depois do corte (runbook-railway.md §7), com o `civico` já restaurado e o site no ar:

1. `0150`–`0158` no `civico`: `bash db/railway/central-ensaio.sh --db civico migrar`. Pede o nome digitado, usa a URI do `civico_etl` com o caminho trocado para `/civico`, confere `current_database()` e a marca, e recusa pendentes diferentes das nove. Não use o `prod-migrate.sh`: ele põe a senha em argv e não confere o database.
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
5. **O TOTP e as sessões não migram.** `login.central_fatores` é do `civico_ensaio`. No `civico` o dono entra de novo e recadastra o TOTP. O `SESSION_SECRET` pode continuar o mesmo.

Volta (rollback): reponha `ADMIN_DATABASE_URL` com `/civico_ensaio` e rode `deploy`. As migrações são aditivas e não se desfazem no corte.

## 8. Reverter a F4 inteira

- **Central fora do ar já:** `vercel env rm SESSION_SECRET production --project segueovoto-admin --scope sementedev` e `deploy`. Sem o segredo, `decidirAcesso` fecha a central e tudo responde 404. **Não** remova `ADMIN_CENTRAL`: sem ela o build vira o do site, e uma cópia do site público subiria no host da central. Definitivo: apague o projeto no painel (Settings, Delete). O projeto `replica` não é tocado em nenhum dos casos.
- **Banco:** `alter role admin_central nologin;` como superusuário, o que derruba o acesso em todos os databases. As tabelas ficam, porque são aditivas. Para removê-las, use o "Para desfazer" de cada migração, de `0158` até `0150`, em ordem inversa, e apague as linhas de `schema_migrations`.
- **Código:** o ajuste de host é opt-in. Sem a variável, nada muda. Reverter o commit desfaz tudo.

## 9. O que fica de fora e por quê

| Item | Por quê | Próximo passo |
|---|---|---|
| Executor de pedidos (F5) | Fora do escopo da F4. Sem ele, os pedidos ficam na fila | Worker em container (reavaliação §2.4) |
| DNS de `admin.segueovoto.com.br` | registro.br não editável | CNAME no registro.br; depois, retirar `ADMIN_HOST_PROVISORIO` |
| Remetente próprio | `onboarding@resend.dev` só entrega ao dono da conta Resend | Domínio verificado no Resend; `AUTH_EMAIL_FROM=central@segueovoto.com.br` |
| Projeto ligado ao Git | Evita publicar a central a cada push e dispensa o merge do ajuste de host | Após o merge do PR, decidir se liga (Root Directory `web`) |
| Ensaio refeito | `railway-copy.sh` apaga a central no `civico_ensaio` | Repetir o §2 e recadastrar o TOTP |
