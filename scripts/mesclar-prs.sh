#!/usr/bin/env bash
# Mescla em main, uma a uma e na ordem dada, PRs que o dono AUTORIZOU a mesclar (mesclar publica no site). Roda no Mac do dono.
# Para cada PR: se já foi mesclada, pula; exige CI verde; se o GitHub diz que há conflito (as fatias acrescentam ao fim de replica/decisions.md),
# traz o main para a branch (merge, sem force), resolve SÓ o registro de decisões mantendo os dois lados, envia, espera o CI de novo e mescla.
# Qualquer outro conflito, CI vermelho ou estado inesperado PARA tudo e diz por quê; o que já foi mesclado fica mesclado.
#
# Uso:  scripts/mesclar-prs.sh <numero:branch> [<numero:branch> ...]
# Variáveis: ENTREGA_WT (worktree), ENTREGA_REPO, ENTREGA_SAIDA (onde gravar o log).
set -uo pipefail
WT="${ENTREGA_WT:-/Users/acamerini/replica/.claude/worktrees/agent-aba14ae6777618c89}"
REPO="${ENTREGA_REPO:-AlexandreCamerini/replica}"
SAIDA="${ENTREGA_SAIDA:-$WT/.entrega}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
. "$AQUI/lib-entrega.sh"
[ $# -ge 1 ] || { sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 64; }
command -v gh >/dev/null || { echo "gh não encontrado" >&2; exit 69; }
mkdir -p "$SAIDA"; LOG="$SAIDA/mesclagem.txt"; : > "$LOG"
anota() { echo "$*" | tee -a "$LOG"; }
para() { anota "PARADO: $*"; echo "resultado: parado" >> "$LOG"; exit 1; }
G() { git -C "$WT" "$@"; }
[ -z "$(G status --porcelain --untracked-files=no)" ] || para "há alterações não commitadas na worktree $WT"
GD="$(G rev-parse --git-dir)"; case "$GD" in /*) ;; *) GD="$WT/$GD" ;; esac
[ ! -e "$GD/CHERRY_PICK_HEAD" ] || G cherry-pick --skip >/dev/null 2>&1 || true

espera_checks() { # n: espera os checks existirem e terminarem; devolve o código do gh
  local n="$1"
  for _ in $(seq 1 36); do gh pr checks "$n" --repo "$REPO" 2>&1 | grep -q "no checks reported" || break; sleep 10; done
  # --watch pode devolver erro com checks ainda na fila (o GitHub demora a iniciar o CI depois de um push): só vale vermelho se nada está pendente
  local rc=1 t
  for t in 1 2 3 4 5 6; do
    gh pr checks "$n" --repo "$REPO" --watch >>"$LOG" 2>&1 && return 0
    rc=$?
    gh pr checks "$n" --repo "$REPO" 2>&1 | grep -Eq "pending|queued|in_progress|no checks reported" || break
    sleep 20
  done
  return "$rc"
}

for par in "$@"; do
  N="${par%%:*}"; BR="${par#*:}"
  case "$N" in ''|*[!0-9]*) para "número de PR inválido: $par" ;; esac
  printf '%s' "$BR" | grep -Eq '^claude/[a-z0-9][a-z0-9._-]{2,60}$' || para "branch inválida: $BR"
  anota "=== #$N ($BR)"
  ESTADO="$(gh pr view "$N" --repo "$REPO" --json state -q .state 2>>"$LOG")" || para "não consegui ler a #$N"
  [ "$ESTADO" != MERGED ] || { anota "#$N já está mesclada: pulando"; continue; }
  [ "$ESTADO" = OPEN ] || para "#$N está $ESTADO (esperava OPEN)"
  MERGEAVEL="$(gh pr view "$N" --repo "$REPO" --json mergeable -q .mergeable 2>>"$LOG")"
  if [ "$MERGEAVEL" = UNKNOWN ]; then sleep 8; MERGEAVEL="$(gh pr view "$N" --repo "$REPO" --json mergeable -q .mergeable 2>>"$LOG")"; fi
  if [ "$MERGEAVEL" = CONFLICTING ]; then
    anota "#$N tem conflito com o main: trazendo o main para a branch"
    G fetch origin main >>"$LOG" 2>&1 || para "fetch falhou"
    G fetch origin "$BR" >>"$LOG" 2>&1 || para "fetch da branch falhou"
    if G show-ref --verify --quiet "refs/heads/$BR"; then G switch "$BR" >>"$LOG" 2>&1 || para "não consegui trocar para $BR"; else G switch -c "$BR" "origin/$BR" >>"$LOG" 2>&1 || para "não consegui criar $BR"; fi
    G merge --ff-only "origin/$BR" >>"$LOG" 2>&1 || para "a branch local $BR divergiu de origin/$BR: nada foi enviado"
    if ! G merge origin/main --no-edit >>"$LOG" 2>&1; then
      if resolve_conflitos_de_registro "$WT"; then
        anota "conflito só no registro de decisões: mantive os dois lados"
        git -C "$WT" -c core.editor=true merge --continue >>"$LOG" 2>&1 || { G merge --abort >>"$LOG" 2>&1; para "não consegui concluir o merge depois de resolver o registro (#$N)"; }
      else
        G merge --abort >>"$LOG" 2>&1; para "conflito fora do registro de decisões na #$N: a fatia precisa ser refeita sobre o main"
      fi
    fi
    G push origin "$BR" >>"$LOG" 2>&1 || para "push da $BR falhou"
    anota "branch atualizada e enviada; esperando o CI de novo (uns 10 minutos)"
  else
    anota "#$N sem conflito: conferindo o CI"
  fi
  espera_checks "$N" || para "CI da #$N não está verde (ver $LOG)"
  anota "CI da #$N verde: mesclando (autorizado pelo dono)"
  gh pr merge "$N" --repo "$REPO" --merge >>"$LOG" 2>&1 || para "o merge da #$N falhou (ver $LOG)"
  anota "#$N mesclada"
done
anota "todas as PRs pedidas estão mescladas"; echo "resultado: mescladas" >> "$LOG"
