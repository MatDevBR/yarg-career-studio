import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { encoreChart, encoreHashBody, encoreSearchBody, parseEncoreResponse } from './encore.ts';
import { instrumentSupport, preselect, rankCharts, versionMarkers } from './rank.ts';
import { OwnedIndex } from './owned.ts';
import { searchText, wantFromTemplateSong, wantFromTuple } from './want.ts';
import type { ChartWant, RemoteChart } from './types.ts';
import type { TemplateSong } from '../catalog/template.ts';

// Respostas reais da API v1 (dez/2026), reduzidas aos metadados usados (sem arquivos de áudio).
const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const page = (name: string) => parseEncoreResponse(JSON.parse(readFileSync(join(FIX, `${name}.json`), 'utf8')));
const cult = page('encore-cult').charts;
const ttfaf = page('encore-ttfaf').charts;
const byId = (list: RemoteChart[], id: number) => list.find((c) => c.chartId === id)!;

describe('Encore: requisições', () => {
  it('monta a busca geral com source "api" e limites da documentação', () => {
    expect(encoreSearchBody('  cult   of personality  ')).toEqual({ search: 'cult of personality', page: 1, per_page: 25, source: 'api' });
    const many = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
    expect(encoreSearchBody(many).search.split(' ')).toHaveLength(40);
    expect(encoreSearchBody('x', 0, 999)).toMatchObject({ page: 1, per_page: 250 });
    expect(encoreSearchBody('x'.repeat(1500)).search.length).toBe(1000);
  });

  it('busca por hash só envia hashes válidos', () => {
    const ok = 'a0ee1ae78e3fe474485b2f4ae6ce6253';
    expect(encoreHashBody({ md5: [ok, 'nope', 'A0EE1AE78E3FE474485B2F4AE6CE6253'] })).toEqual({ source: 'api', page: 1, per_page: 250, hash: ok });
    expect(encoreHashBody({ md5: ['x'] })).toEqual({ source: 'api', page: 1, per_page: 250 });
  });
});

describe('Encore: leitura das respostas', () => {
  it('remove a chart repetida na mesma página (visto em resposta real)', () => {
    const p = page('encore-ttfaf');
    expect(p.charts.filter((c) => c.chartId === 372561)).toHaveLength(1);
    expect(p.charts).toHaveLength(12);
  });

  it('gera os endereços documentados e lê trilhas, bateria e origem', () => {
    const c = byId(cult, 593386);
    expect(c.downloadUrl).toBe('https://files.enchor.us/a0ee1ae78e3fe474485b2f4ae6ce6253.sng');
    expect(c.pageUrl).toBe('https://www.enchor.us/chart/a0ee1ae78e3fe474485b2f4ae6ce6253');
    expect(c.albumArtUrl).toBe('https://files.enchor.us/cf594c2e0b0471e40934ad325c4e5bef.jpg');
    expect(c.downloadNoVideoUrl).toBeNull();
    expect(c.tracks.guitar).toEqual(['easy', 'medium', 'hard', 'expert']);
    expect(c.tracks.drums).toEqual(['expert']);
    expect(c.drumType).toBe('fourLanePro');
    expect(c.year).toBe(1988);
    expect(byId(cult, 372258).origin).toEqual({ icon: 'gh3', packName: 'Guitar Hero III - Legends of Rock' });
    expect(byId(cult, 358445).drumType).toBe('fiveLane');
    expect(byId(cult, 372258).intensity['guitar']).toBeUndefined(); // diff_guitar = -1: sem trilha
  });

  it('descarta itens sem chartId/md5 válidos e rejeita respostas fora do formato', () => {
    expect(() => parseEncoreResponse({ nope: 1 })).toThrow();
    const p = parseEncoreResponse({ found: 2, data: [{ chartId: 1, md5: 'x' }, { name: 'sem id' }, null] });
    expect(p.charts).toHaveLength(0);
    expect(p.skipped).toBe(3);
  });

  it('cópia sem vídeo só existe quando a chart tem vídeo', () => {
    const c = encoreChart({ chartId: 5, md5: 'a'.repeat(32), name: 'X', artist: 'Y', hasVideoBackground: true })!;
    expect(c.downloadNoVideoUrl).toBe(`https://files.enchor.us/${'a'.repeat(32)}_novideo.sng`);
  });
});

