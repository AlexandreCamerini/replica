# Coletor D338 · subir para produção (passo a passo do dono)

Branch: `claude/coletor-ux-review-93a2b1` (HEAD `b3c0512` ou posterior). Verificação antes de subir: `replica/coletor-relato.md`.

Quem executa: você. O sandbox da sessão bloqueia push e rede para Railway e Vercel, e a ordem exige a 0159 (passkey), que está em outro branch (`claude/f4-central-ensaio-46fbc4`) e ainda não foi mesclada no `main` (`c6eac57`).

O que muda no ar:
- **Banco:** 18 migrações novas (0160 a 0197), todas aditivas, salvo a troca do check de status de `ingest_runs` (ganha `bloqueado`).
- **ETL** (GitHub Actions e launchd do Mac): portões, cadastro, agenda que pula fonte suspensa, normalização. Muda o código de saída 3 e o momento do revalidate.
- **Central** (`admin.segueovoto.com.br`, projeto Vercel `segueovoto-admin`): console novo.
- **Site público** (`www`): sem mudança visível. Só o bloco `SOURCE_META` de `web/src/lib/sources.ts`, agora gerado, com os mesmos valores.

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
