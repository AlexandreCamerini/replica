#!/usr/bin/env bash
# Diagnóstico SÓ DE LEITURA do banco da central, com as credenciais do admin_central. Responde: o banco está no estado que a central com passkey (0159 origem + 0161 passkey) exige, e qual regra recusa quando o cadastro dá 42501?
# Não grava nada: o único "insert" roda dentro de uma transação que é DESFEITA (rollback) para o Postgres dizer, na mensagem, qual regra recusa.
# Nunca mostra senha nem e-mail: só host:porta/banco, contagens e nomes de objetos.
# Uso: bash web/scripts/central-diagnostico.sh        (variável ROLES: arquivo de credenciais; padrão ~/.config/segueovoto/railway-roles.env)
set -uo pipefail
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"
[[ -f "$ROLES" ]] || { echo "ERRO: não achei $ROLES" >&2; exit 1; }
URL="$(grep '^admin_central_URL=' "$ROLES" | head -1 | cut -d= -f2-)"
[[ -n "$URL" ]] || { echo "ERRO: admin_central_URL ausente" >&2; exit 1; }
PSQL="$(command -v psql || true)"
[[ -n "$PSQL" ]] || for c in /opt/homebrew/opt/postgresql@17/bin/psql /opt/homebrew/bin/psql /usr/local/bin/psql; do [[ -x "$c" ]] && PSQL="$c" && break; done
[[ -n "$PSQL" ]] || { echo "ERRO: não achei o psql" >&2; exit 1; }
q() { "$PSQL" "$URL" -X -q -P pager=off -v ON_ERROR_STOP=0 "$@" 2>&1; }

echo "== banco: $(sed -E 's#^[^@]*@##; s#\?.*$##' <<<"$URL")"
echo "== 1. quem sou eu"
q -c "select current_user as usuario, current_database() as banco, (select rolsuper from pg_roles where rolname = current_user) as superusuario"
echo "== 2. versão do gatilho do fator (0158 tem a regra 'sessoes_desde só avança'; a 0157 não)"
q -c "select position('sessoes_desde só avança' in p.prosrc) > 0 as gatilho_da_0158, to_regclass('login.central_envios_origem') is not null as tem_tabela_0159, to_regclass('login.central_passkeys') is not null as tem_tabela_0161_passkey, exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'adm_admins' and column_name = 'passkey_cadastro_ate') as tem_janela_de_cadastro from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'login' and p.proname = 'central_fator_protege'"
echo "== 3. privilégios do admin_central (central_fatores: só ler, TOTP aposentado; passkeys, desafios e sessões: ler + escrever por coluna)"
q -c "select has_table_privilege(current_user, 'login.central_passkeys', 'select') as ler_passkeys, has_any_column_privilege(current_user, 'login.central_passkeys', 'insert') as cadastra_passkey, has_column_privilege(current_user, 'login.central_passkeys', 'counter', 'update') as atualiza_contador, has_any_column_privilege(current_user, 'login.central_passkey_desafios', 'insert') as grava_desafio, has_any_column_privilege(current_user, 'login.central_sessoes', 'insert') as grava_sessoes"
q -c "select has_schema_privilege(current_user, 'login', 'usage') as usa_schema, has_table_privilege(current_user, 'login.central_fatores', 'select') as ler, has_table_privilege(current_user, 'login.central_fatores', 'insert') as inserir, has_table_privilege(current_user, 'login.central_fatores', 'update') as atualizar"
echo "== 4. dono da tabela e gatilhos"
q -c "select pg_get_userbyid(c.relowner) as dono, c.relrowsecurity as rls_ligada from pg_class c where c.oid = 'login.central_fatores'::regclass"
q -c "select tgname as gatilho from pg_trigger where tgrelid = 'login.central_fatores'::regclass and not tgisinternal order by 1"
echo "== 5. linhas já existentes em central_fatores (sem e-mail)"
q -c "select count(*) as linhas, count(verificado_em) as verificadas, count(sessoes_desde) as com_sessoes_desde, count(ultimo_passo) as com_ultimo_passo from login.central_fatores"
echo "== 6. ensaio (DESFEITO): grava um desafio de passkey (esperado OK) e tenta o fator antigo (esperado 42501: TOTP aposentado)"
"$PSQL" "$URL" -X -q -P pager=off -v ON_ERROR_STOP=0 <<'SQL' 2>&1
begin;
insert into login.central_passkey_desafios (email, nonce_hash, desafio, tipo, expira_em) values ('diagnostico@exemplo.invalid', 'x', 'x', 'entrada', now() + interval '5 minutes');
select 'OK: o insert de um desafio de passkey passa' as resultado;
rollback;
begin;
insert into login.central_fatores (email, segredo_cifrado, criado_em) values ('diagnostico@exemplo.invalid', 'x', now());
rollback;
SQL
echo "== fim (nada foi gravado)"
