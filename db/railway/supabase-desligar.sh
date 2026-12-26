#!/usr/bin/env bash
# Desligar o Supabase com prova (replica/plano-desligar-supabase.md). Este script NÃO pausa, NÃO apaga e NÃO escreve no Supabase: só lê e gera o dump final.
# Uso (rode no D+1, DEPOIS de baixar o Compute, e de novo no D+7):
#   bash db/railway/supabase-desligar.sh base  [--dir DIR]                                  # D+1: foto de linha de base (escritas, transações, consultas por role, hora do último reinício)
#   bash db/railway/supabase-desligar.sh medir --corte "2026-12-01 12:00:00+00" [--base ARQ] [--railway]
#                                                                                           # D+1 e D+7: conexões, ETL depois do corte e, com --base, o DELTA desde a base (tem de ser zero)
#   bash db/railway/supabase-desligar.sh dump  [--dir DIR]                                  # D+7: dump lógico final + roles + configs + contagens + sha256 + registro
# Entradas: ORIGEM_URL (URI do Supabase; senão pergunta oculto). Com --railway: DESTINO_URL (de preferência a URI do civico_etl no civico; senão o Railway CLI, que devolve o SUPERUSUÁRIO do cluster compartilhado).
# Senhas nunca em argv nem no terminal: ficam num .pgpass 0600 temporário.
# Saída: exit 0 só se todo critério medido passou; 1 se algum falhou ou houve erro operacional; 2 uso errado.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/lib-uri.sh"
CMD="${1:-}"; shift || true
CORTE=""; RAILWAY=0; DIR="$HOME/.config/segueovoto/dump-final-supabase"; BASE=""
while [[ $# -gt 0 ]]; do case "$1" in
  --corte|--dir|--base) [[ $# -ge 2 ]] || { echo "$1 pede um valor" >&2; exit 2; }
    case "$1" in --corte) CORTE="$2" ;; --dir) DIR="$2" ;; --base) BASE="$2" ;; esac; shift ;;
  --railway) RAILWAY=1 ;;
  *) echo "opção desconhecida: $1" >&2; exit 2 ;; esac; shift; done
