Traz para a `main` o procedimento de publicar a central, que so existia em branches antigas: `web/scripts/central-deploy.sh`, `central-m12.sh` (um comando, com volta automatica), `central-diagnostico.sh` (so leitura), `central-grants.sh`, `manifestos-rotas-central.mjs` (identico ao do deploy de 20/11) e `replica/runbook-central-deploy.md`.

Por que: em 28/11/2026 tres deploys da central sairam em 404 da plataforma por falta do `vercel.json` da central (o projeto nao tem build proprio), e o login ficou fora por grants ausentes no `civico_ensaio`.

O merge nao publica nada: a central nao esta ligada ao Git. Nenhum script mexe em variavel de ambiente, dominio ou no site; nenhum mostra senha (so host:porta/banco).

Testes: `central-deploy.sh --seco` monta 506 arquivos; `central-m12.sh --so-banco`, `central-diagnostico.sh` e `central-grants.sh` rodados contra Postgres local (com e sem a 0159, com e sem o grant). A parte da Vercel de `central-m12.sh` nao foi exercitada.