const want = (over: Partial<ChartWant> = {}): ChartWant => ({ title: 'Cult of Personality', artist: 'Living Colour', instrument: 'guitar', ...over });

describe('Ranking', () => {
  it('guitarra: exclui charts sem guitarra de 5 trastes e põe uma exata no topo com confiança alta', () => {
    const r = rankCharts(want(), cult);
    const excludedIds = r.excluded.map((e) => e.chart.chartId);
    expect(excludedIds).toContain(414642); // GH TV: só guitarghl
    expect(excludedIds).toContain(329855); // GH3 Convert: guitarghl + baixo
    expect(r.ranked.every((x) => x.support === 'yes')).toBe(true);
    expect(r.ranked[0]!.confidence).toBe('high');
    expect(preselect(r)).toBe(r.ranked[0]);
  });

  it('versões diferentes (Extended, Original Version, 2007 Recording) nunca ficam com confiança alta', () => {
    const r = rankCharts(want(), cult);
    for (const id of [392413, 385883, 385884]) {
      const x = r.ranked.find((y) => y.chart.chartId === id)!;
      expect(x.confidence).not.toBe('high');
      expect(x.markers.length).toBeGreaterThan(0);
    }
    const exact = r.ranked.filter((x) => x.confidence === 'high').map((x) => x.chart.chartId);
    expect(exact).not.toContain(392413);
  });

  it('origem do jogo: sempre sinalizada, nunca soma pontos', () => {
    const hints = { icons: ['gh3'], packNames: ['Guitar Hero III - Legends of Rock'] };
    const withHints = rankCharts(want({ originHints: hints }), cult);
    const gh3 = withHints.ranked.find((x) => x.chart.chartId === 372258)!;
    expect(gh3.originMatch).toBe(true);
    expect(gh3.reasons.join(' ')).toMatch(/gh3/);
    const plain = rankCharts(want(), cult).ranked.find((x) => x.chart.chartId === 372258)!;
    expect(plain.originMatch).toBe(false);
    expect(gh3.score).toBe(plain.score);
  });

  it('bateria: nunca sugere chart só de guitarra; 5 peças fica como desconhecido', () => {
    const r = rankCharts(want({ instrument: 'drums' }), cult);
    expect(r.ranked.every((x) => (x.chart.tracks.drums?.length ?? 0) > 0)).toBe(true);
    expect(r.excluded.map((e) => e.chart.chartId)).toContain(372258); // GH3: guitarra e baixo
    const five = r.ranked.find((x) => x.chart.chartId === 358445)!;
    expect(five.support).toBe('unknown');
    expect(five.confidence).not.toBe('high');
  });

  it('Pro Drums exige marcações de pratos; sem elas fica desconhecido', () => {
    const pro = byId(cult, 593386);
    expect(instrumentSupport(pro, 'pro-drums').support).toBe('yes');
    const plain: RemoteChart = { ...pro, drumType: 'fourLane' };
    expect(instrumentSupport(plain, 'pro-drums').support).toBe('unknown');
    expect(instrumentSupport({ ...pro, tracks: { guitar: ['expert'] } }, 'pro-drums').support).toBe('no');
  });

  it('vocal, harmonias e Pro Keys: o que a fonte não informa nunca é confirmado', () => {
    const gh3 = byId(cult, 372258);
    expect(instrumentSupport(gh3, 'vocals').support).toBe('no');
    expect(instrumentSupport(byId(cult, 348249), 'vocals').support).toBe('yes');
    expect(instrumentSupport(byId(cult, 348249), 'harmonies').support).toBe('unknown');
    expect(instrumentSupport(byId(cult, 348249), 'pro-keys').support).toBe('unknown');
    const r = rankCharts(want({ instrument: 'pro-keys' }), cult);
    expect(r.ranked.some((x) => x.confidence === 'high')).toBe(false);
  });

  it('cover de outro artista fica com confiança baixa e explica o motivo', () => {
    const r = rankCharts({ title: 'Through the Fire and Flames', artist: 'DragonForce', instrument: 'guitar' }, ttfaf);
    const cover = r.ranked.find((x) => x.chart.chartId === 434614)!;
    expect(cover.confidence).toBe('low');
    expect(cover.markers).toContain('cover');
    expect(r.ranked[0]!.confidence).toBe('high');
    expect(r.ranked[0]!.chart.artist.toLowerCase()).toBe('dragonforce');
  });

  it('versão pedida (Live) favorece a chart ao vivo e tira a confiança alta das de estúdio', () => {
    const r = rankCharts({ title: 'Through the Fire and Flames', artist: 'DragonForce', version: 'Live', instrument: 'guitar' }, ttfaf);
    expect(r.ranked[0]!.chart.chartId).toBe(372561);
    // Só a versão ao vivo é exata; as de estúdio pedem confirmação.
    expect(r.ranked.filter((x) => x.confidence === 'high').map((x) => x.chart.chartId)).toEqual([372561]);
    expect(r.ranked.find((x) => x.chart.chartId === 593417)!.reasons.join(' ')).toMatch(/Live/);
  });

  it('títulos diferentes ficam fora do ranking', () => {
    const r = rankCharts({ title: 'Paint It Black', artist: 'The Rolling Stones', instrument: 'guitar' }, cult);
    expect(r.ranked).toHaveLength(0);
    expect(r.excluded).toHaveLength(cult.length);
  });

  it('marcadores de versão', () => {
    expect(versionMarkers('Cult of Personality (2007 Recording)')).toEqual(['rerecording']);
    expect(versionMarkers('Song (2x Bass Pedal) [Live]')).toEqual(expect.arrayContaining(['2x', 'live']));
    expect(versionMarkers('Song - Remastered 2011')).toEqual(['remaster']);
    expect(versionMarkers('Live and Let Die')).toEqual([]);
  });
});