[[ "$CMD" == base || "$CMD" == medir || "$CMD" == dump ]] || { sed -n '2,12p' "$0"; exit 2; }
if [[ "$CMD" == medir ]]; then
  [[ "$CORTE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}[\ T][0-9:]{8}([+-][0-9]{2}(:?[0-9]{2})?|Z)$ ]] || { echo "--corte obrigatório, com fuso (ex.: \"2026-12-01 12:00:00+00\"): é o instante em que os escritores voltaram a rodar no Railway" >&2; exit 2; }
fi
case "$DIR" in /|"$HOME"|"") echo "--dir inválido" >&2; exit 2 ;; esac
PGDIR="$(mktemp -d "${TMPDIR:-/tmp}/civico-desl.XXXXXX")"; chmod 700 "$PGDIR"; trap 'rm -rf "$PGDIR"' EXIT
: > "$PGDIR/pgpass"; chmod 600 "$PGDIR/pgpass"; export PGPASSFILE="$PGDIR/pgpass"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
if [[ -z "${ORIGEM_URL:-}" ]]; then read -r -s -p "URI do Supabase (oculta): " ORIGEM_URL; echo; fi
[[ -n "$ORIGEM_URL" ]] || { echo "sem URI" >&2; exit 2; }
SRC_FULL="$(secure "$ORIGEM_URL")"; uri pgpass "$SRC_FULL" >> "$PGDIR/pgpass"; SRC="$(uri nopass "$SRC_FULL")"; unset ORIGEM_URL SRC_FULL
echo "origem: $(uri key "$SRC")"
# cliente igual ou mais novo que o servidor de origem (PG 17): prefere o 18 ou 17 do Homebrew, como o ensaio-p2.sh
BIN=""; for v in 18 17; do p="$(brew --prefix "postgresql@$v" 2>/dev/null || true)/bin"; [[ -x "$p/pg_dump" ]] && { BIN="$p"; break; }; done
[[ -n "$BIN" ]] && export PATH="$BIN:$PATH"
Q=(-X -v ON_ERROR_STOP=1 -At -F '|')
# toda consulta passa por q(): falha de psql PARA o script (nada de PASS por saída vazia)
q() { local out; out="$(psql "$SRC" "${Q[@]}" -c "$1")" || { echo "FALHA operacional: consulta no Supabase não rodou" >&2; exit 1; }; printf '%s' "$out"; }
FALHAS=0
ok()   { echo "PASS  $*"; }
bad()  { echo "FAIL  $*"; FALHAS=$((FALHAS+1)); }
info() { echo "      $*"; }

# Roles que NUNCA devem ter conexão de aplicação depois do corte. `postgres` com application_name vazio ou de pooler é o ETL/scripts de deploy via
# Session pooler (lib-escritores.sh:3 já documenta esse ponto cego): conta como FAIL. Exceção só para o que é do próprio painel/MCP (mgmt-api, pg_net) e para esta sessão.
SQL_APP="select usename, coalesce(nullif(application_name,''),'-'), count(*) from pg_stat_activity
  where datname is not null and pid <> pg_backend_pid()
    and (usename in ('web_reader','web_writer','civico_etl','admin_central')
         or (usename = 'postgres' and coalesce(application_name,'') not in ('mgmt-api') and coalesce(application_name,'') not like 'pg_net%' and coalesce(application_name,'') not like 'supabase%' and coalesce(application_name,'') not like 'Supabase%'))
  group by 1,2 order by 3 desc"
SQL_REVISAR="select usename, coalesce(nullif(application_name,''),'-'), count(*) from pg_stat_activity
  where datname is not null and pid <> pg_backend_pid() and usename in ('authenticator','supabase_auth_admin') group by 1,2 order by 3 desc"

# Linha de base: tudo que só sobe quando alguém usa o banco. Escritas por schema de aplicação, transações, e chamadas por role (pg_stat_statements).
SQL_STMT="union all select 'chamadas_' || r.rolname, coalesce(sum(s.calls),0)::text from pg_roles r left join pg_stat_statements s on s.userid = r.oid and s.dbid = (select oid from pg_database where datname = current_database())
          where r.rolname in ('web_reader','web_writer','civico_etl','admin_central','authenticator','supabase_auth_admin') group by r.rolname"
# o pg_stat_statements existe no Supabase; se faltar (banco de teste), a prova por role fica de fora e o script avisa
[[ "$(q "select count(*) from pg_extension where extname = 'pg_stat_statements'")" == 1 ]] || { SQL_STMT=""; echo "AVISO: sem pg_stat_statements: o delta por role não será medido" >&2; }
SQL_BASE="
select 'inicio_postmaster', pg_postmaster_start_time()::text
union all select 'escritas_app', coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del),0)::text from pg_stat_user_tables where schemaname in ('public','login','auth','storage')
union all select 'xact_commit', xact_commit::text from pg_stat_database where datname = current_database()
$SQL_STMT
order by 1"

if [[ "$CMD" == base ]]; then
  mkdir -p "$DIR"; chmod 700 "$DIR"; ARQ="$DIR/base-$(date +%Y-%m-%d-%H%M).txt"
  q "$SQL_BASE" > "$ARQ"; echo >> "$ARQ"; chmod 600 "$ARQ"
  echo "linha de base gravada em $ARQ. Tire-a DEPOIS de baixar o Compute (a troca reinicia o banco e zera a leitura); passe no D+7: --base $ARQ"; sed 's/^/      /' "$ARQ"; exit 0
fi

