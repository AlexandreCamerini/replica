# Coletor D338 · subir para produção (passo a passo do dono)

Branch: `claude/coletor-ux-review-93a2b1` (HEAD `b3c0512` ou posterior). Verificação antes de subir: `replica/coletor-relato.md`.

Quem executa: você. O sandbox da sessão bloqueia push e rede para Railway e Vercel, e a ordem exige a 0159 (passkey), que está em outro branch (`claude/f4-central-ensaio-46fbc4`) e ainda não foi mesclada no `main` (`c6eac57`).

O que muda no ar:
- **Banco:** 18 migrações novas (0160 a 0197), todas aditivas, salvo a troca do check de status de `ingest_runs` (ganha `bloqueado`).
- **ETL** (GitHub Actions e launchd do Mac): portões, cadastro, agenda que pula fonte suspensa, normalização. Muda o código de saída 3 e o momento do revalidate.
- **Central** (`admin.segueovoto.com.br`, projeto Vercel `segueovoto-admin`): console novo.
- **Site público** (`www`): sem mudança visível. Só o bloco `SOURCE_META` de `web/src/lib/sources.ts`, agora gerado, com os mesmos valores.

## Automático: `etl/deploy/d338-subir.sh`

Executa os passos 3 a 8 abaixo (backup, migrações, seed, conferência, central, verificação) numa só chamada. Os passos 1 e 2 (push, PR, mesclar a passkey, Playwright) continuam seus.

```bash
bash etl/deploy/d338-subir.sh --simular     # só confere: conexão, estado e pendentes. Não altera nada.
bash etl/deploy/d338-subir.sh               # sobe de verdade, com 2 portões digitados
```

Como se comporta:
- **Pede a URI da produção oculta** (role `civico_etl`, database `civico`). Ela vai só para um `PGPASSFILE` temporário 0600, apagado ao sair; não aparece em argv, log nem arquivo.
- **Recusa** (e para) se: há alteração sem commit; a 0159 (passkey) não está aplicada nem pendente; há migração pendente anterior à 0159 (siga `replica/runbook-migracoes-producao.md` antes); há run `running` em `ingest_runs`; o banco é local.
- **Backup** pelo `db/railway/backup-launchd.sh run` (`pg_dump -Fc` conferido com `pg_restore --list`), com cópia `pre-d338-*.dump` fora da rotação diária.
- **Portão 1:** digitar `APLICAR civico` antes de migrar. **Portão 2:** digitar `DEPLOY central` antes do deploy da central.
- **Migrações** com `db/migrate.sh` (como `civico_etl` quando o role existe), uma transação por arquivo; depois confere a última migração e 14 tabelas novas.
- **Seed** (`civico-etl seed`) e conferência (`civico-etl check` e `run-due --dry-run`). Invariante quebrada pede confirmação para seguir.
- **Se falhar no meio**, para, diz o que já foi aplicado e como retomar: `--desde N` (3 a 8). Os estágios de leitura sempre rodam, e migração já aplicada é pulada.
- **Deploy da central** só roda se `web/scripts/central-vercel.sh` existir (vem com o branch da passkey); senão, lista como pendência manual. `--sem-central` pula o estágio.
- **Log** (sem segredo) em `~/Library/Logs/civico-d338-subir.log`.

Ensaiado contra um banco local descartável, ponta a ponta (backup, 17 migrações, seed, check, falha e retomada). **Não** foi rodado contra a produção, e o deploy da central não foi exercitado (o script dele não existe neste checkout).

## Ordem (não inverta)

1. **Push e PR dos dois branches.**
   ```bash
   git push -u origin claude/f4-central-ensaio-46fbc4
   git push -u origin claude/coletor-ux-review-93a2b1
   ```
   Mescle primeiro a passkey (0159). Depois rebase este branch sobre o `main`. As migrações daqui começam em 0160, sem colisão. Espere conflito só em `replica/decisions.md` e `DECISIONS.md`: mantenha os dois lados (a D337 é da passkey, a D338 é deste trabalho).

2. **CI verde no PR.** O CI roda o ETL e a web. O Playwright da central **nunca rodou**: rode antes de publicar, com banco semeado e o executor ligado.
   ```bash
   cd web && ADMIN_CENTRAL=1 NEXT_DIST_DIR=.next-admin-local npx next build
   cd web && ADMIN_CENTRAL=1 NEXT_DIST_DIR=.next-admin-local ADMIN_DATABASE_URL='postgres://admin_central:<senha local>@localhost:54329/<banco>' npx playwright test -c playwright.admin.config.ts
   ```

3. **Backup do banco de produção** antes de qualquer migração (`db/railway/runbook-railway.md` e `db/railway/backup-launchd.sh`).

4. **Migrações em produção**, nesta ordem e sem intervalo entre elas, pelo procedimento do `db/railway/runbook-migracoes-producao.md` (para a central, `central-ensaio.sh --db civico migrar`, do branch da passkey):
   `0159`, `0160`, `0165–0167`, `0170–0173`, `0175`, `0180–0181`, `0185–0186`, `0190`, `0195–0197`.
   - As `ref_*` (0170–0173) **antes** do código novo: o `check` quebra com `UndefinedTable` sem elas.
   - A 0175 **antes** do deploy da central: sem ela a Revisão cai em `erro_leitura`.

5. **Projetar o cadastro e o dicionário** (preenche `cad_*` e `cad_colunas`; sem isto as telas Fontes e Dicionário ficam vazias):
   ```bash
   cd etl && ETL_DATABASE_URL=<URL de escrita do ETL em produção> uv run civico-etl seed
   ```

6. **Código do ETL.** O GitHub Actions usa o `main` e já pega ao mesclar. No Mac, atualize o checkout do launchd (o agente do SAPL roda código antigo até lá: D274).

7. **Central.**
   ```bash
   bash web/scripts/central-vercel.sh deploy
   ```
   (script do branch da passkey, deploy por CLI a partir de `git archive HEAD web`). Confira `/admin/fontes`, `/admin/execucoes`, `/admin/dicionario` e `/admin/revisao`.

8. **Conferência no ar.**
   ```bash
   civico-etl check          # invariantes lendo as ref_*
   civico-etl publicar       # sai 0 se passam; 3 se retém o revalidate
   ```
   Veja a primeira `run-due` depois do deploy (sai 0 ou 2; nunca 3, que é de `publicar`). Um run `bloqueado` em `ingest_runs` é o portão funcionando: veja `col_etapas` e `col_deltas` antes de usar `--forcar-delete` ou `--aceitar-volume`.

## Reversão

- **Código:** reverter o merge. O ETL novo tolera banco sem as migrações (`portao.tem_portao`, `estado_dos_conjuntos`), exceto o `check`, que exige as `ref_*`.
- **Banco:** as migrações são aditivas; `drop` das tabelas `cad_*`, `col_*`, `ref_*`, `adm_pedidos_fonte` e `adm_alertas_referencia` desfaz. A única que mexe em objeto existente é o check de status de `ingest_runs` (0160): para voltar, recrie o check sem `bloqueado`, depois de converter os runs `bloqueado` para `failed`.

## O que continua aberto e não bloqueia a subida

- Exposição de dado pessoal que **já existe hoje**, sem piorar com esta entrega: `expenses.supplier_doc`, `expenses.supplier_name`, `campaign_finance_entries.counterpart_doc`, `sanctions.name` (relato, seção 4).
- Pendências de comportamento em `replica/decisions.md` (D338.15): `parlamento.extras` só na fonte `camara`; bloqueio que aborta a tarefa inteira em `ale.todas`, `sancoes.cgu` e `tse.contas`.
