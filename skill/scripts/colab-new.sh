#!/usr/bin/env bash
# Cria uma sessão Colab, mostrando a preparação com etapas e progresso no Colab Control (que é garantido no ar).
# Uso: bash colab-new.sh <nome> [--gpu L4 | --high-mem ...] [--push <pasta|pacote.tgz> [--dest /content/proj]]
#   --push: empacota o projeto EM PARALELO com a alocação e envia assim que a máquina fica pronta (não perde tempo).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; . "$HERE/_env.sh"; . "$HERE/_op.sh"; C="$COLAB_EXE"
N="$1"; shift
PUSH=""; DEST="/content/proj"; ARGS=()
while [ $# -gt 0 ]; do case "$1" in --push) PUSH="$2"; shift 2;; --dest) DEST="$2"; shift 2;; *) ARGS+=("$1"); shift;; esac; done
set -- "${ARGS[@]+"${ARGS[@]}"}"
[ -z "$PUSH" ] || [ -d "$PUSH" ] || [ -f "$PUSH" ] || { echo "pasta ou pacote não encontrado: '$PUSH' (nenhuma máquina foi ligada)" >&2; exit 1; }
PKG=""; PACKP=""
if [ -n "$PUSH" ]; then   # começa a empacotar já, enquanto o Colab aloca a máquina
  if [ -f "$PUSH" ]; then PKG="$PUSH"; else PKG="$(mktemp -u).tgz"; bash "$HERE/colab-push.sh" --pack "$PUSH" "$PKG" >/dev/null & PACKP=$!; fi
fi
bash "$HERE/colab-ensure-monitor.sh" >/dev/null 2>&1 || true
D="$HOME/.colab-monitor"; mkdir -p "$D/seen"; date +%s000 > "$D/seen/$N"
TYPE="${*:-CPU}"; echo "$(date +%s) new $N $TYPE" >> "$D/events.log"
op_begin new "$N" "$TYPE"; op_set running "Pedindo máquina ao Colab" 0.05
TYP=$(op_typical "$*"); OUT="$(mktemp)"; T0=$(date +%s)
"$C" new -s "$N" "$@" < /dev/null > "$OUT" 2>&1 & P=$!
while kill -0 $P 2>/dev/null; do
  E=$(( $(date +%s) - T0 ))
  if grep -q "Creating session" "$OUT"; then op_set running "Alocando ${TYPE#--gpu } (≈${TYP}s)" "$(op_estimate $E $TYP)"
  else op_set running "Pedindo máquina ao Colab" 0.08; fi
  sleep 1
done
wait $P; tail -3 "$OUT"
LAST="$(sed 's/\x1b\[[0-9;]*m//g' "$OUT" | grep -v '^\s*$' | tail -1)"; rm -f "$OUT"
LIST="$("$C" sessions < /dev/null 2>/dev/null)"   # sem pipe: grep -q + pipefail daria falso "não subiu"
if grep -q "^\[$N\]" <<< "$LIST"; then
  echo "$(date +%s) new $N -> ok" >> "$D/events.log"
  if [ -n "$PKG" ]; then
    op_set running "Enviando o projeto" 0.95
    [ -n "$PACKP" ] && { wait "$PACKP" || { op_set fail "Falhou ao empacotar" 1 "$PUSH"; exit 1; }; }
    if bash "$HERE/colab-push.sh" "$N" "$PKG" "$DEST"; then op_set ok "Pronta · projeto em $DEST" 1
    else op_set fail "Máquina pronta, mas o envio falhou" 1; [ -n "$PACKP" ] && rm -f "$PKG"; exit 1; fi
    [ -n "$PACKP" ] && rm -f "$PKG"
  else op_set ok "Pronta" 1; fi
  exit 0
else
  [ -n "$PACKP" ] && { wait "$PACKP" 2>/dev/null; rm -f "$PKG"; }
  op_set fail "Falhou" 1 "$LAST"; echo "$(date +%s) new $N -> fail: ${LAST:0:120}" >> "$D/events.log"; exit 1
fi
