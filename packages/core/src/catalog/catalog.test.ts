import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { importSongsJson, type LibrarySnapshot } from '../library/songsJson.ts';
import { manualTupleIdentity, type ChartMapping } from '../resolver/resolver.ts';
import { analyzeProgression } from '../career/progression.ts';
import { validatePreset } from '../preset/validate.ts';
import { songsOf, tiersOf } from '../preset/doc.ts';
import { DEFAULT_PROFILE } from '../compat/builds.ts';
import {
  CAREER_STRUCTURES,
  dlcChapters,
  dlcTemplateTiers,
  parseGameTemplate,
  SONG_ROLES,
  TARGET_INSTRUMENTS,
  TEMPLATE_FORMAT,
  TEMPLATE_FORMAT_VERSION,
  type GameTemplate,
  type TemplateCareer,
} from './template.ts';
import { instrumentFit, LibraryMatcher } from './match.ts';
import { availabilityTotals, buildCampaignFromGameCareer, dlcAvailability, missingListText, planGameCareer, type SongChoice } from './build.ts';

const CATALOG = join(dirname(fileURLToPath(import.meta.url)), '../../../../catalog/games');

function templateFiles(dir = CATALOG): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? templateFiles(join(dir, d.name)) : d.name.endsWith('.json') ? [join(dir, d.name)] : []));
}

function load(file: string): GameTemplate {
  const r = parseGameTemplate(JSON.parse(readFileSync(file, 'utf8')));
  if (!r.template) throw new Error(`${file}: ${JSON.stringify(r.issues)}`);
  return r.template;
}

const GUITAR_EXPERT = 1n << 4n; // FiveFretGuitar (0) * 6 + Expert (4)
const DRUMS_EXPERT = 1n << BigInt(3 * 6 + 4); // FourLaneDrums

/** Biblioteca sintética: uma chart por música (exceto as listadas), com identidade manual. */
function libraryFor(career: TemplateCareer, opts: { without?: Set<string>; charts?: bigint; extra?: object[] } = {}): { lib: LibrarySnapshot; mappings: ChartMapping[] } {
  const rows: object[] = [];
  for (const t of career.tiers) for (const s of t.songs) if (!opts.without?.has(s.id)) rows.push({ Name: s.title, Artist: s.artist, Charter: 'tester', chartsAvailable: Number(opts.charts ?? GUITAR_EXPERT) });
  rows.push(...(opts.extra ?? []));
  const lib = importSongsJson(new TextEncoder().encode(JSON.stringify(rows)));
  const mappings = lib.entries.map((e) => ({ chartKey: e.key, identity: manualTupleIdentity(e, 'customs'), provenance: { kind: 'user-manual' as const, note: 'teste' } }));
  return { lib, mappings };
}

/** Escolhas padrão (como a interface faz): a correspondência exata pré-selecionada. */
function defaultChoices(matcher: LibraryMatcher, career: TemplateCareer, instrument: Parameters<LibraryMatcher['match']>[1] = 'any'): Map<string, SongChoice | null> {
  const out = new Map<string, SongChoice | null>();
  for (const [id, m] of matcher.matchCareer(career, instrument)) {
    const c = m.candidates.find((x) => x.chartKey === m.preselected);
    out.set(id, c ? { chartKey: c.chartKey, title: c.title, artist: c.artist, identity: c.identity, fit: c.fit, kind: 'exact' } : null);
  }
  return out;
}

const gh3 = () => load(join(CATALOG, 'guitar-hero/gh3-legends-of-rock.json'));

