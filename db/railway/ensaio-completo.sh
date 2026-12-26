#!/usr/bin/env bash
# Ensaio P2 do lado do site, de ponta a ponta, em UM comando (runbook-railway.md §2). Faz, nesta ordem:
#   0. confere os pré-requisitos e pede o token de bypass da Vercel (oculto)
#   1. carga: 20 sessões como web_reader no civico_p2, com o corte de 3 s e o pico de conexões do cluster       (E4, E5)
#   2. liga o PREVIEW da branch ao civico_p2 (só Preview da branch; Production não é tocada) e espera o deploy
#   3. abre as páginas do preview duas vezes e PROVA que elas leram o civico_p2                                  (C3)
#   4. compara /api/health/fontes do preview com o de produção (o vigia)
#   5. DEVOLVE o preview ao normal: sempre, mesmo se algo falhar ou você apertar Ctrl-C
#   6. imprime o resumo PASS/FAIL de cada etapa
# Uso:  bash db/railway/ensaio-completo.sh [--dry-run] [--sem-carga]
#   --dry-run   não mexe em nada: mostra o que faria (a Vercel só é lida) e testa o fluxo
#   --sem-carga pula a etapa 1
# Entradas: ~/.config/segueovoto/railway-roles.env; `railway link` feito nesta pasta; `npx vercel login` feito.
# O token de bypass vem de Vercel > replica > Settings > Deployment Protection > Protection Bypass for Automation (ou da variável VERCEL_BYPASS).
# Nada de segredo é impresso. Exit 0 = tudo PASS; 1 = algum FAIL ou erro; 2 = uso errado.
set -uo pipefail
export LC_ALL=C LANG=C
HERE="$(cd "$(dirname "$0")" && pwd)"
DRY=0; CARGA=1; DB=civico_p2; SCOPE="${VERCEL_SCOPE:-sementedev}"
for a in "$@"; do case "$a" in --dry-run) DRY=1 ;; --sem-carga) CARGA=0 ;; *) echo "opção desconhecida: $a" >&2; exit 2 ;; esac; done
(( DRY )) && CARGA=0
DRYFLAG=(); (( DRY )) && DRYFLAG=(--dry-run)
RES=(); LIGADO=0; URL=""
etapa() { echo; echo "==================== $* ===================="; }
reg()   { RES+=("$1|$2"); }

limpar() {  # SEMPRE roda ao sair: devolve o preview ao normal e apaga o segredo do ambiente
  local rc=$?; trap - EXIT INT TERM
  if (( LIGADO )); then
    etapa "5. devolvendo o preview ao normal"
    if bash "$HERE/ensaio-preview.sh" desligar --sim ${DRYFLAG[@]+"${DRYFLAG[@]}"}; then reg "5 preview devolvido ao normal" PASS
    else reg "5 preview devolvido ao normal" FAIL; echo "ATENÇÃO: o desligar falhou. Rode à mão: bash db/railway/ensaio-preview.sh desligar" >&2; fi
  fi
  unset VERCEL_BYPASS DESTINO_URL
  etapa "RESUMO"; local f=0 r
  for r in "${RES[@]}"; do printf '%-48s %s\n' "${r%%|*}" "${r##*|}"; [[ "${r##*|}" == PASS || "${r##*|}" == "n/a" ]] || f=1; done
  (( f == 0 )) && echo "RESULTADO: tudo PASS" || echo "RESULTADO: há FAIL: não siga para o corte sem entender cada um"
  exit $(( f || rc ))
}
trap limpar EXIT; trap 'echo; echo "interrompido: devolvendo o preview ao normal antes de sair"; exit 130' INT TERM

