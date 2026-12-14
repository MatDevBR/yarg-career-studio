import { describe, expect, it, beforeAll } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualTupleIdentity, readPresetFile, setLocale, tiersOf } from '@ycs/core';
import { Studio } from '../studio.ts';
import { gradientPng } from '../ai/providers/index.ts';

const CATALOG = join(import.meta.dirname, '..', '..', '..', '..', 'catalog', 'games');
const GH3 = JSON.parse(readFileSync(join(CATALOG, 'guitar-hero', 'gh3-legends-of-rock.json'), 'utf8'));

/** songs.json sintético com o GH3 inteiro menos algumas músicas, mais versões extras. */
function writeLibrary(dir: string): string {
  const rows: object[] = [];
  for (const t of GH3.careers[0].tiers) {
    for (const s of t.songs) {
      if (['schools-out', 'ruby'].includes(s.id)) continue;
      rows.push({ Name: s.title, Artist: s.artist, Charter: 'Tester', chartsAvailable: 16 });
    }
  }
  rows.push({ Name: "School's Out (Live)", Artist: 'Alice Cooper', Charter: 'Tester', chartsAvailable: 16 });
  rows.push({ Name: 'Slow Ride', Artist: 'Foghat', Charter: 'Outro', chartsAvailable: 16 + (1 << 22) });
  // Duas músicas de DLC do GH3 (Foo Fighters Pack); a terceira do pacote fica ausente.
  rows.push({ Name: 'All My Life', Artist: 'Foo Fighters', Charter: 'Tester', chartsAvailable: 16 });
  rows.push({ Name: 'The Pretender', Artist: 'Foo Fighters', Charter: 'Tester', chartsAvailable: 16 });
  const file = join(dir, 'songs.json');
  writeFileSync(file, JSON.stringify(rows));
  return file;
}

