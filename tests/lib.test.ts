import { afterAll, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanConfig, copyTree, DEFAULTS, download, localHost, looksFailed, parseConfig, utf8End, validGroup, validSession } from '../skill/server/lib';

test('config inválida cai no valor anterior', () => {
  for (const v of ['abc', null, '', '   ', NaN, {}, [], true]) expect(cleanConfig({ idleMin: v }).idleMin).toBe(20);
  expect(cleanConfig({ idleMin: '30', autoStop: false })).toEqual({ idleMin: 30, rateAlert: 10, autoStop: false });
  for (const t of [null, '{"idleMin":null}']) expect(parseConfig(t)).toEqual(DEFAULTS);
  for (const t of ['', '{', 'null', '[]', '{"autoStop":"false"}']) expect(parseConfig(t)).toEqual({ ...DEFAULTS, autoStop: false });
});
test('nomes que viram caminho', () => {
  for (const n of ['..', '../x', 'a/b', 'a\\b', '', '-x', 'a..b']) { expect(validSession(n)).toBe(false); expect(validGroup(n)).toBe(false); }
  expect(validSession('Vm_1.a-b')).toBe(true); expect(validGroup('ci-2')).toBe(true);
});
test('Host local', () => {
  for (const h of ['127.0.0.1:8098', 'localhost:5173', 'localhost', '[::1]:8098']) expect(localHost(h)).toBe(true);
  for (const h of [null, '', 'x.com', '127.0.0.1.x.com', 'localhost.x.com:8098']) expect(localHost(h)).toBe(false);
});
test('utf8End nunca parte um caractere', () => {
  const b = Buffer.from('aç€😀');
  for (let i = 0; i <= b.length; i++) expect(b.subarray(0, utf8End(b.subarray(0, i))).toString()).not.toContain('�');
  expect(utf8End(b)).toBe(b.length); expect(utf8End(Buffer.from([0x80, 0x80, 0x80, 0x80]))).toBe(4);
});
test('looksFailed ignora o nome da máquina', () => {
  expect(looksFailed("Stopping 'job-503'", 'job-503')).toBe(false); expect(looksFailed('HTTP 503 job-503', 'job-503')).toBe(true);
});
describe('download', () => {
  const dir = mkdtempSync(join(tmpdir(), 'colab-dl-')), f = join(dir, 'x'), data = Buffer.alloc(3_000_000, 'abc');
  const srv = Bun.serve({ port: 0, idleTimeout: 0, fetch(req) {
    const p = new URL(req.url).pathname;
    if (p === '/ok') return new Response(data);
    if (p === '/calado') return new Promise<Response>(() => {});
    if (p === '/para') return new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); } }));
    if (p === '/lento') return new Response(new ReadableStream({ async start(c) { for (let i = 0; i < 6; i++) { c.enqueue(new Uint8Array(10)); await Bun.sleep(150); } c.close(); } }));
    return new Response('x', { status: 404 });
  } });
  const url = (p: string) => `http://127.0.0.1:${srv.port}${p}`;
  afterAll(() => { srv.stop(true); rmSync(dir, { recursive: true, force: true }); });
  test('grava o arquivo e confere o hash', async () => {
    await download(url('/ok'), f, { sha256: createHash('sha256').update(data).digest('hex') });
    expect(readFileSync(f).equals(data)).toBe(true);
  });
  test('hash diferente: erro e nenhum arquivo', async () => { await expect(download(url('/ok'), f, { sha256: '0'.repeat(64) })).rejects.toThrow('sha256'); expect(existsSync(f)).toBe(false); });
  test('404: erro e nenhum arquivo', async () => { await expect(download(url('/nada'), f)).rejects.toThrow('404'); expect(existsSync(f)).toBe(false); });
  test.each(['/calado', '/para'])('conexão parada (%s) desiste em vez de travar', async (p) => {
    await expect(download(url(p), f, { idleMs: 400 })).rejects.toThrow('parado'); expect(existsSync(f)).toBe(false);
  });
  test('download lento, mas andando, termina', async () => { await download(url('/lento'), f, { idleMs: 600 }); expect(readFileSync(f).length).toBe(60); });
});

test('atualização copia a skill mesmo quando a pasta é uma junction/link', () => {
  const d = mkdtempSync(join(tmpdir(), 'colab-link-'));
  try {
    for (const n of ['pacote', 'real']) mkdirSync(join(d, n));
    writeFileSync(join(d, 'pacote', 'SKILL.md'), 'novo');
    symlinkSync(join(d, 'real'), join(d, 'skill'), 'junction');   // fora do Windows vira link de pasta comum
    copyTree(join(d, 'pacote'), join(d, 'skill'));
    expect(readFileSync(join(d, 'real', 'SKILL.md'), 'utf8')).toBe('novo');
    copyTree(join(d, 'pacote'), join(d, 'ainda-nao-existe'));
    expect(existsSync(join(d, 'ainda-nao-existe', 'SKILL.md'))).toBe(true);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
