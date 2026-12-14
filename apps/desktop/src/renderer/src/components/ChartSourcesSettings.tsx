/**
 * Configurações › Fontes de charts: ativar (com aviso), pasta de destino, preferências,
 * cache e histórico de instalações com "desfazer".
 */
import { useEffect, useState } from 'react';
import type { InstallDTO } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { Field, Modal, fmtDate, useAction, useToast } from './ui';
import { fmtNumber, tx } from '../i18n';
import { SOURCES_FOCUS_KEY, useSourcesStatus } from './ChartFinder';

const fmtSize = (b: number) => (b >= 1024 * 1024 ? `${fmtNumber(b / 1024 / 1024, { maximumFractionDigits: 1 })} MB` : `${fmtNumber(Math.ceil(b / 1024))} KB`);
const OTHER = '__other__';
const installState = (i: InstallDTO) =>
  i.missing ? tx('arquivo não encontrado', 'file not found') : i.pending ? tx('aguardando o YARG', 'waiting for YARG') : tx('já no songs.json', 'already in songs.json');

export function ChartSourcesCard() {
  const run = useAction();
  const toast = useToast();
  const [st, setSt] = useSourcesStatus();
  const [installs, setInstalls] = useState<InstallDTO[]>([]);
  const [confirming, setConfirming] = useState(false);

  const reloadInstalls = () =>
    void api.sources
      .installs()
      .then(setInstalls)
      .catch(() => {});
  useEffect(() => {
    reloadInstalls();
    return api.sources.onJobs(() => reloadInstalls());
  }, []);

  // Veio do atalho "Baixar as que faltam…": rola até esta seção.
  const loaded = !!st;
  useEffect(() => {
    if (!loaded || !sessionStorage.getItem(SOURCES_FOCUS_KEY)) return;
    sessionStorage.removeItem(SOURCES_FOCUS_KEY);
    document.getElementById('chart-sources')?.scrollIntoView({ block: 'start' });
  }, [loaded]);

  if (!st) return null;
  const save = async (patch: Parameters<typeof api.sources.saveSettings>[0]) => {
    const s = await run(() => api.sources.saveSettings(patch));
    if (s) setSt(s);
  };
  const destOptions = [...new Set([...(st.destDir ? [st.destDir] : []), ...st.songFolders])];

  return (
    <>
      <div className="section-title" id="chart-sources">{tx('Fontes de charts (Chorus Encore, opcional)', 'Chart sources (Chorus Encore, optional)')}</div>
      <div className="panel panel-pad ai-form">
        <label className="checkbox">
          <input id="cs-enable" type="checkbox" checked={st.enabled} onChange={(e) => (e.target.checked ? setConfirming(true) : void save({ enabled: false }))} />
          <b>{tx('Buscar e instalar charts que faltam', 'Find and install missing charts')}</b>
        </label>
        <div className="small muted" style={{ marginLeft: 23, lineHeight: 1.55 }}>
          {tx(
            'Mostra um botão "Buscar" nas músicas ausentes das Carreiras de jogos e nas músicas pendentes do editor. Só o título e o artista da música vão para o Chorus Encore; nada é baixado sem você clicar em "Instalar". Desligado, o app não usa a internet para isso.',
            'Shows a "Find" button on missing songs in Game Careers and on pending songs in the editor. Only the song title and artist go to Chorus Encore; nothing is downloaded until you click "Install". When off, the app does not use the internet for this.',
          )}
        </div>

        <Field
          label={tx('Pasta onde instalar', 'Folder to install into')}
          hint={tx('Use uma das pastas de músicas do YARG para o jogo encontrar as charts (depois de atualizar as músicas no YARG).', 'Use one of YARG’s song folders so the game finds the charts (after refreshing the songs in YARG).')}
        >
          <div className="row" style={{ gap: 8 }}>
            <select
              className="select"
              style={{ flex: 1 }}
              value={st.destDir ?? ''}
              onChange={async (e) => {
                if (e.target.value === OTHER) {
                  const s = await run(() => api.sources.chooseDestDialog());
                  if (s) setSt(s);
                } else if (e.target.value) void save({ destDir: e.target.value });
              }}
            >
              {!st.destDir && <option value="">{tx('— escolha —', '— choose —')}</option>}
              {destOptions.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
              <option value={OTHER}>{tx('Outra pasta…', 'Another folder…')}</option>
            </select>
          </div>
          {st.destWarning && <div className="small" style={{ color: 'var(--warn)', marginTop: 6 }}>{st.destWarning}</div>}
        </Field>

        <label className="checkbox">
          <input type="checkbox" checked={st.folderPerCampaign} onChange={(e) => void save({ folderPerCampaign: e.target.checked })} />
          {tx('Criar uma pasta para cada jogo ou campanha dentro do destino', 'Create one folder per game or campaign inside the destination')}
        </label>
        <div className="small muted" style={{ marginLeft: 23, marginTop: -4, marginBottom: 6, lineHeight: 1.55 }}>
          {tx(
            'Ex.: "Rock Band 3" para a carreira do Rock Band 3. Uma chart que você já tem em outra pasta não é baixada de novo. Desligado, tudo vai direto para a pasta de destino.',
            'E.g. "Rock Band 3" for the Rock Band 3 career. A chart you already have in another folder is not downloaded again. When off, everything goes straight into the destination folder.',
          )}
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={st.noVideo} onChange={(e) => void save({ noVideo: e.target.checked })} />
          {tx('Baixar sem o vídeo de fundo quando houver essa opção (arquivo menor)', 'Download without the background video when available (smaller file)')}
        </label>

        <div className="row" style={{ gap: 8 }}>
          <button className="btn sm" onClick={async () => {
            const n = await run(() => api.sources.clearCache());
            if (n !== undefined) toast('ok', tx(`Cache de buscas limpo (${n}).`, `Search cache cleared (${n}).`));
          }}>
            <Icon name="trash" size={14} /> {tx('Limpar cache de buscas', 'Clear search cache')}
          </button>
          {st.historyError && <span className="small" style={{ color: 'var(--err)' }}>{st.historyError}</span>}
        </div>
      </div>

      {installs.length > 0 && (
        <>
          <div className="section-title">{tx('Charts instaladas pelo Career Studio', 'Charts installed by Career Studio')} ({installs.length})</div>
          <div className="panel cf-history">
            {installs.map((i) => (
              <div className="issue" key={i.id}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>
                    {i.title} <span className="muted">— {i.artist}</span>
                  </div>
                  <div className="small muted">
                    {[i.charter, fmtSize(i.size), fmtDate(i.installedAt), installState(i)].join(' · ')}
                  </div>
                  <div className="small muted mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.path}</div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {!i.missing && (
                    <button className="btn ghost sm" onClick={() => void api.shell.showItem(i.path)}>
                      <Icon name="folder" size={14} /> {tx('Mostrar', 'Show')}
                    </button>
                  )}
                  <button
                    className="btn ghost sm danger"
                    onClick={async () => {
                      const r = await run(() => api.sources.undo(i.id));
                      if (!r) return;
                      setInstalls(r.installs);
                      if (r.outcome === 'removed') toast('ok', tx('Chart removida.', 'Chart removed.'));
                      if (r.outcome === 'changed') toast('err', tx('O arquivo foi modificado depois da instalação e foi mantido.', 'The file was modified after installation and was kept.'));
                      if (r.outcome === 'missing') toast('ok', tx('O arquivo já não existia; o registro foi removido.', 'The file was already gone; the record was removed.'));
                    }}
                  >
                    <Icon name="undo" size={14} /> {tx('Desfazer', 'Undo')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {confirming && <EnableDialog onClose={() => setConfirming(false)} onConfirm={async () => {
        setConfirming(false);
        await save({ enabled: true });
      }} />}
    </>
  );
}

function EnableDialog(props: { onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal
      title={tx('Ativar a busca de charts', 'Turn on chart search')}
      onClose={props.onClose}
      icon="download"
      footer={
        <>
          <div className="spacer" />
          <button className="btn ghost" onClick={props.onClose}>
            {tx('Cancelar', 'Cancel')}
          </button>
          <button className="btn primary" onClick={props.onConfirm}>
            {tx('Entendi, ativar', 'I understand, turn on')}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 10, lineHeight: 1.55 }}>
        <div>
          {tx(
            'O Career Studio vai buscar charts no Chorus Encore (enchor.us), um índice mantido pela comunidade, usando a API pública e respeitando os limites dela.',
            'Career Studio will search Chorus Encore (enchor.us), a community-maintained index, through its public API and within its limits.',
          )}
        </div>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          <li>{tx('As charts são enviadas por terceiros e muitas incluem o áudio de músicas protegidas. O Career Studio não hospeda nem distribui nada: o download é feito por você, do servidor do Encore.', 'Charts are uploaded by third parties and many include audio of copyrighted songs. Career Studio does not host or distribute anything: you download from the Encore server.')}</li>
          <li>{tx('Charts extraídas dos jogos originais aparecem identificadas, mas não é possível confirmar se foram autorizadas. A responsabilidade pelo que você baixa é sua; siga as leis do seu país.', 'Charts ripped from the original games are labeled, but whether they were authorized cannot be confirmed. You are responsible for what you download; follow the laws of your country.')}</li>
          <li>{tx('Nada é baixado sem o seu clique, e você pode desfazer cada instalação.', 'Nothing is downloaded without your click, and you can undo each installation.')}</li>
          <li>{tx('O RhythmVerse não tem API pública: para ele, o app só abre o site no navegador.', 'RhythmVerse has no public API: for it, the app only opens the site in the browser.')}</li>
        </ul>
      </div>
    </Modal>
  );
}

