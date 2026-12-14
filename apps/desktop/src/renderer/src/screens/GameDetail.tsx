import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  CandidateDTO,
  CatalogCheckDTO,
  CheckSongDTO,
  CreationMode,
  DlcUnlock,
  UnlockMode,
  GameCareerInput,
  GameDetailDTO,
  LibraryChartDTO,
  LibraryDTO,
  PlanPreviewDTO,
  SongRole,
  TargetInstrument,
} from '@ycs/services';
import { api } from '../api';
import { Icon } from '../components/Icon';
import { Field, Modal, normalize, useAction, useToast } from '../components/ui';
import { fmtNumber, tx } from '../i18n';
import { GameCover, checkPercent, defaultInstrument, franchiseLabel } from './GameCatalog';
import { CoverCredit, CoverSearchDialog } from '../components/CoverSearch';
import { ChartFinderDialog, PendingYargNotice, SourcesOffLink, useSourcesStatus } from '../components/ChartFinder';
import { BatchFinderDialog, type BatchItem } from '../components/BatchFinder';

const INSTRUMENTS: { id: TargetInstrument; label: () => string }[] = [
  { id: 'any', label: () => tx('Qualquer instrumento', 'Any instrument') },
  { id: 'guitar', label: () => tx('Guitarra', 'Guitar') },
  { id: 'bass', label: () => tx('Baixo', 'Bass') },
  { id: 'rhythm', label: () => tx('Guitarra rítmica', 'Rhythm guitar') },
  { id: 'drums', label: () => tx('Bateria (4 lanes ou Pro)', 'Drums (4-lane or Pro)') },
  { id: 'pro-drums', label: () => 'Pro Drums' },
  { id: 'five-lane-drums', label: () => tx('Bateria de 5 lanes', '5-lane drums') },
  { id: 'keys', label: () => tx('Teclado', 'Keys') },
  { id: 'pro-keys', label: () => 'Pro Keys' },
  { id: 'vocals', label: () => tx('Vocal', 'Vocals') },
  { id: 'harmonies', label: () => tx('Harmonias', 'Harmonies') },
];

const instrumentName = (i: TargetInstrument | null) => INSTRUMENTS.find((x) => x.id === (i ?? 'any'))?.label() ?? String(i);

const ROLE_LABEL: Record<SongRole, () => string> = {
  song: () => '',
  encore: () => 'Encore',
  battle: () => tx('Batalha', 'Battle'),
  bonus: () => tx('Bônus', 'Bonus'),
};

const STRUCTURE_LABEL: Record<string, () => string> = {
  original: () => tx('Estrutura original', 'Original structure'),
  reconstructed: () => tx('Estrutura reconstruída', 'Reconstructed structure'),
  adapted: () => tx('Estrutura adaptada', 'Adapted structure'),
};

/** Estado efetivo de uma música depois das escolhas do usuário (o servidor recalcula tudo no preview). */
type RowState = { cls: 'ok' | 'warn' | 'err' | 'info' | ''; label: string };

