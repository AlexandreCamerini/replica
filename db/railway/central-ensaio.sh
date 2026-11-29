#!/usr/bin/env bash
# F4: prepara o database do ensaio (civico_ensaio, Railway) para a central de administração (replica/runbook-central.md). Interativo, idempotente, nada de segredo em argv.
#   migrar    -> 0150..0161 como civico_etl (URI de ~/.config/segueovoto/railway-roles.env). Aceita como pendentes EXATAMENTE: a 0161 (passkey) sozinha, a 0159 (origem, M12)
#                sozinha, as 0159 + 0161 (banco já na 0158), as onze (0150..0161, sem a 0160), ou a 0144 + as onze (com confirmação separada para a 0144); qualquer outro conjunto é recusado.
#   renumerar -> (uma vez) o banco que recebeu a passkey com o nome antigo `0159_login_passkey.sql` passa a registrá-la como `0161_login_passkey.sql` (mesmo conteúdo, mesmo
#                checksum; a 0159 do nome agora é a do M12). Só mexe em schema_migrations, como civico_etl, e só se o checksum bater com o do arquivo atual (a versão de 03a64a2); a de 22dee8e é recusada.
#   role      -> admin_central LOGIN + senha gerada + connection limit 5 + timeouts no database (precisa da URI de superusuário, lida do `railway variables`).
#   admin     -> primeiro admin em adm_admins, como civico_etl (o dono da tabela; o admin_central só lê).
#   reabrir   -> (D337) abre a janela de cadastro da passkey (30 min) e, se o admin já tinha passkey (perdeu o aparelho), apaga-a; grava adm_admins.passkey_reaberta_em
#                e passkey_cadastro_ate numa transação, como civico_etl (dono das tabelas; menos privilégio que superusuário). Fica em adm_admins_log; as sessões de
#                nível 2 caem. Use também logo depois de aplicar a 0161 (nenhum admin tem passkey ainda) e quando a janela da etapa `admin` vencer.
#   revogar   -> (A2 da revisão) derruba TODAS as sessões de nível 2 em central_sessoes (rode logo depois do deploy da passkey: um cookie emitido por build de TOTP não vale mais).
#   verificar -> só leitura: migrações, donos, tabelas, privilégios do admin_central, admins.
# Toda etapa confere current_database() = civico_ensaio e o current_user esperado ANTES de escrever, imprime os dois e grava o horário em $LOG (sem segredo).
# Uso: bash db/railway/central-ensaio.sh migrar|renumerar|role|admin|reabrir|revogar|verificar|tudo
#      bash db/railway/central-ensaio.sh --db civico migrar|renumerar|role|admin|reabrir|revogar|verificar   (SÓ no corte, runbook-central.md §7; pede o nome digitado)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/db/railway/lib-uri.sh"
DB=civico_ensaio   # padrão; o único outro aceito é civico (corte). Nunca mydata, casacheia, postgres nem railway.
if [[ "${1:-}" == --db ]]; then DB="${2:-}"; shift 2; fi
case "$DB" in
  civico_ensaio) ;;
  civico) [[ -t 0 ]] && read -r -p "Database do CORTE (civico). Digite civico para confirmar: " c && [[ "$c" == civico ]] || { echo "não confirmado" >&2; exit 1; } ;;
  *) echo "--db só aceita civico_ensaio ou civico" >&2; exit 2 ;;
