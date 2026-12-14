import { describe, expect, it, beforeAll, beforeEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setLocale } from '@ycs/core';
import { Studio } from '../studio.ts';
import { MemorySecretStore } from '../ai/secrets.ts';
import { gradientPng } from '../ai/providers/index.ts';
import { parseGames, parseGrids, SGDB_API_BASE, SteamGridDbClient, yearFromReleaseDate, type FetchLike } from './steamGridDb.ts';
import { fakeSteamGridDbFetch } from './steamGridDbFake.ts';
import { pickGame, SGDB_SECRET } from './coverSearch.ts';

const CATALOG = join(import.meta.dirname, '..', '..', '..', '..', 'catalog', 'games');
const KEY = 'sgdb-test-key-0123456789abcdef';

type Call = { url: string; headers: Record<string, string> };

/** fetch falso que grava as chamadas e devolve a resposta escolhida. */
function recorder(respond: (url: string) => Response | Promise<Response>): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers });
      return respond(url);
    },
  };
}

const ok = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200 });
const grid = (over: Record<string, unknown> = {}) => ({
  id: 1,
  score: 0,
  style: 'alternate',
  url: 'https://cdn.example.invalid/grid/1.png',
  thumb: 'https://cdn.example.invalid/thumb/1.png',
  width: 600,
  height: 900,
  upvotes: 0,
  downvotes: 0,
  author: { name: 'alguém', steam64: '1', avatar: 'https://x.invalid/a.png' },
  ...over,
});

