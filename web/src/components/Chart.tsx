import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cx, hhmm, num } from '../format';

export type Pt = [number, number];
interface Props {
  points: Pt[];
  height?: number;
  tone?: 'amber' | 'ice' | 'lime';
  /** degraus (valor constante entre amostras) ou linha reta entre pontos */
  step?: boolean;
  /** linha tracejada de limite */
  limit?: number;
  unit?: string;
  /** sem eixos nem leitura: miniatura */
  bare?: boolean;
  /** o eixo Y começa em zero (gasto) ou acompanha a faixa dos dados (saldo) */
  zero?: boolean;
  label: string;
  /** texto extra na leitura ao passar o mouse */
  extra?: (i: number) => string;
}

const DAY = 24 * 3600e3, GAP = 6 * 60e3;

/** Série temporal das últimas 24 h. Buracos na coleta (servidor parado) interrompem a linha em vez de inventar dados. */
export function Chart({ points, height = 160, tone = 'amber', step = true, limit = 0, unit = '', bare, zero = true, label, extra }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const AX = bare ? 0 : 16, H = height - AX, PAD = bare ? 2 : 8;
  const g = useMemo(() => {
    if (points.length < 2 || w < 40) return null;
    const t1 = points[points.length - 1][0];
    const P = points.filter((p) => p[0] >= t1 - DAY);
    if (P.length < 2) return null;
    // janela: do primeiro dado até agora (máx. 24 h, mín. 30 min) para não desenhar um dia inteiro vazio
    const span = Math.min(DAY, Math.max(30 * 60e3, t1 - P[0][0])), t0 = t1 - span;
    const vals = P.map((p) => p[1]), peak = Math.max(...vals), low = Math.min(...vals);
    const showLimit = limit > 0 && limit <= Math.max(peak, 0.01) * 2.5;
    let lo = zero ? 0 : low, hi = Math.max(peak, showLimit ? limit : 0);
    if (hi - lo < 1e-6) { hi = lo + (zero ? 0.05 : 1); }
    const padV = (hi - lo) * 0.1; hi += padV; if (!zero) lo -= padV;
    const x = (t: number) => ((t - t0) / span) * w, y = (v: number) => H - PAD - ((v - lo) / (hi - lo)) * (H - PAD * 2);
    let line = '', area = '', seg = 0;
    const close = (i: number) => { area += `L${x(P[i][0]).toFixed(1)},${H} L${x(P[seg][0]).toFixed(1)},${H} Z `; };
    P.forEach((p, i) => {
      const px = x(p[0]).toFixed(1), py = y(p[1]).toFixed(1);
      if (i === 0 || p[0] - P[i - 1][0] > GAP) {
        if (i > 0) close(i - 1);
        seg = i; line += `M${px},${py} `; area += `M${px},${py} `;
      } else {
        const s = step ? `L${px},${y(P[i - 1][1]).toFixed(1)} L${px},${py} ` : `L${px},${py} `;
        line += s; area += s;
      }
    });
    close(P.length - 1);
    const stepT = span <= 3600e3 ? 15 * 60e3 : span <= 6 * 3600e3 ? 3600e3 : span <= 12 * 3600e3 ? 2 * 3600e3 : 4 * 3600e3;
    const off = new Date(t0).getTimezoneOffset() * 60e3, ticks: { x: number; label: string }[] = [];
    for (let t = Math.ceil((t0 - off) / stepT) * stepT + off; t < t1; t += stepT) if (x(t) > 18 && x(t) < w - 20) ticks.push({ x: x(t), label: hhmm(t) });
    return { P, x, y, line, area, peak, low, ticks, limitY: showLimit ? y(limit) : null, hi, lo };
  }, [points, limit, w, H, PAD, step, zero]);

  const hp = g && hover != null ? g.P[hover] : null;
  const onMove = (e: React.MouseEvent) => {
    if (!g) return;
    const mx = e.clientX - box.current!.getBoundingClientRect().left;
    let best = 0, bd = Infinity;
    g.P.forEach((p, i) => { const d = Math.abs(g.x(p[0]) - mx); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  };
  return (
    <div className={cx('chart', tone, bare && 'bare')} ref={box} style={{ height }} onMouseMove={bare ? undefined : onMove} onMouseLeave={() => setHover(null)}>
      {g ? (
        <>
          <svg width={w} height={height} role="img" aria-label={label}>
            {!bare && [0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={w} y1={PAD + (H - PAD * 2) * f} y2={PAD + (H - PAD * 2) * f} className="grid" />)}
            {!bare && g.ticks.map((t) => <g key={t.label + t.x}><line x1={t.x} x2={t.x} y1={0} y2={H} className="grid" /><text x={t.x} y={height - 3} textAnchor="middle" className="tick-t">{t.label}</text></g>)}
            <path d={g.area} className="area" />
            <path d={g.line} className="line" />
            {g.limitY != null && <line x1={0} x2={w} y1={g.limitY} y2={g.limitY} className="limit" />}
            {hp && <><line x1={g.x(hp[0])} x2={g.x(hp[0])} y1={0} y2={H} className="cross" /><circle cx={g.x(hp[0])} cy={g.y(hp[1])} r={3.5} className="dot" /></>}
            <line x1={0} x2={w} y1={H - 0.5} y2={H - 0.5} className="base" />
          </svg>
          {!bare && (
            <div className="chart-read">
              {hp ? <b>{hhmm(hp[0])} · {num(hp[1])} {unit}{extra && hover != null ? ` · ${extra(hover)}` : ''}</b>
                : <span>{zero ? `pico ${num(g.peak)} ${unit}` : `${num(g.low)} – ${num(g.peak)} ${unit}`}{g.limitY != null ? ` · limite ${num(limit, 0)}` : ''}</span>}
            </div>
          )}
        </>
      ) : <span className="chart-empty">{bare ? '' : 'coletando dados…'}</span>}
    </div>
  );
}

interface BarsProps { bars: { label: string; value: number; partial?: boolean }[]; height?: number; unit?: string; label: string }

/** Barras simples (gasto por hora). */
export function Bars({ bars, height = 130, unit = '', label }: BarsProps) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0.01, ...bars.map((b) => b.value));
  const hb = hover != null ? bars[hover] : null;
  return (
    <div className="bars" style={{ height }} role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
      <div className="chart-read">{hb ? <b>{hb.label} · {num(hb.value)} {unit}{hb.partial ? ' (parcial)' : ''}</b> : <span>maior hora {num(max)} {unit}</span>}</div>
      <div className="bars-b">
        {bars.map((b, i) => (
          <div key={b.label} className={cx('bar-c', hover === i && 'on')} onMouseEnter={() => setHover(i)}>
            <i style={{ height: `${Math.max(b.value > 0 ? 3 : 0, (b.value / max) * 100)}%` }} className={cx(b.partial && 'partial')} />
            {(i % 3 === 0 || i === bars.length - 1) && <em>{b.label.slice(0, 2)}h</em>}
          </div>
        ))}
      </div>
    </div>
  );
}
