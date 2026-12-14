/**
 * Dicas de charts para campanhas compartilhadas ("<campanha>.chart-sources.json").
 *
 * Arquivo OPCIONAL gravado ao lado do .preset: para cada música, qual chart do Chorus Encore o autor
 * usou (chartId, md5, chartHash), mais título/artista/charter para leitura humana. Quem recebe a
 * campanha procura primeiro a MESMA chart pela busca avançada por hash (documentação oficial:
 * `hash` = "One or more chart MD5 hashes, separated by commas or spaces"; `chartHash` = "One or
 * more chart or track hashes (44 characters, case-sensitive)") e, se ela não existir mais, cai na
 * busca normal com revisão.
 *
 * - Fica FORA do .preset: o YARG nunca lê este arquivo, e o .preset continua idêntico ao de sempre.
 * - Sem caminhos, nomes de usuário, chaves ou arquivos: só identificadores públicos do Encore.
 * - Só entram charts cuja origem é conhecida com certeza: as instaladas pelo próprio app (o md5 do
 *   Encore NÃO é o MD5 do arquivo .sng, então não dá para deduzir a dica de charts quaisquer) e as
 *   dicas recebidas numa importação, enquanto a música continuar com a mesma identidade.
 */
import { tx } from '../i18n.ts';
import { stripRichTextTags } from '../scan/richtext.ts';
import type { SongTupleValue } from '../preset/ids.ts';
import type { JsonObject } from '../json/jsonText.ts';
import { allSongs } from '../preset/doc.ts';
import { identityOf } from '../career/ops.ts';
import type { ChartProviderId, RemoteChart } from './types.ts';

export const CHART_HINTS_FORMAT = 'ycs-chart-sources';
export const CHART_HINTS_VERSION = 1;
/** Sufixo do arquivo ao lado do .preset: "Minha campanha.preset" → "Minha campanha.chart-sources.json". */
export const CHART_HINTS_SUFFIX = '.chart-sources.json';
export const CHART_HINTS_MAX_BYTES = 1_000_000;
export const CHART_HINTS_MAX_SONGS = 2000;

export interface ChartHint {
  /** Id da música no preset (o .preset leva os mesmos Ids). */
  entryId: string;
  provider: ChartProviderId;
  /** Referência estável no Encore (o md5 muda quando o charter atualiza a chart). */
  chartId: number;
  md5: string | null;
  chartHash: string | null;
  title: string;
  artist: string;
  charter: string | null;
}

export interface ChartHintsFile {
  format: typeof CHART_HINTS_FORMAT;
  version: typeof CHART_HINTS_VERSION;
  /** Id da campanha a que as dicas pertencem (conferido na importação). */
  presetId: string | null;
  songs: ChartHint[];
}

/** Dica recebida numa importação, presa à identidade que a música tinha naquele momento. */
export interface StoredChartHint {
  hint: ChartHint;
  tupleKey: string;
}

/** O que o histórico de instalações sabe de cada chart instalada pelo app. */
export interface HintSource {
  provider: ChartProviderId;
  chartId: number;
  md5: string;
  chartHash?: string | null;
  installedAt?: string;
  /** Lido do .sng (como o YARG vê). */
  song: { name: string; artist: string; charter: string; source: string };
  /** Como o Encore descreveu a chart. */
  remote: { title: string; artist: string; charter: string | null };
}

export interface HintSong {
  entryId: string;
  tuple: SongTupleValue | null;
}

export class ChartHintsError extends Error {}

const MD5_RE = /^[a-f0-9]{32}$/;
const CHART_HASH_RE = /^[A-Za-z0-9+/_=-]{44}$/;
const MAX_TEXT = 300;

export const songTupleKey = (t: SongTupleValue): string => [t.Artist, t.Title, t.Source, t.Charter].join('\u0000');
const looseKey = (artist: string, title: string, charter: string, source: string) =>
  [stripRichTextTags(artist), stripRichTextTags(title), stripRichTextTags(charter), source].join('\u0000');

/** Monta o arquivo de dicas. Instalações feitas pelo app têm prioridade sobre dicas importadas. */
export function buildChartHints(
  presetId: string | null,
  songs: readonly HintSong[],
  installs: readonly HintSource[],
  stored: readonly StoredChartHint[] = [],
): ChartHintsFile {
  const exact = new Map<string, HintSource>();
  const loose = new Map<string, HintSource>();
  const byDate = [...installs].sort((a, b) => (a.installedAt ?? '').localeCompare(b.installedAt ?? ''));
  for (const i of byDate) {
    // a mais recente vence (Map.set sobrescreve)
    exact.set(songTupleKey({ Artist: i.song.artist, Title: i.song.name, Source: i.song.source, Charter: i.song.charter }), i);
    loose.set(looseKey(i.song.artist, i.song.name, i.song.charter, i.song.source), i);
  }
  const storedBy = new Map(stored.map((s) => [s.hint.entryId, s]));
  const out: ChartHint[] = [];
  for (const s of songs) {
    if (!s.tuple) continue;
    const key = songTupleKey(s.tuple);
    const inst = exact.get(key) ?? loose.get(looseKey(s.tuple.Artist, s.tuple.Title, s.tuple.Charter, s.tuple.Source));
    if (inst) {
      out.push({
        entryId: s.entryId,
        provider: inst.provider,
        chartId: inst.chartId,
        md5: MD5_RE.test(inst.md5) ? inst.md5 : null,
        chartHash: inst.chartHash && CHART_HASH_RE.test(inst.chartHash) ? inst.chartHash : null,
        title: inst.remote.title,
        artist: inst.remote.artist,
        charter: inst.remote.charter,
      });
      continue;
    }
    const prev = storedBy.get(s.entryId);
    if (prev && prev.tupleKey === key) out.push({ ...prev.hint });
    if (out.length >= CHART_HINTS_MAX_SONGS) break;
  }
  return { format: CHART_HINTS_FORMAT, version: CHART_HINTS_VERSION, presetId, songs: out };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = MAX_TEXT): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return t && t.length <= max ? t : null;
};

