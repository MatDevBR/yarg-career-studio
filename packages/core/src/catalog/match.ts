/**
 * Identificação das músicas de um template na biblioteca do usuário.
 *
 *  - exata: título e artista iguais depois da normalização de busca (caixa, acentos, pontuação,
 *    "&" = "and"), ou iguais a um nome alternativo do template. É pré-selecionada.
 *  - provável: só bate depois de remover parênteses, sufixos de versão ("Live", "Remastered"…),
 *    "feat." e "The" inicial, ou quando um artista contém o outro. Sem exata, a melhor provável vem
 *    pré-selecionada (pedido do usuário, 12/12/2026), e a interface e o preview avisam para conferir.
 *  - ausente: nenhuma das duas.
 *
 * A identidade (SongTuple/ShortName…) de cada chart vem do resolver existente, nunca do template.
 */
import type { LibraryEntry, LibrarySnapshot } from '../library/songsJson.ts';
import { normalizeForSearch } from '../library/normalize.ts';
import { decodeChartsAvailable, type ExportInstrument } from '../library/charts.ts';
import { resolveChart, type ChartMapping, type ConfirmedReference, type ResolutionState } from '../resolver/resolver.ts';
import { RESOLUTION_STATE_RANK } from '../ai/select.ts';
import type { SongIdentity } from '../career/ops.ts';
import type { TargetInstrument, TemplateCareer, TemplateSong } from './template.ts';
import { tx } from '../i18n.ts';
import { provisionalFit } from '../sources/pending.ts';

export type InstrumentFit = 'yes' | 'no' | 'unknown';

/** Trilhas do "Export Songs" que contam para cada instrumento-alvo. */
export const TARGET_TRACKS: Record<Exclude<TargetInstrument, 'any'>, readonly ExportInstrument[]> = {
  guitar: ['FiveFretGuitar'],
  bass: ['FiveFretBass'],
  rhythm: ['FiveFretRhythm'],
  drums: ['FourLaneDrums', 'ProDrums'],
  'pro-drums': ['ProDrums'],
  'five-lane-drums': ['FiveLaneDrums'],
  keys: ['Keys'],
  'pro-keys': ['ProKeys'],
  vocals: ['Vocals'],
  harmonies: ['Harmony'],
};

/** A chart tem a trilha do instrumento? 'unknown' quando o songs.json não informa. */
export function instrumentFit(chartsAvailable: bigint | null, target: TargetInstrument): InstrumentFit {
  const tracks = decodeChartsAvailable(chartsAvailable);
  if (tracks === null) return 'unknown';
  if (target === 'any') return tracks.length > 0 ? 'yes' : 'no';
  const wanted = TARGET_TRACKS[target];
  return tracks.some((t) => wanted.includes(t.instrument)) ? 'yes' : 'no';
}

