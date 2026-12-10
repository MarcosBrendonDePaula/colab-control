import { useEffect, useRef, useState } from 'react';
import { clock, cx } from '../format';
import { toast } from '../toast';
import type { PageProps } from './ctx';

const STATUS: Record<string, string> = { idle: 'em dia', downloading: 'baixando…', restarting: 'reiniciando…', error: 'falhou' };

export function Settings({ state: s, actions }: PageProps) {
  const c = s.config, u = s.update;
  const [idle, setIdle] = useState(String(c.idleMin));
  const [rate, setRate] = useState(String(c.rateAlert));
  const focus = useRef<string | null>(null);
  useEffect(() => { // acompanha mudanças feitas por outros (skill/agentes) sem atropelar o que está sendo digitado
    if (focus.current !== 'idle') setIdle(String(c.idleMin));
    if (focus.current !== 'rate') setRate(String(c.rateAlert));
  }, [c.idleMin, c.rateAlert]);
  const commitIdle = () => {
    focus.current = null;
    const n = Math.round(Number(idle));
    if (!isFinite(n) || n < 5) { setIdle(String(c.idleMin)); toast.err('O mínimo é 5 minutos.'); return; }
    if (n !== c.idleMin) actions.saveConfig({ idleMin: n }); else setIdle(String(n));
  };
  const commitRate = () => {
    focus.current = null;
    const n = Number(rate.replace(',', '.'));
    if (!isFinite(n) || n < 0) { setRate(String(c.rateAlert)); return; }
    if (n !== c.rateAlert) actions.saveConfig({ rateAlert: n }); else setRate(String(n));
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); };
  const busy = u?.status === 'downloading' || u?.status === 'restarting';
  return (
    <div className="page set-page">
      <div className="set-col">
        <section className="panel">
          <header className="panel-h"><h2>Economia</h2><span className="panel-c">vale para todas as máquinas</span></header>
          <div className="set-row">
            <div><b>Desligar máquinas ociosas</b><p>Encerra sozinha a máquina que ficar sem atividade pelo tempo abaixo. "Manter", em cada máquina, abre exceção.</p></div>
            <button type="button" role="switch" aria-checked={c.autoStop} aria-label="Desligar máquinas ociosas" className={cx('sw big', c.autoStop && 'on')} onClick={() => actions.saveConfig({ autoStop: !c.autoStop })}><i /></button>
          </div>
          <div className={cx('set-row', !c.autoStop && 'dim')}>
            <div><b>Tempo de ociosidade</b><p>Minutos sem atividade até desligar (mínimo 5).</p></div>
            <label className="unit"><input className="nin big" inputMode="numeric" value={idle} aria-label="Minutos de ociosidade"
              onFocus={() => { focus.current = 'idle'; }} onChange={(e) => setIdle(e.target.value)} onBlur={commitIdle} onKeyDown={onKey} /><span>min</span></label>
          </div>
          <div className="set-row">
            <div><b>Limite de alerta de gasto</b><p>Acima disso o gasto fica vermelho e entra em "Atenção". Use 0 para desativar.</p></div>
            <label className="unit"><input className="nin big" inputMode="decimal" value={rate} aria-label="Limite de alerta em CU por hora"
              onFocus={() => { focus.current = 'rate'; }} onChange={(e) => setRate(e.target.value)} onBlur={commitRate} onKeyDown={onKey} /><span>CU/h</span></label>
          </div>
        </section>

        <section className="panel">
          <header className="panel-h"><h2>Versão</h2>{u && <span className={cx('panel-c', u.status === 'error' && 'bad')}>{u.available && u.status === 'idle' ? 'atualização disponível' : STATUS[u.status] ?? u.status}</span>}</header>
          {!u ? <p className="panel-n">Este servidor é de uma versão anterior e não informa versão nem atualizações.</p> : (
            <>
              <dl className="facts pad">
                <div><dt>instalada</dt><dd>{u.current}</dd></div>
                <div><dt>mais recente</dt><dd className={cx(u.available && 'new')}>{u.latest ?? '—'}</dd></div>
                <div><dt>checada</dt><dd>{u.checkedAt ? clock(u.checkedAt) : 'nunca'}</dd></div>
                <div><dt>atualização automática</dt><dd>{u.canSelfUpdate ? 'disponível' : 'não nesta instalação'}</dd></div>
              </dl>
              {u.status === 'error' && u.error && <p className="rd-note warn">{u.error}</p>}
              {u.available && u.notes && <pre className="notes-pre">{u.notes}</pre>}
              <div className="set-a">
                {u.available && u.canSelfUpdate && <button className="btn primary" disabled={busy} onClick={actions.startUpdate}>{busy ? 'Atualizando…' : `Atualizar para ${u.latest ?? 'a nova versão'}`}</button>}
                <button className="btn" disabled={busy} onClick={actions.checkUpdate}>Verificar agora</button>
                {u.url && <a className="btn" href={u.url} target="_blank" rel="noreferrer">Ver release</a>}
              </div>
            </>
          )}
        </section>

        <section className="panel">
          <header className="panel-h"><h2>Atalhos</h2></header>
          <div className="keys">
            <span><kbd>1</kbd>–<kbd>8</kbd> trocar de página</span>
            <span><kbd>Enter</kbd> roda no terminal</span>
            <span><kbd>Ctrl+C</kbd> interrompe o seu comando (ou só para de acompanhar o de outro agente)</span>
            <span><kbd>↑</kbd><kbd>↓</kbd> histórico</span>
            <span><kbd>Ctrl+L</kbd> limpa</span>
            <span><kbd>Esc</kbd> fecha diálogos</span>
          </div>
        </section>
      </div>

      <section className="panel steps-p">
        <header className="panel-h"><h2>Primeiros passos</h2><span className="panel-c">do zero ao primeiro comando</span></header>
        <ol className="steps">
          <li><b>Entre na sua conta Google</b>
            <p>Num terminal seu (não no chat do agente), rode <code>colab new</code>. Ele mostra uma URL: abra, aprove e cole o código <em>na janela do terminal</em>. Depois rode <code>colab stop</code>. Só é preciso na primeira vez ou quando o login expirar.</p></li>
          <li><b>Aceite os termos do Colab</b>
            <p>Abra <a href="https://colab.research.google.com" target="_blank" rel="noreferrer">colab.research.google.com</a> uma vez e aceite os termos. Em conta nova, sem isso toda tentativa de ligar máquina responde <code>HTTP 503</code>.</p></li>
          <li><b>Ligue uma máquina</b>
            <p>Aqui, em <a href="#/maquinas">Máquinas</a> → "Ligar máquina"; ou peça ao agente; ou pela skill: <code>bash skill/scripts/colab-new.sh vm1 --gpu L4</code>. Limites da conta: ~4 sessões ao mesmo tempo, só 1 L4; A100 e G4 costumam responder 503 (sem capacidade).</p></li>
          <li><b>Rode comandos</b>
            <p>No <a href="#/terminal">Terminal</a> desta página, ou pela skill: <code>bash skill/scripts/colab-sh.sh vm1 "nvidia-smi"</code>. Para o que passa de ~10 min (instalações grandes, suítes, treino), use <code>colab-bg.sh</code>: o comando roda destacado na VM e sobrevive a quedas de conexão.</p></li>
          <li><b>Várias máquinas em paralelo</b>
            <p>Crie um grupo em <a href="#/grupos">Grupos</a> ou com <code>colab-group.sh create ci L4 highmem*2 --purpose "suíte de integração"</code>. Desligar o grupo encerra só as máquinas dele.</p></li>
          <li><b>Acompanhe e desligue</b>
            <p>Tudo que roda aparece em <a href="#/runs">Execuções</a>, com a saída ao vivo. Máquina ligada gasta CU mesmo parada: desligue ao terminar. O auto-desligar acima é a rede de segurança.</p></li>
        </ol>
        <p className="panel-n"><b>Código 255</b> numa execução significa conexão perdida com a VM (ou comando preso, encerrado pelo servidor após 2 min sem saída com a VM ociosa). O comando pode ter continuado lá: confira antes de repetir.</p>
      </section>
    </div>
  );
}
