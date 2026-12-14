import { describe, expect, it } from 'vitest';
import { artBriefOf, defaultArtConcepts, finalizeArtPrompt, type ArtProjectInfo } from './art.ts';
import { emptyDossierContent } from './dossier.ts';

const songs = (artist: string, n: number, genre: string | null = 'Rock') => Array.from({ length: n }, () => ({ artist, genre }));

const lp: ArtProjectInfo = {
  name: 'Rock Band: Linkin Park',
  title: 'Rock Band: Linkin Park',
  description: 'De Hybrid Theory a The Hunting Party.',
  tiers: [
    { name: 'Hybrid Theory — O começo', isBonus: false, songs: [...songs('Linkin Park', 5), ...songs('linkin park', 3)] },
    { name: 'Meteora — Sem volta', isBonus: false, songs: [...songs('Linkin Park', 4), ...songs('Jay-Z', 1, 'Hip-Hop')] },
    { name: 'Encore', isBonus: true, songs: songs('Linkin Park', 1) },
  ],
};

const mix: ArtProjectInfo = {
  name: 'Guitar Hero: Noites de Garagem',
  title: null,
  description: 'Clássicos do rock tocados numa garagem que vira estádio.',
  tiers: [
    { name: 'Garagem', isBonus: false, songs: [...songs('AC/DC', 3, 'Hard Rock'), ...songs('Blink-182', 3, 'Punk')] },
    { name: 'Estádio', isBonus: false, songs: [...songs('Bon Jovi', 3, 'Rock'), ...songs('Linkin Park', 3, 'Nu Metal')] },
  ],
};

describe('brief da arte', () => {
  it('foco na banda com ≥ 70% das músicas, juntando grafias diferentes', () => {
    const b = artBriefOf(lp);
    expect(b.focus).toEqual({ kind: 'artist', artist: 'Linkin Park' });
    expect(b.chapters).toEqual(['Hybrid Theory — O começo', 'Meteora — Sem volta']);
    expect(b.genres[0]).toBe('Rock');
  });

  it('campanha mista abaixo de 70%', () => {
    const b = artBriefOf(mix);
    expect(b.focus).toMatchObject({ kind: 'mix', artistCount: 4 });
    expect(b.title).toBe('Guitar Hero: Noites de Garagem');
    expect(b.eras).toEqual([]);
  });

  it('eras do dossiê só entram com foco na banda', () => {
    const dossier = { ...emptyDossierContent(), eras: [{ name: 'Meteora', years: '2003', albums: ['Meteora'], summary: '', mood: 'urbano', palette: ['cinza', 'laranja'], imagery: ['grafite'], themes: [], confidence: 'confirmed' as const, sourceIds: [] }] };
    expect(artBriefOf(lp, () => dossier).eras).toEqual([{ name: 'Meteora', mood: 'urbano', palette: ['cinza', 'laranja'], imagery: ['grafite'] }]);
    expect(artBriefOf(mix, () => dossier).eras).toEqual([]);
  });

  it('conceitos mudam conforme o foco', () => {
    expect(defaultArtConcepts(artBriefOf(lp)).map((c) => c.label)).toEqual(['Capa da banda', 'Eras', 'Turnê final']);
    const m = defaultArtConcepts(artBriefOf(mix));
    expect(m.map((c) => c.label)).toEqual(['Capa do jogo', 'Tema do título', 'Palco lendário']);
    expect(m[0]!.prompt).toContain('Noites de Garagem');
    expect(m.map((c) => c.prompt).join(' ')).not.toContain('Linkin Park');
  });
});

describe('prompt final da arte', () => {
  it('banda: edição oficial da banda, estilo de capa, sem rosto fiel nem logos oficiais', () => {
    const p = finalizeArtPrompt('the band on stage', artBriefOf(lp));
    expect(p).toContain('titled "Rock Band: Linkin Park"');
    expect(p).toMatch(/band editions of Guitar Hero and Rock Band/);
    expect(p).toContain('official band edition for Linkin Park');
    expect(p).toContain('Hybrid Theory — O começo | Meteora — Sem volta');
    expect(p).toMatch(/not a faithful likeness of real people/);
    expect(p).toContain('Concept: the band on stage');
    expect(p).toMatch(/16:9/);
    expect(p).toMatch(/no text, no letters, no logos/);
    expect(p).toMatch(/do not copy the official Rock Band, Guitar Hero or band logos/);
  });

  it('mista: jogo hipotético, sem tratar como edição de uma banda', () => {
    const p = finalizeArtPrompt('', artBriefOf(mix));
    expect(p).toMatch(/hypothetical game, not about a single band/);
    expect(p).toMatch(/main Guitar Hero and Rock Band games/);
    expect(p).not.toMatch(/\.\./);
    expect(p).not.toMatch(/official band edition/);
    expect(p).toContain('Clássicos do rock');
    expect(p).toMatch(/Genres: .*Hard Rock/);
    expect(p).not.toContain('Concept:');
  });

  it('título só quando pedido', () => {
    const b = artBriefOf(lp);
    expect(finalizeArtPrompt('x', b)).not.toMatch(/render the title/);
    const t = finalizeArtPrompt('x', b, { includeTitle: true });
    expect(t).toContain('render the title "Rock Band: Linkin Park" exactly once');
    expect(t).not.toMatch(/no letters/);
    expect(t).toMatch(/do not copy the official/);
    // Sem brief não há título para escrever.
    expect(finalizeArtPrompt('x', null, { includeTitle: true })).toMatch(/no text, no letters/);
  });
});
