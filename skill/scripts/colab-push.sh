#!/usr/bin/env bash
# Envia o projeto para a VM. Empacote ANTES (enquanto a máquina liga) e só envie quando ela estiver pronta.
#   bash colab-push.sh --pack <pasta> [saida.tgz]      → só empacota; imprime o caminho do pacote (não precisa de máquina)
#   bash colab-push.sh <sessao> <pasta|pacote.tgz> [destino=/content/proj]
#        pasta: empacota e envia · pacote.tgz: envia direto (use o mesmo pacote para várias máquinas)
# ATENÇÃO: apaga o destino antes de extrair. Exclui .git node_modules .venv venv __pycache__;
# exclusões extras: COLAB_PUSH_EXCLUDES="--exclude=dist --exclude=out"
set -euo pipefail
. "$(dirname "$0")/_env.sh"; C="$COLAB_EXE"
pack() { # pasta [saida] → imprime o caminho do .tgz
  local src="$1" out="${2:-}"
  [ -n "$out" ] || { mkdir -p "$HOME/.colab-monitor/pkg"; out="$HOME/.colab-monitor/pkg/$(basename "$(cd "$src" && pwd)")-$$-$RANDOM.tgz"; }
  # shellcheck disable=SC2086
  tar -czf "$out" -C "$src" --exclude=.git --exclude=node_modules --exclude=.venv --exclude=venv --exclude=__pycache__ ${COLAB_PUSH_EXCLUDES:-} .
  echo "$out"
}
if [ "${1:-}" = --pack ]; then pack "$2" "${3:-}"; exit 0; fi

S="$1"; SRC="$2"; DST="${3:-/content/proj}"
if [ -f "$SRC" ] && [[ "$SRC" == *.tgz || "$SRC" == *.tar.gz ]]; then TGZ="$SRC"; TMPPKG=""
else TGZ="$(pack "$SRC")"; TMPPKG="$TGZ"; fi
echo "pacote: $(du -h "$TGZ" | cut -f1)"
REMOTE="/content/_push-$$-$RANDOM.tgz"   # nome único: vários envios em paralelo não se atropelam
MSYS_NO_PATHCONV=1 "$C" upload -s "$S" "$(cygpath -w "$TGZ" 2>/dev/null || echo "$TGZ")" "$REMOTE" < /dev/null
[ -n "$TMPPKG" ] && rm -f "$TMPPKG"
COLAB_LABEL="${COLAB_LABEL:-enviar projeto → $DST}" bash "$(dirname "$0")/colab-sh.sh" "$S" "rm -rf '$DST' && mkdir -p '$DST' && tar -xzf '$REMOTE' -C '$DST' && rm -f '$REMOTE' && ls '$DST' | head"
