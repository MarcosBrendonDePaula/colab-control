#!/usr/bin/env bash
# Inicia o Colab Control (servidor stateless: API + interface) junto com o sistema, em segundo plano.
#   bash colab-autostart.sh on       → ativa (e já sobe agora)
#   bash colab-autostart.sh off      → desativa
#   bash colab-autostart.sh status
# Windows: script invisível na pasta Inicializar · Linux: serviço systemd --user · macOS: LaunchAgent.
# Com o servidor sempre no ar, o desligamento automático de máquinas ociosas também fica sempre ativo.
set -uo pipefail
PORT="${COLAB_MONITOR_PORT:-8098}"
BIN_DIR="$HOME/.colab-control/bin"
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) OS=win;; Darwin) OS=mac;; *) OS=linux;; esac
SERVER="$BIN_DIR/colab-control-server"; APP="$BIN_DIR/colab-control"; [ "$OS" = win ] && { SERVER="$SERVER.exe"; APP="$APP.exe"; }
# preferimos o app de desktop na bandeja (ele sobe o servidor); sem ele, só o servidor
# (no Linux o systemd pode subir antes da área de trabalho: lá fica só o servidor)
if [ -x "$APP" ] && [ "$OS" != linux ] && [ "${COLAB_AUTOSTART_SERVER_ONLY:-0}" != 1 ]; then RUN_BIN="$APP"; RUN_ARG="--tray"; else RUN_BIN="$SERVER"; RUN_ARG="$PORT"; fi
CMD="${1:-status}"
[ "$CMD" = status ] || [ -x "$SERVER" ] || [ "$CMD" = off ] || { echo "binário não encontrado: $SERVER (rode o instalador do Colab Control)"; exit 1; }

case "$OS" in
  win)
    STARTUP="$(cygpath -u "$APPDATA")/Microsoft/Windows/Start Menu/Programs/Startup"; F="$STARTUP/Colab Control.vbs"
    case "$CMD" in
      on)  W="$(cygpath -w "$RUN_BIN")"
           printf 'CreateObject("WScript.Shell").Run """%s"" %s", 0, False\r\n' "$W" "$RUN_ARG" | { printf '\377\376'; iconv -f UTF-8 -t UTF-16LE; } > "$F"   # UTF-16: caminho com acento
           cscript //nologo "$(cygpath -w "$F")" >/dev/null 2>&1 || true; echo "ativado: $F" ;;
      off) rm -f "$F"; echo "desativado" ;;
      *)   [ -f "$F" ] && echo "ativo ($F)" || echo "inativo" ;;
    esac ;;
  linux)
    U="$HOME/.config/systemd/user/colab-control.service"
    case "$CMD" in
      on)  mkdir -p "$(dirname "$U")"
           printf '[Unit]\nDescription=Colab Control (API + interface)\n\n[Service]\nExecStart=%s %s\nRestart=always\nRestartSec=3\n\n[Install]\nWantedBy=default.target\n' "$RUN_BIN" "$RUN_ARG" > "$U"
           systemctl --user daemon-reload && systemctl --user enable --now colab-control.service && echo "ativado (systemd --user)" ;;
      off) systemctl --user disable --now colab-control.service 2>/dev/null; rm -f "$U"; systemctl --user daemon-reload 2>/dev/null; echo "desativado" ;;
      *)   systemctl --user is-enabled colab-control.service 2>/dev/null || echo "inativo" ;;
    esac ;;
  mac)
    P="$HOME/Library/LaunchAgents/dev.colabcontrol.server.plist"
    case "$CMD" in
      on)  mkdir -p "$(dirname "$P")"
           cat > "$P" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>dev.colabcontrol.server</string>
  <key>ProgramArguments</key><array><string>$RUN_BIN</string><string>$RUN_ARG</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict></plist>
EOF
           launchctl unload "$P" 2>/dev/null; launchctl load "$P" && echo "ativado (LaunchAgent)" ;;
      off) launchctl unload "$P" 2>/dev/null; rm -f "$P"; echo "desativado" ;;
      *)   [ -f "$P" ] && echo "ativo ($P)" || echo "inativo" ;;
    esac ;;
esac