if [[ "$CMD" == medir ]]; then
  echo "== critério (ii-a): conexões de aplicação no Supabase AGORA (esperado: nenhuma)"
  APP="$(q "$SQL_APP")"
  if [[ -z "$APP" ]]; then ok "nenhuma conexão de web_reader, web_writer, civico_etl, admin_central nem de 'postgres' que não seja do painel"; else bad "conexões de aplicação abertas (role|application_name|n):"; sed 's/^/        /' <<<"$APP"; fi
  REV="$(q "$SQL_REVISAR")"
  if [[ -n "$REV" ]]; then info "PostgREST/GoTrue conectados (sempre há 1 ocioso; só vale a prova do delta abaixo) (role|application_name|n):"; sed 's/^/        /' <<<"$REV"; fi
  echo "== critério (ii-b): o ETL parou de escrever no Supabase depois de $CORTE"
  N1="$(q "select count(*) from ingest_runs where started_at > '$CORTE'::timestamptz")"
  N2="$(q "select count(*) from etl_schedule_attempts where attempted_at > '$CORTE'::timestamptz")"
  [[ "$N1" == 0 ]] && ok "ingest_runs: 0 execuções depois do corte" || bad "ingest_runs: $N1 execuções DEPOIS do corte (algum ETL ainda aponta para o Supabase)"
  [[ "$N2" == 0 ]] && ok "etl_schedule_attempts: 0 tentativas depois do corte" || bad "etl_schedule_attempts: $N2 tentativas DEPOIS do corte"
  info "última escrita de ETL no Supabase: $(q "select coalesce(max(started_at)::text,'-') from ingest_runs")"
  if [[ -n "$BASE" ]]; then
    echo "== critério (ii-c): delta desde a linha de base $BASE (esperado: zero; pega o consumidor intermitente e as escritas do site)"
    [[ -r "$BASE" ]] || { echo "linha de base ilegível: $BASE" >&2; exit 1; }
    AGORA="$(q "$SQL_BASE")"
    IB="$(grep '^inicio_postmaster|' "$BASE" | cut -d'|' -f2)"; IA="$(grep '^inicio_postmaster|' <<<"$AGORA" | cut -d'|' -f2)"
    if [[ "$IB" != "$IA" ]]; then bad "o banco REINICIOU entre a base ($IB) e agora ($IA): os contadores zeraram; refaça a base e reinicie a espera de 7 dias"
    else
      while IFS='|' read -r chave antes; do
        [[ -n "$chave" && "$chave" != inicio_postmaster ]] || continue
        depois="$(grep "^${chave}|" <<<"$AGORA" | cut -d'|' -f2)"; d=$(( ${depois:-0} - ${antes:-0} ))
        case "$chave" in
          xact_commit) info "xact_commit: +$d (inclui o painel e o monitoramento do próprio Supabase: só informativo)" ;;
          *) if (( d == 0 )); then ok "$chave: delta 0"; else bad "$chave: delta +$d desde a base (alguém ainda usa o Supabase; achar o consumidor)"; fi ;;
        esac
      done < "$BASE"
    fi
  else
    info "sem --base: a prova de ausência de consumidor intermitente NÃO foi feita (rode 'base' no D+1 e passe --base no D+7)"
  fi
  if [[ "$RAILWAY" == 1 ]]; then
    if [[ -z "${DESTINO_URL:-}" ]]; then
      command -v railway >/dev/null || { echo "railway CLI não encontrado e DESTINO_URL não definida" >&2; exit 1; }
      VARS="$(railway variables --service "${RAILWAY_PG_SERVICE:-Postgres}" --kv)" || { echo "railway variables falhou" >&2; exit 1; }
      DESTINO_URL="$(printf '%s\n' "$VARS" | grep -E '^DATABASE_PUBLIC_URL=' | head -1 | cut -d= -f2- || true)"; unset VARS
      [[ -n "$DESTINO_URL" ]] || { echo "sem DATABASE_PUBLIC_URL" >&2; exit 1; }
      info "ATENÇÃO: usando o SUPERUSUÁRIO do cluster compartilhado (só leitura aqui); prefira DESTINO_URL com a URI do civico_etl"
    fi
    DST_FULL="$(secure "$(uri setdb "$DESTINO_URL" civico)")"; uri pgpass "$DST_FULL" >> "$PGDIR/pgpass"; DST="$(uri nopass "$DST_FULL")"; unset DESTINO_URL DST_FULL
    echo "== o ETL está gravando no Railway ($(uri key "$DST"))"
    R1="$(psql "$DST" "${Q[@]}" -c "select count(*) from ingest_runs where started_at > '$CORTE'::timestamptz")" || { echo "FALHA operacional: consulta no Railway não rodou" >&2; exit 1; }
    [[ "$R1" -ge 1 ]] && ok "ingest_runs no Railway: $R1 execuções depois do corte" || bad "ingest_runs no Railway: nenhuma execução depois do corte (o ETL não está rodando lá?)"
  else
    info "sem --railway: não conferi o lado do Railway"
  fi
  echo
  info "Não mede sozinho: C1 a C5 do runbook §4c (ensaio-p2.sh vigiar), nem o backup do Railway (critério iv), nem a restauração de prova (v): ver o plano."
  [[ $FALHAS == 0 ]] && echo "RESULTADO: nenhum critério medido falhou agora" || echo "RESULTADO: $FALHAS critério(s) FALHARAM: NÃO apague o Supabase"
  [[ $FALHAS == 0 ]]; exit $?
fi

