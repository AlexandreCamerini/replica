#!/usr/bin/env bash
# Ensaio P2 do corte Supabase -> Railway em UM comando (replica/runbook-railway.md §2). Orquestra, nesta ordem:
#   1. pré-checagens SÓ LEITURA na origem (e-mail duplicado por caixa = 0; 0142/0143/0144 aplicadas) e no destino (o database não é a central em uso);
#   2. foto do que é de outras apps no cluster (ensaio-validar.sh snapshot);
#   3. railway-copy.sh --refazer (dump, bootstrap, restore, ANALYZE), com o tempo de cada etapa;
#   4. ensaio-validar.sh validar (diff origem x destino, ambiente, outras apps intactas, testes por role, tamanho, conexões);
#   5. o REGISTRO do §2 ("Medido") num arquivo e na tela, para você colar de volta, com a janela UTC da cópia
#      (o Claude usa a janela para ler a memória do Postgres do Railway durante o ensaio).
# Nunca mostra senha nem URI: só host:porta/banco. Senhas ficam num .pgpass 0600 temporário (apagado ao sair). Log sem segredo em ~/.config/segueovoto/.
# NÃO faz o corte: não toca em Vercel, GitHub, Keychain nem no database `civico`. A origem (Supabase) só é lida.
#
# Uso (da raiz do repositório, no seu terminal, com `railway login && railway link` feitos):
#   bash db/railway/ensaio-p2.sh                 # o ensaio (database padrão: civico_p2)
#   bash db/railway/ensaio-p2.sh --db NOME       # outro database de ensaio (nunca civico; civico_ensaio só se não for a central em uso)
#   bash db/railway/ensaio-p2.sh limpar [--db N] # apaga SÓ o database de ensaio (depois de aprovado e registrado), com confirmação digitada
#   bash db/railway/ensaio-p2.sh vigiar [--db N] [--horas H]  # só leitura: 1 linha por minuto (reinício do Postgres, conexões, tamanho) por H horas (padrão 24); avisa se o Postgres reiniciar. Para as 24 h pós-corte (use --db civico)
#                                                # Critérios de parada (runbook §4c): reinício do Postgres, restore > PARADA_RESTORE_S (2700 s), total > PARADA_TOTAL_S (3600 s), FAIL no validar.
# Variáveis: ORIGEM_URL (senão pergunta oculto), DESTINO_URL (senão Railway CLI), ROLES (padrão ~/.config/segueovoto/railway-roles.env),
#            ENSAIO_SIM=1 (SÓ para teste local: sem confirmações digitadas, sem tty; recusado com destino fora do local).
#
# POR QUE civico_p2 E NÃO civico_ensaio: o database civico_ensaio é HOJE o banco da central admin em produção (migrações 0150..0161, admin_central,
# passkey cadastrada). `--refazer` apaga o database inteiro: derrubaria a central e perderia o cadastro da passkey. Este script recusa
# civico_ensaio enquanto tiver login.central_passkeys (0161; o Supabase não a tem, então uma cópia do Supabase não dispara a guarda) (ENSAIO_APAGA_CENTRAL=sim passa por cima: só com a central fora do ar de propósito).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/db/railway"
# shellcheck source=db/railway/lib-uri.sh
source "$HERE/lib-uri.sh"

CMD=rodar; DB="${ENSAIO_DB:-civico_p2}"
case "${1:-}" in limpar|vigiar) CMD="$1"; shift ;; esac
HORAS=24; CICLOS=""
while [[ $# -gt 0 ]]; do case "$1" in --db) DB="${2:?--db precisa de um nome}"; shift ;; --horas) HORAS="${2:?}"; shift ;; --ciclos) CICLOS="${2:?}"; shift ;; -h|--help) sed -n '2,24p' "$0"; exit 0 ;; *) echo "opção desconhecida: $1" >&2; exit 2 ;; esac; shift; done
SIM="${ENSAIO_SIM:-0}"
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"
CFG="$HOME/.config/segueovoto"

die() { echo "ERRO: $*" >&2; exit 1; }
passo() { printf '\n== %s\n' "$*"; }
[[ "$DB" =~ ^[a-z_][a-z0-9_]*$ ]] || die "--db inválido: $DB"
case "$DB" in civico) [[ "$CMD" == vigiar ]] || die "'civico' é o database do CORTE (P3), não do ensaio. Use o padrão civico_p2." ;; postgres|railway|template0|template1) die "recuso o database $DB" ;; esac
# o pg_dump do PATH pode ser velho (16): a origem é Postgres 17 e o railway-copy.sh recusa cliente mais velho. Usa o mais novo do Homebrew (18, senão 17) à frente do PATH.
for d in /opt/homebrew/opt/postgresql@18/bin /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@18/bin /usr/local/opt/postgresql@17/bin; do
  [[ -x "$d/pg_dump" ]] && { export PATH="$d:$PATH"; break; }