describe('SteamGridDbClient (fetch simulado, sem rede)', () => {
  beforeAll(() => setLocale('pt-BR'));

  it('busca com Bearer e o termo codificado na URL', async () => {
    const r = recorder(() => ok([{ id: 7, name: 'Guitar Hero III: Legends of Rock', types: ['steam'], verified: true, release_date: 1193011200 }]));
    const games = await new SteamGridDbClient(KEY, r.fetch).searchGames('  Guitar Hero III: Legends/Rock ');
    expect(r.calls[0]!.url).toBe(`${SGDB_API_BASE}/search/autocomplete/Guitar%20Hero%20III%3A%20Legends%2FRock`);
    expect(r.calls[0]!.headers['Authorization']).toBe(`Bearer ${KEY}`);
    expect(games).toEqual([{ id: 7, name: 'Guitar Hero III: Legends of Rock', year: 2007, verified: true, types: ['steam'] }]);
  });

  it('pede só capas em retrato, PNG/JPEG, sem nsfw e humor', async () => {
    const r = recorder(() => ok([]));
    await new SteamGridDbClient(KEY, r.fetch).grids(5);
    expect(r.calls[0]!.url).toBe(`${SGDB_API_BASE}/grids/game/5?dimensions=600x900,342x482,660x930&mimes=image%2Fpng,image%2Fjpeg&nsfw=false&humor=false`);
  });

  it('parse tolera campos faltando e filtra retrato, https, nsfw/humor e mime', () => {
    const list = parseGrids([
      grid({ id: 1, score: 3 }),
      grid({ id: 2, width: 920, height: 430 }), // paisagem
      grid({ id: 3, url: 'http://cdn.example.invalid/x.png' }), // sem https
      grid({ id: 4, nsfw: true }),
      grid({ id: 5, humor: true }),
      grid({ id: 6, mime: 'image/webp' }),
      grid({ id: 7, score: 9, style: ['material'], thumb: undefined, author: undefined, upvotes: undefined }),
      { id: 'x' },
      null,
    ]);
    expect(list.map((g) => g.id)).toEqual([7, 1]);
    expect(list[0]).toMatchObject({ style: 'material', author: null, upvotes: 0, thumb: 'https://cdn.example.invalid/grid/1.png' });
  });

  it('ordena por pontuação e votos e limita a 24', () => {
    const many = Array.from({ length: 30 }, (_, i) => grid({ id: i + 1, score: i % 3, upvotes: i }));
    const list = parseGrids(many);
    expect(list).toHaveLength(24);
    expect(list[0]!.score).toBe(2);
    expect(list[0]!.upvotes).toBeGreaterThan(list[1]!.upvotes);
  });

  it('jogos: ignora itens inválidos; ano só com timestamp plausível', () => {
    expect(parseGames([{ id: 1, name: 'A' }, { id: -1, name: 'B' }, { name: 'C' }, { id: 2, name: '' }]).map((g) => g.id)).toEqual([1]);
    expect(yearFromReleaseDate(1193011200)).toBe(2007);
    expect(yearFromReleaseDate(1193011200000)).toBeNull(); // milissegundos: unidade não documentada
    expect(yearFromReleaseDate('2007')).toBeNull();
    expect(() => parseGames({})).toThrow(/inesperado/);
  });

  it('erros viram mensagens claras e nunca contêm a chave', async () => {
    const cases: [() => Response | never, RegExp][] = [
      [() => new Response('x', { status: 401 }), /recusou a chave/],
      [() => new Response('x', { status: 429 }), /Muitas requisições/],
      [() => new Response('x', { status: 500 }), /HTTP 500/],
      [() => new Response('não é json', { status: 200 }), /inesperado/],
      [() => new Response(JSON.stringify({ success: false }), { status: 200 }), /inesperado/],
      [() => { throw new TypeError('fetch failed ' + KEY); }, /Sem conexão/],
      [() => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }, /demorou/],
    ];
    for (const [respond, re] of cases) {
      const err = await new SteamGridDbClient(KEY, recorder(respond).fetch).searchGames('x').catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toMatch(re);
      expect((err as Error).message).not.toContain(KEY);
    }
  });

  it('download: só https, só PNG/JPEG (WebP só em miniatura) e limite de tamanho', async () => {
    const png = gradientPng(6, 9, 1);
    const webp = new TextEncoder().encode('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ');
    const gif = new TextEncoder().encode('GIF89a..........');
    const serve = (b: Uint8Array, headers: Record<string, string> = {}) => recorder(() => new Response(Buffer.from(b), { status: 200, headers })).fetch;
    const c = (f: FetchLike) => new SteamGridDbClient(KEY, f);
    expect((await c(serve(png)).download('https://cdn.example.invalid/a.png', { maxBytes: 1e6 })).mime).toBe('image/png');
    await expect(c(serve(png)).download('http://cdn.example.invalid/a.png', { maxBytes: 1e6 })).rejects.toThrow(/inválido/);
    await expect(c(serve(png)).download('file:///C:/x.png', { maxBytes: 1e6 })).rejects.toThrow(/inválido/);
    await expect(c(serve(webp)).download('https://cdn.example.invalid/a.webp', { maxBytes: 1e6 })).rejects.toThrow(/PNG nem JPEG/);
    expect((await c(serve(webp)).download('https://cdn.example.invalid/a.webp', { maxBytes: 1e6, allowWebp: true })).mime).toBe('image/webp');
    await expect(c(serve(gif)).download('https://cdn.example.invalid/a.gif', { maxBytes: 1e6, allowWebp: true })).rejects.toThrow(/PNG nem JPEG/);
    await expect(c(serve(png)).download('https://cdn.example.invalid/a.png', { maxBytes: 10 })).rejects.toThrow(/grande demais/);
    await expect(c(serve(png, { 'content-length': '999999999' })).download('https://cdn.example.invalid/a.png', { maxBytes: 1e6 })).rejects.toThrow(/grande demais/);
    // A chave não vai para o CDN da imagem.
    const r = recorder(() => new Response(Buffer.from(png), { status: 200 }));
    await c(r.fetch).download('https://cdn.example.invalid/a.png', { maxBytes: 1e6 });
    expect(r.calls[0]!.headers['Authorization']).toBeUndefined();
  });
});

