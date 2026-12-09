import { useSyncExternalStore } from 'react';

export interface Toast { id: number; kind: 'ok' | 'err'; msg: string }
let list: Toast[] = [], seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function push(kind: Toast['kind'], msg: string) {
  const id = ++seq;
  list = [...list.filter((t) => t.msg !== msg), { id, kind, msg }].slice(-4);
  emit();
  setTimeout(() => dismiss(id), kind === 'err' ? 7000 : 3800);
}
export function dismiss(id: number) { list = list.filter((t) => t.id !== id); emit(); }
export const toast = {
  ok: (msg: string) => push('ok', msg),
  err: (e: unknown) => push('err', e instanceof Error ? e.message : String(e)),
};
export const useToasts = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => list);
