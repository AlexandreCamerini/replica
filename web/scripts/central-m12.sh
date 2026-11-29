#!/usr/bin/env bash
# Coloca a central no ar com o M12 (orçamento de envios de código por origem) em UM comando. Faz, na ordem:
#   1. diagnostica o banco DA CENTRAL (com as credenciais do admin_central, só leitura) e diz se a migração 0159 está lá;
#   2. se faltar, aplica a 0159 SÓ nesse banco (com a URI do dono, civico_etl), depois de você confirmar;
#   3. publica a central (central-deploy.sh, sem perguntas), espera as conexões ociosas caírem e confere /admin/entrar;
#   4. pede para você testar UM login (e-mail + código) e, se algo falhar, VOLTA SOZINHO ao deploy anterior.
# Nunca mostra senha nem URI: só host:porta/banco. Não mexe em variável de ambiente, em domínio nem no site (www).
#
# Uso (da raiz do repositório, no seu terminal):
#   bash web/scripts/central-m12.sh              # tudo
#   bash web/scripts/central-m12.sh --so-banco   # só os passos 1 e 2 (nada é publicado)
# Variáveis: ROLES (padrão ~/.config/segueovoto/railway-roles.env), REF (padrão HEAD), ROLLBACK_URL (deploy bom de 20/11), ESPERA_S (padrão 120)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ROLES="${ROLES:-$HOME/.config/segueovoto/railway-roles.env}"
REF="${REF:-HEAD}"
SCOPE="${VERCEL_SCOPE:-sementedev}"
DOMINIO="admin.segueovoto.com.br"
MIG="0159_login_central_origem.sql"
ARQ="$ROOT/db/migrations/$MIG"
ROLLBACK_URL="${ROLLBACK_URL:-https://segueovoto-admin-i1u3dibwz-sementedev.vercel.app}"
ESPERA_S="${ESPERA_S:-120}"
SO_BANCO=0
case "${1:-}" in "") ;; --so-banco) SO_BANCO=1 ;; *) echo "uso: bash $0 [--so-banco]" >&2; exit 2 ;; esac

die() { echo "ERRO: $*" >&2; exit 1; }
passo() { printf '\n== %s\n' "$*"; }
ask_yes() { local a; read -r -p "$1 [s/N] " a; [[ "$a" == [sSyY] ]]; }
url_de() { grep "^$1=" "$ROLES" | head -1 | cut -d= -f2-; }
so_host() { sed -E 's#^[^@]*@##; s#\?.*$##' <<<"$1"; }   # host:porta/banco, sem usuário nem senha

PSQL="$(command -v psql || true)"
[[ -n "$PSQL" ]] || for c in /opt/homebrew/opt/postgresql@17/bin/psql /opt/homebrew/bin/psql /usr/local/bin/psql; do [[ -x "$c" ]] && PSQL="$c" && break; done
[[ -n "$PSQL" ]] || die "não achei o psql (brew install postgresql@17)"
[[ -f "$ROLES" ]] || die "arquivo de credenciais não encontrado: $ROLES"
[[ -f "$ARQ" ]] || die "não achei $ARQ (rode da raiz do repositório, no branch com o M12)"
ADMIN_URL="$(url_de admin_central_URL)"; ETL_URL="$(url_de civico_etl_URL)"
[[ -n "$ADMIN_URL" ]] || die "admin_central_URL ausente em $ROLES"
if [[ "$SO_BANCO" == 0 ]]; then
  [[ -t 0 ]] || die "rode num terminal interativo"
  command -v vercel >/dev/null || die "falta o vercel CLI (npm i -g vercel; vercel login)"
fi

consulta() { "$PSQL" "$ADMIN_URL" -X -At -F '|' -v ON_ERROR_STOP=1 -c "select coalesce(to_regclass('login.central_envios_origem')::text, 'NULA'), (select count(*) from login.central_codigos), (select rolcanlogin from pg_roles where rolname = 'admin_central')"; }

passo "1/4 banco da central: $(so_host "$ADMIN_URL")"
if ! SAIDA="$(consulta 2>&1)"; then echo "$SAIDA" | sed 's/^/   /'; die "não consegui consultar o banco da central (veja a mensagem acima, sem senha)"; fi
IFS='|' read -r TABELA CODIGOS PODE_LOGAR <<<"$SAIDA"
echo "   tabela da 0159 (login.central_envios_origem): $TABELA"
echo "   códigos de login já gravados: $CODIGOS"
[[ "$PODE_LOGAR" == t ]] && echo "   admin_central pode logar: sim (é o banco certo)" || echo "   AVISO: admin_central NÃO pode logar neste banco: ele não parece ser o banco da central"

