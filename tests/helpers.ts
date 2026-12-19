// Ambiente isolado para os testes: HOME temporária e um `colab` falso que guarda o estado em disco.
// O `exec` falso extrai o comando enviado pelo colab-sh.sh e o roda aqui, com /content trocado por uma pasta temporária.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const WIN = process.platform === 'win32';
export const REPO = join(import.meta.dir, '..');
export const SCRIPTS = join(REPO, 'skill', 'scripts');
export const BASH = WIN
  ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files (x86)/Git/bin/bash.exe', join(process.env.LOCALAPPDATA ?? '', 'Programs/Git/bin/bash.exe')].find(existsSync) ?? 'bash'
  : 'bash';
const posix = (p: string) => p.replace(/\\/g, '/');

const FAKE_COLAB = String.raw`#!/usr/bin/env bash
F="$(cd "$(dirname "$0")" && pwd)"; echo "$*" >> "$F/calls"; touch "$F/alive"
# O exec remoto real roda em Linux, mesmo quando o cliente/teste roda no macOS.
export FAKE_COLAB_DIR="$F"
stat() {
  if [ "$1" = -c%s ]; then
    local rc
    if [ "$(uname -s)" = Darwin ]; then command stat -f %z "$2"; else command stat "$@"; fi
    rc=$?
    # Simula o final do processo entre amostrar o tamanho e ler o rc.
    if [ "$rc" = 0 ] && [ -f "$FAKE_COLAB_DIR/bg-finish-after-stat" ] && [[ "$2" == *.log ]]; then
      rm -f "$FAKE_COLAB_DIR/bg-finish-after-stat"
      printf 'final\n' >> "$2"; echo 0 > "${'$'}{2%.log}.rc"
    fi
    return "$rc"
  fi
  command stat "$@"
}
export -f stat
cmd="$1"; shift; s=""
for ((i = 1; i <= $#; i++)); do [ "${'$'}{!i}" = -s ] && { j=$((i + 1)); s="${'$'}{!j}"; }; done
lock() { until (set -C; : > "$F/lock") 2>/dev/null; do sleep 0.05; done; trap 'rm -f "$F/lock"' EXIT; }   # máquinas em paralelo (mkdir do uutils, no ubuntu-26.04, não é atômico)
case "$cmd" in
  sessions) [ -f "$F/sessions-fail" ] && { echo "HTTP 500" >&2; exit 1; }
    while read -r n; do echo "[$n] m-1 | Hardware: CPU | Shape: Standard"; sleep 0.05; done < "$F/alive" ;;
  usage) echo "balance: 100.00"; echo "rate: 0.10" ;;
  status) echo "Status: IDLE" ;;
  new) lock; echo "$s" >> "$F/alive"; echo "Creating session '$s'..."; echo "Session READY." ;;
  stop) [ -f "$F/stop-fail" ] && { echo "HTTP 500" >&2; exit 1; }
    lock; grep -vx -- "$s" "$F/alive" > "$F/alive.tmp"; mv "$F/alive.tmp" "$F/alive"; echo "Session '$s' terminated." ;;
  upload) src="$(cygpath -u "$3" 2>/dev/null || echo "$3")"; mkdir -p "$F/vm"; cp "$src" "$F/vm/${'$'}{4#/content/}" ;;
  exec) cat > "$F/in.$$"; sed -n 's#.*{d}/\(r[0-9]*\)\.log.*#\1#p' "$F/in.$$" > "$F/rid.$$"; b64="$(sed -n 's/.*b64decode("\([^"]*\)").*/\1/p' "$F/in.$$")"; c="$(printf '%s' "$b64" | base64 -d)"; mkdir -p "$F/vm"
    printf '%s' "${'$'}{c//\/content/$F/vm}" > "$F/cmd.$$"
    if [ -f "$F/drop" ]; then   # queda: o comando termina na VM, mas o colab mostra o erro e fica PRESO, como o de verdade
      rm -f "$F/drop"; mkdir -p "$F/vm/.colab-runs"; r="$F/vm/.colab-runs/$(cat "$F/rid.$$")"
      bash "$F/cmd.$$" > "$r.log" 2>&1 < /dev/null; echo $? > "$r.rc"; head -1 "$r.log"
      echo "Traceback (most recent call last)"; echo "RuntimeError: Connection was lost."; exec sleep 600
    fi
    bash "$F/cmd.$$" < /dev/null 2>&1; rc=$?; rm -f "$F/cmd.$$"; printf '\n__EXIT__=%s\n' "$rc" ;;
esac
`;

export function sandbox() {
  const home = mkdtempSync(join(tmpdir(), 'colab-control-')), fake = join(home, 'fake'), exe = join(fake, 'colab');
  mkdirSync(fake); writeFileSync(exe, FAKE_COLAB); chmodSync(exe, 0o755);
  // o servidor (processo nativo) não executa um script bash direto no Windows
  if (WIN) writeFileSync(exe + '.cmd', `@"${BASH.replace(/\//g, '\\')}" "${posix(exe)}" %*\r\n`);
  const env: Record<string, string> = { ...process.env as any, HOME: posix(home), USERPROFILE: home, COLAB_EXE: posix(exe), COLAB_MONITOR: '0', COLAB_MONITOR_OPEN: '0', COLAB_SH_MAX_FAILS: '1' };
  for (const k of ['COLAB_LABEL', 'COLAB_OP_ID', 'COLAB_OWNER', 'COLAB_PUSH_EXCLUDES', 'COLAB_PUSH_KEEP_BUILD', 'OUTDIR', 'PUSH', 'STOP_WHEN_DONE']) delete env[k];
  const path = (...p: string[]) => join(home, ...p);
  return {
    home, env, path, nativeColab: WIN ? exe + '.cmd' : exe, posix,
    write(rel: string, text: string) { const f = path(rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); return posix(f); },
    read: (rel: string) => readFileSync(path(rel), 'utf8'),
    has: (rel: string) => existsSync(path(rel)),
    calls: () => existsSync(join(fake, 'calls')) ? readFileSync(join(fake, 'calls'), 'utf8').trim().split('\n') : [],
    alive: (...names: string[]) => writeFileSync(join(fake, 'alive'), names.map((n) => n + '\n').join('')),
    aliveNow: () => readFileSync(join(fake, 'alive'), 'utf8').trim().split('\n').filter(Boolean),
    /** roda um script da skill */
    run(script: string, args: string[], extra: Record<string, string> = {}, timeout = 90_000) {
      const r = Bun.spawnSync([BASH, posix(join(SCRIPTS, script)), ...args], { cwd: home, env: { ...env, ...extra }, stdin: 'ignore', timeout });
      return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
    },
    bash(code: string) {
      const r = Bun.spawnSync([BASH, '-c', code], { cwd: home, env, stdin: 'ignore', timeout: 90_000 });
      return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
    },
    cleanup() { rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); },
  };
}
export type Sandbox = ReturnType<typeof sandbox>;
