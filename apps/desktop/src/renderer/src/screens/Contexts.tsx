/** Contextos de banda: ver, editar, atualizar ou regenerar, independentemente das campanhas. */
import { useCallback, useEffect, useState } from 'react';
import type { ArtistSummary, BandDossier, DossierSummary, EstimateDTO } from '@ycs/services';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { fmtDate, useAction, useToast } from '../components/ui';
import { ChatRoundTrip } from '../components/ChatRoundTrip';
import { DossierEditor } from '../components/DossierEditor';
import { EstimateBox, JobBar, useAiJob } from '../components/ai';
import { MODE_INFO } from './AiSettings';
import { tx } from '../i18n';

type Mode = 'fast' | 'smart' | 'deep';

/** Descrições das profundidades no modo copiar e colar (o chatbot decide se pesquisa ou não). */
const CHAT_MODE_TEXT: Record<Mode, string> = {
  fast: tx('O chatbot usa só o que já sabe sobre a banda. Resposta mais curta.', 'The chatbot uses only what it already knows about the band. Shorter answer.'),
  smart: tx('O chatbot usa o que já sabe e, se tiver pesquisa na web, confirma só o que estiver incerto. Recomendado.', 'The chatbot uses what it already knows and, if it has web search, confirms only what is uncertain. Recommended.'),
  deep: tx('Pede uma pesquisa completa: discografia, eras, evolução, estética, temas e marcos. Melhor com a pesquisa na web do chatbot ligada.', "Asks for a complete research: discography, eras, evolution, aesthetics, themes and milestones. Best with the chatbot's web search on."),
};

export type Via = 'chat' | 'api';

/** Gerar/atualizar o contexto: por chatbot (copiar e colar, sem API) ou pela API (com prévia de custo). Reutilizado no assistente. */
export function DossierGenerator(props: { artist: string; hasDossier: boolean; defaultMode: Mode; onDone: (d: BandDossier) => void; aiReady: boolean }) {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(props.defaultMode);
  const [via, setVia] = useState<Via>(props.aiReady ? 'api' : 'chat');
  const [est, setEst] = useState<EstimateDTO | null>(null);
  const [confirmOver, setConfirmOver] = useState(false);
  const { job, start, cancel, busy } = useAiJob();

  useEffect(() => {
    if (!props.aiReady || via !== 'api') return;
    setEst(null);
    setConfirmOver(false);
    void api.ai.estimateDossier(props.artist, mode).then(setEst, () => setEst(null));
  }, [props.artist, mode, props.aiReady, via]);

  const go = async () => {
    const d = await start(props.hasDossier ? tx('Atualizando o contexto…', 'Updating the context…') : tx('Gerando o contexto…', 'Generating the context…'), (jobId) => api.ai.buildDossier(jobId, props.artist, mode, confirmOver));
    if (d) props.onDone(d);
  };

  return (
    <div className="panel panel-pad">
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <span className="small muted" style={{ marginRight: 4 }}>
          {tx('Como gerar:', 'How to generate:')}
        </span>
        <button className={`chip ${via === 'chat' ? 'active' : ''}`} onClick={() => setVia('chat')} disabled={busy}>
          {tx('Chatbot (copiar e colar, sem API)', 'Chatbot (copy and paste, no API)')}
        </button>
        <button className={`chip ${via === 'api' ? 'active' : ''}`} onClick={() => setVia('api')} disabled={busy || !props.aiReady} title={props.aiReady ? '' : tx('Configure uma chave de API nas Configurações', 'Set up an API key in Settings')}>
          {tx('Pela API', 'Via the API')}
        </button>
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {(['fast', 'smart', 'deep'] as const).map((m) => (
          <button key={m} className={`chip ${mode === m ? 'active' : ''}`} onClick={() => setMode(m)} disabled={busy}>
            {MODE_INFO[m].label}
          </button>
        ))}
      </div>
      <div className="small muted" style={{ margin: '8px 0 12px' }}>
        {via === 'chat' ? CHAT_MODE_TEXT[mode] : MODE_INFO[mode].text}
      </div>
      {via === 'chat' ? (
        <ChatRoundTrip
          what={tx('do contexto da banda', 'for the band context')}
          promptKey={`${props.artist}|${mode}|${props.hasDossier}`}
          getPrompt={() => api.ai.chatDossierPrompt(props.artist, mode)}
          importLabel={props.hasDossier ? tx('Atualizar contexto com a resposta', 'Update context with the answer') : tx('Salvar contexto', 'Save context')}
          onImport={async (text) => {
            const d = await api.ai.importChatDossier(props.artist, mode, text);
            toast('ok', tx('Contexto salvo. Revise o que estiver marcado como incerto.', 'Context saved. Review whatever is marked as uncertain.'));
            props.onDone(d);
          }}
        >
          {props.hasDossier && <div className="small muted" style={{ marginTop: 6 }}>{tx('O prompt já leva o contexto atual para o chatbot atualizar. A versão atual vai para o histórico.', 'The prompt already carries the current context for the chatbot to update. The current version goes to the history.')}</div>}
        </ChatRoundTrip>
      ) : (
        <>
          <EstimateBox est={est} loading={!est} confirmOver={confirmOver} setConfirmOver={setConfirmOver} />
          <JobBar job={job} onCancel={cancel} />
          <button className="btn primary" style={{ marginTop: 12 }} disabled={busy || !est || (est.overBudget && !confirmOver)} onClick={() => void go()}>
            <Icon name="wand" size={15} /> {props.hasDossier ? tx('Atualizar contexto com IA', 'Update context with AI') : tx('Gerar contexto com IA', 'Generate context with AI')}
          </button>
          {props.hasDossier && <div className="small muted" style={{ marginTop: 6 }}>{tx('A versão atual (inclusive suas edições) é guardada no histórico antes de atualizar.', 'The current version (including your edits) is saved to the history before updating.')}</div>}
        </>
      )}
    </div>
  );
}

