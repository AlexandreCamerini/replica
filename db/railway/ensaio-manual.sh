#!/usr/bin/env bash
# Testes do ensaio que dependiam de mão humana (runbook-railway.md §2, L111), em UM comando por teste. Só lê o database de ensaio; nada vai a produção.
# Uso:
#   bash db/railway/ensaio-manual.sh carga   [--db civico_p2] [--sessoes 12] [--rodadas 3]   # conexões e consultas sob carga, como web_reader (corte de 3 s)  -> critérios E4 e E5
#   bash db/railway/ensaio-manual.sh preview URL [--slug SLUG] [--rotas "/ /pessoas ..."]       # aquecimento do preview da Vercel: abrir 2 vezes cada página, tempo e status  -> C3
#   bash db/railway/ensaio-manual.sh rundue  [--db civico_p2] [--real]                         # run-due contra o ensaio: padrão --dry-run; --real grava no civico_p2 e mede o crescimento
#   (login ponta a ponta: já existe, rode  bash db/railway/login-ensaio.sh  e siga o roteiro do cabeçalho dele; ele usa o civico_ensaio, por desenho.)
# Entradas: URIs dos roles em ~/.config/segueovoto/railway-roles.env (gerado por configurar-dono.sh; nunca impressas). Para medir conexões do cluster na `carga`:
#   DESTINO_URL (superusuário) ou o Railway CLI, como o ensaio-validar.sh. Sem isso a carga roda e o pico de conexões fica "não medido".
# Segredos nunca em argv nem no terminal (.pgpass 0600 temporário). Exit 0 = tudo PASS; 1 = algum FAIL; 2 = uso errado.
set -euo pipefail
export LC_ALL=C LANG=C   # o psql do dono é localizado (pt-BR: "Tempo: 238,425 ms"): sem isto o tempo não era lido e toda consulta virava "erro"
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
source "$HERE/lib-uri.sh"
CMD="${1:-}"; shift || true
DB=civico_p2; SESS=12; RODADAS=3; REAL=0; SLUG=""; ROTAS=""; URL=""
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"
if [[ "$CMD" == preview ]]; then URL="${1:-}"; shift || true; fi
while [[ $# -gt 0 ]]; do case "$1" in
  --db|--sessoes|--rodadas|--slug|--rotas) [[ $# -ge 2 ]] || { echo "$1 pede um valor" >&2; exit 2; }
    case "$1" in --db) DB="$2" ;; --sessoes) SESS="$2" ;; --rodadas) RODADAS="$2" ;; --slug) SLUG="$2" ;; --rotas) ROTAS="$2" ;; esac; shift ;;
  --real) REAL=1 ;; *) echo "opção desconhecida: $1" >&2; exit 2 ;; esac; shift; done
[[ "$CMD" == carga || "$CMD" == preview || "$CMD" == rundue ]] || { sed -n '2,10p' "$0"; exit 2; }
[[ "$DB" =~ ^[a-z_][a-z0-9_]*$ && "$SESS" =~ ^[0-9]+$ && "$RODADAS" =~ ^[0-9]+$ ]] || { echo "valor inválido" >&2; exit 2; }
case "$DB" in postgres|railway|template0|template1|civico_ensaio) echo "recuso o database $DB (civico_ensaio é a central em uso)" >&2; exit 2 ;; esac
(( SESS >= 1 && SESS <= 40 )) || { echo "--sessoes entre 1 e 40" >&2; exit 2; }
PGDIR="$(mktemp -d "${TMPDIR:-/tmp}/civico-man.XXXXXX")"; chmod 700 "$PGDIR"; : > "$PGDIR/pgpass"; chmod 600 "$PGDIR/pgpass"; export PGPASSFILE="$PGDIR/pgpass"
trap 'kill $(jobs -p) 2>/dev/null || true; rm -rf "$PGDIR"' EXIT
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
FALHAS=0; ok() { echo "PASS  $*"; }; bad() { echo "FAIL  $*"; FALHAS=$((FALHAS+1)); }; info() { echo "      $*"; }
role_uri() { # $1=role (web_reader|civico_etl) -> URI sem senha para o database $DB; a senha vai ao pgpass
  [[ -r "$ROLES" ]] || { echo "falta $ROLES: rode configurar-dono.sh --etapa roles" >&2; exit 1; }
  local u; u="$(grep "^$1_URL=" "$ROLES" | head -1 | cut -d= -f2- || true)"; [[ -n "$u" ]] || { echo "sem $1_URL em $ROLES" >&2; exit 1; }
  local full; full="$(secure "$(uri setdb "$u" "$DB")")"; uri pgpass "$full" >> "$PGDIR/pgpass"; uri nopass "$full"
}
ms() { sed -n -e 's/^Time: \([0-9.,]*\) ms.*/\1/p' -e 's/^Tempo: \([0-9.,]*\) ms.*/\1/p' | tail -1 | tr ',' '.'; }   # aceita inglês e português

