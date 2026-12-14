import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualTupleIdentity, setLocale } from '@ycs/core';
import { Studio } from '../studio.ts';
import { ChartSourceError } from './provider.ts';

const CATALOG = join(import.meta.dirname, '..', '..', '..', '..', 'catalog', 'games');
const GH3 = JSON.parse(readFileSync(join(CATALOG, 'guitar-hero', 'gh3-legends-of-rock.json'), 'utf8'));
const RUBY = { kind: 'template' as const, templateId: 'gh3-legends-of-rock', songId: 'ruby', instrument: 'guitar' as const };

describe('Fontes de charts: camada da interface (rede simulada, pasta temporária)', () => {
  let root: string;
  let songs: string;
  let studio: Studio;

  beforeAll(async () => {
    setLocale('pt-BR');
    root = mkdtempSync(join(tmpdir(), 'ycs-sources-ui-'));
    songs = join(root, 'Songs');
    mkdirSync(songs);
    studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, catalogDir: CATALOG, appVersion: '0.4.0-test', sourcesFake: true });
    const rows = GH3.careers[0].tiers.flatMap((t: { songs: { id: string; title: string; artist: string }[] }) => t.songs).filter((s: { id: string }) => s.id !== 'ruby').map((s: { title: string; artist: string }) => ({ Name: s.title, Artist: s.artist, Charter: 'Tester', chartsAvailable: 16 }));
    writeFileSync(join(root, 'songs.json'), JSON.stringify(rows));
    await studio.importLibrary(join(root, 'songs.json'));
    for (const e of studio.library.snapshot!.entries) await studio.mappings.set({ chartKey: e.key, identity: manualTupleIdentity(e, 'customs'), provenance: { kind: 'user-manual', note: 'teste' } });
  });

  it('começa desligado: status padrão e nenhuma busca nem instalação', async () => {
    const st = studio.sources.status();
    expect(st).toMatchObject({ enabled: false, destDir: null, noVideo: true, folderPerCampaign: true, installs: 0, fake: true });
    expect(st.destWarning).toMatch(/Escolha a pasta/);
    await expect(studio.sources.searchDTO(await studio.sourcesWant(RUBY))).rejects.toBeInstanceOf(ChartSourceError);
    expect(() => studio.sources.install(1)).toThrow(/desativada/);
    expect(existsSync(join(root, 'sources', 'settings.json'))).toBe(false);
  });

  it('configurações: grava, avisa destino fora das pastas de músicas e recusa pasta inexistente', async () => {
    await expect(studio.sources.saveSettings({ destDir: join(root, 'nao-existe') })).rejects.toThrow(/não existe/);
    await studio.scan.setFolders([join(root, 'OutraPasta')]);
    let st = await studio.sources.saveSettings({ enabled: true, destDir: songs });
    expect(st).toMatchObject({ enabled: true, destDir: songs });
    expect(st.destWarning).toMatch(/não está entre as pastas de músicas/);
    await studio.scan.setFolders([songs]);
    st = studio.sources.status();
    expect(st.destWarning).toBeNull();
    expect(st.songFolders).toEqual([songs]);
    expect(JSON.parse(readFileSync(join(root, 'sources', 'settings.json'), 'utf8'))).toMatchObject({ enabled: true, destDir: songs, noVideo: true });
  });

  it('pedido de busca vem do template (com dicas de origem) ou da música do projeto', async () => {
    const w = await studio.sourcesWant(RUBY);
    expect(w).toMatchObject({ title: 'Ruby', artist: 'Kaiser Chiefs', instrument: 'guitar', originHints: { icons: ['gh3'], packNames: ['Guitar Hero III: Legends of Rock'] } });
    await expect(studio.sourcesWant({ ...RUBY, instrument: 'flauta' as never })).rejects.toThrow(/Instrumento inválido/);
    await expect(studio.sourcesWant({ ...RUBY, songId: 'nada' })).rejects.toThrow(/não encontrada/);
  });

  it('busca para a interface: classificada, sem a chart sem guitarra, com RhythmVerse e uma só pré-selecionada', async () => {
    const r = await studio.sources.searchDTO(await studio.sourcesWant(RUBY));
    expect(r.query).toBe('Ruby Kaiser Chiefs');
    expect(r.excluded.map((x) => x.charter)).toEqual(['Só Teclado']);
    expect(r.results.filter((x) => x.preselected)).toHaveLength(1);
    // A origem aparece, mas a versão do jogo não sobe na lista.
    expect(r.results[0]).toMatchObject({ charter: 'Outro Charter', confidence: 'high', support: 'yes', owned: null });
    expect(r.results.find((x) => x.charter === 'Charter Exemplo')).toMatchObject({ origin: 'Guitar Hero III: Legends of Rock (gh3)', originMatch: true, confidence: 'high' });
    // Configuração antiga com a opção removida: ignorada, sem erro e sem mudar a ordem.
    const st = await studio.sources.saveSettings({ preferOrigin: true } as never);
    expect(st).not.toHaveProperty('preferOrigin');
    const again = await studio.sources.searchDTO(await studio.sourcesWant(RUBY));
    expect(again.results[0]!.charter).toBe('Outro Charter');
    expect(r.results.find((x) => x.charter === 'Charter Cover')!.confidence).toBe('low');
    expect(r.rhythmVerse.copyText).toBe('Kaiser Chiefs - Ruby');
    expect(studio.sources.pageUrl(r.results[0]!.chartId)).toMatch(/^https:\/\/www\.enchor\.us\/chart\/[a-f0-9]{32}$/);
    // Modo simulado: o cache de buscas não vai para o disco (os arquivos falsos só existem neste processo).
    expect(existsSync(join(root, 'sources', 'cache'))).toBe(false);
  });

  it('instalar por chartId: só charts vistas numa busca; depois a música aparece como pendente', async () => {
    expect(() => studio.sources.install(123)).toThrow(/busca recente/);
    const r = await studio.sources.searchDTO(await studio.sourcesWant(RUBY));
    const jobs = studio.sources.install(r.results.find((x) => x.charter === 'Charter Exemplo')!.chartId);
    expect(jobs[0]).toMatchObject({ state: expect.stringMatching(/queued|downloading/), charter: 'Charter Exemplo' });
    await studio.sources.settled();
    expect(studio.sources.jobsDTO()[0]!.state).toBe('done');
    const [inst] = studio.sources.installsDTO();
    expect(inst).toMatchObject({ title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Charter Exemplo', pending: true, missing: false });
    const ruby = studio.catalog.check('gh3-legends-of-rock', 'solo-guitar', 'guitar').tiers.flatMap((t) => t.songs).find((s) => s.id === 'ruby')!;
    expect(ruby.candidates[0]).toMatchObject({ pending: true, fit: 'yes' });
    const again = await studio.sources.searchDTO(await studio.sourcesWant(RUBY));
    expect(again.results.find((x) => x.charter === 'Charter Exemplo')!.owned).toBe('installed');
    expect(await studio.sources.undo(inst!.id)).toBe('removed');
    expect(studio.sources.installsDTO()).toEqual([]);
  });

  it('pasta por campanha: o nome vem do jogo (ou do projeto); desligada, vai para o destino', async () => {
    expect(await studio.sourcesCampaign(RUBY)).toBe('Guitar Hero III: Legends of Rock');
    expect(await studio.sourcesCampaign({ ...RUBY, songId: 'nada' })).toBeNull();
    expect(await studio.sourcesCampaign({ kind: 'project', projectId: 'nao-existe', entryId: 'x', instrument: 'guitar' })).toBeNull();
    expect(await studio.sourcesCampaign(undefined)).toBeNull();
    const r = await studio.sources.searchDTO(await studio.sourcesWant(RUBY));
    const pick = r.results.find((x) => x.preselected)!.chartId;
    studio.sources.install(pick, { campaign: await studio.sourcesCampaign(RUBY) });
    await studio.sources.settled();
    const [inst] = studio.sources.installsDTO();
    expect(inst!.path.startsWith(join(songs, 'Guitar Hero III Legends of Rock') + (process.platform === 'win32' ? '\\' : '/'))).toBe(true);
    expect(await studio.sources.undo(inst!.id)).toBe('removed');
    await studio.sources.saveSettings({ folderPerCampaign: false });
    studio.sources.install(pick, { campaign: 'Guitar Hero III: Legends of Rock' });
    await studio.sources.settled();
    expect(studio.sources.installsDTO()[0]!.path.startsWith(join(songs, 'Guitar Hero III Legends of Rock'))).toBe(false);
    expect(readdirSync(songs).filter((n) => n.endsWith('.sng'))).toHaveLength(1);
    for (const i of studio.sources.installsDTO()) expect(await studio.sources.undo(i.id)).toBe('removed');
    await studio.sources.saveSettings({ folderPerCampaign: true });
  });

  it('lote: várias buscas seguidas e depois instalar as escolhidas, cada uma com os metadados certos', async () => {
    const SCHOOL = { ...RUBY, songId: 'schools-out' };
    const a = await studio.sources.searchDTO(await studio.sourcesWant(RUBY));
    const b = await studio.sources.searchDTO(await studio.sourcesWant(SCHOOL));
    studio.sources.install(a.results.find((x) => x.preselected)!.chartId);
    studio.sources.install(b.results.find((x) => x.preselected)!.chartId);
    await studio.sources.settled();
    expect(studio.sources.installsDTO().map((i) => `${i.artist} - ${i.title}`).sort()).toEqual(['Alice Cooper - School\'s Out', 'Kaiser Chiefs - Ruby']);
    for (const i of studio.sources.installsDTO()) expect(await studio.sources.undo(i.id)).toBe('removed');
  });

  it('desligar de novo bloqueia tudo; limpar cache funciona', async () => {
    await studio.sources.saveSettings({ enabled: false });
    await expect(studio.sources.searchDTO(await studio.sourcesWant(RUBY))).rejects.toThrow(/desativada/);
    expect(await studio.sources.clearCache()).toBeGreaterThan(0);
  });
});
