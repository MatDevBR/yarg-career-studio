/**
 * Versão e atualizações: cartão "Sobre e atualizações" (Configurações), diálogo da nova versão e
 * o observador global (aviso na abertura, instalação anterior que falhou, "atualizado para X").
 * As notas chegam como texto puro do main (nunca HTML).
 */
import { useCallback, useEffect, useState } from 'react';
import type { AppInfo, UpdateState } from '../../../shared/update';
import { api } from '../api';
import { Icon } from './Icon';
import { Field, Modal, fmtDate, useAction, useToast } from './ui';
import { fmtNumber, tx } from '../i18n';

const OPEN_EVENT = 'ycs:open-update';
export const openUpdateDialog = () => window.dispatchEvent(new Event(OPEN_EVENT));

export function useUpdateState(): UpdateState | null {
  const [s, setS] = useState<UpdateState | null>(null);
  useEffect(() => {
    let alive = true;
    void api.updates.state().then((v) => alive && setS(v), () => {});
    const off = api.updates.onState((v) => alive && setS(v));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return s;
}

export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    void api.app.info().then(setInfo, () => {});
  }, []);
  return info;
}

const mb = (n: number) => `${fmtNumber(Math.round((n / 1_048_576) * 10) / 10)} MB`;

const CHANNEL_LABEL = () => ({ alpha: 'Alpha', beta: 'Beta', rc: tx('Candidata', 'Release candidate'), stable: tx('Estável', 'Stable') });

function statusText(s: UpdateState): string {
  if (s.status === 'disabled') {
    if (s.disabledReason === 'dev') return tx('Desligadas no modo desenvolvimento (código-fonte). O app instalado se atualiza sozinho.', 'Off in development mode (source code). The installed app updates itself.');
    if (s.disabledReason === 'no-key') return tx('Esta build não tem chave de verificação de atualizações; por segurança, elas ficam desligadas.', 'This build has no update verification key; for safety, updates are off.');
    return tx('Desligadas neste modo.', 'Off in this mode.');
  }
  switch (s.status) {
    case 'checking':
      return tx('Verificando…', 'Checking…');
    case 'up-to-date':
      return tx('Você está na versão mais recente.', 'You are on the latest version.');
    case 'available':
      return tx(`Versão ${s.available?.version} disponível.`, `Version ${s.available?.version} available.`);
    case 'downloading':
      return tx(`Baixando… ${Math.floor(s.progress?.percent ?? 0)}%`, `Downloading… ${Math.floor(s.progress?.percent ?? 0)}%`);
    case 'verifying':
      return tx('Conferindo a autenticidade do download…', 'Checking the download authenticity…');
    case 'ready':
      return s.installOnQuit
        ? tx(`A versão ${s.available?.version} será instalada quando você fechar o app.`, `Version ${s.available?.version} will be installed when you close the app.`)
        : tx(`Versão ${s.available?.version} baixada e verificada, pronta para instalar.`, `Version ${s.available?.version} downloaded and verified, ready to install.`);
    case 'error':
      return s.error?.message ?? tx('Falha nas atualizações.', 'Update failure.');
    default:
      return s.lastCheckAt ? '' : tx('Ainda não verificado nesta sessão.', 'Not checked yet in this session.');
  }
}

// ------------------------------------------------------------ Configurações › Sobre e atualizações

