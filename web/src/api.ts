// Contrato da API: ver docs/API.md (fonte da verdade).

export interface Machine { name: string; hardware: string; shape: string; variant: string }
export type OpKind = 'new' | 'stop' | 'group-create' | 'group-down';
export interface Op { id: string; kind: OpKind; target: string; detail: string; status: 'running' | 'ok' | 'fail'; out: string; at: number;
  /** etapa atual, progresso estimado 0..1 e ms da última atualização (ausentes em ops antigos) */
  stage?: string; progress?: number; updated?: number }
export type RunStatus = 'running' | 'ok' | 'fail' | 'lost';
export interface Run {
  id: string; session: string; label: string; cmd: string;
  status: RunStatus; rc: string | null; secs: number | null;
  last: string; summary: string | null; killable: boolean;
}
export interface Idle { state: string; last: number | null; idleSecs: number; keep: boolean; stopIn: number | null }
export interface Config { idleMin: number; rateAlert: number; autoStop: boolean }
export interface GroupMember { name: string; spec: string; alive: boolean }
export interface Group { name: string; owner: string; purpose: string; created: number; members: GroupMember[] }
export interface EventItem { t: number; msg: string }
export interface UpdateInfo {
  current: string; latest: string | null; available: boolean; checkedAt: number; canSelfUpdate: boolean;
  notes?: string; url?: string; status: 'idle' | 'downloading' | 'restarting' | 'error'; error?: string;
}
export interface State {
  machines: Machine[];
  balance: string;
  rate: string;
  ops: Op[];
  runs: Run[];
  cwd: Record<string, string>;
  idle: Record<string, Idle>;
  config: Config;
  usage: { today: number; points: [number, number, number][] };
  events: EventItem[];
  groups: Group[];
  update: UpdateInfo | null; // ausente em servidores antigos
}

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

/** Toda chamada a /api/* leva o header x-colab-control (o EventSource de /api/stream é a única exceção). */
export async function api<T = unknown>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api/' + path, body !== undefined
      ? { method: 'POST', headers: { 'x-colab-control': '1', 'content-type': 'application/json' }, body: JSON.stringify(body), signal }
      : { headers: { 'x-colab-control': '1' }, signal });
  } catch {
    throw new ApiError('Servidor fora do ar: não foi possível falar com o Colab Control.', 0);
  }
  const j = await r.json().catch(() => null) as { error?: string } | null;
  if (!r.ok) throw new ApiError(j?.error || `Erro HTTP ${r.status}`, r.status);
  if (j == null) throw new ApiError('Resposta inválida do servidor.', r.status);
  return j as T;
}

export const streamUrl = (id: string) => '/api/stream?id=' + encodeURIComponent(id);

/** Preenche campos ausentes para a UI nunca quebrar com um servidor mais antigo. */
export function normalize(s: Partial<State>): State {
  return {
    machines: s.machines ?? [],
    balance: s.balance ?? '',
    rate: s.rate ?? '0',
    ops: s.ops ?? [],
    runs: s.runs ?? [],
    cwd: s.cwd ?? {},
    idle: s.idle ?? {},
    config: { idleMin: 20, rateAlert: 0, autoStop: false, ...(s.config ?? {}) },
    usage: { today: s.usage?.today ?? 0, points: s.usage?.points ?? [] },
    events: s.events ?? [],
    groups: s.groups ?? [],
    update: s.update && typeof s.update.current === 'string' ? { ...s.update, status: s.update.status ?? 'idle' } : null,
  };
}
