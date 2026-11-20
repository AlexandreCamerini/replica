#!/usr/bin/env bash
# F4: projeto Vercel PRÓPRIO da central de administração (replica/runbook-central.md §3–§5). Interativo; segredo nunca em argv nem na tela.
# NUNCA toca no projeto `replica` (o site): o projeto alvo é $PROJECT (padrão segueovoto-admin); `replica` é recusado; o link fica numa CÓPIA de web/ em pasta temporária
# (o `web/.vercel` do seu checkout, ligado ao site, não é lido nem alterado). Todo `env add` leva `--project $PROJECT` e só `--environment production`.
# A cópia é `git archive HEAD web` (só o que está COMMITADO; nada não rastreado, ignorado, .env* ou .vercel sobe). O vercel.json do site (cron do vigia,
# que na central daria 404 toda noite) é trocado por um que só fixa o framework.
# O deploy é por CLI, do branch em que você está: o projeto novo NÃO fica ligado ao Git (push na main não publica a central).
#   etapas: projeto | variaveis | deploy | alias | dominio | fumaca | tudo
# Uso: bash web/scripts/central-vercel.sh tudo   (rode da raiz do repositório, no branch da F4)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCOPE="${VERCEL_SCOPE:-sementedev}"   # time onde o segueovoto-admin foi criado em 19/11/2026 (o link do deploy mostrou sementedev/segueovoto-admin)
PROJECT="${PROJECT:-segueovoto-admin}"
DOMINIO="admin.segueovoto.com.br"
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"
LOG="${LOG:-$HOME/.config/segueovoto/central-ensaio.log}"
ETAPA="${1:-}"

