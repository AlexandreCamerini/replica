# Decisões e pendências da sessão autônoma (19/11/2026)

Regra desta sessão, definida por um hook:

- não perguntar ao dono;
- escolher a opção mais conservadora e reversível;
- registrar a decisão aqui;
- ação irreversível (apagar, publicar, push, gasto) não é executada: vira pendência.

Plano aprovado: `~/.claude/plans/criar-um-plano-para-fluffy-thimble.md`.

Branch: `claude/pendencias-autonomas`, local, a partir de `claude/go-live-www` (#61). Nada foi enviado ao GitHub.

## Decisões

| # | Decisão | Opção escolhida | Motivo | Como desfazer |
|---|---|---|---|---|
| D-A1 | Corte do banco para o Railway | Não executar; deixar pré-voo e roteiro prontos | Escreve em produção e é a ação de maior risco; a regra manda não executar | n/a |
| D-A2 | Troca de DNS no registro.br | Não executar; runbook pronto | Mexe em conta de terceiro e publica o site no domínio | n/a |
| D-A3 | Segredos (Resend, `SESSION_SECRET` da central, senhas de roles) | Ficam com o dono | Segredo não passa pelo chat; gerar e gravar é ação em produção | n/a |
| D-A4 | Push, merge, deleção de branches, env de produção na Vercel | Não executar; comandos prontos nas pendências | Irreversíveis ou publicam | n/a |
| D-A5 | Base da branch de trabalho | `claude/go-live-www`, não o `main` | Os runbooks e o código desta sessão continuam o que está na #61; partir do `main` daria conflito | rebase sobre o `main` depois do merge da #61 |
| D-A6 | Modo manutenção | `MAINTENANCE=1` só por variável de ambiente, só nas server actions que escrevem e com aviso no topo | Reversível sem código. A leitura continua no ar. O pool de escrita do site só é usado nesses pontos (teste garante) | apagar a variável e fazer redeploy |
| D-A7 | Checagem de escritores (runbook §8, a) | Pela lista de nomes, só a sessão que não está ociosa; qualquer role com transação de escrita aberta (`backend_xid`); mais uma medida de escrita concluída em 15 s (`public`, `login` e `auth.users`). `web_reader` saiu da lista | Pega o GoTrue e o ETL sem `application_name` no meio de uma escrita, sem travar por conexão ociosa. Limite: escrita concluída pouco antes da janela pode passar; a pausa do §3 continua sendo a barreira principal | `ESCRITORES_JANELA_S=0`, que só vale com destino local |
| D-A8 | Guarda de roles (runbook §8, g) | Recusar role nosso com `createrole`, `createdb`, `replication` ou `bypassrls` (exceto `service_role`) e membro de role de outra app | O bootstrap é rodado como superusuário num cluster compartilhado com outras apps | reverter o trecho em `db/railway/bootstrap.sql` |
| D-A9 | Provas sem navegador (`sem-navegador.mjs`, `sem-rede-externa.mjs`) | Não rodar | Apagam e recriam o banco `admin_coleta_c7`, fixo no código (`BANCOS_PERMITIDOS`); apagar é irreversível pela regra | n/a: pendência B17 |
| D-A10 | Regra de firewall | Documento pronto (`replica/firewall-regras.md`), sem aplicar | Mexe no tráfego real, e a API de firewall não está liberada para a conexão do Claude | n/a |
| D-A11 | Memória do Postgres do Railway no teto (1,97 de 2 GB) | Registrar como no-go do corte; não aumentar | Aumentar é gasto | n/a |
| D-A12 | Revisão independente do lote (subagente Opus) | Corrigir tudo, sem pendência nova | 2 altos e 13 menores, todos baratos e reversíveis: ordem das pendências (o modo manutenção tem de estar no `main` antes do ensaio: B12b), checagem por nome sem travar por conexão ociosa e pegando transação de escrita aberta de qualquer role, `auth.users` como único alvo em `auth`, aviso também no desenho anterior, `REVALIDATE_URL` como secret, firewall por cabeçalho `Next-Action` em qualquer caminho, DNSSEC, aceites mais precisos, LOGIN proibido nos papéis do PostgREST, trava da janela de 15 s fora do local | reverter o commit |

## Leituras de produção feitas (só leitura)

- **Supabase `bigdata`:**
  - `schema_migrations` vai até a `0143` (39 aplicadas);
  - o índice da 0142 não existe;
  - schema `login` presente;
  - 0 e-mails duplicados por caixa, 1 usuário, nenhuma carga rodando, 4,3 GB.
- **Railway `mydata`, serviço `Postgres` (imagem `postgres-ssl:18`):**
  - volume com 12,9 de 50 GB;
  - memória com 1,97 de 2,0 GB.
  - À parte: o `mydata-cron` (outro projeto) está CRASHED desde 18/11. Não é do Segue o Voto; não mexi.
- **Vercel:**
  - #61 com 6 checks verdes;
  - domínio `misconfigured: true`;
  - zona da Vercel pronta com ALIAS no apex e no `*`.

## Pendências do dono, em ordem

Cada uma traz o comando, o aceite e a volta. O que vem antes desbloqueia o que vem depois.

| # | O quê | Comando ou onde | Aceite | Volta | Desbloqueia |
|---|---|---|---|---|---|
| B1 | `SITE_URL` de produção | Vercel, Production: `SITE_URL=https://www.segueovoto.com.br`, depois redeploy | valor conferido no painel; depois do B2, `/robots.txt` mostra `Sitemap: https://www.segueovoto.com.br/sitemap.xml` | valor anterior | merge da #61 |
| B2 | Merge da #61 | `gh pr merge 61 --repo AlexandreCamerini/replica --merge` | CI do `main` verde; `/robots.txt` com 200 | Instant Rollback na Vercel | B18 |
| B3 | DNS | registro.br, Alterar servidores DNS: `ns1.vercel-dns.com` e `ns2.vercel-dns.com` (`replica/runbook-dominio.md`) | `get_domain_config` com `misconfigured: false`; `www` com 200 e certificado | voltar aos servidores do Registro.br | site no domínio; B5; B8 |
| B4 | Supabase Auth | Site URL e Redirect URLs com o `www` | login completo no `www` | valores anteriores | login no domínio |
| B5 | Turnstile | hostnames `www.segueovoto.com.br` e `segueovoto.com.br` na chave de produção | widget carrega em `/entrar` | tirar os hostnames | login no domínio |
| B6 | `REVALIDATE_URL` (é **secret**, não variável: `etl.yml` e `etl-pauta.yml` leem `secrets.REVALIDATE_URL`) | `gh secret set REVALIDATE_URL --repo AlexandreCamerini/replica --body https://www.segueovoto.com.br/api/revalidate` | `gh secret list` mostra a data nova; a próxima carga revalida sem erro | valor anterior | |
| B7 | 0142 e 0144 no Supabase | `MIGRATE_ATE=0144 bash etl/deploy/prod-migrate.sh` (pendentes listadas: só 0142 e 0144) | `select count(*) from schema_migrations where filename in ('0142_drop_expenses_supplier_doc_idx.sql','0143_login_pg.sql','0144_login_codes_nonce.sql')` = 3 | `alter table login.codes drop column nonce_hash; delete from schema_migrations where filename = '0144_login_codes_nonce.sql';` | corte |
| B8 | Resend | criar o domínio no Resend; gravar os registros SPF, DKIM e DMARC na zona da Vercel (pelo painel, ou eu gravo pelo MCP com o seu "vai"); chave só de envio | domínio verificado no Resend | apagar os registros | B9 |
| B9 | Env de e-mail | `AUTH_PROVIDER_ALVO=pg bash etl/deploy/config-producao.sh` (`RESEND_API_KEY`, `AUTH_EMAIL_FROM`) | variáveis presentes em Production | `vercel env rm` | corte |
| B10 | Roles no Railway | `bash db/railway/configurar-dono.sh` | `psql` como cada role funciona | runbook §1 | ensaio |
| B11 | Firewall | `replica/firewall-regras.md`, regra 1 | o 21º pedido seguido com `Next-Action` é recusado, em qualquer caminho | desligar a regra | corte |
| B12 | Memória do Postgres do Railway | subir o limite (custo) ou provar no ensaio que 2 GB bastam sob carga | pré-voo 4 = sim | voltar o limite | corte |
| B12b | Push, PR e merge desta branch (antes do ensaio) | depois do B2: `git -C /Users/acamerini/replica push -u origin claude/pendencias-autonomas`, PR com base no `main`, merge com o CI verde | CI verde; com `MAINTENANCE=1` num Preview, aviso em `/` e em `/entrar` | fechar o PR, ou reverter o merge | B13 e B14: sem isto, `MAINTENANCE=1` em produção não faz nada e a cópia roda sem a checagem por atividade |
| B13 | Ensaio P2 | `railway-copy.sh --db civico_ensaio --refazer` e `ensaio-validar.sh` (runbook §2); `MAINTENANCE=1` num Preview | critérios do §2 e pré-voo 3 e 9 | `--refazer` de novo | corte |
| B14 | Corte P3 | `replica/runbook-railway.md` §7 (pré-voo, 9 passos, volta) | os 9 passos e 24 h de observação | volta do §7 | B15 a B17 |
| B15 | 0150 a 0158 no Railway | `replica/runbook-migracoes-producao.md`, Momento B | aceite do Momento B | coluna "Volta" | B16 |
| B16 | Executor e central `admin.` | `etl/executor-container.md`; projeto Vercel `admin.` (`replica/admin-coleta.md`, subseção 6); CNAME `admin` na zona; regra 2 do firewall | central abre em `admin.segueovoto.com.br` com TOTP | apagar o projeto e o registro | |
| B17 | Provas sem navegador | `cd web && node e2e-admin/sem-navegador.mjs` e `node e2e-admin/sem-rede-externa.mjs` (recriam `admin_coleta_c7`, que é local e sintético) | "RESULTADO: tudo passou" | n/a | evidências da central atualizadas |
| B19 | Arrumação local | primeiro atualizar o `main` do checkout principal (`git -C /Users/acamerini/replica switch main && git -C /Users/acamerini/replica pull`); depois o comando abaixo. `-d` compara com o `main` local (ou o upstream de cada branch) e recusa a que não estiver contida nele | as 61 branches da lista somem; as 20 presas a worktree continuam, de propósito | as branches continuam no remoto até apagar lá | |

## Branches locais já contidas no `origin/main`

Levantadas em 19/11/2026, sem apagar nada. Ver o fim deste arquivo, gerado na Etapa 7.

61 branches locais contidas no `origin/main` e sem worktree em uso (das 81 mergeadas, 20 estão abertas em algum worktree e ficam fora). Comando de B19, só com `-d` (recusa o que não estiver mergeado):

```bash
git -C /Users/acamerini/replica branch -d claude/actions-consumo-medido claude/amazing-ramanujan-2df536 claude/authorize-session-outside-sandbox-e8fdd9 claude/backend-audit-etl-3ab95d claude/backlog-u06-u15-ops claude/brave-elbakyan-2ad8ee claude/ci-e2e-so-web claude/crons-noturnos-inicio-janela claude/decisao-autores-lista claude/design-consent-63af20 claude/drop-indice-supplier-doc claude/epic-kowalevski-b579af claude/escolha-por-partido-d330 claude/etl-bug-052-cota-transacao claude/etl-fase1-run-record claude/etl-reposicao-janela-noturna claude/fase1-auditoria-design claude/fase1-dividas-d324 claude/fase1-jornada-eleitor claude/fase1-nav-390 claude/fase2-atos-repetidos claude/fase3-ordem-nomes claude/fase4-carregamento claude/handoff-entra-project-c08691 claude/mensagem-sessao-7d8244 claude/pacote-c-municipal-6be164 claude/pacote-d-congresso-51c417 claude/pacote-e-prova-fd3846 claude/pendencias-ab-c16c18 claude/perf-testes-upsert claude/politicometro-replica-update-5c4162 claude/prod-restore claude/promove-direcao-2 claude/promover-direcao-2 claude/quem-representa-redesign-e001f1 claude/registro-execucao-2026-11 claude/replica-data-flow-addb49 claude/replica-skill-diff-3e9942 claude/revisao-final-5f4bd0 claude/segue-o-voto-d2 claude/segue-voto-plano-execucao-7a85ac claude/sv-sigo-httponly claude/topo-desktop claude/topo-desktop-fecho claude/vanity-engineering-review-pr-merge-85a26a claude/vigia-fora-do-actions fix33-datas worktree-agent-a374d0e188a5e00db worktree-agent-a380f7810cc9e7034 worktree-agent-a419c630b3beb4e26 worktree-agent-a74bbb4072e08d880 worktree-agent-a7ee4bba60429e725 worktree-agent-a8a285e5a64fc3dfd worktree-agent-aa31e4e49ccf16b2c worktree-agent-aa57ad2412582ed9b worktree-agent-ab8523fcf50d2b95f worktree-agent-aba6ec04f9dac57a7 worktree-agent-abfc4485f06ed84ae worktree-agent-ad59b78fab5803ba7 worktree-agent-ad6bc5fe6d724eed3 worktree-agent-aeb1ab1b172749a46 
```

## F4 · central publicada contra o `civico_ensaio` (sessão autônoma, 19/11/2026)

Pedido: publicar a central num projeto Vercel próprio, ligada ao `civico_ensaio`, com o dono entrando por código e TOTP. O hook desta sessão impediu perguntar e mandou não executar nada irreversível (publicar, push, gasto). Roteiro e comandos: `replica/runbook-central.md`. Branch `claude/f4-central-ensaio-46fbc4`, local.

| # | Decisão | Opção escolhida | Motivo | Como desfazer |
|---|---|---|---|---|
| D-F4-1 | Central no alias `*.vercel.app` enquanto o DNS não resolve | Código aceita `ADMIN_HOST_PROVISORIO` (um host exato `<nome>.vercel.app`, só no modo produção, somado ao oficial). Vale para a trava de Host, a origem do CSRF e o hostname do Turnstile, todos lendo uma fonte só (`hostsDaCentralProducao`). **Desligado por padrão**: ligar é a etapa `alias` do script, que pede a confirmação do dono | A restrição proíbe afrouxar a trava sem confirmação. Sem a variável, o comportamento é idêntico ao anterior (teste). Risco ao ligar: alias público e adivinhável, e a barreira passa a ser só o login | não definir a variável, ou reverter o commit |
| D-F4-2 | Migrações 0150–0158 e role `admin_central` no `civico_ensaio` | Não executar. `db/railway/central-ensaio.sh` pronto: confere `current_database()` e o `current_user` antes de cada escrita, recusa pendentes diferentes das nove e registra os horários | A sessão não alcança o Railway. Escrita em banco compartilhado fica com o dono, e o estado do ensaio P2 não foi confirmado | "Para desfazer" de cada migração; `alter role admin_central nologin` |
| D-F4-3 | Projeto Vercel `segueovoto-admin` | Não criar. `web/scripts/central-vercel.sh` pronto: link numa cópia isolada de `web/` (o `.vercel` do site nunca é lido), `--project` explícito, só Production, `replica` recusado | Publicar é irreversível pela regra, e o MCP da Vercel não está autenticado | apagar o projeto |
| D-F4-4 | Como o código chega à Production da central | Deploy por CLI a partir do checkout do branch. Projeto **não ligado ao Git** | Não depende de merge nem de push (que a regra proíbe). Um push na `main` não publica a central | ligar o Git depois do merge (Root Directory `web`) |
| D-F4-5 | `vercel.json` (cron do vigia) | Fora da cópia publicada da central | Na central o cron daria 404 toda noite | n/a |
| D-F4-6 | Turnstile | Widget novo da central, não o do site | A central não pode receber variável de Production do site, e o token tem de ser resolvido num host da central | n/a |
| D-F4-7 | Remetente | `onboarding@resend.dev` | Só entrega ao dono da conta Resend. Serve para o primeiro acesso, não para produção | trocar `AUTH_EMAIL_FROM` após verificar o domínio |
| D-F4-8 | `admin_central` | LOGIN com senha gerada (stdin, nunca em argv), `connection limit 5`, `statement_timeout` 20s e `idle_in_transaction` 30s só no `civico_ensaio` | Menor privilégio. Os grants vêm das migrações | `alter role admin_central nologin` |

Pendências do dono, em ordem: §2 do runbook (banco), §3 (Vercel e Turnstile), §4 (decidir o alias), §5 (domínio), §6 (primeiro acesso e TOTP), push e PR.

Revisão independente da F4 (subagente Opus): nenhum achado alto. Os médios e baixos foram todos corrigidos neste lote, sem pendência nova:
- **M1:** o LOGIN do `admin_central` é de cluster. A etapa `role` lista os databases em que ele conectaria e pede confirmação.
- **M2:** a senha sai do log do servidor (`log_statement` e `log_min_error_statement` locais).
- **M3:** a conferência de privilégio passou a ser efetiva: `has_*_privilege`, membership e SECURITY DEFINER.
- **M4:** no corte, `central-ensaio.sh --db civico` substitui o `prod-migrate.sh`.
- **Baixos:**
  - nome do cookie e TOTP sem QR no runbook;
  - `env ls --environment`;
  - `project create` e `framework: nextjs`;
  - Turnstile com o host exato;
  - comentários da trava;
  - deploy só do commit (`git archive`);
  - senha gravada antes de trocar e LOGIN reaplicado;
  - `tudo` aborta se a migração for recusada;
  - chave do Resend própria.

Fica em aberto só a L12: se a Deployment Protection Standard deixa o alias de produção aberto. A etapa `fumaca` confere isso.

Atualização de 20/11/2026: `admin.segueovoto.com.br` está no ar no `segueovoto-admin`. O DNS está na Vercel (NS `vercel-dns.com`), e o domínio foi verificado na hora. A D-F4-1 fica sem uso: `ADMIN_HOST_PROVISORIO` nunca foi cadastrada, o código opt-in fica desligado e a etapa `alias` saiu do `tudo`. O widget Turnstile da central tem de ter `admin.segueovoto.com.br` como hostname, e só ele.
