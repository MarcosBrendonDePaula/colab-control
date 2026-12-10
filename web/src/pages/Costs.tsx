import { useMemo } from 'react';
import { Bars, Chart, type Pt } from '../components/Chart';
import { approxCost, autonomy, cx, hhmm, isGpu, num } from '../format';
import { href } from '../router';
import type { PageProps } from './ctx';

const H = 3600e3, GAP = 6 * 60e3;

/** Integra o gasto (CU/h × tempo) por balde; buracos de coleta não contam. */
function integrate(P: [number, number, number][], bucket: (t: number) => string) {
  const out = new Map<string, { cu: number; ms: number }>();
  for (let i = 1; i < P.length; i++) {
    const dt = P[i][0] - P[i - 1][0];
    if (dt <= 0 || dt > GAP) continue;
    const k = bucket(P[i - 1][0]), o = out.get(k) ?? { cu: 0, ms: 0 };
    o.cu += (P[i - 1][1] * dt) / H; o.ms += dt; out.set(k, o);
  }
  return out;
}

export function Costs({ state: s }: PageProps) {
  const P = s.usage.points;
  const rate = Number(s.rate || 0), bal = Number(s.balance || 0), lim = s.config.rateAlert;
  const d = useMemo(() => {
    const ratePts: Pt[] = P.map((p) => [p[0], p[1]]), balPts: Pt[] = P.map((p) => [p[0], p[2]]);
    const all = integrate(P, () => 'x').get('x') ?? { cu: 0, ms: 0 };
    const avg = all.ms > 0 ? all.cu / (all.ms / H) : 0;
    const now = P.length ? P[P.length - 1][0] : Date.now();
    const hourKey = (t: number) => String(Math.floor(t / H));
    const byHour = integrate(P, hourKey);
    const bars = Array.from({ length: 24 }, (_, i) => {
      const t = (Math.floor(now / H) - 23 + i) * H, o = byHour.get(hourKey(t));
      return { label: hhmm(t), value: o?.cu ?? 0, partial: !!o && o.ms < 50 * 60e3 };
    });
    const dayKey = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const days = [...integrate(P, dayKey)].map(([day, o]) => ({ day, cu: o.cu, hours: o.ms / H }));
    return { ratePts, balPts, avg, covered: all.ms / H, total: all.cu, bars, days, today: dayKey(Date.now()) };
  }, [P]);
  const est = s.machines.reduce((a, m) => a + (approxCost(m) ?? 0), 0);
  const over = lim > 0 && rate > lim;
  return (
    <div className="page">
      <div className="tiles">
        <div className={cx('tile', over ? 'alert' : rate > 0 && 'burn')}><span className="lbl">Gasto agora</span><b>{num(rate)}<small>CU/h</small></b><span className="sub">{lim > 0 ? `limite de alerta ${num(lim, 0)} CU/h` : 'sem limite de alerta'}</span></div>
        <div className="tile"><span className="lbl">Média no período</span><b>{num(d.avg)}<small>CU/h</small></b><span className="sub">{d.covered > 0 ? `${num(d.covered, 1)} h de dados nas últimas 24 h` : 'sem dados ainda'}</span></div>
        <div className="tile"><span className="lbl">Gasto hoje</span><b>{num(s.usage.today)}<small>CU</small></b><span className="sub">desde a meia-noite</span></div>
        <div className="tile"><span className="lbl">Saldo</span><b>{num(bal)}<small>CU</small></b><span className="sub">compute units restantes</span></div>
        <div className="tile"><span className="lbl">Autonomia</span><b>{rate > 0 ? autonomy(bal / rate) : '∞'}</b>
          <span className="sub">{rate > 0 ? 'no ritmo de agora' : 'sem gasto agora'}{d.avg > 0 ? ` · ${autonomy(bal / d.avg)} na média` : ''}</span></div>
      </div>

      <div className="cost-grid">
        <section className="panel span2">
          <header className="panel-h"><h2>Gasto por hora</h2><span className="panel-c">CU/h · últimas 24 h{lim > 0 ? ' · linha tracejada = limite de alerta' : ''}</span></header>
          <div className="panel-b"><Chart points={d.ratePts} height={210} limit={lim} unit="CU/h" label="Gasto em CU por hora nas últimas 24 horas"
            extra={(i) => `saldo ${num(P.filter((p) => p[0] >= P[P.length - 1][0] - 24 * H)[i]?.[2])}`} /></div>
        </section>

        <section className="panel">
          <header className="panel-h"><h2>Saldo</h2><span className="panel-c">CU · últimas 24 h</span></header>
          <div className="panel-b"><Chart points={d.balPts} height={170} tone="ice" step={false} zero={false} unit="CU" label="Saldo de compute units nas últimas 24 horas" /></div>
        </section>

        <section className="panel">
          <header className="panel-h"><h2>CU gastos em cada hora</h2><span className="panel-c">integral do gasto · 24 h</span></header>
          <div className="panel-b"><Bars bars={d.bars} height={170} unit="CU" label="CU gastos por hora nas últimas 24 horas" /></div>
        </section>

        <section className="panel">
          <header className="panel-h"><h2>Por dia</h2><span className="panel-c">só o que o painel registrou</span></header>
          <div className="trows">
            <div className="trow head"><span>dia</span><span>registrado</span><span>CU</span></div>
            {d.days.map((x) => (
              <div className="trow" key={x.day}><span>{x.day}{x.day === d.today ? ' (hoje)' : ''}</span><span>{num(x.hours, 1)} h</span><span><b>{num(x.cu)}</b></span></div>
            ))}
            {!d.days.length && <div className="trow"><span className="mut">coletando dados…</span></div>}
            <div className="trow foot"><span>hoje, segundo o servidor</span><span /><span><b>{num(s.usage.today)}</b></span></div>
          </div>
          <p className="panel-n">O servidor guarda só as últimas 24 h de amostras, e só enquanto está no ar: dias anteriores não aparecem e horas sem coleta ficam de fora.</p>
        </section>

        <section className="panel">
          <header className="panel-h"><h2>Por máquina</h2><span className="panel-c">estimativa pela tabela de preços</span><a className="more" href={href('maquinas')}>máquinas →</a></header>
          <div className="trows">
            <div className="trow head"><span>máquina</span><span>tipo</span><span>CU/h</span></div>
            {s.machines.map((m) => { const c = approxCost(m); return (
              <div className="trow" key={m.name}><span>{m.name}</span><span><span className={cx('hw sm', isGpu(m) && 'gpu')}>{m.hardware}</span> {m.shape}</span><span>{c == null ? 'n/d' : <b>~{num(c, c < 1 ? 1 : 0)}</b>}</span></div>
            ); })}
            {!s.machines.length && <div className="trow"><span className="mut">nenhuma máquina ligada</span></div>}
            <div className="trow foot"><span>soma estimada</span><span /><span><b>~{num(est, 1)}</b></span></div>
            <div className="trow foot"><span>medido agora</span><span /><span><b>{num(rate)}</b></span></div>
          </div>
          <p className="panel-n">Preços aproximados: CPU ~0,1 · high-mem ~0,2 · T4 ~2 · L4 ~5 · A100 ~12 CU/h. O valor medido vem da conta e é o que vale.</p>
        </section>
      </div>
    </div>
  );
}
