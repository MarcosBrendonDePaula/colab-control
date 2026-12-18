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
# Valida e extrai antes de tocar no destino. Em caso de erro de extração,
# o projeto antigo fica intacto. O staging vive ao lado do destino (mesmo filesystem).
REMOTE_CMD="$(printf 'dst=%q; remote=%q; clean=%q\n' "$DST" "$REMOTE" "$CLEAN"; cat <<'REMOTE_SCRIPT'
# Remove barras finais para que mv opere sobre o diretório, não sobre seu conteúdo.
while [ "${dst%/}" != "$dst" ]; do dst="${dst%/}"; done
[ -n "$dst" ] && [ "$(basename -- "$dst")" != "." ] && [ "$(basename -- "$dst")" != ".." ] || { echo "destino inválido"; exit 1; }
parent=$(dirname -- "$dst")
mkdir -p -- "$parent" || exit 1
work=$(mktemp -d "$parent/.colab-push.XXXXXX") || exit 1
committed=0
cleanup() {
  if [ "$committed" = 0 ] && { [ -e "$work/previous" ] || [ -L "$work/previous" ]; }; then
    if [ ! -e "$dst" ] && [ ! -L "$dst" ]; then
      mv -- "$work/previous" "$dst" || { echo "backup preservado em $work/previous" >&2; return; }
    else
      echo "backup preservado em $work/previous" >&2; return
    fi
  fi
  rm -rf -- "$work"
  rm -f -- "$remote"
}
trap cleanup EXIT
mkdir "$work/new" && tar -xzf "$remote" -C "$work/new" || exit 1
if [ "$clean" = 1 ]; then
  if [ -e "$dst" ] || [ -L "$dst" ]; then mv -- "$dst" "$work/previous" || exit 1; fi
  mv -- "$work/new" "$dst" || exit 1
  committed=1
else
  mkdir -p -- "$dst" && cp -a -- "$work/new/." "$dst/" || exit 1
fi
# .sh com CRLF: só avisa, não altera os arquivos.
crlf=$(find "$dst" -type d \( -name target -o -name node_modules \) -prune -o -type f -name '*.sh' -exec grep -l $'\r$' {} + | head -5)
if [ -n "$crlf" ]; then
  echo 'AVISO: scripts .sh com fim de linha do Windows (CRLF) vão falhar no bash da VM:'
  echo "$crlf"
  echo 'Para corrigir na VM, rode:'
  printf "  find %q -type d \\( -name target -o -name node_modules \\) -prune -o -type f -name '*.sh' -exec sed -i 's/\\r$//' {} +\n" "$dst"
fi
ls "$dst" | head
REMOTE_SCRIPT
)"
COLAB_LABEL="${COLAB_LABEL:-enviar projeto → $DST}" bash "$(dirname "$0")/colab-sh.sh" "$S" "$REMOTE_CMD"
