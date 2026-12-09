import { useEffect, useRef, type ReactNode } from 'react';
import { cx } from '../format';

interface Props { title: string; kicker?: string; onClose: () => void; children: ReactNode; wide?: boolean }

export function Modal({ title, kicker, onClose, children, wide }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    (el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('input,button'))?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('keydown', key, true); prev?.focus?.(); };
  }, []);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={cx('modal', wide && 'wide')} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-h">
          {kicker && <span className="kicker">{kicker}</span>}
          <h2>{title}</h2>
          <button className="x" onClick={onClose} aria-label="Fechar">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface ConfirmSpec { title: string; body: ReactNode; action: string; run: () => void | Promise<void> }

export function Confirm({ spec, onClose }: { spec: ConfirmSpec; onClose: () => void }) {
  return (
    <Modal title={spec.title} kicker="Confirmação" onClose={onClose}>
      <div className="modal-b confirm-b">{spec.body}</div>
      <div className="modal-f">
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn danger solid" data-autofocus onClick={() => { onClose(); void spec.run(); }}>{spec.action}</button>
      </div>
    </Modal>
  );
}
