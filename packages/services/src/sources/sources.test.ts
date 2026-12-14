import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ENCORE_API, setLocale } from '@ycs/core';
import ttfaf from '../../../core/src/sources/fixtures/encore-ttfaf.json' with { type: 'json' };
import { ChartSourceError, type PostFetch } from './provider.ts';
import { RateGate } from './rateGate.ts';
import { SearchCache } from './searchCache.ts';
import { badRequestDetails, EncoreProvider, serverBackoffMs } from './encoreProvider.ts';
import { rhythmVerseLink, RHYTHMVERSE_SONGS_PAGE } from './rhythmVerseLink.ts';

type Call = { url: string; headers: Record<string, string>; body: unknown };
type Reply = Response | Error | (() => Response | Error);

/** fetch falso: devolve as respostas na ordem (a última se repete) e grava as chamadas. */
function script(...replies: Reply[]): { fetch: PostFetch; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      const r = replies[Math.min(calls.length - 1, replies.length - 1)]!;
      const v = typeof r === 'function' ? r() : r;
      if (v instanceof Error) throw v;
      return v.clone();
    },
  };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const named = (name: string) => Object.assign(new Error(name), { name });
const provider = (f: PostFetch, extra: Partial<ConstructorParameters<typeof EncoreProvider>[0]> = {}) =>
  new EncoreProvider({ appVersion: '0.4.0-alpha.1', fetch: f, cache: null, ...extra });

async function rejection(p: Promise<unknown>): Promise<ChartSourceError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ChartSourceError);
    return e as ChartSourceError;
  }
  throw new Error('esperava erro');
}

beforeAll(() => setLocale('pt-BR'));

describe('EncoreProvider: requisições (fetch simulado, sem rede)', () => {
  it('POST /v1/search com o corpo exato, source "api" e User-Agent honesto', async () => {
    const s = script(json(ttfaf));
    const page = await provider(s.fetch).search('  Cult of Personality\n Living Colour ');
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.url).toBe(`${ENCORE_API}/search`);
    expect(s.calls[0]!.body).toEqual({ search: 'Cult of Personality Living Colour', page: 1, per_page: 50, source: 'api' });
    expect(s.calls[0]!.headers).toEqual({ 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'YARG-Career-Studio/0.4.0-alpha.1' });
    expect(page.charts).toHaveLength(12); // 13 itens, um repetido
  });

  it('página e tamanho de página vão no corpo, dentro dos limites', async () => {
    const s = script(json(ttfaf));
    await provider(s.fetch).search('x', { page: 3, perPage: 999 });
    expect(s.calls[0]!.body).toMatchObject({ page: 3, per_page: 250 });
  });

  it('a versão no User-Agent não aceita quebras de linha nem caracteres estranhos', async () => {
    const s = script(json(ttfaf));
    await provider(s.fetch, { appVersion: '1.0\r\nX-Evil: 1' }).search('x');
    expect(s.calls[0]!.headers['User-Agent']).toBe('YARG-Career-Studio/1.0X-Evil1');
  });

  it('busca vazia não chega à rede', async () => {
    const s = script(json(ttfaf));
    expect((await rejection(provider(s.fetch).search('   '))).kind).toBe('bad-request');
    expect(s.calls).toHaveLength(0);
  });

  it('findByHash usa /search/advanced e só hashes válidos', async () => {
    const s = script(json({ data: [] }));
    await provider(s.fetch).findByHash({ md5: ['a0ee1ae78e3fe474485b2f4ae6ce6253', 'nada'], chartHash: ['curto'] });
    expect(s.calls[0]!.url).toBe(`${ENCORE_API}/search/advanced`);
    expect(s.calls[0]!.body).toEqual({ source: 'api', page: 1, per_page: 250, hash: 'a0ee1ae78e3fe474485b2f4ae6ce6253' });
    const none = script(json({ data: [] }));
    expect((await rejection(provider(none.fetch).findByHash({ md5: ['xyz'] }))).kind).toBe('bad-request');
    expect(none.calls).toHaveLength(0);
  });

  it('200 com JSON inválido ou formato errado vira erro "response"', async () => {
    expect((await rejection(provider(script(new Response('<html>', { status: 200 })).fetch).search('x'))).kind).toBe('response');
    expect((await rejection(provider(script(json({ ok: true })).fetch).search('x'))).kind).toBe('response');
  });
});