# ---- dump final ------------------------------------------------------------------------------------------------------------------
mkdir -p "$DIR"; chmod 700 "$DIR"
STAMP="$(date +%Y-%m-%d-%H%M)"; FILE="$DIR/supabase-final-$STAMP.dump"; REG="$DIR/supabase-final-$STAMP-registro.md"
ROLES="$DIR/supabase-final-$STAMP-roles.sql"; CFG="$DIR/supabase-final-$STAMP-configs.txt"
[[ ! -e "$FILE" ]] || { echo "$FILE já existe" >&2; exit 1; }
SV="$(q 'show server_version_num')"; CV="$(pg_dump --version | sed -E 's/.* ([0-9]+)[.].*/\1/')"
(( CV * 10000 >= SV - SV % 10000 )) || { echo "pg_dump $CV é mais velho que o servidor ($SV): recuso" >&2; exit 1; }
echo "dump lógico (formato custom, COM privilégios) de $(uri key "$SRC") em $FILE; client: $(pg_dump --version)"
# contagens exatas na hora do dump, para a prova de restauração comparar com ELAS e não com o Railway (que já tem linhas novas)
CONT="$(q "select 'expenses', count(*) from expenses union all select 'candidacy_place_votes', count(*) from candidacy_place_votes union all select 'campaign_finance_entries', count(*) from campaign_finance_entries union all select 'votes', count(*) from votes union all select 'person_period_stats', count(*) from person_period_stats union all select 'people', count(*) from people")"
pg_dump "$SRC" -Fc --no-owner -f "$FILE"
chmod 600 "$FILE"
echo "conferindo: pg_restore --list"
pg_restore --list "$FILE" > "$PGDIR/lista.txt" || { echo "FAIL pg_restore --list recusou o dump: NÃO use este arquivo" >&2; exit 1; }
ITENS="$(grep -c . "$PGDIR/lista.txt")"; TABELAS="$(grep -c ' TABLE DATA ' "$PGDIR/lista.txt" || true)"
TAB_PUB="$(q "select count(*) from pg_tables where schemaname in ('public','login')")"
# roles (sem senha) e configurações por role/database: o pg_dump NÃO leva isso; sem elas um restore num projeto novo volta sem statement_timeout e sem permissões
if pg_dumpall --roles-only --no-role-passwords -d "$SRC" > "$ROLES" 2> "$PGDIR/roles.err"; then chmod 600 "$ROLES"; ROLES_OK="gravado em $ROLES"; else ROLES_OK="NÃO foi possível (pg_dumpall recusado pelo Supabase: copie os roles do painel/SQL manualmente)"; fi
{ echo "# ALTER ROLE/DATABASE ... SET (psql \\drds)"; q "select coalesce(r.rolname,'(todos)') || ' @ ' || coalesce(d.datname,'(todos)') || ' : ' || array_to_string(s.setconfig, ', ') from pg_db_role_setting s left join pg_roles r on r.oid = s.setrole left join pg_database d on d.oid = s.setdatabase"; echo
  echo "# extensões"; q "select extname || ' ' || extversion from pg_extension order by 1"; echo
  echo "# schemas e tamanho"; q "select nspname from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema' order by 1"; q "select pg_size_pretty(pg_database_size(current_database()))"; } > "$CFG"; chmod 600 "$CFG"
SHA="$(shasum -a 256 "$FILE" | cut -d' ' -f1)"; TAM="$(du -h "$FILE" | cut -f1)"
ATE="$(date -v+14d +%Y-%m-%d 2>/dev/null || date -d '+14 days' +%Y-%m-%d)"
{
  echo "# Dump final do Supabase ($STAMP)"
  echo "- arquivo: $FILE ($TAM)"; echo "- sha256: $SHA"
  echo "- origem: $(uri key "$SRC"), servidor versão $SV, pg_dump $CV (inclui schemas auth e storage, e os GRANTs; --no-owner)"
  echo "- itens no índice (pg_restore --list): $ITENS; entradas TABLE DATA: $TABELAS; tabelas em public+login na origem: $TAB_PUB (informativo: o pai de tabela particionada não tem TABLE DATA)"
  echo "- roles sem senha: $ROLES_OK"; echo "- configurações por role/database, extensões e schemas: $CFG"
  echo "- contagens exatas no momento do dump (a restauração de prova compara com ESTAS, não com o Railway):"; sed 's/|/ = /; s/^/    /' <<<"$CONT"
  echo "- reter por 14 dias CONTADOS DA DATA EM QUE O PROJETO FOR APAGADO (piso: $ATE, se apagar hoje). Guardar uma 2ª cópia FORA deste computador (disco externo ou nuvem pessoal): o Mac não é cópia de segurança de si mesmo."
  echo "- apagar o projeto exige o portão do plano (critérios i a vi), não esta data."
} > "$REG"; chmod 600 "$REG"
cat "$REG"
[[ "$TABELAS" -ge 1 ]] || { echo "FAIL dump sem nenhuma entrada TABLE DATA" >&2; exit 1; }
echo "OK: dump conferido. Falta a restauração de prova (plano, critério v) antes de apagar o projeto."
