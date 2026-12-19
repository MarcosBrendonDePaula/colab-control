// Colab Control — painel de gerenciamento das máquinas do Colab: ligar/desligar, terminal em tempo real, histórico.
// Uso: bun colab-monitor.ts [porta=8098]   (normalmente iniciado por colab-ensure-monitor.sh)
// STATELESS: tudo vem do disco (~/.colab-monitor) e do `colab`; reiniciar o painel não perde nada.
// Segurança: escuta só em 127.0.0.1 e toda ação exige o header X-Colab-Control (bloqueia pedidos vindos de outros sites).
import { readdirSync, readFileSync, existsSync, statSync, openSync, readSync, closeSync, mkdirSync, appendFileSync, writeFileSync, unlinkSync, renameSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { type Config, cleanConfig, copyTree, download, installCli, pickColab, localHost, looksFailed, parseConfig, utf8End, validGroup, validSession } from './lib.ts';
// no Windows, todo processo filho sem janela (o colab.exe e o bash são apps de console)
const spawnH = (cmd: string[], opts: any = {}) => Bun.spawn(cmd, { windowsHide: true, ...opts });
const spawnSyncH = (cmd: string[], opts: any = {}) => Bun.spawnSync(cmd, { windowsHide: true, ...opts });

const VERSION = '0.1.0'; // a pipeline de release troca pela versão da tag
const REPO = process.env.COLAB_CONTROL_REPO ?? 'MarcosBrendonDePaula/colab-control';
if (process.argv.includes('--version')) { console.log(VERSION); process.exit(0); }
if (process.argv.includes('--help')) { console.log('colab-control-server [porta=8098]  — painel stateless do Colab Control (estado em ~/.colab-monitor)'); process.exit(0); }
const port = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? process.env.COLAB_MONITOR_PORT ?? 8098);
const HERE = dirname(Bun.fileURLToPath(import.meta.url));
const ROOT = join(homedir(), '.colab-monitor'), RUNS = join(ROOT, 'runs'), OPS = join(ROOT, 'ops'), EVENTS = join(ROOT, 'events.log');
const USAGE = join(ROOT, 'usage.log'), ACTIVE = join(ROOT, 'active'), KEEP = join(ROOT, 'keep'), SEEN = join(ROOT, 'seen'), CONFIG = join(ROOT, 'config.json');
for (const d of [RUNS, OPS, KEEP, SEEN, ACTIVE]) mkdirSync(d, { recursive: true });
const config = (): Config => parseConfig(rd(CONFIG) ?? (existsSync(CONFIG) ? '' : null));
const WIN = process.platform === 'win32';
// Compilado (bun build --compile) o arquivo vive num FS virtual: scripts vêm da skill instalada, a UI vem embutida no binário.
const COMPILED = HERE.includes('$bunfs') || HERE.includes('~BUN');
const SKILL_DIR = process.env.COLAB_SKILL_DIR ?? (COMPILED ? join(homedir(), '.claude', 'skills', 'colab') : join(HERE, '..'));
const SCRIPTS = join(SKILL_DIR, 'scripts'), WEB = process.env.COLAB_WEB_DIR ?? join(SKILL_DIR, 'web');
// arquivos da UI embutidos no binário: Bun.embeddedFiles (nomes relativos a web/)
// interface embutida no binário (gerada por scripts/embed-web.ts); em desenvolvimento o arquivo não existe e usamos skill/web
const EMBED = new Map<string, Blob>();
try { const m = (await import('./web-embed.ts')).default as Record<string, [string, string]>;
  for (const [k, [type, b64]] of Object.entries(m)) EMBED.set(k, new Blob([Buffer.from(b64, 'base64')], { type })); } catch {}
// bash: no Windows precisa ser o do Git (o bash.exe do System32 é o WSL)
const BASH = process.env.COLAB_BASH ?? (WIN
  ? ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files (x86)/Git/bin/bash.exe', join(homedir(), 'AppData/Local/Programs/Git/bin/bash.exe')].find(existsSync) ?? 'bash'
  : 'bash');
// colab: mesma resolução dos scripts (_env.sh: COLAB_EXE → embutido → instalado) → caminho nativo
// no Windows o COLAB_EXE do ambiente pode vir no formato do Git Bash (/c/...), que o processo nativo não abre
const native = (p?: string) => WIN && p?.startsWith('/') ? spawnSyncH([BASH, '-c', 'cygpath -m "$1"', '_', p]).stdout.toString().trim() || p : p;
const COLAB = pickColab(native(process.env.COLAB_EXE), homedir()) ?? (() => {
  const w = Bun.which('colab'); if (w) return w;
  // pasta de scripts do Python (pip --user / global) e ~/.local/bin (uv/pipx), sem depender do bash
  for (const py of WIN ? ['python', 'py', 'python3'] : ['python3', 'python']) {
    if (!Bun.which(py)) continue;
    for (const scheme of [WIN ? "'nt_user'" : "'posix_user'", '']) {
      const r = spawnSyncH([py, '-c', `import sysconfig;print(sysconfig.get_path('scripts'${scheme ? ',' + scheme : ''}))`]);
      const d = r.stdout.toString().trim();
      for (const f of [join(d, 'colab.exe'), join(d, 'colab')]) if (d && existsSync(f)) return f;
    }
  }
  for (const f of [join(homedir(), '.local', 'bin', 'colab'), join(homedir(), '.local', 'bin', 'colab.exe')]) if (existsSync(f)) return f;
  const r = spawnSyncH([BASH, '-c', `. "${join(SCRIPTS, '_env.sh').replace(/\\/g, '/')}"; ${WIN ? 'cygpath -m "$COLAB_EXE"' : 'echo "$COLAB_EXE"'}`]);
  return r.stdout.toString().trim() || 'colab';
})();
const GROUPS = join(homedir(), '.colab-monitor', 'groups');
const ENV = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', COLAB_EXE: COLAB, COLAB_MONITOR: '0' };
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

const rd = (f: string) => { try { return readFileSync(f, 'utf8'); } catch { return null; } };
const event = (msg: string) => appendFileSync(EVENTS, `${Math.floor(Date.now() / 1000)} ${msg}\n`);
function chunk(f: string, from: number, max = 400_000) {
  try {
    const size = statSync(f).size; let start = from;
    if (start > size) start = 0;
    const cut = size - start > max; if (cut) start = size - max;
    const buf = Buffer.alloc(size - start); const fd = openSync(f, 'r'); readSync(fd, buf, 0, buf.length, start); closeSync(fd);
    const end = utf8End(buf);   // acento pela metade no fim: fica para a próxima leitura
    return { text: buf.toString('utf8', 0, end), next: start + end, cut };
  } catch { return { text: '', next: from, cut: false }; }
}

