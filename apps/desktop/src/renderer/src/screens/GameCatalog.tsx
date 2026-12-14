import { useEffect, useMemo, useState } from 'react';
import type { CatalogDTO, GameSummaryDTO, LibraryDTO, TargetInstrument } from '@ycs/services';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { normalize, useAction, useToast } from '../components/ui';
import { fmtNumber, tx } from '../i18n';
import { coverCreditText } from '../components/CoverSearch';

/** Erro da busca automática nesta sessão (sem internet, chave recusada): não tenta de novo a cada visita. */
let autoCoverError: string | null = null;

/** % da biblioteca por jogo (última verificação nesta sessão; a tela do jogo atualiza). */
export const checkPercent = new Map<string, number>();

export const FRANCHISE_LABEL: Record<string, () => string> = {
  'guitar-hero': () => 'Guitar Hero',
  'rock-band': () => 'Rock Band',
  other: () => tx('Outros', 'Others'),
};

export function franchiseLabel(f: string): string {
  return FRANCHISE_LABEL[f]?.() ?? f;
}

/** Capa gerada quando o usuário não importou uma: cor do jogo + título tipografado. */
export function GameCover(props: { game: GameSummaryDTO; children?: React.ReactNode; className?: string }) {
  const g = props.game;
  if (g.coverUrl) {
    return (
      <div className={`cover ${props.className ?? ''}`} style={{ backgroundImage: `url("${g.coverUrl}")` }} title={g.coverCredit ? coverCreditText(g.coverCredit.author) : undefined}>
        {props.children}
      </div>
    );
  }
  return (
    <div className={`cover gc-fallback ${props.className ?? ''}`} style={{ ['--gc-accent' as string]: g.accent }}>
      <div className="gc-fallback-art">
        <div className="gc-franchise">{franchiseLabel(g.franchise)}</div>
        <div className="gc-short">{g.shortTitle}</div>
        <div className="gc-year">{g.year}</div>
      </div>
      {props.children}
    </div>
  );
}

export function defaultInstrument(g: GameSummaryDTO, careerId?: string): TargetInstrument {
  const c = g.careers.find((x) => x.id === careerId) ?? g.careers[0];
  return (c?.instrument as TargetInstrument | null) ?? 'any';
}

