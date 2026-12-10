#!/usr/bin/env bash
# Roda um comando shell na VM do Colab, com saída em tempo real e o exit code real.
# Uso: bash colab-sh.sh <sessao> "<comando>" [timeout_sem_saida_s=0]
# Cada chamada é registrada em ~/.colab-monitor/runs/ e aparece no painel (http://localhost:8098), que sobe sozinho.
# COLAB_LABEL="texto" dá um nome legível ao comando no painel.
# Exit codes: o do comando remoto; 255 = conexão com a VM perdida (o comando PODE continuar rodando lá);
# 130/143 = interrompido aqui. O registro sempre ganha rc/end, mesmo em erro ou interrupção.
set -uo pipefail   # sem -e: uma falha do colab exec não pode impedir de gravar o rc
. "$(dirname "$0")/_env.sh"; C="$COLAB_EXE"
S="$1"; CMD="$2"; T="${3:-0}"
export PYTHONIOENCODING=utf-8 PYTHONUTF8=1   # sem isso o colab.exe devolve acentos quebrados (sens�veis)
bash "$(dirname "$0")/colab-ensure-monitor.sh" >/dev/null 2>&1 || true
if [ "${COLAB_NO_RECORD:-0}" = 1 ]; then RUN="$(mktemp -d)"; trap 'rm -rf "$RUN"' EXIT   # consultas internas (colab-bg): não aparecem no painel
else RUN="${COLAB_RUN_DIR:-$HOME/.colab-monitor/runs/$(date +%Y%m%d-%H%M%S)-$S-$$-$RANDOM}"; fi; mkdir -p "$RUN"
printf '%s' "$S" > "$RUN/session"; printf '%s' "$CMD" > "$RUN/cmd"; printf '%s' "${COLAB_LABEL:-}" > "$RUN/label"
date +%s > "$RUN/start"
cat /proc/$$/winpid > "$RUN/pid" 2>/dev/null || echo $$ > "$RUN/pid"
finish() { [ -f "$RUN/rc" ] || { echo "$1" > "$RUN/rc"; date +%s > "$RUN/end"; }; }
trap 'finish 130; exit 130' INT; trap 'finish 143; exit 143' TERM HUP; [ "${COLAB_NO_RECORD:-0}" = 1 ] && trap 'finish 1; cat "$RUN/out.log" >/dev/null 2>&1; rm -rf "$RUN"' EXIT || trap 'finish 1' EXIT
B64=$(printf '%s' "$CMD" | base64 | tr -d '\n')
"$C" exec -s "$S" --timeout "$T" <<PY 2>&1 | tee "$RUN/out.log"
import subprocess, base64, sys
p = subprocess.Popen(["bash","-lc", base64.b64decode("$B64").decode()], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", bufsize=1)
for l in p.stdout: print(l, end="", flush=True)
print(f"__EXIT__={p.wait()}", flush=True)
PY
RC=$(grep -o '__EXIT__=[0-9]*' "$RUN/out.log" | tail -1 | cut -d= -f2)
if [ -z "$RC" ]; then
  if grep -q "Connection was lost\|ConnectionClosed\|WebSocket" "$RUN/out.log"; then
    RC=255
    echo "[colab-sh] conexão com a VM perdida; o comando pode continuar rodando lá. Veja 'colab status -s $S' antes de repetir." | tee -a "$RUN/out.log" >&2
  else RC=1; fi
fi
echo "$RC" > "$RUN/rc"; date +%s > "$RUN/end"
exit "$RC"
