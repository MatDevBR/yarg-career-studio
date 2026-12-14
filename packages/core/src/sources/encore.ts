/**
 * Chorus Encore API v1: corpos de requisição e leitura das respostas (puro, sem rede).
 *
 * Contrato (documentação oficial "Chorus Encore API", docs.enchor.us, atualizada em 08/12/2026):
 * - POST https://api.enchor.us/v1/search e /v1/search/advanced, corpo JSON, sem chave; "source": "api".
 * - search: até 40 palavras e 1.000 caracteres; page ≥ 1; per_page 1–250 (padrão 10).
 * - Resposta: { data, found, out_of, page, search_time_ms }.
 * - Download: https://files.enchor.us/<md5>.sng; sem vídeo: <md5>_novideo.sng (só se hasVideoBackground);
 *   arte: https://files.enchor.us/<albumArtMd5>.jpg; página: https://www.enchor.us/chart/<md5>.
 * Verificado em respostas reais (dez/2026): a mesma chart pode vir repetida numa página; diff_* = -1
 * significa sem a trilha; o md5 NÃO é o MD5 do arquivo .sng; charter vem sem rich text.
 */
import { SOURCE_DIFFICULTIES, SOURCE_INSTRUMENTS, type DrumKind, type RemoteChart, type SourceDifficulty, type SourceInstrument } from './types.ts';

export const ENCORE_API = 'https://api.enchor.us/v1';
export const ENCORE_FILES = 'https://files.enchor.us';
export const ENCORE_SITE = 'https://www.enchor.us';
export const ENCORE_MAX_PER_PAGE = 250;
const MAX_WORDS = 40;
const MAX_CHARS = 1000;

export interface EncoreSearchBody {
  search: string;
  page: number;
  per_page: number;
  source: 'api';
}

/** Corpo da busca geral. O instrumento NÃO vai junto do texto: filtra-se localmente pelo notesData. */
export function encoreSearchBody(text: string, page = 1, perPage = 25): EncoreSearchBody {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, MAX_WORDS);
  let search = words.join(' ');
  if (search.length > MAX_CHARS) search = search.slice(0, MAX_CHARS).trim();
  return {
    search,
    page: Math.max(1, Math.floor(page)),
    per_page: Math.min(ENCORE_MAX_PER_PAGE, Math.max(1, Math.floor(perPage))),
    source: 'api',
  };
}

/** Busca avançada pelos hashes de uma chart (campanhas compartilhadas): md5 e/ou chartHash. */
export function encoreHashBody(hashes: { md5?: string[]; chartHash?: string[] }): Record<string, unknown> {
  const md5 = (hashes.md5 ?? []).filter((h) => MD5_RE.test(h));
  const ch = (hashes.chartHash ?? []).filter((h) => CHART_HASH_RE.test(h));
  const body: Record<string, unknown> = { source: 'api', page: 1, per_page: ENCORE_MAX_PER_PAGE };
  if (md5.length) body['hash'] = md5.join(',');
  if (ch.length) body['chartHash'] = ch.join(',');
  return body;
}

const MD5_RE = /^[a-f0-9]{32}$/;
/** chartHash/trackHash: "44 characters, case-sensitive" (BLAKE3 em base64). */
const CHART_HASH_RE = /^[A-Za-z0-9+/_=-]{44}$/;

export interface EncorePage {
  found: number;
  outOf: number;
  page: number;
  charts: RemoteChart[];
  /** Itens descartados por não terem chartId/md5 válidos. */
  skipped: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const DRUM_KINDS: Record<number, DrumKind> = { 0: 'fourLane', 1: 'fourLanePro', 2: 'fiveLane' };

/** Lê uma resposta de /search ou /search/advanced. Nunca lança por campo ausente; lança se não for o formato. */
export function parseEncoreResponse(json: unknown): EncorePage {
  if (!isObj(json) || !Array.isArray(json['data'])) throw new Error('unexpected Encore response');
  const seen = new Set<number>();
  const charts: RemoteChart[] = [];
  let skipped = 0;
  for (const raw of json['data'] as unknown[]) {
    const c = isObj(raw) ? encoreChart(raw) : null;
    if (!c) {
      skipped++;
      continue;
    }
    if (seen.has(c.chartId)) continue;
    seen.add(c.chartId);
    charts.push(c);
  }
  return {
    found: num(json['found']) ?? charts.length,
    outOf: num(json['out_of']) ?? charts.length,
    page: num(json['page']) ?? 1,
    charts,
    skipped,
  };
}

export function encoreChart(c: Obj): RemoteChart | null {
  const chartId = num(c['chartId']);
  const md5 = str(c['md5']);
  if (chartId === null || !Number.isInteger(chartId) || chartId <= 0 || !md5 || !MD5_RE.test(md5)) return null;
  const nd = isObj(c['notesData']) ? c['notesData'] : {};

  const tracks: Partial<Record<SourceInstrument, SourceDifficulty[]>> = {};
  if (Array.isArray(nd['noteCounts'])) {
    for (const e of nd['noteCounts']) {
      if (!isObj(e)) continue;
      const inst = e['instrument'];
      const diff = e['difficulty'];
      const count = num(e['count']);
      if (!(SOURCE_INSTRUMENTS as readonly unknown[]).includes(inst) || !(SOURCE_DIFFICULTIES as readonly unknown[]).includes(diff)) continue;
      if (count !== null && count <= 0) continue;
      const list = (tracks[inst as SourceInstrument] ??= []);
      if (!list.includes(diff as SourceDifficulty)) list.push(diff as SourceDifficulty);
    }
    for (const list of Object.values(tracks)) list?.sort((a, b) => SOURCE_DIFFICULTIES.indexOf(a) - SOURCE_DIFFICULTIES.indexOf(b));
  }

  const intensity: Record<string, number> = {};
  for (const [k, v] of Object.entries(c)) {
    if (k.startsWith('diff_') && typeof v === 'number' && Number.isFinite(v) && v >= 0) intensity[k.slice(5)] = v;
  }

  const yearText = str(c['year']) ?? (num(c['year']) !== null ? String(c['year']) : null);
  const yearNum = yearText ? parseInt(yearText, 10) : NaN;
  const drumType = num(nd['drumType']);
  const albumArt = str(c['albumArtMd5']);
  const hasVideo = c['hasVideoBackground'] === true;
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);

  return {
    provider: 'encore',
    chartId,
    md5,
    chartHash: str(c['chartHash']),
    groupId: num(c['groupId']),
    title: str(c['name']) ?? '',
    artist: str(c['artist']) ?? '',
    album: str(c['album']),
    genre: str(c['genre']),
    year: Number.isFinite(yearNum) && yearNum > 0 ? yearNum : null,
    charter: str(c['charter']),
    lengthMs: num(c['song_length']),
    tracks,
    intensity,
    drumType: drumType !== null ? (DRUM_KINDS[drumType] ?? null) : null,
    hasVocals: bool(nd['hasVocals']),
    has2xKick: bool(nd['has2xKick']),
    hasVideo,
    origin: { icon: str(c['icon']), packName: str(c['packName']) },
    modifiedTime: str(c['modifiedTime']),
    downloadUrl: `${ENCORE_FILES}/${md5}.sng`,
    downloadNoVideoUrl: hasVideo ? `${ENCORE_FILES}/${md5}_novideo.sng` : null,
    pageUrl: `${ENCORE_SITE}/chart/${md5}`,
    albumArtUrl: albumArt && MD5_RE.test(albumArt) ? `${ENCORE_FILES}/${albumArt}.jpg` : null,
  };
}
