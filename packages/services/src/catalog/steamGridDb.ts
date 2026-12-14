/**
 * Cliente mínimo da API v2 do SteamGridDB, usado só para o usuário BUSCAR e ESCOLHER capas.
 *
 * Contrato verificado (não há documentação legível fora do navegador; ver docs/GAME-CAREERS.md):
 * - cliente oficial SteamGridDB/node-steamgriddb (src/index.ts): base https://www.steamgriddb.com/api/v2,
 *   cabeçalho `Authorization: Bearer <chave>`, GET /search/autocomplete/{encodeURIComponent(termo)},
 *   GET /grids/game/{id}, parâmetros multivalor separados por vírgula, resposta { success, data };
 * - crate steamgriddb_api 0.3.1 (query_parameters.rs): dimensões 600x900/342x482/660x930,
 *   mimes image/png/image/jpeg, nsfw/humor = "true" | "false" | "any".
 * Campos que só uma das fontes cita (nsfw, humor, mime…) são tratados como opcionais.
 * Limites de requisição e o domínio das imagens não são presumidos.
 *
 * A chave é do próprio usuário e nunca aparece em mensagens de erro.
 */
import { sniffMedia, tx } from '@ycs/core';

export const SGDB_API_BASE = 'https://www.steamgriddb.com/api/v2';
/** Página onde o usuário gera a chave (README do cliente oficial: "preferences page"). */
export const SGDB_KEY_PAGE = 'https://www.steamgriddb.com/profile/preferences';
/** Dimensões em retrato aceitas pelo endpoint de grids (enum GridDimentions da crate). */
export const SGDB_PORTRAIT_DIMENSIONS = ['600x900', '342x482', '660x930'] as const;
export const SGDB_MAX_GRIDS = 24;
export const SGDB_MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const SGDB_MAX_THUMB_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

export type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

export type CoverSourceErrorKind = 'no-key' | 'auth' | 'rate' | 'not-found' | 'network' | 'timeout' | 'response' | 'image';

