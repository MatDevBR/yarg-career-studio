import { describe, expect, it } from 'vitest';
import { fixture } from '../testing/fixtures.ts';
import { importSongsJson, findCandidates } from './songsJson.ts';
import { decodeChartsAvailable, hasDifficulty } from './charts.ts';
import { normalizeForSearch } from './normalize.ts';
import { parseJson } from '../json/jsonText.ts';

const lib = importSongsJson(fixture('songs.json'));

describe('importação de songs.json', () => {
  it('contagens da especificação', () => {
    expect(lib.stats.entries).toBe(641);
    expect(lib.stats.distinctArtistTitle).toBe(609);
    expect(lib.stats.distinctArtists).toBe(153);
    expect(lib.stats.withConId).toBe(250);
    expect(lib.issues).toEqual([]);
  });

  it('Twenty One Pilots: 41 entradas, 40 títulos distintos', () => {
    const top = lib.entries.filter((e) => e.artist.toLowerCase() === 'twenty one pilots');
    expect(top).toHaveLength(41);
    expect(new Set(top.map((e) => e.name.toLowerCase())).size).toBe(40);
  });

  it('nenhuma Source/ShortName inventada; campos desconhecidos inexistentes', () => {
    for (const e of lib.entries) {
      expect(e.raw).not.toHaveProperty('Source');
      expect(e.raw).not.toHaveProperty('ShortName');
      expect(e.unknownKeys).toEqual([]);
    }
  });

  it('chartsAvailable acima de 2^53 é preservado sem perda (BigInt)', () => {
    const nav = lib.entries.find((e) => e.conId === 'twentyonepilots_navigating')!;
    expect(nav.chartsAvailable).toBe(54463173544904671n);
    expect(() => parseJson('[{"x": 54463173544904671}]')).toThrow(/grande demais/);
  });

  it('chaves internas únicas', () => {
    expect(new Set(lib.entries.map((e) => e.key)).size).toBe(641);
  });

  it('Navigating aparece como grupo duplicado', () => {
    const g = lib.stats.duplicateGroups.find((d) => d.title.toLowerCase() === 'navigating');
    expect(g?.entries).toHaveLength(2);
  });
});

describe('chartsAvailable (bit = instrumento*6 + dificuldade)', () => {
  it('chart Hoph2o: FourLane e ProDrums Beginner..Expert', () => {
    expect(decodeChartsAvailable(33294123008n)).toEqual([
      { instrument: 'FourLaneDrums', rawBits: 31, difficulties: ['Beginner', 'Easy', 'Medium', 'Hard', 'Expert'] },
      { instrument: 'ProDrums', rawBits: 31, difficulties: ['Beginner', 'Easy', 'Medium', 'Hard', 'Expert'] },
    ]);
    expect(hasDifficulty(33294123008n, 'ProDrums', 'Hard')).toBe('yes');
    expect(hasDifficulty(33294123008n, 'FiveFretGuitar', 'Expert')).toBe('no');
  });
  it('Vocals/Harmony não são interpretados como dificuldade', () => {
    const v = decodeChartsAvailable(54463173544904671n)!;
    expect(v.find((x) => x.instrument === 'Vocals')?.difficulties).toBeNull();
    expect(hasDifficulty(54463173544904671n, 'Vocals', 'Expert')).toBe('unknown');
    expect(hasDifficulty(null, 'ProDrums', 'Hard')).toBe('unknown');
  });
});

describe('busca de candidatos (sugestão, nunca seleção automática)', () => {
  it('Navigating: 2 candidatos, charters distintos', () => {
    const c = findCandidates(lib, { title: 'Navigating', artist: 'Twenty One Pilots' });
    expect(c.map((x) => x.entry.charter).sort()).toEqual(['Hoph2o', 'ThreeAreEss, Carl Mylo']);
  });
  it('normalização só para busca', () => {
    expect(normalizeForSearch("We Don't Believe What's on TV")).toBe('we don t believe what s on tv');
    expect(normalizeForSearch('Ação & Reação')).toBe('acao and reacao');
  });
});
