import { useLayoutEffect, useRef } from 'react';
import type { EventItem, Op } from '../api';
import { clock, cx, dayLabel, hhmm } from '../format';
import { dismiss, useToasts } from '../toast';

/** Console de atividade: mais novo embaixo, gruda no fim enquanto o usuário não rola para cima. */
export function EventsPane({ events }: { events: EventItem[] }) {
  const el = useRef<HTMLDivElement>(null), stick = useRef(true);
  useLayoutEffect(() => { const e = el.current; if (e && stick.current) e.scrollTop = e.scrollHeight; }, [events]);
  return (
    <div className="events" ref={el} onScroll={(e) => { const x = e.currentTarget; stick.current = x.scrollTop + x.clientHeight >= x.scrollHeight - 30; }}>
      {!events.length && <div className="empty"><b>Sem eventos ainda</b><span>Ligar, desligar, comandos e mudanças de configuração aparecem aqui.</span></div>}
      {events.map((e, i) => {
        const sp = e.msg.indexOf(' '), kind = sp < 0 ? e.msg : e.msg.slice(0, sp), rest = sp < 0 ? '' : e.msg.slice(sp + 1);
        const day = dayLabel(e.t);
        return (
          <div className={cx('ev', 'k-' + kind.replace(/[^a-z-]/gi, ''))} key={e.t + ':' + i}>
            <time title={new Date(e.t).toLocaleString('pt-BR')}>{day && <span>{day}</span>}{clock(e.t)}</time>
            <p><b>{kind}</b>{rest}</p>
          </div>
        );
      })}
    </div>
  );
}

const KIND: Record<string, string> = { new: 'ligar', stop: 'desligar', 'group-create': 'criar grupo', 'group-down': 'desligar grupo' };
const OPST: Record<string, string> = { running: 'em andamento', ok: 'ok', fail: 'falhou' };

export function OpsPane({ ops }: { ops: Op[] }) {
  return (
    <div className="ops">
      {!ops.length && <div className="empty sm"><span>Nenhuma operação recente.</span></div>}
      {ops.map((o) => {
        const lines = o.out.trim().split(/\r?\n/).filter(Boolean);
        return (
          <div className={cx('op', o.status)} key={o.id}>
            <div className="op-h">
              <i />
              <span className="op-k">{KIND[o.kind] ?? o.kind}</span>
              <b>{o.target}</b>
              <span className="op-s">{OPST[o.status] ?? o.status}</span>
              <time>{hhmm(o.at)}</time>
            </div>
            {o.detail && <div className="op-d">{o.detail}</div>}
            {o.status === 'fail' && o.out.trim() && <pre>{o.out.trim()}</pre>}
            {o.status === 'running' && lines.length > 0 && <pre className="one">{lines[lines.length - 1]}</pre>}
          </div>
        );
      })}
    </div>
  );
}

export function Toasts() {
  const list = useToasts();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={cx('toast', t.kind)} onClick={() => dismiss(t.id)}>
          <b>{t.kind === 'err' ? 'ERRO' : 'OK'}</b><span>{t.msg}</span>
        </div>
      ))}
    </div>
  );
}
