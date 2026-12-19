// Funções do servidor sem estado nem efeito ao importar (testadas em tests/lib.test.ts).
import { createHash } from 'node:crypto';
import { cpSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Config = { idleMin: number; rateAlert: number; autoStop: boolean };
export const DEFAULTS: Config = { idleMin: 20, rateAlert: 10, autoStop: true };
const num = (v: unknown, min: number, def: number) => { const n = typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN; return Number.isFinite(n) ? Math.max(min, n) : def; };
/** Config sempre válida: um idleMin inválido viraria 0 e desligaria as máquinas ociosas na hora. */
export function cleanConfig(raw: any, base: Config = DEFAULTS): Config {
  const c = raw && typeof raw === 'object' ? raw : {};
  return { idleMin: num(c.idleMin, 5, base.idleMin), rateAlert: num(c.rateAlert, 0, base.rateAlert), autoStop: typeof c.autoStop === 'boolean' ? c.autoStop : base.autoStop };
}
export function parseConfig(text: string | null): Config {
  if (text === null) return { ...DEFAULTS }; // primeira execução, sem arquivo
  const safe = { ...DEFAULTS, autoStop: false };
  try {
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return safe;
    // Um campo de desligamento inválido não pode reativar o desligamento.
    return cleanConfig(raw, 'autoStop' in raw && typeof raw.autoStop !== 'boolean' ? safe : DEFAULTS);
  } catch { return safe; }
}

/** Nomes viram caminho em disco e argumento de comando. */
export const validSession = (n: string) => /^\w[\w.-]{0,79}$/.test(n) && !n.includes('..');
export const validGroup = (n: string) => /^[a-z0-9][a-z0-9-]{0,20}$/.test(n);

/** Só aceita pedidos endereçados a este computador: com DNS rebinding, um site malicioso chega aqui com o Host dele. */
export function localHost(host: string | null) {
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host ?? '');
}

/** Tamanho do trecho que termina num caractere UTF-8 inteiro (o resto vem na próxima leitura). */
export function utf8End(b: Uint8Array) {
  for (let i = 1; i <= Math.min(3, b.length); i++) {
    const c = b[b.length - i];
    if ((c & 0xc0) === 0x80) continue;                                   // continuação: segue procurando o início
    const need = c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : c >= 0xc0 ? 2 : 1;
    return need > i ? b.length - i : b.length;
  }
  return b.length;
}

/** O nome da máquina não conta: "job-503" ou "error-test" não são erros. */
export const looksFailed = (out: string, target: string) => /error|refused|rejected|failed|503/i.test(target ? out.split(target).join('') : out);

/** Baixa um arquivo. Sem dados por `idleMs` = desiste (senão uma conexão parada prende a atualização para sempre). Confere o sha256, se houver. */
export async function download(url: string, to: string, o: { sha256?: string; idleMs?: number } = {}) {
  const idleMs = o.idleMs ?? 60_000, ac = new AbortController();
  const stalled = new Error(`download parado há ${Math.round(idleMs / 1000)} s: ${url}`);
  let timer: Timer | undefined, reject!: (e: Error) => void;
  const stall = new Promise<never>((_, r) => { reject = r; }); stall.catch(() => {});
  const beat = () => { clearTimeout(timer); timer = setTimeout(() => { reject(stalled); ac.abort(); }, idleMs); };
  const file = createWriteStream(to), broken = new Promise<never>((_, no) => { file.on('error', no); }); broken.catch(() => {});
  const on = (ev: string) => Promise.race([new Promise<void>((ok) => { file.once(ev, () => ok()); }), broken, stall]);
  try {
    beat(); await on('open');
    const r = await Promise.race([fetch(url, { headers: { 'user-agent': 'colab-control' }, signal: ac.signal }), stall]);
    if (!r.ok || !r.body) throw new Error(`download falhou (${r.status}): ${url}`);
    const hash = createHash('sha256'), reader = r.body.getReader();
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), stall]); if (done) break;
      beat(); hash.update(value);
      if (!file.write(value)) await on('drain');
    }
    const closed = on('finish'); file.end(); await closed;
    const got = hash.digest('hex');
    if (o.sha256 && got !== o.sha256.toLowerCase()) throw new Error(`arquivo baixado não confere com o publicado (sha256): ${url}`);
  } catch (e) {
    ac.abort(); await new Promise<void>((ok) => { if (file.closed) return ok(); file.once('close', () => ok()); file.destroy(); });
    try { unlinkSync(to); } catch {}
    throw e;
  } finally { clearTimeout(timer); }
}

/** Copia uma pasta por cima de outra. O destino pode ser junction/link (o cpSync sozinho recusa copiar por cima do link). */
export function copyTree(src: string, dest: string) {
  cpSync(src, existsSync(dest) ? realpathSync(dest) : dest, { recursive: true, force: true });
}

// ---------- `colab` embutido: ~/.colab-control/colab-cli/<versão>/, com o arquivo `current` dizendo qual usar ----------
const cliRoot = (home: string) => join(home, '.colab-control', 'colab-cli');
const cliExe = process.platform === 'win32' ? 'colab.exe' : 'colab';
const rdTrim = (f: string) => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };

/** Caminho do `colab` embutido em uso, ou null. */
export function bundledColab(home: string): string | null {
  const v = rdTrim(join(cliRoot(home), 'current'));
  const exe = v ? join(cliRoot(home), v, cliExe) : '';
  return exe && existsSync(exe) ? exe : null;
}

/** COLAB_EXE do ambiente vale, menos quando aponta para um embutido: aí vale a versão atual (o servidor herda o env ao atualizar). */
export function pickColab(env: string | undefined, home: string): string | undefined {
  if (env && !env.replace(/\\/g, '/').includes('/.colab-control/colab-cli/')) return env;
  return bundledColab(home) ?? env;
}

/** Instala o pacote (.tar.gz) numa pasta própria da versão: nunca sobrescreve um `colab` que pode estar em uso. */
export function installCli(tgz: string, home: string) {
  const root = cliRoot(home); mkdirSync(root, { recursive: true });
  const tmp = mkdtempSync(join(root, '.novo-'));
  try {
    cpSync(tgz, join(tmp, 'cli.tgz'));
    mkdirSync(join(tmp, 'x'));
    // caminho relativo com cwd: o tar do Git trata "C:\\..." como host remoto
    const r = Bun.spawnSync(['tar', '-xzf', '../cli.tgz'], { cwd: join(tmp, 'x'), windowsHide: true });
    const v = rdTrim(join(tmp, 'x', 'VERSION'));
    if (r.exitCode !== 0 || !/^[\w.+-]+$/.test(v) || !existsSync(join(tmp, 'x', cliExe))) throw new Error('pacote do colab inválido');
    if (!existsSync(join(root, v, cliExe))) { rmSync(join(root, v), { recursive: true, force: true }); renameSync(join(tmp, 'x'), join(root, v)); }
    writeFileSync(join(root, 'current'), v + '\n');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
