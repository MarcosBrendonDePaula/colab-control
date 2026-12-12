// O vigia não pode encerrar o acompanhamento de um comando destacado (colab-bg.sh) que ainda dá sinal de vida.
// Sobe o servidor de verdade com HOME e `colab` falsos. Uso: bun test tests
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WIN = process.platform === 'win32', PORT = 18000 + Math.floor(Math.random() * 2000);
const home = mkdtempSync(join(tmpdir(), 'colab-control-')), runs = join(home, '.colab-monitor', 'runs');
const kids: { kill(): void; exited: Promise<number> }[] = [];
const pidOf: Record<string, number> = {};

/** run "rodando" há 10 min, sem saída desde então; beat = idade do último sinal do acompanhamento (s) */
function fakeRun(session: string, beat: number | null) {
  const child = Bun.spawn([process.execPath, '-e', 'setInterval(() => {}, 1000)'], { stdout: 'ignore', stderr: 'ignore' });
  kids.push(child); pidOf[session] = child.pid;
  const d = join(runs, `20260101-000000-${session}-1-1`), now = Date.now() / 1000;
  mkdirSync(d, { recursive: true });
  for (const [f, v] of Object.entries({ session, cmd: 'sleep 999', label: '', start: String(Math.floor(now - 600)), pid: String(child.pid), 'out.log': 'id\n' })) writeFileSync(join(d, f), v);
  utimesSync(join(d, 'out.log'), now - 600, now - 600);
  if (beat != null) { writeFileSync(join(d, 'beat'), ''); utimesSync(join(d, 'beat'), now - beat, now - beat); }
  return d;
}
let dead = '', alive = '', hung = '';
let state: any;

beforeAll(async () => {
  dead = fakeRun('semsinal', null); alive = fakeRun('vivo', 5); hung = fakeRun('travado', 400);
  const names = ['semsinal', 'vivo', 'travado'], fake = join(home, WIN ? 'colab.cmd' : 'colab');
  const sess = names.map((n) => `echo [${n}] x Hardware: CPU ${WIN ? '^|' : '"|"'} Shape: Standard`).join('\n');
  writeFileSync(fake, WIN
    ? `@echo off\r\nif "%1"=="sessions" goto s\r\nif "%1"=="status" echo Status: IDLE\r\nexit /b 0\r\n:s\r\n${sess.replace(/\n/g, '\r\n')}\r\n`
    : `#!/bin/sh\nif [ "$1" = sessions ]; then\n${sess.replace(/echo (\[\w+\])/g, "echo '$1'")}\nelif [ "$1" = status ]; then echo Status: IDLE; fi\n`);
  chmodSync(fake, 0o755);
  kids.push(Bun.spawn([process.execPath, join(import.meta.dir, '..', 'skill', 'server', 'server.ts'), String(PORT)],
    { env: { ...process.env, HOME: home, USERPROFILE: home, COLAB_EXE: fake }, stdout: 'ignore', stderr: 'ignore' }));
  for (let i = 0; i < 80; i++) {
    await Bun.sleep(500);
    try { state = await (await fetch(`http://127.0.0.1:${PORT}/api/state`, { headers: { 'x-colab-control': '1' } })).json(); } catch { continue; }
    if (Object.keys(state.idle).length === 3) break;
  }
}, 60_000);
afterAll(async () => { for (const k of kids) k.kill(); await Promise.all(kids.map((k) => k.exited)); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

test('acompanhamento vivo continua e a máquina conta como ocupada', () => {
  expect(existsSync(join(alive, 'rc'))).toBe(false);
  expect(state.idle.vivo).toMatchObject({ state: 'BUSY', stopIn: null });
});
test('sem sinal nenhum ainda é encerrado', () => { expect(readFileSync(join(dead, 'rc'), 'utf8')).toBe('255'); });
test('sinal velho (acompanhamento travado) é encerrado', () => { expect(readFileSync(join(hung, 'rc'), 'utf8')).toBe('255'); });
