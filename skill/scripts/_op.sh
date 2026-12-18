# Operações com progresso (ligar máquina, criar grupo), gravadas em ~/.colab-monitor/ops/<id>.json — o painel só lê.
# Uso: . _op.sh; op_begin <kind> <alvo> <detalhe>; op_set <status> <etapa> <progresso 0..1> [saída]
OPS_DIR="$HOME/.colab-monitor/ops"; mkdir -p "$OPS_DIR"
# texto → conteúdo de string JSON: sem cores ANSI nem caracteres de controle; corta ANTES de escapar (para não partir um escape)
_js() {
  printf '%s' "$1" | tr '\r\n\t' '   ' | LC_ALL=C sed "s/$(printf '\033')\\[[0-9;?]*[A-Za-z]//g" \
    | LC_ALL=C tr -d '\000-\037\177' | cut -c1-400 | LC_ALL=C sed 's/\\/\\\\/g; s/"/\\"/g'
}
op_begin() {
  OP_KIND="$1"; OP_TARGET="$2"; OP_DETAIL="$3"; OP_AT="$(date +%s)000"
  OP_ID="${COLAB_OP_ID:-$OP_AT-$OP_KIND-$OP_TARGET}"; OP_FILE="$OPS_DIR/$OP_ID.json"
}
op_set() { # status etapa progresso [saída]
  [ -n "${OP_FILE:-}" ] || return 0
  printf '{"id":"%s","kind":"%s","target":"%s","detail":"%s","status":"%s","stage":"%s","progress":%s,"out":"%s","at":%s,"updated":%s}\n' \
    "$OP_ID" "$OP_KIND" "$(_js "$OP_TARGET")" "$(_js "$OP_DETAIL")" "$1" "$(_js "$2")" "$3" "$(_js "${4:-}")" "$OP_AT" "$(date +%s)000" > "$OP_FILE.tmp" \
    && mv -f "$OP_FILE.tmp" "$OP_FILE"
}
# tempo típico de alocação (s) por tipo, para estimar o progresso
op_typical() { case "$*" in *A100*|*H100*|*G4*) echo 60;; *L4*|*T4*) echo 25;; *high-mem*) echo 15;; *) echo 10;; esac; }
# progresso estimado: 0.1 → 0.92 conforme o tempo passa (nunca chega a 1 antes de pronto)
op_estimate() { awk -v e="$1" -v t="$2" 'BEGIN{p=0.1+0.82*(1-exp(-e/t)); printf "%.3f", p}'; }