export function GameCatalogScreen(props: { library: LibraryDTO | null; onOpen: (id: string) => void }) {
  const run = useAction();
  const [catalog, setCatalog] = useState<CatalogDTO | null>(null);
  const [filter, setFilter] = useState<string>('all');
  const [q, setQ] = useState('');
  const [, setTick] = useState(0);

  const load = async () => {
    const c = await run(() => api.catalog.list());
    if (c) setCatalog(c);
  };
  useEffect(() => {
    void load();
  }, []);

  // Verificação local (sem rede) da primeira carreira de cada jogo para mostrar a % nos cards.
  useEffect(() => {
    if (!catalog || !props.library?.loaded) return;
    let alive = true;
    void (async () => {
      for (const g of catalog.games) {
        if (!g.careers[0]) continue;
        try {
          const r = await api.catalog.check(g.id, g.careers[0].id, defaultInstrument(g));
          if (!alive) return;
          checkPercent.set(g.id, r.totals.percent);
          setTick((n) => n + 1);
        } catch {
          /* o card fica sem a % */
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [catalog, props.library?.loaded]);

  // SteamGridDB: dica quando não há chave; com chave, busca automática das capas que faltam.
  const toast = useToast();
  const [sgdbConfigured, setSgdbConfigured] = useState<boolean | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoError, setAutoError] = useState<string | null>(autoCoverError);
  const missingCovers = (catalog?.games ?? []).filter((g) => !g.coverUrl).length;
  const catalogLoaded = catalog !== null;
  useEffect(() => {
    if (!catalogLoaded) return;
    let alive = true;
    void (async () => {
      let st;
      try {
        st = await api.covers.status();
      } catch {
        return;
      }
      if (!alive) return;
      setSgdbConfigured(st.configured);
      if (!st.configured || !st.autoEnabled || missingCovers === 0 || autoCoverError) return;
      setAutoBusy(true);
      try {
        const r = await api.covers.autoFill();
        if (!alive) return;
        if (r.error) {
          autoCoverError = r.error;
          setAutoError(r.error);
        }
        if (r.applied.length > 0) {
          const c = await api.catalog.list();
          if (alive) setCatalog(c);
          toast('ok', tx(`${r.applied.length} capa(s) do SteamGridDB aplicada(s) automaticamente.`, `${r.applied.length} SteamGridDB cover(s) applied automatically.`));
          const check = r.applied.filter((a) => !a.exactMatch);
          if (check.length > 0)
            toast('info', tx(`Confira na página do jogo: ${check.map((a) => `${a.title} (usado "${a.sgdbGameName}")`).join(', ')}.`, `Check on the game page: ${check.map((a) => `${a.title} (used "${a.sgdbGameName}")`).join(', ')}.`));
        }
      } catch {
        /* a busca automática é opcional: o catálogo segue sem ela */
      } finally {
        if (alive) setAutoBusy(false);
      }
    })();
    return () => {
      alive = false;
    };
    // Roda quando o catálogo termina de carregar (e em "Tentar de novo").
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogLoaded]);

  const franchises = useMemo(() => [...new Set((catalog?.games ?? []).map((g) => g.franchise))], [catalog]);
  const games = useMemo(() => {
    const nq = normalize(q);
    return (catalog?.games ?? []).filter(
      (g) => (filter === 'all' || g.franchise === filter) && (!nq || normalize(`${g.title} ${g.shortTitle} ${g.developer} ${g.year}`).includes(nq)),
    );
  }, [catalog, filter, q]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tx('Carreiras de jogos', 'Game Careers')}</h1>
          <p>
            {tx(
              'Recrie a carreira de jogos de ritmo com as músicas que você já tem. Os templates são locais e nenhuma música é baixada.',
              'Recreate rhythm game careers with the songs you already have. Templates are local and no songs are downloaded.',
            )}
          </p>
        </div>
        <div className="row">
          <button className="btn ghost" onClick={() => void run(() => api.catalog.openUserFolder())} title={catalog?.userDir}>
            <Icon name="folder" /> {tx('Pasta de templates', 'Templates folder')}
          </button>
          <button className="btn ghost" onClick={() => void load()}>
            <Icon name="refresh" /> {tx('Recarregar', 'Reload')}
          </button>
        </div>
      </div>

      {!props.library?.loaded && (
        <div className="callout warn" style={{ marginBottom: 18 }}>
          <Icon name="alert" />
          <div>
            {tx(
              'Nenhuma biblioteca importada ainda: a verificação vai mostrar todas as músicas como ausentes. Importe o songs.json do YARG em Biblioteca.',
              'No library imported yet: the check will show every song as missing. Import YARG’s songs.json in Library.',
            )}{' '}
            <a href="#/library" className="link-btn">
              {tx('Abrir Biblioteca', 'Open Library')}
            </a>
          </div>
        </div>
      )}

      {autoBusy && (
        <div className="hint" style={{ marginBottom: 14 }}>
          <Icon name="image" size={14} /> {tx('Buscando capas no SteamGridDB…', 'Searching covers on SteamGridDB…')}
        </div>
      )}
      {!autoBusy && autoError && (
        <div className="hint" style={{ marginBottom: 14, color: 'var(--warn)' }}>
          <Icon name="alert" size={14} /> {tx(`Busca automática de capas: ${autoError}`, `Automatic cover search: ${autoError}`)}{' '}
          <button
            className="link-btn"
            onClick={() => {
              autoCoverError = null;
              setAutoError(null);
              setCatalog(null);
              void load();
            }}
          >
            {tx('Tentar de novo', 'Try again')}
          </button>
        </div>
      )}
      {sgdbConfigured === false && missingCovers > 0 && (
        <div className="hint" style={{ marginBottom: 14 }}>
          <Icon name="image" size={14} />{' '}
          {tx(`${missingCovers} jogo(s) sem capa. Com uma chave gratuita do SteamGridDB você busca capas feitas pela comunidade.`, `${missingCovers} game(s) without a cover. With a free SteamGridDB key you can search community-made covers.`)}{' '}
          <a href="#/settings" className="link-btn">
            {tx('Configurar', 'Set up')}
          </a>
        </div>
      )}

      <div className="row wrap" style={{ marginBottom: 20 }}>
        <button className={`chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
          {tx('Todos', 'All')}
        </button>
        {franchises.map((f) => (
          <button key={f} className={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
            {franchiseLabel(f)}
          </button>
        ))}
        <div className="spacer" />
        <div className="search" style={{ width: 260 }}>
          <Icon name="search" size={16} />
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Buscar jogo…', 'Search game…')} />
        </div>
      </div>

      {!catalog ? (
        <div className="loading">{tx('Carregando…', 'Loading…')}</div>
      ) : games.length === 0 ? (
        <div className="empty">
          <Icon name="trophy" size={34} />
          <h3>{tx('Nenhum jogo encontrado', 'No game found')}</h3>
        </div>
      ) : (
        <div className="shelf">
          {games.map((g) => {
            const pct = checkPercent.get(g.id);
            return (
              <div key={g.id} className="game-card" tabIndex={0} onClick={() => props.onOpen(g.id)} onKeyDown={(e) => e.key === 'Enter' && props.onOpen(g.id)}>
                <GameCover game={g}>
                  <div className="cover-badges">
                    <span className="row" style={{ gap: 4 }}>
                      {g.coverUrl && <span className="pill">{g.year}</span>}
                      {g.dlcSongCount > 0 && (
                        <span className="pill dlc-badge" title={tx(`${g.dlcSongCount} músicas de DLC documentadas`, `${g.dlcSongCount} documented DLC songs`)}>
                          DLC
                        </span>
                      )}
                    </span>
                    {pct !== undefined && (
                      <span className={`pill ${pct >= 100 ? 'ok' : pct >= 60 ? 'warn' : 'err'}`} title={tx('Músicas obrigatórias encontradas na sua biblioteca', 'Required songs found in your library')}>
                        {fmtNumber(pct)}%
                      </span>
                    )}
                  </div>
                  {g.coverUrl && <div className="cover-title">{g.shortTitle}</div>}
                </GameCover>
                <div className="game-meta">
                  <div className="name">{g.title}</div>
                  <div className="sub">
                    {g.platforms.join(' · ')}
                    {g.origin === 'user' && ` · ${tx('template seu', 'your template')}`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {catalog && catalog.invalid.length > 0 && (
        <>
          <div className="section-title">{tx('Templates com problema (ignorados)', 'Templates with problems (ignored)')}</div>
          <div className="panel panel-pad" style={{ display: 'grid', gap: 10 }}>
            {catalog.invalid.map((i) => (
              <div key={i.file}>
                <div className="row">
                  <span className="pill err">{i.origin === 'user' ? tx('seu', 'yours') : tx('embutido', 'built-in')}</span>
                  <code style={{ wordBreak: 'break-all' }}>{i.file}</code>
                </div>
                <ul className="gd-list">
                  {i.issues.slice(0, 8).map((m, n) => (
                    <li key={n}>{m}</li>
                  ))}
                  {i.issues.length > 8 && <li>{tx(`…e mais ${i.issues.length - 8}`, `…and ${i.issues.length - 8} more`)}</li>}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="callout info" style={{ marginTop: 30 }}>
        <Icon name="info" />
        <div>
          {tx(
            'Recriações não oficiais, feitas por fãs a partir de fontes públicas. Sem afiliação com desenvolvedoras, editoras, artistas ou detentores das marcas. O app não inclui músicas, charts nem capas: usa apenas o que já está na sua biblioteca.',
            'Unofficial fan recreations based on public sources. Not affiliated with the developers, publishers, artists or trademark owners. The app ships no songs, charts or covers: it only uses what is already in your library.',
          )}{' '}
          {tx('Para adicionar um jogo, coloque um template JSON na pasta de templates (veja docs/GAME-CAREERS.md).', 'To add a game, put a JSON template in the templates folder (see docs/GAME-CAREERS.md).')}
        </div>
      </div>
    </div>
  );
}
