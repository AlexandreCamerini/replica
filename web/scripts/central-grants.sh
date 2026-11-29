#!/usr/bin/env bash
# Reaplica, no banco da central, os grants do admin_central que as migrações 0157, 0159 (origem, M12) e 0161 (passkey, D337) definem (idempotente: repetir não muda nada).
# Motivo (28/11/2026): num build de TOTP, o admin_central tinha só SELECT em login.central_fatores e o cadastro dava 42501. Com a passkey (D337) isso é o ESTADO CERTO: a 0161 tira
# INSERT/UPDATE de central_fatores (TOTP aposentado) e este script NÃO os devolve.
# Concede SÓ o que as migrações já mandam: usage no schema login; select/insert/update em central_codigos; select em central_fatores; select/insert em central_envios_origem; passkey: select nas três tabelas e insert/update POR COLUNA (as mesmas listas da 0161). Nada de delete. Idempotente.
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

RESUMO="select t.tabela, has_table_privilege('admin_central', 'login.' || t.tabela, 'select') as ler, has_table_privilege('admin_central', 'login.' || t.tabela, 'insert') as inserir, has_table_privilege('admin_central', 'login.' || t.tabela, 'update') as atualizar, has_table_privilege('admin_central', 'login.' || t.tabela, 'delete') as apagar from (values ('central_codigos'), ('central_fatores'), ('central_envios_origem'), ('central_passkeys'), ('central_passkey_desafios'), ('central_sessoes')) t(tabela) order by 1"

echo "== banco: $(sed -E 's#^[^@]*@##; s#\?.*$##' <<<"$DONO")"
[[ "$(q -At -c "select to_regclass('login.central_passkeys') is not null")" == t ]] || { echo "ERRO: login.central_passkeys não existe: aplique a 0161 antes (db/railway/central-ensaio.sh migrar)" >&2; exit 1; }
echo "== antes"; q -c "$RESUMO"
read -r -p "Reaplicar os grants da 0157, 0159 e 0161 para o admin_central neste banco? [s/N] " r
[[ "$r" == [sSyY] ]] || { echo "abortado, nada mudou"; exit 0; }
q <<'SQL'
begin;
grant usage on schema login to admin_central;
grant select, insert, update on login.central_codigos to admin_central;
grant select on login.central_fatores to admin_central;
revoke insert, update on login.central_fatores from admin_central;  -- 0161: TOTP aposentado
grant select, insert on login.central_envios_origem to admin_central;
revoke all on login.central_passkeys, login.central_passkey_desafios, login.central_sessoes from admin_central;  -- converge para a 0161: depois só o que vem abaixo
grant select on login.central_passkeys, login.central_passkey_desafios, login.central_sessoes to admin_central;
grant insert (credential_id, email, public_key, counter, transports, criado_em) on login.central_passkeys to admin_central;
grant update (counter, ultimo_uso) on login.central_passkeys to admin_central;
grant insert (email, nonce_hash, desafio, tipo, expira_em) on login.central_passkey_desafios to admin_central;
grant update (nonce_hash, desafio, tipo, expira_em) on login.central_passkey_desafios to admin_central;
grant insert (email, sessoes_desde) on login.central_sessoes to admin_central;
grant update (sessoes_desde) on login.central_sessoes to admin_central;
commit;
SQL
echo "== depois"; q -c "$RESUMO"
echo "Esperado: central_codigos = ler/inserir/atualizar; central_fatores = só ler; central_envios_origem = ler e inserir; central_passkeys, central_passkey_desafios e central_sessoes = ler (o escrever é por coluna, conferido por etl/tests/test_admin_grants.py); apagar sempre falso."
echo "Agora rode: bash web/scripts/central-diagnostico.sh   (o bloco 6 deve dizer OK) e tente a entrada com a passkey de novo."
