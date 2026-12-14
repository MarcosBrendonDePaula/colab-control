// Partes do install.ps1 no PowerShell 5.1 (só Windows). Não instala nada: usa as funções e as linhas do próprio instalador.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test';
import { join } from 'node:path';
import { REPO, type Sandbox, sandbox, WIN } from './helpers';

setDefaultTimeout(60_000);
let s: Sandbox;
beforeAll(() => { s = sandbox(); }); afterAll(() => s.cleanup());
const PRE = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $inst='${join(REPO, 'install.ps1')}'
$ast=[Management.Automation.Language.Parser]::ParseFile($inst,[ref]$null,[ref]$null)
$ast.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst]},$false) | % { . ([scriptblock]::Create($_.Extent.Text)) }
`;
function ps(code: string) {
  s.write('t.ps1', '\ufeff' + PRE + code);
  const r = Bun.spawnSync(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', s.path('t.ps1')], { cwd: s.home, stdin: 'ignore' });
  return { code: r.exitCode, out: r.stdout.toString().trim() + r.stderr.toString() };
}
test.if(WIN)('python falso da Microsoft Store é ignorado', () => {
  s.write('stub/python.cmd', '@echo Python was not found 1>&2\r\n@exit /b 9009\r\n');
  expect(ps(`$env:PATH='${s.path('stub')}'; "[$(Find-Python)]"`)).toEqual({ code: 0, out: '[]' });
});
test.if(WIN)('stderr de programa nativo não aborta; o código de saída é preservado', () => {
  s.write('stub/uv.cmd', '@echo baixando 1>&2\r\n@exit /b %1\r\n');
  const r = ps(`foreach($c in 0,3){ Invoke-Native { & '${s.path('stub', 'uv.cmd')}' $c } | Out-Null; "rc=$LASTEXITCODE" }`);
  expect(r.code).toBe(0); expect(r.out.split(/\r?\n/)).toEqual(['rc=0', 'rc=3']);
});
test.if(WIN)('o .vbs de início automático roda, com espaço e acento no caminho', async () => {
  s.write('João Silva/app.cmd', '@echo %1> "%~dp0ok"\r\n');
  const r = ps(`$appExe='${s.path('João Silva', 'app.cmd')}'; $srv='x'; $vbs='${s.path('t.vbs')}'
$l=(Get-Content $inst -Encoding UTF8) | ? { $_ -match '^\\s+(\\$target, \\$arg =|Set-Content -Encoding Unicode|Invoke-Native \\{ cscript)' }
if ($l.Count -ne 3) { throw 'linhas do .vbs mudaram no instalador: atualize o teste' }
. ([scriptblock]::Create($l -join "\`n")); "rc=$LASTEXITCODE"`);
  expect(r.out).toBe('rc=0');
  for (let i = 0; i < 25 && !s.has('João Silva/ok'); i++) await Bun.sleep(200);
  expect(s.read('João Silva/ok').trim()).toBe('--tray');
});
