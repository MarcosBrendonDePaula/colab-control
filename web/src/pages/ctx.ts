import type { Config, Group, Op, Run, State } from '../api';
import type { Alert } from '../alerts';

export interface Actions {
  openTerminal: (name: string) => void;
  keep: (name: string, on: boolean) => void;
  stop: (name: string) => void;
  groupDown: (g: Group) => void;
  kill: (r: Run) => void;
  newMachine: () => void;
  newGroup: () => void;
  saveConfig: (patch: Partial<Config>) => void;
  checkUpdate: () => void;
  startUpdate: () => void;
}
export interface PageProps { state: State; alerts: Alert[]; actions: Actions }

/** Índices que várias páginas usam: run em andamento e operação pendente por máquina. */
export function indexes(s: State) {
  const running = new Map<string, Run>();
  for (const r of s.runs) if (r.status === 'running' && !running.has(r.session)) running.set(r.session, r);
  const pending = new Map<string, Op>();
  for (const o of s.ops) if (o.status === 'running' && !pending.has(o.target)) pending.set(o.target, o);
  const byName = new Map(s.machines.map((m) => [m.name, m]));
  const grouped = new Set(s.groups.flatMap((g) => g.members.map((m) => m.name)));
  return { running, pending, byName, grouped };
}
