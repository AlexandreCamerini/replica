#!/usr/bin/env bash
# F4: prepara o database do ensaio (civico_ensaio, Railway) para a central de administração (replica/runbook-central.md). Interativo, idempotente, nada de segredo em argv.
#   migrar    -> 0150..0158 como civico_etl (URI de ~/.config/segueovoto/railway-roles.env). Recusa se as pendentes não forem EXATAMENTE essas nove.
#   role      -> admin_central LOGIN + senha gerada + connection limit 5 + timeouts no database (precisa da URI de superusuário, lida do `railway variables`).
#   admin     -> primeiro admin em adm_admins, como civico_etl (o dono da tabela; o admin_central só lê).
#   verificar -> só leitura: migrações, donos, tabelas, privilégios do admin_central, admins.
# Toda etapa confere current_database() = civico_ensaio e o current_user esperado ANTES de escrever, imprime os dois e grava o horário em $LOG (sem segredo).
# Uso: bash db/railway/central-ensaio.sh migrar|role|admin|verificar|tudo
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/db/railway/lib-uri.sh"
DB=civico_ensaio   # fixo de propósito: este script nunca escreve em civico, mydata, casacheia, postgres nem railway
ETAPA="${1:-}"
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"
LOG="${LOG:-$HOME/.config/segueovoto/central-ensaio.log}"
ESPERADAS="0150_admin_coleta.sql 0151_admin_coleta_colisoes.sql 0152_admin_coleta_endurece.sql 0153_admin_central.sql 0154_admin_central_criado_em.sql 0155_admin_central_criado_relogio.sql 0156_admin_admins.sql 0157_login_central.sql 0158_login_endurece.sql"

[[ -t 0 ]] || { echo "Rode num terminal interativo." >&2; exit 1; }
command -v psql >/dev/null && command -v openssl >/dev/null || { echo "faltam psql ou openssl" >&2; exit 1; }
mkdir -p "$(dirname "$LOG")"; chmod 700 "$(dirname "$LOG")"; touch "$LOG"; chmod 600 "$LOG"
PGDIR="$(mktemp -d "${TMPDIR:-/tmp}/central-ensaio.XXXXXX")"; chmod 700 "$PGDIR"; trap 'rm -rf "$PGDIR"' EXIT
: > "$PGDIR/pgpass"; chmod 600 "$PGDIR/pgpass"; export PGPASSFILE="$PGDIR/pgpass"
ask_yes() { local a; read -r -p "$1 [s/N] " a; [[ "$a" == [sSyY] ]]; }
registra() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG"; }

