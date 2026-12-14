/**
 * Busca de charts para UMA música (Carreiras de jogos e Revisão do editor).
 * Mostra os resultados classificados com os motivos; nada é baixado sem o clique em "Instalar".
 * A rede e o download ficam no processo main; aqui só vão identificadores.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ChartResultDTO, ChartSearchDTO, DownloadJobDTO, SongTargetInput, SourcesStatusDTO } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { Modal, fmtLength, useAction } from './ui';
import { tx } from '../i18n';

const DIFF_LETTER: Record<string, string> = { easy: 'E', medium: 'M', hard: 'H', expert: 'X' };
const DIFF_NAME = (): Record<string, string> => ({ easy: tx('Fácil', 'Easy'), medium: tx('Médio', 'Medium'), hard: tx('Difícil', 'Hard'), expert: 'Expert' });
const INSTRUMENT_NAME = (): Record<string, string> => ({
  guitar: tx('Guitarra', 'Guitar'),
  guitarcoop: tx('Guitarra coop', 'Co-op guitar'),
  rhythm: tx('Rítmica', 'Rhythm'),
  bass: tx('Baixo', 'Bass'),
  drums: tx('Bateria', 'Drums'),
  keys: tx('Teclado', 'Keys'),
  guitarghl: 'Guitar (GHL)',
  guitarcoopghl: 'Co-op (GHL)',
  rhythmghl: 'Rhythm (GHL)',
  bassghl: 'Bass (GHL)',
});
const DRUM_NAME = (): Record<string, string> => ({ fourLane: tx('4 peças', '4-lane'), fourLanePro: 'Pro Drums', fiveLane: tx('5 peças', '5-lane') });

export const CONF = (): Record<ChartResultDTO['confidence'], { cls: string; label: string }> => ({
  high: { cls: 'ok', label: tx('Alta confiança', 'High confidence') },
  medium: { cls: 'warn', label: tx('Confira', 'Check it') },
  low: { cls: 'err', label: tx('Baixa confiança', 'Low confidence') },
});
export const OWNED = (): Record<string, string> => ({
  installed: tx('Já instalada', 'Already installed'),
  'same-chart': tx('Já está na biblioteca', 'Already in library'),
  'other-version': tx('Você tem outra versão', 'You have another version'),
});

export const ACTIVE = new Set(['queued', 'downloading']);

/** Ouve a fila de downloads (main → renderer). */
export function useSourceJobs(): DownloadJobDTO[] {
  const [jobs, setJobs] = useState<DownloadJobDTO[]>([]);
  useEffect(() => {
    let alive = true;
    api.sources
      .jobs()
      .then((j) => alive && setJobs(j))
      .catch(() => {});
    const off = api.sources.onJobs((j) => setJobs(j));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return jobs;
}

/** Chama `cb` quando termina uma instalação que foi vista em andamento enquanto o componente estava aberto. */
export function useOnNewInstall(jobs: DownloadJobDTO[], cb: () => void): void {
  const seen = useRef(new Set<string>());
  const fired = useRef(new Set<string>());
  useEffect(() => {
    let changed = false;
    for (const j of jobs) {
      if (ACTIVE.has(j.state)) seen.current.add(j.id);
      else if (j.state === 'done' && seen.current.has(j.id) && !fired.current.has(j.id)) {
        fired.current.add(j.id);
        changed = true;
      }
    }
    if (changed) cb();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs]);
}

/** Status das fontes (null enquanto carrega). */
export function useSourcesStatus(): [SourcesStatusDTO | null, (s: SourcesStatusDTO) => void] {
  const [st, setSt] = useState<SourcesStatusDTO | null>(null);
  useEffect(() => {
    api.sources.status().then(setSt).catch(() => setSt(null));
  }, []);
  return [st, setSt];
}

/** Aviso fixo enquanto houver charts instaladas que o YARG ainda não listou no songs.json. */
/** O que a campanha compartilhada indicou para esta música e se a mesma chart foi achada. */
export function SharedHintNotice({ hint, style }: { hint: ChartSearchDTO['hint']; style?: CSSProperties }) {
  if (!hint) return null;
  const who = `${hint.title} — ${hint.artist}${hint.charter ? ` (${hint.charter})` : ''}`;
  const [cls, icon, text] =
    hint.found === 'exact'
      ? (['ok', 'check', tx('Achamos a mesma chart usada por quem compartilhou a campanha.', 'We found the same chart used by whoever shared the campaign.')] as const)
      : hint.found === 'updated'
        ? (['info', 'info', tx('A chart indicada pela campanha foi atualizada pelo charter; esta é a versão atual.', 'The chart the campaign points to was updated by the charter; this is the current version.')] as const)
        : (['warn', 'alert', tx('A chart indicada pela campanha não está mais no Encore. Estes são resultados da busca normal: confira antes de instalar.', 'The chart the campaign points to is no longer on Encore. These are regular search results: check before installing.')] as const);
  return (
    <div className={`callout ${cls}`} style={{ marginBottom: 10, ...style }}>
      <Icon name={icon} />
      <div>
        {text}
        <div className="small muted">{tx('Indicada', 'Suggested')}: {who}</div>
      </div>
    </div>
  );
}

/** Pedido para rolar Configurações até "Fontes de charts" (lido uma vez pelo cartão de configurações). */
export const SOURCES_FOCUS_KEY = 'ycs.focus.chart-sources';

/**
 * Com a busca DESLIGADA os botões de download somem; este atalho mostra que o recurso existe e leva
 * às Configurações para ativar (nada é ativado sem o aviso e o consentimento de lá).
 */
export function SourcesOffLink({ count, small }: { count: number; small?: boolean }) {
  return (
    <a
      className={small ? 'btn sm sources-off' : 'btn sources-off'}
      href="#/settings"
      onClick={() => sessionStorage.setItem(SOURCES_FOCUS_KEY, '1')}
      title={tx('A busca de charts está desativada. Ative em Configurações › Fontes de charts para buscar e baixar do Chorus Encore.', 'Chart search is turned off. Turn it on in Settings › Chart sources to search and download from Chorus Encore.')}
    >
      <Icon name="download" size={small ? 14 : 18} /> {tx(`Baixar as ${count} que faltam…`, `Download the ${count} missing…`)}
    </a>
  );
}

export function PendingYargNotice({ count, style }: { count: number; style?: CSSProperties }) {
  if (count <= 0) return null;
  return (
    <div className="callout info" style={style}>
      <Icon name="info" />
      <div>
        <strong>{tx(`${count} chart(s) instalada(s), aguardando o YARG.`, `${count} chart(s) installed, waiting for YARG.`)}</strong>{' '}
        {tx(
          'Abra o YARG e atualize as músicas; depois exporte o songs.json de novo e importe na Biblioteca para confirmar. Faça isso antes de jogar e antes de exportar a campanha definitiva.',
          'Open YARG and refresh the songs; then export songs.json again and import it in Library to confirm. Do this before playing and before exporting the final campaign.',
        )}
      </div>
    </div>
  );
}

export function ChartFinderDialog(props: { target: SongTargetInput; title: string; artist: string; onClose: () => void; onInstalled: () => void }) {
  const run = useAction();
  const [status] = useSourcesStatus();
  const [text, setText] = useState('');
  const [result, setResult] = useState<ChartSearchDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLow, setShowLow] = useState(false);
  const [showExcluded, setShowExcluded] = useState(false);
  const jobs = useSourceJobs();

  const search = async (opts: { text?: string; fresh?: boolean } = {}) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.sources.search({ target: props.target, ...(opts.text ? { text: opts.text } : {}), ...(opts.fresh ? { fresh: true } : {}) });
      setResult(r);
      setText(r.query);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (status?.enabled) void search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.enabled]);

  // Avisa a tela de trás quando uma instalação desta busca termina.
  useOnNewInstall(jobs, props.onInstalled);

  const jobFor = (chartId: number) => [...jobs].reverse().find((j) => j.chartId === chartId) ?? null;
  const visible = useMemo(() => (result?.results ?? []).filter((r) => showLow || r.confidence !== 'low'), [result, showLow]);
  const lowCount = (result?.results ?? []).filter((r) => r.confidence === 'low').length;
  const instrument = result?.want.instrument ?? props.target.instrument;

  const footer = (
    <>
      {result && (
        <button className="btn ghost" onClick={() => void run(() => api.sources.openRhythmVerse(result.rhythmVerse.copyText))} title={tx('Abre o site no navegador e copia "Artista - Título" para você colar na busca de lá.', 'Opens the site in the browser and copies "Artist - Title" for you to paste into its search.')}>
          <Icon name="link" size={15} /> {tx('Buscar no RhythmVerse', 'Search on RhythmVerse')}
        </button>
      )}
      <div className="spacer" />
      <button className="btn" onClick={props.onClose}>
        {tx('Fechar', 'Close')}
      </button>
    </>
  );

  return (
    <Modal title={tx(`Buscar chart: ${props.title}`, `Find chart: ${props.title}`)} onClose={props.onClose} wide icon="search" footer={footer}>
      {!status && <div className="hint">{tx('Carregando…', 'Loading…')}</div>}
      {status && !status.enabled && (
        <div className="callout info">
          <Icon name="info" />
          <div>{tx('A busca de charts está desativada. Ative em Configurações › Fontes de charts.', 'Chart search is turned off. Turn it on in Settings › Chart sources.')}</div>
        </div>
      )}
      {status?.enabled && (
        <>
          <div className="hint" style={{ marginBottom: 8 }}>
            {props.artist ? `${props.title} — ${props.artist}` : props.title} · {tx('instrumento', 'instrument')}: <b>{instrument === 'any' ? tx('qualquer', 'any') : instrument}</b>
          </div>
          <form
            className="row"
            style={{ gap: 8, marginBottom: 10 }}
            onSubmit={(e) => {
              e.preventDefault();
              void search({ text });
            }}
          >
            <div className="search" style={{ flex: 1 }}>
              <Icon name="search" size={16} />
              <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={tx('Título e artista', 'Title and artist')} />
            </div>
            <button className="btn primary" disabled={busy || !text.trim()}>
              {busy ? tx('Buscando…', 'Searching…') : tx('Buscar', 'Search')}
            </button>
            <button type="button" className="btn ghost icon-btn" disabled={busy} title={tx('Buscar de novo, sem o cache', 'Search again, skipping the cache')} onClick={() => void search({ text, fresh: true })}>
              <Icon name="refresh" size={16} />
            </button>
          </form>
          {status.destWarning && (
            <div className="callout warn" style={{ marginBottom: 10 }}>
              <Icon name="alert" />
              <div>{status.destWarning}</div>
            </div>
          )}
          {status.fake && (
            <div className="callout info" style={{ marginBottom: 10 }}>
              <Icon name="info" />
              <div>{tx('Modo de captura: resultados e downloads simulados (sem rede).', 'Capture mode: simulated results and downloads (no network).')}</div>
            </div>
          )}
          {error && (
            <div className="callout err" style={{ marginBottom: 10 }}>
              <Icon name="alert" />
              <div>{error}</div>
            </div>
          )}
          {result && (
            <>
              <SharedHintNotice hint={result.hint} />
              <div className="hint" style={{ marginBottom: 8 }}>
                {tx(`${result.results.length} resultado(s) com o instrumento`, `${result.results.length} result(s) with the instrument`)}
                {result.excluded.length > 0 && tx(` · ${result.excluded.length} sem o instrumento`, ` · ${result.excluded.length} without the instrument`)}
                {' · Chorus Encore'}
              </div>
              <div className="cf-list">
                {visible.map((r) => (
                  <ResultCard key={r.chartId} r={r} job={jobFor(r.chartId)} onInstall={() => void run(() => api.sources.install(r.chartId, props.target))} onRetry={(id) => void run(() => api.sources.retry(id))} onCancel={(id) => void run(() => api.sources.cancel(id))} />
                ))}
                {visible.length === 0 && <div className="hint">{tx('Nenhum resultado com confiança suficiente.', 'No result with enough confidence.')}</div>}
              </div>
              <div className="row" style={{ gap: 12, marginTop: 10 }}>
                {lowCount > 0 && (
                  <button className="link-btn" onClick={() => setShowLow(!showLow)}>
                    {showLow ? tx('Esconder os de baixa confiança', 'Hide low-confidence results') : tx(`Mostrar ${lowCount} de baixa confiança`, `Show ${lowCount} low-confidence result(s)`)}
                  </button>
                )}
                {result.excluded.length > 0 && (
                  <button className="link-btn" onClick={() => setShowExcluded(!showExcluded)}>
                    {showExcluded ? tx('Esconder as descartadas', 'Hide discarded') : tx(`Por que ${result.excluded.length} foram descartadas?`, `Why were ${result.excluded.length} discarded?`)}
                  </button>
                )}
              </div>
              {showExcluded && (
                <div className="small muted" style={{ marginTop: 6, lineHeight: 1.6 }}>
                  {result.excluded.map((x) => (
                    <div key={x.chartId}>
                      ✗ {x.title} — {x.artist}
                      {x.charter ? ` (${x.charter})` : ''}: {x.reason}
                    </div>
                  ))}
                </div>
              )}
              <div className="hint" style={{ marginTop: 12, lineHeight: 1.55 }}>
                {tx(
                  'As charts do Chorus Encore são enviadas pela comunidade. A origem ("versão do jogo") é informada pelo Encore e a autorização dessas cópias não pode ser confirmada. Depois de instalar, atualize as músicas no YARG e exporte o songs.json de novo.',
                  'Chorus Encore charts are uploaded by the community. The origin ("game version") is reported by Encore and the authorization of those copies cannot be confirmed. After installing, refresh the songs in YARG and export songs.json again.',
                )}
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

export function ResultCard(props: { r: ChartResultDTO; job: DownloadJobDTO | null; onInstall: () => void; onRetry: (id: string) => void; onCancel: (id: string) => void }) {
  const { r, job } = props;
  const conf = CONF()[r.confidence];
  const active = job && ACTIVE.has(job.state);
  const done = job?.state === 'done' || job?.state === 'already' || r.owned === 'installed';
  const pct = job?.total ? Math.round((job.received / job.total) * 100) : null;
  return (
    <div className={`cf-item ${r.preselected ? 'best' : ''}`}>
      <div className="cf-main">
        <div className="cf-title">
          <b>{r.title}</b> <span className="muted">— {r.artist}</span>
        </div>
        <div className="cf-meta">
          <span className={`pill ${conf.cls}`}>
            <span className="dot" /> {conf.label}
          </span>
          {r.preselected && <span className="pill accent">{tx('Melhor opção', 'Best match')}</span>}
          {r.shared && <span className="pill ok" title={tx('Indicada no arquivo de dicas da campanha compartilhada', "Suggested in the shared campaign's hints file")}>{r.shared === 'exact' ? tx('Mesma chart da campanha', "Campaign's chart") : tx('Chart da campanha, atualizada', "Campaign's chart, updated")}</span>}
          {r.owned && <span className="pill info">{OWNED()[r.owned]}</span>}
          {r.support === 'unknown' && <span className="pill warn">{tx('Instrumento não confirmado', 'Instrument not confirmed')}</span>}
          {r.origin && <span className="tag" title={tx('Origem informada pelo Encore', 'Origin reported by Encore')}>{r.originMatch ? tx('Versão do jogo · ', 'Game version · ') : ''}{r.origin}</span>}
          {r.hasVideo && <span className="tag">{tx('vídeo', 'video')}</span>}
        </div>
        <div className="cf-meta small muted">
          <span>{r.charter ?? tx('charter desconhecido', 'unknown charter')}</span>
          {r.lengthMs ? <span>· {fmtLength(r.lengthMs)}</span> : null}
          {r.album ? <span>· {r.album}</span> : null}
          {r.year ? <span>· {r.year}</span> : null}
        </div>
        <div className="cf-meta small">
          {/* Sem instrumento-alvo ("qualquer") ou trilha não descrita pelo Encore, não há dificuldades a mostrar. */}
          {r.difficulties.length > 0 && (
            <span className="cf-diffs" title={tx('Dificuldades do instrumento', 'Instrument difficulties')}>
              {['easy', 'medium', 'hard', 'expert'].map((d) => (
                <span key={d} className={r.difficulties.includes(d as never) ? 'on' : ''} title={DIFF_NAME()[d]}>
                  {DIFF_LETTER[d]}
                </span>
              ))}
            </span>
          )}
          {r.instruments.map((i) => (
            <span key={i} className="tag">
              {INSTRUMENT_NAME()[i] ?? i}
              {i === 'drums' && r.drumType ? ` (${DRUM_NAME()[r.drumType]})` : ''}
            </span>
          ))}
          {r.hasVocals && <span className="tag">{tx('Vocal', 'Vocals')}</span>}
        </div>
        {r.reasons.length > 0 && <div className="small muted cf-reasons">{r.reasons.join(' · ')}</div>}
        {job?.error && job.state === 'failed' && <div className="small" style={{ color: 'var(--err)', marginTop: 4 }}>{job.error.message}</div>}
      </div>
      <div className="cf-actions">
        {active ? (
          <>
            <div className="bar" style={{ width: 110 }}>
              <div style={{ width: `${pct ?? 5}%` }} />
            </div>
            <span className="hint">{job!.state === 'queued' ? tx('Na fila', 'Queued') : pct !== null ? `${pct}%` : tx('Baixando…', 'Downloading…')}</span>
            <button className="btn ghost sm" onClick={() => props.onCancel(job!.id)}>
              {tx('Cancelar', 'Cancel')}
            </button>
          </>
        ) : done ? (
          <span className="pill ok">
            <Icon name="check" size={13} /> {tx('Instalada', 'Installed')}
          </span>
        ) : job?.state === 'failed' || job?.state === 'cancelled' ? (
          <button className="btn sm" onClick={() => props.onRetry(job.id)}>
            <Icon name="refresh" size={14} /> {tx('Tentar de novo', 'Try again')}
          </button>
        ) : (
          <button className={`btn sm ${r.preselected ? 'primary' : ''}`} onClick={props.onInstall}>
            <Icon name="download" size={14} /> {tx('Instalar', 'Install')}
          </button>
        )}
        <button className="btn ghost sm" onClick={() => void api.sources.openPage(r.chartId).catch(() => {})}>
          <Icon name="link" size={14} /> {tx('Página', 'Page')}
        </button>
      </div>
    </div>
  );
}