// ---------- estado do Colab (sessions/usage) ----------
type Machine = { name: string; hardware: string; shape: string; variant: string };
let machines: Machine[] = [], balance = '', rate = '', infoAt = 0, infoBusy = false;
async function colab(args: string[]) {
  const p = spawnH([COLAB, ...args], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', env: ENV });
  const out = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
  return { out: out.replace(ANSI, ''), code: await p.exited };
}
async function refreshInfo(force = false) {
  if (infoBusy || (!force && Date.now() - infoAt < 12_000)) return;
  infoBusy = true;
  try {
    const [s, u] = await Promise.all([colab(['sessions']), colab(['usage'])]);
    // falha ao listar (rede, login): mantém a última lista conhecida em vez de mostrar que não há máquinas
    if (s.code === 0) machines = [...s.out.matchAll(/^\[(\S+)\].*?Hardware:\s*([^|\n]+?)\s*\|\s*Shape:\s*([^|\n]+?)\s*(?:\|\s*Variant:\s*(\S+))?\s*$/gm)]
      .map((m) => ({ name: m[1], hardware: m[2], shape: m[3], variant: m[4] ?? '' }));
    balance = u.out.match(/balance:\s*([\d.,]+)/i)?.[1] ?? balance;
    rate = u.out.match(/rate:\s*([\d.,]+)/i)?.[1] ?? rate;
    if (balance) appendFileSync(USAGE, `${Date.now()} ${balance} ${rate || 0} ${machines.length}\n`);
  } finally { infoAt = Date.now(); infoBusy = false; }
}

// ---------- consumo (amostras em usage.log) e eventos (events.log) ----------
function usage() {
  const lines = (rd(USAGE) ?? '').trim().split('\n').filter(Boolean).slice(-3000).map((l) => { const [t, b, r, m] = l.split(' ').map(Number); return { t, b, r, m }; });
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const today = lines.filter((x) => x.t >= day.getTime());
  const since24 = lines.filter((x) => x.t >= Date.now() - 24 * 3600_000);
  // gasto = soma das quedas de saldo (compras aumentam o saldo e não contam)
  const spent = (arr: typeof lines) => arr.reduce((a, x, i) => (i && x.b < arr[i - 1].b ? a + arr[i - 1].b - x.b : a), 0);
  const step = Math.max(1, Math.floor(since24.length / 240));
  return { today: +spent(today).toFixed(2), points: since24.filter((_, i) => i % step === 0 || i === since24.length - 1).map((x) => [x.t, x.r, x.b]) };
}
function events(limit = 400) {
  return (rd(EVENTS) ?? '').trim().split('\n').filter((l) => /^\d+ /.test(l)).slice(-limit).map((l) => { const i = l.indexOf(' '); return { t: Number(l.slice(0, i)) * 1000, msg: l.slice(i + 1) }; });
}

// ---------- grupos (~/.colab-monitor/groups/<g>/{owner,created,purpose,members}) ----------
function groups() {
  if (!existsSync(GROUPS)) return [];
  return readdirSync(GROUPS).filter((g) => existsSync(join(GROUPS, g, 'members'))).map((g) => {
    const f = (n: string) => (rd(join(GROUPS, g, n)) ?? '').trim();
    const members = f('members').split('\n').filter(Boolean).map((l) => { const [name, spec] = l.split(' '); return { name, spec, alive: machines.some((m) => m.name === name) }; });
    return { name: g, owner: f('owner'), purpose: f('purpose'), created: Number(f('created')) * 1000, members };
  });
}

// fim (ou início, se ainda sem fim) do run mais recente da máquina, em ms
function lastRunEnd(session: string) {
  let t = 0;
  for (const id of readdirSync(RUNS)) {
    if (!id.includes(session) || (rd(join(RUNS, id, 'session')) ?? '') !== session) continue;
    const v = Number(rd(join(RUNS, id, 'end')) ?? rd(join(RUNS, id, 'start')) ?? 0) * 1000; if (v > t) t = v;
  }
  return t;
}

// ---------- atualização automática (GitHub Releases) ----------
// Stateless: baixa os binários novos ao lado dos atuais (.new), renomeia os em uso para .old (o Windows permite renomear exe em uso),
// troca, atualiza a skill e sobe o servidor novo; o antigo sai. Nada em memória se perde.
const BIN_DIR = join(homedir(), '.colab-control', 'bin');
const PLAT = WIN ? 'windows-x64' : process.platform === 'darwin' ? (process.arch === 'arm64' ? 'macos-arm64' : 'macos-x64') : 'linux-x64';
const EXT = WIN ? '.exe' : '';
type Upd = { current: string; latest: string | null; available: boolean; checkedAt: number; canSelfUpdate: boolean; notes?: string; url?: string;
  status: 'idle' | 'downloading' | 'restarting' | 'error'; error?: string };
const upd: Upd = { current: VERSION, latest: null, available: false, checkedAt: 0, canSelfUpdate: false, status: 'idle' };
let assets: Record<string, string> = {}, digests: Record<string, string> = {}, tag = '';
const newer = (a: string, b: string) => { const x = a.replace(/^v/, '').split('.').map(Number), y = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function checkUpdate(force = false) {
  if (!force && Date.now() - upd.checkedAt < 6 * 3600_000) return;
  upd.checkedAt = Date.now();
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { 'user-agent': 'colab-control', accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return;
    const j: any = await r.json(); tag = j.tag_name;
    assets = Object.fromEntries((j.assets ?? []).map((a: any) => [a.name, a.browser_download_url]));
    digests = Object.fromEntries((j.assets ?? []).filter((a: any) => /^sha256:[0-9a-f]{64}$/i.test(a.digest ?? '')).map((a: any) => [a.name, a.digest.slice(7)]));
    upd.latest = String(tag).replace(/^v/, ''); upd.available = newer(upd.latest, VERSION); upd.url = j.html_url;
    // primeira linha útil das notas, sem markdown (o "Full Changelog" automático do GitHub não serve de resumo)
    upd.notes = String(j.body ?? '').split('\n').map((l: string) => l.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>]+/g, '').trim())
      .find((l: string) => l && !/^full changelog/i.test(l))?.slice(0, 200);
    upd.canSelfUpdate = COMPILED && !!assets[`colab-control-server-${PLAT}${EXT}`];
  } catch { /* sem rede: tenta de novo depois */ }
}
function swap(target: string, fresh: string) {
  const old = target + '.old'; try { unlinkSync(old); } catch {}
  if (existsSync(target)) renameSync(target, old);
  renameSync(fresh, target);
}
async function selfUpdate() {
  if (upd.status === 'downloading' || upd.status === 'restarting') return;
  upd.status = 'downloading'; upd.error = undefined; event(`update ${VERSION} -> ${upd.latest}`);
  try {
    mkdirSync(BIN_DIR, { recursive: true });
    const srvName = `colab-control-server${EXT}`, srvAsset = `colab-control-server-${PLAT}${EXT}`, appAsset = `colab-control-${PLAT}${EXT}`;
    const plan: [string, string][] = [[srvAsset, join(BIN_DIR, srvName)]];
    if (dirname(process.execPath) !== BIN_DIR) plan.push([srvAsset, process.execPath]);   // sidecar ao lado do app de desktop
    const appExe = join(BIN_DIR, `colab-control${EXT}`);
    if (existsSync(appExe) && assets[appAsset]) plan.push([appAsset, appExe]);
    for (const [asset, target] of plan) { await download(assets[asset], target + '.new', { sha256: digests[asset] }); if (!WIN) spawnSyncH(['chmod', '+x', target + '.new']); }
    // skill (scripts, SKILL.md, server) a partir do código-fonte da tag
    const tmp = join(ROOT, 'update-tmp'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
    await download(`https://github.com/${REPO}/archive/refs/tags/${tag}.tar.gz`, join(tmp, 'src.tgz'));
    // caminho RELATIVO com cwd: o tar do Git trata "C:\\..." como host remoto; o do Windows aceita os dois
    const tx = spawnSyncH(['tar', '-xzf', 'src.tgz'], { cwd: tmp });
    if (tx.exitCode !== 0) throw new Error('tar falhou ao extrair a skill: ' + tx.stderr.toString().trim().slice(0, 200));
    const srcRoot = readdirSync(tmp).map((n) => join(tmp, n)).find((d) => existsSync(join(d, 'skill', 'SKILL.md')));
    if (!srcRoot) throw new Error('pacote da skill inválido');
    copyTree(join(srcRoot, 'skill'), SKILL_DIR);
    // `colab` embutido da mesma release (não precisa de Python); release sem o pacote mantém o atual
    const cliAsset = `colab-cli-${PLAT}.tar.gz`;
    if (assets[cliAsset]) { await download(assets[cliAsset], join(tmp, cliAsset), { sha256: digests[cliAsset] }); installCli(join(tmp, cliAsset), homedir()); }
    rmSync(tmp, { recursive: true, force: true });
    for (const [, target] of plan) swap(target, target + '.new');
    upd.status = 'restarting'; event(`update ok -> ${upd.latest}, reiniciando`);
    // sobe o servidor novo FORA da árvore deste processo (no Windows um filho pode morrer junto com o pai).
    // Rede de segurança: o app da bandeja e o systemd/launchd também sobem de novo se ele não voltar.
    const exe = join(BIN_DIR, srvName);
    const next = WIN
      ? spawnH(['cmd', '/c', 'start', '""', '/b', exe, String(port), '--wait-port'], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', env: process.env, windowsHide: true } as any)
      : spawnH(['sh', '-c', `nohup "${exe}" ${port} --wait-port >/dev/null 2>&1 &`], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', env: process.env });
    next.unref(); setTimeout(() => process.exit(75), 1500);   // 75 ≠ 0: supervisores (systemd/launchd) reiniciam
  } catch (e: any) {
    upd.status = 'error'; upd.error = String(e?.message ?? e); event(`update erro: ${upd.error}`);
    // nada foi trocado: apaga os downloads parciais (.new)
    for (const f of readdirSync(BIN_DIR)) if (f.endsWith('.new')) { try { unlinkSync(join(BIN_DIR, f)); } catch {} }
    try { unlinkSync(process.execPath + '.new'); } catch {}
  }
}
setTimeout(() => { checkUpdate().catch(() => {}); }, 5000); setInterval(() => { checkUpdate().catch(() => {}); }, 3600_000);
for (const f of [join(BIN_DIR, `colab-control-server${EXT}.old`), join(BIN_DIR, `colab-control${EXT}.old`), process.execPath + '.old',
  // sobras de uma atualização interrompida
  join(BIN_DIR, `colab-control-server${EXT}.new`), join(BIN_DIR, `colab-control${EXT}.new`), process.execPath + '.new']) { try { unlinkSync(f); } catch {} }

// ---------- ociosidade: `colab status` diz IDLE/BUSY e a última execução (vale até para comandos fora da skill) ----------
type Idle = { state: string; last: number | null; idleSecs: number; keep: boolean; stopIn: number | null };
let idle: Record<string, Idle> = {}, idleAt = 0, idleBusy = false;
async function refreshIdle() {
  if (idleBusy || Date.now() - idleAt < 45_000) return;
  idleBusy = true;
  try {
    const cfg = config(), now = Date.now(), next: Record<string, Idle> = {};
    const runningSessions = new Set(runs().filter((r) => r.status === 'running').map((r) => r.session));
    for (const m of machines) {
      const seenF = join(SEEN, m.name); if (!existsSync(seenF)) writeFileSync(seenF, String(now));
      const seen = Number(rd(seenF)), out = (await colab(['status', '-s', m.name])).out;
      const state = out.match(/Status:\s*(\w+)/)?.[1] ?? '?';
      const lm = out.match(/Last Execution:.*?(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)/);
      const last = lm ? new Date(lm[1].replace(' ', 'T')).getTime() : null;
      // vigia: comando "rodando" aqui, mas a VM está IDLE e não chega saída há 2 min → preso (ex.: conexão perdida). Encerra e marca 255.
      // Comando destacado (colab-bg.sh, reconexão do colab-sh.sh) também deixa a VM IDLE: ali o acompanhamento renova `beat` a cada consulta.
      if (state === 'IDLE') for (const r of runs().filter((x) => x.session === m.name && x.status === 'running')) {
        const d = join(RUNS, r.id), st = Number(rd(join(d, 'start')) ?? 0) * 1000;
        let mt = st; for (const f of ['out.log', 'beat']) { try { mt = Math.max(mt, statSync(join(d, f)).mtimeMs); } catch {} }
        if (now - mt > 120_000) { await finalizeStuck(r.id, 'a VM está ociosa e não chega saída há 2 min (conexão perdida?)'); runningSessions.delete(m.name); }
      }
      const busy = state !== 'IDLE' || runningSessions.has(m.name);
      // "Last Execution" do Colab é o INÍCIO do último comando: um comando longo que acabou de terminar parecia ocioso há muito tempo.
      // Contamos a partir do FIM da última atividade: quando a vimos ocupada (active/<nome>) e o fim dos runs da skill.
      const actF = join(ACTIVE, m.name); if (busy) writeFileSync(actF, String(now));
      const lastActive = Math.max(last ?? 0, seen, Number(rd(actF) ?? 0), lastRunEnd(m.name));
      const idleSecs = busy ? 0 : Math.max(0, Math.floor((now - lastActive) / 1000));
      const keep = existsSync(join(KEEP, m.name));
      const stopIn = keep || !cfg.autoStop || busy ? null : cfg.idleMin * 60 - idleSecs;
      next[m.name] = { state: busy ? 'BUSY' : state, last, idleSecs, keep, stopIn };
      if (stopIn != null && stopIn <= 0 && !ops().some((o) => o.target === m.name && o.status === 'running'))
        await startOp('stop', m.name, ['stop', '-s', m.name], `auto: ociosa ${Math.round(idleSecs / 60)} min`);
    }
    idle = next;
  } finally { idleAt = Date.now(); idleBusy = false; }
}
setInterval(() => { refreshIdle().catch(() => {}); }, 15_000);

// ---------- operações (ligar/desligar): um JSON por operação em ~/.colab-monitor/ops ----------
type Op = { id: string; kind: 'new' | 'stop' | 'group-create' | 'group-down'; target: string; detail: string; status: 'running' | 'ok' | 'fail'; out: string; at: number };
const saveOp = (op: Op) => writeFileSync(join(OPS, op.id + '.json'), JSON.stringify(op));
function ops(): Op[] {
  return readdirSync(OPS).sort().reverse().slice(0, 30).map((f) => { try { return JSON.parse(rd(join(OPS, f))!); } catch { return null; } })
    .filter(Boolean).map((o: Op) => (o.status === 'running' && Date.now() - Math.max(o.at, (o as any).updated ?? 0) > 10 * 60_000 ? { ...o, status: 'fail', out: 'sem resposta (painel reiniciado?)' } : o));
}
async function startOp(kind: Op['kind'], target: string, args: string[], detail: string, cmd?: string[]) {
  const op: Op = { id: `${Date.now()}-${kind}-${target}`, kind, target, detail, status: 'running', out: '', at: Date.now() };
  saveOp(op); event(`${kind} ${target} ${detail}`);
  (async () => {
    const r = cmd ? await (async () => { const p = spawnH(cmd, { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', env: ENV });
      const out = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text()); return { out: out.replace(ANSI, ''), code: await p.exited }; })() : await colab(args);
    op.out = r.out.trim().split('\n').slice(-6).join('\n');
    op.status = r.code === 0 && !looksFailed(r.out, target) ? 'ok' : 'fail';
    saveOp(op); event(`${kind} ${target} -> ${op.status}`);
    await refreshInfo(true);
  })();
  return op;
}

// ---------- comandos (terminal + histórico) ----------
const finished = (id: string) => rd(join(RUNS, id, 'rc')) != null;
// pasta atual do terminal = __CWD__ do último comando de terminal daquela máquina (lido do disco)
// O painel pede isto a cada 2,5 s: comando encerrado não muda mais, então cada um é lido uma vez só (e apenas o fim da saída).
const cwdSeen = new Map<string, [string, string] | null>();
function cwdMap() {
  const m: Record<string, string> = {}, ids = readdirSync(RUNS).sort(), known = new Set(ids);
  for (const id of cwdSeen.keys()) if (!known.has(id)) cwdSeen.delete(id);
  for (const id of ids) {
    let v = cwdSeen.get(id);
    if (v === undefined) {
      const done = finished(id), c = chunk(join(RUNS, id, 'out.log'), 0, 8000).text.match(/__CWD__=(.+)\s*$/m);
      v = c ? [rd(join(RUNS, id, 'session')) ?? '?', c[1].trim()] : null;
      if (done) cwdSeen.set(id, v);
    }
    if (v) m[v[0]] = v[1];
  }
  return m;
}
// encerra um run preso: mata o processo local (árvore) e grava rc=255 com uma nota na saída
async function finalizeStuck(id: string, why: string) {
  const d = join(RUNS, id); if (rd(join(d, 'rc')) != null) return;
  const pid = Number(rd(join(d, 'pid')) ?? 0);
  if (pid) { try { const k = spawnH(WIN ? ['taskkill', '/T', '/F', '/PID', String(pid)] : ['kill', '-TERM', String(pid)], { stdout: 'ignore', stderr: 'ignore' }); await k.exited; } catch {} }
  if (rd(join(d, 'rc')) != null) return;
  appendFileSync(join(d, 'out.log'), `\n[colab-control] ${why}. Comando encerrado aqui (rc=255); ele pode ter continuado na VM.\n`);
  writeFileSync(join(d, 'rc'), '255'); writeFileSync(join(d, 'end'), String(Math.floor(Date.now() / 1000)));
  event(`stuck ${rd(join(d, 'session')) ?? '?'} ${(rd(join(d, 'label')) || rd(join(d, 'cmd')) || '').split('\n')[0].slice(0, 80)} -> 255`);
}
// runs cujo processo local morreu sem gravar rc: fecha como 255 (não ficam "rodando"/"perdidos" para sempre)
function reapDead() {
  for (const id of readdirSync(RUNS)) {
    const d = join(RUNS, id); if (rd(join(d, 'rc')) != null || !existsSync(join(d, 'pid'))) continue;
    const st = Number(rd(join(d, 'start')) ?? 0) * 1000; if (Date.now() - st < 30_000 || pidAlive(id)) continue;
    appendFileSync(join(d, 'out.log'), '\n[colab-control] o processo local terminou sem código de saída (interrompido ou conexão perdida). Marcado rc=255.\n');
    writeFileSync(join(d, 'rc'), '255'); writeFileSync(join(d, 'end'), String(Math.floor(Date.now() / 1000)));
    event(`stuck ${rd(join(d, 'session')) ?? '?'} ${(rd(join(d, 'label')) || '').slice(0, 80)} -> 255 (processo morto)`);
  }
}
setInterval(() => { try { reapDead(); } catch {} }, 30_000);
function pidAlive(id: string) {
  const pid = Number(rd(join(RUNS, id, 'pid')) ?? 0); if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}
function runs(limit = 80) {
  const now = Math.floor(Date.now() / 1000);
  return readdirSync(RUNS).sort().reverse().slice(0, limit).map((id) => {
    const d = join(RUNS, id), num = (f: string) => { const t = rd(join(d, f)); return t ? Number(t.trim()) : null; };
    const st = num('start'), en = num('end'), rcT = rd(join(d, 'rc'));
    const tail = chunk(join(d, 'out.log'), 0, 3000).text.replace(ANSI, '');
    const lines = tail.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('__EXIT__') && !l.startsWith('__CWD__'));
    const summary = [...tail.matchAll(/^.*\b(\d+\/\d+ suites passed|\d+ passed|\d+ failed)\b.*$/gim)].pop()?.[0]?.trim() ?? null;
    const local = rcT == null && pidAlive(id), alive = local || (rcT == null && st != null && now - st < 60 && !existsSync(join(d, 'pid')));
    return { id, session: rd(join(d, 'session')) ?? '?', label: (rd(join(d, 'label')) ?? '').trim(), cmd: rd(join(d, 'cmd')) ?? '',
      status: rcT == null ? (alive ? 'running' : 'lost') : rcT.trim() === '0' ? 'ok' : 'fail', rc: rcT?.trim() ?? null,
      start: st ? st * 1000 : null, end: en ? en * 1000 : null,
      secs: st ? (en ?? now) - st : null, last: lines.slice(-1)[0] ?? '', summary, killable: local };
  });
}
function execCmd(session: string, cmd: string, label: string, term: boolean) {
  const id = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15)}-${session}-ui-${Math.random().toString(36).slice(2, 7)}`;
  const dir = join(RUNS, id);
  // no terminal, guarda a pasta atual entre comandos (cada comando roda num bash novo na VM)
  const wd = cwdMap()[session] ?? '/content';
  const full = term ? `cd ${JSON.stringify(wd)} 2>/dev/null || cd /content; export TERM=dumb PAGER=cat GIT_PAGER=cat; { ${cmd}\n} < /dev/null; __rc=$?; echo "__CWD__=$(pwd)"; exit $__rc` : cmd;
  const p = spawnH([BASH, join(SCRIPTS, 'colab-sh.sh'), session, full, '0'], {
    stdin: 'ignore', stdout: 'ignore', stderr: 'ignore',
    env: { ...ENV, COLAB_RUN_DIR: dir, COLAB_LABEL: label || (term ? `$ ${cmd}` : '') },
  });
  p.unref(); event(`exec ${session} ${(label || cmd).split('\n')[0].slice(0, 120)}`);
  return id;
}

// ---------- HTTP ----------
const json = (x: unknown, status = 200) => Response.json(x, { status });
// --wait-port: usado na atualização — o servidor antigo ainda está saindo, então tenta por até 15 s
const serve = (opts: any) => { for (let i = 0; ; i++) { try { return Bun.serve(opts); } catch (e) {
  if (!process.argv.includes('--wait-port') || i > 60) throw e; Bun.sleepSync(250); } } };
serve({
  port, hostname: '127.0.0.1', idleTimeout: 0,
  async fetch(req) {
    if (!localHost(req.headers.get('host'))) return json({ error: 'endereço não permitido: use http://127.0.0.1' }, 403);
    const u = new URL(req.url);
    if (u.pathname === '/ping') return new Response('ok');
    if (!u.pathname.startsWith('/api/')) { // interface: web/ (build do React) se existir; senão a página embutida
      const rel = u.pathname === '/' ? 'index.html' : u.pathname.slice(1).replace(/\.\.+/g, '');
      if (EMBED.size) { const e = EMBED.get(rel) ?? EMBED.get('index.html')!; return new Response(e, { headers: { 'content-type': (e as Blob).type || 'text/html; charset=utf-8' } }); }
      const f = join(WEB, rel);
      if (existsSync(join(WEB, 'index.html'))) return existsSync(f) && statSync(f).isFile() ? new Response(Bun.file(f)) : new Response(Bun.file(join(WEB, 'index.html')));
      return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    if (u.pathname.startsWith('/api/') && u.pathname !== '/api/stream' && req.headers.get('x-colab-control') !== '1') return json({ error: 'forbidden' }, 403);

    if (u.pathname === '/api/state') { refreshInfo(); return json({ machines, balance, rate, ops: ops(), runs: runs(), cwd: cwdMap(), idle, config: config(), usage: usage(), events: events(), groups: groups(), update: upd }); }
    if (u.pathname === '/api/stream') { // SSE: saída de um comando em tempo real
      const id = (u.searchParams.get('id') ?? '').replace(/[\\/]/g, ''), f = join(RUNS, id, 'out.log');
      let pos = Number(u.searchParams.get('from') ?? 0), timer: Timer;
      return new Response(new ReadableStream({
        start(c) {
          const send = (ev: string, d: unknown) => c.enqueue(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`);
          const pump = () => {
            const r = chunk(f, pos); pos = r.next;
            if (r.text) send('out', { text: r.text.replace(/^__EXIT__=.*$/m, '').replace(/^__CWD__=.*$/m, ''), cut: r.cut });
            const rc = rd(join(RUNS, id, 'rc'));
            if (rc != null) { const r2 = chunk(f, pos); if (r2.text) send('out', { text: r2.text.replace(/^__EXIT__=.*$/m, '').replace(/^__CWD__=.*$/m, ''), cut: false });
              send('done', { rc: rc.trim(), cwd: cwdMap()[rd(join(RUNS, id, 'session')) ?? ''] }); clearInterval(timer); c.close(); }
          };
          const safe = () => { try { pump(); } catch { clearInterval(timer); try { c.close(); } catch {} } };
          safe(); timer = setInterval(safe, 300);
        },
        cancel() { clearInterval(timer); },
      }), { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
    }
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    const b = await req.json().catch(() => ({})) as Record<string, any>;
    const name = String(b.name ?? b.session ?? '').trim();
    if (u.pathname === '/api/group/create') {
      const specs = (Array.isArray(b.specs) ? b.specs : String(b.specs ?? '').split(/\s+/)).map(String).filter((x: string) => /^(l4|t4|a100|h100|g4|highmem|cpu)(\*\d)?$/i.test(x));
      if (!validGroup(name)) return json({ error: 'nome do grupo: minúsculas, números e -' }, 400);
      if (!specs.length) return json({ error: 'informe as máquinas (ex.: L4 highmem*2)' }, 400);
      const id = `${Date.now()}-group-create-${name}`;
      spawnH([BASH, join(SCRIPTS, 'colab-group.sh'), 'create', name, ...specs, '--owner', String(b.owner || 'painel'), '--purpose', String(b.purpose ?? '')],
        { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', env: { ...ENV, COLAB_OP_ID: id, COLAB_MONITOR_OPEN: '0' } }).unref();
      return json({ id, kind: 'group-create', target: name, detail: specs.join(' '), status: 'running', stage: 'Preparando', progress: 0.02, out: '', at: Date.now() });
    }
    if (u.pathname === '/api/group/down') {
      if (!validGroup(name) || !existsSync(join(GROUPS, name))) return json({ error: 'grupo não encontrado' }, 404);
      return json(await startOp('group-down', name, [], '', [BASH, join(SCRIPTS, 'colab-group.sh'), 'down', name]));
    }
    if (u.pathname === '/api/update/check') { await checkUpdate(true); return json(upd); }
    if (u.pathname === '/api/update') {
      if (!upd.available) return json({ error: 'já está na versão mais nova' }, 400);
      if (!upd.canSelfUpdate) return json({ error: 'atualização automática só no binário instalado; rode o instalador de novo' }, 400);
      selfUpdate(); return json(upd);
    }
    if (u.pathname === '/api/keep') {
      if (!/^[\w-]{1,40}$/.test(name)) return json({ error: 'nome inválido' }, 400);
      const f = join(KEEP, name); if (b.on) writeFileSync(f, String(Date.now())); else { try { unlinkSync(f); } catch {} }
      idleAt = 0; event(`keep ${name} ${b.on ? 'on' : 'off'}`); return json({ ok: true });
    }
    if (u.pathname === '/api/config') {
      const n = cleanConfig(b, config());
      writeFileSync(CONFIG, JSON.stringify(n)); idleAt = 0; event(`config ${JSON.stringify(n)}`); return json(n);
    }
    if (u.pathname === '/api/new') {
      if (!/^[\w-]{1,40}$/.test(name)) return json({ error: 'nome inválido (letras, números, - e _)' }, 400);
      const args: string[] = [];
      if (b.gpu && b.gpu !== 'CPU') args.push('--gpu', String(b.gpu));
      if (b.highmem) args.push('--high-mem');
      // o script grava a operação com etapas e progresso em ops/<id>.json (o mesmo que os agentes usam)
      const id = `${Date.now()}-new-${name}`;
      spawnH([BASH, join(SCRIPTS, 'colab-new.sh'), name, ...args], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore',
        env: { ...ENV, COLAB_OP_ID: id, COLAB_MONITOR_OPEN: '0' } }).unref();
      return json({ id, kind: 'new', target: name, detail: args.join(' ') || 'CPU', status: 'running', stage: 'Pedindo máquina ao Colab', progress: 0.03, out: '', at: Date.now() });
    }
    if (u.pathname === '/api/stop') {
      if (!machines.some((m) => m.name === name)) return json({ error: 'máquina não encontrada' }, 404);
      return json(await startOp('stop', name, ['stop', '-s', name], ''));
    }
    if (u.pathname === '/api/exec') {
      const cmd = String(b.cmd ?? '');
      if (!name || !cmd.trim()) return json({ error: 'sessão e comando são obrigatórios' }, 400);
      if (!validSession(name)) return json({ error: 'nome de sessão inválido' }, 400);
      return json({ id: execCmd(name, cmd, String(b.label ?? ''), !!b.term) });
    }
    if (u.pathname === '/api/kill') {
      const id = String(b.id ?? '').replace(/[\\/]/g, ''), pid = Number(rd(join(RUNS, id, 'pid')) ?? 0);
      if (!pid || finished(id)) return json({ error: 'não está rodando' }, 404);
      const k = spawnH(process.platform === 'win32' ? ['taskkill', '/T', '/F', '/PID', String(pid)] : ['kill', '-TERM', String(pid)], { stdout: 'ignore', stderr: 'ignore' });
      await k.exited;
      // o comando continua no kernel da VM mesmo com o processo local morto: reinicia o kernel (os comandos de uma máquina rodam um por vez)
      const ses = rd(join(RUNS, id, 'session')); if (ses) await colab(['restart-kernel', '-s', ses]);
      if (!finished(id)) { writeFileSync(join(RUNS, id, 'rc'), '130'); writeFileSync(join(RUNS, id, 'end'), String(Math.floor(Date.now() / 1000))); }
      event(`kill ${id}`); return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  },
});
process.on('uncaughtException', (e) => console.error('erro (painel segue no ar):', e));
process.on('unhandledRejection', (e) => console.error('erro (painel segue no ar):', e));
refreshInfo(true);
console.log(`Colab Control: http://localhost:${port}`);

