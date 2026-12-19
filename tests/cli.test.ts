// `colab` embutido (~/.colab-control/colab-cli/<versão>): instalação e escolha por scripts, servidor e instaladores.
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { bundledColab, installCli, pickColab } from '../skill/server/lib';
import { REPO, type Sandbox, sandbox, SCRIPTS, WIN } from './helpers';

setDefaultTimeout(60_000);
let s: Sandbox;
beforeEach(() => { s = sandbox(); }); afterEach(() => s.cleanup());
const EXE = WIN ? 'colab.exe' : 'colab';
const DIR = '.colab-control/colab-cli';
/** pacote como o da release: executável e VERSION na raiz */
function pack(version: string) {
  s.write(`pkg-${version}/${EXE}`, '#!/bin/sh\necho falso\n'); chmodSync(s.path(`pkg-${version}`, EXE), 0o755);
  s.write(`pkg-${version}/VERSION`, version + '\n');
  expect(s.bash(`tar -czf cli-${version}.tgz -C pkg-${version} .`).code).toBe(0);
  return s.path(`cli-${version}.tgz`);
}
const resolve = () => s.bash(`unset COLAB_EXE; . '${s.posix(join(SCRIPTS, '_env.sh'))}'; echo "$COLAB_EXE"`).out.trim();

