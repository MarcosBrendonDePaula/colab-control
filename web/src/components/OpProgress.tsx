import type { Op, State } from '../api';
import { useTick } from '../hooks';
import { cx, dur } from '../format';

const FAIL_TTL = 5 * 60e3;

/** Preparações em andamento (ligar máquina / criar grupo) e as que falharam há poucos minutos. Vale para ops do painel e de agentes. */
export function bootOps(s: State): Op[] {
  const now = Date.now();
  return s.ops.filter((o) => (o.kind === 'new' || o.kind === 'group-create')
    && (o.status === 'running' || (o.status === 'fail' && now - (o.updated ?? o.at) < FAIL_TTL)));
}
export const bootingCount = (s: State) => s.ops.filter((o) => (o.kind === 'new' || o.kind === 'group-create') && o.status === 'running').length;

const pct = (o: Op) => (typeof o.progress === 'number' && isFinite(o.progress) ? Math.max(0, Math.min(1, o.progress)) : null);
const reason = (o: Op) => o.out.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' · ') || 'sem detalhes do motivo';

/** Barra fina: determinada quando o servidor informa `progress`; indeterminada para ops antigos sem esse campo. */
export function OpBar({ op }: { op: Op }) {
  const p = pct(op);
  if (op.status === 'fail') return <div className="pbar fail" role="progressbar" aria-label="Falhou"><i style={{ width: '100%' }} /></div>;
  return (
    <div className={cx('pbar', p == null && 'ind')} role="progressbar" aria-label={op.stage ?? 'Preparando'}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={p == null ? undefined : Math.round(p * 100)}>
      <i style={p == null ? undefined : { width: `${Math.max(3, p * 100)}%` }} />
    </div>
  );
}

/** Linha de estado da preparação: etapa, porcentagem e tempo decorrido (atualiza a cada segundo). */
export function OpStage({ op }: { op: Op }) {
  useTick(1000, op.status === 'running');
  const p = pct(op), secs = Math.max(0, Math.floor((Date.now() - op.at) / 1000));
  if (op.status === 'fail') return <div className="pstage fail"><b>Falhou</b><span title={op.out}>{reason(op)}</span></div>;
  return (
    <div className="pstage">
      <b>{op.stage || (op.kind === 'group-create' ? 'Criando o grupo…' : 'Ligando…')}</b>
      <span>{p != null && <em>{Math.round(p * 100)}%</em>}{dur(secs)}</span>
    </div>
  );
}

/** Cartão-fantasma de uma máquina (ou grupo) em preparação. `row` = versão em linha, para a Visão geral. */
export function BootCard({ op, row }: { op: Op; row?: boolean }) {
  const group = op.kind === 'group-create';
  return (
    <div className={cx(row ? 'bootrow' : 'bootcard', op.status === 'fail' && 'fail')}>
      <div className="boot-top">
        <span className="tag">{op.status === 'fail' ? 'FALHOU' : group ? 'CRIANDO GRUPO' : 'LIGANDO'}</span>
        <b>{op.target}</b>
        {op.detail && <span className="boot-d">{op.detail}</span>}
      </div>
      <OpStage op={op} />
      <OpBar op={op} />
    </div>
  );
}
