import type { ReactNode } from 'react';
import type { UpdateInfo } from '../api';
import type { Conn } from '../hooks';
import { useTick } from '../hooks';
import { cx } from '../format';
import { PAGES, href, type Page } from '../router';

// Ícones próprios, traço quadrado de 1.6 px, na mesma linguagem do logotipo.
const I: Record<Page, ReactNode> = {
  geral: <><rect x="3" y="3" width="8" height="10" /><rect x="13" y="3" width="8" height="6" /><rect x="13" y="11" width="8" height="10" /><rect x="3" y="15" width="8" height="6" /></>,
  maquinas: <><rect x="3" y="4" width="18" height="6" /><rect x="3" y="14" width="18" height="6" /><path d="M6.5 7h2M6.5 17h2M17 7h.5M17 17h.5" /></>,
  grupos: <><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="8.5" y="14" width="7" height="7" /><path d="M6.5 10v2.5h11V10M12 12.5V14" /></>,
  terminal: <><rect x="3" y="4" width="18" height="16" /><path d="M7 9l3.5 3L7 15M12.5 15.5H17" /></>,
  runs: <><path d="M4 6h3M4 12h3M4 18h3M10 6h10M10 12h10M10 18h6" /></>,
  custos: <><path d="M3 3v18h18" /><path d="M6.5 16l4-5 3.5 3 5.5-8" /></>,
  atividade: <><path d="M3 12h4l2.5-7 4 14 2.5-7H21" /></>,
  ajustes: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><rect x="13" y="4.5" width="4" height="5" /><rect x="7" y="14.5" width="4" height="5" /></>,
};

interface Props {
  page: Page; conn: Conn; lastOk: number; update: UpdateInfo | null;
  badges: Partial<Record<Page, { text: string; tone?: 'amber' | 'red' | 'lime' }>>;
  /** texto curto que troca o rótulo enquanto algo acontece (ex.: "1 ligando") */
  notes?: Partial<Record<Page, string>>;
}

export function Rail({ page, conn, lastOk, update, badges, notes }: Props) {
  useTick(1000, conn === 'down');
  const secs = lastOk ? Math.floor((Date.now() - lastOk) / 1000) : null;
  return (
    <nav className="nav" aria-label="Páginas">
      <a className="nav-logo" href={href('geral')} title="Colab Control">
        <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
          <rect x="1" y="1" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M6 22 L13 10 L19 18 L26 8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />
        </svg>
      </a>
      <div className="nav-items">
        {PAGES.map((p, i) => {
          const b = badges[p.page];
          return (
            <a key={p.page} href={href(p.page)} className={cx('nav-i', page === p.page && 'on')} aria-current={page === p.page ? 'page' : undefined} title={`${p.title} (tecla ${i + 1})`}>
              <kbd>{i + 1}</kbd>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" aria-hidden="true">{I[p.page]}</svg>
              {notes?.[p.page] ? <span className="note">{notes[p.page]}</span> : <span>{p.label}</span>}
              {b && <em className={b.tone}>{b.text}</em>}
            </a>
          );
        })}
      </div>
      <a className={cx('nav-live', 'c-' + conn)} href={href('ajustes')}
        title={conn === 'live' ? 'Ao vivo: atualiza a cada 2,5 s' : conn === 'down' ? 'Sem resposta do servidor' : 'Conectando…'}>
        <i className="lamp" />
        <b>{conn === 'live' ? 'AO VIVO' : conn === 'boot' ? 'LIGANDO' : 'SEM SINAL'}</b>
        <span>{conn === 'down' && secs != null ? `há ${secs}s` : update ? `v${update.current.replace(/^v/i, '')}${update.available ? ' ↑' : ''}` : '2,5 s'}</span>
      </a>
    </nav>
  );
}