# prepara URI sem senha (senha no .pgpass) e confere o database pelo caminho da URI antes de conectar
prepara() {
  local full="$1"
  [[ "$(uri db "$full")" == "$DB" ]] || { echo "a URI não aponta para o database $DB: recuso" >&2; exit 1; }
  full="$(secure "$full")"
  uri pgpass "$full" >> "$PGDIR/pgpass"
  uri nopass "$full"
}
# confere, NO SERVIDOR, database e role; imprime os dois. $1 = URI, $2 = role esperado (ou "superusuario")
confere() {
  local url="$1" quer="$2" linha db user sup
  linha="$(psql "$url" -X -At -F '|' -c "select current_database(), current_user, (select rolsuper from pg_roles where rolname = current_user)")"
  IFS='|' read -r db user sup <<<"$linha"
  echo "   conectado: current_database()=$db current_user=$user superusuario=$sup"
  [[ "$db" == "$DB" ]] || { echo "   current_database() não é $DB: nada escrito" >&2; exit 1; }
  if [[ "$quer" == superusuario ]]; then [[ "$sup" == t ]] || { echo "   esperado superusuário" >&2; exit 1; }
  else [[ "$user" == "$quer" && "$sup" == f ]] || { echo "   esperado $quer (não superusuário)" >&2; exit 1; }; fi
  [[ "$(psql "$url" -X -At -c "select shobj_description(oid,'pg_database') from pg_database where datname = current_database()")" == segueovoto ]] \
    || { echo "   o database não tem a marca segueovoto" >&2; exit 1; }
}
url_etl() {
  [[ -r "$ROLES" ]] || { echo "falta $ROLES (configurar-dono.sh --etapa roles)" >&2; exit 1; }
  local u; u="$(grep '^civico_etl_URL=' "$ROLES" | head -1 | cut -d= -f2-)"
  [[ -n "$u" ]] || { echo "civico_etl_URL ausente em $ROLES" >&2; exit 1; }
  prepara "$u"
}
url_super() {
  command -v railway >/dev/null || { echo "falta o cliente railway (railway login && railway link)" >&2; exit 1; }
  local vars u
  vars="$(railway variables --service "${RAILWAY_PG_SERVICE:-Postgres}" --kv)" || { echo "railway login/link feitos?" >&2; exit 1; }
  u="$(grep -E '^DATABASE_PUBLIC_URL=' <<<"$vars" | head -1 | cut -d= -f2- || true)"; unset vars
  [[ "$u" =~ ^postgres(ql)?:// ]] || { echo "DATABASE_PUBLIC_URL ausente" >&2; exit 1; }
  prepara "$(uri setdb "$u" "$DB")"
}

etapa_migrar() {
  echo "== migrar: 0150..0158 no $DB como civico_etl"
  local url; url="$(url_etl)"; confere "$url" civico_etl
  # pré-condições: role admin_central já existe (bootstrap) e é do Segue o Voto; login (0143) e 0144 aplicadas
  [[ "$(psql "$url" -X -At -c "select coalesce(shobj_description(oid,'pg_authid'),'') || '|' || rolsuper from pg_roles where rolname = 'admin_central'")" == "segueovoto|f" ]] \
    || { echo "   admin_central ausente, sem a marca segueovoto ou superusuário: rode o bootstrap.sql" >&2; exit 1; }
  local pend; pend="$(comm -23 <(ls "$ROOT/db/migrations" | sort) <(psql "$url" -X -At -c "select filename from schema_migrations" | sort) | tr '\n' ' ' | sed 's/ $//')"
  echo "   pendentes: ${pend:-nenhuma}"
  if [[ -z "$pend" ]]; then echo "   nada a aplicar"; return; fi
  [[ "$pend" == "$ESPERADAS" ]] || { echo "   as pendentes não são exatamente 0150..0158: pare e decida (runbook-central.md §2). Nada aplicado." >&2; exit 1; }
  echo "   Antes: confirme que nenhum railway-copy.sh --refazer está rodando ou previsto no $DB (ele apaga tudo isto)."
  ask_yes "Aplicar as nove agora?" || { echo "   nada aplicado"; return; }
  registra "migrar: início ($DB, civico_etl)"
  PGOPTIONS="${PGOPTIONS:-} -c role=civico_etl" DATABASE_URL="$url" MIGRATE_ATE=0158 "$ROOT/db/migrate.sh"
  registra "migrar: fim; $(psql "$url" -X -At -c "select string_agg(filename || '@' || to_char(applied_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), ' ' order by filename) from schema_migrations where filename >= '0150'")"
}

etapa_role() {
  echo "== role: admin_central com LOGIN no cluster (connection limit 5) e timeouts no $DB"
  local url; url="$(url_super)"; confere "$url" superusuario
  [[ "$(psql "$url" -X -At -c "select coalesce(shobj_description(oid,'pg_authid'),'') || '|' || rolsuper || '|' || rolcreaterole || rolcreatedb || rolreplication || rolbypassrls from pg_roles where rolname = 'admin_central'")" == "segueovoto|f|ffff" ]] \
    || { echo "   admin_central não está no estado esperado (marca segueovoto, sem atributos): nada alterado" >&2; exit 1; }
  if grep -q '^admin_central_URL=' "$ROLES" 2>/dev/null && ! ask_yes "   admin_central já tem senha guardada. Gerar outra (invalida a da Vercel)?"; then
    echo "   senha mantida"
  else
    local pw host port; pw="$(openssl rand -hex 24)"
    host="$(uri host "$url")"; port="$(uri key "$url")"; port="${port#*:}"; port="${port%%/*}"
    printf "alter role admin_central login password '%s' connection limit 5\n" "$pw" | psql "$url" -X -v ON_ERROR_STOP=1 -q
    touch "$ROLES"; chmod 600 "$ROLES"; grep -v '^admin_central_URL=' "$ROLES" > "$ROLES.tmp" || true; mv "$ROLES.tmp" "$ROLES"; chmod 600 "$ROLES"
    printf 'admin_central_URL=postgres://admin_central:%s@%s:%s/%s?sslmode=require\n' "$pw" "$host" "$port" "$DB" >> "$ROLES"
    unset pw; registra "role: admin_central LOGIN, senha nova (em $ROLES), connection limit 5"
  fi
  psql "$url" -X -v ON_ERROR_STOP=1 -q <<SQL
alter role admin_central in database $DB set statement_timeout = '20s';
alter role admin_central in database $DB set idle_in_transaction_session_timeout = '30s';
SQL
  registra "role: timeouts do admin_central no $DB (20s, 30s)"
  # prova com o próprio admin_central: conecta, lê, e NÃO escreve em domínio
  local u; u="$(grep '^admin_central_URL=' "$ROLES" | head -1 | cut -d= -f2-)"; local ua; ua="$(prepara "$u")"; unset u
  confere "$ua" admin_central
  psql "$ua" -X -At -c "select 'adm_admins legível: ' || count(*) from adm_admins" \
    -c "select 'insert em places: ' || has_table_privilege('public.places','insert') || ', update em adm_pedidos: ' || has_table_privilege('public.adm_pedidos','update') || ', insert em adm_pedidos: ' || has_table_privilege('public.adm_pedidos','insert')"
  echo "   Copie a URI para a Vercel do projeto da central (runbook-central.md §3): grep '^admin_central_URL=' $ROLES | cut -d= -f2- | pbcopy"
}

etapa_admin() {
  echo "== admin: primeiro admin em adm_admins (como civico_etl, dono da tabela)"
  local url email nome; url="$(url_etl)"; confere "$url" civico_etl
  read -r -p "   E-mail do admin (o da conta Resend, enquanto o remetente for onboarding@resend.dev): " email
  email="$(tr '[:upper:]' '[:lower:]' <<<"$email" | xargs)"
  [[ "$email" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || { echo "   e-mail inválido" >&2; exit 1; }
  read -r -p "   Nome que aparece nas decisões: " nome
  [[ -n "${nome// }" ]] || { echo "   nome vazio" >&2; exit 1; }
  # psql -c não interpola :'var'; por isso o insert vai por stdin
  psql "$url" -X -v ON_ERROR_STOP=1 -q -v email="$email" -v nome="$nome" <<'SQL'
insert into adm_admins (email, nome) values (:'email', :'nome') on conflict (email) do update set ativo = true, nome = excluded.nome;
SQL
  registra "admin: $email ativo em adm_admins"
  psql "$url" -X -At -c "select email || ' ativo=' || ativo || ' desde ' || criado_em from adm_admins order by criado_em"
}

etapa_verificar() {
  echo "== verificar (só leitura, como civico_etl)"
  local url; url="$(url_etl)"; confere "$url" civico_etl
  psql "$url" -X -v ON_ERROR_STOP=1 -P pager=off <<'SQL'
\echo '-- migrações da central (esperado 9)'
select filename, applied_at from schema_migrations where filename between '0150' and '0159' order by 1;
\echo '-- objetos de public, login e auth com dono diferente de civico_etl (esperado total 0)'
with objs as (
select 'rel' as tipo, n.nspname || '.' || c.relname as objeto, pg_get_userbyid(c.relowner) as dono
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname in ('public','login','auth') and pg_get_userbyid(c.relowner) <> 'civico_etl'
union all
select 'func', n.nspname || '.' || p.proname, pg_get_userbyid(p.proowner)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public','login','auth') and pg_get_userbyid(p.proowner) <> 'civico_etl'
   and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
union all
select 'schema', nspname, pg_get_userbyid(nspowner) from pg_namespace where nspname in ('public','login','auth') and pg_get_userbyid(nspowner) <> 'civico_etl')
select (select count(*) from objs) as total, tipo, objeto, dono from objs union all select 0, null, null, null where not exists (select 1 from objs) order by objeto nulls first limit 30;
\echo '-- tabelas da central (esperado 16)'
select count(*) as tabelas from pg_tables
 where (schemaname = 'public' and tablename in ('adm_admins','adm_admins_log','adm_decisoes','adm_evidencias','adm_overrides','adm_pareceres','adm_pedidos','adm_pedidos_decisao',
        'adm_pendencia_propostas','adm_pendencias','adm_propostas','adm_rodadas','adm_tentativas','adm_vinculos'))
    or (schemaname = 'login' and tablename in ('central_codigos','central_fatores'));
\echo '-- admin_central: atributos'
select rolname, rolcanlogin, rolconnlimit, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, shobj_description(oid,'pg_authid') as marca from pg_roles where rolname = 'admin_central';
\echo '-- admin_central: escrita (esperado só insert em adm_pedidos e adm_pedidos_decisao; insert/update em login.central_*)'
select table_schema || '.' || table_name as tabela, string_agg(privilege_type, ',' order by privilege_type) as privs
  from information_schema.role_table_grants where grantee = 'admin_central' and privilege_type <> 'SELECT' group by 1 order by 1;
\echo '-- admins'
select email, nome, ativo, criado_em from adm_admins order by criado_em;
SQL
}

case "$ETAPA" in
  migrar) etapa_migrar ;; role) etapa_role ;; admin) etapa_admin ;; verificar) etapa_verificar ;;
  tudo) etapa_migrar; etapa_role; etapa_admin; etapa_verificar ;;
  *) echo "uso: bash $0 migrar|role|admin|verificar|tudo" >&2; exit 2 ;;
esac