if [[ "$CMD" == carga ]]; then
  RD="$(role_uri web_reader)"; echo "carga como web_reader em $(uri key "$RD"): $SESS sessões x $RODADAS rodadas"
  PESSOA="49089787-0773-46ea-b78c-5e0f56593de6"   # a pessoa com mais autorias (6.978) no Supabase de 29/11: pior caso de página
  QS=( "select count(*) from people" "select count(*) from votes"
       "select l.number, pr.type || '/' || pr.number || '/' || pr.year, pa.role from proposal_authors pa join proposals pr on pr.id = pa.proposal_id join laws l on l.id = pr.became_law_id where pa.person_id = '$PESSOA'::uuid and pa.role in ('principal','coautor') order by l.sanctioned_on desc"
       "select category, sum(amount_cents)::bigint from expenses where person_id = '$PESSOA'::uuid group by 1 order by 2 desc"
       "select count(*) from votes v join voting_events e on e.id = v.voting_event_id where v.person_id = '$PESSOA'::uuid and e.is_nominal" )
  TMO="$(psql "$RD" -X -At -c "show statement_timeout")"
  [[ "$TMO" == 3s ]] && ok "web_reader com statement_timeout=3s (o mesmo corte da produção)" || bad "web_reader com statement_timeout=$TMO (esperado 3s): esta carga NÃO representa a produção; rode configurar-dono.sh/bootstrap.sql"
  # amostrador do cluster (opcional): conexões totais e do web_reader a cada 1 s
  ADM=""
  if [[ -z "${DESTINO_URL:-}" ]] && command -v railway >/dev/null; then
    V="$(railway variables --service "${RAILWAY_PG_SERVICE:-Postgres}" --kv 2>/dev/null || true)"; DESTINO_URL="$(printf '%s\n' "$V" | grep -E '^DATABASE_PUBLIC_URL=' | head -1 | cut -d= -f2- || true)"; unset V
  fi
  if [[ -n "${DESTINO_URL:-}" ]]; then
    AF="$(secure "$(uri setdb "$DESTINO_URL" postgres)")"; uri pgpass "$AF" >> "$PGDIR/pgpass"; ADM="$(uri nopass "$AF")"; unset DESTINO_URL AF
    MAXC="$(psql "$ADM" -X -At -c "show max_connections")"
    ( while :; do psql "$ADM" -X -At -F '|' -c "select count(*), count(*) filter (where usename='web_reader') from pg_stat_activity where datname is not null" >> "$PGDIR/amostras.txt" 2>/dev/null || true; sleep 1; done ) &
    SAMP=$!; disown "$SAMP" 2>/dev/null || true
  fi
  worker() { local i="$1" r q n t out
    for ((r=1; r<=RODADAS; r++)); do n=0
      for q in "${QS[@]}"; do n=$((n+1))
        out="$(psql "$RD" -X -At -c '\timing on' -c "$q" 2>&1 || true)"; t="$(ms <<<"$out")"
        if grep -qiE 'statement timeout|tempo limite' <<<"$out"; then echo "$n TIMEOUT 3000" >> "$PGDIR/res.txt"
        elif [[ -n "$t" ]] && ! grep -qi '^ERROR' <<<"$out"; then echo "$n OK $t" >> "$PGDIR/res.txt"
        else echo "$n ERRO 0" >> "$PGDIR/res.txt"; printf '%s\n' "$out" | grep -v '^$' | head -2 | tr '\n' ' ' | cut -c1-200 >> "$PGDIR/erros.txt"; echo >> "$PGDIR/erros.txt"; fi
      done
    done; }
  : > "$PGDIR/res.txt"; : > "$PGDIR/erros.txt"; T0=$SECONDS
  for ((i=1; i<=SESS; i++)); do worker "$i" & done
  wait $(jobs -p | grep -v "^${SAMP:-0}$" || true) 2>/dev/null || true
  [[ -n "${SAMP:-}" ]] && kill "$SAMP" 2>/dev/null || true
  echo "terminou em $((SECONDS-T0)) s. Consulta | execuções | máximo ms | média ms | timeouts | erros"
  TO=0; ER=0; MX=0
  for n in 1 2 3 4 5; do
    L="$(awk -v n="$n" '$1==n { c++; if ($2=="TIMEOUT") t++; if ($2=="ERRO") e++; if ($3>m) m=$3; s+=$3 } END { printf "%d %.0f %.0f %d %d", c, m, (c? s/c:0), t, e }' "$PGDIR/res.txt")"
    echo "  q$n | ${L// / | }"; set -- $L; TO=$((TO+$4)); ER=$((ER+$5)); (( $2 > MX )) && MX=$2
  done
  (( TO == 0 )) && ok "nenhuma consulta cortada pelo statement_timeout de 3 s" || bad "$TO consultas cortadas pelo timeout (E4): essas páginas dariam erro; ver o plano de otimização (índices candidatos)"
  (( ER == 0 )) && ok "nenhum erro de execução" || { bad "$ER erros de execução"; info "mensagens mais comuns (n | texto):"; sort "$PGDIR/erros.txt" | uniq -c | sort -rn | head -4 | sed 's/^/        /'; }
  (( MX < 3000 )) && ok "pior tempo $MX ms, abaixo de 3000 ms" || bad "pior tempo $MX ms (>= 3000 ms): E4"
  if [[ -n "$ADM" && -s "$PGDIR/amostras.txt" ]]; then
    PICO="$(cut -d'|' -f1 "$PGDIR/amostras.txt" | sort -n | tail -1)"; PICO_R="$(cut -d'|' -f2 "$PGDIR/amostras.txt" | sort -n | tail -1)"
    info "pico no cluster: $PICO de max_connections=$MAXC; pico do web_reader: $PICO_R (use estes números para fixar os limites de otimizar-civico.sql)"
    (( PICO * 100 <= MAXC * 80 )) && ok "pico de conexões dentro de 80% do máximo (E5)" || bad "pico de conexões acima de 80% do máximo (E5)"
  else info "pico de conexões do cluster: NÃO medido (sem DESTINO_URL nem Railway CLI)"; fi
