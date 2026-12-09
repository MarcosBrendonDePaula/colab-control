import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, type Config, type State } from '../api';
import type { Conn } from '../hooks';
import { useTick } from '../hooks';
import { cx, hhmm, num } from '../format';
import { toast } from '../toast';

interface Props { state: State | null; conn: Conn; lastOk: number; refresh: () => void; onCheckUpdate: () => void }

export function TopBar({ state, conn, lastOk, refresh, onCheckUpdate }: Props) {
  const s = state;
  const rate = Number(s?.rate || 0), alert = s?.config.rateAlert ?? 0, over = alert > 0 && rate > alert;
  const running = s?.runs.filter((r) => r.status === 'running').length ?? 0;
  const busy = s ? s.machines.filter((m) => s.idle[m.name]?.state === 'BUSY').length : 0;
  const bal = Number(s?.balance || 0);
  const autonomy = s && rate > 0 && bal > 0 ? bal / rate : null;
  return (
    <header className="top">
      <div className="brand">
        <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
          <rect x="1" y="1" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M6 22 L13 10 L19 18 L26 8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />
        </svg>
        <div><b>COLAB</b><span>CONTROL</span>
          {s?.update && (
            <button className={cx('ver', s.update.available && 'new')} onClick={onCheckUpdate}
              title={`Versão ${s.update.current}${s.update.checkedAt ? ` · checada às ${hhmm(s.update.checkedAt)}` : ''} · clique para verificar atualizações`}>
              v{s.update.current.replace(/^v/i, '')}{s.update.available && ' ↑'}
            </button>
          )}
        </div>
      </div>

      <Kpi label="Máquinas" value={s ? String(s.machines.length) : '—'} sub={s ? (s.machines.length ? `${busy} ocupada${busy === 1 ? '' : 's'}` : 'nenhuma ligada') : ''} />
      <Kpi label="Saldo" value={s?.balance ? num(s.balance) : '—'} unit="CU"
        sub={autonomy != null ? `≈ ${autonomy >= 48 ? Math.floor(autonomy / 24) + ' dias' : Math.floor(autonomy) + ' h'} neste ritmo` : s ? 'sem gasto agora' : ''} />
      <Kpi label="Gasto agora" value={s ? num(rate) : '—'} unit="CU/h" tone={over ? 'alert' : rate > 0 ? 'burn' : undefined}
        sub={over ? `acima do limite de ${num(alert, 0)}` : alert > 0 ? `limite ${num(alert, 0)} CU/h` : 'sem limite de alerta'} />
      <Kpi label="Gasto hoje" value={s ? num(s.usage.today) : '—'} unit="CU" sub="desde a meia-noite" />
      <Kpi label="Comandos" value={s ? String(running) : '—'} tone={running ? 'run' : undefined} sub={running ? 'rodando agora' : 'nenhum rodando'} />

      <div className="cell chart-cell">
        <UsageChart points={s?.usage.points ?? []} alert={alert} />
      </div>

      {s && <ConfigCell config={s.config} refresh={refresh} />}
      <Live conn={conn} lastOk={lastOk} />
    </header>
  );
}

function Kpi({ label, value, unit, sub, tone }: { label: string; value: string; unit?: string; sub?: string; tone?: 'alert' | 'burn' | 'run' }) {
  return (
    <div className={cx('cell kpi', tone)}>
      <span className="lbl">{label}</span>
      <span className="val">{value}{unit && <small>{unit}</small>}</span>
      <span className="sub">{sub}</span>
    </div>
  );
}

function Live({ conn, lastOk }: { conn: Conn; lastOk: number }) {
  useTick(1000, conn === 'down');
  const secs = lastOk ? Math.floor((Date.now() - lastOk) / 1000) : null;
  return (
    <div className={cx('cell live', 'c-' + conn)} title={conn === 'live' ? 'Atualizando a cada 2,5 s' : 'Sem resposta do servidor'}>
      <span className="lamp" />
      <span className="live-t">{conn === 'live' ? 'AO VIVO' : conn === 'boot' ? 'CONECTANDO' : 'SEM SINAL'}</span>
      <span className="sub">{conn === 'live' ? 'a cada 2,5 s' : conn === 'down' && secs != null ? `há ${secs}s` : '127.0.0.1'}</span>
    </div>
  );
}

