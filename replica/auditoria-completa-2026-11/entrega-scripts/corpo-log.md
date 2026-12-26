O log de erro da entrada da central mostrava `e.name`, que o build minificado troca por uma letra (`sendCode: f`). Agora mostra `code <SQLSTATE>` (ex.: `42501`, `53300`), nunca a mensagem.

Muda so `web/src/lib/admin/entrada.ts` (a central). Nao e publicado pelo merge. Testes: unit web 426, tsc.
