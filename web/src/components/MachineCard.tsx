import type { Machine, Op, Run, State } from '../api';
import { approxCost, cx, dur, isGpu, num, runTitle } from '../format';

export interface MachineActions {
  onOpen: (name: string) => void;
  onKeep: (name: string, on: boolean) => void;
  onStop: (name: string) => void;
}
interface Props extends MachineActions { m: Machine; state: State; run?: Run; op?: Op; selected?: boolean }

export const costText = (c: number | null) => (c == null ? 'custo n/d' : `~${num(c, c < 1 ? 1 : 0)} CU/h`);

export function MachineCard({ m, state, run, op, selected, onOpen, onKeep, onStop }: Props) {
  const i = state.idle[m.name];
  const busy = i?.state === 'BUSY' || !!run;
  const stopping = op?.kind === 'stop' || op?.kind === 'group-down';
  const warn = !busy && !i?.keep && i?.stopIn != null && i.stopIn < 300;
  const cost = approxCost(m);
  const total = state.config.idleMin * 60;
  const left = i?.stopIn != null && total > 0 ? Math.max(0, Math.min(1, i.stopIn / total)) : null;
  return (
    <div className={cx('mod', selected && 'sel', busy ? 'busy' : i ? 'idle' : 'unk', warn && 'warn', stopping && 'stopping')}>
      <span className="strip" />
      <div className="mod-top">
        <span className="mod-name">{m.name}</span>
        <span className={cx('hw', isGpu(m) && 'gpu')}>{m.hardware}</span>
      </div>
      <div className="mod-meta">{m.shape}{m.variant && m.variant !== 'DEFAULT' ? ` · ${m.variant}` : ''} · <span title="Custo aproximado">{costText(cost)}</span></div>
      <div className="mod-state">
        {stopping ? <span className="st">DESLIGANDO…</span>
          : !i && !run ? <span className="st unk">verificando atividade…</span>
          : busy ? <><span className="st"><i className="led" />OCUPADA</span>{!run && <span className="st-x" title="O comando não passou pela skill: não há saída para mostrar">por fora da skill · sem saída</span>}</>
          : <><span className="st"><i className="led" />OCIOSA {dur(i!.idleSecs)}</span>
              {i!.keep ? <span className="st-x">mantida · não desliga sozinha</span>
                : i!.stopIn != null ? <span className="st-x cd">desliga em <b>{dur(i!.stopIn)}</b></span>
                : <span className="st-x">auto-desligar desativado</span>}</>}
      </div>
      {!busy && !i?.keep && left != null && <div className="drain" aria-hidden="true"><i style={{ width: `${left * 100}%` }} /></div>}
      {run ? <div className="mod-cmd" title={run.cmd}><span>▸</span><b>{runTitle(run)}</b><em>{dur(run.secs)}</em></div>
        : <div className="mod-cmd none">nenhum comando rodando</div>}
      <div className="mod-act">
        <button className="open" onClick={() => onOpen(m.name)}>abrir terminal</button>
        {i && <button className={cx('keep', i.keep && 'on')} title={i.keep ? 'Mantida: não desliga sozinha. Clique para liberar.' : 'Manter ligada mesmo ociosa'}
          aria-pressed={i.keep} onClick={() => onKeep(m.name, !i.keep)}>{i.keep ? '● mantida' : 'manter'}</button>}
        <button className="off" title="Desligar a máquina" disabled={stopping} onClick={() => onStop(m.name)}>desligar</button>
      </div>
    </div>
  );
}
