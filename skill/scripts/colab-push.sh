#!/usr/bin/env bash
# Envia uma pasta local para a VM (tar.gz + upload + extração), ignorando lixo pesado.
# Uso: bash colab-push.sh <sessao> <pasta_local> [destino_remoto=/content/proj]
# ATENÇÃO: apaga o destino antes de extrair. Exclui só .git node_modules .venv venv __pycache__;
# exclusões extras: COLAB_PUSH_EXCLUDES="--exclude=dist --exclude=out"
set -euo pipefail
. "$(dirname "$0")/_env.sh"; C="$COLAB_EXE"
S="$1"; SRC="$2"; DST="${3:-/content/proj}"
TGZ="$(mktemp -d)/proj.tgz"
tar -czf "$TGZ" -C "$SRC" --exclude=.git --exclude=node_modules --exclude=.venv --exclude=venv --exclude=__pycache__ ${COLAB_PUSH_EXCLUDES:-} .
echo "pacote: $(du -h "$TGZ" | cut -f1)"
MSYS_NO_PATHCONV=1 "$C" upload -s "$S" "$(cygpath -w "$TGZ" 2>/dev/null || echo "$TGZ")" /content/_push.tgz
bash "$(dirname "$0")/colab-sh.sh" "$S" "rm -rf '$DST' && mkdir -p '$DST' && tar -xzf /content/_push.tgz -C '$DST' && rm /content/_push.tgz && ls '$DST' | head"
