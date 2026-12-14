/**
 * Encore SIMULADO, só para o modo de captura (verificação visual sem rede). Nada aqui é real:
 * charters fictícios, hashes gerados e .sng sintéticos de poucos bytes (sem música).
 *
 * A busca simulada recebe só o texto; para gerar resultados coerentes, o serviço informa antes
 * qual música está sendo procurada (`setWant`).
 */
import { createHash } from 'node:crypto';
import { buildSyntheticSng, type ChartWant } from '@ycs/core';
import type { PostFetch } from './provider.ts';
import type { GetFetch } from './installer.ts';

const md5 = (s: string) => createHash('md5').update(s).digest('hex');
const DIFFS = ['easy', 'medium', 'hard', 'expert'];
const counts = (instruments: string[], diffs = DIFFS) => instruments.flatMap((instrument) => diffs.map((difficulty, i) => ({ instrument, difficulty, count: 200 + i * 150 })));

export interface FakeEncore {
  apiFetch: PostFetch;
  fileFetch: GetFetch;
  setWant(want: ChartWant): void;
}

export function fakeEncore(): FakeEncore {
  let want: ChartWant | null = null;
  const files = new Map<string, { name: string; artist: string; charter: string }>();

  const item = (n: number, name: string, artist: string, charter: string, extra: Record<string, unknown>, notes: Record<string, unknown>) => {
    const hash = md5(`${n}|${name}|${artist}|${charter}`);
    files.set(hash, { name, artist, charter });
    return {
      chartId: 900000 + (parseInt(hash.slice(0, 6), 16) % 90000) + n,
      md5: hash,
      name,
      artist,
      charter,
      album: null,
      year: '2007',
      song_length: 215000 + n * 9000,
      hasVideoBackground: false,
      modifiedTime: `2026-0${(n % 9) + 1}-10T12:00:00Z`,
      ...extra,
      notesData: { drumType: null, hasVocals: false, ...notes },
    };
  };

  const apiFetch: PostFetch = async (url, init) => {
    const w = want;
    const title = w?.title ?? 'Song';
    const artist = w?.artist || 'Artist';
    const pack = w?.originHints?.packNames[0] ?? null;
    const icon = w?.originHints?.icons[0] ?? null;
    const data = [
      item(1, title, artist, 'Charter Exemplo', { icon, packName: pack }, { instruments: ['guitar', 'bass', 'drums'], drumType: 1, hasVocals: true, noteCounts: counts(['guitar', 'bass', 'drums']) }),
      item(2, title, artist, 'Outro Charter', { hasVideoBackground: true, icon: 'custom', packName: 'Pacote da Comunidade' }, { instruments: ['guitar', 'bass', 'drums', 'keys'], drumType: 0, hasVocals: true, noteCounts: counts(['guitar', 'bass', 'drums', 'keys']) }),
      item(3, `${title} (Live)`, artist, 'Charter Ao Vivo', {}, { instruments: ['guitar'], noteCounts: counts(['guitar'], ['expert']) }),
      item(4, title, 'Banda Cover', 'Charter Cover', {}, { instruments: ['guitar', 'drums'], drumType: 2, noteCounts: counts(['guitar', 'drums']) }),
      item(5, title, artist, 'Só Teclado', {}, { instruments: ['keys'], noteCounts: counts(['keys']) }),
    ];
    if (url.endsWith('/search/advanced')) {
      // Busca por hash (campanhas compartilhadas): só os itens com o md5 pedido.
      const body = JSON.parse(init.body) as { hash?: string };
      const wanted = new Set(String(body.hash ?? '').split(/[\s,]+/).filter(Boolean));
      const hits = data.filter((d) => wanted.has(d.md5));
      return new Response(JSON.stringify({ found: hits.length, out_of: 12345, page: 1, data: hits }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ found: data.length, out_of: 12345, page: 1, data }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const fileFetch: GetFetch = async (url) => {
    const hash = /\/([a-f0-9]{32})(?:_novideo)?\.sng$/.exec(url)?.[1] ?? '';
    const meta = files.get(hash) ?? { name: 'Song', artist: 'Artist', charter: 'Charter' };
    const bytes = buildSyntheticSng({ metadata: { ...meta, icon: 'captura' } });
    // Simula um download em pedaços para a barra de progresso aparecer.
    const body = new ReadableStream<Uint8Array>({
      async start(ctrl) {
        for (let i = 0; i < bytes.length; i += 16) {
          ctrl.enqueue(bytes.subarray(i, i + 16));
          await new Promise((r) => setTimeout(r, 40));
        }
        ctrl.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'content-length': String(bytes.length) } });
  };

  return { apiFetch, fileFetch, setWant: (w) => (want = w) };
}