export function ContextsScreen() {
  const run = useAction();
  const [list, setList] = useState<DossierSummary[] | null>(null);
  const [artists, setArtists] = useState<ArtistSummary[]>([]);
  const [current, setCurrent] = useState<BandDossier | null>(null);
  const [newArtist, setNewArtist] = useState('');
  const [aiReady, setAiReady] = useState(false);
  const [defaultMode, setDefaultMode] = useState<Mode>('smart');

  const reload = useCallback(async () => {
    const [l, a, st] = await Promise.all([api.ai.listDossiers(), api.ai.artists(), api.ai.status()]);
    setList(l);
    setArtists(a);
    setAiReady(st.ready.text);
    setDefaultMode(st.settings.contextMode);
  }, []);

  useEffect(() => {
    void run(reload);
  }, [run, reload]);

  const open = async (artist: string) => {
    const d = await run(() => api.ai.getDossier(artist));
    if (d !== undefined) setCurrent(d);
    if (d === null) setCurrent(null);
  };

  if (!list) return <div className="loading">{tx('Carregando…', 'Loading…')}</div>;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tx('Contextos de banda', 'Band contexts')}</h1>
          <p>{tx('Eras, álbuns, estética e temas usados pela IA. Salvos neste computador e reaproveitados em todas as campanhas da mesma banda.', 'Eras, albums, aesthetics and themes used by the AI. Saved on this computer and reused in every campaign of the same band.')}</p>
        </div>
      </div>

      <div className="contexts">
        <div>
          <div className="panel">
            {list.length === 0 && <div className="empty small" style={{ padding: 24 }}>{tx('Nenhum contexto salvo ainda.', 'No saved context yet.')}</div>}
            {list.map((d) => (
              <button key={d.artistKey} className={`ctx-item ${current?.artistKey === d.artistKey ? 'active' : ''}`} onClick={() => void open(d.artist)}>
                <div style={{ fontWeight: 600 }}>{d.artist}</div>
                <div className="small muted">
                  {tx(`${d.eras} eras · ${d.sources} fontes`, `${d.eras} eras · ${d.sources} sources`)} · {fmtDate(d.updatedAt)}
                </div>
                <div className="row" style={{ gap: 4, marginTop: 4 }}>
                  {d.uncertain > 0 && <span className="pill warn">{tx(`${d.uncertain} incerto(s)`, `${d.uncertain} uncertain`)}</span>}
                  {d.userEdited && <span className="pill info">{tx('editado', 'edited')}</span>}
                </div>
              </button>
            ))}
          </div>
          <div className="panel panel-pad" style={{ marginTop: 12 }}>
            <div className="small muted" style={{ marginBottom: 6 }}>
              {tx('Novo contexto', 'New context')}
            </div>
            <input className="input" list="ctx-artists" placeholder={tx('Artista da sua biblioteca', 'Artist from your library')} value={newArtist} onChange={(e) => setNewArtist(e.target.value)} />
            <datalist id="ctx-artists">
              {artists.map((a) => (
                <option key={a.key} value={a.artist}>{`${a.charts} charts`}</option>
              ))}
            </datalist>
            <button
              className="btn sm"
              style={{ marginTop: 8 }}
              disabled={!newArtist.trim()}
              onClick={async () => {
                const existing = await api.ai.getDossier(newArtist.trim());
                setCurrent(
                  existing ?? {
                    formatVersion: 1,
                    artist: newArtist.trim(),
                    artistKey: '',
                    overview: '',
                    eras: [],
                    discography: [],
                    aesthetics: '',
                    recurringThemes: [],
                    milestones: [],
                    notes: '',
                    sources: [],
                    meta: { mode: 'manual', provider: null, model: null, webSearchUsed: false, webSearches: 0, promptVersion: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), userEdited: true, warnings: [] },
                  },
                );
              }}
            >
              {tx('Abrir', 'Open')}
            </button>
          </div>
        </div>

        <div>
          {current ? (
            <>
              <div className="row" style={{ marginBottom: 12 }}>
                <h2 style={{ fontSize: 22 }}>{current.artist}</h2>
                <span className="spacer" />
                {current.artistKey && (
                  <button
                    className="btn ghost sm danger"
                    onClick={async () => {
                      if (!confirm(tx(`Excluir o contexto de ${current.artist}? (As campanhas já criadas não mudam.)`, `Delete the context for ${current.artist}? (Campaigns already created do not change.)`))) return;
                      await run(() => api.ai.deleteDossier(current.artist), tx('Contexto excluído.', 'Context deleted.'));
                      setCurrent(null);
                      await reload();
                    }}
                  >
                    <Icon name="trash" size={14} /> {tx('Excluir', 'Delete')}
                  </button>
                )}
              </div>
              <DossierGenerator
                artist={current.artist}
                hasDossier={!!current.artistKey}
                defaultMode={defaultMode}
                aiReady={aiReady}
                onDone={async (d) => {
                  setCurrent(d);
                  await reload();
                }}
              />
              <div style={{ marginTop: 16 }}>
                <DossierEditor
                  dossier={current}
                  onSave={async (content) => {
                    const d = await run(() => api.ai.saveDossier({ artist: current.artist, content }), tx('Contexto salvo.', 'Context saved.'));
                    if (d) {
                      setCurrent(d);
                      await reload();
                    }
                  }}
                />
              </div>
            </>
          ) : (
            <div className="empty">
              <Icon name="info" size={28} />
              <h3>{tx('Escolha um contexto', 'Choose a context')}</h3>
              <p>{tx('Ou crie um novo para um artista da sua biblioteca — com IA ou escrevendo à mão.', 'Or create a new one for an artist in your library — with AI or by writing it yourself.')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
