/**
 * Provedor Chorus Encore sobre a API pública v1 (documentação oficial "Chorus Encore API", docs.enchor.us).
 *
 * - POST /search e /search/advanced, JSON, sem chave, com "source": "api" (corpos montados no core).
 * - User-Agent honesto: "YARG-Career-Studio/<versão>". Nada de cabeçalhos de navegador.
 * - Limites: 50 req / 30 s por IP → RateGate (1 por vez, 40 por janela).
 *   429 → pausa o provedor e devolve erro (sem nova tentativa automática).
 *   503 → espera Retry-After / X-Search-Backoff-Ms (ou backoff crescente) e tenta de novo, no máximo 2 vezes.
 *   504 → "mude a busca": nunca repete. 400 → mostra os erros devolvidos. Outros 4xx/5xx → erro, sem repetir.
 * - Rede caiu → até 2 novas tentativas com espera crescente. Tempo esgotado → erro, sem repetir.
 */
import { ENCORE_API, encoreHashBody, encoreSearchBody, parseEncoreResponse, tx, type EncorePage } from '@ycs/core';
import { ChartSourceError, cancelledError, isAbort, type ChartProvider, type PostFetch, type ProviderSearchOptions } from './provider.ts';
import { RateGate } from './rateGate.ts';
import { SearchCache } from './searchCache.ts';

export interface EncoreProviderOptions {
  /** Versão do app para o User-Agent. */
  appVersion: string;
  fetch?: PostFetch;
  gate?: RateGate;
  /** null desliga o cache. */
  cache?: SearchCache | null;
  timeoutMs?: number;
  maxRetries?: number;
  /** Backoff maior que isso não é esperado: devolve "ocupado" com o horário sugerido. */
  maxBackoffMs?: number;
  defaultPerPage?: number;
}

interface RawReply {
  status: number;
  headers: Headers;
  json: unknown;
  jsonOk: boolean;
}

const LABEL = 'Chorus Encore';

/** Espera pedida pelo servidor (ms), lendo Retry-After (segundos ou data HTTP) e X-Search-Backoff-Ms. */
export function serverBackoffMs(headers: Headers, now = Date.now()): number | null {
  let best: number | null = null;
  const ra = headers.get('retry-after');
  if (ra) {
    const s = Number(ra.trim());
    const ms = Number.isFinite(s) ? s * 1000 : Date.parse(ra) - now;
    if (Number.isFinite(ms) && ms >= 0) best = ms;
  }
  const xb = Number(headers.get('x-search-backoff-ms') ?? NaN);
  if (Number.isFinite(xb) && xb >= 0) best = Math.max(best ?? 0, xb);
  return best;
}

/** Lista de erros de um 400, em texto curto. O formato exato não é documentado: leitura tolerante. */
export function badRequestDetails(json: unknown): string[] {
  const out: string[] = [];
  const visit = (v: unknown, depth: number) => {
    if (out.length >= 3 || depth > 3) return;
    if (typeof v === 'string' && v.trim()) out.push(v.trim().replace(/\s+/g, ' ').slice(0, 160));
    else if (Array.isArray(v)) v.forEach((x) => visit(x, depth + 1));
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o['message'] === 'string') visit(o['message'], depth + 1);
      else for (const k of ['errors', 'error', 'issues']) if (k in o) visit(o[k], depth + 1);
    }
  };
  visit(json, 0);
  return out;
}

const safeVersion = (v: string) => (v.replace(/[^\w.+-]/g, '').slice(0, 40) || '0');

export class EncoreProvider implements ChartProvider {
  readonly id = 'encore' as const;
  readonly label = LABEL;
  readonly gate: RateGate;
  private readonly fetchImpl: PostFetch;
  private readonly cache: SearchCache | null;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly maxBackoffMs: number;
  private readonly defaultPerPage: number;

  constructor(opts: EncoreProviderOptions) {
    this.fetchImpl = opts.fetch ?? ((url, init) => fetch(url, init));
    this.gate = opts.gate ?? new RateGate();
    this.cache = opts.cache === undefined ? new SearchCache() : opts.cache;
    this.userAgent = `YARG-Career-Studio/${safeVersion(opts.appVersion)}`;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.maxRetries = opts.maxRetries ?? 2;
    this.maxBackoffMs = opts.maxBackoffMs ?? 60_000;
    this.defaultPerPage = opts.defaultPerPage ?? 50;
  }

  async search(text: string, opts: ProviderSearchOptions = {}): Promise<EncorePage> {
    const body = encoreSearchBody(String(text ?? '').replace(/[\u0000-\u001f]/g, ' '), opts.page ?? 1, opts.perPage ?? this.defaultPerPage);
    if (!body.search) throw new ChartSourceError('bad-request', tx('Digite o nome da música para buscar.', 'Type the song name to search.'));
    return this.request('/search', body, opts);
  }

