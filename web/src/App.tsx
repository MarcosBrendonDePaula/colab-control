import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Group, type Run } from './api';
import { useColabState, useMedia, useTick } from './hooks';
import { cx, num, runTitle } from './format';
import { toast } from './toast';
import { TopBar } from './components/TopBar';
import { Fleet } from './components/Fleet';
import { TerminalPane } from './components/TerminalPane';
import { RunsPane, type RunFilter } from './components/RunsPane';
import { EventsPane, OpsPane, Toasts } from './components/Side';
import { NewGroupDialog, NewMachineDialog } from './components/Dialogs';
import { Confirm, type ConfirmSpec } from './components/Modal';
import { UpdateBar } from './components/UpdateBar';

type Tab = 'term' | 'hist' | 'act';
const hashName = () => decodeURIComponent(location.hash.slice(1));

export function App() {
  const { state, conn, lastOk, refresh } = useColabState();
  const [sel, setSel] = useState<{ name: string | null; quiet: boolean }>({ name: null, quiet: true });
  const [tab, setTab] = useState<Tab>('term');
  const [filter, setFilter] = useState<RunFilter>('all');
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [dialog, setDialog] = useState<'machine' | 'group' | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const rail = useMedia('(min-width: 1440px)'); // trilho lateral de atividade; abaixo disso vira aba
  const view: Tab = rail && tab === 'act' ? 'term' : tab;

  // seleção: #nome na URL > primeira máquina; "#-" abre sem nenhuma selecionada
  useEffect(() => {
    if (!state) return;
    const has = (n: string | null) => !!n && state.machines.some((m) => m.name === n);
    if (sel.name && !has(sel.name)) { setSel({ name: null, quiet: true }); return; }
    if (sel.name) return;
    const h = hashName();
    if (has(h)) setSel({ name: h, quiet: true });
    else if (h !== '-' && state.machines[0]) setSel({ name: state.machines[0].name, quiet: true });
  }, [state, sel.name]);

  const select = useCallback((name: string) => {
    setSel((s) => (s.name === name ? s : { name, quiet: false }));
    history.replaceState(null, '', '#' + encodeURIComponent(name));
    setTab('term');
  }, []);

  const act = useCallback(async (path: string, body: unknown, ok: string) => {
    try { await api(path, body); toast.ok(ok); } catch (e) { toast.err(e); }
    refresh();
  }, [refresh]);

  const onKeep = (name: string, on: boolean) => act('keep', { name, on }, on ? `${name} não vai desligar sozinha` : `${name} volta a desligar quando ociosa`);
  const onStop = (name: string) => {
    const run = state?.runs.find((r) => r.session === name && r.status === 'running');
    setConfirm({
      title: `Desligar ${name}?`, action: 'Desligar máquina',
      body: <><p>A máquina <b>{name}</b> será encerrada. Tudo que estiver nela (arquivos, processos) será perdido.</p>
        {run && <p className="warn-p">Há um comando rodando nela agora: <code>{runTitle(run)}</code></p>}</>,
      run: () => act('stop', { name }, `Desligando ${name}…`),
    });
  };
  const onGroupDown = (g: Group) => {
    const alive = g.members.filter((m) => m.alive);
    setConfirm({
      title: `Desligar o grupo ${g.name}?`, action: 'Desligar grupo',
      body: <><p>Todas as máquinas do grupo <b>{g.name}</b>{g.owner ? <> (dono: <b>{g.owner}</b>)</> : null} serão encerradas e o que estiver nelas será perdido.</p>
        <p className="mono-p">{alive.map((m) => m.name).join(' · ') || 'nenhuma máquina viva'}</p></>,
      run: () => act('group/down', { name: g.name }, `Desligando o grupo ${g.name}…`),
    });
  };
  const onKill = (r: Run) => setConfirm({
    title: 'Parar este comando?', action: 'Parar comando',
    body: <><p>O comando em <b>{r.session}</b> será interrompido e o kernel da VM reiniciado. Ele pode ter sido iniciado por outro agente.</p>
      <p className="mono-p">{runTitle(r)}</p></>,
    run: () => act('kill', { id: r.id }, 'Comando interrompido'),
  });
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
  const startUpdate = () => setConfirm({
    title: `Atualizar para ${upd?.latest ?? 'a nova versão'}?`, action: 'Atualizar agora',
    body: <><p>O servidor baixa a versão nova e reinicia sozinho. O painel fica alguns segundos sem resposta e esta página recarrega quando ele voltar.</p>
      {runningN > 0 && <p className="warn-p">Há {runningN} comando{runningN === 1 ? '' : 's'} rodando; a transmissão da saída pode ser interrompida durante o reinício.</p>}</>,
    run: async () => {
      try { await api('update', {}); setUpdating(true); refresh(); } catch (e) { toast.err(e); }
    },
  });
  const checkUpdate = () => act('update/check', {}, 'Verificando se há versão nova…');
  const dismissUpdate = () => { const v = upd?.latest ?? ''; sessionStorage.setItem('colab-control.upd-dismissed', v); setDismissed(v); };

  const toggle = useCallback((id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);

  const machineNames = useMemo(() => new Set(state?.machines.map((m) => m.name)), [state?.machines]);
  const rate = Number(state?.rate || 0), limit = state?.config.rateAlert ?? 0, over = limit > 0 && rate > limit;
  const down = conn === 'down';

  return (
    <div className={cx('app', down && 'stale')}>
      <TopBar state={state} conn={conn} lastOk={lastOk} refresh={refresh} onCheckUpdate={checkUpdate} />
      {upd && <UpdateBar upd={upd} updating={updating} conn={conn} onUpdate={startUpdate} onDismiss={dismissUpdate} dismissed={dismissed === (upd.latest ?? '')} />}
      {down && state && !updating && <Offline lastOk={lastOk} retry={refresh} />}
      {over && !down && (
        <div className="banner alert"><b>GASTO ALTO</b>
          <span>{num(rate)} CU/h está acima do limite de {num(limit, 0)} CU/h — veja se todas as máquinas ligadas são necessárias.</span></div>
      )}
      {!state ? (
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
        <div className={cx('body', rail && 'with-rail')}>
          <Fleet state={state} sel={sel.name} onSelect={select} onKeep={onKeep} onStop={onStop} onGroupDown={onGroupDown}
            onNewMachine={() => setDialog('machine')} onNewGroup={() => setDialog('group')} />
          <main className="main">
            <div className="tabs" role="tablist">
              <span className="sec-n">02</span>
              <button role="tab" aria-selected={view === 'term'} className={cx('tab', view === 'term' && 'on')} onClick={() => setTab('term')}>Terminal{sel.name && <em>{sel.name}</em>}</button>
              <button role="tab" aria-selected={view === 'hist'} className={cx('tab', view === 'hist' && 'on')} onClick={() => setTab('hist')}>
                Histórico<span className={cx('cnt', runningN > 0 && 'run')}>{runningN > 0 ? `${runningN} rodando` : state.runs.length}</span></button>
              {!rail && <button role="tab" aria-selected={view === 'act'} className={cx('tab', view === 'act' && 'on')} onClick={() => setTab('act')}>Atividade<span className="cnt">{state.events.length}</span></button>}
            </div>
            <div className={cx('view', view === 'term' && 'on')}>
              <TerminalPane state={state} sel={sel.name} quietSel={sel.quiet} active={view === 'term'} refresh={refresh} />
            </div>
            {view === 'hist' && (
              <div className="view on">
                <RunsPane runs={state.runs} filter={filter} setFilter={setFilter} open={open} toggle={toggle} onKill={onKill} onSelect={select} machines={machineNames} />
              </div>
            )}
            {view === 'act' && !rail && (
              <div className="view on split">
                <div className="pane"><div className="sec-h"><h2>Atividade</h2><span className="sec-c">{state.events.length} eventos</span></div><EventsPane events={state.events} /></div>
                <div className="pane ops-pane"><div className="sec-h"><h2>Operações recentes</h2></div><OpsPane ops={state.ops} /></div>
              </div>
            )}
          </main>
          {rail && (
            <aside className="rail">
              <div className="sec-h"><span className="sec-n">03</span><h2>Atividade</h2><span className="sec-c">{state.events.length} eventos</span></div>
              <EventsPane events={state.events} />
              <div className="sec-h"><span className="sec-n">04</span><h2>Operações</h2><span className="sec-c">recentes</span></div>
              <OpsPane ops={state.ops} />
            </aside>
          )}
        </div>
      )}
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
