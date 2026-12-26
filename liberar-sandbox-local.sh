#!/usr/bin/env bash
# Libera, no sandbox do Claude Code deste projeto, o acesso a serviços locais:
#   - sandbox.network.allowLocalBinding = true  (bind e conexão em localhost)
#   - sandbox.network.allowUnixSockets += socket do Postgres local
# Mexe só em /Users/acamerini/replica/.claude/settings.local.json, com backup ao lado.
# Uso:  ./liberar-sandbox-local.sh           aplica
#       ./liberar-sandbox-local.sh --desfazer   restaura o backup mais recente
set -euo pipefail
ALVO="/Users/acamerini/replica/.claude/settings.local.json"
SOCK="/tmp/claude/pgs/.s.PGSQL.54329"

if [[ "${1:-}" == "--desfazer" ]]; then
  ULT="$(ls -t "$ALVO".bak-* 2>/dev/null | head -1 || true)"
  [[ -n "$ULT" ]] || { echo "nenhum backup encontrado ao lado de $ALVO" >&2; exit 1; }
  cp "$ULT" "$ALVO"
  echo "restaurado de $ULT"
  exit 0
fi

mkdir -p "$(dirname "$ALVO")"
[[ -f "$ALVO" ]] || echo '{}' > "$ALVO"
BAK="$ALVO.bak-$(date +%Y%m%d-%H%M%S)"
cp "$ALVO" "$BAK"

python3 - "$ALVO" "$SOCK" <<'PY'
import json, sys
alvo, sock = sys.argv[1], sys.argv[2]
with open(alvo, encoding="utf-8") as f:
    texto = f.read().strip() or "{}"
try:
    cfg = json.loads(texto)
except json.JSONDecodeError as e:
    sys.exit(f"ERRO: {alvo} não é JSON válido ({e}); nada foi alterado.")
if not isinstance(cfg, dict):
    sys.exit(f"ERRO: {alvo} não contém um objeto JSON; nada foi alterado.")
rede = cfg.setdefault("sandbox", {}).setdefault("network", {})
rede["allowLocalBinding"] = True
socks = rede.setdefault("allowUnixSockets", [])
if sock not in socks:
    socks.append(sock)
with open(alvo, "w", encoding="utf-8") as f:
    json.dump(cfg, f, ensure_ascii=False, indent=2)
    f.write("\n")
print(json.dumps(cfg["sandbox"], ensure_ascii=False, indent=2))
PY

echo "ok: $ALVO atualizado; backup em $BAK"
echo "para desfazer: $0 --desfazer"