describe('EncoreProvider: erros e limites', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  it('503 com X-Search-Backoff-Ms: espera o tempo pedido e tenta de novo', async () => {
    const s = script(json({}, 503, { 'X-Search-Backoff-Ms': '4000' }), json(ttfaf));
    const p = provider(s.fetch).search('cult');
    await vi.advanceTimersByTimeAsync(3900);
    expect(s.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect((await p).charts).toHaveLength(12);
    expect(s.calls).toHaveLength(2);
  });

  it('503 com Retry-After em segundos também é respeitado', async () => {
    const s = script(json({}, 503, { 'Retry-After': '3' }), json(ttfaf));
    const p = provider(s.fetch).search('cult');
    await vi.advanceTimersByTimeAsync(2900);
    expect(s.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    await p;
    expect(s.calls).toHaveLength(2);
  });

  it('503 insistente: no máximo 2 novas tentativas, depois "busy" com horário sugerido', async () => {
    const s = script(json({}, 503));
    const p = rejection(provider(s.fetch).search('cult'));
    await vi.advanceTimersByTimeAsync(10_000);
    const e = await p;
    expect(e.kind).toBe('busy');
    expect(e.retryAt).not.toBeNull();
    expect(s.calls).toHaveLength(3);
  });

  it('503 pedindo espera longa demais não fica esperando', async () => {
    const s = script(json({}, 503, { 'Retry-After': '600' }));
    const e = await rejection(provider(s.fetch).search('cult'));
    expect(e.kind).toBe('busy');
    expect(e.retryAt).toBe(Date.now() + 600_000);
    expect(s.calls).toHaveLength(1);
  });

  it('429: não repete e pausa o provedor até o Retry-After', async () => {
    const s = script(json({}, 429, { 'Retry-After': '20' }), json(ttfaf));
    const enc = provider(s.fetch);
    const e = await rejection(enc.search('cult'));
    expect(e.kind).toBe('rate');
    expect(s.calls).toHaveLength(1);
    expect(enc.gate.pausedTill()).toBe(Date.now() + 20_000);
    const next = enc.search('cult');
    await vi.advanceTimersByTimeAsync(19_000);
    expect(s.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_100);
    await next;
    expect(s.calls).toHaveLength(2);
  });

  it('504: pede para mudar a busca e nunca repete', async () => {
    const s = script(json({}, 504));
    expect((await rejection(provider(s.fetch).search('a'))).kind).toBe('too-broad');
    expect(s.calls).toHaveLength(1);
  });

  it('400: mostra os erros devolvidos, sem repetir', async () => {
    const s = script(json({ errors: [{ message: 'per_page must be <= 250' }] }, 400));
    const e = await rejection(provider(s.fetch).search('a'));
    expect(e.kind).toBe('bad-request');
    expect(e.message).toContain('per_page must be <= 250');
    expect(s.calls).toHaveLength(1);
  });

  it('outros HTTP de erro: sem nova tentativa', async () => {
    for (const status of [403, 404, 500]) {
      const s = script(json({}, status));
      expect((await rejection(provider(s.fetch).search('a'))).kind).toBe('response');
      expect(s.calls).toHaveLength(1);
    }
  });

  it('rede caiu: tenta de novo com espera crescente e desiste depois de 3 tentativas', async () => {
    const ok = script(new TypeError('fetch failed'), json(ttfaf));
    const p1 = provider(ok.fetch).search('cult');
    await vi.advanceTimersByTimeAsync(1_100);
    expect((await p1).charts).toHaveLength(12);
    expect(ok.calls).toHaveLength(2);

    const down = script(new TypeError('fetch failed'));
    const p2 = rejection(provider(down.fetch).search('cult'));
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await p2).kind).toBe('network');
    expect(down.calls).toHaveLength(3);
  });

  it('tempo esgotado: erro "timeout" sem repetir', async () => {
    const s = script(named('TimeoutError'));
    expect((await rejection(provider(s.fetch).search('a'))).kind).toBe('timeout');
    expect(s.calls).toHaveLength(1);
  });

  it('cancelar: antes de sair, na fila ou durante o backoff', async () => {
    const pre = new AbortController();
    pre.abort();
    const s0 = script(json(ttfaf));
    expect((await rejection(provider(s0.fetch).search('a', { signal: pre.signal }))).kind).toBe('cancelled');
    expect(s0.calls).toHaveLength(0);

    const s = script(json({}, 503, { 'Retry-After': '5' }), json(ttfaf));
    const ac = new AbortController();
    const p = rejection(provider(s.fetch).search('a', { signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(1_000);
    ac.abort();
    expect((await p).kind).toBe('cancelled');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(s.calls).toHaveLength(1);
  });
});

describe('EncoreProvider: cache', () => {
  it('a mesma busca não volta à rede; "fresh" força e atualiza', async () => {
    const s = script(json(ttfaf));
    const enc = provider(s.fetch, { cache: new SearchCache() });
    await enc.search('cult');
    const again = await enc.search('  cult ');
    expect(again.charts).toHaveLength(12);
    expect(s.calls).toHaveLength(1);
    await enc.search('cult', { fresh: true });
    expect(s.calls).toHaveLength(2);
    await enc.search('cult', { page: 2 });
    expect(s.calls).toHaveLength(3);
  });

  it('erros não entram no cache', async () => {
    const s = script(json({}, 504), json(ttfaf));
    const enc = provider(s.fetch, { cache: new SearchCache() });
    await rejection(enc.search('cult'));
    await enc.search('cult');
    await enc.search('cult');
    expect(s.calls).toHaveLength(2);
  });

  it('em disco: sobrevive a uma nova instância, expira e pode ser limpo', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'ycs-cache-')), 'cache');
    const s = script(json(ttfaf));
    await provider(s.fetch, { cache: new SearchCache({ dir }) }).search('cult');
    expect(readdirSync(dir)).toHaveLength(1);
    await provider(s.fetch, { cache: new SearchCache({ dir }) }).search('cult');
    expect(s.calls).toHaveLength(1);

    await provider(s.fetch, { cache: new SearchCache({ dir, ttlMs: 0 }) }).search('cult');
    expect(s.calls).toHaveLength(2);

    expect(await new SearchCache({ dir }).clear()).toBe(1);
    expect(readdirSync(dir)).toHaveLength(0);
  });

  it('limites de tamanho: memória descarta as mais antigas; disco apaga as mais antigas', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'ycs-cache-')), 'cache');
    const c = new SearchCache({ dir, maxMemoryEntries: 2, maxDiskEntries: 2, maxEntryChars: 50 });
    const k = (n: number) => SearchCache.key('encore', '/search', n);
    for (let i = 0; i < 3; i++) await c.set(k(i), { i });
    expect(readdirSync(dir)).toHaveLength(2);
    await c.set(k(9), { big: 'x'.repeat(100) });
    expect(await c.get(k(9))).toBeUndefined();
    expect(await c.get('../../fora')).toBeUndefined();
  });
});

