import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Config, type Group, type Run } from './api';
import { buildAlerts } from './alerts';
import { useColabState, useTick } from './hooks';
import { cx, isGpu, runTitle } from './format';
import { PAGES, go, href, useRoute } from './router';
import { toast } from './toast';
import { Rail } from './components/Rail';
import { TopBar } from './components/TopBar';
import { TerminalPane } from './components/TerminalPane';
import { Toasts } from './components/Side';
import { NewGroupDialog, NewMachineDialog } from './components/Dialogs';
import { Confirm, type ConfirmSpec } from './components/Modal';
import { UpdateBar } from './components/UpdateBar';
import { bootingCount } from './components/OpProgress';
import type { Actions } from './pages/ctx';
import { Overview } from './pages/Overview';
import { Machines } from './pages/Machines';
import { Groups } from './pages/Groups';
import { RunDetail, Runs, type RunFilter } from './pages/Runs';
import { Costs } from './pages/Costs';
import { Activity } from './pages/Activity';
import { Settings } from './pages/Settings';

export function App() {
  const { state, conn, lastOk, refresh } = useColabState();
  const route = useRoute();
  const [sel, setSel] = useState<{ name: string | null; quiet: boolean }>({ name: null, quiet: true });
  const [filter, setFilter] = useState<RunFilter>('all');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<'machine' | 'group' | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const page = route.page, onTerm = page === 'terminal';

  // máquina do terminal: #/terminal/<nome> (ou o antigo #<nome>) > primeira máquina; "#/terminal/-" abre sem nenhuma
  useEffect(() => {
    if (!state) return;
    const has = (n: string | null) => !!n && state.machines.some((m) => m.name === n);
    if (sel.name && !has(sel.name)) { setSel({ name: null, quiet: true }); return; }
    if (!onTerm) return;
    if (has(route.arg) && route.arg !== sel.name) { setSel({ name: route.arg, quiet: sel.name === null }); return; }
    if (!sel.name && route.arg !== '-' && state.machines[0]) setSel({ name: state.machines[0].name, quiet: true });
  }, [state, route, sel.name, onTerm]);

  // atalhos 1–8 (fora de campos de texto e do terminal, que usa um <textarea> próprio)
  const modalOpen = !!dialog || !!confirm;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (modalOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const n = Number(e.key);
      if (n >= 1 && n <= PAGES.length) { e.preventDefault(); go(PAGES[n - 1].page); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [modalOpen]);

  const act = useCallback(async (path: string, body: unknown, ok: string) => {
    try { await api(path, body); toast.ok(ok); } catch (e) { toast.err(e); }
    refresh();
  }, [refresh]);
  const runningN = state?.runs.filter((r) => r.status === 'running').length ?? 0;

  // ---- atualização do próprio Colab Control (campo `update` pode não existir em servidor antigo) ----
  const upd = state?.update ?? null;
  const [updating, setUpdating] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(() => sessionStorage.getItem('colab-control.upd-dismissed'));
  const baseVer = useRef<string | null>(null), sawDown = useRef(false);
  useEffect(() => {
    if (!upd) return;
    if (baseVer.current == null) baseVer.current = upd.current;
    else if (upd.current !== baseVer.current) { location.reload(); return; } // o servidor voltou em outra versão: carrega a UI nova
    if (upd.status === 'downloading' || upd.status === 'restarting') setUpdating(true);
    else if (upd.status === 'error') setUpdating(false);
  }, [upd?.current, upd?.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!updating) { sawDown.current = false; return; }
    if (conn === 'down') sawDown.current = true;
    else if (conn === 'live' && sawDown.current && (!upd || upd.status === 'idle')) { location.reload(); return; }
    const t = setTimeout(() => { setUpdating(false); toast.err('A atualização não terminou em 3 minutos. Verifique o servidor e tente de novo.'); }, 180_000);
    return () => clearTimeout(t);
  }, [updating, conn, upd?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const actions: Actions = {
    openTerminal: (name) => go('terminal', name),
    keep: (name, on) => { void act('keep', { name, on }, on ? `${name} não vai desligar sozinha` : `${name} volta a desligar quando ociosa`); },
    stop: (name) => {
      const run = state?.runs.find((r) => r.session === name && r.status === 'running');
      setConfirm({
        title: `Desligar ${name}?`, action: 'Desligar máquina',
        body: <><p>A máquina <b>{name}</b> será encerrada. Tudo que estiver nela (arquivos, processos) será perdido.</p>
          {run && <p className="warn-p">Há um comando rodando nela agora: <code>{runTitle(run)}</code></p>}</>,
        run: () => act('stop', { name }, `Desligando ${name}…`),
      });
    },
    groupDown: (g: Group) => {
      const alive = g.members.filter((m) => m.alive);
      setConfirm({
        title: `Desligar o grupo ${g.name}?`, action: 'Desligar grupo',
        body: <><p>Todas as máquinas do grupo <b>{g.name}</b>{g.owner ? <> (dono: <b>{g.owner}</b>)</> : null} serão encerradas e o que estiver nelas será perdido.</p>
          <p className="mono-p">{alive.map((m) => m.name).join(' · ') || 'nenhuma máquina viva'}</p></>,
        run: () => act('group/down', { name: g.name }, `Desligando o grupo ${g.name}…`),
      });
    },
    kill: (r: Run) => setConfirm({
      title: 'Parar este comando?', action: 'Parar comando',
      body: <><p>O comando em <b>{r.session}</b> será interrompido e o kernel da VM reiniciado. Ele pode ter sido iniciado por outro agente.</p>
        <p className="mono-p">{runTitle(r)}</p></>,
      run: () => act('kill', { id: r.id }, 'Comando interrompido'),
    }),
    newMachine: () => setDialog('machine'),
    newGroup: () => setDialog('group'),
    saveConfig: (patch: Partial<Config>) => { void act('config', patch, 'Configuração salva'); },
    checkUpdate: () => { void act('update/check', {}, 'Verificando se há versão nova…'); },
    startUpdate: () => setConfirm({
      title: `Atualizar para ${upd?.latest ?? 'a nova versão'}?`, action: 'Atualizar agora',
      body: <><p>O servidor baixa a versão nova e reinicia sozinho. O painel fica alguns segundos sem resposta e esta página recarrega quando ele voltar.</p>
        {runningN > 0 && <p className="warn-p">Há {runningN} comando{runningN === 1 ? '' : 's'} rodando; a transmissão da saída pode ser interrompida durante o reinício.</p>}</>,
      run: async () => { try { await api('update', {}); setUpdating(true); refresh(); } catch (e) { toast.err(e); } },
    }),
  };
  const dismissUpdate = () => { const v = upd?.latest ?? ''; sessionStorage.setItem('colab-control.upd-dismissed', v); setDismissed(v); };

  const alerts = useMemo(() => (state ? buildAlerts(state) : []), [state]);
  const down = conn === 'down';
  const meta = PAGES.find((p) => p.page === page)!;
  const crumb = page === 'runs' && route.arg ? 'detalhe da execução' : onTerm ? sel.name ?? 'nenhuma máquina' : page === 'geral' ? 'o essencial num relance' : undefined;
  const badges: Parameters<typeof Rail>[0]['badges'] = {};
  if (state) {
    if (alerts.length) badges.geral = { text: String(alerts.length), tone: alerts[0].level === 'info' ? 'lime' : alerts[0].level === 'crit' ? 'red' : 'amber' };
    if (state.machines.length) badges.maquinas = { text: String(state.machines.length) };
    if (state.groups.length) badges.grupos = { text: String(state.groups.length) };
    if (runningN) badges.runs = { text: String(runningN), tone: 'amber' };
    if (upd?.available) badges.ajustes = { text: '↑', tone: 'lime' };
  }
  const bootN = state ? bootingCount(state) : 0;
  const props = state ? { state, alerts, actions } : null;

  return (
    <div className={cx('shell', down && 'stale')}>
      <Rail page={page} conn={conn} lastOk={lastOk} update={upd} badges={badges} notes={bootN ? { maquinas: `${bootN} ligando` } : undefined} />
      <div className="stage">
        <TopBar title={meta.title} crumb={crumb} state={state} alerts={alerts} home={page === 'geral'} />
        {upd && <UpdateBar upd={upd} updating={updating} conn={conn} onUpdate={actions.startUpdate} onDismiss={dismissUpdate} dismissed={dismissed === (upd.latest ?? '')} />}
        {down && state && !updating && <Offline lastOk={lastOk} retry={refresh} />}
        {!props ? (
          <div className="boot">
            {down ? (
              <div className="boot-box down">
                <span className="kicker">SEM SINAL</span>
                <h1>Servidor fora do ar</h1>
                <p>Não foi possível falar com o Colab Control em <code>{location.host}</code>. Inicie o servidor e esta página reconecta sozinha.</p>
                <pre>bun skill/server/server.ts</pre>
                <button className="btn" onClick={refresh}>Tentar agora</button>
              </div>
            ) : <div className="boot-box"><span className="kicker">CONECTANDO</span><h1>Lendo o estado das máquinas…</h1></div>}
          </div>
        ) : (
          <div className="pages">
            {/* o terminal fica sempre montado para não perder o que já foi escrito; fora da página ele só não transmite runs de terceiros */}
            <div className={cx('page term-page', !onTerm && 'hidden')}>
              <div className="msel" role="tablist" aria-label="Máquina do terminal">
                {props.state.machines.map((m) => {
                  const i = props.state.idle[m.name], busy = i?.state === 'BUSY' || props.state.runs.some((r) => r.session === m.name && r.status === 'running');
                  return (
                    <a key={m.name} role="tab" aria-selected={sel.name === m.name} href={href('terminal', m.name)} className={cx('msel-i', sel.name === m.name && 'on', busy ? 'busy' : i ? 'idle' : 'unk')}>
                      <i /><b>{m.name}</b><span className={cx('hw sm', isGpu(m) && 'gpu')}>{m.hardware}</span>
                    </a>
                  );
                })}
                {!props.state.machines.length && <span className="msel-none">Nenhuma máquina ligada. <button className="btn sm" onClick={actions.newMachine}>+ Ligar máquina</button></span>}
              </div>
              <TerminalPane state={props.state} sel={sel.name} quietSel={sel.quiet} active={onTerm} refresh={refresh} />
            </div>
            {page === 'geral' && <Overview {...props} />}
            {page === 'maquinas' && <Machines {...props} />}
            {page === 'grupos' && <Groups {...props} />}
            {page === 'runs' && (route.arg ? <RunDetail {...props} id={route.arg} /> : <Runs {...props} filter={filter} setFilter={setFilter} query={query} setQuery={setQuery} />)}
            {page === 'custos' && <Costs {...props} />}
            {page === 'atividade' && <Activity {...props} />}
            {page === 'ajustes' && <Settings {...props} />}
          </div>
        )}
      </div>
      {dialog === 'machine' && state && <NewMachineDialog state={state} onClose={() => setDialog(null)} refresh={refresh} />}
      {dialog === 'group' && state && <NewGroupDialog state={state} onClose={() => setDialog(null)} refresh={refresh} />}
      {confirm && <Confirm spec={confirm} onClose={() => setConfirm(null)} />}
      <Toasts />
    </div>
  );
}

function Offline({ lastOk, retry }: { lastOk: number; retry: () => void }) {
  useTick(1000);
  const s = Math.max(0, Math.floor((Date.now() - lastOk) / 1000));
  return (
    <div className="banner down"><b>SERVIDOR FORA DO AR</b>
      <span>Sem resposta há {s}s. Os dados abaixo estão congelados e as ações não vão funcionar; tentando reconectar a cada 2,5 s.</span>
      <button className="btn sm" onClick={retry}>Tentar agora</button></div>
  );
}
