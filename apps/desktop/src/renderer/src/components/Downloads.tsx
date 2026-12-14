/**
 * Indicador discreto na barra lateral e painel da fila de downloads de charts (progresso, cancelar,
 * tentar de novo, mostrar o arquivo). Só aparece quando há algo na fila desta sessão.
 */
import { useState } from 'react';
import type { DownloadJobDTO } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { Modal, useAction } from './ui';
import { fmtNumber, tx } from '../i18n';
import { ACTIVE, useSourceJobs } from './ChartFinder';

const fmtMB = (b: number) => (b >= 1024 * 1024 ? `${fmtNumber(b / 1024 / 1024, { maximumFractionDigits: 1 })} MB` : `${fmtNumber(Math.ceil(b / 1024))} KB`);

const STATE = (): Record<DownloadJobDTO['state'], { cls: string; label: string }> => ({
  queued: { cls: '', label: tx('Na fila', 'Queued') },
  downloading: { cls: 'info', label: tx('Baixando', 'Downloading') },
  done: { cls: 'ok', label: tx('Instalada', 'Installed') },
  already: { cls: 'ok', label: tx('Já estava instalada', 'Already installed') },
  failed: { cls: 'err', label: tx('Falhou', 'Failed') },
  cancelled: { cls: '', label: tx('Cancelada', 'Cancelled') },
});

export function DownloadsIndicator() {
  const jobs = useSourceJobs();
  const [open, setOpen] = useState(false);
  if (!jobs.length) return null;
  const active = jobs.filter((j) => ACTIVE.has(j.state)).length;
  const failed = jobs.filter((j) => j.state === 'failed').length;
  return (
    <>
      <nav className="nav" style={{ paddingTop: 0 }}>
        <button className="nav-item dl-indicator" onClick={() => setOpen(true)} title={tx('Fila de downloads de charts', 'Chart download queue')}>
          <Icon name="download" />
          <span style={{ flex: 1 }}>{tx('Downloads', 'Downloads')}</span>
          {active > 0 && <span className="dl-count">{active}</span>}
          {failed > 0 && <span className="dl-count err">{failed}</span>}
        </button>
      </nav>
      {open && <DownloadsDialog jobs={jobs} onClose={() => setOpen(false)} />}
    </>
  );
}

function DownloadsDialog(props: { jobs: DownloadJobDTO[]; onClose: () => void }) {
  const run = useAction();
  const finished = props.jobs.filter((j) => !ACTIVE.has(j.state)).length;
  const footer = (
    <>
      <a className="btn ghost" href="#/settings" onClick={props.onClose}>
        <Icon name="gear" size={15} /> {tx('Histórico e desfazer', 'History and undo')}
      </a>
      <div className="spacer" />
      <button className="btn ghost" disabled={!finished} onClick={() => void run(() => api.sources.clearFinished())}>
        {tx('Limpar concluídas', 'Clear finished')}
      </button>
      <button className="btn" onClick={props.onClose}>
        {tx('Fechar', 'Close')}
      </button>
    </>
  );
  return (
    <Modal title={tx('Downloads de charts', 'Chart downloads')} onClose={props.onClose} wide icon="download" footer={footer}>
      <div className="cf-list">
        {[...props.jobs].reverse().map((j) => {
          const st = STATE()[j.state];
          const pct = j.total ? Math.round((j.received / j.total) * 100) : null;
          return (
            <div className="cf-item" key={j.id}>
              <div className="cf-main">
                <div className="cf-title">
                  <b>{j.title}</b> <span className="muted">— {j.artist}</span>
                </div>
                <div className="cf-meta small muted">
                  <span className={`pill ${st.cls}`}>{st.label}</span>
                  {j.charter && <span>{j.charter}</span>}
                  {j.received > 0 && <span>· {j.total ? `${fmtMB(j.received)} / ${fmtMB(j.total)}` : fmtMB(j.received)}</span>}
                  {j.attempts > 1 && <span>· {tx(`${j.attempts} tentativas`, `${j.attempts} attempts`)}</span>}
                </div>
                {j.state === 'downloading' && (
                  <div className="bar">
                    <div style={{ width: `${pct ?? 5}%` }} />
                  </div>
                )}
                {j.error && j.state === 'failed' && <div className="small" style={{ color: 'var(--err)' }}>{j.error.message}</div>}
                {j.path && <div className="small muted mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.path}</div>}
              </div>
              <div className="cf-actions">
                {ACTIVE.has(j.state) && (
                  <button className="btn ghost sm" onClick={() => void run(() => api.sources.cancel(j.id))}>
                    {tx('Cancelar', 'Cancel')}
                  </button>
                )}
                {(j.state === 'failed' || j.state === 'cancelled') && (
                  <button className="btn sm" onClick={() => void run(() => api.sources.retry(j.id))}>
                    <Icon name="refresh" size={14} /> {tx('Tentar de novo', 'Try again')}
                  </button>
                )}
                {j.path && (j.state === 'done' || j.state === 'already') && (
                  <button className="btn ghost sm" onClick={() => void api.shell.showItem(j.path!)}>
                    <Icon name="folder" size={14} /> {tx('Mostrar', 'Show')}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="hint" style={{ marginTop: 12, lineHeight: 1.55 }}>
        {tx(
          'A fila vale só enquanto o app está aberto; as instalações concluídas ficam no histórico (Configurações › Fontes de charts), onde dá para desfazer. Depois de instalar, atualize as músicas no YARG e exporte o songs.json de novo.',
          'The queue lasts only while the app is open; finished installs stay in the history (Settings › Chart sources), where you can undo them. After installing, refresh the songs in YARG and export songs.json again.',
        )}
      </div>
    </Modal>
  );
}