export function AboutCard() {
  const run = useAction();
  const info = useAppInfo();
  const s = useUpdateState();
  if (!info || !s) return null;
  const modeLabel = { installer: tx('Instalado', 'Installed'), portable: tx('Portátil', 'Portable'), dev: tx('Desenvolvimento (dados separados)', 'Development (separate data)') }[info.mode];
  const busy = ['checking', 'downloading', 'verifying'].includes(s.status);
  return (
    <>
      <div className="section-title">{tx('Sobre e atualizações', 'About & updates')}</div>
      <div className="panel panel-pad ai-form">
        {s.testFeed && (
          <div className="callout warn" style={{ marginBottom: 12 }}>
            <Icon name="alert" />
            <div>{tx('MODO DE TESTE DE ATUALIZAÇÃO: feed e chave definidos por variáveis de ambiente.', 'UPDATE TEST MODE: feed and key set by environment variables.')}</div>
          </div>
        )}
        <dl className="kv" style={{ marginBottom: 14 }}>
          <dt>{tx('Versão', 'Version')}</dt>
          <dd>
            <strong>{info.version}</strong> <span className="pill">{CHANNEL_LABEL()[info.channel]}</span>
          </dd>
          <dt>{tx('Modo', 'Mode')}</dt>
          <dd>{modeLabel}</dd>
          <dt>Electron / Chromium</dt>
          <dd>
            {info.electron} / {info.chrome}
          </dd>
          <dt>{tx('Pasta de dados', 'Data folder')}</dt>
          <dd>
            {info.dataDir}{' '}
            <button className="btn ghost" style={{ height: 24, padding: '0 8px', marginLeft: 6 }} onClick={() => void run(() => api.app.openDataFolder())}>
              <Icon name="folder" size={14} /> {tx('Abrir', 'Open')}
            </button>
          </dd>
          <dt>{tx('Backups automáticos', 'Automatic backups')}</dt>
          <dd>{info.backupsDir}</dd>
        </dl>
        <p className="small muted" style={{ marginTop: 0 }}>
          {tx(
            'Atualizar nunca apaga campanhas, capas, configurações, chaves nem a biblioteca: a instalação fica separada dos dados, e a primeira abertura de cada versão nova faz um backup automático (os 5 mais recentes são mantidos).',
            'Updating never deletes campaigns, covers, settings, keys or the library: the installation is kept apart from the data, and the first launch of each new version makes an automatic backup (the 5 most recent are kept).',
          )}
        </p>
        {s.previousInstallFailed && (
          <div className="callout err" style={{ marginBottom: 12 }}>
            <Icon name="alert" />
            <div>{failedInstallText(s.previousInstallFailed)}</div>
          </div>
        )}
        <Field label={tx('Atualizações', 'Updates')} hint={statusText(s)}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn" disabled={s.status === 'disabled' || busy} onClick={() => void run(() => api.updates.check())}>
              <Icon name="refresh" /> {tx('Verificar atualizações', 'Check for updates')}
            </button>
            {s.available && (
              <button className="btn primary" onClick={openUpdateDialog}>
                <Icon name="download" /> {tx(`Ver a versão ${s.available.version}`, `See version ${s.available.version}`)}
              </button>
            )}
          </div>
        </Field>
        <label className="checkbox">
          <input type="checkbox" checked={s.checkOnStartup} disabled={s.status === 'disabled'} onChange={(e) => void run(() => api.updates.setAutoCheck(e.target.checked))} />
          {tx('Verificar ao abrir o app (sem internet, o app segue normalmente)', 'Check when the app opens (without internet, the app works normally)')}
        </label>
      </div>
    </>
  );
}

const failedInstallText = (version: string) =>
  tx(
    `A instalação da versão ${version} iniciada na última sessão não foi concluída. Seus dados não foram alterados. Tente de novo por aqui ou baixe o instalador na página de releases.`,
    `The installation of version ${version} started in the last session did not finish. Your data was not changed. Try again from here or download the installer from the releases page.`,
  );

// ------------------------------------------------------------ diálogo da nova versão