describe('Já tenho', () => {
  it('compara sem rich text e distingue mesma chart, outra versão e já instalada', () => {
    const idx = new OwnedIndex(
      [{ name: 'Cult Of Personality', artist: 'Living Colour', charter: '<color=#ffa500>Neversoft</color>' }],
      [{ provider: 'encore', chartId: 593386, md5: 'ffffffffffffffffffffffffffffffff' }],
    );
    expect(idx.of(byId(cult, 372258))).toBe('same-chart');
    expect(idx.of(byId(cult, 348249))).toBe('other-version');
    expect(idx.of(byId(cult, 593386))).toBe('installed');
    expect(idx.of(byId(ttfaf, 372247))).toBeNull();
  });
});

describe('ChartWant', () => {
  it('vem do template e da SongTuple', () => {
    const song: TemplateSong = {
      id: 's1', title: 'Cult of Personality', artist: 'Living Colour', version: null, originalArtist: null, year: 1988,
      aliases: { titles: [], artists: ['Living Color'] }, role: 'song', required: true, note: null,
    };
    const w = wantFromTemplateSong(song, 'drums', { icons: ['gh3'], packNames: [] });
    expect(w).toMatchObject({ instrument: 'drums', year: 1988, aliases: { artists: ['Living Color'] }, originHints: { icons: ['gh3'] } });
    expect(wantFromTuple({ Artist: '<color=#ffa500>Living Colour</color>', Title: 'Cult' }, 'any')).toEqual({ title: 'Cult', artist: 'Living Colour', instrument: 'any' });
    expect(searchText({ title: 'Song (Live)', artist: 'Band', instrument: 'any' })).toBe('Song Band');
  });
});