// ---------- página ----------
const PAGE = /*html*/ `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Colab Control</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&family=Inter+Tight:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@xterm/xterm@5.5.0/css/xterm.min.css">
<script src="https://cdn.jsdelivr.net/npm/@xterm/xterm@5.5.0/lib/xterm.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@xterm/addon-fit@0.10.0/lib/addon-fit.min.js"></script>
<style>
:root{--bg:#09090b;--p1:#111114;--p2:#17171b;--line:#232329;--line2:#2e2e36;--mute:#71717a;--dim:#a1a1aa;--text:#e4e4e7;--hi:#fafafa;
--acc:#ff8a3d;--acc2:#ffb380;--g:#34d399;--r:#f87171;--b:#60a5fa;--y:#fbbf24}
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:var(--bg);color:var(--text);font:14px/1.45 'Inter Tight',system-ui,sans-serif}
button{font:inherit;color:inherit;cursor:pointer}.mono{font-family:'JetBrains Mono',ui-monospace,monospace}
.app{display:grid;grid-template-columns:300px 1fr;grid-template-rows:auto auto 1fr;height:100vh}
aside{grid-row:3}main{grid-row:3}header{grid-column:1/-1;grid-row:1;display:flex;align-items:center;gap:16px;padding:10px 20px;white-space:nowrap;overflow:hidden;border-bottom:1px solid var(--line);
 background:linear-gradient(180deg,#0e0e11,#09090b)}
.logo{display:flex;align-items:center;gap:10px;font:700 16px 'Inter Tight';color:var(--hi);letter-spacing:-.01em}
.logo i{width:22px;height:22px;border-radius:6px;background:conic-gradient(from 200deg,var(--acc),#ff5f6d,var(--y),var(--acc));box-shadow:0 0 18px rgba(255,138,61,.35)}
.kpi{display:flex;flex-direction:column;padding-left:16px;flex:none;border-left:1px solid var(--line)}
.kpi small{font:500 10px 'Inter Tight';text-transform:uppercase;letter-spacing:.12em;color:var(--mute)}
.kpi b{font:500 16px 'JetBrains Mono';color:var(--hi)}.kpi.burn b{color:var(--acc)}
.live{display:flex;flex:none;align-items:center;gap:8px;color:var(--mute);font-size:12px}
.live i{width:7px;height:7px;border-radius:50%;background:var(--g);animation:pl 2s infinite}
@keyframes pl{0%{box-shadow:0 0 0 0 rgba(52,211,153,.5)}70%{box-shadow:0 0 0 7px rgba(52,211,153,0)}100%{box-shadow:0 0 0 0 rgba(52,211,153,0)}}
aside{border-right:1px solid var(--line);display:flex;flex-direction:column;min-height:0;background:var(--p1)}
.sec{padding:16px 16px 6px;display:flex;align-items:center;justify-content:space-between}
.sec h4{margin:0;font:600 11px 'Inter Tight';text-transform:uppercase;letter-spacing:.12em;color:var(--mute)}
.btn{background:var(--p2);border:1px solid var(--line2);border-radius:7px;padding:6px 11px;font-size:13px;transition:.15s}
.btn:hover{border-color:var(--acc);color:var(--hi)}.btn.pri{background:var(--acc);border-color:var(--acc);color:#1a0d04;font-weight:600}
.btn.pri:hover{background:var(--acc2)}.btn.danger:hover{border-color:var(--r);color:var(--r)}.btn:disabled{opacity:.4;pointer-events:none}
.list{overflow:auto;padding:4px 10px 10px;flex:1}
.mc{border:1px solid var(--line);border-radius:10px;padding:11px 12px;margin-bottom:8px;cursor:pointer;background:var(--bg);transition:.15s;position:relative}
.mc:hover{border-color:var(--line2)}.mc.sel{border-color:var(--acc);box-shadow:0 0 0 3px rgba(255,138,61,.12)}
.mc .top{display:flex;align-items:center;gap:8px}.mc .nm{font:600 14px 'JetBrains Mono';color:var(--hi);flex:1;overflow:hidden;text-overflow:ellipsis}
.chip{font:600 10px 'JetBrains Mono';padding:2px 7px;border-radius:5px;background:#1f1f24;color:var(--dim);letter-spacing:.04em}
.chip.gpu{background:rgba(255,138,61,.14);color:var(--acc2)}
.mc .meta{color:var(--mute);font-size:12px;margin-top:4px}.mc .busy{margin-top:7px;font:11px 'JetBrains Mono';color:var(--b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mc .x{position:absolute;right:8px;bottom:8px;opacity:0;font-size:11px;padding:3px 8px}.mc:hover .x{opacity:1}
.empty{color:var(--mute);font-size:13px;border:1px dashed var(--line2);border-radius:10px;padding:18px;text-align:center;margin:4px 0}
.ops{border-top:1px solid var(--line);max-height:30%;overflow:auto;padding:4px 10px 12px}
.op{font:12px 'JetBrains Mono';padding:6px 8px;border-radius:7px;margin-bottom:4px;background:var(--bg);border:1px solid var(--line)}
.op .h{display:flex;gap:6px;align-items:center}.op pre{margin:4px 0 0;color:var(--mute);white-space:pre-wrap;font-size:11px}
.dot{width:7px;height:7px;border-radius:50%;flex:none}.dot.running{background:var(--b);animation:pl 1.4s infinite}.dot.ok{background:var(--g)}.dot.fail{background:var(--r)}.dot.lost{background:var(--mute)}
main{display:grid;grid-template-rows:auto 1fr;min-height:0;min-width:0;overflow:hidden}
.tabs{display:flex;gap:2px;padding:10px 18px 0;border-bottom:1px solid var(--line)}
.tab{background:none;border:0;padding:9px 14px;color:var(--mute);border-bottom:2px solid transparent;font-weight:500}
.tab.on{color:var(--hi);border-color:var(--acc)}.tab .n{font:11px 'JetBrains Mono';background:var(--p2);padding:1px 6px;border-radius:9px;margin-left:6px;color:var(--dim)}
.view{min-height:0;display:none}.view.on{display:flex;flex-direction:column}
.termwrap{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0;padding:14px 18px 18px;gap:10px}
.tbar{display:flex;white-space:nowrap;overflow:hidden;align-items:center;gap:10px;font:12px 'JetBrains Mono';color:var(--mute)}
.tbar b{color:var(--acc2);font-weight:500}.tbar .sp{flex:1}
.term{flex:1;min-height:0;border:1px solid var(--line);border-radius:12px;background:#050506;padding:10px 4px 4px 12px;overflow:hidden;
 box-shadow:inset 0 1px 0 rgba(255,255,255,.03),0 20px 60px -30px rgba(255,138,61,.25)}
.hint{font-size:12px;color:var(--mute)}.hint kbd{font:11px 'JetBrains Mono';background:var(--p2);border:1px solid var(--line2);border-radius:4px;padding:0 5px}
.hist{overflow:auto;padding:14px 18px}
.filters{display:flex;gap:6px;margin-bottom:12px}.fb{background:none;border:1px solid var(--line);border-radius:20px;padding:4px 12px;font-size:12px;color:var(--mute)}
.fb.on{color:var(--hi);border-color:var(--acc)}
.r{border:1px solid var(--line);border-radius:10px;margin-bottom:7px;background:var(--p1);overflow:hidden}
.r.running{border-color:rgba(96,165,250,.35)}.r.fail{border-color:rgba(248,113,113,.3)}
.rh{display:grid;grid-template-columns:14px 110px 1fr 80px 70px;gap:12px;align-items:center;padding:10px 14px;cursor:pointer}
.rh:hover{background:var(--p2)}.rs{font:500 12px 'JetBrains Mono';color:var(--acc2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rw{min-width:0}.rw .t{color:var(--hi);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:13px 'JetBrains Mono'}
.rw .s{font:11px 'JetBrains Mono';color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.r.fail .rw .s{color:#fca5a5}.r.ok .rw .s{color:#6ee7b7}.rd{font:12px 'JetBrains Mono';color:var(--mute);text-align:right}
.rx{font-size:11px;padding:3px 8px}
.r pre{margin:0;padding:12px 16px;background:#050506;border-top:1px solid var(--line);font:12px/1.5 'JetBrains Mono';color:#c4c4cc;max-height:420px;overflow:auto;white-space:pre-wrap;word-break:break-all}
dialog{background:var(--p1);color:var(--text);border:1px solid var(--line2);border-radius:14px;padding:22px;width:420px;box-shadow:0 30px 80px rgba(0,0,0,.6)}
dialog::backdrop{background:rgba(0,0,0,.6);backdrop-filter:blur(3px)}
dialog h3{margin:0 0 14px;font-size:17px}dialog label{display:block;font-size:12px;color:var(--mute);margin:12px 0 6px;text-transform:uppercase;letter-spacing:.08em}
dialog input[type=text]{width:100%;background:var(--bg);border:1px solid var(--line2);border-radius:8px;padding:9px 11px;color:var(--hi);font:14px 'JetBrains Mono'}
.gpus{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.g{border:1px solid var(--line2);border-radius:9px;padding:8px;background:var(--bg);text-align:left}
.g b{display:block;font:600 13px 'JetBrains Mono';color:var(--hi)}.g span{font-size:11px;color:var(--mute)}
.g.on{border-color:var(--acc);background:rgba(255,138,61,.08)}.g.warn span{color:var(--y)}
.row{display:flex;gap:8px;justify-content:flex-end;margin-top:20px}.chk{display:flex;gap:8px;align-items:center;margin-top:12px;font-size:13px;color:var(--dim)}
.mc .idle{display:flex;align-items:center;gap:8px;margin-top:8px;font:11px 'JetBrains Mono';color:var(--mute)}
.mc .idle.warn{color:var(--y)}.mc .idle.busy{color:var(--b)}
.keep{margin-left:auto;background:none;border:1px solid var(--line2);border-radius:5px;padding:1px 7px;font:11px 'JetBrains Mono';color:var(--mute)}
.keep.on{border-color:var(--g);color:var(--g)}
.kpi.alert b{color:var(--r)}.banner{grid-column:1/-1;grid-row:2;background:rgba(248,113,113,.1);border-bottom:1px solid rgba(248,113,113,.35);color:#fecaca;padding:8px 22px;font-size:13px;display:none}
.banner.on{display:block}.cfg{display:flex;gap:6px;flex:none;margin-left:auto;align-items:center;font:12px 'JetBrains Mono';color:var(--mute)}
.cfg input{width:46px;background:var(--bg);border:1px solid var(--line2);border-radius:5px;color:var(--hi);font:12px 'JetBrains Mono';padding:3px 5px}
.spark svg{display:block;margin-top:2px}.ev{font:12px/1.6 'JetBrains Mono';padding:14px 18px;overflow:auto}
.ev div{display:flex;gap:14px;border-bottom:1px solid #141418;padding:3px 0}.ev time{color:var(--mute);flex:none}
.ev .k-new{color:var(--g)}.ev .k-stop{color:var(--y)}.ev .k-kill{color:var(--r)}.ev .k-exec{color:var(--b)}.ev .k-config,.ev .k-keep{color:#c084fc}
.toast{position:fixed;right:18px;bottom:18px;background:var(--p2);border:1px solid var(--line2);border-radius:10px;padding:10px 14px;font-size:13px;opacity:0;transform:translateY(8px);transition:.2s}
.toast.on{opacity:1;transform:none}
</style>
<div class="app">
<header><div class="logo"><i></i>Colab Control</div>
 <div class="kpi"><small>máquinas</small><b id="k-m">—</b></div>
 <div class="kpi"><small>saldo</small><b id="k-b">—</b></div>
 <div class="kpi burn"><small>gasto agora</small><b id="k-r">—</b></div>
 <div class="kpi"><small>gasto hoje</small><b id="k-t">—</b></div>
 <div class="kpi"><small>comandos rodando</small><b id="k-n">—</b></div>
 <div class="kpi spark"><small>CU/h · últimas 24h</small><svg id="spark" width="150" height="24"></svg></div>
 <div class="cfg" title="desliga sozinha máquinas paradas (Status IDLE) por mais que isso; alerta de gasto acima do limite">
  <label><input type="checkbox" id="c-auto"> desligar ociosas após</label><input id="c-idle" type="number" min="5">min
  · alerta &gt;<input id="c-rate" type="number" min="0">CU/h</div>
 <div class="live"><i></i>ao vivo</div></header>
<div class="banner" id="banner"></div>
<aside>
 <div class="sec"><h4>Máquinas</h4><button class="btn pri" id="b-new">+ Ligar máquina</button></div>
 <div class="list" id="ms"></div>
 <div class="sec"><h4>Operações</h4></div><div class="ops" id="ops"></div>
</aside>
<main>
 <div class="tabs"><button class="tab on" data-v="term">Terminal</button><button class="tab" data-v="hist">Histórico <span class="n" id="hn">0</span></button><button class="tab" data-v="ev">Atividade <span class="n" id="en">0</span></button></div>
 <div class="view on" id="v-term"><div class="termwrap">
  <div class="tbar"><span>máquina <b id="t-s">—</b></span><span>pasta <b id="t-cwd">/content</b></span><span class="sp"></span>
   <span class="hint"><kbd>Enter</kbd> roda · <kbd>Ctrl+C</kbd> interrompe · <kbd>↑</kbd><kbd>↓</kbd> histórico · <kbd>Ctrl+L</kbd> limpa</span></div>
  <div class="term" id="term"></div></div></div>
 <div class="view" id="v-ev"><div class="ev" id="ev"></div></div>
 <div class="view" id="v-hist"><div class="hist"><div class="filters">
  <button class="fb on" data-f="all">todos</button><button class="fb" data-f="running">rodando</button><button class="fb" data-f="fail">falhas</button><button class="fb" data-f="ok">ok</button></div>
  <div id="rs"></div></div></div>
</main></div>
<dialog id="dlg"><h3>Ligar máquina</h3>
 <label>Nome</label><input type="text" id="d-name" value="vm1" spellcheck="false">
 <label>Tipo</label><div class="gpus" id="d-gpus"></div>
 <div class="chk"><input type="checkbox" id="d-hm"><label for="d-hm" style="margin:0;text-transform:none;letter-spacing:0;font-size:13px;color:var(--dim)">high-mem (CPU com 8 vCPU / 50 GB)</label></div>
 <div class="row"><button class="btn" id="d-cancel">Cancelar</button><button class="btn pri" id="d-go">Ligar</button></div></dialog>
<div class="toast" id="toast"></div>
<script>
const H={'x-colab-control':'1','content-type':'application/json'};
const api=(p,b)=>fetch('/api/'+p,b?{method:'POST',headers:H,body:JSON.stringify(b)}:{headers:H}).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j.error||r.status);return j});
const $=id=>document.getElementById(id),esc=t=>String(t??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt=s=>s==null?'—':s<60?s+'s':s<3600?Math.floor(s/60)+'m'+String(s%60).padStart(2,'0'):Math.floor(s/3600)+'h'+String(Math.floor(s%3600/60)).padStart(2,'0');
const toast=m=>{const t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(t._);t._=setTimeout(()=>t.classList.remove('on'),3500)};
const GPUS=[['CPU','~0,1 CU/h'],['T4','16 GB · ~2 CU/h'],['L4','24 GB · ~5 CU/h'],['A100','40 GB · costuma 503',1],['H100','sem direito',1],['G4','costuma 503',1]];
let S={machines:[],runs:[],ops:[],cwd:{}},sel=null,filter='all',open=new Set(),gpu='L4';

// ---------- terminal ----------
const term=new Terminal({fontFamily:'JetBrains Mono, monospace',fontSize:13,lineHeight:1.25,cursorBlink:true,convertEol:true,scrollback:20000,
 theme:{background:'#050506',foreground:'#d4d4d8',cursor:'#ff8a3d',selectionBackground:'#ff8a3d44',black:'#18181b',red:'#f87171',green:'#34d399',yellow:'#fbbf24',blue:'#60a5fa',magenta:'#c084fc',cyan:'#22d3ee',white:'#e4e4e7',brightBlack:'#52525b'}});
const fit=new FitAddon.FitAddon();term.loadAddon(fit);term.open($('term'));fit.fit();addEventListener('resize',()=>fit.fit());
let line='',hist=JSON.parse(localStorage.ch||'[]'),hi=hist.length,cur=null,es=null;
const cwdOf=s=>S.cwd[s]||'/content';
const prompt=()=>{term.write('\\r\\n\\x1b[38;5;208m'+(sel||'sem-máquina')+'\\x1b[0m:\\x1b[38;5;75m'+cwdOf(sel)+'\\x1b[0m$ ');line=''};
term.writeln('\\x1b[1mColab Control\\x1b[0m — terminal das máquinas do Colab. Escolha uma máquina à esquerda.');
term.writeln('\\x1b[2mCada comando roda num bash novo na VM; a pasta atual é mantida entre comandos.\\x1b[0m');prompt();
let watching=null,noticed={},skip=new Set();
function watch(r){
 if(cur||watching===r.id)return;watching=r.id;line='';
 term.write('\\x1b[2K\\r\\x1b[38;5;75m▸ acompanhando: '+(r.label||r.cmd.split('\\n')[0]).replace(/\\x1b/g,'')+'\\x1b[0m\\x1b[2m  ('+fmt(r.secs)+' rodando · saída ao vivo · Ctrl+C interrompe)\\x1b[0m\\r\\n');
 stream(r.id,true);
}
function stream(id,watch){
 cur=id;es&&es.close();es=new EventSource('/api/stream?id='+encodeURIComponent(id));
 es.addEventListener('out',e=>{const d=JSON.parse(e.data);term.write(d.text.replace(/\\n?$/,'').replace(/\\n/g,'\\r\\n')+(d.text.endsWith('\\n')?'\\r\\n':''))});
 es.addEventListener('done',e=>{const d=JSON.parse(e.data);es.close();es=null;cur=null;if(d.cwd)S.cwd[sel]=d.cwd;$('t-cwd').textContent=cwdOf(sel);
  if(d.rc!=='0')term.write('\\x1b[31m[saiu com código '+d.rc+']\\x1b[0m');else if(watch)term.write('\\x1b[32m[terminou ok]\\x1b[0m');
  watching=null;prompt();refresh()});
}
term.onData(async d=>{
 if(cur){if(d==='\\x03'){if(watching){skip.add(watching);es&&es.close();es=null;cur=null;watching=null;term.write('^C \\x1b[2m(parou de acompanhar; o comando continua — para interromper use "parar" no Histórico)\\x1b[0m');prompt();return}
  await api('kill',{id:cur}).catch(()=>{});term.write('^C')}return}
 if(d==='\\r'){const c=line.trim();term.write('\\r\\n');if(!c){prompt();return}
  if(c==='clear'){term.clear();prompt();return}
  hist.push(c);hist=hist.slice(-200);localStorage.ch=JSON.stringify(hist);hi=hist.length;
  if(!sel){term.write('\\x1b[33mescolha uma máquina à esquerda (ou ligue uma).\\x1b[0m');prompt();return}
  try{const r=await api('exec',{session:sel,cmd:c,term:true});stream(r.id)}catch(e){term.write('\\x1b[31m'+e.message+'\\x1b[0m');prompt()}return}
 if(d==='\\x7f'){if(line){line=line.slice(0,-1);term.write('\\b \\b')}return}
 if(d==='\\x0c'){term.clear();return}
 if(d==='\\x1b[A'||d==='\\x1b[B'){hi=Math.max(0,Math.min(hist.length,hi+(d==='\\x1b[A'?-1:1)));term.write('\\b \\b'.repeat(line.length));line=hist[hi]||'';term.write(line);return}
 if(d==='\\x03'){term.write('^C');prompt();return}
 if(d>=' '||d.length>1){const t=d.replace(/[\\x00-\\x1f]/g,'');line+=t;term.write(t)}
});

// ---------- dados ----------
async function refresh(){try{S=await api('state')}catch{return}render()}
function idleHtml(n){const i=(S.idle||{})[n];if(!i)return '<div class="idle">verificando atividade…</div>';
 const k='<button class="keep'+(i.keep?' on':'')+'" data-keep="'+esc(n)+'" title="não desligar sozinha">'+(i.keep?'● mantida':'manter')+'</button>';
 if(i.state==='BUSY')return '<div class="idle busy">● ocupada'+k+'</div>';
 const warn=i.stopIn!=null&&i.stopIn<300;
 return '<div class="idle'+(warn?' warn':'')+'">ociosa '+fmt(i.idleSecs)+(i.stopIn!=null?' · desliga em '+fmt(Math.max(0,i.stopIn)):'')+k+'</div>'}
let cfgInit=false;
function render(){
 const C=S.config||{};if(!cfgInit&&S.config){cfgInit=true;$('c-auto').checked=C.autoStop;$('c-idle').value=C.idleMin;$('c-rate').value=C.rateAlert}
 const over=C.rateAlert>0&&Number(S.rate||0)>C.rateAlert;document.querySelector('.kpi.burn').classList.toggle('alert',over);
 $('banner').classList.toggle('on',over);if(over)$('banner').textContent='Gasto de '+S.rate+' CU/h acima do limite de '+C.rateAlert+' CU/h — veja se todas as máquinas são necessárias.';
 const running=S.runs.filter(r=>r.status==='running');
 $('k-m').textContent=S.machines.length;$('k-b').textContent=S.balance?S.balance+' CU':'—';$('k-r').textContent=(S.rate||'0')+' CU/h';$('k-n').textContent=running.length;
 if(!sel&&location.hash.length>1&&S.machines.some(m=>m.name===location.hash.slice(1)))select(location.hash.slice(1),true);if(sel&&!S.machines.some(m=>m.name===sel))sel=null;if(!sel&&S.machines[0])select(S.machines[0].name,true);
 $('ms').innerHTML=S.machines.length?S.machines.map(m=>{const b=running.find(r=>r.session===m.name),isGpu=m.variant==='GPU'||/T4|L4|A100|H100|G4/.test(m.hardware);
  return '<div class="mc'+(m.name===sel?' sel':'')+'" data-n="'+esc(m.name)+'"><div class="top"><span class="nm">'+esc(m.name)+'</span><span class="chip'+(isGpu?' gpu':'')+'">'+esc(m.hardware)+'</span></div>'+
  '<div class="meta">'+esc(m.shape)+(m.variant?' · '+esc(m.variant):'')+'</div>'+(b?'<div class="busy">▸ '+esc(b.label||b.cmd)+'</div>':'')+idleHtml(m.name)+
  '<button class="btn danger x" data-stop="'+esc(m.name)+'">Desligar</button></div>'}).join(''):'<div class="empty">Nenhuma máquina ligada.<br>Use <b>+ Ligar máquina</b>.</div>';
 $('ops').innerHTML=S.ops.length?S.ops.map(o=>'<div class="op"><div class="h"><span class="dot '+o.status+'"></span>'+(o.kind==='new'?'ligar':'desligar')+' <b>'+esc(o.target)+'</b> <span style="color:var(--mute)">'+esc(o.detail)+'</span></div>'+(o.out&&o.status!=='ok'?'<pre>'+esc(o.out)+'</pre>':'')+'</div>').join(''):'<div class="empty" style="font-size:12px;padding:10px">nada ainda</div>';
 $('hn').textContent=S.runs.length;
 const U=S.usage||{points:[]};$('k-t').textContent=(U.today??0).toFixed(2)+' CU';
 {const P=U.points,w=150,h=24,max=Math.max(1,...P.map(p=>p[1]));if(P.length>1){const t0=P[0][0],t1=P[P.length-1][0]||t0+1;
  const pts=P.map(p=>((p[0]-t0)/(t1-t0||1)*w).toFixed(1)+','+(h-2-(p[1]/max)*(h-4)).toFixed(1)).join(' ');
  $('spark').innerHTML='<polyline points="'+pts+' '+w+','+h+' 0,'+h+'" fill="rgba(255,138,61,.15)" stroke="none"/><polyline points="'+pts+'" fill="none" stroke="#ff8a3d" stroke-width="1.5"/>'}
  else $('spark').innerHTML='<text x="0" y="17" fill="#71717a" font-size="11" font-family="JetBrains Mono">coletando…</text>'}
 const E=S.events||[];$('en').textContent=E.length;const evEl=$('ev'),atEnd=evEl.scrollTop+evEl.clientHeight>=evEl.scrollHeight-30;
 evEl.innerHTML=E.map(e=>{const k=e.msg.split(' ')[0];return '<div><time>'+new Date(e.t).toLocaleString('pt-BR')+'</time><span class="k-'+esc(k)+'">'+esc(e.msg)+'</span></div>'}).join('')||'<div style="color:var(--mute)">sem eventos ainda</div>';
 if(atEnd)evEl.scrollTop=evEl.scrollHeight;
 const rs=S.runs.filter(r=>filter==='all'||r.status===filter);
 $('rs').innerHTML=rs.length?rs.map(r=>'<div class="r '+r.status+'"><div class="rh" data-id="'+esc(r.id)+'"><span class="dot '+r.status+'"></span><span class="rs">'+esc(r.session)+'</span>'+
  '<div class="rw"><div class="t">'+esc(r.label||r.cmd.split('\\n')[0])+'</div><div class="s">'+esc(r.summary||r.last)+(r.status==='fail'?' · código '+r.rc:'')+'</div></div>'+
  '<span class="rd">'+fmt(r.secs)+'</span>'+(r.killable&&r.status==='running'?'<button class="btn danger rx" data-kill="'+esc(r.id)+'">parar</button>':'<span></span>')+'</div>'+
  (open.has(r.id)?'<pre id="lg-'+esc(r.id)+'"></pre>':'')+'</div>').join(''):'<div class="empty">Nenhum comando ainda. Tudo que a skill ou o terminal rodar aparece aqui.</div>';
 for(const id of open)follow(id);
 if(sel&&!cur){const r=S.runs.find(x=>x.session===sel&&x.status==='running');
  if(r&&!skip.has(r.id))watch(r);else if(r){}
  else{const i=(S.idle||{})[sel];if(i&&i.state==='BUSY'&&!noticed[sel]){noticed[sel]=1;
   term.write('\\x1b[2K\\r\\x1b[33m● '+sel+' está ocupada, mas o comando não passou pelos scripts da skill (ex.: colab exec direto de outra sessão) — não há saída para mostrar.\\x1b[0m');prompt()}
   if(i&&i.state!=='BUSY')delete noticed[sel]}}
}
const logs={};
function follow(id){const el=document.getElementById('lg-'+id);if(!el)return;const L=logs[id]||(logs[id]={text:'',es:null});
 el.textContent=L.text;el.scrollTop=el.scrollHeight;if(L.es)return;
 L.es=new EventSource('/api/stream?id='+encodeURIComponent(id));
 L.es.addEventListener('out',e=>{L.text+=JSON.parse(e.data).text;const x=document.getElementById('lg-'+id);if(x){const end=x.scrollTop+x.clientHeight>=x.scrollHeight-30;x.textContent=L.text;if(end)x.scrollTop=x.scrollHeight}});
 L.es.addEventListener('done',()=>{L.es.close();L.es='done'})}
function select(n,quiet){if(watching&&n!==sel){es&&es.close();es=null;cur=null;watching=null;term.write('\\r\\n\\x1b[2m(parou de acompanhar)\\x1b[0m')}sel=n;$('t-s').textContent=n;$('t-cwd').textContent=cwdOf(n);if(!quiet){term.write('\\r\\n\\x1b[2m— máquina '+n+' —\\x1b[0m');prompt()}else if(!line&&!cur){term.write('\\x1b[2K\\r');prompt()}render();term.focus()}

document.addEventListener('click',async e=>{
 const t=e.target.closest('[data-keep],[data-stop],[data-kill],[data-n],.rh,.tab,.fb');if(!t)return;
 if(t.dataset.keep){e.stopPropagation();const on=!(S.idle[t.dataset.keep]||{}).keep;await api('keep',{name:t.dataset.keep,on});toast(on?'não vai desligar sozinha':'volta a desligar quando ociosa');refresh();return}
 if(t.dataset.stop){e.stopPropagation();if(!confirm('Desligar a máquina '+t.dataset.stop+'? O que estiver nela será perdido.'))return;
  try{await api('stop',{name:t.dataset.stop});toast('desligando '+t.dataset.stop+'…');refresh()}catch(x){toast(x.message)}return}
 if(t.dataset.kill){e.stopPropagation();await api('kill',{id:t.dataset.kill}).catch(x=>toast(x.message));return}
 if(t.dataset.n){select(t.dataset.n);return}
 if(t.classList.contains('rh')){const id=t.dataset.id;open.has(id)?open.delete(id):open.add(id);render();return}
 if(t.classList.contains('tab')){document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('on',x===t));document.querySelectorAll('.view').forEach(v=>v.classList.toggle('on',v.id==='v-'+t.dataset.v));fit.fit();return}
 if(t.classList.contains('fb')){filter=t.dataset.f;document.querySelectorAll('.fb').forEach(x=>x.classList.toggle('on',x===t));render()}
});
// diálogo "ligar máquina"
const drawG=()=>$('d-gpus').innerHTML=GPUS.map(([g,d,w])=>'<button class="g'+(g===gpu?' on':'')+(w?' warn':'')+'" data-g="'+g+'"><b>'+g+'</b><span>'+d+'</span></button>').join('');
$('d-gpus').onclick=e=>{const b=e.target.closest('[data-g]');if(b){gpu=b.dataset.g;drawG()}};
$('b-new').onclick=()=>{let i=1;while(S.machines.some(m=>m.name==='vm'+i))i++;$('d-name').value='vm'+i;drawG();$('dlg').showModal()};
$('d-cancel').onclick=()=>$('dlg').close();
$('d-go').onclick=async()=>{const name=$('d-name').value.trim();try{await api('new',{name,gpu,highmem:$('d-hm').checked});$('dlg').close();toast('ligando '+name+' ('+gpu+')… leva de segundos a 1 min');refresh()}catch(x){toast(x.message)}};
const saveCfg=()=>api('config',{autoStop:$('c-auto').checked,idleMin:+$('c-idle').value,rateAlert:+$('c-rate').value}).then(()=>{toast('configuração salva');refresh()});
['c-auto','c-idle','c-rate'].forEach(i=>$(i).onchange=saveCfg);
refresh();setInterval(refresh,2500);
</script></html>`;
