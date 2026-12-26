#!/usr/bin/env bash
# Aponta o PREVIEW da branch da PR para o civico_p2 do Railway (ensaio) e devolve depois. NUNCA toca Production: só variáveis de ambiente
# Preview ESPECÍFICAS DA BRANCH (sobrepõem o valor geral do Preview só nesta branch; apagar a específica volta ao que era). Não toca o Supabase nem o Railway.
# Uso:
#   bash db/railway/ensaio-preview.sh ligar    [--dry-run] [--sim] [--deploy https://replica-xxxx-sementedev.vercel.app]
#   bash db/railway/ensaio-preview.sh desligar [--dry-run] [--deploy URL]
#   bash db/railway/ensaio-preview.sh status
# Variáveis opcionais: VERCEL_SCOPE (padrão sementedev: o time que aparece nas URLs e no painel), PREVIEW_BRANCH (padrão claude/ensaio-corte-railway-6e1ede), ROLES.
# A URI do web_reader no civico_p2 vem de ~/.config/segueovoto/railway-roles.env e é gravada como variável SENSÍVEL; nada é impresso.
set -euo pipefail
export LC_ALL=C LANG=C
HERE="$(cd "$(dirname "$0")" && pwd)"; source "$HERE/lib-uri.sh"
CMD="${1:-}"; shift || true
SCOPE="${VERCEL_SCOPE:-sementedev}"; PROJECT=replica; BRANCH="${PREVIEW_BRANCH:-claude/ensaio-corte-railway-6e1ede}"; DB=civico_p2
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"; DRY=0; DEPLOY=""; SIM=0
while [[ $# -gt 0 ]]; do case "$1" in --dry-run) DRY=1 ;; --sim) SIM=1 ;; --deploy) [[ $# -ge 2 ]] || { echo "--deploy pede um valor" >&2; exit 2; }; DEPLOY="$2"; shift ;; *) echo "opção desconhecida: $1" >&2; exit 2 ;; esac; shift; done
[[ "$CMD" == ligar || "$CMD" == desligar || "$CMD" == status ]] || { sed -n '2,9p' "$0"; exit 2; }
[[ "$BRANCH" =~ ^[A-Za-z0-9._/-]+$ && "$BRANCH" != main && "$BRANCH" != master ]] || { echo "branch inválida (main/master recusadas)" >&2; exit 2; }
command -v npx >/dev/null || { echo "npx não encontrado (instale Node)" >&2; exit 1; }
v() { npx --yes vercel "$@" --scope "$SCOPE"; }
vp() { npx --yes vercel "$@" --scope "$SCOPE" --project "$PROJECT"; }
run() { if (( DRY )); then echo "[dry-run] $*"; else "$@"; fi; }
v whoami >/dev/null 2>&1 || { echo "Faça login antes: npx vercel login" >&2; exit 1; }

guarda() { # se a CLI ignorar a branch, um "env rm" apagaria o valor geral: confere que Production segue intacta e para se não
  (( DRY )) && return 0
  vp env ls 2>/dev/null | grep -E '^ *DATABASE_URL ' | grep -q 'Production' || { echo "ALERTA: o DATABASE_URL de Production NÃO aparece mais em 'env ls'. PARE e avise: a CLI pode ter removido o valor geral. Não rode mais nada." >&2; exit 1; }
  vp env ls 2>/dev/null | grep -E '^ *PG_POOL_MAX ' | grep -q 'Production' || { echo "ALERTA: o PG_POOL_MAX de Production NÃO aparece mais em 'env ls'. PARE e avise." >&2; exit 1; }
}

redeploy() {
  local url="$DEPLOY"
  if [[ -z "$url" ]]; then url="$(v ls "$PROJECT" --meta "githubCommitRef=$BRANCH" 2>/dev/null | grep -oE 'https://replica-[a-z0-9]+-[a-z0-9-]+\.vercel\.app' | head -1 || true)"; fi
  if [[ -z "$url" ]]; then
    echo "Não achei o deploy da branch sozinho. Refaça pelo painel: Vercel > replica > Deployments > filtre pela branch $BRANCH > no mais recente, menu ⋯ > Redeploy." >&2
    echo "(ou rode de novo com --deploy https://replica-xxxx-$SCOPE.vercel.app)" >&2; return 0
  fi
  echo "refazendo o deploy $url (leva 1 a 3 minutos)"
  if (( DRY )); then echo "[dry-run] vercel redeploy $url"; return 0; fi
  local out novo; out="$(v redeploy "$url" 2>&1)" || { printf '%s\n' "$out" | tail -6 >&2; echo "redeploy falhou" >&2; return 1; }
  novo="$(printf '%s\n' "$out" | grep -E '^ *Preview ' | grep -oE 'https://replica-[a-z0-9]+-[a-z0-9-]+\.vercel\.app' | head -1 || true)"
  [[ -z "$novo" ]] || echo "PREVIEW_URL=$novo"
  echo "URL estável do preview desta branch: https://replica-git-${BRANCH//\//-}-$SCOPE.vercel.app  (a Vercel encurta nomes muito longos; se der 404, use a URL do painel)"
}

if [[ "$CMD" == status ]]; then
  echo "Variáveis do projeto $PROJECT (só nomes e ambientes; sem valores):"
  vp env ls 2>/dev/null | grep -E "^ *(DATABASE_URL|DATABASE_WRITE_URL|DATA_SOURCE|PG_POOL_MAX|PG_WRITE_POOL_MAX|AUTH_PROVIDER) " | awk '{print "  " $1 "  " $3 "  " $4}' || true
  exit 0
fi

if [[ "$CMD" == ligar ]]; then
  [[ -r "$ROLES" ]] || { echo "falta $ROLES: rode configurar-dono.sh --etapa roles" >&2; exit 1; }
  U="$(grep '^web_reader_URL=' "$ROLES" | head -1 | cut -d= -f2- || true)"; [[ -n "$U" ]] || { echo "sem web_reader_URL em $ROLES" >&2; exit 1; }
  U="$(secure "$(uri setdb "$U" "$DB")")"
  [[ "$(uri db "$U")" == "$DB" && "$(uri host "$U")" == *.rlwy.net ]] || { echo "a URI não é do Railway ($DB): recuso" >&2; exit 1; }
  [[ "$U" == *web_reader* ]] || { echo "a URI não é do role web_reader: recuso (o preview não pode ter mais permissão que o site)" >&2; exit 1; }
  echo "Vai mudar SÓ o Preview da branch $BRANCH (time $SCOPE, projeto $PROJECT): DATABASE_URL -> $(uri key "$(uri nopass "$U")") e PG_POOL_MAX=2. Production NÃO é tocada."
  if (( ! DRY && ! SIM )); then read -r -p "Digite $DB para confirmar: " C; [[ "$C" == "$DB" ]] || { echo "cancelado"; exit 1; }; fi
  run vp env rm DATABASE_URL --environment preview --git-branch "$BRANCH" --yes >/dev/null 2>&1 || true
  run vp env rm PG_POOL_MAX --environment preview --git-branch "$BRANCH" --yes >/dev/null 2>&1 || true
  if (( DRY )); then echo "[dry-run] vercel env add DATABASE_URL --environment preview --git-branch $BRANCH --sensitive --yes   (valor por stdin, não impresso)"
  else
    printf '%s' "$U" | vp env add DATABASE_URL --environment preview --git-branch "$BRANCH" --sensitive --yes >/dev/null
    printf '%s' 2 | vp env add PG_POOL_MAX --environment preview --git-branch "$BRANCH" --no-sensitive --yes >/dev/null
  fi
  unset U
  echo "Conferência (esperado: DATABASE_URL e PG_POOL_MAX com a branch $BRANCH, e Production intacta):"
  (( DRY )) || vp env ls 2>/dev/null | grep -E "^ *(DATABASE_URL|PG_POOL_MAX) " | awk '{print "  " $1 "  " $3 "  " $4}' || true
  guarda
  redeploy
  echo "Agora: bash db/railway/ensaio-manual.sh preview <URL do preview>   (com o railway CLI ligado ele PROVA que as páginas leram o $DB)"
  echo "Terminou o teste? bash db/railway/ensaio-preview.sh desligar"
fi

if [[ "$CMD" == desligar ]]; then
  echo "Removendo as variáveis específicas da branch $BRANCH (o Preview volta ao valor geral). Production NÃO é tocada."
  run vp env rm DATABASE_URL --environment preview --git-branch "$BRANCH" --yes >/dev/null 2>&1 || echo "  (DATABASE_URL da branch já não existia)"
  run vp env rm PG_POOL_MAX --environment preview --git-branch "$BRANCH" --yes >/dev/null 2>&1 || echo "  (PG_POOL_MAX da branch já não existia)"
  guarda
  redeploy
  echo "Feito: o preview volta a ler o que lia antes."
fi
