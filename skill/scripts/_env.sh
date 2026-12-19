# Resolve o executável do colab-cli em qualquer SO. Incluído (source) pelos outros scripts.
# Ordem: $COLAB_EXE → embutido (~/.colab-control/colab-cli, não precisa de Python) → `colab` no PATH → pasta de scripts do Python do usuário → ~/.local/bin (uv/pipx).
colab_resolve() {
  [ -n "${COLAB_EXE:-}" ] && { echo "$COLAB_EXE"; return; }
  local py d f v="" cli="$HOME/.colab-control/colab-cli"
  [ -f "$cli/current" ] && read -r v < "$cli/current"
  v="${v%$'\r'}"
  if [ -n "$v" ]; then for f in "$cli/$v/colab.exe" "$cli/$v/colab"; do [ -x "$f" ] && { echo "$f"; return; }; done; fi
  command -v colab 2>/dev/null && return
  for py in python3 python py; do
    command -v "$py" >/dev/null 2>&1 || continue
    for d in "$("$py" -c "import sysconfig;print(sysconfig.get_path('scripts','nt_user' if __import__('os').name=='nt' else 'posix_user'))" 2>/dev/null)" \
             "$("$py" -c "import sysconfig;print(sysconfig.get_path('scripts'))" 2>/dev/null)"; do
      [ -n "$d" ] || continue
      d="$(cygpath -u "$d" 2>/dev/null || echo "$d")"
      for f in "$d/colab.exe" "$d/colab"; do [ -x "$f" ] && { echo "$f"; return; }; done
    done
  done
  for f in "$HOME/.local/bin/colab" "$HOME/.local/bin/colab.exe"; do [ -x "$f" ] && { echo "$f"; return; }; done
  echo colab
}
COLAB_EXE="$(colab_resolve)"; export COLAB_EXE
export PYTHONIOENCODING=utf-8 PYTHONUTF8=1
# Acompanhamento de comando destacado na VM: trecho (bash, roda LÁ) que imprime __AL__=0 se o processo do script $1 não existe mais.
# Deve rodar ANTES de ler o .rc: "morto" + rc vazio = terminou sem gravar o código. Sem pgrep, supõe vivo.
colab_alive_q() { printf 'if command -v pgrep >/dev/null && ! pgrep -f %s >/dev/null; then al=0; else al=1; fi; ' "$1"; }
