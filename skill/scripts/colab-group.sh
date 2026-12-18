#!/usr/bin/env bash
# Grupos de máquinas do Colab: um agente cria, usa e desliga um conjunto de máquinas como uma unidade.
# Estado só em disco: ~/.colab-monitor/groups/<grupo>/{owner,created,purpose,members}  (members: "sessao spec" por linha)
#
#   bash colab-group.sh create <grupo> <spec>... [--owner X] [--purpose "texto"] [--push <pasta|pacote.tgz> [--dest D]]
#        --push: empacota enquanto as máquinas ligam e envia a cada uma assim que ela fica pronta
#        spec: L4 | T4 | A100 | highmem | cpu, com multiplicador opcional: highmem*2   (ex.: L4 highmem*2)
#        highmem recusado cai para cpu. Respeita o limite da conta (4 sessões simultâneas): cria o que couber e avisa.
#        Grupo já existe → só cria os membros que faltam; com --push reenvia por cima nos existentes (preserva cache).
#   bash colab-group.sh list                      → grupos, dono, membros vivos
#   bash colab-group.sh status <grupo>            → membros com hardware e se estão vivos
#   bash colab-group.sh plan <grupo> [partes_por_núcleo=0.5]  → "sessao:1,2 sessao:3" (partes ∝ vCPU), para colab-parallel
#   bash colab-group.sh run <grupo> <pasta> '<setup>' '<cmd com {PART}/{N}>' [partes_por_núcleo]
#        roda colab-parallel no grupo (OUTDIR padrão ./colab-<grupo>-<hora>); STOP_WHEN_DONE=1 desliga cada membro ao acabar
#   bash colab-group.sh down <grupo>              → desliga SÓ os membros do grupo e apaga o registro
#   bash colab-group.sh exec <grupo> '<cmd>'      → mesmo comando em todos os membros, em paralelo
set -uo pipefail
SK="$(cd "$(dirname "$0")" && pwd)"
. "$SK/_op.sh"
. "$(dirname "$0")/_env.sh"; C="$COLAB_EXE"
export COLAB_EXE="$C" COLAB_CLI_ASSIGN_RETRIES="${COLAB_CLI_ASSIGN_RETRIES:-0}" PYTHONIOENCODING=utf-8
G_ROOT="$HOME/.colab-monitor/groups"; EV="$HOME/.colab-monitor/events.log"; mkdir -p "$G_ROOT" "$HOME/.colab-monitor/seen"
MAX_SESSIONS="${COLAB_MAX_SESSIONS:-4}"
ev() { echo "$(date +%s) $*" >> "$EV"; }
sessions() { "$C" sessions < /dev/null 2>/dev/null; }
# sem pipe: com pipefail, o grep -q sai cedo, o colab morre por SIGPIPE e a máquina ligada pareceria desligada (e seria duplicada)
alive() { local s; s=$(sessions); grep -q "^\[$1\]" <<< "$s"; }
cores_of() { case "$1" in *L4*|*A100*|*H100*) echo 12;; *T4*) echo 2;; *High-RAM*|*High*) echo 8;; *) echo 2;; esac; }
valid_name() { [[ "$1" =~ ^[a-z0-9][a-z0-9-]{0,20}$ ]]; }   # vira caminho em disco: nunca aceitar / ou ..
need_group() { valid_name "$1" && [ -d "$G_ROOT/$1" ] || { echo "grupo '$1' não existe (bash colab-group.sh list)"; exit 1; }; }
lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }   # ${x,,} não existe no bash 3.2 do macOS
upper() { printf '%s' "$1" | tr '[:lower:]' '[:upper:]'; }
day() { date -d "@$1" '+%d/%m %H:%M' 2>/dev/null || date -r "$1" '+%d/%m %H:%M'; }   # GNU || BSD/macOS
members() { cut -d' ' -f1 "$G_ROOT/$1/members" 2>/dev/null; }

try_new() { # sessao, args... → 0 se READY
  local n="$1"; shift
  date +%s000 > "$HOME/.colab-monitor/seen/$n"
  local out; out=$("$C" new -s "$n" "$@" < /dev/null 2>&1 | tail -1)
  if grep -q READY <<< "$out"; then return 0; fi
  echo "    recusado ($*): $(echo "$out" | sed 's/\x1b\[[0-9;]*m//g' | cut -c1-110)" >&2; return 1
}

