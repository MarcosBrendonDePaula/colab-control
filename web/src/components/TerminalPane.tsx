import { useEffect, useRef, useState } from 'react';
import type { State } from '../api';
import { cx } from '../format';
import { TermController, type TermStatus } from '../terminal';

interface Props { state: State | null; sel: string | null; quietSel: boolean; active: boolean; refresh: () => void }

export function TerminalPane({ state, sel, quietSel, active, refresh }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const ctl = useRef<TermController | null>(null);
  const [st, setSt] = useState<TermStatus>({ mode: 'idle', runId: null, title: '' });
  const refreshRef = useRef(refresh); refreshRef.current = refresh;

  useEffect(() => {
    const c = ctl.current = new TermController(el.current!, setSt, () => refreshRef.current());
    return () => { c.dispose(); ctl.current = null; };
  }, []);
  useEffect(() => { ctl.current?.sync(state, sel, quietSel, active); }, [state, sel, quietSel, active]);
  useEffect(() => { if (active) { ctl.current?.refit(); ctl.current?.focus(); } }, [active, sel]);

  const cwd = (sel && state?.cwd[sel]) || '/content';
  const canFollow = st.mode === 'idle' && !!sel && !!state?.runs.some((r) => r.session === sel && r.status === 'running');
  const busyNoRun = st.mode === 'idle' && !!sel && !canFollow && state?.idle[sel]?.state === 'BUSY';
  return (
    <div className={cx('termwrap', st.mode)}>
      <div className="tbar">
        <span className="tb-i">máquina <b>{sel ?? '—'}</b></span>
        <span className="tb-i">pasta <b className="cwd">{cwd}</b></span>
        {st.mode === 'watch' && <span className="mode watch" title={st.title}><i />ACOMPANHANDO</span>}
        {st.mode === 'own' && <span className="mode own" title={st.title}><i />RODANDO</span>}
        {canFollow && <button className="btn sm" onClick={() => ctl.current?.follow()}>▸ acompanhar saída ao vivo</button>}
        {busyNoRun && <span className="mode nosig">OCUPADA por fora da skill · sem saída para mostrar</span>}
        <span className="sp" />
        {st.mode === 'watch'
          ? <span className="hint">comando de outro agente · <kbd>Ctrl+C</kbd> só para de acompanhar, não interrompe</span>
          : <span className="hint"><kbd>Enter</kbd> roda <kbd>Ctrl+C</kbd> interrompe <kbd>↑</kbd><kbd>↓</kbd> histórico <kbd>Ctrl+L</kbd> limpa</span>}
      </div>
      <div className="term" ref={el} />
    </div>
  );
}
