#!/usr/bin/env bash
# Roda um comando shell na VM do Colab, com saída em tempo real e o exit code real — resistente a queda de conexão.
# Uso: bash colab-sh.sh <sessao> "<comando>" [timeout_sem_saida_s=0]
# Cada chamada é registrada em ~/.colab-monitor/runs/ e aparece no painel (http://127.0.0.1:8098), que sobe sozinho.
# COLAB_LABEL="texto" dá um nome legível ao comando no painel.
#
# Como resiste a quedas: na VM o comando roda DESTACADO do kernel (setsid), gravando /content/.colab-runs/<id>.{log,rc};
# o kernel só transmite esse log. Se a conexão cair ("Connection was lost"), reinicia o kernel (o comando continua vivo),
# busca o resto da saída pelo log e espera o rc. Desiste após COLAB_SH_MAX_FAILS consultas seguidas falhando (padrão 40).
# Exit codes: o do comando remoto; 255 = não deu para reconectar (o comando pode seguir na VM); 130/143 = interrompido aqui.
set -uo pipefail   # sem -e: uma falha do colab exec não pode impedir de gravar o rc
HERE="$(cd "$(dirname "$0")" && pwd)"; . "$HERE/_env.sh"; C="$COLAB_EXE"
S="$1"; CMD="$2"; T="${3:-0}"
export PYTHONIOENCODING=utf-8 PYTHONUTF8=1   # sem isso o colab.exe devolve acentos quebrados
[ "${COLAB_SH_INNER:-0}" = 1 ] || bash "$HERE/colab-ensure-monitor.sh" >/dev/null 2>&1 || true
if [ "${COLAB_NO_RECORD:-0}" = 1 ]; then RUN="$(mktemp -d)"   # consultas internas: não aparecem no painel
else RUN="${COLAB_RUN_DIR:-$HOME/.colab-monitor/runs/$(date +%Y%m%d-%H%M%S)-$S-$$-$RANDOM}"; fi; mkdir -p "$RUN"
printf '%s' "$S" > "$RUN/session"; printf '%s' "$CMD" > "$RUN/cmd"; printf '%s' "${COLAB_LABEL:-}" > "$RUN/label"
date +%s > "$RUN/start"
cat /proc/$$/winpid > "$RUN/pid" 2>/dev/null || echo $$ > "$RUN/pid"
finish() { [ -f "$RUN/rc" ] || { echo "$1" > "$RUN/rc"; date +%s > "$RUN/end"; }; }
cleanup() { [ "${COLAB_NO_RECORD:-0}" = 1 ] && rm -rf "$RUN"; }
# encerra o `colab exec` deste comando (no Windows, pela árvore: o colab.exe é um lançador do python.exe)
kill_colab() {
  local p w; p="$(cat "$RUN/cpid" 2>/dev/null)"; [ -n "$p" ] || return 0
  if w="$(cat "/proc/$p/winpid" 2>/dev/null)" && [ -n "$w" ]; then MSYS_NO_PATHCONV=1 taskkill /T /F /PID "$w"; else kill "$p"; fi >/dev/null 2>&1
}
trap 'kill_colab; finish 130; cleanup; exit 130' INT; trap 'kill_colab; finish 143; cleanup; exit 143' TERM HUP; trap 'finish 1; cleanup' EXIT

