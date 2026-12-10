import { useMemo } from 'react';
import { Chart, type Pt } from '../components/Chart';
import { EventsPane } from '../components/Side';
import { BootCard, bootOps } from '../components/OpProgress';
import { RUN_LABEL, approxCost, autonomy, cx, dur, isGpu, num, plural, runState, runTitle } from '../format';
import { href } from '../router';
import { indexes, type PageProps } from './ctx';

/** O essencial num relance: quanto está gastando, o que cada máquina faz e o que pede atenção. */
export function Overview({ state: s, alerts, actions }: PageProps) {
  const { running } = indexes(s);
  const rate = Number(s.rate || 0), bal = Number(s.balance || 0), lim = s.config.rateAlert, over = lim > 0 && rate > lim;
  const ratePts = useMemo<Pt[]>(() => s.usage.points.map((p) => [p[0], p[1]]), [s.usage.points]);
  const fails = s.runs.filter((r) => { const st = runState(r); return st === 'fail' || st === 'conn' || st === 'lost'; }).slice(0, 6);
  const busy = s.machines.filter((m) => s.idle[m.name]?.state === 'BUSY' || running.has(m.name)).length;
  const booting = bootOps(s);
  const est = s.machines.reduce((a, m) => a + (approxCost(m) ?? 0), 0);
  return (
    <div className="page ov">
      <section className={cx('hero', over && 'alert')}>
        <div className="hero-main">
          <span className="lbl">Gasto agora</span>
          <div className="hero-v">{num(rate)}<small>CU/h</small></div>
          <span className="sub">{over ? `acima do limite de ${num(lim, 0)} CU/h` : rate > 0 ? (lim > 0 ? `dentro do limite de ${num(lim, 0)} CU/h` : 'sem limite de alerta definido') : 'nada está gastando agora'}</span>
        </div>
        <a className="hero-chart" href={href('custos')} title="Abrir Custos">
          <Chart points={ratePts} height={92} bare limit={lim} label="Gasto em CU por hora nas últimas 24 horas" />
          <span className="sub">CU/h nas últimas 24 h →</span>
        </a>
        <div className="hero-k"><span className="lbl">Hoje</span><b>{num(s.usage.today)}<small>CU</small></b><span className="sub">desde a meia-noite</span></div>
        <div className="hero-k"><span className="lbl">Saldo</span><b>{num(bal)}<small>CU</small></b><span className="sub">compute units</span></div>
        <div className="hero-k"><span className="lbl">Autonomia</span><b>{rate > 0 ? autonomy(bal / rate) : '∞'}</b><span className="sub">{rate > 0 ? 'neste ritmo' : 'sem gasto agora'}</span></div>
      </section>

      <div className="ov-grid">
        <section className="panel">
          <header className="panel-h"><h2>Máquinas ligadas</h2>
            <span className="panel-c">{s.machines.length ? `${plural(busy, 'ocupada', 'ocupadas')} de ${s.machines.length} · ~${num(est, 1)} CU/h estimado` : ''}</span>
            <a className="more" href={href('maquinas')}>gerenciar →</a></header>
          {!s.machines.length && !booting.length ? (
            <div className="empty"><b>Nenhuma máquina ligada</b><span>Nada está gastando CU agora.</span>
              <div className="empty-a"><button className="btn primary" onClick={actions.newMachine}>+ Ligar máquina</button><button className="btn" onClick={actions.newGroup}>+ Criar grupo</button></div></div>
          ) : (
            <div className="mrows">
              {booting.map((o) => <BootCard key={o.id} op={o} row />)}
              {s.machines.map((m) => {
                const i = s.idle[m.name], run = running.get(m.name), isBusy = i?.state === 'BUSY' || !!run;
                const warn = !isBusy && !i?.keep && i?.stopIn != null && i.stopIn < 300;
                const grp = s.groups.find((g) => g.members.some((x) => x.name === m.name));
                return (
                  <a key={m.name} className={cx('mrow', isBusy ? 'busy' : i ? 'idle' : 'unk', warn && 'warn')} href={href('terminal', m.name)} title="Abrir no terminal">
                    <span className="strip" />
                    <span className="mrow-n"><b>{m.name}</b>{grp && <em>{grp.name}</em>}</span>
                    <span className={cx('hw', isGpu(m) && 'gpu')}>{m.hardware}</span>
                    <span className="mrow-s">{!i && !run ? 'verificando…' : isBusy ? 'OCUPADA' : `OCIOSA ${dur(i!.idleSecs)}`}</span>
                    <span className="mrow-c">
                      {run ? <><i>▸</i>{runTitle(run)}</>
                        : isBusy ? <span className="mut">rodando por fora da skill · sem saída</span>
                        : i?.keep ? <span className="mut">mantida · não desliga sozinha</span>
                        : i?.stopIn != null ? <span className="mut">desliga em <b>{dur(i.stopIn)}</b></span>
                        : <span className="mut">—</span>}
                    </span>
                    <span className="mrow-d">{run ? dur(run.secs) : ''}</span>
                  </a>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel">
          <header className="panel-h"><h2>Atenção</h2><span className="panel-c">{alerts.length ? plural(alerts.length, 'item', 'itens') : ''}</span></header>
          {!alerts.length ? (
            <div className="nominal"><i /><div><b>Tudo nominal</b><span>Sem gasto acima do limite, comandos presos, falhas recentes ou atualização pendente.</span></div></div>
          ) : (
            <div className="alerts">
              {alerts.map((a) => (
                <a key={a.key} className={cx('alert-i', a.level)} href={a.href}>
                  <b>{a.title}</b><span>{a.text}</span>
                </a>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <header className="panel-h"><h2>Falhas recentes</h2><a className="more" href={href('runs')}>todas as execuções →</a></header>
          {!fails.length ? <div className="empty sm"><span>Nenhuma execução falhou.</span></div> : (
            <div className="frows">
              {fails.map((r) => {
                const st = runState(r);
                return (
                  <a key={r.id} className={cx('frow', st)} href={href('runs', r.id)}>
                    <span className="frow-st">{RUN_LABEL[st]}{st === 'fail' && r.rc != null ? ` ${r.rc}` : ''}</span>
                    <span className="frow-s">{r.session}</span>
                    <span className="frow-t"><b>{runTitle(r)}</b><em>{r.summary || r.last || '—'}</em></span>
                    <span className="frow-d">{dur(r.secs)}</span>
                  </a>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel">
          <header className="panel-h"><h2>Últimos eventos</h2><a className="more" href={href('atividade')}>atividade →</a></header>
          <EventsPane events={s.events.slice(-9)} flat />
        </section>
      </div>
    </div>
  );
}
