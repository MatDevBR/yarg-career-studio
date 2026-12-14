import { describe, expect, it } from 'vitest';
import { fixture } from '../testing/fixtures.ts';
import { importSongsJson } from '../library/songsJson.ts';
import { docFromJsonBytes, serializeDoc, tiersOf, songsOf, allSongs } from '../preset/doc.ts';
import { validatePreset } from '../preset/validate.ts';
import { readPresetFile, writePresetZip } from '../preset/package.ts';
import { analyzeProgression } from '../career/progression.ts';
import { extractReferences, manualTupleIdentity, resolveCampaign, type ChartMapping } from '../resolver/resolver.ts';
import { listArtists, selectArtistCharts, chartForPrompt } from './select.ts';
import { buildCampaignFromPlan, normalizePlan, validatePlan, CAMPAIGN_PLAN_SCHEMA, type CampaignPlan, type BuildPlanChart } from './plan.ts';
import { albumsWithoutEra, artistKeyOf, dossierGaps, sanitizeDossierContent, DOSSIER_CONTENT_SCHEMA } from './dossier.ts';
import { estimateCost, actualCost, BUILTIN_PRICES, type PriceEntry } from './cost.ts';
import { libraryFactsOf, planPrompt } from './prompts.ts';
import { finalizeArtPrompt } from './art.ts';

const lib = importSongsJson(fixture('songs.json'));
const topRefs = () => extractReferences(docFromJsonBytes(fixture('TOP-final.json')), { kind: 'user-confirmed-in-game', note: 'teste' });

/** Mapeamentos manuais para todas as charts de um artista (simula Sources informadas/escaneadas). */
function manualMappings(artist: string): ChartMapping[] {
  return lib.entries
    .filter((e) => e.artist === artist && e.charter)
    .map((e) => ({ chartKey: e.key, identity: manualTupleIdentity(e, 'customs'), provenance: { kind: 'user-manual' as const, note: 'teste' } }));
}

describe('seleção de charts por artista', () => {
  it('lista artistas da biblioteca por quantidade', () => {
    const a = listArtists(lib);
    expect(a.find((x) => x.artist === 'Linkin Park')?.charts).toBe(41);
    expect(a[0]!.charts).toBeGreaterThanOrEqual(a[1]!.charts);
  });

  it('Linkin Park: 41 charts, duplicatas agrupadas, nada selecionado sem identidade', () => {
    const lp = selectArtistCharts(lib, 'linkin park', []);
    expect(lp).toHaveLength(41);
    expect(lp.filter((c) => c.duplicateOf).map((c) => c.title).sort()).toEqual(['Blackout', 'Heavy is the Crown']);
    expect(lp.every((c) => c.state === 'unresolved' && !c.selected)).toBe(true);
    expect(new Set(lp.map((c) => c.ref)).size).toBe(41);
  });

  it('com identidades, seleciona só as resolvidas e uma versão por título', () => {
    const lp = selectArtistCharts(lib, 'Linkin Park', [], manualMappings('Linkin Park'));
    const sel = lp.filter((c) => c.selected);
    expect(sel.length).toBe(39);
    expect(sel.every((c) => c.identity?.Identifier === 'SongTuple')).toBe(true);
  });

  it('Twenty One Pilots com a campanha confirmada: identidades do resolver, não da IA', () => {
    const top = selectArtistCharts(lib, 'Twenty One Pilots', topRefs());
    expect(top.filter((c) => c.state === 'resolved').length).toBe(39);
    for (const c of top.filter((x) => x.selected)) expect(c.identity).not.toBeNull();
  });

  it('o que vai para a IA não inclui charter, Source nem caminhos', () => {
    const c = selectArtistCharts(lib, 'Linkin Park', [])[0]!;
    const sent = chartForPrompt(c);
    expect(Object.keys(sent).sort()).toEqual(expect.arrayContaining(['ref', 'title']));
    expect(sent).not.toHaveProperty('charter');
    expect(JSON.stringify(sent)).not.toContain(c.charter ?? '§§');
  });
});

function chartsMap(artist: string): { map: Map<string, BuildPlanChart>; refs: string[] } {
  const sel = selectArtistCharts(lib, artist, [], manualMappings(artist)).filter((c) => c.selected);
  return { map: new Map(sel.map((c) => [c.ref, { identity: c.identity!, title: c.title }])), refs: sel.map((c) => c.ref) };
}

function samplePlan(refs: string[]): CampaignPlan {
  const a = refs.slice(0, 5);
  const b = refs.slice(5, refs.length - 2);
  const c = refs.slice(refs.length - 2);
  return {
    title: 'Rock Band: Linkin Park',
    description: 'Uma turnê pelas eras da banda.',
    tiers: [
      { name: 'Hybrid Theory — O começo', description: 'd', unlockText: 'ignorado no primeiro', completionText: 'fim 1', venueSize: 'Starter', isBonus: false, songs: a, rationale: 'r' },
      { name: 'Meteora — A ascensão', description: 'd', unlockText: 'u2', completionText: 'fim 2', venueSize: 'Large', isBonus: false, songs: b, rationale: 'r' },
      { name: 'Encore', description: 'd', unlockText: 'u3', completionText: '', venueSize: 'Epic', isBonus: true, songs: c, rationale: 'r' },
    ],
    artPrompts: [1, 2, 3].map((i) => ({ label: `Arte ${i}`, prompt: `p${i}` })),
  };
}