export function GameDetailScreen(props: {
  id: string;
  library: LibraryDTO | null;
  onBack: () => void;
  onCreated: (projectId: string, customize: boolean) => void;
}) {
  const run = useAction();
  const toast = useToast();
  const [game, setGame] = useState<GameDetailDTO | null>(null);
  const [careerId, setCareerId] = useState<string>('');
  const [instrument, setInstrument] = useState<TargetInstrument>('any');
  const [check, setCheck] = useState<CatalogCheckDTO | null>(null);
  const [checking, setChecking] = useState(false);
  const [choices, setChoices] = useState<Record<string, string | null>>({});
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<CreationMode>('faithful');
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<PlanPreviewDTO | null>(null);
  const [coverSearch, setCoverSearch] = useState(false);
  const [substituting, setSubstituting] = useState<CheckSongDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [finding, setFinding] = useState<CheckSongDTO | null>(null);
  const [batch, setBatch] = useState<BatchItem[] | null>(null);
  const [sources] = useSourcesStatus();
  // DLC: fora da campanha por padrão; quando incluída, vale para os pacotes marcados.
  const [dlcOn, setDlcOn] = useState(false);
  const [dlcPacks, setDlcPacks] = useState<Set<string> | null>(null);
  const [dlcUnlock, setDlcUnlock] = useState<DlcUnlock>('start');
  const [unlockMode, setUnlockMode] = useState<UnlockMode>('stars');

  useEffect(() => {
    void (async () => {
      const g = await run(() => api.catalog.detail(props.id));
      if (!g) return;
      setGame(g);
      setDlcPacks(new Set((g.dlc?.packs ?? []).map((p) => p.id)));
      const c = g.careers[0];
      if (c) {
        setCareerId(c.id);
        setInstrument(defaultInstrument(g, c.id));
      }
    })();
  }, [props.id]);

  const runCheck = async () => {
    if (!game || !careerId) return;
    setChecking(true);
    const r = await run(() => api.catalog.check(game.id, careerId, instrument));
    setChecking(false);
    if (r) {
      setCheck(r);
      if (careerId === game.careers[0]?.id) checkPercent.set(game.id, r.totals.percent);
    }
  };

  useEffect(() => {
    void runCheck();
  }, [game?.id, careerId, instrument, props.library?.sha256, props.library?.scan.last?.scannedAt]);

  const dlcInput = game?.dlc && dlcOn && dlcPacks && dlcPacks.size > 0 ? { packIds: [...dlcPacks], unlock: dlcUnlock } : null;
  const input: GameCareerInput | null = useMemo(
    () =>
      game && careerId
        ? {
            templateId: game.id,
            careerId,
            instrument,
            mode,
            choices,
            skip: mode === 'adapted' ? [...skip] : [],
            ...(name.trim() ? { name: name.trim() } : {}),
            ...(dlcInput ? { dlc: dlcInput } : {}),
            unlock: unlockMode, // carreiras que já são por estrelas não mudam
          }
        : null,
    [game, careerId, instrument, mode, choices, skip, name, dlcOn, dlcPacks, dlcUnlock, unlockMode],
  );

  // Preview sempre calculado pelo serviço (a interface não decide o que é válido).
  const seq = useRef(0);
  useEffect(() => {
    if (!input || !check) return;
    const n = ++seq.current;
    const t = setTimeout(() => {
      void api.catalog.preview(input).then(
        (p) => n === seq.current && setPreview(p),
        (err: unknown) => n === seq.current && toast('err', err instanceof Error ? err.message : String(err)),
      );
    }, 120);
    return () => clearTimeout(t);
  }, [input, check]);

  const chartByKey = useMemo(() => new Map((props.library?.charts ?? []).map((c) => [c.key, c])), [props.library]);

  if (!game) return <div className="loading">{tx('Carregando…', 'Loading…')}</div>;
  const career = game.careers.find((c) => c.id === careerId) ?? game.careers[0]!;
  const tiersInfo = game.careerTiers[career.id] ?? [];

  const chosenKey = (s: CheckSongDTO): string | null => (Object.prototype.hasOwnProperty.call(choices, s.id) ? (choices[s.id] ?? null) : s.preselected);

  const rowState = (s: CheckSongDTO): RowState => {
    if (mode === 'adapted' && skip.has(s.id)) return { cls: '', label: tx('Ignorada', 'Skipped') };
    const key = chosenKey(s);
    if (!key) {
      if (s.status === 'probable') return { cls: 'warn', label: tx('Provável: confirme', 'Probable: confirm') };
      if (s.status === 'found') return { cls: 'warn', label: tx('Nenhuma escolhida', 'None chosen') };
      return { cls: 'err', label: tx('Ausente', 'Missing') };
    }
    const cand = s.candidates.find((c) => c.chartKey === key);
    const lib = chartByKey.get(key);
    const hasIdentity = cand ? cand.hasIdentity : !!lib?.identity;
    if (!hasIdentity) return { cls: 'warn', label: tx('Falta identificar', 'Needs identification') };
    if (cand && cand.fit === 'no' && instrument !== 'any') return { cls: 'err', label: tx('Sem o instrumento', 'Lacks instrument') };
    if (!cand) return { cls: 'info', label: tx('Substituta', 'Substitute') };
    // Provável escolhida pelo app (nenhuma exata): já entra na campanha, mas vale conferir.
    if (cand.kind === 'probable' && !Object.prototype.hasOwnProperty.call(choices, s.id)) return { cls: 'info', label: tx('Provável: escolhida', 'Probable: chosen') };
    // Instalada pelo Career Studio, mas o YARG ainda não a listou no songs.json.
    if (cand.pending) return { cls: 'info', label: tx('Aguardando o YARG', 'Waiting for YARG') };
    if (cand.state === 'ambiguous') return { cls: 'warn', label: tx('Ambígua (duplicada)', 'Ambiguous (duplicate)') };
    if (cand.kind === 'probable') return { cls: 'ok', label: tx('Confirmada', 'Confirmed') };
    return { cls: 'ok', label: tx('Encontrada', 'Found') };
  };

  const setChoice = (songId: string, key: string | null) => setChoices((c) => ({ ...c, [songId]: key }));
  const toggleSkip = (songId: string) =>
    setSkip((s) => {
      const n = new Set(s);
      if (n.has(songId)) n.delete(songId);
      else n.add(songId);
      return n;
    });

  const create = async (customize: boolean) => {
    if (!input) return;
    setBusy(true);
    const vm = await run(() => api.catalog.create(input), tx('Campanha criada na estante.', 'Campaign created on the shelf.'));
    setBusy(false);
    if (vm) props.onCreated(vm.summary.id, customize);
  };

  const exportMissing = async (format: 'txt' | 'csv') => {
    if (!input) return;
    const r = await run(() => api.catalog.missingDialog(input, format));
    if (r) toast('ok', tx(`Lista salva (${r.count} músicas): ${r.path}`, `List saved (${r.count} songs): ${r.path}`));
  };

  const totals = check?.totals;
  // Pacotes de DLC que entram nesta campanha (só eles contam em "atenção" e em "Completar campanha").
  const dlcActive = (check?.dlc?.packs ?? []).filter((p) => dlcOn && dlcPacks?.has(p.id));
  const needsAttention = (s: CheckSongDTO) => rowState(s).cls === 'err' || rowState(s).cls === 'warn';
  const missingCount =
    (check ? check.tiers.reduce((n, t) => n + t.songs.filter(needsAttention).length, 0) : 0) + dlcActive.reduce((n, p) => n + p.songs.filter(needsAttention).length, 0);
  // Ausentes ou sem o instrumento (as prováveis pedem confirmação, não download).
  const missingCharts = [
    ...(check?.tiers ?? []).flatMap((t, ti) =>
      t.songs.filter((s) => rowState(s).cls === 'err').map((s) => ({ s, where: t.isBonus ? tx(`bônus: ${t.name}`, `bonus: ${t.name}`) : `${ti + 1}. ${t.name}` })),
    ),
    ...dlcActive.flatMap((p) => p.songs.filter((s) => rowState(s).cls === 'err').map((s) => ({ s, where: `DLC: ${p.name}` }))),
  ];

  const songRow = (s: CheckSongDTO, opts: { dlc?: boolean } = {}) => {
    const st = rowState(s);
    const key = chosenKey(s);
    const isSub = key !== null && !s.candidates.some((c) => c.chartKey === key);
    const sub = isSub ? chartByKey.get(key) : undefined;
    const skipped = mode === 'adapted' && skip.has(s.id);
    const role = opts.dlc ? '' : ROLE_LABEL[s.role]();
    return (
      <tr key={s.id} className={skipped ? 'gd-skipped' : ''}>
        <td style={{ width: 150 }}>
          <span className={`pill ${st.cls}`}>
            <span className="dot" />
            {st.label}
          </span>
        </td>
        <td>
          <div className="gd-song">
            {s.title}
            {s.version && <span className="tag">{s.version}</span>}
            {role && <span className={`tag ${s.role === 'encore' ? 'drums' : ''}`}>{role}</span>}
            {!s.required && !opts.dlc && <span className="tag">{tx('opcional', 'optional')}</span>}
          </div>
          <div className="hint">{s.artist}</div>
        </td>
        <td style={{ width: '38%' }}>
          {isSub ? (
            <div className="row" style={{ gap: 6 }}>
              <span className="hint" style={{ flex: 1 }}>
                {tx('Substituta:', 'Substitute:')} <b>{sub ? `${sub.name} — ${sub.artist}` : key}</b>
              </span>
              <button className="btn ghost icon-btn" title={tx('Desfazer substituição', 'Undo substitution')} onClick={() => setChoice(s.id, s.preselected)}>
                <Icon name="undo" size={16} />
              </button>
            </div>
          ) : s.candidates.length > 0 ? (
            <select className="select" value={key ?? ''} onChange={(e) => setChoice(s.id, e.target.value || null)}>
              <option value="">{s.status === 'probable' ? tx('— nenhuma (não usar a provável) —', '— none (do not use the probable one) —') : tx('— nenhuma —', '— none —')}</option>
              {s.candidates.map((c) => (
                <option key={c.chartKey} value={c.chartKey}>
                  {candidateLabel(c, instrument)}
                </option>
              ))}
            </select>
          ) : (
            <span className="hint">{tx('Não encontrada na biblioteca', 'Not found in the library')}</span>
          )}
        </td>
        <td style={{ width: 250, textAlign: 'right', whiteSpace: 'nowrap' }}>
          {sources?.enabled && (s.status !== 'found' || (instrument !== 'any' && s.candidates.every((c) => c.fit === 'no'))) && (
            <button className="btn ghost cf-open" title={tx('Buscar esta música no Chorus Encore', 'Search this song on Chorus Encore')} onClick={() => setFinding(s)}>
              <Icon name="download" size={15} /> {tx('Buscar', 'Find')}
            </button>
          )}
          <button className="btn ghost" title={tx('Usar outra música da biblioteca', 'Use another song from the library')} onClick={() => setSubstituting(s)} disabled={!props.library?.loaded}>
            <Icon name="search" size={15} /> {tx('Substituir', 'Replace')}
          </button>
          {mode === 'adapted' && !opts.dlc && (
            <label className="checkbox" title={tx('Deixar de fora desta campanha', 'Leave out of this campaign')} style={{ marginLeft: 8 }}>
              <input type="checkbox" checked={skipped} onChange={() => toggleSkip(s.id)} />
              {tx('Ignorar', 'Skip')}
            </label>
          )}
        </td>
      </tr>
    );
  };

  const toggleDlcPack = (id: string, on: boolean) =>
    setDlcPacks((cur) => {
      const n = new Set(cur ?? []);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  return (
    <div className="page">
      <div className="row" style={{ marginBottom: 18 }}>
        <button className="btn ghost" onClick={props.onBack}>
          <Icon name="back" /> {tx('Carreiras de jogos', 'Game Careers')}
        </button>
      </div>

      {/* 1. jogo */}
      <div className="gd-head">
        <div>
          <GameCover game={game} className="gd-cover" />
          <CoverCredit game={game} className="hint gd-credit" />
          <div className="row wrap" style={{ marginTop: 10, justifyContent: 'center', gap: 6 }}>
            <button className="btn" onClick={() => setCoverSearch(true)} title={tx('Buscar capas feitas pela comunidade no SteamGridDB', 'Search community-made covers on SteamGridDB')}>
              <Icon name="search" /> {tx('Buscar no SteamGridDB', 'Search SteamGridDB')}
            </button>
            <button className="btn ghost" onClick={() => void run(async () => { const g = await api.catalog.coverDialog(game.id); if (g) setGame(g); })} title={tx('Usar uma imagem PNG ou JPEG do computador', 'Use a PNG or JPEG image from this computer')}>
              <Icon name="upload" /> {tx('Importar arquivo', 'Import file')}
            </button>
            {game.coverUrl && (
              <button className="btn ghost icon-btn" title={tx('Remover capa', 'Remove cover')} onClick={() => void run(async () => setGame(await api.catalog.removeCover(game.id)))}>
                <Icon name="trash" size={16} />
              </button>
            )}
          </div>
          {!game.coverUrl && game.coverHint && <div className="hint" style={{ marginTop: 8, textAlign: 'center' }}>{game.coverHint}</div>}
          {coverSearch && (
            <CoverSearchDialog
              game={game}
              onClose={() => setCoverSearch(false)}
              onApplied={(g) => {
                setGame(g);
                setCoverSearch(false);
              }}
            />
          )}
        </div>
        <div>
          <div className="hero-kicker">
            {franchiseLabel(game.franchise)} · {game.year} · {game.developer}
          </div>
          <h1 className="gd-title">{game.title}</h1>
          <div className="row wrap" style={{ marginBottom: 12 }}>
            <span className="pill accent">{tx('Recriação não oficial', 'Unofficial recreation')}</span>
            <span className="pill">{game.platforms.join(' · ')}</span>
            {game.origin === 'user' && <span className="pill info">{tx('Template seu', 'Your template')}</span>}
            <span className="pill" title={tx('Revisão do template', 'Template revision')}>rev. {game.revision}</span>
          </div>
          <p className="gd-desc">{game.description}</p>
          <p className="hint">{tx(`Referência de plataforma: ${game.platformReference}`, `Platform reference: ${game.platformReference}`)}</p>

          <details className="gd-details">
            <summary>
              {tx('Adaptações para o YARG', 'Adaptations for YARG')} ({game.adaptations.length})
            </summary>
            <ul className="gd-list">
              {game.adaptations.map((a) => (
                <li key={a.id}>
                  <b>{a.original}</b> → {a.adapted}
                </li>
              ))}
            </ul>
          </details>
          {game.unverified.length > 0 && (
            <details className="gd-details">
              <summary>
                {tx('Não verificado nas fontes', 'Not verified in sources')} ({game.unverified.length})
              </summary>
              <ul className="gd-list">
                {game.unverified.map((u, n) => (
                  <li key={n}>{u}</li>
                ))}
              </ul>
            </details>
          )}
          <details className="gd-details">
            <summary>
              {tx('Fontes', 'Sources')} ({game.sources.length})
            </summary>
            <ul className="gd-list">
              {game.sources.map((s) => (
                <li key={s.url}>
                  {s.title} — <span className="muted">{s.url}</span> <span className="muted">({tx('acesso', 'accessed')} {s.accessed})</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>

      {/* 2. carreira e instrumento */}
      <div className="section-title">{tx('1. Carreira e instrumento', '1. Career and instrument')}</div>
      <div className="gd-careers">
        {game.careers.map((c) => (
          <label key={c.id} className={`option ${c.id === career.id ? 'active' : ''}`}>
            <input
              type="radio"
              name="career"
              checked={c.id === career.id}
              onChange={() => {
                setCareerId(c.id);
                setInstrument(defaultInstrument(game, c.id));
                setChoices({});
                setSkip(new Set());
              }}
            />
            <div>
              <b>{c.label}</b>
              <div className="hint">
                {[
                  tx(`${c.tierCount} tiers · ${c.songCount} músicas`, `${c.tierCount} tiers · ${c.songCount} songs`),
                  c.platforms.join(', '),
                  c.unlock === 'songs' ? tx('no jogo: libera por músicas concluídas', 'in the game: unlocks by completed songs') : tx('libera por estrelas', 'unlocks by stars'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
                <span className={`pill ${c.structure === 'original' ? 'ok' : 'warn'}`}>{STRUCTURE_LABEL[c.structure]?.() ?? c.structure}</span>
                {c.instrument && <span className="pill">{tx('Original:', 'Original:')} {instrumentName(c.instrument)}</span>}
              </div>
              {c.note && <div className="hint" style={{ marginTop: 6 }}>{c.note}</div>}
            </div>
          </label>
        ))}
      </div>
      <div className="row wrap" style={{ marginTop: 12 }}>
        <Field label={tx('Instrumento-alvo (para checar as charts)', 'Target instrument (to check the charts)')}>
          <select className="select" value={instrument} onChange={(e) => setInstrument(e.target.value as TargetInstrument)} style={{ width: 280 }}>
            {INSTRUMENTS.map((i) => (
              <option key={i.id} value={i.id}>
                {i.label()}
                {i.id === career.instrument ? ` (${tx('original', 'original')})` : ''}
              </option>
            ))}
          </select>
        </Field>
        <div className="hint" style={{ maxWidth: 520 }}>
          {tx(
            'O YARG não trava o instrumento na carreira: você escolhe ao tocar. Aqui ele serve para conferir se cada chart tem a parte que você quer tocar.',
            'YARG does not lock the instrument in a career: you pick it when playing. Here it is used to check that each chart has the part you want to play.',
          )}
        </div>
      </div>

      {/* 3. biblioteca */}
      <div className="section-title">{tx('2. Sua biblioteca', '2. Your library')}</div>
      {check && !check.libraryLoaded && (
        <div className="callout warn" style={{ marginBottom: 12 }}>
          <Icon name="alert" />
          <div>
            {tx('Nenhuma biblioteca importada: todas as músicas aparecem como ausentes.', 'No library imported: every song shows as missing.')}{' '}
            <a href="#/library" className="link-btn">
              {tx('Abrir Biblioteca', 'Open Library')}
            </a>
          </div>
        </div>
      )}
      <PendingYargNotice
        style={{ marginBottom: 12 }}
        count={(check?.tiers ?? []).flatMap((t) => t.songs).filter((s) => {
          const key = chosenKey(s);
          return !!key && !!s.candidates.find((c) => c.chartKey === key)?.pending;
        }).length}
      />
      {totals && (
        <div className="stat-grid" style={{ marginBottom: 12 }}>
          <div className="stat">
            <div className="v">{fmtNumber(totals.percent)}%</div>
            <div className="l">{tx('das obrigatórias encontradas', 'of required songs found')}</div>
          </div>
          <div className="stat">
            <div className="v">
              {totals.foundRequired}/{totals.required}
            </div>
            <div className="l">{tx('obrigatórias encontradas', 'required found')}</div>
          </div>
          <div className="stat">
            <div className="v">
              {totals.found}/{totals.songs}
            </div>
            <div className="l">{tx('total encontradas (com bônus)', 'total found (with bonus)')}</div>
          </div>
          <div className="stat">
            <div className="v" style={{ color: totals.probable ? 'var(--warn)' : undefined }}>{totals.probable}</div>
            <div className="l">{tx('prováveis (confira)', 'probable (check)')}</div>
          </div>
          <div className="stat">
            <div className="v" style={{ color: totals.missing ? 'var(--err)' : undefined }}>{totals.missing}</div>
            <div className="l">{tx('ausentes', 'missing')}</div>
          </div>
        </div>
      )}
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <button className="btn" onClick={() => void runCheck()} disabled={checking}>
          <Icon name="refresh" /> {checking ? tx('Verificando…', 'Checking…') : tx('Verificar de novo', 'Check again')}
        </button>
        <a className="btn ghost" href="#/library">
          <Icon name="library" /> {tx('Biblioteca', 'Library')}
        </a>
        {sources && !sources.enabled && game && missingCharts.length > 0 && <SourcesOffLink count={missingCharts.length} />}
        {sources?.enabled && game && missingCharts.length > 0 && (
          <button
            className="btn primary bf-open"
            title={tx('Busca no Chorus Encore todas as músicas ausentes ou sem o instrumento', 'Searches Chorus Encore for every missing song or song without the instrument')}
            onClick={() =>
              setBatch(
                missingCharts.map(({ s, where }) => ({
                  key: s.id,
                  target: { kind: 'template', templateId: game.id, songId: s.id, instrument },
                  title: s.title,
                  artist: s.artist,
                  where,
                })),
              )
            }
          >
            <Icon name="download" /> {tx(`Completar campanha (${missingCharts.length})`, `Complete campaign (${missingCharts.length})`)}
          </button>
        )}
        <label className="checkbox">
          <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
          {tx('Mostrar só o que precisa de atenção', 'Show only what needs attention')} ({missingCount})
        </label>
        <div className="spacer" />
        <span className="hint">
          {tx(
            'Sem correspondência exata, a melhor provável já vem escolhida: confira as marcadas "Provável: escolhida". "Falta identificar": escaneie as pastas de músicas na Biblioteca.',
            'Without an exact match, the best probable one is already chosen: check the ones marked "Probable: chosen". "Needs identification": scan your song folders in Library.',
          )}
        </span>
      </div>

      {check?.tiers.map((t, ti) => {
        const info = tiersInfo.find((x) => x.id === t.id);
        const rows = onlyProblems ? t.songs.filter((s) => ['err', 'warn'].includes(rowState(s).cls)) : t.songs;
        if (onlyProblems && rows.length === 0) return null;
        const pct = t.total ? Math.round((t.found / t.total) * 100) : 0;
        return (
          <div key={t.id} className="panel gd-tier">
            <div className="gd-tier-head">
              <div>
                <div className="gd-tier-name">
                  {t.isBonus ? <span className="pill gold">{tx('Bônus', 'Bonus')}</span> : <span className="pill">{ti + 1}</span>} {t.name}
                </div>
                <div className="hint">
                  {[info?.venue, info?.requirement].filter(Boolean).join(' · ')}
                  {info?.note ? ` · ${info.note}` : ''}
                </div>
              </div>
              <div className="row">
                <span className="hint">
                  {t.found}/{t.total}
                </span>
                <div className={`bar ${pct === 100 ? '' : pct >= 50 ? 'warn' : 'err'}`}>
                  <div style={{ width: `${pct}%` }} />
                </div>
              </div>
            </div>
            <table className="table">
              <tbody>{rows.map((s) => songRow(s))}</tbody>
            </table>
          </div>
        );
      })}

      {check?.dlc && game.dlc && (
        <DlcSection
          game={game}
          check={check}
          on={dlcOn}
          setOn={setDlcOn}
          packs={dlcPacks ?? new Set()}
          setPacks={(p) => setDlcPacks(p)}
          togglePack={toggleDlcPack}
          unlock={dlcUnlock}
          setUnlock={setDlcUnlock}
          onlyProblems={onlyProblems}
          needsAttention={needsAttention}
          songRow={(s) => songRow(s, { dlc: true })}
          unlockBySongs={career.unlock === 'songs' && (unlockMode === 'game' || preview?.unlockMode === 'game')}
        />
      )}

      {/* 4. modo */}
      <div className="section-title">{tx('3. Modo de criação', '3. Creation mode')}</div>
      <div className="gd-careers">
        <label className={`option ${mode === 'faithful' ? 'active' : ''}`}>
          <input type="radio" name="mode" checked={mode === 'faithful'} onChange={() => setMode('faithful')} />
          <div>
            <b>{tx('Fiel', 'Faithful')}</b>
            <div className="hint">
              {tx(
                'Só cria se todas as músicas obrigatórias estiverem disponíveis e identificadas. Bônus, opcionais e DLCs podem faltar.',
                'Only creates when every required song is available and identified. Bonus, optional and DLC songs may be missing.',
              )}
            </div>
          </div>
        </label>
        <label className={`option ${mode === 'adapted' ? 'active' : ''}`}>
          <input type="radio" name="mode" checked={mode === 'adapted'} onChange={() => setMode('adapted')} />
          <div>
            <b>{tx('Adaptado', 'Adapted')}</b>
            <div className="hint">
              {tx(
                'Cria com o que você tem: deixa de fora as ausentes, aceita substitutas, ajusta os requisitos e remove capítulos vazios. A campanha continua possível de completar.',
                'Creates with what you have: leaves out missing songs, accepts substitutes, adjusts requirements and removes empty chapters. The campaign stays completable.',
              )}
            </div>
          </div>
        </label>
      </div>

      {/* desbloqueio: só carreiras que no jogo liberam por músicas e têm requisito a converter (o preview diz) */}
      {career.unlock === 'songs' && !(unlockMode === 'stars' && preview?.unlockMode === 'game') && (
        <>
          <div className="hint" style={{ margin: '14px 0 6px' }}>
            <b>{tx('Desbloqueio dos capítulos', 'Chapter unlocking')}</b>
          </div>
          <div className="gd-careers">
            <label className={`option ${unlockMode === 'stars' ? 'active' : ''}`}>
              <input type="radio" name="unlock-mode" checked={unlockMode === 'stars'} onChange={() => setUnlockMode('stars')} />
              <div>
                <b>{tx('Por estrelas', 'By stars')}</b>
                <div className="hint">
                  {tx(
                    '3 estrelas por música que o jogo exigia: uma música ruim pode ser compensada por outra boa.',
                    '3 stars per song the game required: a weak song can be made up for by a strong one.',
                  )}
                </div>
              </div>
            </label>
            <label className={`option ${unlockMode === 'game' ? 'active' : ''}`}>
              <input type="radio" name="unlock-mode" checked={unlockMode === 'game'} onChange={() => setUnlockMode('game')} />
              <div>
                <b>{tx('Como no jogo (por músicas)', 'As in the game (by songs)')}</b>
                <div className="hint">
                  {tx(
                    'Concluir as músicas do capítulo anterior, como no original. A contagem de conclusões ainda não foi testada no YARG.',
                    'Complete the songs of the previous chapter, as in the original. Completion counting has not been tested in YARG yet.',
                  )}
                </div>
              </div>
            </label>
          </div>
        </>
      )}

      {/* 5. resumo */}
      <div className="section-title">{tx('4. Revisão e criação', '4. Review and create')}</div>
      <div className="panel panel-pad" style={{ display: 'grid', gap: 14 }}>
        <Field label={tx('Nome da campanha', 'Campaign name')} hint={tx('A campanha nova é um projeto comum da estante; o template não muda.', 'The new campaign is a regular shelf project; the template does not change.')}>
          <input className="input" value={name} placeholder={preview?.name ?? ''} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>

        {preview && (
          <>
            <div className="row wrap">
              <span className={`pill ${preview.canCreate ? 'ok' : 'err'}`}>
                <span className="dot" />
                {preview.canCreate ? tx('Pronta para criar', 'Ready to create') : tx('Não dá para criar ainda', 'Cannot create yet')}
              </span>
              <span className="pill">
                {tx(`${preview.tiers.length} capítulos · ${preview.songCount} músicas`, `${preview.tiers.length} chapters · ${preview.songCount} songs`)}
              </span>
              {preview.omitted.length > 0 && <span className="pill warn">{tx(`${preview.omitted.length} fora da campanha`, `${preview.omitted.length} left out`)}</span>}
            </div>

            {preview.blockers.length > 0 && (
              <div className="callout err">
                <Icon name="alert" />
                <div>
                  <strong>
                    {mode === 'faithful'
                      ? tx('No modo Fiel, estas músicas impedem a criação:', 'In Faithful mode, these songs block creation:')
                      : tx('Impede a criação:', 'Blocks creation:')}
                  </strong>
                  <ul className="gd-list">
                    {preview.blockers.slice(0, 12).map((b, n) => (
                      <li key={n}>{b}</li>
                    ))}
                    {preview.blockers.length > 12 && <li>{tx(`…e mais ${preview.blockers.length - 12}`, `…and ${preview.blockers.length - 12} more`)}</li>}
                  </ul>
                  {mode === 'faithful' && <div>{tx('Use o modo Adaptado para criar com o que você tem.', 'Use Adapted mode to create with what you have.')}</div>}
                </div>
              </div>
            )}

            {preview.changes.length > 0 && (
              <div className="callout info">
                <Icon name="info" />
                <div>
                  <strong>{tx('Adaptações desta campanha', 'Adaptations in this campaign')}</strong>
                  <ul className="gd-list">
                    {preview.changes.map((c, n) => (
                      <li key={n}>{c}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {preview.warnings.length > 0 && (
              <details className="gd-details" open={preview.warnings.length <= 5}>
                <summary>
                  {tx('Avisos', 'Warnings')} ({preview.warnings.length})
                </summary>
                <ul className="gd-list">
                  {preview.warnings.map((w, n) => (
                    <li key={n}>{w}</li>
                  ))}
                </ul>
              </details>
            )}

            {preview.omitted.length > 0 && (
              <details className="gd-details">
                <summary>
                  {tx('Fora da campanha', 'Left out')} ({preview.omitted.length})
                </summary>
                <ul className="gd-list">
                  {preview.omitted.map((o, n) => (
                    <li key={n}>
                      <b>{o.title}</b> — {o.artist} <span className="muted">({o.tier}: {o.reason}{o.required ? '' : `, ${tx('opcional', 'optional')}`})</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {preview.tiers.length > 0 && (
              <table className="table">
                <thead>
                  <tr>
                    <th>{tx('Capítulo', 'Chapter')}</th>
                    <th>{tx('Músicas', 'Songs')}</th>
                    <th>{tx('Desbloqueio no YARG', 'Unlock in YARG')}</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.tiers.map((t, n) => (
                    <tr key={n}>
                      <td>
                        {t.isDlc ? (
                          <span className="pill info" style={{ marginRight: 6 }}>DLC</span>
                        ) : (
                          t.isBonus && <span className="pill gold" style={{ marginRight: 6 }}>{tx('Bônus', 'Bonus')}</span>
                        )}
                        {t.name}
                      </td>
                      <td>{fmtNumber(t.songs)}</td>
                      <td className="hint">{t.unlock}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        <div className="row wrap">
          <button className="btn primary lg" disabled={!preview?.canCreate || busy} onClick={() => void create(false)}>
            <Icon name="check" /> {tx('Criar campanha', 'Create campaign')}
          </button>
          <button className="btn lg" disabled={!preview?.canCreate || busy} onClick={() => void create(true)}>
            <Icon name="edit" /> {tx('Criar e personalizar', 'Create and customize')}
          </button>
          <div className="spacer" />
          <button className="btn ghost" onClick={() => void exportMissing('txt')} disabled={!input}>
            <Icon name="download" /> {tx('Lista de ausentes (.txt)', 'Missing list (.txt)')}
          </button>
          <button className="btn ghost" onClick={() => void exportMissing('csv')} disabled={!input}>
            <Icon name="download" /> CSV
          </button>
        </div>
        <div className="hint">
          {tx(
            'Nada é baixado: a lista de ausentes serve para você procurar as charts por conta própria. Recriação não oficial, sem afiliação com os detentores da marca.',
            'Nothing is downloaded: the missing list is for you to look for the charts yourself. Unofficial recreation, not affiliated with the trademark owners.',
          )}
        </div>
      </div>

      {finding && game && (
        <ChartFinderDialog
          target={{ kind: 'template', templateId: game.id, songId: finding.id, instrument }}
          title={finding.title}
          artist={finding.artist}
          onClose={() => setFinding(null)}
          onInstalled={() => void runCheck()}
        />
      )}
      {batch && game && (
        <BatchFinderDialog
          title={tx(`Completar campanha: ${game.title}`, `Complete campaign: ${game.title}`)}
          items={batch}
          onClose={() => setBatch(null)}
          onInstalled={() => void runCheck()}
        />
      )}
      {substituting && (
        <SubstituteDialog
          song={substituting}
          library={props.library}
          onClose={() => setSubstituting(null)}
          onPick={(key) => {
            setChoice(substituting.id, key);
            if (skip.has(substituting.id)) toggleSkip(substituting.id);
            setSubstituting(null);
          }}
        />
      )}
    </div>
  );
}

/** DLCs do jogo: conferência por pacote (agrupada por ano) e o que entra na campanha. */
function DlcSection(props: {
  game: GameDetailDTO;
  check: CatalogCheckDTO;
  on: boolean;
  setOn: (on: boolean) => void;
  packs: Set<string>;
  setPacks: (p: Set<string>) => void;
  togglePack: (id: string, on: boolean) => void;
  unlock: DlcUnlock;
  setUnlock: (u: DlcUnlock) => void;
  onlyProblems: boolean;
  needsAttention: (s: CheckSongDTO) => boolean;
  songRow: (s: CheckSongDTO) => ReactNode;
  unlockBySongs: boolean;
}) {
  const dlc = props.check.dlc!;
  const info = props.game.dlc!;
  const years = [...new Set(dlc.packs.map((p) => p.year))];
  const chosen = dlc.packs.filter((p) => props.packs.has(p.id));
  const chosenFound = chosen.reduce((n, p) => n + p.found, 0);
  const chosenTotal = chosen.reduce((n, p) => n + p.total, 0);
  const t = dlc.totals;
  return (
    <>
      <div className="section-title">{tx('DLC (capítulos à parte)', 'DLC (separate chapters)')}</div>
      <div className="panel panel-pad gd-dlc" style={{ display: 'grid', gap: 12, marginBottom: 12 }}>
        <div className="row wrap" style={{ gap: 10 }}>
          <span className="pill info">{tx(`${info.songCount} músicas em ${info.packs.length} pacotes`, `${info.songCount} songs in ${info.packs.length} packs`)}</span>
          <span className="pill">{tx(`${t.found} na sua biblioteca (${fmtNumber(t.percent)}%)`, `${t.found} in your library (${fmtNumber(t.percent)}%)`)}</span>
          {t.probable > 0 && <span className="pill warn">{tx(`${t.probable} prováveis`, `${t.probable} probable`)}</span>}
          {info.platforms.length > 0 && <span className="pill">{info.platforms.join(' · ')}</span>}
        </div>
        {info.note && <div className="hint">{info.note}</div>}
        <label className="checkbox">
          <input type="checkbox" className="dlc-include" checked={props.on} onChange={(e) => props.setOn(e.target.checked)} />
          <b>{tx('Incluir DLCs nesta campanha', 'Include DLC in this campaign')}</b>
          <span className="hint" style={{ marginLeft: 6 }}>
            {tx('Um capítulo por ano de lançamento, depois da carreira. Só entram as músicas que estão na sua biblioteca.', 'One chapter per release year, after the career. Only songs in your library are added.')}
          </span>
        </label>
        {props.on && (
          <>
            <div className="gd-careers">
              <label className={`option ${props.unlock === 'start' ? 'active' : ''}`}>
                <input type="radio" name="dlc-unlock" checked={props.unlock === 'start'} onChange={() => props.setUnlock('start')} />
                <div>
                  <b>{tx('Liberadas desde o início', 'Unlocked from the start')}</b>
                  <div className="hint">{tx('Como nos jogos: a DLC podia ser tocada a qualquer momento. Não muda a progressão da carreira.', 'Like in the games: DLC could be played at any time. The career progression does not change.')}</div>
                </div>
              </label>
              <label className={`option ${props.unlock === 'after-main' ? 'active' : ''}`}>
                <input type="radio" name="dlc-unlock" checked={props.unlock === 'after-main'} onChange={() => props.setUnlock('after-main')} />
                <div>
                  <b>{tx('Depois de terminar a carreira', 'After finishing the career')}</b>
                  <div className="hint">
                    {props.unlockBySongs
                      ? tx('Liberadas ao concluir todas as músicas principais.', 'Unlocked after completing every main song.')
                      : tx('Esta carreira é por estrelas: liberadas ao juntar 3 estrelas por música principal (regra adaptada).', 'This career uses stars: unlocked after earning 3 stars per main song (adapted rule).')}
                  </div>
                </div>
              </label>
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              <span className="hint">{tx(`${chosen.length} de ${dlc.packs.length} pacotes marcados · ${chosenFound}/${chosenTotal} músicas na biblioteca`, `${chosen.length} of ${dlc.packs.length} packs selected · ${chosenFound}/${chosenTotal} songs in the library`)}</span>
              <div className="spacer" />
              <button className="btn ghost" onClick={() => props.setPacks(new Set(dlc.packs.map((p) => p.id)))}>{tx('Marcar todos', 'Select all')}</button>
              <button className="btn ghost" onClick={() => props.setPacks(new Set(dlc.packs.filter((p) => p.found > 0).map((p) => p.id)))}>{tx('Só os que têm músicas', 'Only packs with songs')}</button>
              <button className="btn ghost" onClick={() => props.setPacks(new Set())}>{tx('Desmarcar todos', 'Clear all')}</button>
            </div>
          </>
        )}
      </div>
      {years.map((year) => {
        const packs = dlc.packs.filter((p) => p.year === year);
        const found = packs.reduce((n, p) => n + p.found, 0);
        const total = packs.reduce((n, p) => n + p.total, 0);
        const pct = total ? Math.round((found / total) * 100) : 0;
        return (
          <details key={year} className="panel gd-tier gd-dlc-year">
            <summary className="gd-tier-head">
              <div>
                <div className="gd-tier-name">
                  <span className="pill info">DLC</span> {year}
                </div>
                <div className="hint">{tx(`${packs.length} pacote(s)`, `${packs.length} pack(s)`)}</div>
              </div>
              <div className="row">
                <span className="hint">
                  {found}/{total}
                </span>
                <div className={`bar ${pct === 100 ? '' : pct >= 50 ? 'warn' : 'err'}`}>
                  <div style={{ width: `${pct}%` }} />
                </div>
              </div>
            </summary>
            {packs.map((p) => {
              const rows = props.onlyProblems ? p.songs.filter(props.needsAttention) : p.songs;
              return (
                <div key={p.id} className="gd-dlc-pack">
                  <div className="row" style={{ gap: 8, padding: '8px 4px' }}>
                    {props.on && <input type="checkbox" checked={props.packs.has(p.id)} onChange={(e) => props.togglePack(p.id, e.target.checked)} title={tx('Incluir este pacote', 'Include this pack')} />}
                    <b>{p.name}</b>
                    <span className="hint">{p.released}</span>
                    <div className="spacer" />
                    <span className="hint">
                      {p.found}/{p.total}
                    </span>
                  </div>
                  {rows.length > 0 && (
                    <table className="table">
                      <tbody>{rows.map((s) => props.songRow(s))}</tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </details>
        );
      })}
    </>
  );
}

function candidateLabel(c: CandidateDTO, instrument: TargetInstrument): string {
  const parts = [`${c.title} — ${c.artist}`];
  if (c.charter) parts.push(`(${c.charter})`);
  const flags: string[] = [];
  if (c.kind === 'probable') flags.push(tx('provável', 'probable'));
  if (!c.hasIdentity) flags.push(tx('sem identidade', 'no identity'));
  if (c.state === 'ambiguous') flags.push(tx('duplicada na biblioteca', 'duplicated in library'));
  if (c.pending) flags.push(tx('instalada, aguardando o YARG', 'installed, waiting for YARG'));
  if (instrument !== 'any') {
    if (c.fit === 'no') flags.push(tx('sem o instrumento', 'lacks instrument'));
    if (c.fit === 'unknown') flags.push(tx('instrumentos desconhecidos', 'instruments unknown'));
  }
  return flags.length ? `${parts.join(' ')} · ${flags.join(', ')}` : parts.join(' ');
}

function SubstituteDialog(props: { song: CheckSongDTO; library: LibraryDTO | null; onClose: () => void; onPick: (chartKey: string) => void }) {
  const [q, setQ] = useState(props.song.title);
  const results = useMemo(() => {
    const nq = normalize(q);
    const charts = props.library?.charts ?? [];
    if (!nq) return charts.slice(0, 60);
    const words = nq.split(' ');
    return charts.filter((c: LibraryChartDTO) => words.every((w) => c.search.includes(w))).slice(0, 60);
  }, [q, props.library]);
  return (
    <Modal title={tx(`Substituir "${props.song.title}"`, `Replace "${props.song.title}"`)} onClose={props.onClose} wide icon="search">
      <div className="search" style={{ marginBottom: 12 }}>
        <Icon name="search" size={16} />
        <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Buscar na biblioteca…', 'Search the library…')} />
      </div>
      <div className="hint" style={{ marginBottom: 8 }}>
        {tx(
          'A substituta entra no lugar desta música, na mesma posição, e fica registrada na descrição da música. Ela precisa estar identificada para entrar na campanha.',
          'The substitute takes this song’s place, in the same position, and is noted in the song description. It must be identified to be included.',
        )}
      </div>
      <div style={{ maxHeight: 420, overflow: 'auto' }}>
        <table className="table">
          <tbody>
            {results.map((c) => (
              <tr key={c.key}>
                <td>
                  <b>{c.name}</b>
                  <div className="hint">
                    {c.artist}
                    {c.charter ? ` · ${c.charter}` : ''}
                  </div>
                </td>
                <td style={{ width: 130 }}>
                  <span className={`pill ${c.identity ? 'ok' : 'warn'}`}>{c.identity ? tx('Identificada', 'Identified') : tx('Sem identidade', 'No identity')}</span>
                </td>
                <td style={{ width: 100, textAlign: 'right' }}>
                  <button className="btn" onClick={() => props.onPick(c.key)}>
                    {tx('Usar', 'Use')}
                  </button>
                </td>
              </tr>
            ))}
            {results.length === 0 && (
              <tr>
                <td className="hint">{tx('Nada encontrado.', 'Nothing found.')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