describe('CoverSearchService no Studio (SteamGridDB simulado)', () => {
  let root: string;
  let studio: Studio;
  let secrets: MemorySecretStore;

  beforeEach(async () => {
    setLocale('pt-BR');
    root = mkdtempSync(join(tmpdir(), 'ycs-covers-'));
    secrets = new MemorySecretStore();
    studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, catalogDir: CATALOG, secrets, coverFetch: fakeSteamGridDbFetch({ acceptKey: KEY }) });
  });

  it('sem chave: status vazio e busca recusada com orientação', async () => {
    expect(await studio.covers.status()).toMatchObject({ secureStorage: true, configured: false, hint: null, keyPage: 'https://www.steamgriddb.com/profile/preferences' });
    await expect(studio.covers.search('Guitar Hero')).rejects.toThrow(/Configure sua chave/);
    expect((await studio.covers.test()).ok).toBe(false);
  });

  it('chave: valida formato, mostra só a dica e nunca devolve a chave', async () => {
    await expect(studio.covers.setKey('curta')).rejects.toThrow(/curta/);
    await expect(studio.covers.setKey('tem espaço no meio')).rejects.toThrow(/espaços/);
    const st = await studio.covers.setKey(`  ${KEY}  `);
    expect(st).toMatchObject({ configured: true, hint: '••••cdef' });
    expect(JSON.stringify(st)).not.toContain(KEY);
    expect(await secrets.get(SGDB_SECRET)).toBe(KEY);
    expect(await studio.covers.test()).toEqual({ ok: true, error: null });
    await studio.covers.removeKey();
    expect((await studio.covers.status()).configured).toBe(false);
  });

  it('chave errada: teste falha com mensagem clara', async () => {
    await studio.covers.setKey('outra-chave-qualquer-123');
    const r = await studio.covers.test();
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/recusou a chave/);
  });

  it('sem armazenamento seguro a chave não é salva', async () => {
    const s2 = await Studio.open(mkdtempSync(join(tmpdir(), 'ycs-covers-')), { secrets: new MemorySecretStore(false), coverFetch: fakeSteamGridDbFetch() });
    await expect(s2.covers.setKey(KEY)).rejects.toThrow(/armazenamento seguro/);
  });

  it('busca → capas com miniaturas → aplicar grava capa e crédito; importar/remover apagam o crédito', async () => {
    await studio.covers.setKey(KEY);
    const games = await studio.covers.search('Guitar Hero III');
    expect(games[0]).toEqual({ id: 101, name: 'Guitar Hero III', year: 2007, verified: true });
    const options = await studio.covers.grids(101);
    expect(options).toHaveLength(6);
    expect(options[0]!.thumbData).toMatch(/^data:image\/png;base64,/);
    expect(options[0]!.author).toBe('artista1');

    await studio.covers.apply({ templateId: 'gh3-legends-of-rock', gameId: 101, gameName: 'Guitar Hero III', gridId: options[1]!.gridId }, () => new Date('2026-12-12T10:00:00Z'));
    const d = studio.catalog.detail('gh3-legends-of-rock');
    expect(d.coverUrl).toMatch(/^ycs-media:\/\/catalog\/gh3-legends-of-rock/);
    expect(d.coverCredit).toEqual({ source: 'steamgriddb', sgdbGameId: 101, sgdbGameName: 'Guitar Hero III', gridId: 10101, author: 'artista2', url: 'https://img.example.invalid/grid/10101.png', appliedAt: '2026-12-12T10:00:00.000Z' });
    const creditFile = join(root, 'catalog', 'art', 'gh3-legends-of-rock.json');
    expect(readFileSync(creditFile, 'utf8')).not.toContain(KEY);

    // Importação manual substitui a capa e apaga o crédito.
    await studio.catalog.setCover('gh3-legends-of-rock', gradientPng(30, 45, 3));
    expect(studio.catalog.detail('gh3-legends-of-rock').coverCredit).toBeNull();
    expect(existsSync(creditFile)).toBe(false);

    await studio.covers.apply({ templateId: 'gh3-legends-of-rock', gameId: 101, gameName: 'Guitar Hero III', gridId: 10100 });
    expect(studio.catalog.detail('gh3-legends-of-rock').coverCredit?.gridId).toBe(10100);
    await studio.catalog.removeCover('gh3-legends-of-rock');
    expect(studio.catalog.detail('gh3-legends-of-rock').coverCredit).toBeNull();
    expect(existsSync(creditFile)).toBe(false);
  });

  it('aplicar: só ids vindos da API (sem cache busca de novo); id inexistente ou jogo fora do catálogo falham', async () => {
    await studio.covers.setKey(KEY);
    // Sem ter listado antes: o serviço consulta o SteamGridDB de novo.
    await studio.covers.apply({ templateId: 'rock-band', gameId: 202, gameName: 'Rock Band', gridId: 20203 });
    expect(studio.catalog.detail('rock-band').coverCredit?.url).toBe('https://img.example.invalid/grid/20203.png');
    await expect(studio.covers.apply({ templateId: 'rock-band', gameId: 202, gameName: 'Rock Band', gridId: 999 })).rejects.toThrow(/não está mais disponível/);
    await expect(studio.covers.apply({ templateId: 'nao-existe', gameId: 202, gameName: 'x', gridId: 20203 })).rejects.toThrow(/não encontrado no catálogo/);
  });

  it('crédito malformado no disco é ignorado', async () => {
    await studio.catalog.setCover('stage-tour', gradientPng(30, 45, 3), { source: 'steamgriddb', sgdbGameId: 1, sgdbGameName: 'x', gridId: 2, author: null, url: 'https://a.invalid/x.png', appliedAt: '' });
    expect(studio.catalog.detail('stage-tour').coverCredit?.gridId).toBe(2);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(root, 'catalog', 'art', 'stage-tour.json'), JSON.stringify({ source: 'steamgriddb', sgdbGameId: 1, gridId: 2, url: 'javascript:alert(1)' }));
    expect(studio.catalog.detail('stage-tour').coverCredit).toBeNull();
  });
});