etapa "0. pré-requisitos"
ok=1
command -v psql >/dev/null || { echo "falta psql"; ok=0; }; command -v curl >/dev/null || { echo "falta curl"; ok=0; }
command -v npx >/dev/null || { echo "falta npx (Node)"; ok=0; }; command -v railway >/dev/null || { echo "falta o railway CLI"; ok=0; }
[[ -r "$HOME/.config/segueovoto/railway-roles.env" ]] || { echo "falta ~/.config/segueovoto/railway-roles.env (configurar-dono.sh --etapa roles)"; ok=0; }
(( ok )) || { reg "0 pré-requisitos" FAIL; exit 1; }
# o Railway: a URI do superusuário vai só para a variável do ambiente (nunca impressa) e serve para medir conexões e provar a leitura
DESTINO_URL="$(railway variables --service Postgres --kv 2>/dev/null | grep -E '^DATABASE_PUBLIC_URL=' | head -1 | cut -d= -f2-)"
if [[ -z "$DESTINO_URL" ]]; then echo "o railway CLI não está ligado ao projeto: rode 'railway link' (mydata, production) nesta pasta"; reg "0 pré-requisitos" FAIL; exit 1; fi
export DESTINO_URL
npx --yes vercel whoami --scope "$SCOPE" >/dev/null 2>&1 || { echo "faça login: npx vercel login"; reg "0 pré-requisitos" FAIL; exit 1; }
if (( ! DRY )) && [[ -z "${VERCEL_BYPASS:-}" ]]; then
  echo "Token de bypass: Vercel > replica > Settings > Deployment Protection > Protection Bypass for Automation (crie um segredo e copie)."
  read -r -s -p "Token de bypass (oculto): " VERCEL_BYPASS; echo
  [[ -n "$VERCEL_BYPASS" ]] || { echo "sem token: o preview é protegido e o teste não passaria"; reg "0 pré-requisitos" FAIL; exit 1; }
fi
export VERCEL_BYPASS="${VERCEL_BYPASS:-}"
reg "0 pré-requisitos" PASS
if (( ! DRY )); then
  echo "Vai mudar SÓ o Preview da branch da PR (Production NÃO é tocada) e devolver no fim."
  read -r -p "Digite $DB para confirmar: " C; [[ "$C" == "$DB" ]] || { echo "cancelado"; exit 1; }
fi

if (( CARGA )); then
  etapa "1. carga como web_reader (20 sessões)"
  if bash "$HERE/ensaio-manual.sh" carga --db "$DB" --sessoes 20; then reg "1 carga e pico de conexões (E4, E5)" PASS; else reg "1 carga e pico de conexões (E4, E5)" FAIL; fi
else reg "1 carga e pico de conexões (E4, E5)" "n/a"; fi

etapa "2. ligando o preview ao $DB"
LIGADO=1
LOG="$(mktemp "${TMPDIR:-/tmp}/ensaio-ligar.XXXXXX")"
if bash "$HERE/ensaio-preview.sh" ligar --sim ${DRYFLAG[@]+"${DRYFLAG[@]}"} 2>&1 | tee "$LOG" | grep -vE '^PREVIEW_URL='; then :; fi
URL="$(grep -E '^PREVIEW_URL=' "$LOG" | tail -1 | cut -d= -f2-)"; rm -f "$LOG"
if (( DRY )); then URL="https://replica-exemplo-$SCOPE.vercel.app"; fi
if [[ -z "$URL" ]]; then reg "2 preview ligado ao $DB" FAIL; echo "não consegui descobrir a URL do preview novo; abra o painel da Vercel, copie a URL do deploy mais recente da branch e rode: bash db/railway/ensaio-manual.sh preview <URL>" >&2; exit 1; fi
reg "2 preview ligado ao $DB" PASS; echo "preview: $URL"

if (( DRY )); then reg "3 páginas e prova de leitura (C3)" "n/a"; reg "4 vigia: preview x produção" "n/a"
else
  etapa "3. páginas do preview e prova de que leram o $DB"
  if bash "$HERE/ensaio-manual.sh" preview "$URL" --db "$DB"; then reg "3 páginas e prova de leitura (C3)" PASS; else reg "3 páginas e prova de leitura (C3)" FAIL; fi

  etapa "4. vigia /api/health/fontes: preview x produção"
  PREV_CODE="$(curl -s -o "${TMPDIR:-/tmp}/h-prev.json" -m 30 -H "x-vercel-protection-bypass: $VERCEL_BYPASS" -w '%{http_code}' "$URL/api/health/fontes" || echo 000)"
  PROD_CODE="$(curl -s -o "${TMPDIR:-/tmp}/h-prod.json" -m 30 -w '%{http_code}' https://www.segueovoto.com.br/api/health/fontes || echo 000)"
  echo "preview:  HTTP $PREV_CODE"; head -c 700 "${TMPDIR:-/tmp}/h-prev.json" 2>/dev/null; echo
  echo "produção: HTTP $PROD_CODE"; head -c 700 "${TMPDIR:-/tmp}/h-prod.json" 2>/dev/null; echo
  rm -f "${TMPDIR:-/tmp}/h-prev.json" "${TMPDIR:-/tmp}/h-prod.json"
  if [[ "$PREV_CODE" == "$PROD_CODE" ]]; then reg "4 vigia: preview x produção (mesmo estado: HTTP $PREV_CODE)" PASS
  else reg "4 vigia: preview x produção (preview $PREV_CODE, produção $PROD_CODE)" FAIL; fi
fi
exit 0