describe('RateGate', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
  };

  it('uma de cada vez, em ordem de chegada', async () => {
    const gate = new RateGate();
    const order: string[] = [];
    const first = deferred();
    const a = gate.run(async () => {
      order.push('a:start');
      await first.promise;
      order.push('a:end');
    });
    const b = gate.run(async () => void order.push('b'));
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(['a:start']);
    first.resolve();
    await Promise.all([a, b]);
    expect(order).toEqual(['a:start', 'a:end', 'b']);
  });

  it('orçamento por janela deslizante', async () => {
    const gate = new RateGate({ maxRequests: 2, windowMs: 1000 });
    const started: number[] = [];
    const t0 = Date.now();
    const jobs = [0, 1, 2].map(() => gate.run(async () => void started.push(Date.now() - t0)));
    await vi.advanceTimersByTimeAsync(999);
    expect(started).toEqual([0, 0]);
    await vi.advanceTimersByTimeAsync(1);
    await Promise.all(jobs);
    expect(started).toEqual([0, 0, 1000]);
  });

  it('pauseUntil segura a fila; cancelar remove da fila sem travar as próximas', async () => {
    const gate = new RateGate();
    gate.pauseUntil(Date.now() + 5000);
    const ran: string[] = [];
    const ac = new AbortController();
    const a = gate.run(async () => void ran.push('a'), ac.signal).catch((e: ChartSourceError) => e.kind);
    const b = gate.run(async () => void ran.push('b'));
    expect(gate.pending).toBe(2);
    ac.abort();
    expect(await a).toBe('cancelled');
    await vi.advanceTimersByTimeAsync(5000);
    await b;
    expect(ran).toEqual(['b']);
  });

  it('uma falha libera a vaga', async () => {
    const gate = new RateGate();
    await expect(gate.run(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    await expect(gate.run(async () => 1)).resolves.toBe(1);
  });
});

describe('auxiliares', () => {
  it('serverBackoffMs: segundos, data HTTP e o maior dos dois cabeçalhos', () => {
    const now = Date.parse('2026-12-12T12:00:00Z');
    expect(serverBackoffMs(new Headers({ 'Retry-After': '2' }), now)).toBe(2000);
    expect(serverBackoffMs(new Headers({ 'Retry-After': 'Sat, 12 Dec 2026 12:00:10 GMT' }), now)).toBe(10_000);
    expect(serverBackoffMs(new Headers({ 'Retry-After': '1', 'X-Search-Backoff-Ms': '2500' }), now)).toBe(2500);
    expect(serverBackoffMs(new Headers({ 'Retry-After': 'logo' }), now)).toBeNull();
    expect(serverBackoffMs(new Headers(), now)).toBeNull();
  });

  it('badRequestDetails lê formatos variados e limita a 3 itens', () => {
    expect(badRequestDetails({ errors: ['a', 'b', 'c', 'd'] })).toEqual(['a', 'b', 'c']);
    expect(badRequestDetails({ error: { message: 'm' } })).toEqual(['m']);
    expect(badRequestDetails(null)).toEqual([]);
  });

  it('RhythmVerse: só a página do site e o texto para copiar, sem rich text', () => {
    expect(rhythmVerseLink({ title: '<b>Cult of Personality</b>', artist: 'Living Colour' })).toEqual({ url: RHYTHMVERSE_SONGS_PAGE, copyText: 'Living Colour - Cult of Personality' });
    expect(rhythmVerseLink({ title: 'Song', artist: '' }).copyText).toBe('Song');
  });
});
