/**
 * Metadados de pastas com song.ini, reproduzindo YARG.Core @ 0ddc666:
 *  - SongMetadata.FillFromIni: Source = `icon` (sem `icon`/vazio → "Unknown Source").
 *  - Charter: `charter` se a chave EXISTE (mesmo vazia); `frets` só sem `charter`.
 *  - Seção [song] sem diferenciar caixa; chaves em minúsculas; última ocorrência vence.
 *  - Valor = resto da linha após espaços e '=', sem aspas, com caracteres finais <= 32 cortados.
 *  - notes.chart [Song] completa Name/Artist/Charter só quando o ini não tem ou está vazio.
 *  - Sem chave `name` (após a fusão) a pasta não é uma música.
 *  - Valores passam por RichTextUtils.ReplaceColorNames (texto usado pelo jogo).
 */
import { decodeIniText, trimEndControl } from './text.ts';
import { replaceColorNames } from './richtext.ts';

export const DEFAULT_NAME = 'Unknown Name';
export const DEFAULT_ARTIST = 'Unknown Artist';
export const DEFAULT_CHARTER = 'Unknown Charter';
export const DEFAULT_SOURCE = 'Unknown Source';

export interface ScannedMetadata {
  name: string;
  artist: string;
  charter: string;
  source: string;
  /** song_id de CON (ShortName), quando houver. */
  songId?: string;
  /** Motivo para NÃO confiar na identidade (ex.: tags de cor reescritas pelo YARG). */
  uncertain?: string;
}

/** Lê seções de um texto ini → seção (minúscula, com colchetes) → chave (minúscula) → valor. */
export function parseIniSections(text: string): Map<string, Map<string, string>> {
  const sections = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const rawLine of text.split(/\r\n|\n|\r/)) {
    const line = rawLine.replace(/^[\s\u0000- ]+/, '');
    if (line.length === 0) continue;
    if (line.startsWith('[')) {
      const header = trimEndControl(line).toLowerCase();
      current = new Map();
      sections.set(header, current); // seção repetida: a última vence
      continue;
    }
    if (!current) continue;
    const m = /^([^\s=]+)[\s=]*(.*)$/.exec(line);
    if (!m) continue;
    current.set(m[1]!.toLowerCase(), replaceColorNames(trimEndControl(m[2]!)));
  }
  return sections;
}

/** Cabeçalho [Song] de notes.chart: chaves exatas (Name/Artist/Charter), valores sem aspas. */
export function parseChartSongHeader(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const start = text.search(/\[Song\]/);
  if (start < 0) return out;
  const body = text.slice(start);
  const open = body.indexOf('{');
  const close = body.indexOf('}');
  if (open < 0 || close < open) return out;
  for (const line of body.slice(open + 1, close).split(/\r\n|\n|\r/)) {
    const m = /^\s*([^\s=]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = trimEndControl(m[2]!);
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    out.set(m[1]!, v);
  }
  return out;
}

export function metadataFromSongIni(iniBytes: Uint8Array, chartBytes?: Uint8Array): ScannedMetadata | null {
  const sections = parseIniSections(decodeIniText(iniBytes));
  const song = new Map(sections.get('[song]') ?? []);
  if (chartBytes) {
    const header = parseChartSongHeader(decodeIniText(chartBytes));
    for (const [chartKey, iniKey] of [
      ['Name', 'name'],
      ['Artist', 'artist'],
      ['Charter', 'charter'],
    ] as const) {
      const v = header.get(chartKey);
      if (v !== undefined && (!song.has(iniKey) || song.get(iniKey) === '')) song.set(iniKey, v);
    }
  }
  if (!song.has('name')) return null;
  const pick = (key: string, fallback: string) => {
    const v = song.get(key);
    return v !== undefined && v.length > 0 ? v : fallback;
  };
  let charter = DEFAULT_CHARTER;
  if (song.has('charter')) charter = pick('charter', DEFAULT_CHARTER);
  else if (song.has('frets')) charter = pick('frets', DEFAULT_CHARTER);
  const meta: ScannedMetadata = {
    name: pick('name', DEFAULT_NAME),
    artist: pick('artist', DEFAULT_ARTIST),
    charter,
    source: pick('icon', DEFAULT_SOURCE),
  };
  return meta;
}
