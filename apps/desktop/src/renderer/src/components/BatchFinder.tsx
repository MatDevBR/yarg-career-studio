/**
 * "Completar campanha": busca todas as músicas que faltam, uma de cada vez (o main respeita os limites
 * do Encore), e mostra a melhor sugestão de cada uma. Só as de confiança alta vêm marcadas; nada é
 * baixado antes do clique em "Instalar selecionadas".
 */
import { useEffect, useRef, useState } from 'react';
import type { ChartSearchDTO, SongTargetInput } from '@ycs/services';
import { api } from '../api';
import { Icon } from './Icon';
import { Modal, useAction, useToast } from './ui';
import { tx } from '../i18n';
import { ACTIVE, CONF, OWNED, ResultCard, useOnNewInstall, useSourceJobs, useSourcesStatus } from './ChartFinder';
import { batchOutcome, batchPick, isOwned, stopsBatch } from './batch';

export interface BatchItem {
  key: string;
  target: SongTargetInput;
  title: string;
  artist: string;
  /** Texto curto de contexto (tier/capítulo). */
  where?: string;
}

interface Row {
  state: 'waiting' | 'searching' | 'done' | 'error';
  result: ChartSearchDTO | null;
  error: string | null;
  pick: number | null;
}

const NONE = '';

export function BatchFinderDialog(props: { title: string; items: BatchItem[]; onClose: () => void; onInstalled: () => void }) {
  const run = useAction();
  const toast = useToast();
  const [status] = useSourcesStatus();
  // A lista é congelada ao abrir: a tela de trás recalcula depois de cada instalação.
  const [items] = useState(props.items);
  const [rows, setRowsState] = useState<Record<string, Row>>(() => Object.fromEntries(items.map((i) => [i.key, { state: 'waiting', result: null, error: null, pick: null } satisfies Row])));
  // Espelho para a busca assíncrona ler o estado atual sem depender do ciclo de renderização.
  const rowsRef = useRef(rows);
  const [running, setRunning] = useState(false);
  const [stopped, setStopped] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const cancel = useRef(false);
  const jobs = useSourceJobs();
  useOnNewInstall(jobs, props.onInstalled);

  const patch = (key: string, p: Partial<Row>) => {
    rowsRef.current = { ...rowsRef.current, [key]: { ...rowsRef.current[key]!, ...p } };
    setRowsState(rowsRef.current);
  };

  const searchAll = async () => {
    cancel.current = false;
    setStopped(null);
    setRunning(true);
    try {
      for (const it of items) {
        if (cancel.current) break;
        if (rowsRef.current[it.key]?.state === 'done') continue;
        patch(it.key, { state: 'searching', error: null });
        try {
          const result = await api.sources.search({ target: it.target });
          patch(it.key, { state: 'done', result, pick: batchPick(result) });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          patch(it.key, { state: 'error', error: msg });
          if (stopsBatch((e as { code?: unknown }).code)) {
            setStopped(msg);
            break;
          }
        }
      }
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (status?.enabled) void searchAll();
    return () => {
      cancel.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.enabled]);

  const jobFor = (chartId: number) => [...jobs].reverse().find((j) => j.chartId === chartId) ?? null;
  const picked = items.filter((i) => {
    const r = rows[i.key];
    if (!r?.pick) return false;
    const j = jobFor(r.pick);
    return !j || j.state === 'failed' || j.state === 'cancelled';
  });
  const counts = items.reduce(
    (c, i) => {
      const r = rows[i.key]!;
      if (r.state === 'done' && r.result) c[batchOutcome(r.result)]++;
      else if (r.state === 'error') c.error++;
      else c.waiting++;
      return c;
    },
    { pick: 0, choose: 0, owned: 0, none: 0, error: 0, waiting: 0 },
  );
  const searchedCount = items.length - counts.waiting;

  const installSelected = async () => {
    setInstalling(true);
    let queued = 0;
    try {
      for (const it of picked) {
        const chartId = rows[it.key]!.pick!;
        try {
          await api.sources.install(chartId, it.target);
          queued++;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          patch(it.key, { error: msg });
          // Sem destino ou destino inválido: vale para todas; para aqui.
          const code = (e as { code?: unknown }).code;
          if (code === 'no-dir' || code === 'protected-path' || code === 'disk') {
            toast('err', msg);
            break;
          }
        }
      }
    } finally {
      setInstalling(false);
    }
    if (queued) toast('ok', tx(`${queued} chart(s) na fila de downloads.`, `${queued} chart(s) added to the download queue.`));
  };

  const footer = (
    <>
      {running ? (
        <button className="btn ghost" onClick={() => (cancel.current = true)}>
          {tx('Parar a busca', 'Stop searching')}
        </button>
      ) : (
        searchedCount < items.length &&
        status?.enabled && (
          <button className="btn ghost" onClick={() => void searchAll()}>
            <Icon name="refresh" size={15} /> {tx('Continuar a busca', 'Resume searching')}
          </button>
        )
      )}
      <div className="spacer" />
      <button className="btn" onClick={props.onClose}>
        {tx('Fechar', 'Close')}
      </button>
      <button className="btn primary" disabled={!picked.length || installing || !status?.enabled} onClick={() => void installSelected()}>
        <Icon name="download" size={15} /> {tx(`Instalar selecionadas (${picked.length})`, `Install selected (${picked.length})`)}
      </button>
    </>
  );

  return (
    <Modal title={props.title} onClose={props.onClose} wide icon="download" footer={footer}>
      {status && !status.enabled && (
        <div className="callout info">
          <Icon name="info" />
          <div>{tx('A busca de charts está desativada. Ative em Configurações › Fontes de charts.', 'Chart search is turned off. Turn it on in Settings › Chart sources.')}</div>
        </div>
      )}
      {status?.enabled && (
        <>
          <div className="hint" style={{ marginBottom: 10, lineHeight: 1.55 }}>
            {running
              ? tx(`Buscando ${Math.min(searchedCount + 1, items.length)} de ${items.length}… (uma de cada vez, dentro dos limites do Chorus Encore)`, `Searching ${Math.min(searchedCount + 1, items.length)} of ${items.length}… (one at a time, within Chorus Encore limits)`)
              : tx(`${searchedCount} de ${items.length} buscadas.`, `${searchedCount} of ${items.length} searched.`)}{' '}
            {tx(
              `${counts.pick} com sugestão de confiança alta (marcadas) · ${counts.choose} para você escolher · ${counts.owned} já na biblioteca · ${counts.none} sem resultado${counts.error ? ` · ${counts.error} com erro` : ''}.`,
              `${counts.pick} with a high-confidence suggestion (selected) · ${counts.choose} for you to choose · ${counts.owned} already in library · ${counts.none} with no result${counts.error ? ` · ${counts.error} with errors` : ''}.`,
            )}
          </div>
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
          {stopped && (
            <div className="callout warn" style={{ marginBottom: 10 }}>
              <Icon name="alert" />
              <div>
                <strong>{tx('Busca interrompida.', 'Search stopped.')}</strong> {stopped} {tx('Use "Continuar a busca" depois de alguns instantes.', 'Use "Resume searching" in a moment.')}
              </div>
            </div>
          )}
          <div className="cf-list bf-list">
            {items.map((it) => (
              <BatchRow
                key={it.key}
                item={it}
                row={rows[it.key]!}
                expanded={expanded === it.key}
                onExpand={() => setExpanded(expanded === it.key ? null : it.key)}
                onPick={(id) => patch(it.key, { pick: id })}
                job={(id) => jobFor(id)}
                run={run}
              />
            ))}
          </div>
          <div className="hint" style={{ marginTop: 12, lineHeight: 1.55 }}>
            {tx(
              'Só as sugestões de confiança alta vêm marcadas; confira as outras em "Ver resultados". As charts do Chorus Encore são enviadas pela comunidade e a autorização das versões dos jogos não pode ser confirmada. Depois de instalar, atualize as músicas no YARG e exporte o songs.json de novo.',
              'Only high-confidence suggestions are selected; check the others in "See results". Chorus Encore charts are uploaded by the community and the authorization of game versions cannot be confirmed. After installing, refresh the songs in YARG and export songs.json again.',
            )}
          </div>
        </>
      )}
    </Modal>
  );
}

function BatchRow(props: {
  item: BatchItem;
  row: Row;
  expanded: boolean;
  onExpand: () => void;
  onPick: (chartId: number | null) => void;
  job: (chartId: number) => ReturnType<typeof useSourceJobs>[number] | null;
  run: ReturnType<typeof useAction>;
}) {
  const { item, row } = props;
  const r = row.result;
  const outcome = r ? batchOutcome(r) : null;
  const chosen = r?.results.find((x) => x.chartId === row.pick) ?? null;
  const job = row.pick ? props.job(row.pick) : null;
  const pct = job?.total ? Math.round((job.received / job.total) * 100) : null;

  return (
    <div className={`cf-item bf-item ${row.pick ? 'best' : ''}`}>
      <div className="cf-main">
        <div className="cf-title">
          <b>{item.title}</b> <span className="muted">— {item.artist}</span>
          {item.where && <span className="muted small"> · {item.where}</span>}
        </div>
        {row.state === 'waiting' && <div className="hint">{tx('Na fila da busca', 'Waiting to search')}</div>}
        {row.state === 'searching' && <div className="hint">{tx('Buscando…', 'Searching…')}</div>}
        {row.state === 'error' && <div className="small" style={{ color: 'var(--err)' }}>{row.error}</div>}
        {r && outcome === 'none' && (
          <div className="cf-meta small">
            <span className="pill err">{tx('Nada com o instrumento', 'Nothing with the instrument')}</span>
            <button className="link-btn" onClick={() => void props.run(() => api.sources.openRhythmVerse(r.rhythmVerse.copyText))}>
              {tx('Buscar no RhythmVerse', 'Search on RhythmVerse')}
            </button>
          </div>
        )}
        {r && outcome === 'owned' && (
          <div className="cf-meta small">
            <span className="pill info">{OWNED()[r.results[0]!.owned!]}</span>
            <span className="muted">{tx('Confira a escolha na tela da carreira ou atualize as músicas no YARG.', 'Check the choice on the career screen or refresh the songs in YARG.')}</span>
          </div>
        )}
        {r && r.results.length > 0 && (
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <select className="select bf-select" value={row.pick ?? NONE} onChange={(e) => props.onPick(e.target.value ? Number(e.target.value) : null)}>
              <option value={NONE}>{tx('— não instalar —', '— do not install —')}</option>
              {r.results.map((x) => (
                <option key={x.chartId} value={x.chartId} disabled={isOwned(x)}>
                  {`${x.title} — ${x.artist} · ${x.charter ?? '?'} · ${CONF()[x.confidence].label}${x.origin ? ` · ${x.origin}` : ''}${x.owned ? ` · ${OWNED()[x.owned]}` : ''}`}
                </option>
              ))}
            </select>
            {chosen && (
              <span className={`pill ${CONF()[chosen.confidence].cls}`}>
                <span className="dot" /> {CONF()[chosen.confidence].label}
              </span>
            )}
            {chosen?.shared && <span className="pill ok">{chosen.shared === 'exact' ? tx('Mesma chart da campanha', "Campaign's chart") : tx('Chart da campanha, atualizada', "Campaign's chart, updated")}</span>}
            {r.hint?.found === 'none' && <span className="pill warn" title={tx('A chart indicada pela campanha não está mais no Encore', 'The chart the campaign points to is no longer on Encore')}>{tx('Chart indicada sumiu', 'Suggested chart gone')}</span>}
            <button className="link-btn" onClick={props.onExpand}>
              {props.expanded ? tx('Esconder', 'Hide') : tx(`Ver resultados (${r.results.length})`, `See results (${r.results.length})`)}
            </button>
          </div>
        )}
        {props.expanded && r && (
          <div className="cf-list" style={{ maxHeight: 'none', marginTop: 6 }}>
            {r.results.map((x) => (
              <ResultCard
                key={x.chartId}
                r={x}
                job={props.job(x.chartId)}
                onInstall={() => void props.run(() => api.sources.install(x.chartId, props.item.target))}
                onRetry={(id) => void props.run(() => api.sources.retry(id))}
                onCancel={(id) => void props.run(() => api.sources.cancel(id))}
              />
            ))}
          </div>
        )}
      </div>
      <div className="cf-actions">
        {job && ACTIVE.has(job.state) ? (
          <>
            <div className="bar" style={{ width: 110 }}>
              <div style={{ width: `${pct ?? 5}%` }} />
            </div>
            <span className="hint">{job.state === 'queued' ? tx('Na fila', 'Queued') : pct !== null ? `${pct}%` : tx('Baixando…', 'Downloading…')}</span>
          </>
        ) : job && (job.state === 'done' || job.state === 'already') ? (
          <span className="pill ok">
            <Icon name="check" size={13} /> {tx('Instalada', 'Installed')}
          </span>
        ) : job && job.state === 'failed' ? (
          <span className="pill err" title={job.error?.message}>
            {tx('Falhou', 'Failed')}
          </span>
        ) : null}
      </div>
    </div>
  );
}
