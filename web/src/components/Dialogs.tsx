import { useMemo, useState } from 'react';
import { api, type State } from '../api';
import { cx, num } from '../format';
import { toast } from '../toast';
import { Modal } from './Modal';

// Custos e avisos: docs/API.md ("Regras de domínio").
const TYPES: { id: string; spec: string; name: string; info: string; cost: number | null; warn?: string }[] = [
  { id: 'CPU', spec: 'cpu', name: 'CPU', info: 'padrão', cost: 0.1 },
  { id: 'HIGHMEM', spec: 'highmem', name: 'high-mem', info: 'CPU com mais RAM', cost: 0.2 },
  { id: 'T4', spec: 't4', name: 'T4', info: 'GPU 16 GB', cost: 2 },
  { id: 'L4', spec: 'l4', name: 'L4', info: 'GPU 24 GB', cost: 5, warn: 'só 1 por vez' },
  { id: 'A100', spec: 'a100', name: 'A100', info: 'GPU 40 GB', cost: 12, warn: 'costuma dar 503' },
  { id: 'G4', spec: 'g4', name: 'G4', info: 'GPU', cost: null, warn: 'costuma dar 503' },
  { id: 'H100', spec: 'h100', name: 'H100', info: 'GPU', cost: null, warn: 'sem direito no Pay As You Go' },
];
const costLabel = (c: number | null) => (c == null ? 'custo n/d' : `~${num(c, c < 1 ? 1 : 0)} CU/h`);
const SESSION_LIMIT = 4;

interface Props { state: State; onClose: () => void; refresh: () => void }