export interface ParsedChartHints {
  file: ChartHintsFile;
  /** Itens descartados por estarem incompletos, inválidos ou de provedor desconhecido. */
  skipped: number;
}

/** Lê e valida um arquivo de dicas. Lança `ChartHintsError` se não for o formato; itens ruins são pulados. */
export function parseChartHints(textIn: string): ParsedChartHints {
  if (textIn.length > CHART_HINTS_MAX_BYTES) throw new ChartHintsError(tx('O arquivo de dicas é grande demais.', 'The chart hints file is too large.'));
  let j: unknown;
  try {
    j = JSON.parse(textIn.replace(/^﻿/, ''));
  } catch {
    throw new ChartHintsError(tx('O arquivo de dicas não é um JSON válido.', 'The chart hints file is not valid JSON.'));
  }
  if (!isObj(j) || j['format'] !== CHART_HINTS_FORMAT) throw new ChartHintsError(tx('Este arquivo não é um arquivo de dicas de charts do Career Studio.', 'This is not a Career Studio chart hints file.'));
  const version = j['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new ChartHintsError(tx('Versão do arquivo de dicas inválida.', 'Invalid chart hints file version.'));
  if (version > CHART_HINTS_VERSION) throw new ChartHintsError(tx('O arquivo de dicas foi feito por uma versão mais nova do Career Studio.', 'The chart hints file was made by a newer version of Career Studio.'));
  const list = j['songs'];
  if (!Array.isArray(list)) throw new ChartHintsError(tx('O arquivo de dicas não tem a lista de músicas.', 'The chart hints file has no song list.'));
  if (list.length > CHART_HINTS_MAX_SONGS) throw new ChartHintsError(tx('O arquivo de dicas tem músicas demais.', 'The chart hints file has too many songs.'));
  const presetId = text(j['presetId'], 100);
  const songs: ChartHint[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const item of list) {
    const h = isObj(item) ? hintOf(item) : null;
    if (!h || seen.has(h.entryId)) {
      skipped++;
      continue;
    }
    seen.add(h.entryId);
    songs.push(h);
  }
  return { file: { format: CHART_HINTS_FORMAT, version: CHART_HINTS_VERSION, presetId, songs }, skipped };
}

function hintOf(o: Obj): ChartHint | null {
  const entryId = text(o['entryId'], 100);
  if (!entryId || o['provider'] !== 'encore') return null;
  const chartId = o['chartId'];
  if (typeof chartId !== 'number' || !Number.isSafeInteger(chartId) || chartId <= 0) return null;
  const md5 = typeof o['md5'] === 'string' && MD5_RE.test(o['md5']) ? o['md5'] : null;
  const chartHash = typeof o['chartHash'] === 'string' && CHART_HASH_RE.test(o['chartHash']) ? o['chartHash'] : null;
  const title = text(o['title']);
  if (!title) return null;
  return { entryId, provider: 'encore', chartId, md5, chartHash, title, artist: text(o['artist']) ?? '', charter: o['charter'] === null ? null : text(o['charter']) };
}

/** Mesma chart (md5 ou chartHash iguais), a mesma chart atualizada (só o chartId bate) ou outra. */
export function hintRelation(hint: Pick<ChartHint, 'chartId' | 'md5' | 'chartHash'>, chart: Pick<RemoteChart, 'chartId' | 'md5' | 'chartHash'>): 'exact' | 'updated' | null {
  if ((hint.md5 && hint.md5 === chart.md5) || (hint.chartHash && hint.chartHash === chart.chartHash)) return 'exact';
  return hint.chartId === chart.chartId ? 'updated' : null;
}

/** Dicas importadas que ainda valem: a música existe e mantém a identidade de quando foi importada. */
export function activeHints(stored: readonly StoredChartHint[] | undefined, songs: readonly HintSong[]): Map<string, ChartHint> {
  const out = new Map<string, ChartHint>();
  if (!stored?.length) return out;
  const now = new Map(songs.map((s) => [s.entryId, s.tuple ? songTupleKey(s.tuple) : null]));
  for (const s of stored) if (now.get(s.hint.entryId) === s.tupleKey) out.set(s.hint.entryId, s.hint);
  return out;
}

/** Guarda as dicas de um arquivo para as músicas da campanha (as de outras campanhas/músicas são ignoradas). */
export function storeHints(file: ChartHintsFile, songs: readonly HintSong[]): StoredChartHint[] {
  const tuples = new Map(songs.map((s) => [s.entryId, s.tuple]));
  const out: StoredChartHint[] = [];
  for (const hint of file.songs) {
    const t = tuples.get(hint.entryId);
    if (t) out.push({ hint, tupleKey: songTupleKey(t) });
  }
  return out;
}

/** Músicas do preset com a identidade atual (SongTuple), na ordem dos capítulos. */
export function hintSongsOf(raw: JsonObject): HintSong[] {
  return allSongs(raw).map(({ song }) => {
    const id = identityOf(song);
    return { entryId: String(song['Id'] ?? ''), tuple: id?.Identifier === 'SongTuple' ? id.SongTuple : null };
  });
}
