import { useEffect, useRef, useState } from 'react';
import { streamUrl } from '../api';
import { cx, stripAnsi } from '../format';

const MAX = 400_000;

/** Saída de um run por SSE. A conexão existe só enquanto o componente está montado e o run não terminou. */
export function RunLog({ id, fill }: { id: string; fill?: boolean }) {
  const [text, setText] = useState('');
  const [st, setSt] = useState<'live' | 'done' | 'lost'>('live');
  const [rc, setRc] = useState<string | null>(null);
  const pre = useRef<HTMLPreElement>(null), stick = useRef(true);
  useEffect(() => {
    let buf = '', raf = 0;
    setText(''); setSt('live'); setRc(null); stick.current = true;
    const flush = () => { raf = 0; setText(buf); };
    const es = new EventSource(streamUrl(id));
    es.addEventListener('out', (e) => {
      buf += stripAnsi((JSON.parse((e as MessageEvent).data) as { text: string }).text);
      if (buf.length > MAX) buf = '[… início cortado …]\n' + buf.slice(-MAX);
      if (!raf) raf = requestAnimationFrame(flush);
    });
    es.addEventListener('done', (e) => { es.close(); setSt('done'); try { setRc((JSON.parse((e as MessageEvent).data) as { rc: string }).rc); } catch { /* sem rc */ } });
    es.onerror = () => { es.close(); setSt((s) => (s === 'done' ? s : 'lost')); };
    return () => { es.close(); if (raf) cancelAnimationFrame(raf); };
  }, [id]);
  useEffect(() => { const el = pre.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [text]);
  return (
    <div className={cx('run-log', fill && 'fill')}>
      <pre ref={pre} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 30; }}>
        {text || (st === 'live' ? 'aguardando saída…' : st === 'done' ? '(sem saída)' : '')}
      </pre>
      <div className={cx('run-log-f', st)}>
        {st === 'live' ? <><i />saída ao vivo</> : st === 'done' ? `saída completa${rc != null ? ` · código ${rc}` : ''}` : 'conexão perdida — reabra para recarregar'}
        <code>{id}</code>
      </div>
    </div>
  );
}
