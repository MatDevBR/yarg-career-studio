/**
 * Identificar uma música (ao adicionar ou ao corrigir).
 * Regras: Artist/Title/Charter vêm EXATAMENTE do chart escolhido; a Source nunca é escolhida
 * automaticamente — vem de referência confirmada ou é digitada (e fica "não verificada").
 */
import { useMemo, useState } from 'react';
import type { LibraryChartDTO, LibraryDTO, SongDTO, SongIdentity } from '@ycs/services';
import { Icon } from './Icon';
import { Field, Modal, StatePill, normalize } from './ui';
import { tx } from '../i18n';

type Mode = { kind: 'add'; chart: LibraryChartDTO } | { kind: 'fix'; song: SongDTO };

export interface IdentifyResult {
  identity: SongIdentity;
  rememberForChart?: string;
  description?: string;
}

export function IdentifyDialog(props: { mode: Mode; library: LibraryDTO | null; onClose: () => void; onConfirm: (r: IdentifyResult) => void }) {
  const { mode, library } = props;
  const initialChart = mode.kind === 'add' ? mode.chart : (library?.charts.find((c) => mode.song.libraryKeys.includes(c.key)) ?? null);
  const [chart, setChart] = useState<LibraryChartDTO | null>(initialChart);
  const [q, setQ] = useState(mode.kind === 'fix' ? mode.song.title : '');
  const [choice, setChoice] = useState<'confirmed' | 'option' | 'manual' | 'shortname'>(initialChoice(initialChart));
  const [optionIndex, setOptionIndex] = useState(0);
  const [source, setSource] = useState(mode.kind === 'fix' ? (mode.song.source ?? '') : '');
  const [shortName, setShortName] = useState(mode.kind === 'fix' ? (mode.song.shortName ?? '') : '');

  function initialChoice(c: LibraryChartDTO | null): 'confirmed' | 'option' | 'manual' | 'shortname' {
    if (c?.identity && c.state === 'resolved') return 'confirmed';
    if (c?.options.length) return 'option';
    return 'manual';
  }

  const candidates = useMemo(() => {
    if (!library || mode.kind !== 'fix') return [];
    const terms = normalize(q).split(' ').filter(Boolean);
    if (terms.length === 0) return [];
    return library.charts.filter((c) => terms.every((t) => c.search.includes(t))).slice(0, 30);
  }, [library, q, mode.kind]);

  const pick = (c: LibraryChartDTO) => {
    setChart(c);
    setChoice(initialChoice(c));
  };

  let result: IdentifyResult | null = null;
  if (choice === 'confirmed' && chart?.identity) result = { identity: chart.identity };
  else if (choice === 'option' && chart?.options[optionIndex]) result = { identity: chart.options[optionIndex]!.identity, description: chart.name };
  else if (choice === 'manual' && chart && chart.charter && source.trim()) {
    result = {
      identity: { Identifier: 'SongTuple', SongTuple: { Artist: chart.artist, Title: chart.name, Source: source.trim(), Charter: chart.charter } },
      rememberForChart: chart.key,
    };
  } else if (choice === 'shortname' && shortName.trim()) {
    result = { identity: { Identifier: 'ShortName', ShortName: shortName.trim() }, ...(chart ? { description: chart.name } : {}) };
  }

  return (
    <Modal
      wide
      icon="link"
      title={mode.kind === 'add' ? tx('Identificar música para adicionar', 'Identify song to add') : tx(`Corrigir identificação — ${mode.song.title}`, `Fix identification — ${mode.song.title}`)}
      onClose={props.onClose}
      footer={
        <>
          <button className="btn ghost" onClick={props.onClose}>
            {tx('Cancelar', 'Cancel')}
          </button>
          <button className="btn primary" disabled={!result} onClick={() => result && props.onConfirm(result)}>
            <Icon name="check" /> {mode.kind === 'add' ? tx('Adicionar', 'Add') : tx('Aplicar (mantém o Id)', 'Apply (keeps the Id)')}
          </button>
        </>
      }
    >
      {mode.kind === 'fix' && (
        <div className="callout" style={{ marginBottom: 16 }}>
          <StatePill state={mode.song.state} />
          <div>
            <div>
              {tx('Atual', 'Current')}: <span className="mono">{describe(mode.song)}</span>
            </div>
            <div className="small muted">{mode.song.reasons.join(' ')}</div>
          </div>
        </div>
      )}

      {mode.kind === 'fix' && (
        <>
          <Field label={tx('1. Escolha o chart na sua biblioteca', '1. Choose the chart in your library')} hint={!library?.loaded ? tx('Importe o songs.json na Biblioteca para buscar charts.', 'Import songs.json in the Library to search charts.') : undefined}>
            <div className="search">
              <Icon name="search" size={16} />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Buscar música…', 'Search song…')} />
            </div>
          </Field>
          <div className="panel" style={{ maxHeight: 190, overflow: 'auto', marginBottom: 16 }}>
            {candidates.map((c) => (
              <div key={c.key} className={`option ${chart?.key === c.key ? 'active' : ''}`} style={{ margin: 6 }} onClick={() => pick(c)}>
                <input type="radio" readOnly checked={chart?.key === c.key} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{c.name}</div>
                  <div className="small muted">
                    {c.artist} · {c.charter} · {c.playlist}
                  </div>
                </div>
                <StatePill state={c.state} />
              </div>
            ))}
            {candidates.length === 0 && <div className="empty small" style={{ padding: 16 }}>{tx('Nenhum chart encontrado.', 'No chart found.')}</div>}
          </div>
        </>
      )}

      {chart && (
        <div className="panel panel-pad" style={{ marginBottom: 16 }}>
          <div className="small muted" style={{ marginBottom: 6 }}>{tx('Chart selecionado — textos usados exatamente como no songs.json', 'Selected chart — texts used exactly as in songs.json')}</div>
          <dl className="kv">
            <dt>Title</dt>
            <dd>{chart.name}</dd>
            <dt>Artist</dt>
            <dd>{chart.artist}</dd>
            <dt>Charter</dt>
            <dd>{chart.charter ?? <span style={{ color: 'var(--err)' }}>{tx('ausente — não é possível montar SongTuple', 'missing — cannot build a SongTuple')}</span>}</dd>
            <dt>Playlist</dt>
            <dd className="muted">{chart.playlist ?? '—'} {tx('(agrupamento, não é Source)', '(grouping, not the Source)')}</dd>
          </dl>
        </div>
      )}

      <div className="field">
        <label>{mode.kind === 'fix' ? '2. ' : ''}{tx('Como identificar', 'How to identify')}</label>
        {chart?.identity && chart.state === 'resolved' && (
          <label className={`option ${choice === 'confirmed' ? 'active' : ''}`}>
            <input type="radio" checked={choice === 'confirmed'} onChange={() => setChoice('confirmed')} />
            <div>
              <div style={{ fontWeight: 600 }}>{tx('Usar identidade confirmada', 'Use confirmed identity')}</div>
              <div className="small muted">{chart.reasons.join(' ')} {chart.identity.Identifier === 'SongTuple' ? `Source "${chart.identity.SongTuple.Source}".` : ''}</div>
            </div>
          </label>
        )}
        {chart?.options.map((o, i) => (
          <label key={i} className={`option ${choice === 'option' && optionIndex === i ? 'active' : ''}`}>
            <input type="radio" checked={choice === 'option' && optionIndex === i} onChange={() => (setChoice('option'), setOptionIndex(i))} />
            <div>
              <div style={{ fontWeight: 600 }}>{o.label}</div>
              <div className="small muted">{tx(`De ${o.provenance}. Ligado só pelo título — confirme que é este chart.`, `From ${o.provenance}. Linked only by title — confirm it is this chart.`)}</div>
            </div>
          </label>
        ))}
        <label className={`option ${choice === 'manual' ? 'active' : ''}`}>
          <input type="radio" checked={choice === 'manual'} onChange={() => setChoice('manual')} disabled={!chart?.charter} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600 }}>{tx('Informar a Source (SongTuple)', 'Enter the Source (SongTuple)')}</div>
            <div className="small muted" style={{ marginBottom: 8 }}>
              {tx('Confira no editor de carreira do YARG (selecione a música) qual Source ele usa. Ficará marcada como', 'Check in the YARG career editor (select the song) which Source it uses. It will be marked as')}{' '}
              <b>{tx('não verificada', 'not verified')}</b> {tx('até você confirmar no jogo.', 'until you confirm it in the game.')}
            </div>
            {choice === 'manual' && (
              <>
                <input className="input" value={source} onChange={(e) => setSource(e.target.value)} placeholder={tx('ex.: customs', 'e.g. customs')} autoFocus />
                {library && library.knownSources.length > 0 && (
                  <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                    <span className="small muted">{tx('Atalhos (não são sugestão para este chart):', 'Shortcuts (not a suggestion for this chart):')}</span>
                    {library.knownSources.map((s) => (
                      <button key={s.source} className={`chip ${source === s.source ? 'active' : ''}`} onClick={(e) => (e.preventDefault(), setSource(s.source))}>
                        {s.source}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </label>
        <label className={`option ${choice === 'shortname' ? 'active' : ''}`}>
          <input type="radio" checked={choice === 'shortname'} onChange={() => setChoice('shortname')} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600 }}>{tx('ShortName (song_id de CON)', 'ShortName (CON song_id)')}</div>
            <div className="small muted" style={{ marginBottom: 8 }}>
              {tx('Valor', 'The')} <span className="mono">song_id</span> {tx('do DTA. Não é o conID do songs.json.', "value from the DTA. It is not songs.json's conID.")}
            </div>
            {choice === 'shortname' && <input className="input" value={shortName} onChange={(e) => setShortName(e.target.value)} placeholder={tx('ex.: 1020145', 'e.g. 1020145')} />}
          </div>
        </label>
      </div>
    </Modal>
  );
}

export function describe(s: SongDTO): string {
  if (s.identifier === 'SongTuple') return `${s.artist} · ${s.title} · Source "${s.source}" · ${s.charter}`;
  if (s.identifier === 'ShortName') return `ShortName ${s.shortName}`;
  return s.identifier ?? '—';
}
