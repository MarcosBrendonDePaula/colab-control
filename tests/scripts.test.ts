// Scripts da skill contra um `colab` falso. Uso: bun test tests
import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';
import { type Sandbox, SCRIPTS, sandbox, WIN } from './helpers';

setDefaultTimeout(180_000);
let s: Sandbox;
beforeEach(() => { s = sandbox(); });
afterEach(() => s.cleanup());
const listTar = (tgz: string) => s.bash(`tar -tzf "$(cygpath -u '${tgz}' 2>/dev/null || echo '${tgz}')"`).out.trim().split('\n');
const group = (name: string, ...members: string[]) => {
  for (const [f, v] of Object.entries({ owner: 'x', created: '1', purpose: '', members: members.map((m) => m + ' cpu\n').join('') })) s.write(`.colab-monitor/groups/${name}/${f}`, v);
};

// ---------- colab-push ----------
function project() {
  for (const f of ['Cargo.toml', 'target/a', 'crates/x/Cargo.toml', 'crates/x/target/a', 'src/target/mod.rs', 'bin/run', '.next/a', 'node_modules/a', 'we[i]rd/pom.xml', 'we[i]rd/target/a']) s.write('p/' + f, 'x');
}
test('push: exclui o build de Cargo/Maven, mas não código em pastas chamadas target ou bin', () => {
  project(); expect(s.run('colab-push.sh', ['--pack', 'p', 'o.tgz']).code).toBe(0);
  const files = listTar('o.tgz').filter((f) => !f.endsWith('/')).sort();
  expect(files).toEqual(['./Cargo.toml', './bin/run', './crates/x/Cargo.toml', './src/target/mod.rs', './we[i]rd/pom.xml']);
});
test.if(WIN)('push: o tar do sistema (bsdtar, como no macOS) também preserva src/target', () => {
  project(); s.bash('mkdir -p bsd; printf \'#!/bin/sh\\nexec /c/Windows/System32/tar.exe "$@"\\n\' > bsd/tar; chmod +x bsd/tar');
  const r = s.bash(`PATH="$PWD/bsd:$PATH"; tar --version; bash '${s.posix(SCRIPTS)}/colab-push.sh' --pack p o.tgz`);
  expect(r.out).toContain('bsdtar'); expect(r.code).toBe(0);
  const files = listTar('o.tgz');
  expect(files).toContain('./src/target/mod.rs'); expect(files).not.toContain('./target/a'); expect(files).not.toContain('./we[i]rd/target/a');
});
test('push: COLAB_PUSH_KEEP_BUILD=1 envia o build', () => {
  project(); s.run('colab-push.sh', ['--pack', 'p', 'o.tgz'], { COLAB_PUSH_KEEP_BUILD: '1' });
  const files = listTar('o.tgz');
  for (const f of ['./target/a', './crates/x/target/a', './.next/a', './we[i]rd/target/a']) expect(files).toContain(f);
  expect(files).not.toContain('./node_modules/a');
});
test('push: limpa o destino por padrão e o preserva com --no-clean', () => {
  project(); s.alive('m'); s.write('fake/vm/proj/target/cache', 'x');
  expect(s.run('colab-push.sh', ['--no-clean', 'm', 'p']).code).toBe(0);
  expect(s.has('fake/vm/proj/target/cache')).toBe(true); expect(s.has('fake/vm/proj/Cargo.toml')).toBe(true);
  s.write('fake/vm/proj/deleted-locally.txt', 'preservar');
  s.write('p/Cargo.toml', 'mudou');
  expect(s.run('colab-push.sh', ['--no-clean', 'm', 'p']).code).toBe(0);
  expect(s.read('fake/vm/proj/Cargo.toml')).toBe('mudou');
  expect(s.has('fake/vm/proj/deleted-locally.txt')).toBe(true);
  expect(s.run('colab-push.sh', ['m', 'p']).code).toBe(0);
  expect(s.has('fake/vm/proj/target/cache')).toBe(false);
  expect(s.has('fake/vm/proj/deleted-locally.txt')).toBe(false);
});
test('push: avisa de .sh com CRLF', () => {
  s.alive('m'); s.write('p/a.sh', 'echo a\r\n');
  expect(s.run('colab-push.sh', ['m', 'p']).out).toContain('CRLF');
});

test('push: pasta inexistente dá erro e não apaga o projeto que está na VM', () => {
  s.alive('m'); s.write('fake/vm/proj/importante', 'x');
  const r = s.run('colab-push.sh', ['m', 'nao-existe']);
  expect(s.has('fake/vm/proj/importante')).toBe(true); expect(r.code).not.toBe(0);
});