CMD="${1:-}"; shift || true
case "$CMD" in
  create)
    G="${1:?grupo}"; shift; OWNER="${COLAB_OWNER:-claude}"; PURPOSE=""; SPECS=(); PUSH=""; DEST="/content/proj"
    while [ $# -gt 0 ]; do case "$1" in --owner) OWNER="$2"; shift 2;; --purpose) PURPOSE="$2"; shift 2;; --push) PUSH="$2"; shift 2;; --dest) DEST="$2"; shift 2;; *) SPECS+=("$1"); shift;; esac; done
    [ ${#SPECS[@]} -gt 0 ] || { echo "informe as máquinas: ex. L4 highmem*2"; exit 2; }
    [ -z "$PUSH" ] || [ -d "$PUSH" ] || [ -f "$PUSH" ] || { echo "pasta ou pacote não encontrado: '$PUSH' (nenhuma máquina foi ligada)"; exit 1; }
    valid_name "$G" || { echo "nome do grupo: minúsculas, números e -, até 21 chars"; exit 2; }
    D="$G_ROOT/$G"; mkdir -p "$D"; touch "$D/members"
    [ -f "$D/owner" ] || { echo "$OWNER" > "$D/owner"; date +%s > "$D/created"; echo "$PURPOSE" > "$D/purpose"; ev "group-create $G owner=$OWNER ${SPECS[*]}"; }
    bash "$SK/colab-ensure-monitor.sh" >/dev/null 2>&1 || true
    # expande "highmem*2" → highmem highmem
    WANT=(); for s in "${SPECS[@]}"; do k="${s%%\**}"; m=1; [[ "$s" == *\** ]] && m="${s##*\*}"; for _ in $(seq 1 "$m"); do WANT+=("$(lower "$k")"); done; done
    i=0; made=0; short=0; TOTAL=${#WANT[@]}
    op_begin group-create "$G" "${SPECS[*]}"; op_set running "Preparando $TOTAL máquina(s)" 0.03
    # --push: empacota JÁ (em paralelo com a alocação) e envia a cada máquina assim que ELA fica pronta
    PKG=""; PACKP=""; PUSHP=()
    if [ -n "$PUSH" ]; then if [ -f "$PUSH" ]; then PKG="$PUSH"; else PKG="$(mktemp -u).tgz"; bash "$SK/colab-push.sh" --pack "$PUSH" "$PKG" >/dev/null & PACKP=$!; fi; fi
    push_to() {
      local n="$1"; shift
      [ -n "$PACKP" ] && while kill -0 "$PACKP" 2>/dev/null; do sleep 0.5; done
      if bash "$SK/colab-push.sh" "$@" "$n" "$PKG" "$DEST" > "$HOME/.colab-monitor/pkg-push-$n.log" 2>&1; then echo "  ↑ projeto enviado a $n"
      else echo "  ! envio falhou para $n (veja ~/.colab-monitor/pkg-push-$n.log)"; return 1; fi
    }
    pushfail=0
    for spec in "${WANT[@]}"; do
      i=$((i + 1)); n="$G-$i"
      op_set running "Máquina $i de $TOTAL: $spec ($n)" "$(awk -v i=$i -v t=$TOTAL 'BEGIN{printf "%.3f",(i-1)/t+0.05/t}')"
      if alive "$n"; then
        echo "  = $n já existe"; grep -q "^$n " "$D/members" || echo "$n $spec" >> "$D/members"
        # --push explícito recupera um envio anterior; preserva o cache das máquinas existentes.
        [ -n "$PKG" ] && { push_to "$n" --no-clean & PUSHP+=($!); }
        continue
      fi
      used=$(sessions | grep -c '^\[' || true)
      if [ "$used" -ge "$MAX_SESSIONS" ]; then echo "  ! $n ($spec): conta no limite de $MAX_SESSIONS sessões"; short=$((short + 1)); continue; fi
      case "$spec" in
        highmem) try_new "$n" --high-mem && got=highmem || { try_new "$n" && got=cpu; } ;;
        cpu) try_new "$n" && got=cpu ;;
        l4|t4|a100|h100|g4) try_new "$n" --gpu "$(upper "$spec")" && got="$spec" ;;
        *) echo "  ? spec desconhecida: $spec"; continue ;;
      esac
      if alive "$n"; then { grep -v "^$n " "$D/members" || true; } > "$D/members.tmp"; mv -f "$D/members.tmp" "$D/members"; echo "$n ${got:-$spec}" >> "$D/members"; echo "  + $n (${got:-$spec})"; made=$((made + 1)); ev "group-add $G $n ${got:-$spec}"
        [ -n "$PKG" ] && { push_to "$n" & PUSHP+=($!); }
      else echo "  - $n ($spec) não subiu"; short=$((short + 1)); fi
      got=""
    done
    if [ ${#PUSHP[@]} -gt 0 ]; then op_set running "Enviando o projeto às máquinas" 0.97; for j in "${PUSHP[@]}"; do wait "$j" || pushfail=$((pushfail + 1)); done; fi
    [ -n "$PACKP" ] && { wait "$PACKP" || [ "$pushfail" -gt 0 ] || pushfail=1; rm -f "$PKG"; }
    echo "grupo $G: $(members "$G" | wc -l) membro(s); criados agora: $made; faltaram: $short; envios que falharam: $pushfail"
    if [ "$pushfail" -gt 0 ]; then op_set fail "Envio do projeto falhou em $pushfail máquina(s)" 1 "as máquinas continuam ligadas; veja ~/.colab-monitor/pkg-push-<máquina>.log"
    elif [ "$short" -eq 0 ]; then op_set ok "Pronto: $TOTAL máquina(s)" 1; else op_set fail "$short de $TOTAL não subiram" 1 "veja o limite de sessões e a disponibilidade da GPU"; fi
    [ "$short" -eq 0 ] && [ "$pushfail" -eq 0 ] ;;
  list)
    S=$(sessions)
    for D in "$G_ROOT"/*/; do [ -d "$D" ] || continue; G=$(basename "$D"); live=0; tot=0
      while read -r n _; do [ -n "$n" ] || continue; tot=$((tot + 1)); grep -q "^\[$n\]" <<< "$S" && live=$((live + 1)); done < "$D/members"
      echo "$G  dono=$(cat "$D/owner")  vivos=$live/$tot  criado=$(day "$(cat "$D/created")")  $(cat "$D/purpose" 2>/dev/null)"
    done ;;
  status)
    G="${1:?grupo}"; need_group "$G"; S=$(sessions)
    while read -r n spec; do [ -n "$n" ] || continue; line=$(echo "$S" | grep "^\[$n\]")
      if [ -n "$line" ]; then echo "  ● $n  $spec  $(echo "$line" | grep -o 'Hardware: [^|]*| Shape: [^|]*' )"; else echo "  ○ $n  $spec  (desligada)"; fi
    done < "$G_ROOT/$G/members" ;;
  plan)
    G="${1:?grupo}"; need_group "$G"; PPC="${2:-0.5}"; S=$(sessions); idx=1; out=()
    for n in $(members "$G"); do line=$(echo "$S" | grep "^\[$n\]") || continue
      c=$(cores_of "$line"); k=$(awk -v c="$c" -v p="$PPC" 'BEGIN{k=int(c*p+0.5); if(k<1)k=1; print k}')
      out+=("$n:$(seq -s, $idx $((idx + k - 1)))"); idx=$((idx + k)); done
    echo "${out[*]-}" ;;
  run)
    G="${1:?grupo}"; DIR="${2:?pasta}"; SETUP="${3:?setup}"; TPL="${4:?cmd}"; need_group "$G"
    PLAN=$(bash "$0" plan "$G" "${5:-0.5}"); [ -n "$PLAN" ] || { echo "nenhum membro vivo no grupo $G"; exit 1; }
    export OUTDIR="${OUTDIR:-./colab-$G-$(date +%H%M%S)}"; ev "group-run $G $PLAN"
    echo "plano: $PLAN  → $OUTDIR"
    # shellcheck disable=SC2086
    bash "$SK/colab-parallel.sh" "$DIR" "$SETUP" "$TPL" $PLAN ;;
  exec)
    G="${1:?grupo}"; CMDX="${2:?cmd}"; need_group "$G"; rc=0
    for n in $(members "$G"); do alive "$n" && { COLAB_LABEL="[$G] ${CMDX:0:60}" bash "$SK/colab-sh.sh" "$n" "$CMDX" 0 > "/tmp/colab-group-$n.log" 2>&1 & }; done
    for j in $(jobs -p); do wait "$j" || rc=1; done
    for n in $(members "$G"); do [ -f "/tmp/colab-group-$n.log" ] && { echo "== $n"; tail -20 "/tmp/colab-group-$n.log"; rm -f "/tmp/colab-group-$n.log"; }; done
    exit $rc ;;
  down)
    G="${1:?grupo}"; need_group "$G"
    # o registro só é apagado quando TODAS pararam de verdade: sem ele, uma máquina ligada seguiria gastando sem dono
    S=$(sessions) || { echo "não consegui listar as sessões do Colab; nada foi desligado e o grupo $G foi mantido. Tente de novo."; exit 1; }
    for n in $(members "$G"); do grep -q "^\[$n\]" <<< "$S" && "$C" stop -s "$n" < /dev/null 2>&1 | tail -1; done
    for try in 1 2 3; do   # a lista do Colab pode demorar um pouco a refletir o desligamento
      left=""; if S=$(sessions); then for n in $(members "$G"); do grep -q "^\[$n\]" <<< "$S" && left="$left $n"; done; else left=" (não consegui confirmar)"; fi
      [ -z "$left" ] && break; [ "$try" = 3 ] || sleep 2
    done
    [ -z "$left" ] || { ev "group-down $G -> fail:$left"; echo "ainda ligadas:$left. O grupo $G foi mantido; rode de novo: colab-group.sh down $G"; exit 1; }
    ev "group-down $G"; rm -rf "${G_ROOT:?}/$G"; echo "grupo $G desligado" ;;
  *) sed -n '2,19p' "$0"; exit 2 ;;
esac
