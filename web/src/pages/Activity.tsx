import { useMemo, useState } from 'react';
import { EventsPane, OpsPane, eventKind } from '../components/Side';
import { cx, plural } from '../format';
import type { PageProps } from './ctx';

/** Console de eventos com filtro por tipo, ao lado das operações recentes (ligar/desligar/grupos). */
export function Activity({ state: s }: PageProps) {
  const [kinds, setKinds] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of s.events) { const k = eventKind(e.msg); m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [s.events]);
  const q = query.trim().toLowerCase();
  const list = s.events.filter((e) => (!kinds.size || kinds.has(eventKind(e.msg))) && (!q || e.msg.toLowerCase().includes(q)));
  const toggle = (k: string) => setKinds((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <div className="page act-page">
      <section className="panel fillp">
        <div className="toolbar">
          <div className="filters">
            <button className={cx('fb', !kinds.size && 'on')} onClick={() => setKinds(new Set())}>todos<span>{s.events.length}</span></button>
            {counts.map(([k, n]) => <button key={k} className={cx('fb kf', 'k-' + k, kinds.has(k) && 'on')} onClick={() => toggle(k)}><i />{k}<span>{n}</span></button>)}
          </div>
          <label className="search"><span>buscar</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="máquina, grupo ou texto" spellCheck={false} />
            {query && <button onClick={() => setQuery('')} aria-label="Limpar busca">×</button>}
          </label>
        </div>
        <EventsPane events={list} />
        <div className="panel-foot">{plural(list.length, 'evento', 'eventos')}{list.length !== s.events.length ? ` de ${s.events.length}` : ''} · mais novos embaixo</div>
      </section>
      <section className="panel fillp side">
        <header className="panel-h"><h2>Operações recentes</h2><span className="panel-c">ligar · desligar · grupos</span></header>
        <OpsPane ops={s.ops} />
      </section>
    </div>
  );
}