done
for c in psql pg_dump pg_restore vacuumdb python3; do command -v "$c" >/dev/null || die "$c não encontrado (brew install postgresql@17)"; done
if [[ "$SIM" != 1 ]]; then [[ -t 0 ]] || die "rode num terminal interativo"; fi

PGDIR="$(mktemp -d "${TMPDIR:-/tmp}/civico-p2.XXXXXX")"; chmod 700 "$PGDIR"; trap 'rm -rf "$PGDIR"' EXIT
: > "$PGDIR/pgpass"; chmod 600 "$PGDIR/pgpass"; export PGPASSFILE="$PGDIR/pgpass"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
Q=(-X -v ON_ERROR_STOP=1 -At)
ask() { # ask "mensagem" valor_esperado
  [[ "$SIM" == 1 ]] && return 0
  local a; read -r -p "$1 Digite '$2' para continuar: " a; [[ "$a" == "$2" ]] || { echo "Nada alterado."; exit 1; }
}

# ---- destino (a URI com senha só passa por ambiente) ------------------------------------------------------------------------------
if [[ -z "${DESTINO_URL:-}" ]]; then
  command -v railway >/dev/null || die "railway CLI não encontrado e DESTINO_URL não definida"
  VARS="$(railway variables --service "${RAILWAY_PG_SERVICE:-Postgres}" --kv)" || die "railway variables falhou (railway login / railway link feitos?)"
  DESTINO_URL="$(grep -E '^DATABASE_PUBLIC_URL=' <<<"$VARS" | head -1 | cut -d= -f2- || true)"
  [[ -n "$DESTINO_URL" ]] || DESTINO_URL="$(grep -E '^DATABASE_URL=' <<<"$VARS" | head -1 | cut -d= -f2- || true)"
  unset VARS
  [[ -n "$DESTINO_URL" ]] || die "Railway CLI não devolveu DATABASE_PUBLIC_URL nem DATABASE_URL"