export class CoverSourceError extends Error {
  constructor(
    readonly kind: CoverSourceErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export interface SgdbGame {
  id: number;
  name: string;
  /** Ano de lançamento, só quando release_date parece um Unix timestamp em segundos. */
  year: number | null;
  verified: boolean;
  types: string[];
}

export interface SgdbGrid {
  id: number;
  url: string;
  thumb: string;
  width: number;
  height: number;
  score: number;
  upvotes: number;
  downvotes: number;
  author: string | null;
  style: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function httpsUrl(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** release_date: o tipo é número, a unidade não é documentada. Só aceita segundos plausíveis. */
export function yearFromReleaseDate(v: unknown): number | null {
  const n = num(v);
  if (n === null || n < 1e8 || n > 1e10) return null;
  const y = new Date(n * 1000).getUTCFullYear();
  return y >= 1970 && y <= new Date().getUTCFullYear() + 5 ? y : null;
}

export function parseGames(data: unknown): SgdbGame[] {
  if (!Array.isArray(data)) throw new CoverSourceError('response', responseText());
  const out: SgdbGame[] = [];
  for (const g of data) {
    if (!isObj(g)) continue;
    const id = num(g['id']);
    const name = str(g['name']);
    if (id === null || !Number.isInteger(id) || id <= 0 || !name) continue;
    out.push({
      id,
      name,
      year: yearFromReleaseDate(g['release_date']),
      verified: g['verified'] === true,
      types: Array.isArray(g['types']) ? g['types'].filter((t): t is string => typeof t === 'string') : [],
    });
  }
  return out;
}

export function parseGrids(data: unknown): SgdbGrid[] {
  if (!Array.isArray(data)) throw new CoverSourceError('response', responseText());
  const out: SgdbGrid[] = [];
  for (const g of data) {
    if (!isObj(g)) continue;
    const id = num(g['id']);
    const url = httpsUrl(g['url']);
    const thumb = httpsUrl(g['thumb']) ?? url;
    const width = num(g['width']);
    const height = num(g['height']);
    if (id === null || !Number.isInteger(id) || id <= 0 || !url || !thumb || !width || !height) continue;
    // Retrato apenas (capa de jogo). Os filtros da requisição se repetem aqui por segurança.
    if (height <= width) continue;
    if (g['nsfw'] === true || g['humor'] === true) continue;
    const mime = str(g['mime']);
    if (mime && mime !== 'image/png' && mime !== 'image/jpeg') continue;
    const style = Array.isArray(g['style']) ? str(g['style'][0]) : str(g['style']);
    const author = isObj(g['author']) ? str(g['author']['name']) : null;
    out.push({ id, url, thumb, width, height, score: num(g['score']) ?? 0, upvotes: num(g['upvotes']) ?? 0, downvotes: num(g['downvotes']) ?? 0, author, style });
  }
  out.sort((a, b) => b.score - a.score || b.upvotes - b.downvotes - (a.upvotes - a.downvotes) || a.id - b.id);
  return out.slice(0, SGDB_MAX_GRIDS);
}

const responseText = () => tx('O SteamGridDB respondeu algo inesperado. Tente de novo mais tarde.', 'SteamGridDB sent an unexpected response. Try again later.');

function statusError(status: number): CoverSourceError {
  if (status === 401 || status === 403) return new CoverSourceError('auth', tx('O SteamGridDB recusou a chave. Confira a chave nas Configurações.', 'SteamGridDB rejected the key. Check the key in Settings.'));
  if (status === 404) return new CoverSourceError('not-found', tx('O SteamGridDB não encontrou esse jogo.', 'SteamGridDB did not find that game.'));
  if (status === 429) return new CoverSourceError('rate', tx('Muitas requisições ao SteamGridDB. Espere um pouco e tente de novo.', 'Too many requests to SteamGridDB. Wait a moment and try again.'));
  return new CoverSourceError('response', tx(`O SteamGridDB respondeu com erro (HTTP ${status}). Tente de novo mais tarde.`, `SteamGridDB returned an error (HTTP ${status}). Try again later.`));
}

function transportError(e: unknown): CoverSourceError {
  if (e instanceof CoverSourceError) return e;
  const name = (e as { name?: string } | null)?.name;
  if (name === 'TimeoutError' || name === 'AbortError') return new CoverSourceError('timeout', tx('O SteamGridDB demorou demais para responder.', 'SteamGridDB took too long to respond.'));
  return new CoverSourceError('network', tx('Sem conexão com o SteamGridDB. Verifique a internet.', 'Could not reach SteamGridDB. Check your internet connection.'));
}

/** Tipo de imagem pelos bytes (PNG/JPEG pelo sniffMedia do core; WebP só para miniaturas). */
function imageMime(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const k = sniffMedia(bytes).kind;
  if (k === 'png') return 'image/png';
  if (k === 'jpeg') return 'image/jpeg';
  const ascii = (a: number, b: number) => String.fromCharCode(...bytes.subarray(a, b));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export class SteamGridDbClient {
  constructor(
    private readonly key: string,
    private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init),
  ) {
    if (!key) throw new CoverSourceError('no-key', tx('Configure sua chave do SteamGridDB primeiro.', 'Set up your SteamGridDB key first.'));
  }

  private async request(path: string, query?: Record<string, string>): Promise<unknown> {
    const qs = query ? '?' + Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ',')}`).join('&') : '';
    let res: Response;
    try {
      res = await this.fetchImpl(`${SGDB_API_BASE}${path}${qs}`, { headers: { Authorization: `Bearer ${this.key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      throw transportError(e);
    }
    if (!res.ok) throw statusError(res.status);
    let body: unknown;
    try {
      body = await res.json();
    } catch (e) {
      throw e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError') ? transportError(e) : new CoverSourceError('response', responseText());
    }
    if (!isObj(body) || body['success'] !== true) throw new CoverSourceError('response', responseText());
    return body['data'];
  }

  async searchGames(term: string): Promise<SgdbGame[]> {
    const t = String(term ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!t) throw new CoverSourceError('not-found', tx('Digite o nome do jogo para buscar.', 'Type the game name to search.'));
    return parseGames(await this.request(`/search/autocomplete/${encodeURIComponent(t)}`));
  }

  async grids(gameId: number): Promise<SgdbGrid[]> {
    if (!Number.isInteger(gameId) || gameId <= 0) throw new CoverSourceError('not-found', tx('Jogo inválido.', 'Invalid game.'));
    return parseGrids(
      await this.request(`/grids/game/${gameId}`, {
        dimensions: SGDB_PORTRAIT_DIMENSIONS.join(','),
        mimes: 'image/png,image/jpeg',
        nsfw: 'false',
        humor: 'false',
      }),
    );
  }

  /** Baixa uma imagem devolvida pela API (só https), com limite de tamanho e conferência do tipo. */
  async download(url: string, opts: { maxBytes: number; allowWebp?: boolean }): Promise<{ bytes: Uint8Array; mime: string }> {
    const safe = httpsUrl(url);
    if (!safe) throw new CoverSourceError('image', tx('Endereço de imagem inválido.', 'Invalid image address.'));
    let res: Response;
    try {
      // A imagem fica num CDN: a chave não é enviada.
      res = await this.fetchImpl(safe, { headers: {}, signal: AbortSignal.timeout(TIMEOUT_MS * 2) });
    } catch (e) {
      throw transportError(e);
    }
    if (!res.ok) throw new CoverSourceError('image', tx(`Não foi possível baixar a imagem (HTTP ${res.status}).`, `Could not download the image (HTTP ${res.status}).`));
    const declared = Number(res.headers.get('content-length') ?? '');
    if (Number.isFinite(declared) && declared > opts.maxBytes) throw tooLarge(opts.maxBytes);
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      throw transportError(e);
    }
    if (bytes.length > opts.maxBytes) throw tooLarge(opts.maxBytes);
    const mime = imageMime(bytes);
    if (!mime || (mime === 'image/webp' && !opts.allowWebp)) throw new CoverSourceError('image', tx('A imagem não é PNG nem JPEG; escolha outra capa.', 'The image is not PNG or JPEG; choose another cover.'));
    return { bytes, mime };
  }
}

function tooLarge(max: number): CoverSourceError {
  const mb = Math.round(max / 1024 / 1024);
  return new CoverSourceError('image', tx(`Imagem grande demais (máx. ${mb} MB).`, `Image too large (max. ${mb} MB).`));
}
