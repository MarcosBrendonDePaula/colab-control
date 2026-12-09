import type { Machine, Run } from './api';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

/** Duração curta: 42s · 3m07 · 2h15 */
export function dur(s: number | null | undefined): string {
  if (s == null || !isFinite(s)) return '—';
  s = Math.max(0, Math.floor(s));
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm' + String(s % 60).padStart(2, '0');
  return Math.floor(s / 3600) + 'h' + String(Math.floor((s % 3600) / 60)).padStart(2, '0');
}

export function num(v: number | string | null | undefined, digits = 2): string {
  const n = Number(v);
  if (v == null || v === '' || !isFinite(n)) return '—';
  return n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export const clock = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour12: false });
export const hhmm = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false });
export function dayLabel(t: number): string {
  const d = new Date(t), n = new Date();
  if (d.toDateString() === n.toDateString()) return '';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
export function ago(t: number): string {
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  return `há ${Math.floor(s / 86400)} d`;
}

export const runTitle = (r: Run) => (r.label || r.cmd.split('\n')[0] || r.id).trim();

export const isGpu = (m: Machine) => m.variant === 'GPU' || /T4|L4|A100|H100|G4/i.test(m.hardware);

/** Custo aproximado em CU/h (docs/API.md); null quando desconhecido. */
export function approxCost(m: Machine): number | null {
  const h = m.hardware.toUpperCase();
  if (h.includes('A100')) return 12;
  if (h.includes('L4')) return 5;
  if (h.includes('T4')) return 2;
  if (h.includes('CPU')) return /high/i.test(m.shape) ? 0.2 : 0.1;
  return null;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
export const stripAnsi = (t: string) => t.replace(ANSI, '').replace(/\r(?!\n)/g, '\n');