describe('plano de campanha', () => {
  it('schema usa só o subconjunto comum (todos os campos obrigatórios, sem extras)', () => {
    const walk = (s: Record<string, unknown>) => {
      if (s['type'] === 'object') {
        expect(s['additionalProperties']).toBe(false);
        expect(Object.keys(s['properties'] as object).sort()).toEqual([...(s['required'] as string[])].sort());
        for (const v of Object.values(s['properties'] as Record<string, Record<string, unknown>>)) walk(v);
      }
      if (s['type'] === 'array') walk(s['items'] as Record<string, unknown>);
      for (const k of Object.keys(s)) expect(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum']).toContain(k);
    };
    walk(CAMPAIGN_PLAN_SCHEMA as never);
    walk(DOSSIER_CONTENT_SCHEMA as never);
  });

  it('rejeita música inventada, duplicada, capítulo vazio e palco fora do enum', () => {
    const { refs } = chartsMap('Linkin Park');
    const plan = samplePlan(refs);
    plan.tiers[0]!.songs.push('s999', refs[0]!);
    plan.tiers[1]!.venueSize = 'Stadium';
    plan.tiers[2]!.songs = [];
    const codes = validatePlan(plan, new Set(refs)).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['plan.song-unknown', 'plan.song-duplicate', 'plan.venue', 'plan.tier-empty']));
  });

  it('avisa música deixada de fora e falta de 3 artes, sem bloquear', () => {
    const { refs } = chartsMap('Linkin Park');
    const plan = samplePlan(refs);
    plan.tiers[1]!.songs.pop();
    plan.artPrompts = plan.artPrompts.slice(0, 1);
    const issues = validatePlan(plan, new Set(refs));
    expect(issues.every((i) => i.severity === 'warning')).toBe(true);
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(['plan.songs-left-out', 'plan.art-prompts']));
  });

  it('normalizePlan tolera lixo estrutural sem inventar conteúdo', () => {
    const p = normalizePlan({ title: '  X ', tiers: [{ songs: ['s1', 3], isBonus: 'yes' }], extra: 1 });
    expect(p.title).toBe('X');
    expect(p.tiers[0]!.isBonus).toBe(false);
    expect(p.tiers[0]!.songs).toEqual(['s1', '']);
    expect(() => normalizePlan([])).toThrow();
  });

  it('gera preset válido, alcançável, com IDs únicos e identidades do resolver', () => {
    const { map, refs } = chartsMap('Linkin Park');
    const doc = buildCampaignFromPlan(samplePlan(refs), map, { starsPerSong: 3.5 });
    const report = validatePreset({ doc, container: 'json', presetEntry: null, otherEntries: [] } as never);
    expect(report.issues.filter((i) => i.severity === 'error')).toEqual([]);
    const prog = analyzeProgression(doc.raw);
    expect(prog.allReachable).toBe(true);
    expect(prog.tiers.map((t) => t.criteria)).toEqual([0, 18, 130]) // 5 e 37 músicas antes × 3,5★;
    const tiers = tiersOf(doc.raw);
    expect(tiers.map((t) => t['VenueSize'])).toEqual(['Starter', 'Large', 'Epic']);
    expect(tiers[0]!['CustomUnlockText']).toBeNull();
    expect(tiers[1]!['CustomUnlockText']).toBe('u2');
    expect(tiers[2]!['IsBonus']).toBe(true);
    expect(tiers[2]!['CompletionBonusText']).toBeNull();
    // campos sem efeito verificado ficam nos padrões
    for (const t of tiers) expect([t['BackgroundImage'], t['MediaFilename'], t['VenueHint']]).toEqual([null, null, null]);
    const ids = [doc.raw['Id'], ...tiers.map((t) => t['Id']), ...allSongs(doc.raw).map((l) => l.song['Id'])];
    expect(new Set(ids).size).toBe(ids.length);
    const songs = tiers.flatMap((t) => songsOf(t));
    expect(songs).toHaveLength(refs.length);
    for (const s of songs) {
      const tuple = s['SongTuple'] as Record<string, string>;
      const entry = lib.entries.find((e) => e.name === tuple['Title'] && e.artist === tuple['Artist'] && e.charter === tuple['Charter']);
      expect(entry, tuple['Title']).toBeDefined();
    }
    // o resolver reconhece todas as músicas com os mesmos mapeamentos
    const res = resolveCampaign(doc, lib, []);
    expect(res.filter((r) => r.state === 'unresolved' || r.state === 'ambiguous')).toEqual([]);
  });

  it('round-trip do preset gerado (JSON e .preset)', () => {
    const { map, refs } = chartsMap('Linkin Park');
    const doc = buildCampaignFromPlan(samplePlan(refs), map, { starsPerSong: 4 });
    const bytes = serializeDoc(doc);
    expect(serializeDoc(docFromJsonBytes(bytes))).toEqual(bytes);
    const zip = writePresetZip({ doc, container: 'zip', presetEntry: null, otherEntries: [] }, { media: new Map() });
    expect(serializeDoc(readPresetFile(zip, 'x.preset').doc)).toEqual(bytes);
  });

  it('recusa construir plano com erro', () => {
    const { map, refs } = chartsMap('Linkin Park');
    const plan = samplePlan(refs);
    plan.tiers[0]!.songs.push('s999');
    expect(() => buildCampaignFromPlan(plan, map, { starsPerSong: 3 })).toThrow(/s999/);
  });
});

