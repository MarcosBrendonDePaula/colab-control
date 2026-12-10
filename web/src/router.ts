import { useEffect, useState } from 'react';

// Roteamento por hash: funciona servido por arquivo estático e dentro do app Tauri.
export type Page = 'geral' | 'maquinas' | 'grupos' | 'terminal' | 'runs' | 'custos' | 'atividade' | 'ajustes';
export interface Route { page: Page; arg: string | null }

export const PAGES: { page: Page; slug: string; label: string; title: string }[] = [
  { page: 'geral', slug: '', label: 'Geral', title: 'Visão geral' },
  { page: 'maquinas', slug: 'maquinas', label: 'Máquinas', title: 'Máquinas' },
  { page: 'grupos', slug: 'grupos', label: 'Grupos', title: 'Grupos' },
  { page: 'terminal', slug: 'terminal', label: 'Terminal', title: 'Terminal' },
  { page: 'runs', slug: 'runs', label: 'Execuções', title: 'Execuções' },
  { page: 'custos', slug: 'custos', label: 'Custos', title: 'Custos' },
  { page: 'atividade', slug: 'atividade', label: 'Atividade', title: 'Atividade' },
  { page: 'ajustes', slug: 'ajustes', label: 'Ajustes', title: 'Ajustes' },
];

const dec = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export function parse(hash: string): Route {
  const h = hash.replace(/^#/, '');
  if (!h || h === '/') return { page: 'geral', arg: null };
  if (!h.startsWith('/')) return { page: 'terminal', arg: dec(h) }; // formato antigo: #nome-da-máquina (ou #- para nenhuma)
  const [slug, ...rest] = h.slice(1).split('/');
  const p = PAGES.find((x) => x.slug === slug);
  return p ? { page: p.page, arg: rest.length ? dec(rest.join('/')) : null } : { page: 'geral', arg: null };
}

export const href = (page: Page, arg?: string | null) =>
  '#/' + PAGES.find((p) => p.page === page)!.slug + (arg ? '/' + encodeURIComponent(arg) : '');
export const go = (page: Page, arg?: string | null) => { location.hash = href(page, arg); };

export function useRoute(): Route {
  const [r, setR] = useState(() => parse(location.hash));
  useEffect(() => {
    const f = () => setR(parse(location.hash));
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return r;
}
