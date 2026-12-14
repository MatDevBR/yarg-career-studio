/**
 * SteamGridDB SIMULADO, só para testes e para o modo de captura (verificação visual sem rede e
 * sem chave real). Responde no formato do cliente oficial; os dados são fictícios.
 */
import { gradientPng } from '../ai/providers/fake.ts';
import { SGDB_API_BASE, type FetchLike } from './steamGridDb.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function fakeSteamGridDbFetch(opts: { acceptKey?: string } = {}): FetchLike {
  return async (url, init) => {
    if (url.startsWith('https://img.example.invalid/')) {
      const seed = Number(url.split('/').pop()?.replace(/\D/g, '') || 1);
      return new Response(Buffer.from(gradientPng(60, 90, seed * 2654435761)), { status: 200, headers: { 'content-type': 'image/png' } });
    }
    if (!url.startsWith(SGDB_API_BASE)) return new Response('not found', { status: 404 });
    const auth = init.headers['Authorization'] ?? '';
    if (opts.acceptKey && auth !== `Bearer ${opts.acceptKey}`) return json({ success: false, errors: ['unauthorized'] }, 401);
    const path = url.slice(SGDB_API_BASE.length).split('?')[0]!;
    if (path.startsWith('/search/autocomplete/')) {
      const term = decodeURIComponent(path.slice('/search/autocomplete/'.length));
      // Um caso sem nome igual, para exercitar o aviso "confira" da busca automática.
      if (term === 'Stage Tour') return json({ success: true, data: [{ id: 103, name: 'Stage Tour: Encore Edition', types: [], verified: false }] });
      return json({
        success: true,
        data: [
          { id: 101, name: term, types: ['egs'], verified: true, release_date: 1193011200 },
          { id: 102, name: `${term} (Mobile)`, types: [], verified: false },
        ],
      });
    }
    const m = /^\/grids\/game\/(\d+)$/.exec(path);
    if (m) {
      const game = Number(m[1]);
      const data = Array.from({ length: 6 }, (_, i) => ({
        id: game * 100 + i,
        score: 10 - i,
        style: i % 2 ? 'alternate' : 'material',
        url: `https://img.example.invalid/grid/${game * 100 + i}.png`,
        thumb: `https://img.example.invalid/thumb/${game * 100 + i}.png`,
        width: 600,
        height: 900,
        nsfw: false,
        humor: false,
        mime: 'image/png',
        upvotes: 5 - (i % 3),
        downvotes: 0,
        author: { name: `artista${i + 1}` },
      }));
      return json({ success: true, data });
    }
    return json({ success: false }, 404);
  };
}