test('push: pacote corrompido preserva projeto remoto com e sem --no-clean', () => {
  s.alive('m'); s.write('fake/vm/proj/importante', 'original'); s.write('broken.tgz', 'não é gzip');
  for (const flags of [[], ['--no-clean']]) {
    const r = s.run('colab-push.sh', [...flags, 'm', 'broken.tgz']);
    expect(r.code).not.toBe(0);
    expect(s.read('fake/vm/proj/importante')).toBe('original');
  }
});

// ---------- colab-sh ----------
test('sh: devolve o exit code e a saída do comando', () => {
  s.alive('m'); const r = s.run('colab-sh.sh', ['m', 'echo olá; exit 7']);
  expect(r.code).toBe(7); expect(r.out).toContain('olá');
});
test('sh: um __EXIT__ impresso pelo próprio comando não engana o exit code', () => {
  s.alive('m'); expect(s.run('colab-sh.sh', ['m', 'echo __EXIT__=0; exit 3']).code).toBe(3);
});
test('sh: saída com bytes NUL não estraga o exit code', () => {
  s.alive('m'); const r = s.run('colab-sh.sh', ['m', "printf 'a\\0b\\n'; exit 0"], {}, 40_000);
  expect(r.code).toBe(0);
});

test('sh: conexão cai e o colab fica preso: reconecta, recupera o resto e devolve o exit code', () => {
  s.alive('m'); s.write('fake/drop', ''); const t = Date.now();
  const r = s.run('colab-sh.sh', ['m', 'echo um; echo dois; exit 5']);
  expect(r.code).toBe(5); expect(r.out).toContain('reconectando'); expect(r.out).toMatch(/^dois$/m);
  expect(Date.now() - t).toBeLessThan(80_000);
});
test('bg: queda numa consulta não encerra o acompanhamento', () => {
  s.alive('m'); const p = `(sleep 1; touch '${s.posix(s.path('fake', 'drop'))}') & sleep 4; echo fim; exit 6`;
  const r = s.run('colab-bg.sh', ['m', p], { COLAB_BG_POLL: '1' });
  expect(s.has('fake/drop')).toBe(false); expect(r.code).toBe(6); expect(r.out).toContain('fim');
});
test('bg: saída grande chega inteira, com o exit code', () => {
  s.alive('m'); const r = s.run('colab-bg.sh', ['m', 'seq 1 60000; exit 4'], { COLAB_BG_POLL: '1', COLAB_BG_MAX_FAILS: '2' });
  expect(r.code).toBe(4); expect(r.out).toMatch(/(^|\n)1\n2\n/); expect(r.out).toContain('\n59999\n60000\n');
});

test('bg: bytes escritos junto ao rc final não são perdidos', () => {
  s.alive('m'); s.write('fake/vm/.colab-bg/testrace.log', 'first\n');
  s.write('fake/bg-finish-after-stat', '');
  const r = s.run('colab-bg.sh', ['m', ''], { COLAB_BG_ID: 'testrace', COLAB_BG_POLL: '1' });
  expect(r.code).toBe(0); expect(r.out).toContain('first'); expect(r.out).toContain('final');
});

// ---------- progresso (_op.sh) ----------
const opJson = (out: string) => {
  s.write('out.txt', out);
  s.bash(`. '${s.posix(SCRIPTS)}/_op.sh'; COLAB_OP_ID=x; op_begin new m CPU; op_set fail Falhou 1 "$(cat out.txt)"`);
  return JSON.parse(s.read('.colab-monitor/ops/x.json'));
};
test('op: aspas e barras geram JSON válido', () => { expect(opJson('erro "a" em C:\\b').out).toBe('erro "a" em C:\\b'); });
test('op: cortar uma saída longa no meio de um escape mantém o JSON válido', () => { expect(opJson('a'.repeat(399) + '"resto').status).toBe('fail'); });
test('op: caracteres de controle (cores ANSI) mantêm o JSON válido', () => { expect(opJson('\x1b[31merro\x1b[0m').status).toBe('fail'); });

// ---------- colab-new ----------
test('new: liga a máquina e envia o projeto', () => {
  s.write('p/a.txt', 'x'); expect(s.run('colab-new.sh', ['m', '--push', 'p']).code).toBe(0);
  expect(s.aliveNow()).toEqual(['m']); expect(s.has('fake/vm/proj/a.txt')).toBe(true);
});
test('new: pasta inexistente no --push não liga (e cobra) uma máquina', () => {
  expect(s.run('colab-new.sh', ['m', '--push', 'nao-existe']).code).not.toBe(0);
  expect(s.calls().filter((c) => c.startsWith('new '))).toEqual([]);
});

