// API do painel: sobe o servidor de verdade com HOME e `colab` falsos. Uso: bun test tests
import { afterAll, beforeAll, beforeEach, expect, setDefaultTimeout, test } from 'bun:test';
import { appendFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, type Sandbox, WIN, sandbox } from './helpers';

setDefaultTimeout(30_000);
const PORT = 20000 + Math.floor(Math.random() * 2000), URL_ = `http://127.0.0.1:${PORT}`;
let s: Sandbox, srv: ReturnType<typeof Bun.spawn>;
const post = (p: string, body: unknown, headers: Record<string, string> = { 'x-colab-control': '1' }) => fetch(`${URL_}/api/${p}`, { method: 'POST', headers, body: JSON.stringify(body) });
const state = async () => { const r = await fetch(`${URL_}/api/state`, { headers: { 'x-colab-control': '1' } }); expect(r.status).toBe(200); return await r.json() as any; };
const until = async <T>(f: () => T | Promise<T>, ms = 15_000) => { for (const t = Date.now(); Date.now() - t < ms; await Bun.sleep(200)) { const v = await f(); if (v) return v; } throw new Error('tempo esgotado'); };

beforeAll(async () => {
  s = sandbox(); s.alive('m1', 'job-503');
  srv = Bun.spawn([process.execPath, join(REPO, 'skill', 'server', 'server.ts'), String(PORT)], { env: { ...s.env, COLAB_EXE: s.nativeColab }, stdout: 'ignore', stderr: 'ignore' });
  await until(async () => { try { return (await state()).machines.length === 2; } catch { return false; } }, 25_000);
});
beforeEach(() => rmSync(s.path('.colab-monitor/config.json'), { force: true }));
afterAll(async () => { srv.kill(); await srv.exited; s.cleanup(); });

test('API recusa pedidos sem o header (outros sites)', async () => {
  expect((await fetch(`${URL_}/api/state`)).status).toBe(403);
  expect((await post('stop', { name: 'm1' }, {})).status).toBe(403);
  expect(s.aliveNow()).toContain('m1');
});
test('pedido com Host de outro site é recusado (DNS rebinding)', async () => {
  const r = await fetch(`${URL_}/api/state`, { headers: { 'x-colab-control': '1', host: 'malicioso.example' } });
  expect(r.status).toBe(403);
});
test('arquivos fora da interface não são servidos', async () => {
  for (const p of ['/..%2f..%2fSKILL.md', '/%2e%2e/SKILL.md', '/..%5cSKILL.md']) expect(await (await fetch(URL_ + p)).text()).not.toContain('name: colab');
});
test('config: limites mínimos', async () => {
  expect(await (await post('config', { idleMin: 1, rateAlert: -5 })).json()).toEqual({ idleMin: 5, rateAlert: 0, autoStop: true });
});
test('config: valor não numérico não zera o tempo de ociosidade (desligaria tudo na hora)', async () => {
  await post('config', { idleMin: 'abc' });
  expect((await state()).config.idleMin).toBeGreaterThanOrEqual(5);
});
test('config.json corrompido não derruba o painel', async () => {
  s.write('.colab-monitor/config.json', '{"idleMin": 2');
  expect((await state()).config).toEqual({ idleMin: 20, rateAlert: 10, autoStop: false });
});
test('exec: nome de sessão com ../ é recusado', async () => {
  expect((await post('exec', { session: '../../fora', cmd: 'true' })).status).toBe(400);
});
test('group/down: nome com ../ é recusado', async () => {
  s.write('.colab-monitor/keep/importante', 'x');
  const r = await post('group/down', { name: '../keep' });
  if (r.ok) await Bun.sleep(4000);   // deu tempo de agir
  expect(s.has('.colab-monitor/keep/importante')).toBe(true); expect(r.status).toBeGreaterThanOrEqual(400);
});
test('pasta atual do terminal vem do último comando de cada máquina', async () => {
  const run = (id: string, dir: string, rc?: string) => { const d = `.colab-monitor/runs/2026010${id}-m1-cwd`; s.write(`${d}/session`, 'm1'); s.write(`${d}/out.log`, 'x'.repeat(20_000) + `\n__CWD__=${dir}\n`); if (rc) s.write(`${d}/rc`, rc); };
  run('2-000000', '/content/a', '0'); expect((await state()).cwd.m1).toBe('/content/a');
  run('3-000000', '/content/b'); expect((await state()).cwd.m1).toBe('/content/b');
  run('3-000000', '/content/c', '0'); expect((await state()).cwd.m1).toBe('/content/c');
});
test('stream: acento dividido entre duas leituras chega inteiro', async () => {
  const d = '.colab-monitor/runs/20260101-000000-m1-utf8', e = Buffer.from('ação\n');
  s.write(`${d}/session`, 'm1'); s.write(`${d}/out.log`, ''); s.write(`${d}/start`, String(Math.floor(Date.now() / 1000)));
  const res = fetch(`${URL_}/api/stream?id=20260101-000000-m1-utf8`).then((r) => r.text());
  await Bun.sleep(500); appendFileSync(s.path(d, 'out.log'), e.subarray(0, 2));
  await Bun.sleep(1000); appendFileSync(s.path(d, 'out.log'), e.subarray(2));
  await Bun.sleep(500); s.write(`${d}/rc`, '0');
  const text = [...(await res).matchAll(/event: out\ndata: (.*)/g)].map((m) => JSON.parse(m[1]).text).join('');
  expect(text).toBe('ação\n');
});
test('falha ao listar sessões não faz as máquinas sumirem do painel', async () => {
  s.write('fake/sessions-fail', '');
  try {
    const n = s.calls().filter((c) => c === 'sessions').length;
    await until(async () => { await state(); return s.calls().filter((c) => c === 'sessions').length > n; }, 20_000);
    await Bun.sleep(2000); expect((await state()).machines.length).toBe(2);
  } finally { rmSync(s.path('fake/sessions-fail')); }
});
test('desligar máquina com "503" no nome não aparece como falha', async () => {
  await until(async () => (await state()).machines.length === 2, 20_000);
  expect((await post('stop', { name: 'job-503' })).status).toBe(200);
  const op = await until(async () => (await state()).ops.find((o: any) => o.target === 'job-503' && o.status !== 'running'));
  expect(s.aliveNow()).toEqual(['m1']); expect(op.status).toBe('ok');
});
test.skipIf(!WIN)('Windows: COLAB_EXE no formato do Git Bash (/c/...) lista as máquinas', async () => {
  const b = sandbox(); b.alive('m1');
  const exe = b.bash(`cygpath -u '${b.posix(b.nativeColab)}'`).out.trim();
  expect(exe.startsWith('/')).toBe(true);
  const port = PORT + 2500;
  const p = Bun.spawn([process.execPath, join(REPO, 'skill', 'server', 'server.ts'), String(port)], { env: { ...b.env, COLAB_EXE: exe }, stdout: 'ignore', stderr: 'ignore' });
  try {
    await until(async () => { try { return ((await (await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { 'x-colab-control': '1' } })).json()) as any).machines.length === 1; } catch { return false; } }, 25_000);
  } finally { p.kill(); await p.exited; b.cleanup(); }
});