function ConfigCell({ config, refresh }: { config: Config; refresh: () => void }) {
  const [idle, setIdle] = useState(String(config.idleMin));
  const [rate, setRate] = useState(String(config.rateAlert));
  const focus = useRef<string | null>(null);
  useEffect(() => { // acompanha mudanças feitas por outros (skill/agentes) sem atropelar o que está sendo digitado
    if (focus.current !== 'idle') setIdle(String(config.idleMin));
    if (focus.current !== 'rate') setRate(String(config.rateAlert));
  }, [config.idleMin, config.rateAlert]);

  const save = async (patch: Partial<Config>) => {
    try { await api('config', patch); toast.ok('Configuração salva'); refresh(); } catch (e) { toast.err(e); }
  };
  const commitIdle = () => {
    focus.current = null;
    const n = Math.round(Number(idle));
    if (!isFinite(n) || n < 5) { setIdle(String(config.idleMin)); toast.err('O mínimo é 5 minutos.'); return; }
    if (n !== config.idleMin) save({ idleMin: n }); else setIdle(String(n));
  };
  const commitRate = () => {
    focus.current = null;
    const n = Number(rate.replace(',', '.'));
    if (!isFinite(n) || n < 0) { setRate(String(config.rateAlert)); return; }
    if (n !== config.rateAlert) save({ rateAlert: n }); else setRate(String(n));
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); };
  return (
    <div className="cell cfg">
      <span className="lbl">Configuração</span>
      <label className="cfg-row" title="Desliga sozinha a máquina que ficar ociosa por esse tempo">
        <button type="button" role="switch" aria-checked={config.autoStop} className={cx('sw', config.autoStop && 'on')}
          onClick={() => save({ autoStop: !config.autoStop })}><i /></button>
        <span className={cx(!config.autoStop && 'off')}>desligar ociosas após</span>
        <input className="nin" inputMode="numeric" value={idle} aria-label="Minutos de ociosidade"
          onFocus={() => { focus.current = 'idle'; }} onChange={(e) => setIdle(e.target.value)} onBlur={commitIdle} onKeyDown={onKey} />
        <span>min</span>
      </label>
      <label className="cfg-row" title="Acima disso o gasto fica vermelho e aparece um aviso (0 desativa)">
        <span className="cfg-ic">!</span>
        <span>alertar acima de</span>
        <input className="nin" inputMode="decimal" value={rate} aria-label="Limite de alerta em CU por hora"
          onFocus={() => { focus.current = 'rate'; }} onChange={(e) => setRate(e.target.value)} onBlur={commitRate} onKeyDown={onKey} />
        <span>CU/h</span>
      </label>
    </div>
  );
}

const DAY = 24 * 3600e3, GAP = 6 * 60e3;

/** CU/h nas últimas 24 h: linha em degraus (o gasto é constante entre amostras), com limite de alerta e leitura ao passar o mouse. */
function UsageChart({ points, alert }: { points: [number, number, number][]; alert: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const H = 44, PAD = 3;
  const g = useMemo(() => {
    if (points.length < 2 || w < 40) return null;
    const t1 = points[points.length - 1][0];
    const P = points.filter((p) => p[0] >= t1 - DAY);
    if (P.length < 2) return null;
    // janela: do primeiro dado até agora (no máximo 24 h, no mínimo 30 min) para não desenhar um dia inteiro vazio
    const span = Math.min(DAY, Math.max(30 * 60e3, t1 - P[0][0])), t0 = t1 - span;
    const peak = Math.max(...P.map((p) => p[1]));
    const showAlert = alert > 0 && alert <= Math.max(peak, 0.01) * 2.5;
    const max = Math.max(peak, showAlert ? alert : 0, 0.05) * 1.12;
    const x = (t: number) => ((t - t0) / span) * w, y = (v: number) => H - PAD - (v / max) * (H - PAD * 2);
    let line = '', area = '', segStart = 0;
    const close = (i: number) => { area += `L${x(P[i][0]).toFixed(1)},${H} L${x(P[segStart][0]).toFixed(1)},${H} Z `; };
    P.forEach((p, i) => {
      const px = x(p[0]).toFixed(1), py = y(p[1]).toFixed(1);
      if (i === 0 || p[0] - P[i - 1][0] > GAP) { // buraco na coleta (servidor parado): não inventa linha
        if (i > 0) close(i - 1);
        segStart = i; line += `M${px},${py} `; area += `M${px},${py} `;
      } else {
        const prevY = y(P[i - 1][1]).toFixed(1), seg = `L${px},${prevY} L${px},${py} `;
        line += seg; area += seg;
      }
    });
    close(P.length - 1);
    const step = span <= 3600e3 ? 15 * 60e3 : span <= 6 * 3600e3 ? 3600e3 : 6 * 3600e3;
    const ticks: { x: number; label: string }[] = [];
    const off = new Date(t0).getTimezoneOffset() * 60e3;
    for (let t = Math.ceil((t0 - off) / step) * step + off; t < t1; t += step) if (x(t) > 4 && x(t) < w - 34) ticks.push({ x: x(t), label: hhmm(t) });
    return { P, x, y, line, area, peak, ticks, alertY: showAlert ? y(alert) : null, t0 };
  }, [points, alert, w]);

  const hp = g && hover != null ? g.P[hover] : null;
  const onMove = (e: React.MouseEvent) => {
    if (!g) return;
    const r = box.current!.getBoundingClientRect(), mx = e.clientX - r.left;
    let best = 0, bd = Infinity;
    g.P.forEach((p, i) => { const d = Math.abs(g.x(p[0]) - mx); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  };
  return (
    <>
      <span className="lbl chart-lbl">
        <span>CU/h · 24 h</span>
        {hp ? <b>{hhmm(hp[0])} · {num(hp[1])} CU/h · saldo {num(hp[2])}</b> : g ? <i>pico {num(g.peak)}</i> : null}
      </span>
      <div className="chart" ref={box} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {g ? (
          <svg width={w} height={H} role="img" aria-label="Gasto em CU por hora nas últimas 24 horas">
            {g.ticks.map((t) => <g key={t.label}><line x1={t.x} x2={t.x} y1={0} y2={H} className="tick" /><text x={t.x + 3} y={9} className="tick-t">{t.label}</text></g>)}
            <path d={g.area} className="area" />
            <path d={g.line} className="line" />
            {g.alertY != null && <line x1={0} x2={w} y1={g.alertY} y2={g.alertY} className="alert-line" />}
            {hp && <><line x1={g.x(hp[0])} x2={g.x(hp[0])} y1={0} y2={H} className="cross" /><circle cx={g.x(hp[0])} cy={g.y(hp[1])} r={3} className="dot" /></>}
            <line x1={0} x2={w} y1={H - 0.5} y2={H - 0.5} className="base" />
          </svg>
        ) : <span className="chart-empty">coletando dados…</span>}
      </div>
    </>
  );
}
