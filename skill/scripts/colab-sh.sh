#!/usr/bin/env bash
# Roda um comando shell na VM do Colab, com saída em tempo real e o exit code real.
# Uso: bash colab-sh.sh <sessao> "<comando>" [timeout_sem_saida_s=0]
# Cada chamada é registrada em ~/.colab-monitor/runs/ e aparece no painel (http://localhost:8098), que sobe sozinho.
# COLAB_LABEL="texto" dá um nome legível ao comando no painel.
set -euo pipefail
. "$(dirname "$0")/_env.sh"; C="$COLAB_EXE"
S="$1"; CMD="$2"; T="${3:-0}"
export PYTHONIOENCODING=utf-8 PYTHONUTF8=1   # sem isso o colab.exe devolve acentos quebrados (sens�veis)
bash "$(dirname "$0")/colab-ensure-monitor.sh" >/dev/null 2>&1 || true
RUN="${COLAB_RUN_DIR:-$HOME/.colab-monitor/runs/$(date +%Y%m%d-%H%M%S)-$S-$$-$RANDOM}"; mkdir -p "$RUN"
printf '%s' "$S" > "$RUN/session"; printf '%s' "$CMD" > "$RUN/cmd"; printf '%s' "${COLAB_LABEL:-}" > "$RUN/label"
date +%s > "$RUN/start"
cat /proc/$$/winpid > "$RUN/pid" 2>/dev/null || echo $$ > "$RUN/pid"
B64=$(printf '%s' "$CMD" | base64 | tr -d '\n')
"$C" exec -s "$S" --timeout "$T" <<PY 2>&1 | tee "$RUN/out.log"
import subprocess, base64, sys
p = subprocess.Popen(["bash","-lc", base64.b64decode("$B64").decode()], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", bufsize=1)
for l in p.stdout: print(l, end="", flush=True)
print(f"__EXIT__={p.wait()}", flush=True)
PY
RC=$(grep -o '__EXIT__=[0-9]*' "$RUN/out.log" | tail -1 | cut -d= -f2)
RC="${RC:-1}"; echo "$RC" > "$RUN/rc"; date +%s > "$RUN/end"
exit "$RC"
