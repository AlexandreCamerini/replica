# Ensaio do D338 no Railway `civico_ensaio` (com a passkey)

Branch local de ensaio: `ensaio/d338-passkey` = D338 + passkey (D337) mesclados, sem push. Não é o branch do PR. O ensaio roda no `civico_ensaio` (cópia da produção, no Railway), nunca no `civico` nem no Supabase.

## Antes (verificado na sessão)

- 67 migrações aplicam do zero com a `0159` no meio.
- Suíte do ETL nesse branch: 1784 passam, nenhum falha.
- Web: `tsc` limpo, `eslint` sem erro, build de produção da central com exit 0 (`entrar`, `fontes` e `revisao` presentes). Testes unitários: 483 passam numa cópia completa do repositório; a única falha nessa cópia é o diferencial TS = Python, que precisa do `etl/.venv` e passa no worktree real. No worktree real, só falha `admin-passkey.test.ts`, que precisa do módulo `@simplewebauthn/*` (rode `npm ci` em `web/`).

## Ordem

Preparação, uma vez, no seu terminal:

```bash
cd /Users/acamerini/replica/.claude/worktrees/design-consent-63af20
git switch ensaio/d338-passkey
(cd web && npm ci)
```

A URI do role `civico_etl` do ensaio está em `~/.config/segueovoto/railway-roles.env`. Para colar sem ver a senha na tela, copie para a área de transferência e cole no prompt oculto do script:

```bash
grep '^civico_etl_URL=' ~/.config/segueovoto/railway-roles.env | cut -d= -f2- | pbcopy
```

1. **Só leitura primeiro**, sem alterar nada:
   ```bash
   bash db/railway/central-ensaio.sh verificar
   bash etl/deploy/d338-subir.sh --simular
   ```
   Sem a `0159` aplicada, o segundo pede para aplicá-la antes: é o passo 2.

2. **Passkey: aplica só a `0159`** (o login por TOTP da central de ensaio para de funcionar até o passo 4):
   ```bash
   bash db/railway/central-ensaio.sh migrar
   ```

3. **D338: backup, 17 migrações, seed, conferência e deploy da central** (a central já sai com a passkey e o console novo). Digite `APLICAR civico_ensaio` e depois `DEPLOY central` quando pedir:
   ```bash
   bash etl/deploy/d338-subir.sh
   ```
   Para a primeira vez só com o banco, sem tocar na central: acrescente `--sem-central` e faça o deploy no passo 4.

4. **Reabrir o cadastro da passkey**, logo depois do deploy (a janela dura 30 min). Pode rodar numa segunda aba enquanto o script espera no estágio 8:
   ```bash
   bash db/railway/central-ensaio.sh reabrir
   ```

5. **Primeiro login** em https://admin.segueovoto.com.br/admin/entrar: código por e-mail e "Cadastrar passkey". Ainda não foi provado com autenticador físico real.

6. **Conferir no console:** Visão geral, Fontes, Execuções, Dicionário e Revisão carregam sem erro; Fontes mostra 21 fontes; o Dicionário mostra cerca de 846 colunas.

## O que observar

- `civico-etl check` no ensaio usa dado real: se aparecer invariante quebrada, veja se já existia antes (a mesma falha na produção atual).
- Um run `bloqueado` em `ingest_runs` é o portão funcionando. Veja `col_etapas` e `col_deltas` antes de usar `--forcar-delete` ou `--aceitar-volume`.
- O ensaio não roda a agenda: nenhum ETL de produção aponta para o `civico_ensaio`.

## Se algo falhar

- O script para, diz o que já foi aplicado e como retomar: `bash etl/deploy/d338-subir.sh --desde N`.
- O backup `pre-d338-*.dump` fica em `~/Backups/segueovoto/`.
- Reverter o deploy da central: promover o deploy anterior no painel da Vercel (projeto `segueovoto-admin`).

## Depois do ensaio

Se passar, o caminho real é o do `replica/coletor-deploy.md`: mesclar a passkey, mesclar o D338, fazer o corte para o Railway (`runbook-railway.md` §7) e rodar o script contra o `civico`.
