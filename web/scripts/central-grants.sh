#!/usr/bin/env bash
# Reaplica, no banco da central, os grants do admin_central que as migrações 0157 e 0159 definem (idempotente: repetir não muda nada).
# Motivo (28/11/2026): no civico_ensaio o admin_central tinha só SELECT em login.central_fatores; o cadastro do autenticador dava 42501.
# Concede SÓ o que a migração já manda: usage no schema login; select/insert/update em central_codigos e central_fatores; select/insert em central_envios_origem. Nada de delete.
# Usa a URI do dono (civico_etl) do arquivo de credenciais, sem mostrá-la. Mostra os privilégios antes e depois.
# Uso: bash web/scripts/central-grants.sh        (ROLES: padrão ~/.config/segueovoto/railway-roles.env)
set -euo pipefail
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"
[[ -f "$ROLES" ]] || { echo "ERRO: não achei $ROLES" >&2; exit 1; }
DONO="$(grep '^civico_etl_URL=' "$ROLES" | head -1 | cut -d= -f2-)"
[[ -n "$DONO" ]] || { echo "ERRO: civico_etl_URL ausente em $ROLES" >&2; exit 1; }
PSQL="$(command -v psql || true)"
[[ -n "$PSQL" ]] || for c in /opt/homebrew/opt/postgresql@17/bin/psql /opt/homebrew/bin/psql /usr/local/bin/psql; do [[ -x "$c" ]] && PSQL="$c" && break; done
[[ -n "$PSQL" ]] || { echo "ERRO: não achei o psql" >&2; exit 1; }
q() { "$PSQL" "$DONO" -X -q -P pager=off -v ON_ERROR_STOP=1 "$@"; }

RESUMO="select t.tabela, has_table_privilege('admin_central', 'login.' || t.tabela, 'select') as ler, has_table_privilege('admin_central', 'login.' || t.tabela, 'insert') as inserir, has_table_privilege('admin_central', 'login.' || t.tabela, 'update') as atualizar, has_table_privilege('admin_central', 'login.' || t.tabela, 'delete') as apagar from (values ('central_codigos'), ('central_fatores'), ('central_envios_origem')) t(tabela) order by 1"

echo "== banco: $(sed -E 's#^[^@]*@##; s#\?.*$##' <<<"$DONO")"
echo "== antes"; q -c "$RESUMO"
read -r -p "Reaplicar os grants da 0157 e da 0159 para o admin_central neste banco? [s/N] " r
[[ "$r" == [sSyY] ]] || { echo "abortado, nada mudou"; exit 0; }
q <<'SQL'
begin;
grant usage on schema login to admin_central;
grant select, insert, update on login.central_codigos to admin_central;
grant select, insert, update on login.central_fatores to admin_central;
grant select, insert on login.central_envios_origem to admin_central;
commit;
SQL
echo "== depois"; q -c "$RESUMO"
echo "Esperado: central_codigos e central_fatores = ler/inserir/atualizar verdadeiros; central_envios_origem = ler e inserir; apagar sempre falso."
echo "Agora rode: bash web/scripts/central-diagnostico.sh   (o bloco 6 deve dizer OK) e tente o cadastro do autenticador de novo."
