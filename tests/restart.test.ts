// O instalador precisa parar o painel que está no ar, senão o binário antigo continua rodando depois da instalação.
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';
import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, type Sandbox, sandbox, SCRIPTS, WIN } from './helpers';

setDefaultTimeout(90_000);
let s: Sandbox, procs: ReturnType<typeof Bun.spawn>[] = [];
beforeEach(() => { s = sandbox(); });
afterEach(async () => { for (const p of procs) { p.kill(); await p.exited; } procs = []; s.cleanup(); });
// processo de verdade no lugar do servidor/app: uma cópia do próprio Bun, parada esperando
function fake(...rel: string[]) {
  const exe = s.path(...rel) + (WIN ? '.exe' : '');
  mkdirSync(join(exe, '..'), { recursive: true }); copyFileSync(process.execPath, exe); chmodSync(exe, 0o755);
  const p = Bun.spawn([exe, '-e', 'setTimeout(() => {}, 60000)'], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
  procs.push(p); return p;
}
const died = (p: ReturnType<typeof Bun.spawn>) => Promise.race([p.exited.then(() => true), Bun.sleep(5000).then(() => false)]);
const alive = (p: ReturnType<typeof Bun.spawn>) => p.exitCode === null && p.signalCode === null;

test('colab-stop.sh: para o que roda de ~/.colab-control/bin, diz o que parou e não toca no resto', async () => {
  const srv = fake('.colab-control', 'bin', 'colab-control-server'), other = fake('outro', 'colab-control-server');
  await Bun.sleep(500);
  const r = s.bash(`bash '${s.posix(join(SCRIPTS, 'colab-stop.sh'))}'`);
  expect(r.out.trim()).toBe('colab-control-server');
  expect(await died(srv)).toBe(true); expect(alive(other)).toBe(true);
});
test('colab-stop.sh: sem nada rodando, não diz nada e não falha', () => {
  expect(s.bash(`bash '${s.posix(join(SCRIPTS, 'colab-stop.sh'))}'`)).toMatchObject({ code: 0, out: '' });
});
test.if(WIN)('install.ps1: Stop-ColabControl para o app e o servidor da pasta bin, e só eles', async () => {
  const srv = fake('.colab-control', 'bin', 'colab-control-server'), app = fake('.colab-control', 'bin', 'colab-control'), other = fake('outro', 'colab-control-server');
  await Bun.sleep(500);
  s.write('t.ps1', `\ufeff$ErrorActionPreference='Stop'
$ast=[Management.Automation.Language.Parser]::ParseFile('${join(REPO, 'install.ps1')}',[ref]$null,[ref]$null)
$ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst]},$false) | % { . ([scriptblock]::Create($_.Extent.Text)) }
(Stop-ColabControl '${s.path('.colab-control', 'bin')}') -join ','
`);
  const r = Bun.spawnSync(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', s.path('t.ps1')], { cwd: s.home, stdin: 'ignore' });
  expect(r.stdout.toString().trim()).toBe('colab-control,colab-control-server');
  expect(await died(srv)).toBe(true); expect(await died(app)).toBe(true); expect(alive(other)).toBe(true);
});