RID="r$(date +%s)$$$RANDOM"; RD="/content/.colab-runs"
B64=$(printf '%s' "$CMD" | base64 | tr -d '\n')
# Quando a conexão cai, o colab mostra o erro mas NÃO encerra (uma thread do websocket segura o processo): sem este vigia,
# a reconexão abaixo nunca começaria. Encerrar por engano não faz mal: o comando segue destacado na VM e é retomado.
# Consultas internas (COLAB_NO_RECORD) são curtas e têm também um limite total.
( hits=0; t=0; cap=0; [ "${COLAB_NO_RECORD:-0}" = 1 ] && cap="${COLAB_SH_QUERY_MAX:-90}"
  while sleep 3; do
    t=$((t + 3))
    case "$(tail -c 400 "$RUN/out.log" 2>/dev/null | tr -d '\000\r' | grep -a '[^[:space:]]' | tail -1)" in
      "RuntimeError: Connection was lost"*|"RuntimeError: Kernel "*" before the code finished"*|"TimeoutError: Timeout waiting for "*) hits=$((hits + 1));;
      *) hits=0;;
    esac
    if [ "$hits" -ge 2 ] || { [ "$cap" -gt 0 ] && [ "$t" -ge "$cap" ]; }; then kill_colab; break; fi
  done ) > /dev/null 2>&1 & WATCH=$!
{ "$C" exec -s "$S" --timeout "$T" <<PY 2>&1 &
import subprocess, base64, os, sys, time
d = "$RD"; os.makedirs(d, exist_ok=True)
log, rcf, sh = f"{d}/$RID.log", f"{d}/$RID.rc", f"{d}/$RID.sh"
subprocess.run(f"find {d} -type f -mtime +1 -delete", shell=True)
open(sh, "w").write(base64.b64decode("$B64").decode())
open(log, "w").close()
# destacado do kernel: sobrevive a queda de conexão e a reinício do kernel
subprocess.Popen(["bash", "-c", f"bash -l {sh} > {log} 2>&1 < /dev/null; echo \$? > {rcf}"],
                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
pos = 0
while True:
    done = os.path.exists(rcf)
    with open(log, "rb") as f:
        f.seek(pos); chunk = f.read()
    if chunk:
        pos += len(chunk); sys.stdout.write(chunk.decode("utf-8", "replace")); sys.stdout.flush()
    elif done:
        break
    else:
        time.sleep(0.2)
print(f"\n__EXIT__={open(rcf).read().strip()}", flush=True)
PY
  echo $! > "$RUN/cpid"; wait $! 2>/dev/null; } | tee "$RUN/out.log"
{ kill "$WATCH"; wait "$WATCH"; } 2>/dev/null
RC=$(grep -a -o '__EXIT__=[0-9]*' "$RUN/out.log" | tail -1 | cut -d= -f2)

if [ -z "$RC" ] && [ "${COLAB_SH_INNER:-0}" != 1 ]; then
  # conexão perdida (ou o colab exec morreu): o comando segue na VM — reconecta e busca o resto pelo log
  n=$(awk '/Traceback \(most recent call last\)|^┌|RuntimeError: Connection/{exit} {c++} END{print c+0}' "$RUN/out.log")
  echo "[colab-sh] conexão com a VM perdida; reconectando e retomando a saída (o comando continua lá)…" | tee -a "$RUN/out.log" >&2
  "$C" restart-kernel -s "$S" < /dev/null > /dev/null 2>&1 || true   # libera o kernel; o comando destacado não morre
  fails=0; gone=0; MAXF="${COLAB_SH_MAX_FAILS:-40}"
  while :; do
    : > "$RUN/beat"   # sinal de vida para o vigia do painel (a VM fica IDLE e pode não haver saída nova)
    out=$(COLAB_SH_INNER=1 COLAB_NO_RECORD=1 COLAB_MONITOR=0 bash "$HERE/colab-sh.sh" "$S" \
      "$(colab_alive_q "$RID.sh")tail -n +$((n + 1)) $RD/$RID.log 2>/dev/null; echo; echo __RC__=\$(cat $RD/$RID.rc 2>/dev/null); echo __AL__=\$al" 120 2>&1)
    if ! grep -q '^__RC__=' <<< "$out"; then
      fails=$((fails + 1)); [ "$fails" -ge "$MAXF" ] && { RC=255; echo "[colab-sh] não consegui reconectar; o comando pode seguir na VM (log: $RD/$RID.log)." | tee -a "$RUN/out.log" >&2; break; }
      sleep 6; continue
    fi
    fails=0
    chunk=$(echo "$out" | awk '/^__RC__=/{exit} /^__EXIT__=/{next} {print}' | sed '$d')
    if [ -n "$chunk" ]; then printf '%s\n' "$chunk" | tee -a "$RUN/out.log"; n=$((n + $(printf '%s\n' "$chunk" | wc -l))); fi
    RC=$(echo "$out" | sed -n 's/^__RC__=\([0-9][0-9]*\).*/\1/p' | tail -1)
    [ -n "$RC" ] && { echo "__EXIT__=$RC" >> "$RUN/out.log"; break; }
    if grep -q '^__AL__=0' <<< "$out"; then gone=$((gone + 1)); else gone=0; fi
    [ "$gone" -ge 2 ] && { RC=255; echo "[colab-sh] o processo na VM terminou sem gravar o código de saída (morto? falta de memória?)" | tee -a "$RUN/out.log" >&2; break; }
    sleep 4
  done
fi
RC="${RC:-255}"
echo "$RC" > "$RUN/rc"; date +%s > "$RUN/end"
exit "$RC"
