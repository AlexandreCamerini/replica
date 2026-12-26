O login da central deu 404 em 28/11/2026 porque a conferencia de identidade falhou com SQLSTATE 53300 (o banco do Supabase, max_connections 60, ficou sem conexao livre). O pool do admin_central passa de 3 para 2 conexoes e o idle_timeout de 20 para 5 s: cada instancia serverless devolve a conexao mais rapido.

Efeito modesto: reduz a pegada, nao elimina o teto de 60. A central nao e publicada pelo merge (nao esta ligada ao Git): so muda no proximo deploy, pelo `web/scripts/central-deploy.sh`.

Testes: unit web 426, tsc.
