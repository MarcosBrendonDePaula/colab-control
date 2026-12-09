import type { Group, Machine, Op, Run, State } from '../api';
import { ago, approxCost, cx, dur, isGpu, num, runTitle } from '../format';

interface Props {
  state: State;
  sel: string | null;
  onSelect: (name: string) => void;
  onKeep: (name: string, on: boolean) => void;
  onStop: (name: string) => void;
  onGroupDown: (g: Group) => void;
  onNewMachine: () => void;
  onNewGroup: () => void;
}

export function Fleet(p: Props) {
  const { state: s } = p;
  const byName = new Map(s.machines.map((m) => [m.name, m]));
  const grouped = new Set(s.groups.flatMap((g) => g.members.map((m) => m.name)));
  const loose = s.machines.filter((m) => !grouped.has(m.name));
  const running = new Map<string, Run>();
  for (const r of s.runs) if (r.status === 'running' && !running.has(r.session)) running.set(r.session, r);
  const pending = new Map<string, Op>(); // operações em andamento por alvo
  for (const o of s.ops) if (o.status === 'running' && !pending.has(o.target)) pending.set(o.target, o);
  const booting = s.ops.filter((o) => o.kind === 'new' && o.status === 'running' && !byName.has(o.target) && !grouped.has(o.target));

  const card = (m: Machine) => (
    <MachineCard key={m.name} m={m} state={s} run={running.get(m.name)} op={pending.get(m.name)} selected={p.sel === m.name}
      onSelect={p.onSelect} onKeep={p.onKeep} onStop={p.onStop} />
  );
  const empty = !s.machines.length && !s.groups.length && !booting.length;
  return (
    <aside className="fleet">
      <div className="sec-h">
        <span className="sec-n">01</span><h2>Frota</h2>
        <span className="sec-c">{s.machines.length} ligada{s.machines.length === 1 ? '' : 's'}</span>
      </div>
      <div className="fleet-actions">
        <button className="btn primary" onClick={p.onNewMachine}>+ Máquina</button>
        <button className="btn" onClick={p.onNewGroup}>+ Grupo</button>
      </div>
      <div className="fleet-list">
        {empty && (
          <div className="empty">
            <b>Nenhuma máquina ligada</b>
            <span>Ligue uma máquina avulsa ou crie um grupo para começar. Nada está gastando CU agora.</span>
          </div>
        )}
        {s.groups.map((g) => {
          const alive = g.members.filter((m) => m.alive || byName.has(m.name)).length;
          const op = pending.get(g.name);
          return (
            <section className={cx('group', alive === 0 && 'dead')} key={g.name}>
              <header className="group-h">
                <div className="group-t">
                  <span className="tag">GRUPO</span>
                  <b>{g.name}</b>
                  <span className="pips" title={`${alive} de ${g.members.length} máquinas vivas`}>
                    {g.members.map((m) => <i key={m.name} className={cx((m.alive || byName.has(m.name)) && 'on')} />)}
                    <em>{alive}/{g.members.length} vivas</em>
                  </span>
                </div>
                <div className="group-m">
                  <span className="group-o" title={`dono: ${g.owner || '—'}`}>dono <b>{g.owner || '—'}</b>{g.created > 0 && <> · criado {ago(g.created)}</>}</span>
                  {op ? <span className="working">{op.kind === 'group-down' ? 'desligando…' : 'criando…'}</span>
                    : alive > 0 && <button className="btn danger sm" onClick={() => p.onGroupDown(g)}>Desligar grupo</button>}
                </div>
                {g.purpose && <p className="group-p">{g.purpose}</p>}
              </header>
              <div className="group-b">
                {g.members.map((mb) => {
                  const m = byName.get(mb.name);
                  if (m) return card(m);
                  const boot = pending.get(mb.name) ?? (op?.kind === 'group-create' ? op : undefined);
                  return <div className={cx('ghost', boot && mb.alive !== false && 'booting')} key={mb.name}><b>{mb.name}</b><span>{mb.spec}</span><em>{mb.alive ? 'iniciando…' : 'desligada'}</em></div>;
                })}
                {!g.members.length && <div className="ghost"><em>{op ? 'criando máquinas…' : 'sem máquinas'}</em></div>}
              </div>
            </section>
          );
        })}
        {(loose.length > 0 || booting.length > 0) && (
          <section className="group loose">
            <header className="group-h"><div className="group-t"><span className="tag">AVULSAS</span><span className="pips"><em>{loose.length} máquina{loose.length === 1 ? '' : 's'} sem grupo</em></span></div></header>
            <div className="group-b">
              {loose.map(card)}
              {booting.map((o) => <div className="ghost booting" key={o.id}><b>{o.target}</b><span>{o.detail}</span><em>ligando…</em></div>)}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}

interface CardProps {
  m: Machine; state: State; run?: Run; op?: Op; selected: boolean;
  onSelect: (n: string) => void; onKeep: (n: string, on: boolean) => void; onStop: (n: string) => void;
}

function MachineCard({ m, state, run, op, selected, onSelect, onKeep, onStop }: CardProps) {
  const i = state.idle[m.name];
  const busy = i?.state === 'BUSY' || !!run;
  const stopping = op?.kind === 'stop' || op?.kind === 'group-down';
  const warn = !busy && i?.stopIn != null && i.stopIn < 300;
  const cost = approxCost(m);
  const total = state.config.idleMin * 60;
  const left = i?.stopIn != null && total > 0 ? Math.max(0, Math.min(1, i.stopIn / total)) : null;
  return (
    <div className={cx('mod', selected && 'sel', busy ? 'busy' : i ? 'idle' : 'unk', warn && 'warn', stopping && 'stopping')}
      role="button" tabIndex={0} aria-pressed={selected}
      onClick={() => onSelect(m.name)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onSelect(m.name); }}>
      <span className="strip" />
      <div className="mod-top">
        <span className="mod-name">{m.name}</span>
        <span className={cx('hw', isGpu(m) && 'gpu')}>{m.hardware}</span>
      </div>
      <div className="mod-row">
        <span className="mod-meta">{m.shape}{m.variant && m.variant !== 'DEFAULT' ? ` · ${m.variant}` : ''}{cost != null && <> · <span title="Custo aproximado">~{num(cost, cost < 1 ? 1 : 0)} CU/h</span></>}</span>
        <span className="mod-act">
          {i && <button className={cx('keep', i.keep && 'on')} title={i.keep ? 'Mantida: não desliga sozinha. Clique para liberar.' : 'Manter ligada mesmo ociosa'}
            aria-pressed={i.keep} onClick={(e) => { e.stopPropagation(); onKeep(m.name, !i.keep); }}>{i.keep ? '● mantida' : 'manter'}</button>}
          <button className="off" title="Desligar a máquina" disabled={stopping} onClick={(e) => { e.stopPropagation(); onStop(m.name); }}>desligar</button>
        </span>
      </div>
      {run && <div className="mod-cmd" title={run.cmd}><span>▸</span><b>{runTitle(run)}</b><em>{dur(run.secs)}</em></div>}
      <div className="mod-state">
        {stopping ? <span className="st">DESLIGANDO…</span>
          : !i && !run ? <span className="st unk">verificando atividade…</span>
          : busy ? <><span className="st"><i className="led" />OCUPADA</span>{!run && <span className="st-x" title="O comando não passou pela skill: não há saída para mostrar">por fora da skill · sem saída</span>}</>
          : <><span className="st"><i className="led" />OCIOSA {dur(i!.idleSecs)}</span>
              {i!.keep ? <span className="st-x">mantida · não desliga sozinha</span>
                : i!.stopIn != null ? <span className="st-x cd">desliga em <b>{dur(i!.stopIn)}</b></span>
                : <span className="st-x">auto-desligar desativado</span>}</>}
      </div>
      {!busy && !i?.keep && left != null && <div className="drain" aria-hidden="true"><i style={{ width: `${left * 100}%` }} /></div>}
    </div>
  );
}