  async findByHash(hashes: { md5?: string[]; chartHash?: string[] }, opts: Omit<ProviderSearchOptions, 'page' | 'perPage'> = {}): Promise<EncorePage> {
    const body = encoreHashBody(hashes);
    if (!('hash' in body) && !('chartHash' in body)) throw new ChartSourceError('bad-request', tx('Nenhum identificador de chart válido.', 'No valid chart identifier.'));
    return this.request('/search/advanced', body, opts);
  }

  private async request(endpoint: string, body: unknown, opts: Omit<ProviderSearchOptions, 'page' | 'perPage'>): Promise<EncorePage> {
    const key = SearchCache.key(this.id, endpoint, body);
    if (this.cache && !opts.fresh) {
      const hit = await this.cache.get(key);
      if (hit !== undefined) {
        try {
          return parseEncoreResponse(hit);
        } catch {
          // entrada velha em formato inesperado: ignora e busca de novo
        }
      }
    }

    for (let attempt = 0; ; attempt++) {
      if (opts.signal?.aborted) throw cancelledError();
      let reply: RawReply;
      try {
        reply = await this.gate.run(() => this.send(endpoint, body, opts.signal), opts.signal);
      } catch (e) {
        if (e instanceof ChartSourceError) throw e;
        if (opts.signal?.aborted) throw cancelledError();
        if (isAbort(e)) throw new ChartSourceError('timeout', tx('O Chorus Encore demorou demais para responder.', 'Chorus Encore took too long to respond.'));
        if (attempt < this.maxRetries) {
          this.gate.pauseUntil(Date.now() + 1000 * 2 ** attempt);
          continue;
        }
        throw new ChartSourceError('network', tx('Sem conexão com o Chorus Encore. Verifique a internet.', 'Could not reach Chorus Encore. Check your internet connection.'));
      }

      const { status, headers, json, jsonOk } = reply;
      if (status >= 200 && status < 300) {
        let page: EncorePage;
        try {
          if (!jsonOk) throw new Error('json');
          page = parseEncoreResponse(json);
        } catch {
          throw new ChartSourceError('response', tx('O Chorus Encore respondeu algo inesperado. Tente de novo mais tarde.', 'Chorus Encore sent an unexpected response. Try again later.'));
        }
        if (this.cache) await this.cache.set(key, json);
        return page;
      }
      if (status === 503) {
        const wait = serverBackoffMs(headers) ?? 1000 * 2 ** attempt;
        const retryAt = Date.now() + wait;
        if (attempt < this.maxRetries && wait <= this.maxBackoffMs) {
          this.gate.pauseUntil(retryAt);
          continue;
        }
        throw new ChartSourceError('busy', tx('O Chorus Encore está ocupado agora. Tente de novo em alguns instantes.', 'Chorus Encore is busy right now. Try again in a moment.'), retryAt);
      }
      if (status === 429) {
        const retryAt = Date.now() + (serverBackoffMs(headers) ?? 30_000);
        this.gate.pauseUntil(retryAt);
        throw new ChartSourceError('rate', tx('Limite de buscas do Chorus Encore atingido. Espere um pouco e tente de novo.', 'Chorus Encore search limit reached. Wait a moment and try again.'), retryAt);
      }
      if (status === 504) {
        throw new ChartSourceError('too-broad', tx('Essa busca é pesada demais para o Chorus Encore. Use termos mais específicos (título e artista).', 'That search is too heavy for Chorus Encore. Use more specific terms (title and artist).'));
      }
      if (status === 400) {
        const details = jsonOk ? badRequestDetails(json) : [];
        const extra = details.length ? `: ${details.join('; ')}` : '.';
        throw new ChartSourceError('bad-request', tx(`O Chorus Encore recusou a busca${extra}`, `Chorus Encore rejected the search${extra}`));
      }
      throw new ChartSourceError('response', tx(`O Chorus Encore respondeu com erro (HTTP ${status}). Tente de novo mais tarde.`, `Chorus Encore returned an error (HTTP ${status}). Try again later.`));
    }
  }

  /** Uma requisição HTTP; o corpo é lido aqui para a vaga da fila cobrir a resposta inteira. */
  private async send(endpoint: string, body: unknown, signal: AbortSignal | undefined): Promise<RawReply> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const res = await this.fetchImpl(`${ENCORE_API}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': this.userAgent },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    let json: unknown = null;
    let jsonOk = false;
    try {
      json = await res.json();
      jsonOk = true;
    } catch (e) {
      if (isAbort(e)) throw e;
    }
    return { status: res.status, headers: res.headers, json, jsonOk };
  }
}