describe('templates do catálogo', () => {
  const files = templateFiles();

  it('há pelo menos os 5 jogos iniciais', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  // Cada arquivo novo em catalog/games entra aqui automaticamente, sem mudar código.
  for (const file of files) {
    describe(relative(CATALOG, file), () => {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      const parsed = parseGameTemplate(raw);

      it('é válido e documenta fontes', () => {
        expect(parsed.issues).toEqual([]);
        expect(parsed.template!.sources.length).toBeGreaterThan(0);
        expect(parsed.template!.unofficial).toBe(true);
      });

      it('não traz imagens nem arquivos de mídia', () => {
        expect(JSON.stringify(raw)).not.toMatch(/\.(png|jpe?g|webp|gif|mp3|ogg|opus|mid|chart|sng)\b|data:image|base64/i);
      });

      for (const career of parsed.template?.careers ?? []) {
        it(`${career.id}: com todas as músicas, cria uma campanha válida e alcançável`, () => {
          const { lib, mappings } = libraryFor(career);
          const matcher = new LibraryMatcher(lib, [], mappings);
          const plan = planGameCareer({ template: parsed.template!, careerId: career.id, instrument: 'any', mode: 'faithful', choices: defaultChoices(matcher, career) });
          expect(plan.blockers).toEqual([]);
          expect(plan.omitted).toEqual([]);
          const doc = buildCampaignFromGameCareer(plan);
          expect(analyzeProgression(doc.raw).allReachable).toBe(true);
          const report = validatePreset({ doc, container: 'json', presetEntry: null, otherEntries: [] });
          expect(report.issues.filter((i) => i.severity === 'error')).toEqual([]);
          expect(tiersOf(doc.raw).map((t) => t['Name'])).toEqual(career.tiers.map((t) => t.name));
        });

        it(`${career.id}: remover músicas ao acaso nunca gera requisitos impossíveis (por músicas e por estrelas)`, () => {
          let seed = 7;
          const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
          const all = career.tiers.flatMap((t) => t.songs.map((s) => s.id));
          for (let round = 0; round < 60; round++) {
            const p = rand();
            const without = new Set(all.filter(() => rand() < p));
            const { lib, mappings } = libraryFor(career, { without });
            const matcher = new LibraryMatcher(lib, [], mappings);
            const plan = planGameCareer({ template: parsed.template!, careerId: career.id, instrument: 'any', mode: 'adapted', choices: defaultChoices(matcher, career), unlock: round % 2 ? 'stars' : 'game' });
            if (plan.blockers.length > 0) {
              expect(plan.blockers.map((b) => b.code)).toEqual(['game.empty']);
              continue;
            }
            const doc = buildCampaignFromGameCareer(plan);
            expect(analyzeProgression(doc.raw).allReachable).toBe(true);
            const report = validatePreset({ doc, container: 'json', presetEntry: null, otherEntries: [] });
            expect(report.issues.filter((i) => i.severity === 'error')).toEqual([]);
            // A ordem original das músicas restantes é preservada.
            const created = tiersOf(doc.raw).flatMap((t) => songsOf(t).map((s) => String(s['Description']).split(' · ')[0]));
            const expected = career.tiers.flatMap((t) => t.songs.filter((s) => !without.has(s.id)).map((s) => s.title));
            expect(created).toEqual(expected);
          }
        });
      }
    });
  }

  it('ids de template são únicos', () => {
    const ids = files.map((f) => load(f).id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('setlists conferem com as contagens das fontes (músicas principais / bônus por carreira)', () => {
    // Números das tabelas da Wikipedia usadas como fonte (ver "sources" de cada template).
    const expected: Record<string, Record<string, [main: number, bonus: number, tiers: number]>> = {
      'guitar-hero/guitar-hero-2005.json': { career: [30, 17, 6] },
      'guitar-hero/guitar-hero-ii.json': { 'career-ps2': [40, 24, 8], 'career-x360': [48, 26, 8] },
      'guitar-hero/gh-encore-rocks-the-80s.json': { career: [30, 0, 6] },
      'guitar-hero/gh-aerosmith.json': { career: [31, 11, 6] },
      'guitar-hero/gh-world-tour.json': { guitar: [86, 0, 18], band: [84, 0, 18] },
      'guitar-hero/gh-smash-hits.json': { guitar: [48, 0, 8], band: [48, 0, 8] },
      'guitar-hero/guitar-hero-5.json': { career: [85, 0, 14] },
      'guitar-hero/band-hero.json': { career: [65, 0, 11] },
      'guitar-hero/gh-van-halen.json': { guitar: [47, 0, 10], band: [47, 0, 10] },
      'guitar-hero/gh-warriors-of-rock.json': { quest: [93, 0, 11] },
      'guitar-hero/guitar-hero-live.json': { 'gh-live': [42, 0, 13] },
      'rock-band/rock-band-2.json': { chronological: [84, 0, 12] },
      'rock-band/rock-band-3.json': { chronological: [83, 0, 12] },
      'rock-band/rock-band-4.json': { chronological: [65, 0, 9] },
      'rock-band/lego-rock-band.json': { story: [45, 0, 7] },
      'rock-band/green-day-rock-band.json': { career: [44, 0, 10] },
    };
    for (const [file, careers] of Object.entries(expected)) {
      const t = load(join(CATALOG, file));
      expect(t.careers.map((c) => c.id).sort(), file).toEqual(Object.keys(careers).sort());
      for (const c of t.careers) {
        const main = c.tiers.filter((x) => !x.isBonus);
        const got = [main.reduce((n, x) => n + x.songs.length, 0), c.tiers.filter((x) => x.isBonus).reduce((n, x) => n + x.songs.length, 0), main.length];
        expect(got, `${file} ${c.id}`).toEqual(careers[c.id]);
      }
    }
    // Encores e batalhas vindos da fonte.
    const wt = load(join(CATALOG, 'guitar-hero/gh-world-tour.json'));
    const g = wt.careers.find((c) => c.id === 'guitar')!;
    expect(g.tiers[0]!.songs.map((s) => [s.title, s.role])).toEqual([["Livin' on a Prayer", 'song'], ['About a Girl (Unplugged Live)', 'song'], ['Mountain Song', 'encore']]);
    expect(g.tiers.flatMap((t) => t.songs).filter((s) => s.role === 'battle').map((s) => s.title)).toEqual(['Zakk Wylde Guitar Duel', 'Ted Nugent Guitar Duel']);
    expect(wt.careers.find((c) => c.id === 'band')!.tiers.flatMap((t) => t.songs).some((s) => s.role === 'battle')).toBe(false);
    const aero = load(join(CATALOG, 'guitar-hero/gh-aerosmith.json')).careers[0]!;
    expect(aero.tiers[0]).toMatchObject({ name: 'Getting the Band Together', venue: 'Nipmuc High School' });
    expect(aero.tiers.slice(0, 6).every((t) => t.songs.at(-1)!.role === 'encore')).toBe(true);
    const gd = load(join(CATALOG, 'rock-band/green-day-rock-band.json')).careers[0]!;
    expect(gd.tiers.every((t) => t.requirement.kind === 'start')).toBe(true);
  });

  it('o JSON Schema para colaboradores segue os enums do código', () => {
    const schema = JSON.parse(readFileSync(join(CATALOG, '../schema/game-career.schema.json'), 'utf8'));
    expect(schema.$defs.tier.properties.venueSize.enum).toEqual([...DEFAULT_PROFILE.enums.VenueSize]);
    expect(schema.$defs.instrument.enum).toEqual([...TARGET_INSTRUMENTS]);
    expect(schema.$defs.song.properties.role.enum).toEqual([...SONG_ROLES]);
    expect(schema.$defs.career.properties.structure.enum).toEqual([...CAREER_STRUCTURES]);
    expect(schema.properties.format.const).toBe(TEMPLATE_FORMAT);
    expect(schema.properties.formatVersion.const).toBe(TEMPLATE_FORMAT_VERSION);
  });
});

describe('validação do formato', () => {
  const base = () => JSON.parse(readFileSync(join(CATALOG, 'guitar-hero/gh3-legends-of-rock.json'), 'utf8'));
  const codes = (o: unknown) => parseGameTemplate(o).issues.map((i) => i.path);

  it('exige fontes, recriação não oficial e formato conhecido', () => {
    const o = base();
    o.sources = [];
    o.unofficial = false;
    o.formatVersion = 99;
    expect(codes(o)).toEqual(expect.arrayContaining(['sources', 'unofficial', 'formatVersion']));
  });

  it('recusa palco inexistente, primeiro tier bloqueado e regra incompatível com a carreira', () => {
    const o = base();
    o.careers[0].tiers[0].venueSize = 'Stadium';
    o.careers[0].tiers[0].requirement = { kind: 'previous-tier', complete: 'all' };
    o.careers[0].tiers[1].requirement = { kind: 'stars-per-song', value: 3 };
    const paths = codes(o);
    expect(paths).toContain('careers[0].tiers[0].venueSize');
    expect(paths).toContain('careers[0].tiers[1].requirement');
    expect(paths).toContain('careers[0].tiers');
  });

  it('recusa imagens no template e ids repetidos', () => {
    const o = base();
    o.art.cover = 'cover.png';
    o.careers[0].tiers[0].songs[1].id = o.careers[0].tiers[0].songs[0].id;
    const paths = codes(o);
    expect(paths).toContain('art.cover');
    expect(paths.some((p) => p.endsWith('.songs[1].id'))).toBe(true);
  });

  it('preserva campos desconhecidos da raiz', () => {
    const o = base();
    o.futureField = { x: 1 };
    expect(parseGameTemplate(o).template!.extra).toEqual({ futureField: { x: 1 } });
  });
});

describe('identificação na biblioteca', () => {
  const t = gh3();
  const career = t.careers[0]!;
  const song = (id: string) => career.tiers.flatMap((x) => x.songs).find((s) => s.id === id)!;
  const lib = (rows: object[]) => importSongsJson(new TextEncoder().encode(JSON.stringify(rows)));

  it('caixa, pontuação, acentos e "The" no artista contam como exata', () => {
    const m = new LibraryMatcher(lib([
      { Name: 'SCHOOLS OUT', Artist: 'alice cooper', Charter: 'a' },
      { Name: 'Paint It, Black', Artist: 'Rolling Stones', Charter: 'b' },
    ]), []);
    expect(m.match(song('schools-out'), 'any').status).toBe('found');
    const p = m.match(song('paint-it-black'), 'any');
    expect(p.status).toBe('found');
    expect(p.preselected).not.toBeNull();
  });

  it('parênteses, "feat." e versões geram correspondência provável; sem exata, a melhor provável vem escolhida', () => {
    const m = new LibraryMatcher(lib([
      { Name: 'Slow Ride (Live)', Artist: 'Foghat', Charter: 'a' },
      { Name: 'Barracuda', Artist: 'Heart feat. Someone', Charter: 'b' },
    ]), []);
    const a = m.match(song('slow-ride'), 'any');
    expect(a.status).toBe('probable');
    expect(a.preselected).toBe(a.candidates[0]!.chartKey);
    expect(a.candidates[0]!.reasons.join(' ')).toMatch(/Slow Ride \(Live\)/);
    expect(m.match(song('barracuda'), 'any').status).toBe('probable');
  });

  it('nomes alternativos do template valem como exatos', () => {
    const m = new LibraryMatcher(lib([{ Name: 'Cherub Rock', Artist: 'Smashing Pumpkins', Charter: 'a' }]), []);
    expect(m.match(song('cherub-rock'), 'any').status).toBe('found');
  });

  it('cover: a gravação do artista original é provável, com o motivo explicado', () => {
    const m = new LibraryMatcher(lib([{ Name: 'The Devil Went Down to Georgia', Artist: 'Charlie Daniels Band', Charter: 'a' }]), []);
    const r = m.match(song('the-devil-went-down-to-georgia'), 'any');
    expect(r.status).toBe('probable');
    expect(r.candidates[0]!.reasons.join(' ')).toMatch(/original/);
  });

  it('exata sempre ganha da provável; entre prováveis, a melhor (com o instrumento) vem primeiro', () => {
    const snap = lib([
      { Name: 'Slow Ride (Live)', Artist: 'Foghat', Charter: 'sem-guitarra', chartsAvailable: Number(DRUMS_EXPERT) },
      { Name: 'Slow Ride (Live)', Artist: 'Foghat', Charter: 'com-guitarra', chartsAvailable: Number(GUITAR_EXPERT) },
    ]);
    const p = new LibraryMatcher(snap, []).match(song('slow-ride'), 'guitar');
    expect(p.candidates.find((c) => c.chartKey === p.preselected)!.charter).toBe('com-guitarra');
    const withExact = lib([
      { Name: 'Slow Ride (Live)', Artist: 'Foghat', Charter: 'ao-vivo', chartsAvailable: Number(GUITAR_EXPERT) },
      { Name: 'Slow Ride', Artist: 'Foghat', Charter: 'estudio', chartsAvailable: Number(DRUMS_EXPERT) },
    ]);
    const e = new LibraryMatcher(withExact, []).match(song('slow-ride'), 'guitar');
    expect(e.candidates.find((c) => c.chartKey === e.preselected)).toMatchObject({ kind: 'exact', charter: 'estudio' });
  });

  it('escolha automática nunca reaproveita a chart exata de outra música da carreira, nem repete chart', () => {
    const career = {
      id: 'c', name: 'c', tiers: [{ id: 't', name: 't', songs: [
        { ...song('slow-ride'), id: 'a', title: 'Walk This Way', artist: 'Aerosmith featuring Run-D.M.C.' },
        { ...song('slow-ride'), id: 'b', title: 'Walk This Way', artist: 'Aerosmith' },
        { ...song('slow-ride'), id: 'c', title: 'Walk This Way (Live)', artist: 'Aerosmith' },
        { ...song('slow-ride'), id: 'd', title: 'Walk This Way (Demo)', artist: 'Aerosmith' },
      ] }],
    } as unknown as TemplateCareer;
    const snap = lib([{ Name: 'Walk This Way', Artist: 'Aerosmith', Charter: 'x' }]);
    const r = new LibraryMatcher(snap, []).matchCareer(career, 'any');
    // "b" tem a exata; "a" (provável da mesma chart) fica sem escolha automática, mas a opção continua listada.
    expect(r.get('b')!.preselected).toBe(snap.entries[0]!.key);
    expect(r.get('a')!.status).toBe('probable');
    expect(r.get('a')!.candidates).toHaveLength(1);
    expect(r.get('a')!.preselected).toBeNull();
    expect(r.get('c')!.preselected).toBeNull();
    // Sem exata em lugar nenhum: a primeira música fica com a chart, a seguinte não a repete.
    const only = new LibraryMatcher(lib([{ Name: 'Walk This Way (Live)', Artist: 'Aerosmith', Charter: 'x' }]), []).matchCareer(
      { id: 'c', name: 'c', tiers: [{ id: 't', name: 't', songs: [career.tiers[0]!.songs[1]!, career.tiers[0]!.songs[3]!] }] } as unknown as TemplateCareer,
      'any',
    );
    expect(only.get('b')!.preselected).not.toBeNull();
    expect(only.get('d')!.preselected).toBeNull();
  });

  it('mesmo título de outro artista não é correspondência', () => {
    const m = new LibraryMatcher(lib([{ Name: 'One', Artist: 'U2', Charter: 'a' }]), []);
    expect(m.match(song('one'), 'any').status).toBe('missing');
  });

  it('várias charts: todas aparecem e a melhor (identificada e com o instrumento) vem pré-selecionada', () => {
    const snap = lib([
      { Name: 'One', Artist: 'Metallica', Charter: 'sem-guitarra', chartsAvailable: Number(DRUMS_EXPERT) },
      { Name: 'One', Artist: 'Metallica', Charter: 'com-guitarra', chartsAvailable: Number(GUITAR_EXPERT) },
      { Name: 'One', Artist: 'Metallica', Charter: 'identificada', chartsAvailable: Number(GUITAR_EXPERT) },
    ]);
    const third = snap.entries[2]!;
    const m = new LibraryMatcher(snap, [], [{ chartKey: third.key, identity: manualTupleIdentity(third, 'customs'), provenance: { kind: 'user-manual', note: 't' } }]);
    const r = m.match(song('one'), 'guitar');
    expect(r.candidates).toHaveLength(3);
    expect(r.preselected).toBe(third.key);
    expect(r.candidates.map((c) => c.charter)).toEqual(['identificada', 'com-guitarra', 'sem-guitarra']);
  });

  it('charts duplicadas (mesmo Artist/Title/Charter) ficam marcadas como ambíguas', () => {
    const career = gh3().careers[0]!;
    const { lib, mappings } = libraryFor(career, { extra: [{ Name: 'Slow Ride', Artist: 'Foghat', Charter: 'tester', chartsAvailable: Number(GUITAR_EXPERT) }] });
    const m = new LibraryMatcher(lib, [], mappings);
    const r = m.match(career.tiers[0]!.songs.find((s) => s.id === 'slow-ride')!, 'any');
    expect(r.status).toBe('found');
    expect(r.candidates.map((c) => c.state)).toEqual(['ambiguous', 'ambiguous']);
    expect(r.candidates[0]!.reasons.join(' ')).toMatch(/2 charts/);
    const other = m.match(career.tiers[0]!.songs.find((s) => s.id === 'talk-dirty-to-me')!, 'any');
    expect(other.candidates[0]!.state).not.toBe('ambiguous');
  });

  it('compatibilidade por instrumento', () => {
    expect(instrumentFit(GUITAR_EXPERT, 'guitar')).toBe('yes');
    expect(instrumentFit(GUITAR_EXPERT, 'drums')).toBe('no');
    expect(instrumentFit(DRUMS_EXPERT, 'drums')).toBe('yes');
    expect(instrumentFit(DRUMS_EXPERT, 'pro-drums')).toBe('no');
    expect(instrumentFit(null, 'drums')).toBe('unknown');
  });
});

describe('criação: modo fiel e modo adaptado', () => {
  const t = gh3();
  const career = t.careers[0]!;
  const ids = (tier: number) => career.tiers[tier]!.songs.map((s) => s.id);
  const setup = (without: string[] = [], charts?: bigint) => {
    const { lib, mappings } = libraryFor(career, { without: new Set(without), ...(charts !== undefined ? { charts } : {}) });
    return new LibraryMatcher(lib, [], mappings);
  };
  const criteria = (doc: ReturnType<typeof buildCampaignFromGameCareer>) => tiersOf(doc.raw).map((x) => [x['Name'], x['UnlockType'], x['UnlockCriteria']]);

  it('GH3 completo: 42 músicas na carreira, requisitos encadeados por conclusões, bônus e TTFAF', () => {
    const m = setup();
    expect(availabilityTotals(career, m.matchCareer(career, 'any'))).toMatchObject({ required: 42, foundRequired: 42, percent: 100 });
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'guitar', mode: 'faithful', choices: defaultChoices(m, career) });
    const doc = buildCampaignFromGameCareer(plan);
    expect(criteria(doc)).toEqual([
      ['Starting Out Small', 'CompletionCount', 0],
      ['Your First Real Gig', 'CompletionCount', 5],
      ['Making the Video', 'CompletionCount', 11],
      ['European Invasion', 'CompletionCount', 16],
      ['Big House Blues', 'CompletionCount', 21],
      ['Hottest Band on Earth', 'CompletionCount', 27],
      ['Live in Japan', 'CompletionCount', 32],
      ['Battle for Your Soul', 'CompletionCount', 37],
      ['Bonus Songs', 'CompletionCount', 0],
      ['Through the Fire and Flames', 'CompletionCount', 42],
    ]);
    const t1 = songsOf(tiersOf(doc.raw)[0]!).map((s) => s['Description']);
    expect(t1.at(-1)).toBe('Rock and Roll All Nite · Encore');
    expect(String(doc.raw['Description'])).toMatch(/não oficial|Unofficial/);
  });

  it('texto de desbloqueio no singular quando sobra uma música; chart duplicada vira aviso', () => {
    // Só a 1ª música de cada tier principal: "Conclua a música de ...".
    const keep = new Set(career.tiers.filter((x) => !x.isBonus).map((x) => x.songs[0]!.id));
    const m = setup(career.tiers.flatMap((x) => x.songs.map((s) => s.id)).filter((id) => !keep.has(id)));
    const choices = defaultChoices(m, career);
    const first = career.tiers[0]!.songs[0]!.id;
    choices.set(first, { ...choices.get(first)!, state: 'ambiguous' });
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'adapted', choices });
    expect(plan.tiers[1]!.unlockText).toMatch(/^(Conclua a música de|Complete the song of) "Starting Out Small"\.$/);
    expect(plan.warnings.map((w) => w.code)).toContain('game.ambiguous');
    expect(plan.blockers).toEqual([]);
  });

  it('modo fiel: obrigatória ausente bloqueia e diz qual falta; opcional ausente não bloqueia', () => {
    const m = setup(['schools-out', 'ruby']);
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices: defaultChoices(m, career) });
    expect(plan.blockers).toHaveLength(1);
    expect(plan.blockers[0]!.message).toMatch(/School's Out/);
    expect(() => buildCampaignFromGameCareer(plan)).toThrow(/School's Out/);

    const m2 = setup(['ruby']);
    const ok = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices: defaultChoices(m2, career) });
    expect(ok.blockers).toEqual([]);
    expect(ok.omitted.map((o) => o.song.id)).toEqual(['ruby']);
  });

  it('modo adaptado: ignora ausentes, ajusta requisitos e remove capítulos vazios', () => {
    const m = setup(['schools-out', ...ids(2)]);
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'adapted', choices: defaultChoices(m, career) });
    expect(plan.blockers).toEqual([]);
    expect(plan.removedTiers).toEqual(['Making the Video']);
    const doc = buildCampaignFromGameCareer(plan);
    const c = criteria(doc);
    expect(c[1]).toEqual(['Your First Real Gig', 'CompletionCount', 5]);
    // Tier 2 ficou com 5 músicas; o tier 3 sumiu; o tier 4 passa a depender do tier 2.
    expect(c[2]).toEqual(['European Invasion', 'CompletionCount', 10]);
    expect(analyzeProgression(doc.raw).allReachable).toBe(true);
  });

  it('desbloqueio por estrelas: 3 × as conclusões que o jogo exigia, StarCount, carreira alcançável', () => {
    const m = setup();
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'guitar', mode: 'faithful', choices: defaultChoices(m, career), unlock: 'stars' });
    expect(plan.unlockMode).toBe('stars');
    expect(plan.changes.join(' ')).toMatch(/(Desbloqueio por estrelas|Unlock by stars): 3/);
    const doc = buildCampaignFromGameCareer(plan);
    expect(criteria(doc)).toEqual([
      ['Starting Out Small', 'StarCount', 0],
      ['Your First Real Gig', 'StarCount', 15],
      ['Making the Video', 'StarCount', 33],
      ['European Invasion', 'StarCount', 48],
      ['Big House Blues', 'StarCount', 63],
      ['Hottest Band on Earth', 'StarCount', 81],
      ['Live in Japan', 'StarCount', 96],
      ['Battle for Your Soul', 'StarCount', 111],
      ['Bonus Songs', 'StarCount', 0],
      ['Through the Fire and Flames', 'StarCount', 126],
    ]);
    expect(plan.tiers[1]!.unlockText).toMatch(/^(Junte 15 estrelas|Earn 15 stars)\.$/);
    expect(analyzeProgression(doc.raw).allReachable).toBe(true);
    expect(validatePreset({ doc, container: 'json', presetEntry: null, otherEntries: [] }).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('desbloqueio por estrelas mantém a folga do jogo ("4 de 5" = 12) e acompanha a redução (4 → 3 = 9)', () => {
    const o = JSON.parse(readFileSync(join(CATALOG, 'guitar-hero/gh3-legends-of-rock.json'), 'utf8'));
    o.careers[0].tiers[1].requirement = { kind: 'previous-tier', complete: 4 };
    const tpl = parseGameTemplate(o).template!;
    const c = tpl.careers[0]!;
    const full = libraryFor(c);
    const p1 = planGameCareer({ template: tpl, careerId: c.id, instrument: 'any', mode: 'adapted', choices: defaultChoices(new LibraryMatcher(full.lib, [], full.mappings), c), unlock: 'stars' });
    expect(p1.tiers[1]!.criteria).toBe(12);
    // O tier seguinte soma sobre as 4 exigidas (não sobre as 5 presentes): 3 × (4 + 6).
    expect(p1.tiers[2]!.criteria).toBe(30);
    const less = libraryFor(c, { without: new Set(['slow-ride', 'talk-dirty-to-me']) });
    const p2 = planGameCareer({ template: tpl, careerId: c.id, instrument: 'any', mode: 'adapted', choices: defaultChoices(new LibraryMatcher(less.lib, [], less.mappings), c), unlock: 'stars' });
    expect(p2.tiers[1]!.criteria).toBe(9);
  });

  it('carreira que já é por estrelas não muda com unlock "stars"; omitido = como no jogo', () => {
    const tpl = load(join(CATALOG, 'rock-band/the-beatles-rock-band.json'));
    const c = tpl.careers[0]!;
    const { lib, mappings } = libraryFor(c);
    const choices = defaultChoices(new LibraryMatcher(lib, [], mappings), c);
    const base = planGameCareer({ template: tpl, careerId: c.id, instrument: 'any', mode: 'faithful', choices });
    const stars = planGameCareer({ template: tpl, careerId: c.id, instrument: 'any', mode: 'faithful', choices, unlock: 'stars' });
    expect(stars.unlockMode).toBe('game');
    expect(stars.tiers.map((x) => [x.unlockType, x.criteria, x.unlockText])).toEqual(base.tiers.map((x) => [x.unlockType, x.criteria, x.unlockText]));
    expect(stars.changes).toEqual(base.changes);
    const gh = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices: defaultChoices(setup(), career) });
    expect(gh.unlockMode).toBe('game');
    expect(gh.tiers[1]!.unlockType).toBe('CompletionCount');
    // Green Day: por músicas, mas tudo começa liberado: nada a converter, nenhum aviso.
    const gd = load(join(CATALOG, 'rock-band/green-day-rock-band.json'));
    const gc = gd.careers[0]!;
    const g = libraryFor(gc);
    const gp = planGameCareer({ template: gd, careerId: gc.id, instrument: 'any', mode: 'faithful', choices: defaultChoices(new LibraryMatcher(g.lib, [], g.mappings), gc), unlock: 'stars' });
    expect(gp.unlockMode).toBe('game');
    expect(gp.changes.join(' ')).not.toMatch(/estrelas|stars/);
  });

  it('requisito de N músicas maior que o disponível é reduzido (4 → 3)', () => {
    const o = JSON.parse(readFileSync(join(CATALOG, 'guitar-hero/gh3-legends-of-rock.json'), 'utf8'));
    o.careers[0].tiers[1].requirement = { kind: 'previous-tier', complete: 4 };
    const tpl = parseGameTemplate(o).template!;
    const c = tpl.careers[0]!;
    const { lib, mappings } = libraryFor(c, { without: new Set(['slow-ride', 'talk-dirty-to-me']) });
    const plan = planGameCareer({ template: tpl, careerId: c.id, instrument: 'any', mode: 'adapted', choices: defaultChoices(new LibraryMatcher(lib, [], mappings), c) });
    expect(plan.tiers[1]!.criteria).toBe(3);
    expect(plan.changes.join(' ')).toMatch(/4.*3/);
  });

  it('ignorar e substituir uma música', () => {
    const m = setup();
    const choices = defaultChoices(m, career);
    const sub = { ...choices.get('slow-ride')!, kind: 'substitute' as const };
    choices.set('slow-ride', null);
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'adapted', choices: new Map([...choices, ['talk-dirty-to-me', { ...sub, kind: 'substitute' }]]), skip: new Set(['story-of-my-life']) });
    // A chart "Slow Ride" foi usada no lugar de "Talk Dirty to Me"; Slow Ride e Story of My Life ficam fora.
    expect(plan.omitted.map((o) => [o.song.id, o.reason])).toEqual([['slow-ride', 'missing'], ['story-of-my-life', 'skipped']]);
    const doc = buildCampaignFromGameCareer(plan);
    expect(songsOf(tiersOf(doc.raw)[0]!).map((s) => s['Description'])[0]).toMatch(/Slow Ride · .*Talk Dirty to Me/);
  });

  it('a mesma chart não entra duas vezes', () => {
    const m = setup();
    const choices = defaultChoices(m, career);
    choices.set('talk-dirty-to-me', choices.get('slow-ride')!);
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'adapted', choices });
    expect(plan.omitted.map((o) => o.reason)).toEqual(['duplicate']);
  });

  it('instrumento: charts sem bateria ficam de fora no adaptado e bloqueiam no fiel', () => {
    const m = setup([], GUITAR_EXPERT);
    const adapted = planGameCareer({ template: t, careerId: career.id, instrument: 'drums', mode: 'adapted', choices: defaultChoices(m, career, 'drums') });
    expect(adapted.blockers.map((b) => b.code)).toEqual(['game.empty']);
    expect(adapted.omitted.every((o) => o.reason === 'incompatible')).toBe(true);
    const faithful = planGameCareer({ template: t, careerId: career.id, instrument: 'drums', mode: 'faithful', choices: defaultChoices(m, career, 'drums') });
    expect(faithful.blockers.some((b) => b.code === 'game.incompatible')).toBe(true);
  });

  it('chart encontrada sem identidade (Source) não entra calada', () => {
    const { lib } = libraryFor(career);
    const m = new LibraryMatcher(lib, []);
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices: defaultChoices(m, career) });
    expect(plan.blockers.filter((b) => b.code === 'game.needs-identity')).toHaveLength(42);
    expect(plan.blockers.map((b) => b.code).filter((c) => c !== 'game.needs-identity')).toEqual(['game.empty']);
  });

  it('estrelas documentadas são escaladas quando faltam músicas', () => {
    const o = JSON.parse(readFileSync(join(CATALOG, 'guitar-hero/gh-metallica.json'), 'utf8'));
    o.careers[0].tiers[1].requirement = { kind: 'stars', value: 8, outOfSongs: 2 };
    const tpl = parseGameTemplate(o).template!;
    const c = tpl.careers[0]!;
    const full = libraryFor(c);
    const p1 = planGameCareer({ template: tpl, careerId: c.id, instrument: 'any', mode: 'adapted', choices: defaultChoices(new LibraryMatcher(full.lib, [], full.mappings), c) });
    expect([p1.tiers[1]!.unlockType, p1.tiers[1]!.criteria]).toEqual(['StarCount', 8]);
    const part = libraryFor(c, { without: new Set(['the-unforgiven']) });
    const p2 = planGameCareer({ template: tpl, careerId: c.id, instrument: 'any', mode: 'adapted', choices: defaultChoices(new LibraryMatcher(part.lib, [], part.mappings), c) });
    expect(p2.tiers[1]!.criteria).toBe(4);
  });

  it('lista de ausentes em texto e CSV', () => {
    const rows = [
      { tier: 'Starting Out Small', artist: 'Foghat', title: 'Slow Ride', version: null, role: 'song', required: true, reason: 'not in the library' },
      { tier: 'Bonus Songs', artist: 'Kaiser Chiefs', title: 'Ruby, "live"', version: null, role: 'song', required: false, reason: 'x' },
    ];
    const csv = missingListText('GH3', rows, 'csv');
    expect(csv.split('\r\n')[0]).toBe('tier,artist,title,version,role,required,reason');
    expect(csv).toContain('"Ruby, ""live"""');
    const txt = missingListText('GH3', rows, 'txt');
    expect(txt).toContain('[Starting Out Small]');
    expect(txt).toContain('- Foghat — Slow Ride: not in the library');
  });
});

