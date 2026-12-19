#!/usr/bin/env bash
# Para o app e o servidor que rodam de ~/.colab-control/bin e diz o que parou (usado pelo instalador antes de subir a versão nova).
# Não mexe nos comandos em andamento nas máquinas.
set -uo pipefail
BIN="$HOME/.colab-control/bin"
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*)
    COLAB_BIN="$(cygpath -w "$BIN")" powershell.exe -NoProfile -Command '$p = @(Get-Process colab-control, colab-control-server -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$env:COLAB_BIN\*" } | Sort-Object ProcessName); $names = @($p | ForEach-Object { $_.ProcessName } | Sort-Object -Unique); $p | Stop-Process -Force -ErrorAction SilentlyContinue; $p | Wait-Process -Timeout 10 -ErrorAction SilentlyContinue; $names' </dev/null | tr -d '\r' ;;
  *)
    found="$(ps -axo pid=,args= | awk -v dir="$BIN/" '{ id = $1; sub(/^[ \t]*[0-9]+[ \t]+/, "")
      if (index($0, dir "colab-control") == 1) { split(substr($0, length(dir) + 1), a, " "); print id, a[1] } }')"
    [ -n "$found" ] || exit 0
    # systemd e launchd subiriam o servidor de novo no meio da troca
    [ -f "$HOME/.config/systemd/user/colab-control.service" ] && systemctl --user stop colab-control.service >/dev/null 2>&1
    plist="$HOME/Library/LaunchAgents/dev.colabcontrol.server.plist"; [ -f "$plist" ] && launchctl unload "$plist" >/dev/null 2>&1
    echo "$found" | while read -r id _; do kill "$id" 2>/dev/null; done
    echo "$found" | awk '{ print $2 }' | sort -u ;;
esac
