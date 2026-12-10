import type { Machine } from '../api';
import { MachineCard, costText } from '../components/MachineCard';
import { BootCard, bootOps } from '../components/OpProgress';
import { approxCost, num, plural } from '../format';
import { href } from '../router';
import { indexes, type PageProps } from './ctx';

/** Frota detalhada: por grupo e avulsas, com custo estimado e contagem até o auto-desligamento. */
export function Machines({ state: s, actions }: PageProps) {
  const { running, pending, byName, grouped } = indexes(s);
  const loose = s.machines.filter((m) => !grouped.has(m.name));
  const booting = bootOps(s);
  const est = s.machines.reduce((a, m) => a + (approxCost(m) ?? 0), 0);
  const card = (m: Machine) => (
    <MachineCard key={m.name} m={m} state={s} run={running.get(m.name)} op={pending.get(m.name)}
      onOpen={actions.openTerminal} onKeep={actions.keep} onStop={actions.stop} />
  );
  const sum = (ms: Machine[]) => costText(ms.reduce((a, m) => a + (approxCost(m) ?? 0), 0));
  return (
    <div className="page">
      <div className="page-h">
        <p>{s.machines.length
          ? <>{plural(s.machines.length, 'máquina ligada', 'máquinas ligadas')} · custo estimado <b>~{num(est, 1)} CU/h</b> · medido agora <b>{num(s.rate)} CU/h</b></>
          : 'Nenhuma máquina ligada: nada está gastando CU.'}
          {s.config.autoStop ? <> · ociosas desligam após <b>{s.config.idleMin} min</b></> : <> · <b className="warn">auto-desligar desativado</b></>}</p>
        <div className="page-a"><button className="btn primary" onClick={actions.newMachine}>+ Ligar máquina</button><button className="btn" onClick={actions.newGroup}>+ Criar grupo</button></div>
      </div>

      {!s.machines.length && !booting.length && (
        <div className="empty big"><b>Frota vazia</b>
          <span>Ligue uma máquina avulsa (CPU, T4, L4…) ou crie um grupo com várias de uma vez. A conta costuma aceitar ~4 sessões simultâneas e só 1 L4.</span></div>
      )}

      {booting.length > 0 && (
        <section className="msec">
          <header className="msec-h"><span className="tag amber">PREPARANDO</span><h2>Ligando agora</h2>
            <span className="msec-c">{booting.filter((o) => o.status === 'running').length} em andamento · o progresso é estimado pelo tempo típico</span></header>
          <div className="cards">{booting.map((o) => <BootCard key={o.id} op={o} />)}</div>
        </section>
      )}

      {s.groups.map((g) => {
        const ms = g.members.map((x) => byName.get(x.name)).filter((m): m is Machine => !!m);
        const dead = g.members.filter((x) => !byName.has(x.name));
        if (!ms.length && !dead.some((x) => x.alive)) return null;
        return (
          <section className="msec" key={g.name}>
            <header className="msec-h"><span className="tag">GRUPO</span><h2>{g.name}</h2>
              <span className="msec-c">{ms.length}/{g.members.length} vivas · {sum(ms)}{g.owner ? ` · dono ${g.owner}` : ''}</span>
              <a className="more" href={href('grupos')}>ver grupo →</a></header>
            <div className="cards">
              {ms.map(card)}
              {dead.map((x) => <div className={`ghost ${x.alive ? 'booting' : ''}`} key={x.name}><b>{x.name}</b><span>{x.spec}</span><em>{x.alive ? 'iniciando…' : 'desligada'}</em></div>)}
            </div>
          </section>
        );
      })}

      {loose.length > 0 && (
        <section className="msec">
          <header className="msec-h"><span className="tag ghosted">AVULSAS</span><h2>Sem grupo</h2><span className="msec-c">{plural(loose.length, 'máquina', 'máquinas')} · {sum(loose)}</span></header>
          <div className="cards">
            {loose.map(card)}
          </div>
        </section>
      )}
    </div>
  );
}
