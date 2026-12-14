/**
 * Importação da exportação "Export Songs" (JSON) do YARG.
 *
 * Campos observados: Name, Artist, Album, Playlist, Genre, Charter, Year, songlength (ms),
 * chartsAvailable (bitmask), conID (opcional). NÃO há Source, ShortName nem caminho.
 *  - Playlist é agrupamento, não Source.
 *  - conID = RBCONEntry.SubName, não é ShortName (song_id).
 * Campos desconhecidos são preservados em `raw` e listados em `unknownKeys`.
 */
import { createHash } from 'node:crypto';
import { decodeUtf8, isJsonObject, parseJson, type JsonObject } from '../json/jsonText.ts';
import { casefoldKey, normalizeForSearch } from './normalize.ts';
import { tx } from '../i18n.ts';
import type { ProvisionalInfo } from '../sources/pending.ts';

export const KNOWN_EXPORT_KEYS = ['Name', 'Artist', 'Album', 'Playlist', 'Genre', 'Charter', 'Year', 'songlength', 'chartsAvailable', 'conID'] as const;

export interface LibraryEntry {
  /** Chave interna estável do chart (hash dos metadados), independente da posição no arquivo. */
  key: string;
  index: number;
  name: string;
  artist: string;
  album: string | null;
  playlist: string | null;
  genre: string | null;
  charter: string | null;
  year: string | null;
  songLengthMs: number | null;
  chartsAvailable: bigint | null;
  conId: string | null;
  unknownKeys: string[];
  raw: JsonObject;
  search: { name: string; artist: string; album: string; charter: string };
  /** Só em charts instaladas pelo app que o songs.json ainda não tem (ver sources/pending.ts). */
  provisional?: ProvisionalInfo;
}

export interface LibraryIssue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  index?: number;
}

export interface LibraryStats {
  entries: number;
  distinctArtistTitle: number;
  distinctArtists: number;
  withConId: number;
  missing: Record<string, number>;
  /** Grupos com o mesmo artista+título (casefold) e mais de um chart. */
  duplicateGroups: { artist: string; title: string; entries: number[] }[];
}

export interface LibrarySnapshot {
  sha256: string;
  entries: LibraryEntry[];
  stats: LibraryStats;
  issues: LibraryIssue[];
}

function optStr(obj: JsonObject, key: string): string | null {
  const v = obj[key];
  return typeof v === 'string' ? v : null;
}

export function chartKey(raw: JsonObject): string {
  const parts = KNOWN_EXPORT_KEYS.map((k) => {
    const v = raw[k];
    return typeof v === 'bigint' ? v.toString() : JSON.stringify(v ?? null);
  });
  return createHash('sha256').update(parts.join('\u0001'), 'utf8').digest('hex').slice(0, 24);
}

