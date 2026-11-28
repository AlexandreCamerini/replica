#!/usr/bin/env bash
# Diagnóstico SÓ DE LEITURA do banco da central, com as credenciais do admin_central. Responde: por que o cadastro do autenticador (login.central_fatores) dá 42501?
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
q -c "select position('sessoes_desde só avança' in p.prosrc) > 0 as gatilho_da_0158, to_regclass('login.central_envios_origem') is not null as tem_tabela_0159 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'login' and p.proname = 'central_fator_protege'"
echo "== 3. privilégios do admin_central em login.central_fatores"
q -c "select has_schema_privilege(current_user, 'login', 'usage') as usa_schema, has_table_privilege(current_user, 'login.central_fatores', 'select') as ler, has_table_privilege(current_user, 'login.central_fatores', 'insert') as inserir, has_table_privilege(current_user, 'login.central_fatores', 'update') as atualizar"
echo "== 4. dono da tabela e gatilhos"
q -c "select pg_get_userbyid(c.relowner) as dono, c.relrowsecurity as rls_ligada from pg_class c where c.oid = 'login.central_fatores'::regclass"
q -c "select tgname as gatilho from pg_trigger where tgrelid = 'login.central_fatores'::regclass and not tgisinternal order by 1"
echo "== 5. linhas já existentes em central_fatores (sem e-mail)"
q -c "select count(*) as linhas, count(verificado_em) as verificadas, count(sessoes_desde) as com_sessoes_desde, count(ultimo_passo) as com_ultimo_passo from login.central_fatores"
echo "== 6. ensaio do cadastro (DESFEITO): a mensagem abaixo diz qual regra recusa"
"$PSQL" "$URL" -X -q -P pager=off -v ON_ERROR_STOP=0 <<'SQL' 2>&1
begin;
insert into login.central_fatores (email, segredo_cifrado, criado_em) values ('diagnostico-m12@exemplo.invalid', 'x', now());
select 'OK: o insert de um fator novo passa' as resultado;
rollback;
SQL
echo "== fim (nada foi gravado)"
