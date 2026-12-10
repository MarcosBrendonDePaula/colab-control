import { useMemo, useState } from 'react';
import type { Run } from '../api';
import { RunLog } from '../components/RunLog';
import { RUN_LABEL, clock, cx, dayLabel, dur, runStart, runState, runTitle, type RunState } from '../format';
import { href } from '../router';
import type { PageProps } from './ctx';

export type RunFilter = 'all' | 'running' | 'fail' | 'conn' | 'ok';
const FILTERS: [RunFilter, string][] = [['all', 'todas'], ['running', 'rodando'], ['fail', 'falhas'], ['conn', 'conexão perdida'], ['ok', 'ok']];
const match = (r: Run, f: RunFilter) => { const st = runState(r); return f === 'all' || (f === 'fail' ? st === 'fail' || st === 'lost' : st === f); };
const when = (r: Run) => { const t = runStart(r); return t == null ? '' : `${dayLabel(t)} ${clock(t)}`.trim(); };

interface ListProps extends PageProps { filter: RunFilter; setFilter: (f: RunFilter) => void; query: string; setQuery: (q: string) => void }

export function Runs({ state: s, actions, filter, setFilter, query, setQuery }: ListProps) {
  const q = query.trim().toLowerCase();
  const found = useMemo(() => (q ? s.runs.filter((r) => `${r.session}\n${r.label}\n${r.cmd}\n${r.last}\n${r.summary ?? ''}\n${r.id}`.toLowerCase().includes(q)) : s.runs), [s.runs, q]);
  const list = found.filter((r) => match(r, filter));
  const alive = new Set(s.machines.map((m) => m.name));
  return (
    <div className="page runs-page">
      <div className="toolbar">
        <div className="filters">
          {FILTERS.map(([f, label]) => (
            <button key={f} className={cx('fb', f, filter === f && 'on')} onClick={() => setFilter(f)}>{label}<span>{found.filter((r) => match(r, f)).length}</span></button>
          ))}
        </div>
        <label className="search"><span>buscar</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="máquina, comando, saída ou id" spellCheck={false} />
          {query && <button onClick={() => setQuery('')} aria-label="Limpar busca">×</button>}
        </label>
      </div>
      <div className="runs">
        {!list.length && <div className="empty"><b>{s.runs.length ? 'Nada com este filtro' : 'Nenhuma execução ainda'}</b><span>Tudo que a skill, outros agentes, o <code>colab-bg.sh</code> ou o terminal rodarem aparece aqui.</span></div>}
        {list.map((r) => {
          const st = runState(r);
          return (
            <a key={r.id} className={cx('run', st)} href={href('runs', r.id)}>
              <span className="run-st"><i />{RUN_LABEL[st]}</span>
              <span className={cx('run-s', !alive.has(r.session) && 'gone')} title={alive.has(r.session) ? 'Máquina ligada' : 'Máquina desligada'}>{r.session}</span>
              <span className="run-w">
                <span className="run-t">{runTitle(r)}</span>
                <span className="run-l">{r.summary || r.last || '—'}{st === 'fail' && r.rc != null ? ` · código ${r.rc}` : ''}{st === 'conn' ? ' · código 255: o comando pode ter continuado na VM' : ''}{st === 'lost' ? ' · processo perdido' : ''}</span>
              </span>
              <span className="run-when">{when(r)}</span>
              <span className="run-d">{dur(r.secs)}</span>
              {r.killable && st === 'running'
                ? <button className="btn danger sm" onClick={(e) => { e.preventDefault(); actions.kill(r); }}>parar</button>
                : <span className="run-chev">→</span>}
            </a>
          );
        })}
      </div>
    </div>
  );
}

const NOTE: Partial<Record<RunState, string>> = {
  conn: 'Código 255: a conexão com a VM caiu ou o comando ficou preso e foi encerrado pelo servidor. O comando pode ter continuado na máquina — confira o estado dos arquivos antes de repetir. Para tarefas longas, prefira colab-bg.sh.',
  lost: 'O processo local sumiu sem deixar código de saída; o resultado é desconhecido.',
};

/** #/runs/<id>: detalhe com a saída ao vivo (SSE aberto só enquanto esta página está na tela). */
export function RunDetail({ state: s, actions, id }: PageProps & { id: string }) {
  const r = s.runs.find((x) => x.id === id);
  const [full, setFull] = useState(false);
  const st = r ? runState(r) : null;
  const alive = !!r && s.machines.some((m) => m.name === r.session);
  const t = r ? runStart(r) : null;
  return (
    <div className="page run-page">
      <div className={cx('rd', st)}>
        <div className="rd-h">
          <a className="more back" href={href('runs')}>← execuções</a>
          {st && <span className="run-st"><i />{RUN_LABEL[st]}{r!.rc != null && st !== 'ok' ? ` · código ${r!.rc}` : ''}</span>}
          <h2>{r ? runTitle(r) : id}</h2>
          <div className="rd-a">
            {alive && <a className="btn sm" href={href('terminal', r!.session)}>abrir {r!.session} no terminal</a>}
            {r?.killable && st === 'running' && <button className="btn danger sm" onClick={() => actions.kill(r)}>parar</button>}
          </div>
        </div>
        {r ? (
          <dl className="facts">
            <div><dt>máquina</dt><dd>{r.session}{!alive && <em> (desligada)</em>}</dd></div>
            <div><dt>início</dt><dd>{t != null ? `${dayLabel(t)} ${clock(t)}`.trim() : '—'}</dd></div>
            <div><dt>duração</dt><dd>{dur(r.secs)}{st === 'running' ? ' e contando' : ''}</dd></div>
            <div><dt>resumo</dt><dd>{r.summary || r.last || '—'}</dd></div>
          </dl>
        ) : <p className="rd-note">Esta execução não está mais na lista recente do servidor; a saída abaixo é o que ainda existe em disco.</p>}
        {st && NOTE[st] && <p className="rd-note warn">{NOTE[st]}</p>}
        {r && (
          <div className="rd-cmd">
            <pre className={cx(!full && 'clip')}>{r.cmd}</pre>
            {(r.cmd.length > 160 || r.cmd.includes('\n')) && <button onClick={() => setFull(!full)}>{full ? 'recolher' : 'ver comando inteiro'}</button>}
          </div>
        )}
      </div>
      <RunLog id={id} fill />
    </div>
  );
}
