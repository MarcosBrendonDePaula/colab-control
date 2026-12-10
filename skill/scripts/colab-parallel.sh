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
PKG=""; if [ "${PUSH:-1}" != 0 ]; then PKG="$(bash "$SK/colab-push.sh" --pack "$DIR")"; trap 'rm -f "$PKG"' EXIT; fi
N=0; for spec in "$@"; do IFS=, read -ra P <<< "${spec#*:}"; N=$((N + ${#P[@]})); done
run_session() {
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
  # STOP_WHEN_DONE=1: desliga a sessão assim que as partes DELA terminam (as outras seguem). Só para sessões que você criou.
  if [ "${STOP_WHEN_DONE:-0}" = 1 ]; then "$COLAB_EXE" stop -s "$s" < /dev/null > "$OUTDIR/$s-stop.log" 2>&1; fi
}
printf '%s\n' "$@" > "$OUTDIR/plan.txt"; echo "$N" > "$OUTDIR/total.txt"; date +%s > "$OUTDIR/started.txt"
for spec in "$@"; do run_session "${spec%%:*}" "${spec#*:}" & done
wait
FAIL=0; echo "== summary ($OUTDIR, $N parts)"
for f in "$OUTDIR"/*.rc; do rc=$(cat "$f"); echo "  $(basename "$f" .rc): $rc"; [ "$rc" = 0 ] || FAIL=1; done
exit $FAIL
