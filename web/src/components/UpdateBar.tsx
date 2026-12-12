import type { UpdateInfo } from '../api';
import type { Conn } from '../hooks';

interface Props { upd: UpdateInfo; updating: boolean; conn: Conn; onUpdate: () => void; onDismiss: () => void; dismissed: boolean }

/** Aviso de nova versão e progresso da atualização (o servidor reinicia sozinho; a página recarrega quando ele volta). */
export function UpdateBar({ upd, updating, conn, onUpdate, onDismiss, dismissed }: Props) {
  const target = upd.latest ? ` ${upd.latest}` : '';
  if (updating || upd.status === 'downloading' || upd.status === 'restarting') {
    const restarting = upd.status === 'restarting' || conn === 'down';
    return (
      <div className="banner update busy" role="status">
        <b>ATUALIZANDO</b>
        <span>{restarting ? `Reiniciando o servidor na versão${target}… a página recarrega sozinha quando ele voltar.` : `Baixando a versão${target}…`}</span>
        <i className="prog" aria-hidden="true" />
      </div>
    );
  }
  if (upd.status === 'error') {
    return (
      <div className="banner update err">
        <b>ATUALIZAÇÃO FALHOU</b>
        <span>{upd.error || 'O servidor não conseguiu atualizar.'}</span>
        {upd.canSelfUpdate && upd.available && <button className="btn sm" onClick={onUpdate}>Tentar de novo</button>}
        {upd.url && <a className="btn sm" href={upd.url} target="_blank" rel="noreferrer">Ver release</a>}
      </div>
    );
  }
  if (!upd.available || dismissed) return null;
  return (
    <div className="banner update">
      <b>NOVA VERSÃO{target}</b>
      <span title={upd.notes}>disponível (você está na {upd.current}){upd.notes && <span className="upd-n"> — {upd.notes.split('\n')[0]}</span>}</span>
      {upd.canSelfUpdate
        ? <button className="btn sm primary" onClick={onUpdate}>Atualizar</button>
        : upd.url ? <a className="btn sm primary" href={upd.url} target="_blank" rel="noreferrer">Ver release</a> : null}
      {upd.canSelfUpdate && upd.url && <a className="lnk" href={upd.url} target="_blank" rel="noreferrer">notas</a>}
      <button className="x" onClick={onDismiss} aria-label="Dispensar aviso" title="Dispensar">×</button>
    </div>
  );
}
