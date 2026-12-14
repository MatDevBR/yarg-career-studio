/**
 * Busca de capas no SteamGridDB para as Carreiras de jogos.
 *
 * - A chave é do próprio usuário, guardada no SecretStore (desktop: safeStorage/DPAPI). Nunca vai
 *   para o renderer, para exportações nem para mensagens de erro.
 * - Só o termo digitado (nome do jogo) e a chave vão para o SteamGridDB.
 * - Busca manual: a interface lista jogos e capas e apply() recebe só ids. O endereço da imagem
 *   baixada vem sempre da resposta da API (nunca do renderer).
 * - Busca automática (autoFill, pode ser desligada): para cada jogo SEM capa, busca pelo título,
 *   usa o resultado de nome igual (senão o primeiro, marcado "confira") e a capa mais bem avaliada.
 *   Nunca troca uma capa existente nem traz de volta uma que o usuário removeu.
 */
import { join } from 'node:path';
import { normalizeForSearch, tx } from '@ycs/core';
import { ensureDir, readJsonFile, writeJsonFile } from '../store.ts';
import { keyHint, type SecretStore } from '../ai/secrets.ts';
import type { CatalogService } from './catalogService.ts';
import type { CoverAutoFillDTO, CoverChoiceInput, CoverCreditDTO, CoverGameDTO, CoverOptionDTO, CoverSourceStatusDTO } from './catalogApi.ts';
import { CoverSourceError, SGDB_KEY_PAGE, SGDB_MAX_IMAGE_BYTES, SGDB_MAX_THUMB_BYTES, SteamGridDbClient, type FetchLike, type SgdbGame, type SgdbGrid } from './steamGridDb.ts';

export const SGDB_SECRET = 'cover:steamgriddb';
const THUMB_CONCURRENCY = 6;

export function checkSgdbKeyShape(key: string): string | null {
  const k = String(key ?? '').trim();
  if (k.length < 8) return tx('A chave parece curta demais.', 'The key looks too short.');
  if (k.length > 200) return tx('A chave parece longa demais.', 'The key looks too long.');
  if (/\s/.test(k)) return tx('A chave não pode conter espaços.', 'The key cannot contain spaces.');
  return null;
}

/** Preferência e memória da busca automática (<studio>/catalog/covers-auto.json). */
interface AutoState {
  formatVersion: 1;
  enabled: boolean;
  /** Jogos que a busca automática não toca: capa removida pelo usuário ou nada encontrado. */
  skip: Record<string, { reason: 'removed' | 'not-found'; at: string }>;
}

const normName = (s: string) => normalizeForSearch(s.replace(/[™®©]/g, '')).replace(/^the /, '');

