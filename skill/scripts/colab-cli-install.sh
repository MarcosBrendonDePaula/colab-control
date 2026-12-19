#!/usr/bin/env bash
# Instala o `colab` embutido a partir do pacote da release: bash colab-cli-install.sh <colab-cli-PLATAFORMA.tar.gz>
# Vai para ~/.colab-control/colab-cli/<versão> (nunca sobrescreve uma versão que pode estar em uso).
set -euo pipefail
root="$HOME/.colab-control/colab-cli"; mkdir -p "$root"
tmp="$(mktemp -d "$root/.novo-XXXXXX")"; trap 'rm -rf "$tmp"' EXIT
tar -xzf - -C "$tmp" < "$1"
v="$(tr -d '\r\n' < "$tmp/VERSION")"
case "$v" in ""|.*|*[!A-Za-z0-9.+_-]*) echo "pacote do colab inválido" >&2; exit 1;; esac
[ -f "$tmp/colab" ] || [ -f "$tmp/colab.exe" ] || { echo "pacote do colab inválido" >&2; exit 1; }
if [ ! -x "$root/$v/colab" ] && [ ! -x "$root/$v/colab.exe" ]; then rm -rf "$root/$v"; mv "$tmp" "$root/$v"; chmod +x "$root/$v"/colab* ; fi
printf '%s\n' "$v" > "$root/current"
# comando `colab` que sempre chama a versão atual (inclusive depois da atualização automática)
bin="$HOME/.colab-control/bin"; mkdir -p "$bin"
cat > "$bin/colab" <<'LAUNCH'
#!/usr/bin/env bash
root="$HOME/.colab-control/colab-cli"; read -r v < "$root/current"; v="${v%$'\r'}"
exe="$root/$v/colab"; [ -x "$exe" ] || exe="$exe.exe"
exec "$exe" "$@"
LAUNCH
chmod +x "$bin/colab"