fi

if [[ "$CMD" == preview ]]; then
  [[ "$URL" =~ ^https?://[^[:space:]]+$ ]] || { echo "uso: ensaio-manual.sh preview https://<preview>.vercel.app [--slug SLUG]" >&2; exit 2; }
  URL="${URL%/}"
  echo "ANTES de rodar, o preview tem de apontar para o $DB (ação do dono na Vercel, só no ambiente Preview): DATA_SOURCE=pg, DATABASE_URL = URI do web_reader no $DB, PG_POOL_MAX=2; redeploy do preview."
  echo "Depois do teste, devolver essas variáveis ao valor anterior. Se a Vercel devolver 401, o preview está protegido: exporte VERCEL_BYPASS=<token de bypass> (nunca na linha de comando)."
  if [[ -z "$SLUG" && -z "$ROTAS" ]]; then RD="$(role_uri web_reader)"; SLUG="$(psql "$RD" -X -At -c "select slug from people order by id limit 1" || true)"; fi
  [[ -n "$ROTAS" ]] || ROTAS="/ /pessoas /pessoa/$SLUG /comecar /api/health/fontes"
  HDR=(); [[ -n "${VERCEL_BYPASS:-}" ]] && HDR=(-H "x-vercel-protection-bypass: ${VERCEL_BYPASS}")
  # PROVA de que o preview lê o $DB (e não o Supabase): o contador de transações do $DB só sobe se alguém o consultou durante o teste
  ADM2=""
  if [[ -z "${DESTINO_URL:-}" ]] && command -v railway >/dev/null; then
    V="$(railway variables --service "${RAILWAY_PG_SERVICE:-Postgres}" --kv 2>/dev/null || true)"; DESTINO_URL="$(printf '%s\n' "$V" | grep -E '^DATABASE_PUBLIC_URL=' | head -1 | cut -d= -f2- || true)"; unset V
  fi
  if [[ -n "${DESTINO_URL:-}" ]]; then AF="$(secure "$(uri setdb "$DESTINO_URL" postgres)")"; uri pgpass "$AF" >> "$PGDIR/pgpass"; ADM2="$(uri nopass "$AF")"; unset DESTINO_URL AF; fi
  xc() { psql "$ADM2" -X -At -c "select xact_commit + xact_rollback from pg_stat_database where datname = '$DB'"; }
  SAMP2=""
  if [[ -n "$ADM2" ]]; then
    XA="$(xc)"; : > "$PGDIR/wr.txt"
    # a cada 0,5 s: conexões do web_reader por database, em QUALQUER database do cluster (mostra para onde o preview realmente conecta)
    ( while :; do psql "$ADM2" -X -At -F '|' -c "select coalesce(datname,'-'), count(*) from pg_stat_activity where usename = 'web_reader' group by 1" >> "$PGDIR/wr.txt" 2>/dev/null || true; sleep 0.5; done ) &
    SAMP2=$!; disown "$SAMP2" 2>/dev/null || true
  fi
  PROTEGIDO=0
  for rota in $ROTAS; do
    for abertura in 1 2; do
      R="$(curl -s -o /dev/null -m 30 ${HDR[@]+"${HDR[@]}"} -w '%{http_code} %{time_total} %{redirect_url}' "$URL$rota$([[ "$rota" == *\?* ]] && echo '&' || echo '?')ensaio=$RANDOM$RANDOM" || echo "000 99 ")"; code="${R%% *}"; REST="${R#* }"; tt="${REST%% *}"; red="${REST#* }"
      if [[ "$code" =~ ^30 && "$red" == *vercel.com/* ]]; then
        bad "o preview está PROTEGIDO pela Vercel (redireciona para o login: HTTP $code). Sem token, o curl não passa. Gere em Vercel > replica > Settings > Deployment Protection > Protection Bypass for Automation e exporte VERCEL_BYPASS (read -r -s \"VERCEL_BYPASS?Token: \"; export VERCEL_BYPASS)."
        PROTEGIDO=1; break 2
      fi
      lim=6; (( abertura == 2 )) && lim=3
      if [[ "$code" != 200 ]]; then bad "$rota (abertura $abertura): HTTP $code"
      elif awk -v t="$tt" -v l="$lim" 'BEGIN{exit !(t+0 >= l)}'; then bad "$rota (abertura $abertura): ${tt}s >= ${lim}s"
      else ok "$rota (abertura $abertura): HTTP 200 em ${tt}s"; fi
    done
  done
  if (( PROTEGIDO )); then info "teste interrompido: nenhuma página foi aberta, então a prova de leitura do $DB também não vale"
  elif [[ -n "$ADM2" ]]; then
    # 1) conexões do web_reader abertas AGORA no $DB (a função da Vercel mantém a conexão ~20 s depois do pedido); 2) o contador de transações só é gravado pelo Postgres
    #    quando a conexão fica ociosa (até ~10 s), por isso a espera antes da 2ª leitura: sem ela o contador parecia zerar mesmo com o preview lendo o banco.
    echo "      aguardando 15 s para o Postgres gravar os contadores..."; sleep 15
    [[ -z "$SAMP2" ]] || kill "$SAMP2" 2>/dev/null || true
    ACT="$(awk -F'|' -v d="$DB" '$1==d && $2>m {m=$2} END {print m+0}' "$PGDIR/wr.txt")"
    info "pico de conexões do web_reader por database durante o teste (database | pico):"
    awk -F'|' 'NF==2 && $2>m[$1] {m[$1]=$2} END {for (k in m) print "        " k " | " m[k]}' "$PGDIR/wr.txt" | sort
    XB="$(xc)"; D=$(( XB - XA ))
    if (( ACT >= 1 || D >= 5 )); then ok "o preview LEU o $DB: $ACT conexão(ões) do web_reader abertas durante o teste e $D transações registradas"
    else bad "o $DB não viu o preview (0 conexões do web_reader e $D transações): a variável da branch NÃO pegou (o valor geral do Preview pode ter prevalecido) ou o preview lê outro banco"; fi
  else info "prova de que o preview lê o $DB: NÃO feita (sem DESTINO_URL nem Railway CLI ligado)"; fi
  info "limite: 1ª abertura (a frio) < 6 s; 2ª abertura (aquecida) < 3 s. Olhe também a página no navegador: texto e dados, não só o status."
fi

if [[ "$CMD" == rundue ]]; then
  ET="$(role_uri civico_etl)"; PY="${CIVICO_ETL_PYTHON:-$ROOT/etl/.venv/bin/python}"
  if [[ ! -x "$PY" ]]; then CM="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"; [[ -n "$CM" && -x "${CM%/.git}/etl/.venv/bin/python" ]] && PY="${CM%/.git}/etl/.venv/bin/python"; fi
  [[ -x "$PY" ]] || { echo "falta o Python do ETL (cd etl && python3 -m venv .venv && .venv/bin/pip install -e .), ou exporte CIVICO_ETL_PYTHON" >&2; exit 1; }
  tam() { psql "$ET" -X -At -c "select pg_database_size(current_database()), (select count(*) from ingest_runs)"; }
  ANTES="$(tam)"; echo "antes: tamanho/ingest_runs = ${ANTES/|/ / }"
  if [[ "$REAL" == 1 ]]; then
    read -r -p "Vai GRAVAR no $DB (ensaio, descartável) por até ${ETL_DEADLINE_MIN:-30} min. Digite $DB para confirmar: " C; [[ "$C" == "$DB" ]] || { echo "cancelado"; exit 1; }
    ARGS=(run-due); [[ -n "${ETL_ONLY:-}" ]] && ARGS=(run-due --only "$ETL_ONLY" --force); [[ -n "${ETL_ARGS:-}" ]] && read -r -a ARGS <<< "$ETL_ARGS"   # ETL_ARGS="tse.candidatos --all --year 2024": comando direto, sem o limite por tarefa da agenda
  else ARGS=(run-due --dry-run); fi
  export ETL_DATABASE_URL="$(grep "^civico_etl_URL=" "$ROLES" | head -1 | cut -d= -f2- || true)"
  ETL_DATABASE_URL="$(secure "$(uri setdb "$ETL_DATABASE_URL" "$DB")")"
  export ETL_DEADLINE_MIN="${ETL_DEADLINE_MIN:-30}" ETL_STATE_DIR="$PGDIR/estado"; unset ETL_ALERT_WEBHOOK; mkdir -p "$ETL_STATE_DIR"
  case "$ETL_DATABASE_URL" in *"/$DB"*) ;; *) echo "a URI do ETL não aponta para $DB: recuso" >&2; exit 1 ;; esac
  mkdir -p "$HOME/.config/segueovoto"; RLOG="$HOME/.config/segueovoto/rundue-$(date +%Y-%m-%d-%H%M).log"
  T0=$SECONDS; ( cd "$ROOT/etl" && "$PY" -m civico_etl.cli "${ARGS[@]}" ) 2>&1 | sed -e "s#$ETL_DATABASE_URL#<URI>#g" | tee "$RLOG" | tail -25; rc=${PIPESTATUS[0]}
  echo "log completo (sem segredo): $RLOG"; echo "invariantes quebradas (linhas ERROR):"; grep -E ' ERROR | FALHA|violad|quebrad' "$RLOG" | head -12 | cut -c1-260 | sed 's/^/        /'
  grep -q 'adiadas por falta de tempo' "$RLOG" && info "tarefas ADIADAS por falta de tempo: o prazo de ${ETL_DEADLINE_MIN}min é curto para elas; para medir uma rodada real use ETL_DEADLINE_MIN=225 (o mesmo do launchd de produção)"
  DEPOIS="$(tam)"; echo "depois: tamanho/ingest_runs = ${DEPOIS/|/ / } ($((SECONDS-T0)) s, exit $rc)"
  [[ "$rc" == 0 || "$rc" == 2 ]] && ok "run-due terminou (exit $rc)" || bad "run-due falhou (exit $rc)"
  info "agora leia a memória e o disco do serviço Postgres no Railway (painel Metrics) ou peça ao agente: é o número do runbook §4c"
fi
echo; [[ $FALHAS == 0 ]] && echo "RESULTADO: tudo PASS" || echo "RESULTADO: $FALHAS FAIL(s)"
[[ $FALHAS == 0 ]]