esac
ETAPA="${1:-}"
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"
LOG="${LOG:-$HOME/.config/segueovoto/central-ensaio.log}"
ESPERADAS="0150_admin_coleta.sql 0151_admin_coleta_colisoes.sql 0152_admin_coleta_endurece.sql 0153_admin_central.sql 0154_admin_central_criado_em.sql 0155_admin_central_criado_relogio.sql 0156_admin_admins.sql 0157_login_central.sql 0158_login_endurece.sql 0159_login_central_origem.sql 0161_login_passkey.sql"
SO_PASSKEY="0161_login_passkey.sql"
SO_ORIGEM="0159_login_central_origem.sql"
ORIGEM_E_PASSKEY="0159_login_central_origem.sql 0161_login_passkey.sql"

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
  prepara "$(uri setdb "$u" "$DB")"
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
  echo "== migrar: 0150..0161 no $DB como civico_etl"
  local url; url="$(url_etl)"; confere "$url" civico_etl
  # pré-condições: role admin_central já existe (bootstrap) e é do Segue o Voto; login (0143) e 0144 aplicadas
  [[ "$(psql "$url" -X -At -c "select coalesce(shobj_description(oid,'pg_authid'),'') || '|' || rolsuper::text from pg_roles where rolname = 'admin_central'")" == "segueovoto|false" ]] \
    || { echo "   admin_central ausente, sem a marca segueovoto ou superusuário: rode o bootstrap.sql" >&2; exit 1; }
  local pend; pend="$(comm -23 <(ls "$ROOT/db/migrations" | sort) <(psql "$url" -X -At -c "select filename from schema_migrations" | sort) | tr '\n' ' ' | sed 's/ $//')"
  echo "   pendentes: ${pend:-nenhuma}"
  if [[ -z "$pend" ]]; then echo "   nada a aplicar"; return; fi
  if grep -qx '0159_login_passkey.sql' < <(psql "$url" -X -At -c "select filename from schema_migrations"); then
    echo "   Este banco registra a passkey com o nome ANTIGO (0159_login_passkey.sql). Rode antes: bash db/railway/central-ensaio.sh renumerar (senão a 0161 seria reaplicada e falharia)." >&2; exit 1
  fi
  local com0144=0 desde=0150 rotulo="as onze (0150..0161)"
  if [[ "$pend" == "$SO_PASSKEY" ]]; then
    desde=0161; rotulo="a 0161 (passkey, D337)"
  elif [[ "$pend" == "$SO_ORIGEM" ]]; then
    desde=0159; rotulo="a 0159 (origem, M12)"
  elif [[ "$pend" == "$ORIGEM_E_PASSKEY" ]]; then
    desde=0159; rotulo="a 0159 (origem, M12) e a 0161 (passkey, D337)"
  elif [[ "$pend" == "0144_login_codes_nonce.sql $ESPERADAS" ]]; then
    com0144=1
  elif [[ "$pend" != "$ESPERADAS" ]]; then
    echo "   as pendentes não são exatamente a 0159, a 0161, as duas, 0150..0161 (sem a 0160), nem 0144 + 0150..0161: pare e decida (runbook-central.md §2). Nada aplicado." >&2; exit 1
  fi
  echo "   Antes: confirme que nenhum railway-copy.sh --refazer está rodando ou previsto no $DB (ele apaga tudo isto)."
  if [[ $com0144 == 1 ]]; then
    echo "   A 0144 (login.codes.nonce_hash, D336) também está pendente: a cópia veio de um Supabase sem ela. É aditiva e é do SITE:"
    echo "   ela também precisa ir ao Supabase antes do corte (MIGRATE_ATE=0144 bash etl/deploy/prod-migrate.sh; runbook-migracoes-producao.md, pré-voo item 1 do runbook-railway.md)."
    ask_yes "Aplicar a 0144 no $DB (junto com as dez, na mesma execução)?" || { echo "   nada aplicado"; [[ "$ETAPA" == tudo ]] && exit 1; return; }
  fi
  ask_yes "Aplicar $rotulo agora?" || { echo "   nada aplicado"; [[ "$ETAPA" == tudo ]] && exit 1; return; }
  registra "migrar: início ($DB, civico_etl$([[ $com0144 == 1 ]] && echo ', com a 0144'))"
  PGOPTIONS="${PGOPTIONS:-} -c role=civico_etl" DATABASE_URL="$url" MIGRATE_ATE=0161 "$ROOT/db/migrate.sh"
  registra "migrar: fim; $(psql "$url" -X -At -c "select string_agg(filename || '@' || to_char(applied_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'), ' ' order by filename) from schema_migrations where filename >= '$([[ $com0144 == 1 ]] && echo 0144 || echo "$desde")'")"
}

etapa_renumerar() {
  echo "== renumerar: 0159_login_passkey.sql -> 0161_login_passkey.sql em schema_migrations ($DB, civico_etl)"
  local url; url="$(url_etl)"; confere "$url" civico_etl
  local ant novo sha_ant sha_novo
  ant="0159_login_passkey.sql"; novo="0161_login_passkey.sql"
  sha_ant="$(psql "$url" -X -At -c "select sha256 from schema_migrations where filename = '$ant'")"
  sha_novo="$(psql "$url" -X -At -c "select sha256 from schema_migrations where filename = '$novo'")"
  if [[ -z "$sha_ant" ]]; then echo "   o nome antigo não está registrado neste banco: nada a renumerar"; return; fi
  [[ -z "$sha_novo" ]] || { echo "   $novo já está registrado e $ant também: situação inesperada, nada alterado" >&2; exit 1; }
  local arq="$ROOT/db/migrations/$novo" sha_arq; [[ -f "$arq" ]] || { echo "   falta $arq (rode no branch com a passkey)" >&2; exit 1; }
  sha_arq="$(shasum -a 256 "$arq" | cut -d' ' -f1)"
  echo "   checksum registrado: $sha_ant"; echo "   checksum do arquivo : $sha_arq"
  if [[ "$sha_ant" != "$sha_arq" ]]; then
    echo "   O banco aplicou OUTRA versão da passkey (provavelmente a anterior às correções da revisão: sem passkey_cadastro_ate e sem o gatilho de desafio)." >&2
    echo "   Renomear agora faria o migrate.sh recusar o arquivo (checksum). Nada alterado: avise o Claude para escrever a migração delta." >&2; exit 1
  fi
  [[ "$(psql "$url" -X -At -c "select count(*) from information_schema.columns where table_schema='public' and table_name='adm_admins' and column_name in ('passkey_reaberta_em','passkey_cadastro_ate')")" == 2 ]] \
    || { echo "   o banco não tem as colunas da passkey: o registro não corresponde ao schema; nada alterado" >&2; exit 1; }
  ask_yes "   Renomear o registro $ant para $novo (só schema_migrations)?" || { echo "   nada alterado"; return; }
  psql "$url" -X -v ON_ERROR_STOP=1 -q -c "update schema_migrations set filename = '$novo' where filename = '$ant' and sha256 = '$sha_arq'"
  registra "renumerar: $ant -> $novo em schema_migrations ($DB)"
}

etapa_role() {
  echo "== role: admin_central com LOGIN no cluster (connection limit 5) e timeouts no $DB"
  local url; url="$(url_super)"; confere "$url" superusuario
  [[ "$(psql "$url" -X -At -c "select coalesce(shobj_description(oid,'pg_authid'),'') || '|' || rolsuper::text || '|' || (rolcreaterole or rolcreatedb or rolreplication or rolbypassrls)::text from pg_roles where rolname = 'admin_central'")" == "segueovoto|false|false" ]] \
    || { echo "   admin_central não está no estado esperado (marca segueovoto, sem atributos): nada alterado" >&2; exit 1; }
  [[ "$(psql "$url" -X -At -c "select count(*) from pg_auth_members where member = 'admin_central'::regrole")" == 0 ]] \
    || { echo "   admin_central é membro de outro role (herdaria privilégios): nada alterado" >&2; exit 1; }
  # LOGIN vale para o CLUSTER: mostre em que outros databases ele conectaria (CONNECT de PUBLIC) e com TEMP/CREATE em public
  local fora; fora="$(psql "$url" -X -At -c "select string_agg(datname || case when has_database_privilege('admin_central', datname, 'TEMP') then '(TEMP)' else '' end, ' ') from pg_database where datallowconn and datname not in ('civico_ensaio','civico','template0','template1') and has_database_privilege('admin_central', datname, 'CONNECT')")"
  if [[ -n "$fora" ]]; then
    echo "   ATENÇÃO: com LOGIN, admin_central conectaria também em: $fora (CONNECT/TEMP de PUBLIC desses databases)."
    echo "   Antes, combine com o dono do cluster: revoke connect, temporary on database <db> from public (e grant aos roles daquela app)."
    ask_yes "   Seguir mesmo assim?" || { echo "   nada alterado"; exit 1; }
    registra "role: aviso aceito, CONNECT de PUBLIC em: $fora"
  fi
  local guardada=0; grep -q '^admin_central_URL=' "$ROLES" 2>/dev/null && guardada=1
  if [[ $guardada == 1 ]] && ! ask_yes "   admin_central já tem senha guardada. Gerar outra (invalida a da Vercel)?"; then
    psql "$url" -X -v ON_ERROR_STOP=1 -q -c "alter role admin_central login connection limit 5"
    echo "   senha mantida; LOGIN e connection limit reaplicados"
  else
    local pw host port; pw="$(openssl rand -hex 24)"
    host="$(uri host "$url")"; port="$(uri key "$url")"; port="${port#*:}"; port="${port%%/*}"
    # grava ANTES no arquivo (se falhar, o banco não muda); a URI usa o database civico_ensaio, e o corte troca só o caminho
    touch "$ROLES"; chmod 600 "$ROLES"; grep -v '^admin_central_URL=' "$ROLES" > "$ROLES.tmp" || true
    printf 'admin_central_URL=postgres://admin_central:%s@%s:%s/civico_ensaio?sslmode=require\n' "$pw" "$host" "$port" >> "$ROLES.tmp"
    chmod 600 "$ROLES.tmp"; mv "$ROLES.tmp" "$ROLES"
    # senha por stdin, fora do log do servidor (log_statement e a linha STATEMENT de erro)
    printf "begin;\nset local log_statement = 'none';\nset local log_min_error_statement = 'panic';\nalter role admin_central login password '%s' connection limit 5;\ncommit;\n" "$pw" | psql "$url" -X -v ON_ERROR_STOP=1 -q
    unset pw; registra "role: admin_central LOGIN, senha nova (em $ROLES), connection limit 5"
  fi
  psql "$url" -X -v ON_ERROR_STOP=1 -q <<SQL
alter role admin_central in database $DB set statement_timeout = '20s';
alter role admin_central in database $DB set idle_in_transaction_session_timeout = '30s';
SQL
  registra "role: timeouts do admin_central no $DB (20s, 30s)"
  # prova com o próprio admin_central: conecta, lê, e NÃO escreve em domínio
  local u; u="$(grep '^admin_central_URL=' "$ROLES" | head -1 | cut -d= -f2-)"; local ua; ua="$(prepara "$(uri setdb "$u" "$DB")")"; unset u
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
insert into adm_admins (email, nome, passkey_cadastro_ate) values (:'email', :'nome', clock_timestamp() + interval '30 minutes')
  on conflict (email) do update set ativo = true, nome = excluded.nome, passkey_cadastro_ate = excluded.passkey_cadastro_ate;
SQL
  registra "admin: $email ativo em adm_admins; janela de cadastro da passkey aberta por 30 min"
  echo "   Entre na central e cadastre a passkey nos próximos 30 min (depois disso: bash db/railway/central-ensaio.sh reabrir)"
  psql "$url" -X -At -c "select email || ' ativo=' || ativo || ' desde ' || criado_em from adm_admins order by criado_em"
}

etapa_verificar() {
  echo "== verificar (só leitura, como civico_etl)"
  local url; url="$(url_etl)"; confere "$url" civico_etl
  psql "$url" -X -v ON_ERROR_STOP=1 -P pager=off <<'SQL'
\echo '-- migrações da central (esperado 11: 0150..0159 e 0161; a 0160 é de outra frente)'
select filename, applied_at from schema_migrations where filename >= '0150' and filename < '0162' order by 1;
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
\echo '-- tabelas da central (esperado 20)'
select count(*) as tabelas from pg_tables
 where (schemaname = 'public' and tablename in ('adm_admins','adm_admins_log','adm_decisoes','adm_evidencias','adm_overrides','adm_pareceres','adm_pedidos','adm_pedidos_decisao',
        'adm_pendencia_propostas','adm_pendencias','adm_propostas','adm_rodadas','adm_tentativas','adm_vinculos'))
    or (schemaname = 'login' and tablename in ('central_codigos','central_fatores','central_passkeys','central_passkey_desafios','central_sessoes','central_envios_origem'));
\echo '-- admin_central: atributos'
select rolname, rolcanlogin, rolconnlimit, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, shobj_description(oid,'pg_authid') as marca from pg_roles where rolname = 'admin_central';
\echo '-- admin_central: membro de outro role (esperado 0)'
select count(*) as membro_de from pg_auth_members where member = 'admin_central'::regrole;
\echo '-- admin_central: escrita efetiva, inclusive por PUBLIC e por coluna (esperado: adm_pedidos e adm_pedidos_decisao INSERT; login.central_codigos, central_passkeys, central_passkey_desafios e central_sessoes INSERT,UPDATE, os três últimos só por coluna; central_envios_origem INSERT; central_fatores nada, TOTP aposentado)'
select n.nspname || '.' || c.relname as tabela,
       concat_ws(',', case when has_table_privilege('admin_central', c.oid, 'INSERT') or has_any_column_privilege('admin_central', c.oid, 'INSERT') then 'INSERT' end,
                      case when has_table_privilege('admin_central', c.oid, 'UPDATE') or has_any_column_privilege('admin_central', c.oid, 'UPDATE') then 'UPDATE' end,
                      case when has_table_privilege('admin_central', c.oid, 'DELETE') then 'DELETE' end,
                      case when has_table_privilege('admin_central', c.oid, 'TRUNCATE') then 'TRUNCATE' end) as privs
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname in ('public','login','auth') and c.relkind in ('r','p','v','m')
   and (has_table_privilege('admin_central', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('admin_central', c.oid, 'INSERT,UPDATE'))
 order by 1;
\echo '-- funções SECURITY DEFINER que admin_central executa em public/login/auth (conferir uma a uma)'
select n.nspname || '.' || p.proname as funcao from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where p.prosecdef and n.nspname in ('public','login','auth') and has_function_privilege('admin_central', p.oid, 'EXECUTE') order by 1;
\echo '-- admins e passkeys'
select a.email, a.nome, a.ativo, a.passkey_cadastro_ate, a.passkey_reaberta_em, p.criado_em as passkey_desde, p.ultimo_uso, p.counter
  from adm_admins a left join login.central_passkeys p on p.email = a.email order by a.criado_em;
SQL
}

etapa_revogar() {
  echo "== revogar: derruba as sessões de nível 2 de todos os admins (central_sessoes), como civico_etl"
  local url; url="$(url_etl)"; confere "$url" civico_etl
  ask_yes "   Todos os admins terão de entrar de novo (e-mail, código, passkey). Continuar?" || { echo "   nada alterado"; return; }
  psql "$url" -X -v ON_ERROR_STOP=1 -q -c "insert into login.central_sessoes (email, sessoes_desde) select email, clock_timestamp() from adm_admins on conflict (email) do update set sessoes_desde = greatest(login.central_sessoes.sessoes_desde, excluded.sessoes_desde)"
  registra "revogar: sessões de nível 2 de todos os admins derrubadas ($DB)"
}

etapa_reabrir() {
  echo "== reabrir: apaga a passkey de um admin para ele cadastrar outra (D337), como civico_etl"
  local url email; url="$(url_etl)"; confere "$url" civico_etl
  read -r -p "   E-mail do admin: " email
  email="$(tr '[:upper:]' '[:lower:]' <<<"$email" | xargs)"
  [[ "$email" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || { echo "   e-mail inválido" >&2; exit 1; }
  psql "$url" -X -At -v email="$email" <<'SQL'
select 'admin: ' || coalesce((select email || ' ativo=' || ativo from adm_admins where email = :'email'), 'NÃO EXISTE')
    || ' | passkey: ' || coalesce((select 'desde ' || criado_em || ', último uso ' || coalesce(ultimo_uso::text, 'nunca') from login.central_passkeys where email = :'email'), 'nenhuma');
SQL
  ask_yes "   Abrir o cadastro de $email por 30 min (a passkey atual, se houver, deixa de valer e as sessões caem)?" || { echo "   nada alterado"; return; }
  psql "$url" -X -v ON_ERROR_STOP=1 -q -v email="$email" <<'SQL'
begin;
select 1 / (count(*))::int from adm_admins where email = :'email';  -- aborta (divisão por zero) se o admin não existe
delete from login.central_passkeys where email = :'email';
delete from login.central_passkey_desafios where email = :'email';
update adm_admins set passkey_reaberta_em = clock_timestamp(), passkey_cadastro_ate = clock_timestamp() + interval '30 minutes' where email = :'email';
commit;
SQL
  registra "reabrir: passkey de $email apagada; janela de cadastro aberta por 30 min (adm_admins_log)"
  echo "   Entre na central agora e cadastre a passkey (a janela fecha em 30 min)"
  psql "$url" -X -At -v email="$email" <<'SQL' || true
select 'log: ' || em || ' ' || operacao || ' por ' || por_role from adm_admins_log where depois->>'email' = :'email' order by em desc limit 1;
SQL
}

case "$ETAPA" in
  migrar) etapa_migrar ;; renumerar) etapa_renumerar ;; role) etapa_role ;; admin) etapa_admin ;; reabrir) etapa_reabrir ;; revogar) etapa_revogar ;; verificar) etapa_verificar ;;
  tudo) etapa_renumerar; etapa_migrar; etapa_role; etapa_admin; etapa_verificar ;;
  *) echo "uso: bash $0 migrar|renumerar|role|admin|reabrir|revogar|verificar|tudo" >&2; exit 2 ;;
esac