/** Normalização mais solta, só para achar correspondências PROVÁVEIS. */
export function looseKey(value: string): string {
  const x = value
    .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(/\s[-–—]\s.*\b(remaster(ed)?|live|version|mix|edit|mono|stereo|demo|acoustic|re-?recorded)\b.*$/i, ' ')
    .replace(/\b(feat|ft|featuring)\b\.?\s.*$/i, ' ');
  return normalizeForSearch(x.replace(/['’‘`´]/g, '')).replace(/^the /, '').replace(/ /g, '');
}

export interface SongCandidate {
  chartKey: string;
  title: string;
  artist: string;
  charter: string | null;
  kind: 'exact' | 'probable';
  reasons: string[];
  state: ResolutionState;
  identity: SongIdentity | null;
  fit: InstrumentFit;
  instruments: number;
  /** Instalada pelo app e ainda fora do songs.json: o YARG só a vê depois de atualizar as músicas. */
  pending?: boolean;
}

export type SongMatchStatus = 'found' | 'probable' | 'missing';

export interface SongMatch {
  songId: string;
  status: SongMatchStatus;
  /** Exatas primeiro (a melhor no topo), depois as prováveis. */
  candidates: SongCandidate[];
  /** Chart pré-selecionada: a melhor exata ou, sem exata, a melhor provável. */
  preselected: string | null;
}

interface Indexed {
  entry: LibraryEntry;
  title: string;
  artist: string;
  looseTitle: string;
  looseArtist: string;
}

/** Índice da biblioteca para várias buscas seguidas (um template inteiro). */
export class LibraryMatcher {
  private readonly items: Indexed[];
  private readonly byTitle = new Map<string, Indexed[]>();
  private readonly byLooseTitle = new Map<string, Indexed[]>();
  /** Quantas charts têm Artist/Title/Charter idênticos (o SongTuple não distingue; o YARG usaria a primeira). */
  private readonly tupleCount = new Map<string, number>();

  constructor(
    library: LibrarySnapshot,
    private readonly refs: readonly ConfirmedReference[],
    private readonly mappings: readonly ChartMapping[] = [],
  ) {
    this.items = library.entries.map((entry) => ({
      entry,
      title: titleKey(entry.name),
      artist: artistKey(entry.artist),
      looseTitle: looseKey(entry.name),
      looseArtist: looseKey(entry.artist),
    }));
    for (const it of this.items) {
      push(this.byTitle, it.title, it);
      push(this.byLooseTitle, it.looseTitle, it);
      const k = tupleKey(it.entry);
      this.tupleCount.set(k, (this.tupleCount.get(k) ?? 0) + 1);
    }
  }

  entry(chartKey: string): LibraryEntry | null {
    return this.items.find((i) => i.entry.key === chartKey)?.entry ?? null;
  }

  candidate(entry: LibraryEntry, kind: SongCandidate['kind'], reasons: string[], instrument: TargetInstrument): SongCandidate {
    const r = resolveChart(entry, this.refs, this.mappings);
    const dupes = r.identity?.Identifier === 'SongTuple' ? (this.tupleCount.get(tupleKey(entry)) ?? 1) : 1;
    if (dupes > 1) {
      reasons = [
        ...reasons,
        tx(`${dupes} charts com Artist/Title/Charter idênticos; o YARG usaria o primeiro encontrado.`, `${dupes} charts with identical Artist/Title/Charter; YARG would use the first one found.`),
      ];
    }
    const prov = entry.provisional;
    if (prov) {
      reasons = [
        ...reasons,
        tx('Instalada pelo Career Studio: atualize as músicas no YARG e exporte o songs.json de novo para confirmar.', 'Installed by Career Studio: refresh the songs in YARG and export songs.json again to confirm.'),
      ];
    }
    return {
      chartKey: entry.key,
      title: entry.name,
      artist: entry.artist,
      charter: entry.charter,
      kind,
      reasons,
      state: dupes > 1 ? 'ambiguous' : r.state,
      identity: r.identity,
      fit: prov ? provisionalFit(prov, instrument) : instrumentFit(entry.chartsAvailable, instrument),
      instruments: prov ? Object.values(prov.tracks).filter((d) => (d?.length ?? 0) > 0).length : (decodeChartsAvailable(entry.chartsAvailable)?.length ?? 0),
      ...(prov ? { pending: true } : {}),
    };
  }

  match(song: TemplateSong, instrument: TargetInstrument): SongMatch {
    const titles = [song.title, ...song.aliases.titles];
    const artists = [song.artist, ...song.aliases.artists];
    const nTitles = new Set(titles.map(titleKey));
    // Artista: "The" inicial não diferencia ("The Killers" = "Killers"); o título continua estrito.
    const nArtists = new Set(artists.map(artistKey));
    const lTitles = new Set(titles.map(looseKey));
    const lArtists = new Set(artists.map(looseKey));

    const exact = new Map<string, SongCandidate>();
    const probable = new Map<string, SongCandidate>();
    for (const t of nTitles) {
      for (const it of this.byTitle.get(t) ?? []) {
        if (nArtists.has(it.artist)) exact.set(it.entry.key, this.candidate(it.entry, 'exact', [], instrument));
      }
    }
    for (const t of lTitles) {
      for (const it of this.byLooseTitle.get(t) ?? []) {
        if (exact.has(it.entry.key) || probable.has(it.entry.key)) continue;
        const reasons: string[] = [];
        if (!nTitles.has(it.title)) reasons.push(tx(`título diferente: "${it.entry.name}"`, `different title: "${it.entry.name}"`));
        if (lArtists.has(it.looseArtist)) {
          if (!nArtists.has(it.artist)) reasons.push(tx(`artista escrito diferente: "${it.entry.artist}"`, `artist written differently: "${it.entry.artist}"`));
        } else if ([...lArtists].some((a) => a.length >= 3 && (it.looseArtist.includes(a) || a.includes(it.looseArtist)) && it.looseArtist.length >= 3)) {
          reasons.push(tx(`artista parecido: "${it.entry.artist}"`, `similar artist: "${it.entry.artist}"`));
        } else if (song.originalArtist && looseKey(song.originalArtist) === it.looseArtist) {
          reasons.push(tx(`artista original (${it.entry.artist}); o jogo usa outra gravação`, `original artist (${it.entry.artist}); the game uses another recording`));
        } else continue;
        probable.set(it.entry.key, this.candidate(it.entry, 'probable', reasons, instrument));
      }
    }
    const ranked = [...exact.values()].sort(compareCandidates);
    const prob = [...probable.values()].sort(compareCandidates);
    return {
      songId: song.id,
      status: ranked.length > 0 ? 'found' : prob.length > 0 ? 'probable' : 'missing',
      candidates: [...ranked, ...prob],
      // Exata primeiro; sem exata, a melhor provável (a interface mostra que foi escolha automática).
      preselected: ranked[0]?.chartKey ?? prob[0]?.chartKey ?? null,
    };
  }

  /**
   * Toda a carreira de uma vez. A escolha automática de uma provável nunca usa a chart que é a
   * correspondência EXATA de outra música (ex.: duas "Walk This Way" de artistas diferentes) nem
   * uma chart já escolhida para outra música: a opção continua na lista, só não vem marcada.
   */
  matchCareer(career: TemplateCareer, instrument: TargetInstrument): Map<string, SongMatch> {
    const out = new Map<string, SongMatch>();
    for (const tier of career.tiers) for (const s of tier.songs) out.set(s.id, this.match(s, instrument));
    const exactKeys = new Set<string>();
    const taken = new Set<string>();
    for (const m of out.values()) {
      for (const c of m.candidates) if (c.kind === 'exact') exactKeys.add(c.chartKey);
      if (m.status === 'found' && m.preselected) taken.add(m.preselected);
    }
    for (const m of out.values()) {
      if (m.status !== 'probable') continue;
      const pick = m.candidates.find((c) => c.kind === 'probable' && !exactKeys.has(c.chartKey) && !taken.has(c.chartKey));
      m.preselected = pick?.chartKey ?? null;
      if (pick) taken.add(pick.chartKey);
    }
    return out;
  }
}

/** Apóstrofos somem ("School's" = "Schools"); o resto segue a normalização de busca. */
export function titleKey(t: string): string {
  return normalizeForSearch(t.replace(/['’‘`´]/g, ''));
}

export function artistKey(a: string): string {
  return titleKey(a).replace(/^the /, '');
}

const tupleKey = (e: LibraryEntry) => `${e.artist}\u0000${e.name}\u0000${e.charter}`;

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const cur = m.get(k);
  if (cur) cur.push(v);
  else m.set(k, [v]);
}

const FIT_RANK: Record<InstrumentFit, number> = { yes: 2, unknown: 1, no: 0 };

/** Melhor versão primeiro: identidade resolvida > instrumento compatível > mais instrumentos. */
export function compareCandidates(a: SongCandidate, b: SongCandidate): number {
  return (
    RESOLUTION_STATE_RANK[b.state] - RESOLUTION_STATE_RANK[a.state] ||
    // O que o YARG já confirmou (songs.json) vem antes do que acabou de ser instalado.
    (a.pending ? 1 : 0) - (b.pending ? 1 : 0) ||
    FIT_RANK[b.fit] - FIT_RANK[a.fit] ||
    b.instruments - a.instruments
  );
}
