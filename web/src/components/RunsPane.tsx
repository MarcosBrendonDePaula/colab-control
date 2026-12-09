import { useEffect, useRef, useState } from 'react';
import { streamUrl, type Run } from '../api';
import { cx, dur, runTitle, stripAnsi } from '../format';

export type RunFilter = 'all' | 'running' | 'fail' | 'ok';
const FILTERS: [RunFilter, string][] = [['all', 'todos'], ['running', 'rodando'], ['fail', 'falhas'], ['ok', 'ok']];
const match = (r: Run, f: RunFilter) => f === 'all' || (f === 'fail' ? r.status === 'fail' || r.status === 'lost' : r.status === f);
const STATUS: Record<string, string> = { running: 'rodando', ok: 'ok', fail: 'falhou', lost: 'perdido' };

interface Props {
  runs: Run[]; filter: RunFilter; setFilter: (f: RunFilter) => void;
  open: Set<string>; toggle: (id: string) => void; onKill: (r: Run) => void; onSelect: (session: string) => void; machines: Set<string>;
}

/** Só é montado com a aba visível: sair da aba fecha todas as transmissões abertas. */
export function RunsPane({ runs, filter, setFilter, open, toggle, onKill, onSelect, machines }: Props) {
  const list = runs.filter((r) => match(r, filter));
  return (
    <div className="hist">
      <div className="filters">
        {FILTERS.map(([f, label]) => (
          <button key={f} className={cx('fb', f, filter === f && 'on')} onClick={() => setFilter(f)}>
            {label}<span>{runs.filter((r) => match(r, f)).length}</span>
          </button>
        ))}
        <span className="filters-n">clique num comando para ver a saída</span>
      </div>
      <div className="runs">
        {!list.length && <div className="empty"><b>{runs.length ? 'Nada neste filtro' : 'Nenhum comando ainda'}</b><span>Tudo que a skill, outros agentes ou o terminal rodarem aparece aqui.</span></div>}
        {list.map((r) => {
          const isOpen = open.has(r.id);
          return (
            <div key={r.id} className={cx('run', r.status, isOpen && 'open')}>
              <div className="run-h" role="button" tabIndex={0} aria-expanded={isOpen} onClick={() => toggle(r.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) toggle(r.id); }}>
                <span className="run-st"><i />{STATUS[r.status] ?? r.status}</span>
                {machines.has(r.session)
                  ? <button className="run-s link" title="Abrir esta máquina no terminal" onClick={(e) => { e.stopPropagation(); onSelect(r.session); }}>{r.session}</button>
                  : <span className="run-s" title="Máquina desligada">{r.session}</span>}
                <div className="run-w">
                  <div className="run-t">{runTitle(r)}</div>
                  <div className="run-l">{r.summary || r.last || '—'}{r.status === 'fail' && r.rc != null ? ` · código ${r.rc}` : ''}{r.status === 'lost' ? ' · sem resultado (processo perdido)' : ''}</div>
                </div>
                <span className="run-d">{dur(r.secs)}</span>
                {r.killable && r.status === 'running'
                  ? <button className="btn danger sm" onClick={(e) => { e.stopPropagation(); onKill(r); }}>parar</button>
                  : <span className="run-chev">{isOpen ? '−' : '+'}</span>}
              </div>
              {isOpen && <RunLog id={r.id} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const MAX = 300_000;

/** Saída de um run por SSE. A conexão existe só enquanto a linha está aberta e o run não terminou. */
function RunLog({ id }: { id: string }) {
  const [text, setText] = useState('');
  const [st, setSt] = useState<'live' | 'done' | 'lost'>('live');
  const pre = useRef<HTMLPreElement>(null), stick = useRef(true);
  useEffect(() => {
    let buf = '', raf = 0;
    setText(''); setSt('live');
    const flush = () => { raf = 0; setText(buf); };
    const es = new EventSource(streamUrl(id));
    es.addEventListener('out', (e) => {
      buf += stripAnsi((JSON.parse((e as MessageEvent).data) as { text: string }).text);
      if (buf.length > MAX) buf = '[… início cortado …]\n' + buf.slice(-MAX);
      if (!raf) raf = requestAnimationFrame(flush);
    });
    es.addEventListener('done', () => { es.close(); setSt('done'); });
    es.onerror = () => { es.close(); setSt((s) => (s === 'done' ? s : 'lost')); };
    return () => { es.close(); if (raf) cancelAnimationFrame(raf); };
  }, [id]);
  useEffect(() => { const el = pre.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [text]);
  return (
    <div className="run-log">
      <pre ref={pre} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 30; }}>
        {text || (st === 'live' ? 'aguardando saída…' : st === 'done' ? '(sem saída)' : '')}
      </pre>
      <div className={cx('run-log-f', st)}>
        {st === 'live' ? <><i />saída ao vivo</> : st === 'done' ? 'saída completa' : 'conexão perdida — feche e abra de novo para recarregar'}
        <code>{id}</code>
      </div>
    </div>
  );
}