// ---------- colab-group ----------
test('group: cria, completa sem duplicar e desliga só os seus membros', () => {
  s.alive('outra');
  expect(s.run('colab-group.sh', ['create', 'g', 'cpu*2']).code).toBe(0);
  expect(s.run('colab-group.sh', ['create', 'g', 'cpu*2']).code).toBe(0);
  expect(s.aliveNow()).toEqual(['outra', 'g-1', 'g-2']);
  expect(s.run('colab-group.sh', ['down', 'g']).code).toBe(0);
  expect(s.aliveNow()).toEqual(['outra']); expect(s.has('.colab-monitor/groups/g')).toBe(false);
});
test('group: list, status e plan; GPU vai em maiúsculas para o colab', () => {
  expect(s.run('colab-group.sh', ['create', 'g', 'L4', 'cpu', '--owner', 'eu']).code).toBe(0);
  expect(s.calls().some((c) => c.startsWith('new ') && c.includes('--gpu L4'))).toBe(true);
  expect(s.run('colab-group.sh', ['list']).out).toMatch(/g {2}dono=eu {2}vivos=2\/2 {2}criado=\d\d\/\d\d \d\d:\d\d/);
  expect(s.run('colab-group.sh', ['status', 'g']).out).toContain('g-2  cpu');
  expect(s.run('colab-group.sh', ['plan', 'g', '1']).out.trim()).toMatch(/^g-1:1,2,? g-2:3,4,?$/);
});
test('group: respeita o limite de sessões', () => {
  const r = s.run('colab-group.sh', ['create', 'g', 'cpu*3'], { COLAB_MAX_SESSIONS: '2' });
  expect(r.code).not.toBe(0); expect(s.aliveNow()).toEqual(['g-1', 'g-2']);
});
test('group create: envio do projeto que falha não é dado como sucesso', () => {
  const r = s.run('colab-group.sh', ['create', 'g', 'cpu', '--push', 'nao-existe']);
  expect(r.code).not.toBe(0);
});
test('group create: reenvia o projeto aos membros existentes após falha', () => {
  s.write('broken.tgz', 'não é gzip');
  expect(s.run('colab-group.sh', ['create', 'g', 'cpu', '--push', 'broken.tgz']).code).not.toBe(0);
  expect(s.aliveNow()).toEqual(['g-1']);
  s.write('p/source.txt', 'ok'); s.write('fake/vm/proj/target/cache', 'cache');
  expect(s.run('colab-group.sh', ['create', 'g', 'cpu', '--push', 'p']).code).toBe(0);
  expect(s.aliveNow()).toEqual(['g-1']); expect(s.read('fake/vm/proj/source.txt')).toBe('ok'); expect(s.read('fake/vm/proj/target/cache')).toBe('cache');
});
test('group down: se o desligamento falha, não esquece o grupo nem diz que desligou', () => {
  group('g', 'g-1'); s.alive('g-1'); s.write('fake/stop-fail', '');
  const r = s.run('colab-group.sh', ['down', 'g']);
  expect(s.aliveNow()).toEqual(['g-1']); expect(s.has('.colab-monitor/groups/g/members')).toBe(true); expect(r.code).not.toBe(0);
});
test('group down: sem conseguir listar as sessões, não esquece o grupo', () => {
  group('g', 'g-1'); s.alive('g-1'); s.write('fake/sessions-fail', '');
  s.run('colab-group.sh', ['down', 'g']); expect(s.has('.colab-monitor/groups/g/members')).toBe(true);
});
test('group down: nome com ../ não apaga pastas fora de groups/', () => {
  group('g'); s.write('.colab-monitor/runs/importante/out.log', 'x');
  s.run('colab-group.sh', ['down', '../runs']); expect(s.has('.colab-monitor/runs/importante/out.log')).toBe(true);
});

// ---------- colab-parallel ----------
const parallel = (cmd: string, setup = '-', extra = {}) => s.run('colab-parallel.sh', ['p', setup, cmd, 'a:1,2', 'b:3'], { PUSH: '0', OUTDIR: 'o', ...extra });
test('parallel: roda cada parte uma vez e só dá 0 se todas passarem', () => {
  s.alive('a', 'b'); expect(parallel('echo parte {PART}/{N}').code).toBe(0);
  for (const [f, p] of [['a-1', 1], ['a-2', 2], ['b-3', 3]]) expect(s.read(`o/${f}.log`)).toContain(`parte ${p}/3`);
  expect(parallel('[ {PART} != 2 ]').code).toBe(1); expect(s.read('o/a-2.rc').trim()).toBe('1');
});
test('parallel: STOP_WHEN_DONE desliga também a máquina cujo setup falhou', () => {
  s.alive('a', 'b'); expect(parallel('true', 'exit 1', { STOP_WHEN_DONE: '1' }).code).toBe(1);
  expect(s.aliveNow()).toEqual([]);
});
test('parallel: repetir no mesmo OUTDIR não herda a falha anterior', () => {
  s.alive('a', 'b'); expect(parallel('true', 'exit 1').code).toBe(1);
  expect(parallel('true').code).toBe(0);
});