describe('Game Careers no Studio (pasta temporária, sem rede)', () => {
  let root: string;
  let studio: Studio;

  beforeAll(async () => {
    setLocale('pt-BR');
    root = mkdtempSync(join(tmpdir(), 'ycs-games-'));
    // Um template do usuário (cópia com outro id) e um inválido: o catálogo não pode cair.
    const userGames = join(root, 'catalog', 'games');
    mkdirSync(userGames, { recursive: true });
    writeFileSync(join(userGames, 'meu-jogo.json'), JSON.stringify({ ...GH3, id: 'meu-jogo', game: { ...GH3.game, title: 'Meu Jogo' } }));
    writeFileSync(join(userGames, 'quebrado.json'), '{ "format": "ycs-game-career", ');
    studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, catalogDir: CATALOG });
    await studio.importLibrary(writeLibrary(root));
    // Identidade das charts (no app real vem do scan das pastas; aqui, mapeamento manual).
    for (const e of studio.library.snapshot!.entries) await studio.mappings.set({ chartKey: e.key, identity: manualTupleIdentity(e, 'customs'), provenance: { kind: 'user-manual', note: 'teste' } });
  });

  it('lista os jogos embutidos e os do usuário; o template quebrado aparece como inválido', () => {
    const c = studio.catalog.list();
    const ids = c.games.map((g) => g.id);
    expect(ids).toEqual(expect.arrayContaining(['gh3-legends-of-rock', 'gh-metallica', 'rock-band', 'the-beatles-rock-band', 'stage-tour', 'meu-jogo']));
    expect(c.games.find((g) => g.id === 'meu-jogo')!.origin).toBe('user');
    expect(c.invalid.map((i) => i.file)).toEqual(['quebrado.json']);
    expect(c.games.every((g) => g.coverUrl === null)).toBe(true);
  });

  it('detalhe traz adaptações, lacunas e fontes no idioma atual', () => {
    const d = studio.catalog.detail('gh3-legends-of-rock');
    expect(d.adaptations.length).toBeGreaterThan(0);
    expect(d.unverified.length).toBeGreaterThan(0);
    expect(d.sources[0]!.url).toMatch(/^https:\/\//);
    expect(d.careerTiers['solo-guitar']![1]!.requirement).toMatch(/Concluir todas/);
  });

  it('verificação: totais, prováveis e versões alternativas', () => {
    const r = studio.catalog.check('gh3-legends-of-rock', 'solo-guitar', 'guitar');
    expect(r.libraryLoaded).toBe(true);
    expect(r.totals).toMatchObject({ songs: 67, required: 42, foundRequired: 41, probable: 1, missing: 1 });
    expect(r.totals.percent).toBeCloseTo(97.6, 1);
    const tier2 = r.tiers[1]!;
    const so = tier2.songs.find((s) => s.id === 'schools-out')!;
    expect(so.status).toBe('probable');
    // Sem exata, a provável vem escolhida (o preview avisa para conferir).
    expect(so.preselected).toBe(so.candidates[0]!.chartKey);
    const slow = r.tiers[0]!.songs.find((s) => s.id === 'slow-ride')!;
    expect(slow.candidates.filter((c) => c.kind === 'exact')).toHaveLength(2);
  });

  it('modo fiel bloqueia e informa a música que falta; a lista de ausentes sai em texto e CSV', () => {
    const input = { templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'guitar' as const, mode: 'faithful' as const, choices: {}, skip: [] };
    const p = studio.catalog.preview(input);
    // School's Out tem só a provável: vem escolhida e avisada. Ruby (opcional) falta de verdade.
    expect(p.canCreate).toBe(true);
    expect(p.blockers).toEqual([]);
    expect(p.warnings[0]).toMatch(/1 música\(s\) com correspondência provável foram escolhidas automaticamente.*School's Out/);
    const txt = studio.catalog.missingList(input, 'txt');
    expect(txt.count).toBe(1);
    expect(txt.text).toContain('Ruby');
    expect(studio.catalog.missingList(input, 'csv').text.split('\r\n')[0]).toMatch(/^tier,artist,title/);
    // Recusar a escolha automática ("— nenhuma —") volta a bloquear por ela, sem aviso de escolha automática.
    expect(studio.catalog.preview({ ...input, choices: { 'schools-out': null } }).canCreate).toBe(false);
    const refused = studio.catalog.preview({ ...input, choices: { 'schools-out': null } });
    expect(refused.blockers.join(' ')).toMatch(/School's Out/);
    expect(refused.warnings.join(' ')).not.toMatch(/automaticamente/);
    expect(studio.catalog.missingList({ ...input, choices: { 'schools-out': null } }, 'txt').count).toBe(2);
  });

  it('confirmar a provável libera o modo fiel; cria projeto novo, editável e exportável', async () => {
    const check = studio.catalog.check('gh3-legends-of-rock', 'solo-guitar', 'guitar');
    const so = check.tiers[1]!.songs.find((s) => s.id === 'schools-out')!;
    const input = { templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'guitar' as const, mode: 'faithful' as const, choices: { 'schools-out': so.candidates[0]!.chartKey }, skip: [], name: 'Meu GH3' };
    expect(studio.catalog.preview(input).canCreate).toBe(true);
    const before = (await studio.listProjects()).length;
    const vm = await studio.catalogCreate(input);
    expect((await studio.listProjects()).length).toBe(before + 1);
    expect(vm.summary.origin).toMatchObject({ kind: 'game', templateId: 'gh3-legends-of-rock', mode: 'faithful' });
    expect(vm.campaign.name).toBe('Meu GH3');
    expect(vm.tiers).toHaveLength(10);
    // Edição pelo editor existente.
    const edited = await studio.command(vm.summary.id, { type: 'setTier', tierId: vm.tiers[0]!.id, fields: { Name: 'Começando' } });
    expect(edited.tiers[0]!.name).toBe('Começando');
    // Exportação pelo fluxo normal.
    const out = join(mkdtempSync(join(tmpdir(), 'ycs-games-out-')), 'gh3.preset');
    const res = await studio.exportProject(vm.summary.id, out);
    expect(res.blockers).toEqual([]);
    expect(res.ok).toBe(true);
    const pkg = readPresetFile(readFileSync(out), out);
    expect(tiersOf(pkg.doc.raw)[1]!['UnlockType']).toBe('CompletionCount');
    // O template não foi tocado.
    expect(JSON.parse(readFileSync(join(CATALOG, 'guitar-hero', 'gh3-legends-of-rock.json'), 'utf8'))).toEqual(GH3);
  });

  it('modo adaptado: cria sem as ausentes e com requisito ajustado', async () => {
    const input = { templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'any' as const, mode: 'adapted' as const, choices: {}, skip: ['story-of-my-life'] };
    const p = studio.catalog.preview(input);
    expect(p.canCreate).toBe(true);
    expect(p.omitted.map((o) => o.title)).toEqual(['Story of My Life', 'Ruby']);
    expect(p.tiers[1]!.unlock).toMatch(/4 músicas/);
    const vm = await studio.catalogCreate(input);
    expect(vm.summary.songCount).toBe(65); // School's Out entra pela provável escolhida automaticamente
  });

  it('desbloqueio por estrelas: preview mostra "Junte N estrelas" e o .preset exportado usa StarCount', async () => {
    const input = { templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'any' as const, mode: 'adapted' as const, choices: {}, skip: [], unlock: 'stars' as const };
    const p = studio.catalog.preview(input);
    expect(p.unlockMode).toBe('stars');
    expect(p.tiers[1]!.unlock).toMatch(/^Junte \d+ estrelas\.$/);
    expect(p.changes.join(' ')).toMatch(/Desbloqueio por estrelas/);
    expect(studio.catalog.preview({ ...input, unlock: undefined }).unlockMode).toBe('game');
    const vm = await studio.catalogCreate(input);
    const out = join(mkdtempSync(join(tmpdir(), 'ycs-games-stars-')), 'gh3-stars.preset');
    const res = await studio.exportProject(vm.summary.id, out);
    expect(res.ok).toBe(true);
    const tiers = tiersOf(readPresetFile(readFileSync(out), out).doc.raw);
    expect(tiers.filter((x) => !x['IsBonus']).every((x) => x['UnlockType'] === 'StarCount')).toBe(true);
  });

  it('substituta: qualquer chart da biblioteca pode ocupar o lugar de uma ausente', () => {
    const lib = studio.getLibrary();
    const other = lib.charts.find((c) => c.name === 'Paranoid')!;
    const p = studio.catalog.preview({ templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'any', mode: 'adapted', choices: { 'schools-out': other.key, paranoid: null }, skip: [] });
    expect(p.changes.join(' ')).toMatch(/School's Out.*substituída.*Paranoid/);
  });

  it('capa: importa PNG, aparece no catálogo e vira fundo da campanha criada', async () => {
    await expect(studio.catalog.setCover('gh3-legends-of-rock', new TextEncoder().encode('não é imagem'))).rejects.toThrow(/PNG ou JPEG/);
    await studio.catalog.setCover('gh3-legends-of-rock', gradientPng(64, 64, 1));
    expect(studio.catalog.list().games.find((g) => g.id === 'gh3-legends-of-rock')!.coverUrl).toMatch(/^ycs-media:\/\/catalog\/gh3-legends-of-rock\?v=/);
    const vm = await studio.catalogCreate({ templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'any', mode: 'adapted', choices: {}, skip: [] });
    expect(vm.summary.backgroundUrl).not.toBeNull();
    await studio.catalog.removeCover('gh3-legends-of-rock');
    expect(studio.catalog.coverPath('gh3-legends-of-rock')).toBeNull();
  });

  it('DLC: detalhe por pacote, conferência à parte e busca de charts acha a música', () => {
    const list = studio.catalog.list().games;
    expect(list.find((g) => g.id === 'gh3-legends-of-rock')!.dlcSongCount).toBe(68);
    expect(list.find((g) => g.id === 'gh-metallica')!.dlcSongCount).toBe(0);
    const d = studio.catalog.detail('gh3-legends-of-rock');
    expect(d.dlc).toMatchObject({ songCount: 68, platforms: ['Xbox 360', 'PlayStation 3'] });
    expect(d.dlc!.packs[0]).toMatchObject({ id: 'companion-pack', name: 'Companion Pack', released: '2007-10-31', year: 2007 });
    expect(studio.catalog.detail('gh-metallica').dlc).toBeNull();

    const r = studio.catalog.check('gh3-legends-of-rock', 'solo-guitar', 'guitar');
    // O total principal não muda com a DLC.
    expect(r.totals).toMatchObject({ songs: 67, required: 42, foundRequired: 41 });
    const foo = r.dlc!.packs.find((p) => p.id === 'foo-fighters-pack')!;
    expect([foo.found, foo.total, foo.songs.map((x) => x.status)]).toEqual([2, 3, ['found', 'found', 'missing']]);
    // Encontradas: as duas do Foo Fighters e a batalha "The Devil Went Down to Georgia", igual à do disco.
    expect(r.dlc!.totals).toMatchObject({ songs: 68, found: 3 });
    expect(studio.catalog.templateSong('gh3-legends-of-rock', 'dlc-this-is-a-call').song.title).toBe('This Is a Call');
  });

  it('DLC: capítulo à parte depois da carreira, exportado e relido; lista de ausentes inclui a DLC', async () => {
    const input = {
      templateId: 'gh3-legends-of-rock',
      careerId: 'solo-guitar',
      instrument: 'any' as const,
      mode: 'adapted' as const,
      choices: {},
      skip: [],
      dlc: { packIds: ['foo-fighters-pack', 'pacote-que-nao-existe'], unlock: 'after-main' as const },
    };
    const p = studio.catalog.preview(input);
    expect(p.dlc).toMatchObject({ packs: 1, songs: 3, included: 2, chapters: 1, unlock: 'after-main' });
    expect(p.tiers.at(-1)).toMatchObject({ name: 'DLC 2007', isBonus: true, isDlc: true, songs: 2 });
    expect(p.tiers.at(-1)!.unlock).toMatch(/Conclua todas/);
    // DLC ausente não aparece como "fora da campanha" do jogo original.
    expect(p.omitted.map((o) => o.title)).toEqual(['Ruby']);

    const vm = await studio.catalogCreate(input);
    const out = join(mkdtempSync(join(tmpdir(), 'ycs-games-dlc-')), 'gh3-dlc.preset');
    expect((await studio.exportProject(vm.summary.id, out)).ok).toBe(true);
    const tiers = tiersOf(readPresetFile(readFileSync(out), out).doc.raw);
    const last = tiers.at(-1)!;
    expect([last['Name'], last['IsBonus'], last['UnlockType'], last['UnlockCriteria']]).toEqual(['DLC 2007', true, 'CompletionCount', 42]);

    const txt = studio.catalog.missingList(input, 'txt').text;
    expect(txt).toContain('[DLC 2007]');
    expect(txt).toMatch(/Foo Fighters — This Is a Call \(DLC: Foo Fighters Pack/);
    // Sem DLC escolhida, a lista é só do jogo.
    expect(studio.catalog.missingList({ ...input, dlc: undefined }, 'txt').text).not.toContain('DLC');
  });

  it('entradas inválidas da interface são recusadas', () => {
    expect(() => studio.catalog.preview({ templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'any', mode: 'adapted', choices: {}, skip: [], dlc: { packIds: ['single'], unlock: 'never' as never } })).toThrow(/DLC/);
    expect(() => studio.catalog.check('gh3-legends-of-rock', 'solo-guitar', 'kazoo' as never)).toThrow(/Instrumento/);
    expect(() => studio.catalog.check('nao-existe', 'x', 'any')).toThrow(/não encontrado/);
    expect(() => studio.catalog.preview({ templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'any', mode: 'x' as never, choices: {}, skip: [] })).toThrow(/Modo/);
    expect(() => studio.catalog.preview({ templateId: 'gh3-legends-of-rock', careerId: 'solo-guitar', instrument: 'any', mode: 'adapted', choices: {}, skip: [], unlock: 'coins' as never })).toThrow(/desbloqueio/);
  });
});