export function UpdateDialog({ s, onClose }: { s: UpdateState; onClose: () => void }) {
  const run = useAction();
  const a = s.available;
  if (!a) return null;
  const close = () => {
    if (s.status === 'available') void api.updates.postpone();
    onClose();
  };
  const p = s.progress;
  let footer;
  if (s.status === 'available' && s.portable) {
    footer = (
      <>
        <button className="btn ghost" onClick={close}>{tx('Mais tarde', 'Later')}</button>
        <button className="btn primary" onClick={() => void run(() => api.shell.openExternal(a.pageUrl))}>
          <Icon name="link" /> {tx('Abrir página de download', 'Open download page')}
        </button>
      </>
    );
  } else if (s.status === 'available') {
    footer = (
      <>
        <button className="btn ghost" onClick={() => void run(async () => (await api.updates.skip(a.version), onClose()))}>{tx('Pular esta versão', 'Skip this version')}</button>
        <div className="spacer" />
        <button className="btn ghost" onClick={close}>{tx('Mais tarde', 'Later')}</button>
        <button className="btn primary" onClick={() => void run(() => api.updates.download())}>
          <Icon name="download" /> {tx('Baixar e instalar', 'Download and install')}
        </button>
      </>
    );
  } else if (s.status === 'ready' && !s.installOnQuit) {
    footer = (
      <>
        <button className="btn ghost" onClick={() => void run(async () => (await api.updates.install('on-quit'), onClose()))}>{tx('Instalar ao fechar o app', 'Install when the app closes')}</button>
        <button className="btn primary" onClick={() => void run(() => api.updates.install('now'))}>
          <Icon name="refresh" /> {tx('Reiniciar e instalar agora', 'Restart and install now')}
        </button>
      </>
    );
  } else if (s.status === 'error') {
    footer = (
      <>
        <button className="btn ghost" onClick={() => void run(() => api.shell.openExternal(a.pageUrl))}>
          <Icon name="link" /> {tx('Página de releases', 'Releases page')}
        </button>
        {!s.portable && s.error?.kind !== 'signature' && (
          <button className="btn primary" onClick={() => void run(() => api.updates.download())}>{tx('Tentar de novo', 'Try again')}</button>
        )}
      </>
    );
  } else {
    footer = <button className="btn ghost" onClick={onClose}>{tx('Fechar', 'Close')}</button>;
  }
  return (
    <Modal title={tx(`Nova versão: ${a.version}`, `New version: ${a.version}`)} icon="download" onClose={close} footer={footer} wide>
      <div className="small muted" style={{ marginBottom: 10 }}>
        {tx('Versão atual', 'Current version')}: {s.currentVersion}
        {a.date ? ` · ${tx('publicada em', 'published on')} ${fmtDate(a.date)}` : ''}
        {a.sizeBytes ? ` · ${mb(a.sizeBytes)}` : ''}
      </div>
      <div className="section-title" style={{ marginTop: 0 }}>{tx('Novidades', "What's new")}</div>
      <pre className="update-notes">{a.notes || tx('Esta versão não trouxe notas.', 'This version has no notes.')}</pre>
      {s.status === 'downloading' && p && (
        <div style={{ marginTop: 12 }}>
          <div className="bar" style={{ width: '100%' }}>
            <div style={{ width: `${Math.min(100, p.percent)}%` }} />
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>
            {Math.floor(p.percent)}% · {mb(p.transferred)} / {mb(p.total)}
            {p.bytesPerSecond > 0 ? ` · ${mb(p.bytesPerSecond)}/s` : ''}
          </div>
        </div>
      )}
      {s.status === 'verifying' && <div className="callout info" style={{ marginTop: 12 }}><Icon name="shield" /><div>{statusText(s)}</div></div>}
      {s.status === 'ready' && (
        <div className="callout ok" style={{ marginTop: 12 }}>
          <Icon name="shield" />
          <div>
            {statusText(s)}{' '}
            {tx(
              'Suas campanhas, capas, configurações e chaves ficam onde estão; a versão nova faz um backup automático na primeira abertura.',
              'Your campaigns, covers, settings and keys stay where they are; the new version makes an automatic backup on first launch.',
            )}
          </div>
        </div>
      )}
      {s.status === 'error' && s.error && (
        <div className="callout err" style={{ marginTop: 12 }}>
          <Icon name="alert" />
          <div>{s.error.message}</div>
        </div>
      )}
      {s.portable && s.status === 'available' && (
        <p className="small muted" style={{ marginTop: 12 }}>
          {tx('A versão portátil não se atualiza sozinha: baixe o novo .exe portátil (ou o instalador) na página da versão.', 'The portable version does not update itself: download the new portable .exe (or the installer) from the version page.')}
        </p>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------ observador global

/** Abre o diálogo quando a verificação automática acha versão nova; avisos da abertura em toast. */
export function UpdateWatcher() {
  const s = useUpdateState();
  const info = useAppInfo();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, [show]);
  // Aviso automático: uma vez por versão nova em cada sessão (recarregar a janela não reabre).
  useEffect(() => {
    const v = s?.available?.version;
    if (!s?.prompt || !v || sessionStorage.getItem(`ycs-update-prompted-${v}`)) return;
    sessionStorage.setItem(`ycs-update-prompted-${v}`, '1');
    setOpen(true);
  }, [s?.prompt, s?.available?.version]);
  // Avisos da abertura, uma vez por sessão (a troca de idioma recarrega a janela).
  useEffect(() => {
    if (!info || !s || sessionStorage.getItem('ycs-startup-notes')) return;
    sessionStorage.setItem('ycs-startup-notes', '1');
    if (info.updatedFrom) toast('ok', tx(`Atualizado de ${info.updatedFrom} para ${info.version}. Backup dos dados feito antes de abrir.`, `Updated from ${info.updatedFrom} to ${info.version}. Data backed up before opening.`));
    if (s.previousInstallFailed) toast('err', failedInstallText(s.previousInstallFailed));
  }, [info, s, toast]);

  if (!s || !open || !s.available) return null;
  return <UpdateDialog s={s} onClose={() => setOpen(false)} />;
}

/** Atalho na barra lateral quando há versão nova (some se o usuário pulou a versão). */
export function UpdateBadge() {
  const s = useUpdateState();
  if (!s?.available || !['available', 'downloading', 'verifying', 'ready', 'error'].includes(s.status)) return null;
  return (
    <button className="nav-item update-badge" onClick={openUpdateDialog}>
      <Icon name="download" /> {s.status === 'ready' ? tx('Atualização pronta', 'Update ready') : tx(`Versão ${s.available.version}`, `Version ${s.available.version}`)}
    </button>
  );
}