describe('DLC: capítulos à parte', () => {
  /** Carreira + todas as DLCs do jogo, para montar a biblioteca sintética e as escolhas. */
  const withDlc = (t: GameTemplate, career: TemplateCareer): TemplateCareer => ({ ...career, tiers: [...career.tiers, ...dlcTemplateTiers(t.dlc)] });
  const setup = (t: GameTemplate, career: TemplateCareer, without: Iterable<string> = []) => {
    const all = withDlc(t, career);
    const { lib, mappings } = libraryFor(all, { without: new Set(without) });
    const m = new LibraryMatcher(lib, [], mappings);
    return { m, all, choices: defaultChoices(m, all) };
  };
  const allPacks = (t: GameTemplate) => new Set(t.dlc!.packs.map((p) => p.id));
  const gh5 = () => load(join(CATALOG, 'guitar-hero/guitar-hero-5.json'));

  it('músicas de DLC conferem com as tabelas da fonte; jogos sem DLC documentada ficam sem o bloco', () => {
    // Linhas das tabelas "Downloadable content" da Wikipedia (revisões citadas em sources).
    const expected: Record<string, [songs: number, packs: number, chapters: string[]]> = {
      'guitar-hero/guitar-hero-ii.json': [24, 8, ['DLC 2007']],
      'guitar-hero/gh3-legends-of-rock.json': [68, 23, ['DLC 2007', 'DLC 2008']],
      'guitar-hero/gh-world-tour.json': [158, 54, ['DLC 2008', 'DLC 2009']],
      'guitar-hero/guitar-hero-5.json': [164, 52, ['DLC 2009', 'DLC 2010']],
      'guitar-hero/gh-warriors-of-rock.json': [84, 14, ['DLC 2010', 'DLC 2011']],
      'guitar-hero/band-hero.json': [9, 3, ['DLC 2009', 'DLC 2010']],
      'rock-band/the-beatles-rock-band.json': [29, 4, ['DLC 2009']],
      // Rock Band 1–4: páginas anuais "<ano> in downloadable songs for the Rock Band series", por era.
      'rock-band/rock-band.json': [207, 55, ['DLC 2007', 'DLC 2008']],
      'rock-band/rock-band-2.json': [934, 199, ['DLC 2008', 'DLC 2009', 'DLC 2010']],
      'rock-band/rock-band-3.json': [665, 162, ['DLC 2010', 'DLC 2011', 'DLC 2012', 'DLC 2013', 'DLC 2015']],
      'rock-band/rock-band-4.json': [1094, 434, ['DLC 2015', 'DLC 2016', 'DLC 2017', 'DLC 2018', 'DLC 2019', 'DLC 2020', 'DLC 2021', 'DLC 2022', 'DLC 2023', 'DLC 2024']],
    };
    for (const file of templateFiles()) {
      const rel = relative(CATALOG, file).replace(/\\/g, '/');
      const t = load(file);
      const exp = expected[rel];
      if (!exp) {
        expect(t.dlc, rel).toBeNull();
        continue;
      }
      const tiers = dlcTemplateTiers(t.dlc);
      expect([tiers.reduce((n, x) => n + x.songs.length, 0), t.dlc!.packs.length, tiers.map((x) => x.name)], rel).toEqual(exp);
      // DLC nunca é obrigatória e nunca repete id de música do disco.
      const disc = new Set(t.careers.flatMap((c) => c.tiers.flatMap((x) => x.songs.map((s) => s.id))));
      for (const p of t.dlc!.packs) for (const s of p.songs) {
        expect(s.required).toBe(false);
        expect(disc.has(s.id)).toBe(false);
      }
      expect(t.sources.some((x) => x.url.includes('oldid='))).toBe(true);
    }
    expect(Object.keys(expected).every((k) => templateFiles().some((f) => relative(CATALOG, f).replace(/\\/g, '/') === k))).toBe(true);
  });

  it('capítulos por ano, em ordem de data; a escolha de pacotes filtra', () => {
    const t = gh3();
    const ch = dlcChapters(t.dlc);
    expect(ch.map((c) => c.year)).toEqual([2007, 2008]);
    const dates = ch.flatMap((c) => c.songs.map((x) => x.pack.released));
    expect([...dates].sort()).toEqual(dates);
    const only = dlcChapters(t.dlc, new Set(['foo-fighters-pack', 'death-magnetic']));
    expect(only.map((c) => [c.id, c.songs.map((x) => x.pack.id)[0], c.songs.length])).toEqual([
      ['dlc-2007', 'foo-fighters-pack', 3],
      // A fonte lista "Suicide & Redemption" em duas versões (J.H. e K.H.): 11 entradas.
      ['dlc-2008', 'death-magnetic', 11],
    ]);
    expect(dlcChapters(null)).toEqual([]);
  });

  it('validação: data, ids e pacotes vazios; o bloco não vai para campos desconhecidos', () => {
    const base = () => JSON.parse(readFileSync(join(CATALOG, 'guitar-hero/gh3-legends-of-rock.json'), 'utf8'));
    const o = base();
    o.dlc.packs[0].released = '2007-13-01';
    o.dlc.packs[1].id = o.dlc.packs[0].id;
    o.dlc.packs[2].songs[0].id = 'slow-ride';
    o.dlc.packs[3].songs = [];
    const paths = parseGameTemplate(o).issues.map((i) => i.path);
    expect(paths).toEqual(expect.arrayContaining(['dlc.packs[0].released', 'dlc.packs[1].id', 'dlc.packs[2].songs[0].id', 'dlc.packs[3].songs']));
    const ok = parseGameTemplate(base()).template!;
    expect(ok.extra).toEqual({});
    const month = base();
    month.dlc.packs[0].released = '2007-10';
    expect(parseGameTemplate(month).template!.dlc!.packs[0]!.released).toBe('2007-10');
    const none = base();
    delete none.dlc;
    expect(parseGameTemplate(none).template!.dlc).toBeNull();
  });

  it('carreira por músicas: DLC liberada desde o início ou só depois de toda a carreira', () => {
    const t = gh3();
    const career = t.careers[0]!;
    const { choices } = setup(t, career);
    const start = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices, dlc: { packIds: allPacks(t), unlock: 'start' } });
    expect(start.blockers).toEqual([]);
    const doc = buildCampaignFromGameCareer(start);
    const tiers = tiersOf(doc.raw);
    expect(tiers.slice(-2).map((x) => [x['Name'], x['IsBonus'], x['UnlockType'], x['UnlockCriteria']])).toEqual([
      ['DLC 2007', true, 'CompletionCount', 0],
      ['DLC 2008', true, 'CompletionCount', 0],
    ]);
    // "The Devil Went Down to Georgia" do Boss Battle Pack usaria a mesma chart da batalha do disco.
    expect(start.dlcOmitted.map((o) => [o.song.title, o.reason])).toEqual([['The Devil Went Down to Georgia', 'duplicate']]);
    expect(start.dlc).toMatchObject({ songs: 68, included: 67, chapters: 2, unlock: 'start' });
    expect(start.omitted).toEqual([]);
    expect(songsOf(tiers.at(-2)!).map((s) => s['Description'])[0]).toBe('Carcinogen Crush · DLC: Companion Pack');

    const after = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices, dlc: { packIds: allPacks(t), unlock: 'after-main' } });
    const doc2 = buildCampaignFromGameCareer(after);
    expect(tiersOf(doc2.raw).slice(-2).map((x) => x['UnlockCriteria'])).toEqual([42, 42]);
    expect(analyzeProgression(doc2.raw).allReachable).toBe(true);
    expect(validatePreset({ doc: doc2, container: 'json', presetEntry: null, otherEntries: [] }).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('carreira por músicas convertida para estrelas: DLC "depois da carreira" = 3 estrelas por música principal', () => {
    const t = gh3();
    const career = t.careers[0]!;
    const { choices } = setup(t, career);
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices, dlc: { packIds: allPacks(t), unlock: 'after-main' }, unlock: 'stars' });
    const doc = buildCampaignFromGameCareer(plan);
    expect(tiersOf(doc.raw).slice(-2).map((x) => [x['UnlockType'], x['UnlockCriteria']])).toEqual([
      ['StarCount', 126],
      ['StarCount', 126],
    ]);
    expect(analyzeProgression(doc.raw).allReachable).toBe(true);
  });

  it('carreira por estrelas: "depois da carreira" vira 3 estrelas por música principal (adaptação avisada)', () => {
    const t = gh5();
    const career = t.careers[0]!;
    const { choices } = setup(t, career);
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices, dlc: { packIds: allPacks(t), unlock: 'after-main' } });
    const doc = buildCampaignFromGameCareer(plan);
    const dlcTiers = tiersOf(doc.raw).filter((x) => String(x['Name']).startsWith('DLC '));
    expect(dlcTiers.map((x) => [x['UnlockType'], x['UnlockCriteria']])).toEqual([
      ['StarCount', 255],
      ['StarCount', 255],
    ]);
    expect(plan.changes.join(' ')).toMatch(/3 (estrelas|stars)/);
    expect(analyzeProgression(doc.raw).allReachable).toBe(true);
  });

  it('DLC ausente nunca bloqueia o modo Fiel e não muda o % principal', () => {
    const t = gh3();
    const career = t.careers[0]!;
    const dlcIds = t.dlc!.packs.flatMap((p) => p.songs.map((s) => s.id));
    const { m, all, choices } = setup(t, career, dlcIds);
    const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices, dlc: { packIds: allPacks(t), unlock: 'start' } });
    expect(plan.blockers).toEqual([]);
    // A única "encontrada" usaria a mesma chart da batalha do disco: fica de fora como repetida.
    expect(plan.dlc).toMatchObject({ included: 0, chapters: 0 });
    expect(plan.dlcOmitted).toHaveLength(68);
    expect(plan.tiers.some((x) => x.isDlc)).toBe(false);
    const matches = m.matchCareer(all, 'any');
    expect(availabilityTotals(career, matches)).toMatchObject({ required: 42, foundRequired: 42, percent: 100 });
    // Só a batalha do disco "The Devil Went Down to Georgia" também corresponde à do Boss Battle Pack.
    expect(dlcAvailability(t.dlc, matches)).toMatchObject({ songs: 68, found: 1, percent: 1.5 });
    // Sem escolha de pacotes, nada de DLC.
    expect(planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices, dlc: { packIds: new Set(), unlock: 'start' } }).dlc).toBeNull();
  });

  it('Rock Band 1–4: cada jogo só tem a DLC da sua era, e a maior monta inteira nas duas regras', () => {
    // Lançamento norte-americano de cada jogo; a era vai até a véspera do seguinte.
    const eras: [file: string, from: string, until: string][] = [
      ['rock-band/rock-band.json', '2007-11-20', '2008-09-14'],
      ['rock-band/rock-band-2.json', '2008-09-14', '2010-10-26'],
      ['rock-band/rock-band-3.json', '2010-10-26', '2015-10-06'],
      ['rock-band/rock-band-4.json', '2015-10-06', '9999'],
    ];
    for (const [file, from, until] of eras) {
      for (const p of load(join(CATALOG, file)).dlc!.packs) {
        expect(p.released >= from && p.released < until, `${file} ${p.id} ${p.released}`).toBe(true);
      }
    }
    const t = load(join(CATALOG, 'rock-band/rock-band-4.json'));
    const career = t.careers[0]!;
    const { choices } = setup(t, career);
    for (const unlock of ['start', 'after-main'] as const) {
      for (const rule of [undefined, 'stars'] as const) {
        const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'faithful', choices, dlc: { packIds: allPacks(t), unlock }, unlock: rule });
        expect(plan.blockers).toEqual([]);
        expect(plan.dlc).toMatchObject({ songs: 1094, chapters: 10 });
        const doc = buildCampaignFromGameCareer(plan);
        expect(tiersOf(doc.raw).at(-1)!['Name']).toBe('DLC 2024');
        expect(analyzeProgression(doc.raw).allReachable).toBe(true);
        expect(validatePreset({ doc, container: 'json', presetEntry: null, otherEntries: [] }).issues.filter((i) => i.severity === 'error')).toEqual([]);
      }
    }
  });

  it('remover músicas ao acaso (disco e DLC) nunca gera requisitos impossíveis, nas duas regras', () => {
    for (const t of [gh3(), gh5()]) {
      const career = t.careers[0]!;
      let seed = 11;
      const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
      const ids = withDlc(t, career).tiers.flatMap((x) => x.songs.map((s) => s.id));
      for (let round = 0; round < 60; round++) {
        const p = rand();
        const { choices } = setup(t, career, ids.filter(() => rand() < p));
        const unlock = round % 2 ? 'after-main' : 'start';
        const plan = planGameCareer({ template: t, careerId: career.id, instrument: 'any', mode: 'adapted', choices, dlc: { packIds: allPacks(t), unlock } });
        if (plan.blockers.length > 0) {
          expect(plan.blockers.map((b) => b.code)).toEqual(['game.empty']);
          continue;
        }
        const doc = buildCampaignFromGameCareer(plan);
        expect(analyzeProgression(doc.raw).allReachable).toBe(true);
        expect(validatePreset({ doc, container: 'json', presetEntry: null, otherEntries: [] }).issues.filter((i) => i.severity === 'error')).toEqual([]);
      }
    }
  });
});
