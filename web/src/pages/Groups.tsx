import { ago, approxCost, cx, dur, isGpu, num, runTitle } from '../format';
import { href } from '../router';
import { BootCard, OpBar, OpStage } from '../components/OpProgress';
import { indexes, type PageProps } from './ctx';

/** Grupos: conjuntos de máquinas criados para um propósito, com dono. */
export function Groups({ state: s, actions }: PageProps) {
  const { running, pending, byName } = indexes(s);
  // grupos em criação (ou que falharam há pouco) que ainda não aparecem em groups[]
  const now = Date.now();
  const creating = s.ops.filter((o) => o.kind === 'group-create' && !s.groups.some((g) => g.name === o.target)
    && (o.status === 'running' || (o.status === 'fail' && now - (o.updated ?? o.at) < 5 * 60e3)));
  return (
    <div className="page">
      <div className="page-h">
        <p>Um grupo liga várias máquinas de uma vez (<code>&lt;grupo&gt;-1</code>, <code>&lt;grupo&gt;-2</code>…) para um propósito, com dono identificado. Desligar o grupo encerra só as máquinas dele.</p>
        <div className="page-a"><button className="btn primary" onClick={actions.newGroup}>+ Criar grupo</button></div>
      </div>

      {creating.map((o) => (
        <section className="gcard making" key={o.id}><BootCard op={o} /></section>
      ))}

      {!s.groups.length && !creating.length && (
        <div className="empty big"><b>Nenhum grupo</b>
          <span>Crie um grupo para rodar a mesma tarefa em paralelo, por exemplo <code>1 L4 + 2 high-mem</code> para uma suíte de testes dividida em partes.</span>
          <div className="empty-a"><button className="btn primary" onClick={actions.newGroup}>+ Criar grupo</button></div></div>
      )}

      {s.groups.map((g) => {
        const alive = g.members.filter((m) => m.alive || byName.has(m.name)).length;
        const op = pending.get(g.name);
        const cost = g.members.reduce((a, mb) => { const m = byName.get(mb.name); return a + (m ? approxCost(m) ?? 0 : 0); }, 0);
        return (
          <section className={cx('gcard', alive === 0 && 'dead')} key={g.name}>
            <header className="gcard-h">
              <div className="gcard-t">
                <span className="tag">GRUPO</span><h2>{g.name}</h2>
                <span className="pips" title={`${alive} de ${g.members.length} máquinas vivas`}>
                  {g.members.map((m) => <i key={m.name} className={cx((m.alive || byName.has(m.name)) && 'on')} />)}<em>{alive}/{g.members.length} vivas</em>
                </span>
              </div>
              <p className="gcard-p">{g.purpose || <span className="mut">sem propósito informado</span>}</p>
              <dl className="facts">
                <div><dt>dono</dt><dd>{g.owner || '—'}</dd></div>
                <div><dt>criado</dt><dd>{g.created > 0 ? ago(g.created) : '—'}</dd></div>
                <div><dt>composição</dt><dd>{g.members.map((m) => m.spec).join(' · ') || '—'}</dd></div>
                <div><dt>custo estimado</dt><dd>~{num(cost, 1)} CU/h</dd></div>
              </dl>
              <div className="gcard-a">
                {op ? <span className="working">{op.kind === 'group-down' ? 'desligando…' : 'criando…'}</span>
                  : alive > 0 ? <button className="btn danger" onClick={() => actions.groupDown(g)}>Desligar grupo</button>
                  : <span className="mut">todas desligadas</span>}
              </div>
            </header>
            {op?.kind === 'group-create' && <div className="gcard-prog"><OpStage op={op} /><OpBar op={op} /></div>}
            <div className="gtable">
              <div className="gt-h"><span>máquina</span><span>pedido</span><span>hardware</span><span>estado</span><span>comando atual</span><span /></div>
              {g.members.map((mb) => {
                const m = byName.get(mb.name), i = s.idle[mb.name], run = running.get(mb.name), busy = i?.state === 'BUSY' || !!run;
                return (
                  <div className={cx('gt-r', !m ? 'off' : busy ? 'busy' : 'idle')} key={mb.name}>
                    <span className="gt-n"><i />{mb.name}</span>
                    <span>{mb.spec}</span>
                    <span>{m ? <span className={cx('hw sm', isGpu(m) && 'gpu')}>{m.hardware}</span> : '—'}</span>
                    <span className="gt-s">{!m ? (mb.alive ? 'iniciando…' : 'desligada') : busy ? 'OCUPADA' : i ? `OCIOSA ${dur(i.idleSecs)}${!i.keep && i.stopIn != null ? ` · desliga em ${dur(i.stopIn)}` : i.keep ? ' · mantida' : ''}` : 'verificando…'}</span>
                    <span className="gt-c">{run ? <>▸ {runTitle(run)} <em>{dur(run.secs)}</em></> : m && busy ? 'por fora da skill · sem saída' : '—'}</span>
                    <span className="gt-a">{m && <a className="more" href={href('terminal', m.name)}>terminal →</a>}</span>
                  </div>
                );
              })}
              {!g.members.length && <div className="gt-r off"><span className="gt-s">{op ? 'criando máquinas…' : 'sem máquinas'}</span></div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
