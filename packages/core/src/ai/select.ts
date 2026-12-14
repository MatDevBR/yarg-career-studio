/**
 * Seleção determinística das charts de um artista na biblioteca do usuário.
 * A biblioteca importada é a fonte de verdade: a IA só recebe estas charts, por referência curta.
 */
import type { LibraryEntry, LibrarySnapshot } from '../library/songsJson.ts';
import { normalizeForSearch } from '../library/normalize.ts';
import { decodeChartsAvailable, hasDifficulty } from '../library/charts.ts';
import { resolveChart, type ChartMapping, type ChartResolution, type ConfirmedReference, type ResolutionState } from '../resolver/resolver.ts';
import type { SongIdentity } from '../career/ops.ts';

export interface ArtistSummary {
  artist: string;
  key: string;
  charts: number;
  /** Charts em que o artista aparece em colaboração ("X & Y", "feat."). */
  collabs: number;
}

export interface ArtistChart {
  /** Referência curta enviada à IA (s1, s2…). Estável para a mesma biblioteca e artista. */
  ref: string;
  chartKey: string;
  title: string;
  artist: string;
  album: string | null;
  year: string | null;
  genre: string | null;
  lengthSec: number | null;
  charter: string | null;
  playlist: string | null;
  state: ResolutionState;
  identity: SongIdentity | null;
  reasons: string[];
  isCollab: boolean;
  /** Bateria em Expert (Pro ou 4 lanes). */
  drumsExpert: 'yes' | 'no' | 'unknown';
  instruments: number;
  /** Se for outra versão do mesmo título, a ref da versão escolhida. */
  duplicateOf: string | null;
  /** Selecionada por padrão: resolvida, não duplicada. */
  selected: boolean;
}

const words = (s: string) => ` ${s} `;

function artistMatch(entryArtist: string, key: string): 'exact' | 'collab' | null {
  const a = normalizeForSearch(entryArtist);
  if (!a || !key) return null;
  if (a === key) return 'exact';
  return words(a).includes(words(key)) ? 'collab' : null;
}

/** Artistas da biblioteca, por quantidade de charts. */
export function listArtists(library: LibrarySnapshot): ArtistSummary[] {
  const map = new Map<string, ArtistSummary>();
  for (const e of library.entries) {
    const key = normalizeForSearch(e.artist);
    if (!key) continue;
    const cur = map.get(key) ?? { artist: e.artist, key, charts: 0, collabs: 0 };
    cur.charts++;
    map.set(key, cur);
  }
  // Colaborações contam para o artista principal quando ele existe sozinho na biblioteca.
  for (const e of library.entries) {
    const a = normalizeForSearch(e.artist);
    for (const s of map.values()) if (a !== s.key && words(a).includes(words(s.key))) s.collabs++;
  }
  return [...map.values()].sort((x, y) => y.charts - x.charts || x.artist.localeCompare(y.artist));
}

/** Preferência entre estados de resolução (maior = melhor). Reusada pelo Game Careers. */
export const RESOLUTION_STATE_RANK: Record<ResolutionState, number> = { resolved: 3, 'manual-unverified': 2, ambiguous: 1, unresolved: 0 };

function score(c: ArtistChart): number[] {
  return [RESOLUTION_STATE_RANK[c.state], c.drumsExpert === 'yes' ? 1 : 0, c.instruments];
}

function better(a: ArtistChart, b: ArtistChart): boolean {
  const sa = score(a);
  const sb = score(b);
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i]! > sb[i]!;
  return false;
}

/**
 * Charts do artista com identidade resolvida pelo resolver atual (nunca pela IA).
 * Versões repetidas do mesmo título ficam agrupadas; a melhor é escolhida de forma determinística
 * (resolvida > bateria Expert > mais instrumentos > ordem da biblioteca). O usuário pode trocar.
 */
export function selectArtistCharts(
  library: LibrarySnapshot,
  artist: string,
  refs: readonly ConfirmedReference[],
  mappings: readonly ChartMapping[] = [],
  options: { includeCollabs?: boolean } = {},
): ArtistChart[] {
  const key = normalizeForSearch(artist);
  const includeCollabs = options.includeCollabs ?? true;
  const matched: { entry: LibraryEntry; collab: boolean }[] = [];
  for (const entry of library.entries) {
    const m = artistMatch(entry.artist, key);
    if (m === 'exact' || (m === 'collab' && includeCollabs)) matched.push({ entry, collab: m === 'collab' });
  }
  const charts: ArtistChart[] = matched.map(({ entry, collab }, i) => {
    const res: ChartResolution = resolveChart(entry, refs, mappings);
    const drums = [hasDifficulty(entry.chartsAvailable, 'ProDrums', 'Expert'), hasDifficulty(entry.chartsAvailable, 'FourLaneDrums', 'Expert')];
    return {
      ref: `s${i + 1}`,
      chartKey: entry.key,
      title: entry.name,
      artist: entry.artist,
      album: entry.album,
      year: entry.year,
      genre: entry.genre,
      lengthSec: entry.songLengthMs !== null ? Math.round(entry.songLengthMs / 1000) : null,
      charter: entry.charter,
      playlist: entry.playlist,
      state: res.state,
      identity: res.identity,
      reasons: res.reasons,
      isCollab: collab,
      drumsExpert: drums.includes('yes') ? 'yes' : drums.every((d) => d === 'unknown') ? 'unknown' : 'no',
      instruments: decodeChartsAvailable(entry.chartsAvailable)?.length ?? 0,
      duplicateOf: null,
      selected: false,
    };
  });
  const groups = new Map<string, ArtistChart[]>();
  for (const c of charts) {
    const k = normalizeForSearch(c.title);
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  for (const group of groups.values()) {
    let best = group[0]!;
    for (const c of group.slice(1)) if (better(c, best)) best = c;
    for (const c of group) if (c !== best) c.duplicateOf = best.ref;
  }
  for (const c of charts) c.selected = c.duplicateOf === null && (c.state === 'resolved' || c.state === 'manual-unverified');
  return charts;
}

/** Só o que é enviado à IA por música (sem charter, caminhos ou Source). */
export function chartForPrompt(c: ArtistChart): Record<string, string | number> {
  const o: Record<string, string | number> = { ref: c.ref, title: c.title };
  if (c.isCollab) o['artist'] = c.artist;
  if (c.album) o['album'] = c.album;
  if (c.year) o['year'] = c.year;
  if (c.genre) o['genre'] = c.genre;
  if (c.lengthSec !== null) o['lengthSec'] = c.lengthSec;
  return o;
}