test('servidor: instala o pacote numa pasta por versão e passa a usá-lo', () => {
  expect(bundledColab(s.home)).toBeNull();
  installCli(pack('1.0'), s.home);
  expect(bundledColab(s.home)).toBe(join(s.home, DIR, '1.0', EXE));
  installCli(pack('1.1'), s.home);
  expect(bundledColab(s.home)).toBe(join(s.home, DIR, '1.1', EXE));
  expect(s.has(`${DIR}/1.0/${EXE}`)).toBe(true);   // a anterior pode estar em uso: fica
});
test('servidor: pacote sem VERSION é recusado e o atual continua valendo', () => {
  installCli(pack('1.0'), s.home);
  s.write('ruim/x', 'x'); s.bash('tar -czf ruim.tgz -C ruim .');
  expect(() => installCli(s.path('ruim.tgz'), s.home)).toThrow('pacote do colab inválido');
  expect(bundledColab(s.home)).toBe(join(s.home, DIR, '1.0', EXE));
});
test('servidor: COLAB_EXE apontando para um embutido antigo não prende a versão velha', () => {
  installCli(pack('1.0'), s.home); const old = bundledColab(s.home)!;
  installCli(pack('1.1'), s.home);
  expect(pickColab(old, s.home)).toBe(bundledColab(s.home)!);
  expect(pickColab('/opt/meu/colab', s.home)).toBe('/opt/meu/colab');
});
test('scripts: usam o embutido quando COLAB_EXE não foi definido', () => {
  installCli(pack('1.0'), s.home);
  expect(resolve()).toEndWith(`${DIR}/1.0/${EXE}`);
});
test('install.sh: o instalador do pacote deixa o embutido pronto para os scripts', () => {
  const tgz = s.posix(pack('2.0'));
  expect(s.bash(`bash '${s.posix(join(SCRIPTS, 'colab-cli-install.sh'))}' '${tgz}'`).code).toBe(0);
  expect(resolve()).toEndWith(`${DIR}/2.0/${EXE}`);
});
test.if(WIN)('install.ps1: instala o pacote no mesmo lugar', () => {
  const tgz = pack('3.0');
  s.write('t.ps1', `\ufeff$ErrorActionPreference='Stop'
$ast=[Management.Automation.Language.Parser]::ParseFile('${join(REPO, 'install.ps1')}',[ref]$null,[ref]$null)
$ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst]},$false) | % { . ([scriptblock]::Create($_.Extent.Text)) }
Install-ColabCli '${tgz}' '${s.home}'
`);
  const r = Bun.spawnSync(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', s.path('t.ps1')], { cwd: s.home, stdin: 'ignore' });
  expect(r.stderr.toString()).toBe(''); expect(r.exitCode).toBe(0);
  expect(bundledColab(s.home)).toBe(join(s.home, DIR, '3.0', EXE));
});
test('o comando `colab` de ~/.colab-control/bin chama sempre a versão atual', () => {
  const sh = s.posix(join(SCRIPTS, 'colab-cli-install.sh'));
  expect(s.bash(`bash '${sh}' '${s.posix(pack('1.0'))}'`).code).toBe(0);
  expect(s.bash('"$HOME/.colab-control/bin/colab" sessions').out.trim()).toBe('falso');
  s.write(`pkg-1.1/${EXE}`, '#!/bin/sh\necho "novo $*"\n'); s.write('pkg-1.1/VERSION', '1.1\n');
  s.bash(`chmod +x pkg-1.1/${EXE}; tar -czf cli-1.1.tgz -C pkg-1.1 .`);
  installCli(s.path('cli-1.1.tgz'), s.home);
  expect(s.bash('"$HOME/.colab-control/bin/colab" stop -s "a b"').out.trim()).toBe('novo stop -s a b');
});
test.if(WIN)('install.ps1: o `colab.cmd` funciona no PowerShell e no cmd', () => {
  s.bash(`mkdir -p real && cp "$(cygpath -u "$SYSTEMROOT")/System32/whoami.exe" real/colab.exe && echo 4.0 > real/VERSION && tar -czf real.tgz -C real .`);
  s.write('t.ps1', `\ufeff$ErrorActionPreference='Stop'
$ast=[Management.Automation.Language.Parser]::ParseFile('${join(REPO, 'install.ps1')}',[ref]$null,[ref]$null)
$ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst]},$false) | % { . ([scriptblock]::Create($_.Extent.Text)) }
Install-ColabCli '${s.path('real.tgz')}' '${s.home}'
& '${s.path('.colab-control', 'bin', 'colab.cmd')}'; "rc=$LASTEXITCODE"
`);
  const r = Bun.spawnSync(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', s.path('t.ps1')], { cwd: s.home, stdin: 'ignore' });
  expect(r.stdout.toString()).toContain('\\'); expect(r.stdout.toString()).toContain('rc=0');
});
test('build: usa a release mais recente do repositório do CLI (ignora rc e ordena por número)', () => {
  const tags = ['v0.8.1', 'v0.10.0', 'v0.9.2', 'v0.11.0rc1'].map((t) => `abc\trefs/tags/${t}`).join('\n');
  const code = 'import runpy,sys; print(runpy.run_path(sys.argv[1])["latest_tag"](sys.stdin.read()))';
  const r = Bun.spawnSync([Bun.which('python3') && !WIN ? 'python3' : 'python', '-c', code, join(REPO, 'scripts', 'build-colab-cli.py')], { stdin: Buffer.from(tags) });
  expect(r.stdout.toString().trim()).toBe('v0.10.0');
});
test('build: opções são achadas mesmo com a ajuda colorida (o GitHub Actions força cores)', () => {
  const help = '\x1b[1m-\x1b[0m\x1b[1m-gpu\x1b[0m  <str>   \x1b[1m-\x1b[0m\x1b[1m-session\x1b[0m';
  const code = 'import runpy,sys; print(runpy.run_path(sys.argv[1])["missing_options"](sys.stdin.read(), ["--gpu","--session","--tpu"]))';
  const r = Bun.spawnSync([Bun.which('python3') && !WIN ? 'python3' : 'python', '-c', code, join(REPO, 'scripts', 'build-colab-cli.py')], { stdin: Buffer.from(help) });
  expect(r.stdout.toString().trim()).toBe("['--tpu']");
});
test('build: o executável aceita `-m colab_cli.cli`, que o `colab ssh` usa para se chamar de novo', () => {
  const py = Bun.which('python3') && !WIN ? 'python3' : 'python';
  s.write('colab_cli/__init__.py', ''); s.write('colab_cli/cli.py', 'import sys\ndef main(): print(sys.argv[1:])\n');
  const gen = 'import runpy,sys; sys.stdout.write(runpy.run_path(sys.argv[1])["ENTRY"])';
  s.write('colab_main.py', Bun.spawnSync([py, '-c', gen, join(REPO, 'scripts', 'build-colab-cli.py')]).stdout.toString());
  const argv = (...a: string[]) => Bun.spawnSync([py, 'colab_main.py', ...a], { cwd: s.home }).stdout.toString().trim();
  expect(argv('-m', 'colab_cli.cli', '--auth', 'adc', 'ssh', '--proxy-mode')).toBe("['--auth', 'adc', 'ssh', '--proxy-mode']");
  expect(argv('exec', '-s', 'x')).toBe("['exec', '-s', 'x']");
});
test('build: mudar o empacotamento muda a versão do pacote, senão o instalador pula o conserto', () => {
  const py = Bun.which('python3') && !WIN ? 'python3' : 'python';
  const code = 'import runpy,sys; v=runpy.run_path(sys.argv[1])["package_version"]; print(v("0.8.1", b"a")); print(v("0.8.1", b"b")); print(v("0.8.1", b"a"))';
  const [a, b, again] = Bun.spawnSync([py, '-c', code, join(REPO, 'scripts', 'build-colab-cli.py')]).stdout.toString().trim().split(/\r?\n/);
  expect(a).toMatch(/^0\.8\.1\+[0-9a-f]{8}$/); expect(a).not.toBe(b); expect(a).toBe(again!);
});
