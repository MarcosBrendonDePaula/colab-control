#!/usr/bin/env bash
# Comando LONGO na VM, resistente a queda de conexão: roda destacado lá (nohup) e é acompanhado por consultas curtas.
# Se a conexão cair, só uma consulta falha; o comando continua na VM e o acompanhamento retoma de onde parou.
#   bash colab-bg.sh <sessao> "<comando bash>"
# Saída ao vivo aqui e no painel (um único registro); exit code = o do comando remoto.
# Desiste após COLAB_BG_MAX_FAILS consultas seguidas falhando (padrão 40 ≈ 7 min) → exit 255 (o comando pode seguir na VM).
# Retomar um acompanhamento interrompido: COLAB_BG_ID=<id mostrado no início> bash colab-bg.sh <sessao> ""
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; . "$HERE/_env.sh"
S="$1"; CMD="${2:-}"; POLL="${COLAB_BG_POLL:-4}"; MAXF="${COLAB_BG_MAX_FAILS:-40}"
ID="${COLAB_BG_ID:-bg$(date +%s)$RANDOM}"; RD="/content/.colab-bg"
bash "$HERE/colab-ensure-monitor.sh" >/dev/null 2>&1 || true
RUN="$HOME/.colab-monitor/runs/$(date +%Y%m%d-%H%M%S)-$S-$$-$ID"; mkdir -p "$RUN"
printf '%s' "$S" > "$RUN/session"; printf '%s' "${CMD:-(retomado $ID)}" > "$RUN/cmd"; printf '%s' "${COLAB_LABEL:-}" > "$RUN/label"
date +%s > "$RUN/start"; cat /proc/$$/winpid > "$RUN/pid" 2>/dev/null || echo $$ > "$RUN/pid"
finish() { [ -f "$RUN/rc" ] || { echo "$1" > "$RUN/rc"; date +%s > "$RUN/end"; }; }
trap 'finish 130; exit 130' INT; trap 'finish 143; exit 143' TERM HUP; trap 'finish 1' EXIT
q() { COLAB_NO_RECORD=1 COLAB_MONITOR=0 bash "$HERE/colab-sh.sh" "$S" "$1" 120 2>&1; }

if [ -z "${COLAB_BG_ID:-}" ]; then
  B64=$(printf '%s' "$CMD" | base64 | tr -d '\n')
  out=$(q "mkdir -p $RD && echo $B64 | base64 -d > $RD/$ID.sh && cd /content && nohup bash -c 'bash -l $RD/$ID.sh > $RD/$ID.log 2>&1; echo \$? > $RD/$ID.rc' >/dev/null 2>&1 & echo __STARTED__")
  grep -q __STARTED__ <<< "$out" || { echo "$out" | tee -a "$RUN/out.log"; echo "[colab-bg] não consegui iniciar na VM" | tee -a "$RUN/out.log"; finish 255; exit 255; }
fi
echo "[colab-bg] id=$ID (rodando destacado na VM; log em $RD/$ID.log)" | tee -a "$RUN/out.log" >&2

off=0; fails=0; gone=0
while :; do
  : > "$RUN/beat"   # sinal de vida para o vigia do painel (a VM fica IDLE e pode não haver saída nova)
  # INNER: se a conexão cair, a consulta falha logo e este laço tenta de novo (renovando o sinal de vida)
  # Lê o rc ANTES do tamanho: se existe, o escritor já terminou de gravar o log.
  out=$(COLAB_SH_INNER=1 q "$(colab_alive_q "$ID.sh")rc=\$(cat $RD/$ID.rc 2>/dev/null); sz=\$(stat -c%s $RD/$ID.log 2>/dev/null || echo 0); echo __SZ__=\$sz; tail -c +$((off + 1)) $RD/$ID.log 2>/dev/null | head -c \$((sz - $off)); echo; echo __RC__=\$rc; echo __AL__=\$al")
  # __AL__ é a última linha: sem ela a resposta foi cortada por uma queda (aceitá-la perderia um trecho da saída)
  if ! grep -q '^__AL__=' <<< "$out"; then
    fails=$((fails + 1)); echo "[colab-bg] consulta falhou ($fails/$MAXF), tentando de novo…" >> "$RUN/out.log"
    [ "$fails" -ge "$MAXF" ] && { echo "[colab-bg] sem conexão com a VM; o comando pode seguir lá. Retome com: COLAB_BG_ID=$ID bash $HERE/colab-bg.sh $S \"\"" | tee -a "$RUN/out.log" >&2; finish 255; exit 255; }
    sleep $((POLL * 2)); continue
  fi
  fails=0
  sz=$(echo "$out" | sed -n 's/^__SZ__=\([0-9]*\).*/\1/p' | head -1)
  chunk=$(echo "$out" | awk '/^__SZ__=/{f=1;next} /^__RC__=/{f=0} f' | sed '$d')
  [ "$sz" -gt "$off" ] && { printf '%s\n' "$chunk" | tee -a "$RUN/out.log"; off=$sz; }
  rc=$(echo "$out" | sed -n 's/^__RC__=\([0-9]*\).*/\1/p' | tail -1)
  [ -n "$rc" ] && { echo "__EXIT__=$rc" >> "$RUN/out.log"; finish "$rc"; exit "$rc"; }
  # duas consultas seguidas sem processo e sem rc: morreu sem gravar o código (kill, falta de memória, VM trocada)
  if grep -q '^__AL__=0' <<< "$out"; then gone=$((gone + 1)); else gone=0; fi
  [ "$gone" -ge 2 ] && { echo "[colab-bg] o processo na VM terminou sem gravar o código de saída (morto? falta de memória?)" | tee -a "$RUN/out.log" >&2; finish 255; exit 255; }
  sleep "$POLL"
done
