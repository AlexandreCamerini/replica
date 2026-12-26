Traz para a main o procedimento de deploy da central, que so existia em branches: `web/scripts/central-deploy.sh`, `web/scripts/manifestos-rotas-central.mjs` (identico ao do deploy de 20/11, commit eee2a94) e `replica/runbook-central-deploy.md`.

Por que: o projeto segueovoto-admin nao tem build proprio; deploy da raiz ou de web/ sem o vercel.json da central sai em 5 s e responde 404 da plataforma em todas as rotas (aconteceu em 28/11).

O script monta uma copia limpa de web/ de um commit, grava o vercel.json, liga ao projeto, publica, testa com `vercel curl` e so entao pergunta se promove. Nao mexe em variavel de ambiente, dominio nem no site. Tem `--seco` (monta e confere, nao chama a Vercel).

Testado: `--seco` monta 506 arquivos com o vercel.json certo. O deploy de verdade nao foi rodado por este script (so os mesmos passos, a mao, em 28/11).
