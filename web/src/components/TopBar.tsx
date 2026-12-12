import type { ReactNode } from 'react';
import type { State } from '../api';
import type { Alert } from '../alerts';
import { autonomy, cx, num } from '../format';
import { href } from '../router';

interface Props { title: string; crumb?: ReactNode; state: State | null; alerts: Alert[]; home?: boolean; actions?: ReactNode }

/** Barra enxuta: onde estou + os três números que importam em qualquer página (saldo, gasto agora, alertas). */
export function TopBar({ title, crumb, state: s, alerts, home, actions }: Props) {
  const rate = Number(s?.rate || 0), lim = s?.config.rateAlert ?? 0, over = lim > 0 && rate > lim;
  const bal = Number(s?.balance || 0);
  const running = s?.runs.filter((r) => r.status === 'running').length ?? 0;
  const worst = alerts[0]?.level;
  return (
    <header className={cx('bar', home && 'home')}>
      <div className="bar-t">
        <h1>{title}</h1>
        {crumb && <span className="crumb">{crumb}</span>}
      </div>
      {actions && <div className="bar-a">{actions}</div>}
      <div className="bar-s">
        {running > 0 && <a className="chip going" href={href('runs')} title="Comandos rodando agora"><i />{running} rodando</a>}
        <a className={cx('chip al', worst ?? 'none')} href={href('geral')} title={alerts.length ? alerts.map((a) => a.title).join('\n') : 'Nenhum alerta'}>
          <i />{alerts.length ? `${alerts.length} alerta${alerts.length === 1 ? '' : 's'}` : 'nominal'}
        </a>
        <a className={cx('stat rate', over ? 'alert' : rate > 0 && 'burn')} href={href('custos')} title={lim > 0 ? `Limite de alerta: ${num(lim, 0)} CU/h` : 'Sem limite de alerta'}>
          <span>gasto agora</span><b>{s ? num(rate) : '—'}<small>CU/h</small></b>
        </a>
        <a className="stat" href={href('custos')} title={rate > 0 && bal > 0 ? `Dura cerca de ${autonomy(bal / rate)} neste ritmo` : 'Sem gasto agora'}>
          <span>saldo</span><b>{s?.balance ? num(bal) : '—'}<small>CU</small></b>
        </a>
      </div>
    </header>
  );
}
