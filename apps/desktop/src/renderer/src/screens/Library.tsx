import { useMemo, useState } from 'react';
import type { LibraryChartDTO, LibraryDTO, ResolutionState } from '@ycs/services';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { StatePill, fmtDate, fmtLength, normalize, useAction } from '../components/ui';
import { ScanPanel } from '../components/ScanPanel';
import { tx } from '../i18n';

export type StateFilter = 'all' | ResolutionState | 'needs';

export function filterCharts(charts: LibraryChartDTO[], q: string, state: StateFilter, drumsOnly: boolean): LibraryChartDTO[] {
  const terms = normalize(q).split(' ').filter(Boolean);
  return charts.filter((c) => {
    if (state === 'needs' && (c.state === 'resolved' || c.state === 'manual-unverified')) return false;
    if (state !== 'all' && state !== 'needs' && c.state !== state) return false;
    if (drumsOnly && !c.instruments?.some((i) => i.instrument === 'ProDrums' || i.instrument === 'FourLaneDrums' || i.instrument === 'FiveLaneDrums')) return false;
    return terms.every((t) => c.search.includes(t));
  });
}

export function InstrumentTags({ chart }: { chart: LibraryChartDTO }) {
  if (!chart.instruments) return <span className="tag">?</span>;
  const pro = chart.instruments.find((i) => i.instrument === 'ProDrums');
  const hasHard = pro?.difficulties?.includes('Hard');
  return (
    <>
      {pro && (
        <span className="tag drums" title={`Pro Drums: ${pro.difficulties?.join(', ')}`}>
          PRO DRUMS{hasHard ? '' : tx(' · sem Hard', ' · no Hard')}
        </span>
      )}
      {!pro && chart.instruments.some((i) => i.instrument === 'FourLaneDrums') && <span className="tag">DRUMS</span>}
    </>
  );
}

