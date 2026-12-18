#!/usr/bin/env bash
# Runs one command in PARALLEL on several Colab sessions, each with its own share of the work.
# Usage:
#   bash colab-parallel.sh <local_dir> <setup_cmd> <cmd_template> <session:parts> [<session:parts> ...]
#     <cmd_template> uses {PART} (replaced by each part) and {N} (total parts).
#     <session:parts>  e.g. "big:1,2,3,4,5" "small:6"  (give a 12-vCPU L4 more parts than a 2-vCPU CPU VM)
# Env: PUSH=0 skips the upload (project already sent, e.g. group create --push); setup runs unless it is '' or '-'. OUTDIR (default ./colab-par-<time>).
# Each session: push dir -> setup once -> runs its parts one after another. Sessions run at the same time.
# Logs: $OUTDIR/<session>-<part>.log ; summary at the end; exit 0 only if every part exited 0.
# Env: STOP_WHEN_DONE=1 stops each session as soon as its own parts finish (use only with sessions you created).
# Without it, it does NOT create or stop sessions: create them before (colab new) and stop the ones you created after.
set -uo pipefail
SK="$(cd "$(dirname "$0")" && pwd)"
. "$(dirname "$0")/_env.sh"
DIR="$1"; SETUP="$2"; TPL="$3"; shift 3
OUTDIR="${OUTDIR:-./colab-par-$(date +%H%M%S)}"; mkdir -p "$OUTDIR"
# empacota UMA vez (em vez de uma por máquina) e envia o mesmo pacote a todas, em paralelo
PKG=""; if [ "${PUSH:-1}" != 0 ]; then PKG="$(bash "$SK/colab-push.sh" --pack "$DIR")" || { echo "nada foi executado; as máquinas continuam ligadas" >&2; exit 1; }; trap 'rm -f "$PKG"' EXIT; fi
N=0; for spec in "$@"; do IFS=, read -ra P <<< "${spec#*:}"; N=$((N + ${#P[@]})); done
run_parts() {
  local s="$1" parts="$2"
  if [ "${PUSH:-1}" != 0 ]; then
    bash "$SK/colab-push.sh" "$s" "$PKG" > "$OUTDIR/$s-push.log" 2>&1 || { echo "push-failed" > "$OUTDIR/$s-push.rc"; return; }
  fi
  # setup roda sempre que não for vazio (independe do PUSH: o projeto pode ter sido enviado no create --push)
  if [ -n "$SETUP" ] && [ "$SETUP" != "-" ]; then
    COLAB_LABEL="setup $s" bash "$SK/colab-sh.sh" "$s" "$SETUP" 0 > "$OUTDIR/$s-setup.log" 2>&1 || { echo "setup-failed" > "$OUTDIR/$s-push.rc"; return; }
  fi
  IFS=, read -ra P <<< "$parts"
  for p in "${P[@]}"; do
    local cmd="${TPL//\{PART\}/$p}"; cmd="${cmd//\{N\}/$N}"
    date +%s > "$OUTDIR/$s-$p.start"
    bash "$SK/colab-sh.sh" "$s" "$cmd" 0 > "$OUTDIR/$s-$p.log" 2>&1; echo $? > "$OUTDIR/$s-$p.rc"; date +%s > "$OUTDIR/$s-$p.end"
  done
}
run_session() {
  run_parts "$@"; local s="$1"
  # STOP_WHEN_DONE=1: desliga a sessão assim que as partes DELA terminam, mesmo se o envio ou o setup falhou (as outras seguem).
  # Só para sessões que você criou.
  if [ "${STOP_WHEN_DONE:-0}" = 1 ]; then "$COLAB_EXE" stop -s "$s" < /dev/null > "$OUTDIR/$s-stop.log" 2>&1; fi
}
# OUTDIR reusado: resultados antigos destas sessões não contam
for spec in "$@"; do rm -f "$OUTDIR/${spec%%:*}"-*.rc; done
printf '%s\n' "$@" > "$OUTDIR/plan.txt"; echo "$N" > "$OUTDIR/total.txt"; date +%s > "$OUTDIR/started.txt"
for spec in "$@"; do run_session "${spec%%:*}" "${spec#*:}" & done
wait
FAIL=0; echo "== summary ($OUTDIR, $N parts)"
for spec in "$@"; do s="${spec%%:*}"
  if [ -f "$OUTDIR/$s-push.rc" ]; then echo "  $s: $(cat "$OUTDIR/$s-push.rc")"; FAIL=1; continue; fi
  IFS=, read -ra P <<< "${spec#*:}"
  for p in "${P[@]}"; do rc=$(cat "$OUTDIR/$s-$p.rc" 2>/dev/null || echo "sem resultado"); echo "  $s-$p: $rc"; [ "$rc" = 0 ] || FAIL=1; done
done
exit $FAIL