describe('dossiê de banda', () => {
  it('chave estável do artista', () => {
    expect(artistKeyOf('Linkin Park')).toBe('linkin-park');
    expect(artistKeyOf('Beyoncé & JAY-Z')).toBe('beyonce-and-jay-z');
    expect(artistKeyOf('***')).toBe('artista');
  });

  it('descarta fontes inexistentes e força enums', () => {
    const { content, warnings } = sanitizeDossierContent(
      {
        overview: 'x',
        eras: [{ name: 'Hybrid Theory', years: '2000', albums: ['Hybrid Theory'], confidence: 'certissimo', sourceIds: ['S1', 'S9'], palette: [], imagery: [], themes: [] }, { name: '' }],
        discography: [],
        milestones: [{ text: 'm', sourceIds: ['S2'] }],
      },
      new Set(['S1']),
    );
    expect(content.eras).toHaveLength(1);
    expect(content.eras[0]!.confidence).toBe('uncertain');
    expect(content.eras[0]!.sourceIds).toEqual(['S1']);
    expect(content.milestones[0]!.sourceIds).toEqual([]);
    expect(warnings[0]).toMatch(/2 referência/);
  });

  it('lacunas: álbuns da biblioteca sem era e eras incertas', () => {
    const lp = selectArtistCharts(lib, 'Linkin Park', []);
    const facts = libraryFactsOf('Linkin Park', lp);
    const albums = facts.albums.map((a) => a.album);
    const { content } = sanitizeDossierContent({ eras: [{ name: 'Era A', albums: [albums[0]], confidence: 'confirmed' }, { name: 'Era B', albums: [], confidence: 'unknown' }] }, new Set());
    expect(albumsWithoutEra(content, albums)).toEqual(albums.slice(1));
    const gaps = dossierGaps(content, albums);
    expect(gaps.some((g) => g.includes('Era B'))).toBe(true);
    expect(gaps.filter((g) => g.startsWith('Álbum da biblioteca')).length).toBe(albums.length - 1);
  });
});

describe('prompts e custo', () => {
  it('prompt do plano contém só refs e metadados das charts', () => {
    const lp = selectArtistCharts(lib, 'Linkin Park', []);
    const p = planPrompt('Linkin Park', null, lp.map(chartForPrompt), { chapters: 'auto', encore: true, language: 'português do Brasil', instructions: '' });
    expect(p.user).toContain('"ref":"s1"');
    for (const c of lp) if (c.charter) expect(p.user).not.toContain(`"${c.charter}"`);
    expect(finalizeArtPrompt('a city')).toMatch(/no text.*no logos/s);
  });

  it('estimativa: preço conhecido dá USD; desconhecido nunca é inventado', () => {
    const known = estimateCost({ text: [{ model: 'claude-opus-5-5', inputText: 'x'.repeat(4000), expectedOutputTokens: 1000 }] }, BUILTIN_PRICES);
    expect(known.inputTokens).toBe(1000);
    expect(known.usd).toBeCloseTo((1000 * 4 + 1000 * 20) / 1e6, 6);
    const unknown = estimateCost({ text: [{ model: 'gpt-x', inputText: 'abc', expectedOutputTokens: 10, webSearches: 2 }], images: [{ model: 'img-x', count: 3 }] }, BUILTIN_PRICES);
    expect(unknown.usd).toBeNull();
    expect(unknown.missingPrices).toEqual(['gpt-x', 'gpt-x (busca web)', 'img-x (imagem)']);
    const user: PriceEntry[] = [{ provider: 'openai', model: 'img-x', perImage: 0.05, source: 'usuário', userDefined: true }];
    expect(estimateCost({ images: [{ model: 'img-x', count: 3 }] }, [...BUILTIN_PRICES, ...user]).usd).toBeCloseTo(0.15);
    expect(actualCost('claude-haiku-5-5', { inputTokens: 1e6, outputTokens: 1e6 }, BUILTIN_PRICES)).toBeCloseTo(0.6);
    expect(actualCost('claude-haiku-5-5', { inputTokens: 1, outputTokens: 1, webSearches: 1 }, BUILTIN_PRICES)).toBeNull();
  });
});