export function LibraryScreen({ library, setLibrary }: { library: LibraryDTO | null; setLibrary: (l: LibraryDTO) => void }) {
  const run = useAction();
  const [q, setQ] = useState('');
  const [state, setState] = useState<StateFilter>('all');
  const [drums, setDrums] = useState(false);
  const charts = useMemo(() => (library ? filterCharts(library.charts, q, state, drums) : []), [library, q, state, drums]);

  if (!library) return <div className="loading">{tx('Carregando…', 'Loading…')}</div>;

  const importLib = async () => {
    const l = await run(() => api.library.importDialog(), tx('Biblioteca importada.', 'Library imported.'));
    if (l) setLibrary(l);
  };
  const addRefs = async () => {
    const l = await run(() => api.library.addReferencesDialog(), tx('Referências adicionadas.', 'References added.'));
    if (l) setLibrary(l);
  };
  const counts = library.charts.reduce<Record<string, number>>((acc, c) => ((acc[c.state] = (acc[c.state] ?? 0) + 1), acc), {});

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{tx('Biblioteca', 'Library')}</h1>
          <p>
            {library.loaded
              ? tx(`${library.fileName} · importada em ${fmtDate(library.importedAt!)}`, `${library.fileName} · imported on ${fmtDate(library.importedAt!)}`)
              : tx('Importe a lista de músicas exportada pelo YARG para montar campanhas.', 'Import the song list exported by YARG to build campaigns.')}
          </p>
        </div>
        <button className={`btn ${library.loaded ? '' : 'primary'}`} onClick={() => void importLib()}>
          <Icon name="upload" /> {library.loaded ? tx('Atualizar songs.json', 'Update songs.json') : tx('Importar songs.json', 'Import songs.json')}
        </button>
      </div>

      {library.loaded && (
        <div className="callout info library-sync" style={{ marginBottom: 20 }}>
          <Icon name={library.autoSync ? 'refresh' : 'info'} />
          <div style={{ flex: 1, minWidth: 0 }}>
            {library.autoSync ? (
              <>
                <b>{tx('Acompanhando', 'Tracking')}:</b> <span className="mono library-sync-path">{library.sourcePath}</span>
                <br />
                {tx(
                  'Quando você fizer o Export Songs no YARG salvando por cima deste arquivo, o app recarrega a biblioteca sozinho.',
                  'When you run Export Songs in YARG and save over this file, the app reloads the library by itself.',
                )}
              </>
            ) : (
              tx(
                'O songs.json não está sendo acompanhado. Use "Atualizar songs.json" uma vez: depois disso, salvar por cima do mesmo arquivo no YARG basta.',
                'songs.json is not being tracked. Use "Update songs.json" once: after that, saving over the same file in YARG is enough.',
              )
            )}
          </div>
          {library.autoSync && (
            <button className="btn sm ghost" onClick={async () => setLibrary((await run(() => api.library.unlinkSource(), tx('Parou de acompanhar o songs.json.', 'Stopped tracking songs.json.'))) ?? library)}>
              {tx('Parar de acompanhar', 'Stop tracking')}
            </button>
          )}
        </div>
      )}

      {!library.loaded && (
        <div className="callout info" style={{ marginBottom: 20 }}>
          <Icon name="info" />
          <div>
            {tx('No YARG:', 'In YARG:')} <b>Settings › File Management › Export Songs</b>{' '}
            {tx('(escolha JSON). O nome pode variar por versão. O arquivo traz só metadados — nenhuma música é copiada.', '(choose JSON). The name may vary by version. The file has only metadata — no song is copied.')}
          </div>
        </div>
      )}

      {library.stats && (
        <div className="stat-grid">
          <div className="stat">
            <div className="v">{library.stats.entries}</div>
            <div className="l">charts</div>
          </div>
          <div className="stat">
            <div className="v">{library.stats.distinctArtistTitle}</div>
            <div className="l">{tx('músicas distintas', 'distinct songs')}</div>
          </div>
          <div className="stat">
            <div className="v">{library.stats.distinctArtists}</div>
            <div className="l">{tx('artistas', 'artists')}</div>
          </div>
          <div className="stat">
            <div className="v" style={{ color: 'var(--ok)' }}>{counts['resolved'] ?? 0}</div>
            <div className="l">{tx('com Source identificada', 'with identified Source')}</div>
          </div>
        </div>
      )}

      <div className="section-title">{tx('Pastas de músicas (identificação automática)', 'Songs folders (automatic identification)')}</div>
      <ScanPanel library={library} setLibrary={setLibrary} />

      <div className="section-title">{tx('Campanhas de referência (confirmadas no jogo)', 'Reference campaigns (confirmed in game)')}</div>
      <div className="panel panel-pad">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1, color: 'var(--text-2)', fontSize: 13 }}>
            {tx('O songs.json não informa a', 'songs.json does not include the')} <b>Source</b>{' '}
            {tx('de cada chart, e o YARG precisa dela para reconhecer a música. Adicione aqui presets cujas músicas você', 'of each chart, and YARG needs it to recognize the song. Add here presets whose songs you have')}{' '}
            <b>{tx('viu funcionando no jogo', 'seen working in the game')}</b>{' '}
            {tx('(ou exportados pelo editor de carreira do YARG): as identidades deles passam a valer como confirmadas.', '(or exported by the YARG career editor): their identities then count as confirmed.')}
          </div>
          <button className="btn" onClick={() => void addRefs()}>
            <Icon name="plus" /> {tx('Adicionar', 'Add')}
          </button>
        </div>
        {library.references.length > 0 && (
          <table className="table" style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th>{tx('Campanha', 'Campaign')}</th>
                <th>{tx('Arquivo', 'File')}</th>
                <th>{tx('Músicas', 'Songs')}</th>
                <th>{tx('Adicionada', 'Added')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {library.references.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 600 }}>{r.campaignName}</td>
                  <td className="muted">{r.fileName}</td>
                  <td>{r.entries}</td>
                  <td className="muted">{fmtDate(r.addedAt)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn sm ghost danger" onClick={async () => setLibrary((await run(() => api.library.removeReference(r.id))) ?? library)}>
                      <Icon name="trash" size={14} /> {tx('Remover', 'Remove')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {library.knownSources.length > 0 && (
          <div className="row wrap" style={{ marginTop: 12, gap: 6 }}>
            <span className="small muted">{tx('Sources vistas nas referências:', 'Sources seen in the references:')}</span>
            {library.knownSources.map((s) => (
              <span key={s.source} className="pill">
                {s.source} <span className="muted">×{s.count}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {library.loaded && (
        <>
          <div className="section-title">Charts</div>
          <div className="row wrap" style={{ marginBottom: 10 }}>
            <div className="search" style={{ flex: '1 1 280px' }}>
              <Icon name="search" size={16} />
              <input className="input" placeholder={tx('Buscar por música, artista, álbum, charter, gênero…', 'Search by song, artist, album, charter, genre…')} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {(
              [
                ['all', tx('Todos', 'All')],
                ['resolved', tx(`Identificados (${counts['resolved'] ?? 0})`, `Identified (${counts['resolved'] ?? 0})`)],
                ['needs', tx('Sem Source', 'No Source')],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={`chip ${state === k ? 'active' : ''}`} onClick={() => setState(k)}>
                {l}
              </button>
            ))}
            <button className={`chip ${drums ? 'active' : ''}`} onClick={() => setDrums(!drums)}>
              <Icon name="drum" size={14} /> {tx('Com bateria', 'With drums')}
            </button>
          </div>
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>{tx('Música', 'Song')}</th>
                  <th>{tx('Artista', 'Artist')}</th>
                  <th>Charter</th>
                  <th>Playlist</th>
                  <th>{tx('Duração', 'Length')}</th>
                  <th>{tx('Instrumentos', 'Instruments')}</th>
                  <th>{tx('Identificação', 'Identification')}</th>
                </tr>
              </thead>
              <tbody>
                {charts.slice(0, 300).map((c) => (
                  <tr key={c.key}>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td>{c.artist}</td>
                    <td className="muted">{c.charter}</td>
                    <td className="muted small">{c.playlist}</td>
                    <td className="muted">{fmtLength(c.lengthMs)}</td>
                    <td>
                      <InstrumentTags chart={c} />
                    </td>
                    <td title={c.reasons.join(' ')}>
                      <StatePill state={c.state} />
                      {c.identity?.Identifier === 'SongTuple' && <span className="small muted"> {c.identity.SongTuple.Source}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {charts.length > 300 && <div className="issue muted small"><span /><div>{tx(`Mostrando 300 de ${charts.length}. Refine a busca.`, `Showing 300 of ${charts.length}. Refine the search.`)}</div><span /></div>}
            {charts.length === 0 && <div className="empty">{tx('Nenhum chart encontrado.', 'No chart found.')}</div>}
          </div>
        </>
      )}
    </div>
  );
}
