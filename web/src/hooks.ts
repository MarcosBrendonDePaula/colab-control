import { useCallback, useEffect, useRef, useState } from 'react';
import { api, normalize, type State } from './api';

export type Conn = 'boot' | 'live' | 'down';
const POLL_MS = 2500;

/** Consulta /api/state a cada 2,5 s; nunca empilha pedidos e detecta servidor fora do ar. */
export function useColabState() {
  const [state, setState] = useState<State | null>(null);
  const [conn, setConn] = useState<Conn>('boot');
  const [lastOk, setLastOk] = useState(0);
  const busy = useRef(false), fails = useRef(0), raw = useRef('');

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    try {
      const s = normalize(await api<Partial<State>>('state', undefined, ac.signal));
      const txt = JSON.stringify(s);
      if (txt !== raw.current) { raw.current = txt; setState(s); }
      fails.current = 0;
      setConn('live');
      setLastOk(Date.now());
    } catch {
      // uma falha isolada não derruba o indicador; duas seguidas (ou a primeira carga) sim
      if (++fails.current >= 2 || !raw.current) setConn('down');
    } finally {
      clearTimeout(to);
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, POLL_MS);
    const vis = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [refresh]);

  return { state, conn, lastOk, refresh };
}

/** Largura de celular: mesma quebra do bloco "celular" em styles.css. */
export const MOBILE = '(max-width: 720px)';

export function useMedia(query: string): boolean {
  const [m, setM] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query), f = () => setM(mq.matches);
    mq.addEventListener('change', f); f();
    return () => mq.removeEventListener('change', f);
  }, [query]);
  return m;
}

/** Força um re-render a cada `ms` (relógios e "há X s"). */
export function useTick(ms: number, on = true) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms, on]);
}