export function NewMachineDialog({ state, onClose, refresh }: Props) {
  const [name, setName] = useState(() => { let i = 1; while (state.machines.some((m) => m.name === 'vm' + i)) i++; return 'vm' + i; });
  const [gpu, setGpu] = useState('CPU');
  const [highmem, setHighmem] = useState(false);
  const [busy, setBusy] = useState(false);
  const types = TYPES.filter((t) => t.id !== 'HIGHMEM');
  const t = types.find((x) => x.id === gpu)!;
  const valid = /^[\w-]{1,40}$/.test(name.trim());
  const dup = state.machines.some((m) => m.name === name.trim());
  const notes: string[] = [];
  if (state.machines.length >= SESSION_LIMIT) notes.push(`Já há ${state.machines.length} máquinas ligadas; a conta costuma aceitar só ~${SESSION_LIMIT} sessões.`);
  if (gpu === 'L4' && state.machines.some((m) => /L4/i.test(m.hardware))) notes.push('Já existe uma L4 ligada; a conta só permite 1 L4 por vez.');
  if (t.warn && gpu !== 'L4') notes.push(`${t.name}: ${t.warn}.`);
  if (dup) notes.push(`Já existe uma máquina chamada "${name.trim()}".`);
  const cost = gpu === 'CPU' ? (highmem ? 0.2 : 0.1) : t.cost;

  const go = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await api('new', { name: name.trim(), gpu, highmem });
      toast.ok(`Ligando ${name.trim()} (${gpu}${highmem ? ' high-mem' : ''})… leva de segundos a 1 min`);
      refresh(); onClose();
    } catch (e) { toast.err(e); setBusy(false); }
  };
  return (
    <Modal title="Ligar máquina" kicker="Nova sessão do Colab" onClose={onClose}>
      <form className="modal-b" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <label className="fld"><span>Nome</span>
          <input className="tin" data-autofocus value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} maxLength={40} />
          {!valid && name && <em>Use letras, números, - e _</em>}
        </label>
        <div className="fld"><span>Tipo</span>
          <div className="types">
            {types.map((x) => (
              <button type="button" key={x.id} className={cx('type', gpu === x.id && 'on', x.warn && x.id !== 'L4' && 'risky')} onClick={() => setGpu(x.id)}>
                <b>{x.name}</b><span>{x.info}</span><span className="cost">{costLabel(x.cost)}</span>{x.warn && <span className="warn">{x.warn}</span>}
              </button>
            ))}
          </div>
        </div>
        <label className="chk"><input type="checkbox" checked={highmem} onChange={(e) => setHighmem(e.target.checked)} />
          <span><b>high-mem</b> — mais RAM e vCPUs{gpu === 'CPU' ? ' (CPU passa de ~0,1 para ~0,2 CU/h)' : ' (custa mais CU/h)'}</span></label>
        {notes.length > 0 && <ul className="notes">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        <div className="modal-f">
          <span className="est">estimativa <b>{costLabel(cost)}</b></span>
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={!valid || busy}>{busy ? 'Ligando…' : 'Ligar máquina'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function NewGroupDialog({ state, onClose, refresh }: Props) {
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const bump = (id: string, d: number) => setCounts((c) => ({ ...c, [id]: Math.max(0, Math.min(9, (c[id] ?? 0) + d)) }));
  const picked = TYPES.filter((t) => (counts[t.id] ?? 0) > 0);
  const total = picked.reduce((a, t) => a + counts[t.id], 0);
  const composition = picked.map((t) => `${counts[t.id]} ${t.name}`).join(' + ');
  const specs = useMemo(() => picked.map((t) => (counts[t.id] > 1 ? `${t.spec}*${counts[t.id]}` : t.spec)), [picked, counts]);
  const cost = picked.reduce((a, t) => a + (t.cost ?? 0) * counts[t.id], 0), unknown = picked.some((t) => t.cost == null);
  const n = name.trim(), valid = /^[a-z0-9][a-z0-9-]{0,20}$/.test(n);
  const notes: string[] = [];
  if (state.groups.some((g) => g.name === n)) notes.push(`Já existe um grupo "${n}".`);
  if (total + state.machines.length > SESSION_LIMIT) notes.push(`Com ${state.machines.length} já ligada${state.machines.length === 1 ? '' : 's'}, seriam ${total + state.machines.length} sessões; a conta costuma aceitar só ~${SESSION_LIMIT}.`);
  if ((counts.L4 ?? 0) + state.machines.filter((m) => /L4/i.test(m.hardware)).length > 1) notes.push('A conta só permite 1 L4 por vez.');
  for (const t of picked) if (t.warn && t.id !== 'L4') notes.push(`${t.name}: ${t.warn}.`);

  const go = async () => {
    if (!valid || !total || busy) return;
    setBusy(true);
    try {
      await api('group/create', { name: n, specs, purpose: purpose.trim(), owner: 'painel' });
      toast.ok(`Criando o grupo ${n} (${composition})…`);
      refresh(); onClose();
    } catch (e) { toast.err(e); setBusy(false); }
  };
  return (
    <Modal title="Criar grupo" kicker="Várias máquinas, um propósito" onClose={onClose} wide>
      <form className="modal-b" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <div className="two">
          <label className="fld"><span>Nome do grupo</span>
            <input className="tin" data-autofocus value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="ex.: treino" spellCheck={false} maxLength={21} />
            {name && !valid ? <em>Minúsculas, números e - (começa com letra ou número)</em> : <small>As máquinas se chamarão {n || 'grupo'}-1, {n || 'grupo'}-2…</small>}
          </label>
          <label className="fld"><span>Propósito</span>
            <input className="tin" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="ex.: rodar a suíte de testes em paralelo" maxLength={120} />
            <small>Aparece no cabeçalho do grupo para os outros agentes.</small>
          </label>
        </div>
        <div className="fld"><span>Composição</span>
          <div className="counters">
            {TYPES.map((t) => {
              const c = counts[t.id] ?? 0;
              return (
                <div key={t.id} className={cx('counter', c > 0 && 'on', t.warn && t.id !== 'L4' && 'risky')}>
                  <div className="counter-i"><b>{t.name}</b><span>{t.info} · {costLabel(t.cost)}</span>{t.warn && <span className="warn">{t.warn}</span>}</div>
                  <div className="stepper">
                    <button type="button" onClick={() => bump(t.id, -1)} disabled={c === 0} aria-label={`Menos ${t.name}`}>−</button>
                    <output>{c}</output>
                    <button type="button" onClick={() => bump(t.id, 1)} disabled={c >= 9} aria-label={`Mais ${t.name}`}>+</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div className={cx('compo', total > 0 && 'on')}>
          <span className="lbl">Composição</span>
          <b>{composition || 'escolha ao menos uma máquina'}</b>
          {total > 0 && <span className="est">{total} máquina{total === 1 ? '' : 's'} · ~{num(cost, 1)} CU/h{unknown ? ' + tipos sem custo conhecido' : ''}</span>}
        </div>
        {notes.length > 0 && <ul className="notes">{notes.map((x) => <li key={x}>{x}</li>)}</ul>}
        <div className="modal-f">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={!valid || !total || busy}>{busy ? 'Criando…' : 'Criar grupo'}</button>
        </div>
      </form>
    </Modal>
  );
}
