#!/usr/bin/env bash
# Instalador do Colab Control (Linux, macOS e Git Bash no Windows).
#   curl -fsSL https://raw.githubusercontent.com/MarcosBrendonDePaula/colab-control/main/install.sh | bash
# ou, dentro do repositório clonado:  bash install.sh
# O que faz: instala o google-colab-cli e o Bun (se faltarem) e copia a skill para ~/.claude/skills/colab.
set -euo pipefail
REPO="MarcosBrendonDePaula/colab-control"; BRANCH="${COLAB_CONTROL_BRANCH:-main}"
DEST="${CLAUDE_SKILLS_DIR:-$HOME/.claude/skills}/colab"
say() { printf '\033[1;33m==>\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m ✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;31m !\033[0m %s\n' "$*"; }

# 1) fonte: o próprio repositório (se rodando de dentro dele) ou o tarball do GitHub
SRC="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
if [ -z "$SRC" ] || [ ! -f "$SRC/skill/SKILL.md" ]; then
  say "Baixando $REPO@$BRANCH"
  TMP="$(mktemp -d)"; curl -fsSL "https://github.com/$REPO/archive/refs/heads/$BRANCH.tar.gz" | tar -xz -C "$TMP"
  SRC="$(ls -d "$TMP"/*/ | head -1)"; SRC="${SRC%/}"
fi

# 2) google-colab-cli: primeiro o pacote pronto da release (não precisa de Python); sem ele, instala pelo Python
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) PLAT=linux-x64; EXT="" ;; Darwin-arm64) PLAT=macos-arm64; EXT="" ;;
  MINGW*|MSYS*|CYGWIN*) PLAT=windows-x64; EXT=".exe" ;; *) PLAT=""; EXT="" ;;
esac
CLI_OK=0
if [ -n "$PLAT" ]; then
  PKG="$(mktemp)"
  if curl -fsSL "https://github.com/$REPO/releases/latest/download/colab-cli-$PLAT.tar.gz" -o "$PKG" && bash "$SRC/skill/scripts/colab-cli-install.sh" "$PKG"; then
    CLI_OK=1; ok "colab-cli baixado (não precisa de Python)"
    # deixa o comando `colab` no terminal, sem passar por cima de um que já exista
    if ! command -v colab >/dev/null 2>&1; then mkdir -p "$HOME/.local/bin"; ln -sf "$HOME/.colab-control/bin/colab" "$HOME/.local/bin/colab"
      case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) warn "adicione $HOME/.local/bin ao PATH para usar o comando 'colab'";; esac
    fi
  else warn "sem colab-cli pronto para $PLAT nesta release"; fi
  rm -f "$PKG"
fi
. "$SRC/skill/scripts/_env.sh"   # acha o colab mesmo fora do PATH (embutido, pasta de scripts do Python, ~/.local/bin)
if [ "$CLI_OK" = 1 ]; then :
elif [ "$COLAB_EXE" != colab ] || command -v colab >/dev/null 2>&1; then ok "colab-cli já instalado ($COLAB_EXE)"
else
  say "Instalando google-colab-cli"
  if command -v uv >/dev/null 2>&1; then uv tool install google-colab-cli
  elif command -v pipx >/dev/null 2>&1; then pipx install google-colab-cli
  else
    PY="$(command -v python3 || command -v python || true)"
    [ -n "$PY" ] || { warn "Python 3 não encontrado. Instale Python 3.12+ e rode de novo."; exit 1; }
    "$PY" -m pip install --user --upgrade google-colab-cli
  fi
  ok "colab-cli instalado"
fi

# 3) Bun (roda o painel)
if command -v bun >/dev/null 2>&1 || [ -x "$HOME/.bun/bin/bun" ]; then ok "Bun já instalado"
else say "Instalando Bun (https://bun.sh)"; curl -fsSL https://bun.sh/install | bash; ok "Bun instalado"; fi

# 4) skill
say "Copiando a skill para $DEST"
# backup por CÓPIA e instalação por cima (no Windows a pasta pode estar em uso e não pode ser renomeada;
# arquivos extras que outros agentes deixaram na pasta são preservados)
if [ -d "$DEST" ]; then BK="$HOME/.colab-control/backups/colab-$(date +%Y%m%d%H%M%S)"; mkdir -p "$(dirname "$BK")"; cp -R "$DEST" "$BK"; warn "versão anterior copiada para $BK"; fi
mkdir -p "$DEST"; cp -R "$SRC/skill/." "$DEST/"; chmod +x "$DEST"/scripts/*.sh 2>/dev/null || true
ok "skill instalada"

# 5) executáveis do Colab Control (API + interface) da última release
BIN="$HOME/.colab-control/bin"; mkdir -p "$BIN"
STOPPED=""; NEW=""
if [ -n "$PLAT" ]; then
  # baixa tudo antes de parar qualquer coisa: sem rede, o que está rodando continua
  for a in colab-control-server colab-control; do
    if curl -fsSL "https://github.com/$REPO/releases/latest/download/$a-$PLAT$EXT" -o "$BIN/$a$EXT.tmp"; then NEW="$NEW $a"
    else rm -f "$BIN/$a$EXT.tmp"; warn "$a sem release para $PLAT (a skill usa bun + server.ts)"; fi
  done
  # sem parar, a versão antiga continuaria rodando
  [ -z "$NEW" ] || STOPPED="$(bash "$DEST/scripts/colab-stop.sh" || true)"
  for a in $NEW; do
    # no Windows dá para RENOMEAR um exe em uso, mas não sobrescrever
    rm -f "$BIN/$a$EXT.old" 2>/dev/null || true; [ -f "$BIN/$a$EXT" ] && mv "$BIN/$a$EXT" "$BIN/$a$EXT.old"
    mv "$BIN/$a$EXT.tmp" "$BIN/$a$EXT"; chmod +x "$BIN/$a$EXT"; ok "$a baixado"
  done
else warn "plataforma $(uname -s)-$(uname -m) sem binário pronto: a skill usa bun + server.ts"; fi

# 6) iniciar junto com o sistema (COLAB_AUTOSTART=0 para não ativar)
if [ "${COLAB_AUTOSTART:-1}" = 1 ] && [ -x "$BIN/colab-control-server${EXT:-}" ]; then
  bash "$DEST/scripts/colab-autostart.sh" on && ok "Colab Control inicia com o sistema (desativar: bash $DEST/scripts/colab-autostart.sh off)"
elif [ -n "$STOPPED" ]; then COLAB_MONITOR_OPEN=0 bash "$DEST/scripts/colab-ensure-monitor.sh"   # sem início automático: volta a rodar
fi
[ -z "$STOPPED" ] || ok "Colab Control reiniciado com a versão nova"

# 7) diagnóstico
. "$DEST/scripts/_env.sh"
if [ "$COLAB_EXE" = colab ] && ! command -v colab >/dev/null 2>&1; then
  warn "O comando 'colab' ainda não está no PATH deste terminal. Abra um terminal novo (os scripts da skill acham sozinhos)."
fi
cat <<EOF

Pronto! Próximos passos:
  1. Faça login uma vez:   colab new        (abre uma URL; aprove e cole o código; depois: colab stop)
  2. Abra o painel:        bash "$DEST/scripts/colab-ensure-monitor.sh"   →  http://127.0.0.1:8098
  3. No Claude Code, peça: "roda minha suíte de testes numa máquina do Colab" — a skill 'colab' cuida do resto.

Desinstalar: rm -rf "$DEST" ~/.colab-monitor
EOF
