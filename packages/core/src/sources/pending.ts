/**
 * Charts instaladas pelo Career Studio que o YARG (e o songs.json) ainda não viram.
 *
 * O YARG só enxerga uma chart nova depois de atualizar as músicas, e o songs.json só muda com um novo
 * "Export Songs". Até lá, cada instalação vira uma ENTRADA PROVISÓRIA da biblioteca:
 *  - textos sem rich text, como o songs.json traz;
 *  - identidade (SongTuple) lida do próprio .sng pelas mesmas regras do scanner (`metadataFromSng` +
 *    `scanToReferences`), com proveniência "local-scan";
 *  - some sozinha quando o songs.json passa a ter a mesma chart (Artist/Title/Charter).
 */
import { stripRichTextTags } from '../scan/richtext.ts';
import { scanToReferences } from '../scan/index.ts';
import { normalizeForSearch } from '../library/normalize.ts';
import type { LibraryEntry, LibrarySnapshot } from '../library/songsJson.ts';
import type { ConfirmedReference } from '../resolver/resolver.ts';
import type { TargetInstrument } from '../catalog/template.ts';
import type { InstrumentFit } from '../catalog/match.ts';
import { instrumentSupport } from './rank.ts';
import type { DrumKind, RemoteChart, SourceDifficulty, SourceInstrument } from './types.ts';

/** O que o manifesto de instalações guarda e importa aqui. */
export interface InstalledChart {
  id: string;
  provider: RemoteChart['provider'];
  chartId: number;
  md5: string;
  path: string;
  /** Lido do .sng (rich text preservado). */
  song: { name: string; artist: string; charter: string; source: string };
  tracks?: Partial<Record<SourceInstrument, SourceDifficulty[]>>;
  drumType?: DrumKind | null;
  hasVocals?: boolean | null;
  album?: string | null;
  year?: number | null;
}

export interface ProvisionalInfo {
  installId: string;
  path: string;
  tracks: Partial<Record<SourceInstrument, SourceDifficulty[]>>;
  drumType: DrumKind | null;
  hasVocals: boolean | null;
}

const PROVISIONAL_PREFIX = 'install:';

export const isProvisionalKey = (key: string) => key.startsWith(PROVISIONAL_PREFIX);

const exportText = (s: string) => stripRichTextTags(s);
const tupleOf = (artist: string, name: string, charter: string | null) => `${artist}\u0000${name}\u0000${charter ?? ''}`;

/** Referências de identidade das charts instaladas (equivalentes a um scan desses arquivos). */
export function installReferences(installs: readonly InstalledChart[]): ConfirmedReference[] {
  return scanToReferences(installs.map((i) => ({ ...i.song, format: 'sng' as const, path: i.path })));
}

/** Entradas provisórias para as instalações que o songs.json ainda não tem. */
export function provisionalEntries(installs: readonly InstalledChart[], library: LibrarySnapshot | null): LibraryEntry[] {
  const known = new Set((library?.entries ?? []).map((e) => tupleOf(e.artist, e.name, e.charter)));
  const seen = new Set<string>();
  const out: LibraryEntry[] = [];
  const base = library?.entries.length ?? 0;
  for (const i of installs) {
    const name = exportText(i.song.name);
    const artist = exportText(i.song.artist);
    const charter = exportText(i.song.charter);
    const t = tupleOf(artist, name, charter);
    if (known.has(t) || seen.has(t)) continue;
    seen.add(t);
    out.push({
      key: `${PROVISIONAL_PREFIX}${i.id}`,
      index: base + out.length,
      name,
      artist,
      album: i.album ?? null,
      playlist: null,
      genre: null,
      charter,
      year: i.year != null ? String(i.year) : null,
      songLengthMs: null,
      chartsAvailable: null,
      conId: null,
      unknownKeys: [],
      raw: {},
      search: { name: normalizeForSearch(name), artist: normalizeForSearch(artist), album: normalizeForSearch(i.album ?? ''), charter: normalizeForSearch(charter) },
      provisional: { installId: i.id, path: i.path, tracks: i.tracks ?? {}, drumType: i.drumType ?? null, hasVocals: i.hasVocals ?? null },
    });
  }
  return out;
}

/** Biblioteca + entradas provisórias (as estatísticas continuam as do songs.json). */
export function withProvisional(library: LibrarySnapshot, installs: readonly InstalledChart[]): LibrarySnapshot {
  const extra = provisionalEntries(installs, library);
  return extra.length ? { ...library, entries: [...library.entries, ...extra] } : library;
}

/** A música só é encontrada em charts instaladas pelo app que o songs.json ainda não tem. */
export function isPendingResolution(r: { libraryMatches: readonly LibraryEntry[] }): boolean {
  return r.libraryMatches.length > 0 && r.libraryMatches.every((e) => e.provisional);
}

/** Compatibilidade com o instrumento pelos dados que o provedor informou na instalação. */
export function provisionalFit(p: ProvisionalInfo, target: TargetInstrument): InstrumentFit {
  const pseudo = { tracks: p.tracks, drumType: p.drumType, hasVocals: p.hasVocals } as unknown as RemoteChart;
  return instrumentSupport(pseudo, target).support;
}