/** Resultado de nome igual a um dos nomes do jogo (verificado primeiro); senão o primeiro, sem "exact". */
export function pickGame(results: SgdbGame[], names: string[]): { game: SgdbGame; exact: boolean } | null {
  if (results.length === 0) return null;
  const wanted = new Set(names.map(normName).filter(Boolean));
  const exact = results.filter((r) => wanted.has(normName(r.name)));
  if (exact.length) return { game: exact.find((r) => r.verified) ?? exact[0]!, exact: true };
  return { game: results[0]!, exact: false };
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export class CoverSearchService {
  /** Últimas capas listadas por jogo: apply() só baixa endereços que vieram da API. */
  private readonly gridCache = new Map<number, SgdbGrid[]>();
  private autoCache: AutoState | null = null;
  private running: Promise<CoverAutoFillDTO> | null = null;

  constructor(
    private readonly secrets: SecretStore,
    private readonly catalog: CatalogService,
    private readonly fetchImpl?: FetchLike,
  ) {}

  private async key(): Promise<string | null> {
    return this.secrets.available() ? this.secrets.get(SGDB_SECRET) : null;
  }

  private async client(): Promise<SteamGridDbClient> {
    const key = await this.key();
    if (!key) throw new CoverSourceError('no-key', tx('Configure sua chave do SteamGridDB primeiro (Configurações › Capas de jogos).', 'Set up your SteamGridDB key first (Settings › Game covers).'));
    return new SteamGridDbClient(key, this.fetchImpl);
  }

  private get autoFile(): string {
    return join(this.catalog.artDir, '..', 'covers-auto.json');
  }

  private async autoState(): Promise<AutoState> {
    if (!this.autoCache) {
      let saved: Partial<AutoState> | null = null;
      try {
        saved = await readJsonFile<Partial<AutoState>>(this.autoFile);
      } catch {
        saved = null; // arquivo corrompido: volta ao padrão
      }
      const skip = saved?.skip && typeof saved.skip === 'object' && !Array.isArray(saved.skip) ? saved.skip : {};
      this.autoCache = { formatVersion: 1, enabled: saved?.enabled !== false, skip };
    }
    return this.autoCache;
  }

  private async saveAuto(next: AutoState): Promise<void> {
    await ensureDir(join(this.catalog.artDir, '..'));
    await writeJsonFile(this.autoFile, next);
    this.autoCache = next;
  }

  async status(): Promise<CoverSourceStatusDTO> {
    const k = await this.key();
    const auto = await this.autoState();
    return { secureStorage: this.secrets.available(), configured: !!k, hint: k ? keyHint(k) : null, keyPage: SGDB_KEY_PAGE, autoEnabled: auto.enabled };
  }

  /** Liga/desliga a busca automática. Ligar de novo volta a tentar os jogos sem resultado. */
  async setAuto(enabled: boolean): Promise<CoverSourceStatusDTO> {
    const cur = await this.autoState();
    const skip = enabled ? Object.fromEntries(Object.entries(cur.skip).filter(([, v]) => v.reason === 'removed')) : cur.skip;
    await this.saveAuto({ ...cur, enabled: enabled === true, skip });
    return this.status();
  }

  /** Remove a capa e impede que a busca automática a traga de volta. */
  async removeCover(templateId: string): Promise<void> {
    this.catalog.assertGame(templateId);
    await this.catalog.removeCover(templateId);
    const cur = await this.autoState();
    await this.saveAuto({ ...cur, skip: { ...cur.skip, [templateId]: { reason: 'removed', at: new Date().toISOString() } } });
  }

  private async forgetSkip(templateId: string): Promise<void> {
    const cur = await this.autoState();
    if (!(templateId in cur.skip)) return;
    const skip = { ...cur.skip };
    delete skip[templateId];
    await this.saveAuto({ ...cur, skip });
  }

  /**
   * Busca automática para os jogos sem capa. Para no primeiro erro de chave/rede (sem insistir).
   * Chamadas simultâneas reaproveitam a mesma execução.
   */
  autoFill(now: () => Date = () => new Date()): Promise<CoverAutoFillDTO> {
    if (!this.running) this.running = this.runAutoFill(now).finally(() => (this.running = null));
    return this.running;
  }

  private async runAutoFill(now: () => Date): Promise<CoverAutoFillDTO> {
    const out: CoverAutoFillDTO = { ran: false, applied: [], notFound: [], error: null };
    const state = await this.autoState();
    const key = await this.key();
    if (!state.enabled || !key) return out;
    const todo = this.catalog.list().games.filter((g) => !g.coverUrl && !(g.id in state.skip));
    if (todo.length === 0) return out;
    out.ran = true;
    const client = new SteamGridDbClient(key, this.fetchImpl);
    const skip = { ...state.skip };
    for (const g of todo) {
      try {
        const pick = pickGame(await client.searchGames(g.title), [g.title, g.shortTitle]);
        const applied = pick ? await this.applyBest(client, g.id, pick.game, pick.exact, now) : false;
        if (applied && pick) out.applied.push({ templateId: g.id, title: g.title, sgdbGameName: pick.game.name, exactMatch: pick.exact });
        else {
          out.notFound.push({ templateId: g.id, title: g.title });
          skip[g.id] = { reason: 'not-found', at: now().toISOString() };
        }
      } catch (e) {
        if (e instanceof CoverSourceError && (e.kind === 'not-found' || e.kind === 'image')) {
          out.notFound.push({ templateId: g.id, title: g.title });
          skip[g.id] = { reason: 'not-found', at: now().toISOString() };
          continue;
        }
        out.error = e instanceof Error ? e.message : String(e);
        break;
      }
    }
    await this.saveAuto({ ...(await this.autoState()), skip });
    return out;
  }

  /** Aplica a capa mais bem avaliada (tenta as 3 primeiras se o download falhar). */
  private async applyBest(client: SteamGridDbClient, templateId: string, game: SgdbGame, exact: boolean, now: () => Date): Promise<boolean> {
    const grids = await client.grids(game.id);
    this.gridCache.set(game.id, grids);
    for (const grid of grids.slice(0, 3)) {
      let bytes: Uint8Array;
      try {
        bytes = (await client.download(grid.url, { maxBytes: SGDB_MAX_IMAGE_BYTES })).bytes;
      } catch (e) {
        if (e instanceof CoverSourceError && e.kind === 'image') continue;
        throw e;
      }
      await this.catalog.setCover(templateId, bytes, {
        source: 'steamgriddb',
        sgdbGameId: game.id,
        sgdbGameName: game.name.slice(0, 200),
        gridId: grid.id,
        author: grid.author,
        url: grid.url,
        appliedAt: now().toISOString(),
        auto: true,
        exactMatch: exact,
      });
      return true;
    }
    return false;
  }

  async setKey(key: string): Promise<CoverSourceStatusDTO> {
    if (!this.secrets.available()) throw new Error(tx('O Windows não ofereceu armazenamento seguro para a chave; ela não foi salva.', 'Windows did not provide secure storage for the key; it was not saved.'));
    const problem = checkSgdbKeyShape(key);
    if (problem) throw new Error(problem);
    await this.secrets.set(SGDB_SECRET, String(key).trim());
    this.gridCache.clear();
    return this.status();
  }

  async removeKey(): Promise<CoverSourceStatusDTO> {
    await this.secrets.delete(SGDB_SECRET);
    this.gridCache.clear();
    return this.status();
  }

  /** Uma busca simples confirma que o SteamGridDB aceita a chave. */
  async test(): Promise<{ ok: boolean; error: string | null }> {
    try {
      await (await this.client()).searchGames('Guitar Hero');
      return { ok: true, error: null };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async search(term: string): Promise<CoverGameDTO[]> {
    const games = await (await this.client()).searchGames(term);
    return games.slice(0, 20).map((g) => ({ id: g.id, name: g.name, year: g.year, verified: g.verified }));
  }

  async grids(gameId: number): Promise<CoverOptionDTO[]> {
    const client = await this.client();
    const grids = await client.grids(Number(gameId));
    this.gridCache.set(Number(gameId), grids);
    return mapLimit(grids, THUMB_CONCURRENCY, async (g) => {
      let thumbData: string | null = null;
      try {
        const t = await client.download(g.thumb, { maxBytes: SGDB_MAX_THUMB_BYTES, allowWebp: true });
        thumbData = `data:${t.mime};base64,${Buffer.from(t.bytes).toString('base64')}`;
      } catch {
        /* miniatura indisponível: a interface mostra um espaço vazio */
      }
      return { gridId: g.id, width: g.width, height: g.height, score: g.score, upvotes: g.upvotes, downvotes: g.downvotes, author: g.author, style: g.style, url: g.url, thumbData };
    });
  }

  /** Baixa a capa escolhida e grava como capa do jogo, com o crédito ao lado. */
  async apply(input: CoverChoiceInput, now: () => Date = () => new Date()): Promise<void> {
    const templateId = String(input?.templateId ?? '');
    this.catalog.assertGame(templateId);
    const gameId = Number(input.gameId);
    const gridId = Number(input.gridId);
    const client = await this.client();
    let grid = this.gridCache.get(gameId)?.find((g) => g.id === gridId);
    if (!grid) {
      const fresh = await client.grids(gameId);
      this.gridCache.set(gameId, fresh);
      grid = fresh.find((g) => g.id === gridId);
    }
    if (!grid) throw new CoverSourceError('not-found', tx('Essa capa não está mais disponível no SteamGridDB.', 'That cover is no longer available on SteamGridDB.'));
    const { bytes } = await client.download(grid.url, { maxBytes: SGDB_MAX_IMAGE_BYTES });
    const credit: CoverCreditDTO = {
      source: 'steamgriddb',
      sgdbGameId: gameId,
      sgdbGameName: String(input.gameName ?? '').slice(0, 200),
      gridId: grid.id,
      author: grid.author,
      url: grid.url,
      appliedAt: now().toISOString(),
    };
    await this.catalog.setCover(templateId, bytes, credit);
    await this.forgetSkip(templateId);
  }
}