if [[ "$TABELA" == NULA ]]; then
  passo "2/4 aplicar a migração $MIG neste banco"
  [[ -n "$ETL_URL" ]] || die "civico_etl_URL ausente em $ROLES (preciso do dono do banco para criar a tabela)"
  [[ "$PODE_LOGAR" == t ]] || ask_yes "   O banco não parece ser o da central. Aplicar mesmo assim?" || die "abortado: banco duvidoso"
  echo "   vai criar 1 tabela e 1 índice em $(so_host "$ETL_URL") (aditivo: não altera nada existente)."
  ask_yes "   Aplicar agora?" || die "abortado a seu pedido"
  SUM="$(shasum -a 256 "$ARQ" | cut -d' ' -f1)"
  "$PSQL" "$ETL_URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$ARQ" \
    -c "insert into schema_migrations (filename, sha256) values ('$MIG', '$SUM') on conflict (filename) do nothing" || die "a migração falhou (nada foi aplicado: é uma transação)"
  SAIDA="$(consulta 2>&1)" || { echo "$SAIDA" | sed 's/^/   /'; die "a migração foi aplicada, mas o admin_central não consegue consultar a tabela (faltou grant?)"; }
  IFS='|' read -r TABELA _ _ <<<"$SAIDA"
  [[ "$TABELA" != NULA ]] || die "a tabela continua inexistente depois da migração"
  echo "   OK: tabela criada e legível pelo admin_central"
else
  echo "   a 0159 já está neste banco: nada a aplicar"
fi

# o código publicado a partir daqui usa a passkey (D337): sem as tabelas da 0161 o login quebra depois do código por e-mail
PASSKEY="$("$PSQL" "$ADMIN_URL" -X -At -c "select coalesce(to_regclass('login.central_passkeys')::text, 'NULA')" 2>/dev/null || echo NULA)"
echo "   tabela da 0161 (login.central_passkeys): $PASSKEY"
[[ "$PASSKEY" != NULA || "$SO_BANCO" == 1 ]] || die "a 0161 (passkey) não está neste banco: rode antes 'bash db/railway/central-ensaio.sh renumerar' (se o banco a tem como 0159_login_passkey) e 'migrar'"

if [[ "$SO_BANCO" == 1 ]]; then
  echo; echo "Pronto (--so-banco). Para publicar a central: bash web/scripts/central-m12.sh"; exit 0
fi

passo "3/4 publicar a central ($REF) e conferir"
ask_yes "   Publicar agora? (o domínio passa para o deploy novo assim que ele terminar; se algo falhar, o script volta sozinho)" || { echo "   parado a seu pedido"; exit 0; }
voltar() { echo; echo "   >> VOLTANDO ao deploy anterior ($ROLLBACK_URL)"; vercel promote "$ROLLBACK_URL" --scope "$SCOPE" || echo "   (se for 409, ele já é o de produção)"; }
if ! ASSUME_YES=1 REF="$REF" bash "$ROOT/web/scripts/central-deploy.sh"; then voltar; die "o deploy falhou; central restaurada ao deploy anterior"; fi
echo "   esperando $ESPERA_S s para as conexões ociosas do banco caírem..."
sleep "$ESPERA_S"
COD="$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMINIO/admin/entrar" || true)"
echo "   https://$DOMINIO/admin/entrar -> $COD"
[[ "$COD" == 200 ]] || { voltar; die "a central não respondeu 200 depois do deploy; restaurada ao deploy anterior"; }

passo "4/4 teste de login (só você consegue: tem CAPTCHA e o código chega no seu e-mail)"
cat <<EOF
   Abra https://$DOMINIO/admin/entrar, informe o seu e-mail de admin e peça UM código (só um).
EOF
read -r -p "   O e-mail com o código CHEGOU? [s/N] " r1
if [[ "$r1" != [sSyY] ]]; then voltar; die "o código não chegou: central restaurada. Mande ao Claude a hora do pedido para ele ler o log da Vercel."; fi
read -r -p "   Você digitou o código e a tela AVANÇOU (pediu a passkey ou entrou)? [s/N] " r2
if [[ "$r2" != [sSyY] ]]; then voltar; die "a tela não avançou: central restaurada. Mande ao Claude a hora do pedido para ele ler o log da Vercel."; fi
read -r -p "   Você CADASTROU ou ENTROU com a passkey e chegou ao painel? [s/N] " r3
if [[ "$r3" != [sSyY] ]]; then voltar; die "a passkey não concluiu: central restaurada (ROLLBACK_URL tem de ser um deploy COM passkey). Mande ao Claude a hora do pedido."; fi
echo; echo "PRONTO: a central está no ar com o M12, o pool menor e o log do SQLSTATE."
