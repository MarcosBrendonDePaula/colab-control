#!/usr/bin/env bash
# Cria uma sessão Colab E garante o painel de monitoramento (Colab Control) aberto.
# Uso: bash colab-new.sh <nome> [args do colab new: --gpu L4 | --high-mem ...]
set -uo pipefail
. "$(dirname "$0")/_env.sh"; C="$COLAB_EXE"
N="$1"; shift
bash "$(dirname "$0")/colab-ensure-monitor.sh"
D="$HOME/.colab-monitor"; mkdir -p "$D/seen"; date +%s000 > "$D/seen/$N"
echo "$(date +%s) new $N ${*:-CPU}" >> "$D/events.log"
OUT=$(PYTHONIOENCODING=utf-8 "$C" new -s "$N" "$@" < /dev/null 2>&1); echo "$OUT" | tail -3
if "$C" sessions < /dev/null 2>/dev/null | grep -q "^\[$N\]"; then echo "$(date +%s) new $N -> ok" >> "$D/events.log"; exit 0
else echo "$(date +%s) new $N -> fail: $(echo "$OUT" | tail -1 | cut -c1-120)" >> "$D/events.log"; exit 1; fi