[[ "$PROJECT" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "PROJECT inválido" >&2; exit 2; }
[[ "$PROJECT" != replica ]] || { echo "recuso: 'replica' é o projeto do site" >&2; exit 2; }
[[ -t 0 ]] || { echo "Rode num terminal interativo." >&2; exit 1; }
command -v vercel >/dev/null && command -v git >/dev/null && command -v tar >/dev/null && command -v openssl >/dev/null && command -v curl >/dev/null || { echo "faltam vercel, git, tar, openssl ou curl" >&2; exit 1; }
mkdir -p "$(dirname "$LOG")"; touch "$LOG"; chmod 600 "$LOG"
ask_yes() { local a; read -r -p "$1 [s/N] " a; [[ "$a" == [sSyY] ]]; }
registra() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG"; }
vs() { vercel "$@" --scope "$SCOPE"; }

COPIA=""
copia() {  # cópia isolada de web/, ligada ao projeto da central; confere o nome do projeto no link
  [[ -n "$COPIA" ]] && return
  COPIA="$(mktemp -d "${TMPDIR:-/tmp}/central-web.XXXXXX")"; trap 'rm -rf "$COPIA"' EXIT
  git -C "$ROOT" archive HEAD web | tar -x -C "$COPIA" --strip-components 1
  # buildCommand: o Next 15.5 não emite o manifesto de cliente dos route handlers no build da central, e o builder da Vercel exige (scripts/manifestos-rotas-central.mjs)
  printf '{\n  "$schema": "https://openapi.vercel.sh/vercel.json",\n  "framework": "nextjs",\n  "buildCommand": "next build && node scripts/manifestos-rotas-central.mjs"\n}\n' > "$COPIA/vercel.json"
  [[ -f "$COPIA/scripts/manifestos-rotas-central.mjs" ]] || { echo "o commit não tem scripts/manifestos-rotas-central.mjs: atualize o checkout" >&2; exit 1; }
  [[ ! -e "$COPIA/.vercel" && -z "$(find "$COPIA" -name '.env*' -not -name '.env.example' -print -quit)" ]] || { echo "a cópia trouxe .vercel ou .env: abortado" >&2; exit 1; }
  (cd "$COPIA" && vs link --yes --project "$PROJECT" >/dev/null)
  echo "   escopo: $SCOPE (VERCEL_SCOPE troca)"
  local nome id
  nome="$(python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("projectName",""))' "$COPIA/.vercel/project.json")"
  id="$(python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("projectId",""))' "$COPIA/.vercel/project.json")"
  if [[ "$nome" != "$PROJECT" ]]; then  # CLI que não grava projectName: confere o id contra o inspect do projeto pedido
    [[ -z "$nome" && -n "$id" ]] && vs project inspect "$PROJECT" 2>&1 | grep -q "$id" \
      || { echo "o link da cópia aponta para '${nome:-$id}', não para $PROJECT: abortado" >&2; exit 1; }
  fi
  echo "   cópia de web/ em $COPIA, ligada a $PROJECT (ref $(git -C "$ROOT" rev-parse --short HEAD), branch $(git -C "$ROOT" branch --show-current))"
}
venv() {  # venv NOME sensitive|plain  (valor por stdin)
  local flag=--sensitive; [[ "$2" == plain ]] && flag=--no-sensitive
  vs env add "$1" --project "$PROJECT" --environment production "$flag" --force --yes >/dev/null && echo "   $1: gravada (production)"
}

etapa_projeto() {
  echo "== projeto $PROJECT (escopo $SCOPE)"
  vs whoami >/dev/null || { echo "faça vercel login" >&2; exit 1; }
  if vs project inspect "$PROJECT" >/dev/null 2>&1; then echo "   já existe"; else
    ask_yes "   Criar o projeto $PROJECT?" || exit 0
    vs project create "$PROJECT"; registra "vercel: projeto $PROJECT criado"
  fi
  echo "   Painel (uma vez): Settings > Deployment Protection: deixe 'Vercel Authentication' em Standard (protege só as URLs por deploy)."
}

etapa_variaveis() {
  echo "== variáveis do $PROJECT (só production; nenhuma do site)"
  copia
  printf producao | venv ADMIN_CENTRAL plain
  printf pg | venv AUTH_PROVIDER plain
  if ask_yes "   Gerar SESSION_SECRET novo (derruba sessões e invalida TOTP cadastrados)?"; then
    openssl rand -hex 32 | tr -d '\n' | venv SESSION_SECRET sensitive; registra "vercel: SESSION_SECRET novo"
  fi
  local u; u="$(grep '^admin_central_URL=' "$ROLES" 2>/dev/null | head -1 | cut -d= -f2- || true)"
  if [[ -n "$u" ]]; then
    [[ "$u" == postgres://admin_central:*@*/civico_ensaio\?sslmode=require ]] || { echo "   admin_central_URL fora do formato esperado (civico_ensaio, sslmode=require): não gravei" >&2; exit 1; }
    printf '%s' "$u" | venv ADMIN_DATABASE_URL sensitive; unset u; registra "vercel: ADMIN_DATABASE_URL -> admin_central@civico_ensaio"
  else echo "   admin_central_URL ausente em $ROLES: rode antes bash db/railway/central-ensaio.sh role"; exit 1; fi
  local k; read -r -s -p "   RESEND_API_KEY PRÓPRIA da central, não a do site (re_..., oculta; Enter mantém a atual): " k; echo
  if [[ -n "$k" ]]; then [[ "$k" == re_* ]] || { echo "   esperado re_..." >&2; exit 1; }; printf '%s' "$k" | venv RESEND_API_KEY sensitive; fi; unset k
  local de; read -r -p "   AUTH_EMAIL_FROM [onboarding@resend.dev]: " de; de="${de:-onboarding@resend.dev}"
  printf '%s' "$de" | venv AUTH_EMAIL_FROM plain
  echo "   Turnstile: widget NOVO da central no painel da Cloudflare (hostnames: $DOMINIO e, se usar, o alias EXATO <projeto>.vercel.app; nunca vercel.app inteiro). Não reaproveite a chave do site."
  local sk; read -r -p "   NEXT_PUBLIC_TURNSTILE_SITE_KEY (pública; Enter mantém): " sk
  [[ -z "$sk" ]] || printf '%s' "$sk" | venv NEXT_PUBLIC_TURNSTILE_SITE_KEY plain
  read -r -s -p "   TURNSTILE_SECRET_KEY (oculta; Enter mantém): " k; echo
  [[ -z "${k:-}" ]] || printf '%s' "$k" | venv TURNSTILE_SECRET_KEY sensitive; unset k
  echo "   Conferência (só nomes):"; vs env ls --environment production --project "$PROJECT" | sed -n '1,30p' || true
}

etapa_deploy() {
  echo "== deploy de produção do $PROJECT a partir deste checkout"
  copia
  git -C "$ROOT" diff --quiet HEAD -- web || echo "   AVISO: há mudança não commitada em web/; ela NÃO vai (só o commit $(git -C "$ROOT" rev-parse --short HEAD))"
  ask_yes "   Publicar agora?" || exit 0
  local url; url="$(cd "$COPIA" && vs deploy --prod --yes)"
  registra "vercel: deploy $url (ref $(git -C "$ROOT" rev-parse --short HEAD))"
}

etapa_alias() {
  echo "== host provisório (ADMIN_HOST_PROVISORIO). Decisão D-F4-1: só com a SUA confirmação; retire quando $DOMINIO resolver."
  echo "   Alias de produção do projeto: painel > $PROJECT > Settings > Domains, o *.vercel.app SEM hash (em geral $PROJECT.vercel.app)."
  local a; read -r -p "   Alias (ex.: $PROJECT.vercel.app; Enter pula): " a
  [[ -n "$a" ]] || { echo "   pulado: a central só abre em $DOMINIO"; return; }
  [[ "$a" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$ ]] || { echo "   formato recusado (o código ignoraria)" >&2; exit 1; }
  ask_yes "   Confirma abrir a central também em https://$a (público, adivinhável; barreira = e-mail + TOTP + adm_admins)?" || return
  printf '%s' "$a" | venv ADMIN_HOST_PROVISORIO plain; registra "vercel: ADMIN_HOST_PROVISORIO=$a"
  echo "   Vale no próximo deploy: rode a etapa deploy de novo."
}

etapa_dominio() {
  echo "== domínio $DOMINIO no $PROJECT (não mexe no registro.br)"
  if ask_yes "   Adicionar $DOMINIO ao $PROJECT?"; then vs domains add "$DOMINIO" "$PROJECT" || true; registra "vercel: domínio $DOMINIO pedido no $PROJECT"; fi
  vs domains inspect "$DOMINIO" 2>&1 | sed -n '1,40p' || true
  echo "   DNS hoje:"; dig +short "$DOMINIO" CNAME; dig +short "$DOMINIO" A
}

etapa_fumaca() {
  local h; read -r -p "   Host a testar ($DOMINIO ou o alias): " h
  [[ -n "$h" ]] || return
  echo "== fumaça em https://$h (esperado: / 404, /admin 404 sem sessão, /admin/entrar 200; cabeçalhos de segurança em todos)"
  for p in / /admin /admin/fila /admin/entrar /api/cron/vigia /robots.txt; do
    printf '   %-18s ' "$p"; curl -s -o /dev/null -D - "https://$h$p" | awk 'NR==1{printf "%s ", $2} tolower($0) ~ /^x-frame-options|^content-security-policy:/{printf "[%s] ", substr($1,1,length($1)-1)} END{print ""}'
  done
  echo "   401/403 com página da Vercel = Deployment Protection na frente; 404 em /admin/entrar = Host não aceito ou central fechada (veja os logs: 'decidirAcesso')."
}

case "$ETAPA" in
  projeto) etapa_projeto ;; variaveis) etapa_variaveis ;; deploy) etapa_deploy ;; alias) etapa_alias ;; dominio) etapa_dominio ;; fumaca) etapa_fumaca ;;
  tudo) etapa_projeto; etapa_variaveis; etapa_deploy; etapa_dominio; etapa_fumaca ;;   # sem `alias`: admin.segueovoto.com.br resolve desde 20/11/2026
  *) echo "uso: bash $0 projeto|variaveis|deploy|alias|dominio|fumaca|tudo" >&2; exit 2 ;;
esac
