#!/usr/bin/env bash
# Envia o projeto para a VM. Empacote ANTES (enquanto a máquina liga) e só envie quando ela estiver pronta.
#   bash colab-push.sh --pack <pasta> [saida.tgz]      → só empacota; imprime o caminho do pacote (não precisa de máquina)
#   bash colab-push.sh [--no-clean] <sessao> <pasta|pacote.tgz> [destino=/content/proj]
#        pasta: empacota e envia · pacote.tgz: envia direto (use o mesmo pacote para várias máquinas)
# ATENÇÃO: apaga o destino antes de extrair. Com --no-clean extrai por cima: preserva o cache de build da VM
# (ex.: target/), mas arquivos apagados no projeto local continuam lá.
# Exclui .git node_modules .venv venv __pycache__ .next .gradle e o target/ ao lado de Cargo.toml ou pom.xml
# (COLAB_PUSH_KEEP_BUILD=1 envia .next, .gradle e target/); exclusões extras: COLAB_PUSH_EXCLUDES="--exclude=dist --exclude=out"
set -euo pipefail
. "$(dirname "$0")/_env.sh"; C="$COLAB_EXE"
pack() { # pasta [saida] → imprime o caminho do .tgz
  local src="$1" out="${2:-}" rc=0
  [ -d "$src" ] || { echo "pasta não encontrada: '$src'" >&2; return 1; }
  [ -n "$out" ] || { mkdir -p "$HOME/.colab-monitor/pkg"; out="$HOME/.colab-monitor/pkg/$(basename "$(cd "$src" && pwd)")-$$-$RANDOM.tgz"; }
  # ancora no início: o bsdtar (macOS) aplicaria "./target" também a "./src/target"; o GNU tar não precisa nem entende o "^"
  local anchor="^"; case "$(tar --version 2>/dev/null)" in *GNU*) anchor="";; esac
  local ex=(--exclude=.git --exclude=node_modules --exclude=.venv --exclude=venv --exclude=__pycache__) d
  if [ "${COLAB_PUSH_KEEP_BUILD:-0}" != 1 ]; then
    ex+=(--exclude=.next --exclude=.gradle)
    # "target" também pode ser código-fonte: só sai o que está ao lado de Cargo.toml/pom.xml
    while IFS= read -r d; do
      if [ -f "$src/${d%/*}/Cargo.toml" ] || [ -f "$src/${d%/*}/pom.xml" ]; then
        ex+=("--exclude=$anchor$(printf '%s' "$d" | sed 's/[][*?\\]/\\&/g')")
      fi
    done < <(cd "$src" && find . -type d \( -name .git -o -name node_modules -o -name .venv -o -name venv -o -name target -print \) -prune)
  fi
  # shellcheck disable=SC2086
  tar -czf "$out" -C "$src" "${ex[@]}" ${COLAB_PUSH_EXCLUDES:-} . || rc=$?
  # GNU tar: 1 = um arquivo mudou durante a leitura (o pacote vale). Qualquer outro erro: nunca enviar pacote incompleto.
  if [ "$rc" -ne 0 ] && ! { [ "$rc" -eq 1 ] && [ -z "$anchor" ]; }; then
    rm -f "$out"; echo "falhou ao empacotar '$src' (tar: $rc)" >&2; return 1
  fi
  echo "$out"
}
if [ "${1:-}" = --pack ]; then pack "$2" "${3:-}"; exit 0; fi

CLEAN=1; if [ "${1:-}" = --no-clean ]; then CLEAN=0; shift; fi
S="$1"; SRC="$2"; DST="${3:-/content/proj}"
if [ -f "$SRC" ] && [[ "$SRC" == *.tgz || "$SRC" == *.tar.gz ]]; then TGZ="$SRC"; TMPPKG=""
else TGZ="$(pack "$SRC")" || exit 1; TMPPKG="$TGZ"; fi
echo "pacote: $(du -h "$TGZ" | cut -f1)"
REMOTE="/content/_push-$$-$RANDOM.tgz"   # nome único: vários envios em paralelo não se atropelam
MSYS_NO_PATHCONV=1 "$C" upload -s "$S" "$(cygpath -w "$TGZ" 2>/dev/null || echo "$TGZ")" "$REMOTE" < /dev/null
[ -n "$TMPPKG" ] && rm -f "$TMPPKG"
PRE=""; [ "$CLEAN" = 1 ] && PRE="rm -rf '$DST' &&"
# .sh com CRLF (checkout do Windows) quebra no bash da VM: só avisa, não altera os arquivos
FIND="find '$DST' -type d \( -name target -o -name node_modules \) -prune -o -type f -name '*.sh'"
CRLF="crlf=\$($FIND -exec grep -l \$'\r\$' {} + | head -5); if [ -n \"\$crlf\" ]; then echo 'AVISO: scripts .sh com fim de linha do Windows (CRLF) vão falhar no bash da VM:'; echo \"\$crlf\"; echo 'Para corrigir na VM, rode:'; echo \"  $FIND -exec sed -i 's/\\\\r\\\$//' {} +\"; fi"
COLAB_LABEL="${COLAB_LABEL:-enviar projeto → $DST}" bash "$(dirname "$0")/colab-sh.sh" "$S" "$PRE mkdir -p '$DST' && tar -xzf '$REMOTE' -C '$DST' && { $CRLF; rm -f '$REMOTE'; ls '$DST' | head; }"