export function importSongsJson(bytes: Uint8Array): LibrarySnapshot {
  const { text } = decodeUtf8(bytes);
  const parsed = parseJson(text, { bigintKeys: new Set(['chartsAvailable']), rejectUnsafeIntegers: true });
  if (!Array.isArray(parsed)) throw new Error(tx('songs.json deve ser uma lista (array) de músicas.', 'songs.json must be a list (array) of songs.'));
  const issues: LibraryIssue[] = [];
  const entries: LibraryEntry[] = [];
  const keyCount = new Map<string, number>();

  parsed.forEach((item, index) => {
    if (!isJsonObject(item)) {
      issues.push({ severity: 'error', code: 'library.not-object', message: tx(`Entrada ${index} não é um objeto; ignorada.`, `Entry ${index} is not an object; skipped.`), index });
      return;
    }
    const name = optStr(item, 'Name');
    const artist = optStr(item, 'Artist');
    if (name === null || artist === null) {
      issues.push({ severity: 'warning', code: 'library.missing-name', message: tx(`Entrada ${index} sem Name/Artist.`, `Entry ${index} has no Name/Artist.`), index });
    }
    const len = item['songlength'];
    const charts = item['chartsAvailable'];
    const unknownKeys = Object.keys(item).filter((k) => !(KNOWN_EXPORT_KEYS as readonly string[]).includes(k));
    let key = chartKey(item);
    const n = keyCount.get(key) ?? 0;
    keyCount.set(key, n + 1);
    if (n > 0) key = `${key}~${n}`; // entradas idênticas continuam distinguíveis
    entries.push({
      key,
      index,
      name: name ?? '',
      artist: artist ?? '',
      album: optStr(item, 'Album'),
      playlist: optStr(item, 'Playlist'),
      genre: optStr(item, 'Genre'),
      charter: optStr(item, 'Charter'),
      year: optStr(item, 'Year'),
      songLengthMs: typeof len === 'number' ? len : null,
      chartsAvailable: typeof charts === 'bigint' ? charts : null,
      conId: optStr(item, 'conID'),
      unknownKeys,
      raw: item,
      search: {
        name: normalizeForSearch(name),
        artist: normalizeForSearch(artist),
        album: normalizeForSearch(optStr(item, 'Album')),
        charter: normalizeForSearch(optStr(item, 'Charter')),
      },
    });
  });

  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    entries,
    stats: computeStats(entries),
    issues,
  };
}

export function computeStats(entries: LibraryEntry[]): LibraryStats {
  const pairs = new Map<string, number[]>();
  const artists = new Set<string>();
  const missing: Record<string, number> = {};
  for (const e of entries) {
    const k = `${casefoldKey(e.artist)}\u0000${casefoldKey(e.name)}`;
    const list = pairs.get(k) ?? [];
    list.push(e.index);
    pairs.set(k, list);
    artists.add(casefoldKey(e.artist));
    for (const f of KNOWN_EXPORT_KEYS) {
      const v = e.raw[f];
      if (v === undefined || v === null || v === '') missing[f] = (missing[f] ?? 0) + 1;
    }
  }
  const duplicateGroups = [...pairs.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([k, list]) => {
      const first = entries.find((e) => e.index === list[0])!;
      void k;
      return { artist: first.artist, title: first.name, entries: list };
    });
  return {
    entries: entries.length,
    distinctArtistTitle: pairs.size,
    distinctArtists: artists.size,
    withConId: entries.filter((e) => e.conId !== null).length,
    missing,
    duplicateGroups,
  };
}

export interface CandidateQuery {
  title: string;
  artist?: string;
  charter?: string;
}

export interface Candidate {
  entry: LibraryEntry;
  /** Apenas para ordenação/sugestão — nunca para seleção automática. */
  score: number;
  exactTitle: boolean;
  exactArtist: boolean;
  exactCharter: boolean;
}

/** Busca candidatos por título/artista/charter normalizados. Ordenado por relevância. */
export function findCandidates(library: LibrarySnapshot, query: CandidateQuery): Candidate[] {
  const qt = normalizeForSearch(query.title);
  const qa = normalizeForSearch(query.artist);
  const qc = normalizeForSearch(query.charter);
  const out: Candidate[] = [];
  for (const entry of library.entries) {
    const titleEq = entry.search.name === qt;
    const titleIn = !titleEq && qt.length > 2 && (entry.search.name.includes(qt) || qt.includes(entry.search.name));
    if (!titleEq && !titleIn) continue;
    if (qa && entry.search.artist !== qa && !entry.search.artist.includes(qa)) continue;
    const score = (titleEq ? 60 : 30) + (qa && entry.search.artist === qa ? 25 : 0) + (qc && entry.search.charter === qc ? 15 : 0);
    out.push({
      entry,
      score,
      exactTitle: entry.name === query.title,
      exactArtist: query.artist !== undefined && entry.artist === query.artist,
      exactCharter: query.charter !== undefined && entry.charter === query.charter,
    });
  }
  return out.sort((a, b) => b.score - a.score || a.entry.index - b.entry.index);
}
