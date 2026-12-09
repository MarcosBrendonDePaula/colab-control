#!/usr/bin/env bash
# Garante o Colab Control (API + interface, stateless) no ar e abre a interface na 1ª vez. Idempotente.
# Ordem: app de desktop (Colab Control) → binário colab-control-server → bun + server.ts (modo desenvolvimento).
# COLAB_MONITOR=0 desliga; COLAB_MONITOR_PORT (8098); COLAB_MONITOR_OPEN=0 não abre a janela/navegador.
[ "${COLAB_MONITOR:-1}" = 0 ] && exit 0
PORT="${COLAB_MONITOR_PORT:-8098}"; D="$HOME/.colab-monitor"; mkdir -p "$D/runs"
URL="http://127.0.0.1:$PORT"
curl -s -m 2 "$URL/ping" >/dev/null 2>&1 && exit 0
HERE="$(cd "$(dirname "$0")" && pwd)"; BIN_DIR="$HOME/.colab-control/bin"
first() { for f in "$@"; do [ -n "$f" ] && [ -x "$f" ] && { echo "$f"; return 0; }; done; return 1; }
SERVER="$(first "${COLAB_CONTROL_BIN:-}" "$BIN_DIR/colab-control-server.exe" "$BIN_DIR/colab-control-server" "$(command -v colab-control-server 2>/dev/null)")"
APP="$(first "${COLAB_CONTROL_APP:-}" "$LOCALAPPDATA/Colab Control/colab-control.exe" "$BIN_DIR/colab-control.exe" "$BIN_DIR/colab-control" "/Applications/Colab Control.app/Contents/MacOS/colab-control")"
if [ -n "$SERVER" ]; then COLAB_SKILL_DIR="$(dirname "$HERE")" nohup "$SERVER" "$PORT" > "$D/monitor.log" 2>&1 &
else BUN="$(command -v bun || echo "$HOME/.bun/bin/bun")"; nohup "$BUN" "$HERE/../server/server.ts" "$PORT" > "$D/monitor.log" 2>&1 & fi
for _ in $(seq 1 20); do curl -s -m 1 "$URL/ping" >/dev/null 2>&1 && break; sleep 0.5; done
echo "Colab Control: $URL"
[ "${COLAB_MONITOR_OPEN:-1}" = 1 ] || exit 0
if [ -n "$APP" ]; then nohup "$APP" >/dev/null 2>&1 &
else cmd.exe /c start "" "$URL" >/dev/null 2>&1 || open "$URL" >/dev/null 2>&1 || xdg-open "$URL" >/dev/null 2>&1 || true; fi