fi
[[ "$DESTINO_URL" =~ ^postgres(ql)?:// ]] || die "DESTINO_URL não começa com postgres://"
export DESTINO_URL
ADM_FULL="$(secure "$(uri setdb "$DESTINO_URL" postgres)")"; DST_FULL="$(secure "$(uri setdb "$DESTINO_URL" "$DB")")"
uri pgpass "$ADM_FULL" >> "$PGDIR/pgpass"
ADMIN="$(uri nopass "$ADM_FULL")"; DESTINO="$(uri nopass "$DST_FULL")"
if [[ "$SIM" == 1 ]] && ! is_local "$ADM_FULL"; then die "ENSAIO_SIM=1 só vale com destino local"; fi
unset ADM_FULL DST_FULL

# ---- limpar -------------------------------------------------------------------------------------------------------------------------
if [[ "$CMD" == limpar ]]; then
  case "$DB" in civico_ensaio) die "civico_ensaio é o banco da central: não apago por aqui" ;; esac
  passo "limpar: apagar o database de ensaio $DB em $(uri key "$ADMIN" | sed 's#/[^/]*$##')"
  [[ "$(psql "$ADMIN" "${Q[@]}" -c "select exists (select 1 from pg_database where datname = '$DB')")" == t ]] || die "o database $DB não existe: nada a apagar"
  [[ "$(psql "$ADMIN" "${Q[@]}" -c "select coalesce(shobj_description(oid,'pg_database'),'') from pg_database where datname = '$DB'")" == segueovoto ]] \
    || die "o database $DB não tem a marca 'segueovoto': pode ser de outra app. Recuso apagar."
  echo "   tamanho: $(psql "$ADMIN" "${Q[@]}" -c "select pg_size_pretty(pg_database_size('$DB'))")"
  ask "   ATENÇÃO: vou APAGAR o database $DB (só ele). Só depois de colar o registro do ensaio." "$DB"
  psql "$ADMIN" "${Q[@]}" -c "drop database \"$DB\" with (force)"
  echo "   apagado."; exit 0
fi

# ---- vigiar (só leitura; o Mac precisa ficar ligado e acordado) ---------------------------------------------------------------------
if [[ "$CMD" == vigiar ]]; then
  [[ "$HORAS" =~ ^[0-9]+$ ]] || die "--horas precisa ser inteiro"
  N="${CICLOS:-$((HORAS * 60))}"; INT="${VIGIAR_S:-60}"
  consulta_vigia="select to_char(now() at time zone 'utc', 'HH24:MI:SS') || 'Z postmaster=' || to_char(pg_postmaster_start_time() at time zone 'utc', 'YYYY-MM-DD\"T\"HH24:MI:SS') || ' conexoes=' || (select count(*) from pg_stat_activity where backend_type = 'client backend') || ' ativas=' || (select count(*) from pg_stat_activity where backend_type = 'client backend' and state = 'active') || ' db_mb=' || coalesce((select pg_database_size(datname) / 1048576 from pg_database where datname = '$DB'), -1)"
  echo "vigiando $(uri key "$ADMIN" | sed 's#/[^/]*$##') (database $DB) por $N amostra(s) de ${INT}s. Ctrl-C para parar. Memória não sai por SQL: use o painel do Railway (Metrics do serviço Postgres) ou peça ao Claude para ler."
  PRIMEIRO=""; i=0
  while (( i < N )); do
    L="$(psql "$ADMIN" "${Q[@]}" -c "$consulta_vigia" 2>&1 | tail -1)" || true
    PM="$(sed -n 's/.*postmaster=\([^ ]*\).*/\1/p' <<<"$L")"
    if [[ -z "$PM" ]]; then echo "$L  !!! SEM RESPOSTA do Postgres: possível reinício; confira o painel"
    else
      [[ -n "$PRIMEIRO" ]] || PRIMEIRO="$PM"
      if [[ "$PM" != "$PRIMEIRO" ]]; then echo "$L  !!! REINÍCIO DO POSTGRES desde o início da vigília: CRITÉRIO DE PARADA (runbook §4c)"; printf '\a'; else echo "$L"; fi
    fi
    i=$((i + 1)); (( i < N )) && sleep "$INT"
  done
  exit 0
fi

# ---- origem -------------------------------------------------------------------------------------------------------------------------
if [[ -z "${ORIGEM_URL:-}" ]]; then echo "Cole a URI de LEITURA do Supabase (postgres://...). Nada será exibido."; read -r -s ORIGEM_URL; echo; fi
[[ "$ORIGEM_URL" =~ ^postgres(ql)?:// ]] || die "ORIGEM_URL não começa com postgres://"
export ORIGEM_URL
ORI_FULL="$(secure "$ORIGEM_URL")"; uri pgpass "$ORI_FULL" >> "$PGDIR/pgpass"; ORIGEM="$(uri nopass "$ORI_FULL")"
[[ "$(uri key "$ORI_FULL")" != "$(uri key "$(secure "$(uri setdb "$DESTINO_URL" "$DB")")")" ]] || die "origem e destino são o mesmo database"
unset ORI_FULL

mkdir -p "$CFG"; chmod 700 "$CFG"
TS="$(date +%F-%H%M)"; LOG="$CFG/ensaio-p2-$TS.log"; REG="$CFG/ensaio-p2-$TS-registro.md"; : > "$LOG"; chmod 600 "$LOG"
say() { echo "$@" | tee -a "$LOG"; }
say "Origem : $(uri key "$ORIGEM")   (só leitura)"
say "Destino: $(uri key "$DESTINO")  (ensaio; será APAGADO e recriado)"

passo "1/5 pré-checagens (só leitura)"
DUP="$(psql "$ORIGEM" "${Q[@]}" -c "select count(*) - count(distinct lower(email)) from auth.users where email is not null")" || die "não consegui ler auth.users na origem"
[[ "$DUP" == 0 ]] || die "origem tem $DUP e-mail(s) duplicado(s) por caixa (§2): resolva na origem antes (o COPY do stub quebraria)"
say "   e-mails duplicados por caixa na origem: 0"
MIG="$(psql "$ORIGEM" "${Q[@]}" -c "select count(*) from schema_migrations where filename in ('0142_drop_expenses_supplier_doc_idx.sql','0143_login_pg.sql','0144_login_codes_nonce.sql')")"
[[ "$MIG" == 3 ]] || die "a origem não tem as 3 migrações 0142/0143/0144 (tem $MIG): rode MIGRATE_ATE=0144 bash etl/deploy/prod-migrate.sh (runbook §1, item 4)"
say "   0142, 0143 e 0144 aplicadas na origem"
# guarda do destino: o database de ensaio não pode ser o da central em uso
if [[ "$(psql "$ADMIN" "${Q[@]}" -c "select exists (select 1 from pg_database where datname = '$DB')")" == t ]]; then
  CENTRAL="$(psql "$DESTINO" "${Q[@]}" -c "select (to_regclass('login.central_passkeys') is not null or coalesce(shobj_description(oid, 'pg_database'), '') = 'segueovoto:central')::int from pg_database where datname = current_database()" 2>/dev/null || echo erro)"
  if [[ "$CENTRAL" != 0 && "${ENSAIO_APAGA_CENTRAL:-}" != sim ]]; then
    die "o database $DB tem a marca da central viva (tabela login.central_passkeys, da 0161, que o Supabase não tem): é o banco em uso da central. --refazer o apagaria. Use o padrão civico_p2."
  fi
  say "   database $DB já existe: será refeito ($(psql "$ADMIN" "${Q[@]}" -c "select pg_size_pretty(pg_database_size('$DB'))"))"
else say "   database $DB ainda não existe: será criado"; fi
say "   cluster: $(psql "$ADMIN" "${Q[@]}" -c "select version()" | cut -d, -f1) | max_connections=$(psql "$ADMIN" "${Q[@]}" -c 'show max_connections') shared_buffers=$(psql "$ADMIN" "${Q[@]}" -c 'show shared_buffers')"
say "   tamanho dos databases do cluster:"
psql "$ADMIN" "${Q[@]}" -c "select '     ' || datname || ' ' || pg_size_pretty(pg_database_size(datname)) from pg_database where datallowconn order by pg_database_size(datname) desc" | tee -a "$LOG"

cat <<EOF

   O que vai acontecer: o Postgres do Railway é COMPARTILHADO (mydata, casacheia, a central). A cópia grava ~5 GB e reconstrói índices:
   pode competir por memória (limite hoje: 2 GB; ver o relatório de memória) e deixar as outras apps mais lentas durante alguns minutos.
   PAUSE os escritores antes (runbook §3: etl.yml, etl-pauta.yml, etl-rascunho.yml, launchd sapl-prod): se o ETL escrever na origem durante o ensaio, o diff acusa FALSO FAIL; a madrugada é a janela do ETL.
   Faça de madrugada, com a memória do serviço Postgres já decidida (replica/runbook-railway.md, pré-voo 4).
EOF
ask "   Iniciar o ensaio em $DB?" "$DB"

passo "2/5 foto das outras apps do cluster (antes)"
bash "$HERE/ensaio-validar.sh" snapshot "$PGDIR/antes.txt" --db "$DB" 2>&1 | tee -a "$LOG"

passo "3/5 cópia: railway-copy.sh --db $DB --refazer"
# amostrador sem credencial nova: a cada AMOSTRA_S s grava início do postmaster (reinício/crash recovery muda), conexões, ativas e tamanho do database
amostra() { psql "$ADMIN" "${Q[@]}" -F '|' -c "select to_char(now() at time zone 'utc', 'HH24:MI:SS'), to_char(pg_postmaster_start_time() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'), (select count(*) from pg_stat_activity where backend_type = 'client backend'), (select count(*) from pg_stat_activity where backend_type = 'client backend' and state = 'active'), coalesce((select pg_database_size(datname) / 1048576 from pg_database where datname = '$DB'), 0)" 2>/dev/null || echo "$(date -u +%H:%M:%S)|SEM_RESPOSTA|0|0|0"; }
: > "$PGDIR/amostras.txt"
( while :; do amostra >> "$PGDIR/amostras.txt"; sleep "${AMOSTRA_S:-15}"; done ) & AMO=$!
trap 'kill $AMO 2>/dev/null || true; { wait $AMO; } 2>/dev/null || true; rm -rf "$PGDIR"' EXIT
T_INI="$(date -u +%FT%TZ)"; T0=$SECONDS
COPY=(bash "$HERE/railway-copy.sh" --db "$DB" --refazer); [[ "$SIM" == 1 ]] && COPY+=(--sim)
set +e; "${COPY[@]}" 2>&1 | tee -a "$LOG"; RC_COPY=${PIPESTATUS[0]}; set -e
T_FIM="$(date -u +%FT%TZ)"; DUR_COPY=$((SECONDS - T0))
# o código de saída sozinho não basta (já houve erro de variável que não derrubou o script): a cópia só vale se imprimiu o quadro de tempos
{ [[ $RC_COPY == 0 ]] && grep -q '^Tempos:' "$LOG"; } || { say; say "A CÓPIA FALHOU (código $RC_COPY). Veja o log: $LOG. O destino $DB pode estar incompleto: rode de novo (ele refaz tudo)."; exit 1; }

passo "4/5 validação: ensaio-validar.sh validar"
VAL=(bash "$HERE/ensaio-validar.sh" validar --db "$DB" --antes "$PGDIR/antes.txt" --roles "$ROLES")
set +e; "${VAL[@]}" 2>&1 | tee "$PGDIR/validar.txt" | tee -a "$LOG"; RC_VAL=${PIPESTATUS[0]}; set -e

kill $AMO 2>/dev/null || true; { wait $AMO; } 2>/dev/null || true; amostra >> "$PGDIR/amostras.txt"
passo "5/5 registro (runbook §2, tabela 'Medido')"
dump_line="$(grep -E '^   [0-9.,]+[KMG]? \(schemas:' "$LOG" | head -1 | sed 's/^ *//' || true)"
tempos="$(sed -n '/^Tempos:/,/total$/p' "$LOG" | grep -v '^Tempos:' | sed 's/^ */    /' || true)"
n_pass="$(grep -c '^  PASS' "$PGDIR/validar.txt" || true)"; n_fail="$(grep -c '^  FAIL' "$PGDIR/validar.txt" || true)"
falhas="$(grep '^  FAIL' "$PGDIR/validar.txt" | sed 's/^ */    /' || true)"
pulados="$(grep -E '^  \(pulado' "$PGDIR/validar.txt" | sed 's/^ */    /' || true)"
tam="$(grep -E '^tamanho d' "$PGDIR/validar.txt" | sed 's/^/    /' || true)"
con="$(grep -E '^(conexões|  por database)' "$PGDIR/validar.txt" | sed 's/^/    /' || true)"
fria="$(grep -E 'consulta fria' "$PGDIR/validar.txt" | sed 's/^ */    /' || true)"
nmax="$(psql "$ADMIN" "${Q[@]}" -c "select pg_size_pretty(pg_database_size('$DB'))")"
n_am="$(wc -l < "$PGDIR/amostras.txt" | tr -d ' ')"
n_pm="$(cut -d'|' -f2 "$PGDIR/amostras.txt" | sort -u | grep -c . || true)"
pico_con="$(cut -d'|' -f3 "$PGDIR/amostras.txt" | sort -n | tail -1)"; pico_ativas="$(cut -d'|' -f4 "$PGDIR/amostras.txt" | sort -n | tail -1)"; pico_mb="$(cut -d'|' -f5 "$PGDIR/amostras.txt" | sort -n | tail -1)"
restore_s="$(grep -E 's  restore ' "$LOG" | head -1 | sed -E 's/^ *([0-9]+)s.*/\1/' || true)"; restore_s="${restore_s:-0}"
LIM_R="${PARADA_RESTORE_S:-2700}"; LIM_T="${PARADA_TOTAL_S:-3600}"
PARADAS=""
[[ "$n_pm" -le 1 ]] || PARADAS="$PARADAS reinício do Postgres durante a janela ($n_pm instantes de postmaster nas amostras);"
grep -q 'SEM_RESPOSTA' "$PGDIR/amostras.txt" && PARADAS="$PARADAS Postgres sem resposta em alguma amostra;"
(( restore_s <= LIM_R )) || PARADAS="$PARADAS restore levou ${restore_s}s (limite ${LIM_R}s);"
dest_s="$(grep -E 's  destino: database e bootstrap' "$LOG" | head -1 | sed -E 's/^ *([0-9]+)s.*/\1/' || true)"; dest_s="${dest_s:-0}"
# a etapa "destino" inclui a confirmação DIGITADA por você (tempo humano): fica fora do limite de tempo total
DUR_UTIL=$((DUR_COPY - dest_s))
(( DUR_UTIL <= LIM_T )) || PARADAS="$PARADAS cópia levou ${DUR_UTIL}s sem a etapa destino (limite ${LIM_T}s);"
crit() { grep -q "^  $1" "$PGDIR/validar.txt" && echo "sim" || echo "NÃO"; }
VEREDITO="REPROVADO"; [[ $RC_VAL == 0 && $n_fail == 0 && -z "$pulados" ]] && VEREDITO="APROVADO nos itens automáticos (faltam os manuais abaixo)"
[[ $RC_VAL == 0 && -n "$pulados" ]] && VEREDITO="INCOMPLETO: há checagem pulada (veja 'pulados')"
[[ -z "$PARADAS" ]] || VEREDITO="PARADA — critério de parada batido:$PARADAS (runbook §4c: o que fazer)"
{
cat <<EOF
## Registro do ensaio P2 — $TS (database $DB, $(uri key "$DESTINO" | sed 's#/[^/]*$##'))
Janela da cópia (UTC): $T_INI até $T_FIM  (${DUR_COPY}s de relógio)
Veredito automático: **$VEREDITO**  (PASS=$n_pass FAIL=$n_fail; validar saiu com $RC_VAL)

| Item | Medido |
|---|---|
| Tempo por etapa e total | ver bloco "Tempos" abaixo |
| Tamanho do dump | ${dump_line:-NÃO ENCONTRADO NO LOG} |
| Tamanho do database no destino | $nmax |
| Conexões do site sob carga | PREENCHER (navegar 5 min no preview apontado ao $DB; \`select usename, count(*) from pg_stat_activity where datname = '$DB' group by 1\`) |
| Crescimento de disco de um run-due completo | PREENCHER (\`civico-etl run-due\` contra $DB; antes/depois de \`pg_database_size\`) |
| Folga do volume | o Claude lê DISK_USAGE_GB do serviço Postgres; ou painel do Railway |
| Memória do serviço Postgres na janela | o Claude lê MEMORY_USAGE_GB/limite na janela acima (cole só este registro); critério: runbook §4c (>= 1,95 GB por >= 15 min = alerta) |
| Amostras durante a cópia (a cada ${AMOSTRA_S:-15}s, sem credencial nova) | $n_am amostras; instantes de postmaster: $n_pm (1 = sem reinício); pico de conexões no cluster: $pico_con; pico de ativas: $pico_ativas; tamanho máximo do database: ${pico_mb} MB |

Critérios do §2 (automáticos):
- diff origem x destino vazio (contagens exatas, índices, policies, RLS, grants): $(crit 'PASS  diff vazio')
- PUBLIC sem CONNECT / datacl sem PUBLIC: $(crit 'PASS  PUBLIC sem CONNECT') / $(crit 'PASS  datacl sem PUBLIC')
- dono do database = civico_etl; 0 objetos de public com outro dono: $(crit 'PASS  dono do database') / $(crit 'PASS  0 objetos de public')
- statement_timeout 3s (web_reader) e 8s (web_writer), idle_in_transaction nos dois: $(crit 'PASS  web_reader statement_timeout 3s') / $(crit 'PASS  web_writer statement_timeout 8s') / $(crit 'PASS  idle_in_transaction')
- outras apps intactas (roles, membros, configs, datacl): $(crit 'PASS  roles, membros')
- testes por role (leitura, timeout real de 3 s, escrita negada, login.*, RLS): $(crit 'PASS  web_reader: consulta de 5s')
Critérios de parada (runbook §4c): reinício do Postgres: $([[ "$n_pm" -le 1 ]] && echo NÃO || echo SIM); restore ${restore_s}s de ${LIM_R}s; cópia ${DUR_UTIL}s de ${LIM_T}s (sem os ${dest_s}s da etapa destino, que inclui a sua confirmação digitada). Batidos:${PARADAS:- nenhum}
Manuais (você): login ponta a ponta (e-mail real, código, cookie, sair, apagar a conta de teste); preview da Vercel apontado ao $DB sem timeout de 3 s nas páginas principais (home, lista de pessoas, uma pessoa, estados; abrir 2 vezes).

Tempos:
$tempos

Tamanhos e conexões:
$tam
$con
$fria

Falhas:
${falhas:-    nenhuma}
Pulados:
${pulados:-    nenhum}
Log completo (sem segredo): $LOG
EOF
} | tee "$REG"; chmod 600 "$REG"
echo
echo "Registro gravado em $REG. Cole o conteúdo de volta no chat."
echo "Quando aprovado e colado, para liberar o espaço: bash db/railway/ensaio-p2.sh limpar --db $DB"
[[ $RC_VAL == 0 && $n_fail == 0 && -z "$pulados" && -z "$PARADAS" ]] || exit 1
