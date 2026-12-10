import type { State } from './api';
import { dur, num, runStart, runState, runTitle } from './format';
import { href } from './router';

export interface Alert { level: 'crit' | 'warn' | 'info'; title: string; text: string; href?: string; key: string }
const HOUR = 3600e3;

/** O que merece atenção agora. Tudo derivado do snapshot; nada é guardado. */
export function buildAlerts(s: State): Alert[] {
  const out: Alert[] = [], now = Date.now();
  const rate = Number(s.rate || 0), lim = s.config.rateAlert;
  if (lim > 0 && rate > lim) out.push({ key: 'rate', level: 'crit', title: 'Gasto acima do limite', text: `${num(rate)} CU/h contra o limite de ${num(lim, 0)} CU/h. Veja se todas as máquinas são necessárias.`, href: href('maquinas') });
  if (s.update?.status === 'error') out.push({ key: 'upd-err', level: 'warn', title: 'Atualização falhou', text: s.update.error || 'O servidor não conseguiu atualizar.', href: href('ajustes') });

  for (const e of s.events) if (now - e.t < HOUR && e.msg.startsWith('stuck')) {
    out.push({ key: 'stuck' + e.t, level: 'warn', title: 'Comando preso encerrado', text: e.msg.slice(5).trim() || 'O servidor encerrou um comando sem saída.', href: href('atividade') });
  }
  for (const r of s.runs.slice(0, 40)) {
    const t = runStart(r);
    if (runState(r) === 'conn' && t != null && now - t < 6 * HOUR) {
      out.push({ key: 'conn' + r.id, level: 'warn', title: `Conexão perdida em ${r.session}`, text: `"${runTitle(r)}" terminou com código 255; o comando pode ter continuado na VM.`, href: href('runs', r.id) });
    }
  }
  for (const m of s.machines) {
    const i = s.idle[m.name];
    if (!i) continue;
    const run = s.runs.some((r) => r.session === m.name && r.status === 'running');
    if (i.state !== 'BUSY' && !i.keep && i.stopIn != null && i.stopIn < 300) {
      out.push({ key: 'stop' + m.name, level: 'warn', title: `${m.name} desliga em ${dur(i.stopIn)}`, text: 'Ociosa e perto do auto-desligamento. Use "manter" se ainda precisar dela.', href: href('maquinas') });
    } else if (i.state !== 'BUSY' && i.keep && i.idleSecs > 3600) {
      out.push({ key: 'keep' + m.name, level: 'info', title: `${m.name} mantida e ociosa há ${dur(i.idleSecs)}`, text: 'Não desliga sozinha e segue gastando CU.', href: href('maquinas') });
    } else if (i.state === 'BUSY' && !run) {
      out.push({ key: 'ext' + m.name, level: 'info', title: `${m.name} ocupada por fora da skill`, text: 'Há algo rodando que não passou pelos scripts: não há saída para mostrar.', href: href('terminal', m.name) });
    }
  }
  for (const o of s.ops) if (o.status === 'fail' && now - o.at < HOUR) {
    const last = o.out.trim().split(/\r?\n/).pop() || '';
    out.push({ key: 'op' + o.id, level: 'warn', title: `Falha ao ${o.kind === 'new' ? 'ligar' : o.kind === 'stop' ? 'desligar' : o.kind === 'group-create' ? 'criar o grupo' : 'desligar o grupo'} ${o.target}`, text: last, href: href('atividade') });
  }
  if (!s.config.autoStop && s.machines.length > 0) out.push({ key: 'auto', level: 'info', title: 'Auto-desligar está desativado', text: 'Máquinas ociosas continuam ligadas e gastando até alguém desligá-las.', href: href('ajustes') });
  if (s.update?.available && s.update.status === 'idle') out.push({ key: 'upd', level: 'info', title: `Nova versão ${s.update.latest ?? ''} disponível`, text: `Você está na ${s.update.current}.`, href: href('ajustes') });
  const order = { crit: 0, warn: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