describe('Busca automática de capas', () => {
  const game = (id: number, name: string, verified = false) => ({ id, name, year: null, verified, types: [] });

  it('pickGame: nome igual (verificado primeiro, ignora maiúsculas, ™, "The"); senão o primeiro, sem exact', () => {
    const r = [game(1, 'Guitar Hero III: Legends of Rock (Mobile)'), game(2, 'guitar hero iii legends of rock™'), game(3, 'Guitar Hero III: Legends of Rock', true)];
    expect(pickGame(r, ['Guitar Hero III: Legends of Rock', 'GH3'])).toEqual({ game: r[2], exact: true });
    expect(pickGame([game(4, 'The Beatles: Rock Band')], ['Beatles: Rock Band'])?.exact).toBe(true);
    expect(pickGame([game(5, 'Rock Band 4'), game(6, 'Rock Band 3')], ['Rock Band'])).toEqual({ game: game(5, 'Rock Band 4'), exact: false });
    expect(pickGame([], ['x'])).toBeNull();
  });

  /** SteamGridDB simulado com casos especiais por termo buscado. */
  function special(base: FetchLike, counter: { search: number }): FetchLike {
    return async (url, init) => {
      if (url.includes('/search/autocomplete/')) {
        counter.search++;
        const term = decodeURIComponent(url.split('/search/autocomplete/')[1]!);
        if (term === 'Stage Tour') return ok([]);
        if (term === 'Rock Band') return ok([{ id: 55, name: 'Rock Band 4' }, { id: 56, name: 'Rock Band 3' }]);
      }
      return base(url, init);
    };
  }

  let root: string;
  let studio: Studio;
  const counter = { search: 0 };

  beforeEach(async () => {
    setLocale('pt-BR');
    counter.search = 0;
    root = mkdtempSync(join(tmpdir(), 'ycs-autocovers-'));
    studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, catalogDir: CATALOG, secrets: new MemorySecretStore(), coverFetch: special(fakeSteamGridDbFetch({ acceptKey: KEY }), counter) });
  });

  it('sem chave não roda nem acessa a rede', async () => {
    expect(await studio.covers.autoFill()).toEqual({ ran: false, applied: [], notFound: [], error: null });
    expect(counter.search).toBe(0);
    expect((await studio.covers.status()).autoEnabled).toBe(true);
  });

  it('preenche só os jogos sem capa; nome diferente vira "confira"; sem resultado não é buscado de novo', async () => {
    await studio.covers.setKey(KEY);
    await studio.catalog.setCover('gh-metallica', gradientPng(30, 45, 9)); // capa importada: não pode ser trocada
    const all = studio.catalog.list().games.map((g) => g.id);
    expect(all.length).toBeGreaterThan(5);
    const r = await studio.covers.autoFill(() => new Date('2026-12-12T12:00:00Z'));
    expect(r.ran).toBe(true);
    expect(r.error).toBeNull();
    expect(r.applied.map((a) => a.templateId).sort()).toEqual(all.filter((id) => id !== 'gh-metallica' && id !== 'stage-tour').sort());
    expect(r.applied.find((a) => a.templateId === 'rock-band')).toMatchObject({ exactMatch: false, sgdbGameName: 'Rock Band 4' });
    expect(r.applied.find((a) => a.templateId === 'gh3-legends-of-rock')!.exactMatch).toBe(true);
    expect(r.notFound).toEqual([{ templateId: 'stage-tour', title: 'Stage Tour' }]);
    expect(studio.catalog.detail('gh-metallica').coverCredit).toBeNull();
    expect(studio.catalog.detail('rock-band').coverCredit).toMatchObject({ auto: true, exactMatch: false, sgdbGameId: 55, gridId: 5500 });
    expect(counter.search).toBe(all.length - 1);

    // Segunda vez: nada a fazer (sem nova consulta, nem para o Stage Tour sem resultado).
    expect((await studio.covers.autoFill()).ran).toBe(false);
    expect(counter.search).toBe(all.length - 1);

    // Capa removida pelo usuário não volta sozinha; escolher manualmente libera o jogo de novo.
    await studio.covers.removeCover('rock-band');
    expect((await studio.covers.autoFill()).ran).toBe(false);
    expect(studio.catalog.detail('rock-band').coverUrl).toBeNull();
    await studio.covers.apply({ templateId: 'rock-band', gameId: 56, gameName: 'Rock Band 3', gridId: 5601 });
    expect(studio.catalog.detail('rock-band').coverCredit).toMatchObject({ gridId: 5601 });
    expect(studio.catalog.detail('rock-band').coverCredit?.auto).toBeUndefined();

    // Religar a busca automática tenta de novo os jogos sem resultado (mas não os removidos).
    await studio.covers.removeCover('gh3-legends-of-rock');
    await studio.covers.setAuto(false);
    expect((await studio.covers.autoFill()).ran).toBe(false);
    await studio.covers.setAuto(true);
    const again = await studio.covers.autoFill();
    expect(again.ran).toBe(true);
    expect(again.notFound.map((n) => n.templateId)).toEqual(['stage-tour']);
    expect(studio.catalog.detail('gh3-legends-of-rock').coverUrl).toBeNull();
  });

  it('chave recusada interrompe com erro e não marca jogos como sem resultado', async () => {
    await studio.covers.setKey('chave-errada-123456');
    const r = await studio.covers.autoFill();
    expect(r.ran).toBe(true);
    expect(r.error).toMatch(/recusou a chave/);
    expect(r.applied).toEqual([]);
    expect(counter.search).toBe(1);
    await studio.covers.setKey(KEY);
    expect((await studio.covers.autoFill()).applied.length).toBe(studio.catalog.list().games.length - 1); // todos menos o Stage Tour
  });

  it('a preferência fica salva no disco', async () => {
    await studio.covers.setAuto(false);
    const s2 = await Studio.open(root, { catalogDir: CATALOG, secrets: new MemorySecretStore() });
    expect((await s2.covers.status()).autoEnabled).toBe(false);
  });
});
