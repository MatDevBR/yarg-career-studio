import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setLocale, type SongIdentity } from '@ycs/core';
import { Studio } from '../studio.ts';

const CATALOG = join(import.meta.dirname, '..', '..', '..', '..', 'catalog', 'games');
const RUBY = { kind: 'template' as const, templateId: 'gh3-legends-of-rock', songId: 'ruby', instrument: 'guitar' as const };

async function openStudio(name: string): Promise<{ root: string; studio: Studio }> {
  const root = mkdtempSync(join(tmpdir(), `ycs-share-${name}-`));
  mkdirSync(join(root, 'Songs'));
  const studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, catalogDir: CATALOG, appVersion: '0.4.0-test', sourcesFake: true });
  await studio.sources.saveSettings({ enabled: true, destDir: join(root, 'Songs') });
  return { root, studio };
}

describe('Compartilhamento: dicas de charts ao lado do .preset (rede simulada)', () => {
  let out: string;
  let a: Studio;
  let aRoot: string;
  let presetPath: string;
  let chosen: { chartId: number; charter: string | null };

  beforeAll(async () => {
    setLocale('pt-BR');
    ({ studio: a, root: aRoot } = await openStudio('autor'));
    out = mkdtempSync(join(tmpdir(), 'ycs-share-out-'));
    presetPath = join(out, 'Minha campanha.preset');
  });

  it('quem compartilha: exportar grava o arquivo de dicas só com a chart instalada pelo app', async () => {
    // Instala a chart que NÃO é a primeira sugestão, para provar que quem recebe acha a mesma.
    const r = await a.sources.searchDTO(await a.sourcesWant(RUBY));
    const pick = r.results.find((x) => x.charter === 'Charter Exemplo')!;
    expect(pick.preselected).toBe(false);
    chosen = { chartId: pick.chartId, charter: pick.charter };
    a.sources.install(pick.chartId);
    await a.sources.settled();
    const inst = a.sources.installs()[0]!;
    expect(inst.chartHash).toBeNull(); // o Encore simulado não informa chartHash

    let vm = await a.createProject({ name: 'Minha campanha' });
    const tierId = vm.tiers[0]?.id ?? (await a.command(vm.summary.id, { type: 'addTier', name: 'Capítulo 1' })).tiers[0]!.id;
    const identity: SongIdentity = { Identifier: 'SongTuple', SongTuple: { Artist: inst.song.artist, Title: inst.song.name, Source: inst.song.source, Charter: inst.song.charter } };
    vm = await a.command(vm.summary.id, { type: 'addSong', tierId, identity });
    vm = await a.command(vm.summary.id, { type: 'addSong', tierId, identity: { Identifier: 'SongTuple', SongTuple: { Artist: 'Outra Banda', Title: 'Sem dica', Source: 'customs', Charter: 'X' } } });

    const res = await a.exportProject(vm.summary.id, presetPath, { draft: true });
    expect(res.ok).toBe(true);
    expect(res.hints).toEqual({ path: join(out, 'Minha campanha.chart-sources.json'), count: 1 });
    const text = readFileSync(res.hints.path!, 'utf8');
    const file = JSON.parse(text);
    expect(file).toMatchObject({ format: 'ycs-chart-sources', version: 1, presetId: vm.summary.presetId });
    expect(file.songs).toEqual([{ entryId: vm.tiers[0]!.songs[0]!.entryId, provider: 'encore', chartId: chosen.chartId, md5: inst.md5, chartHash: null, title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Charter Exemplo' }]);
    // Nada pessoal: nem caminhos, nem a pasta de dados, nem o sha256 do arquivo local.
    expect(text).not.toContain(aRoot);
    expect(text).not.toContain(inst.sha256);
    expect(text).not.toMatch(/\\|"path"/);
  });

  it('quem recebe: a importação lê as dicas e a busca acha a MESMA chart por hash', async () => {
    const { studio: b } = await openStudio('recebe');
    const vm = await b.importPreset(presetPath);
    expect(vm.chartHints).toBe(1);
    const [s1, s2] = vm.tiers[0]!.songs;
    expect(s1!.sharedHint).toEqual({ title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Charter Exemplo' });
    expect(s2!.sharedHint).toBeNull();

    const target = { kind: 'project' as const, projectId: vm.summary.id, entryId: s1!.entryId, instrument: 'any' as const };
    const hint = await b.sourcesHint(target);
    expect(hint).toMatchObject({ chartId: chosen.chartId });
    expect(await b.sourcesHint({ ...target, entryId: s2!.entryId })).toBeNull();

    const r = await b.sources.searchDTO(await b.sourcesWant(target), { hint });
    expect(r.hint).toEqual({ title: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Charter Exemplo', found: 'exact' });
    expect(r.query).toBe('Ruby Kaiser Chiefs'); // o campo de busca mostra o texto normal
    expect(r.results).toHaveLength(1);
    expect(r.results[0]).toMatchObject({ chartId: chosen.chartId, shared: 'exact', confidence: 'high', preselected: true });
    expect(r.results[0]!.reasons[0]).toMatch(/Mesma chart usada por quem compartilhou/);

    // Texto editado pelo usuário: busca normal, mas a mesma chart continua marcada e no topo.
    const t = await b.sources.searchDTO(await b.sourcesWant(target), { hint, text: 'Ruby Kaiser Chiefs' });
    expect(t.results.length).toBeGreaterThan(1);
    expect(t.results[0]).toMatchObject({ chartId: chosen.chartId, shared: 'exact', preselected: true });
    expect(t.results.slice(1).every((x) => x.shared === null && !x.preselected)).toBe(true);

    // A chart foi atualizada no Encore (md5 novo, mesmo chartId): a busca normal a reconhece.
    const stale = { ...hint!, md5: 'f'.repeat(32) };
    const u = await b.sources.searchDTO(await b.sourcesWant(target), { hint: stale });
    expect(u.hint!.found).toBe('updated');
    expect(u.results[0]).toMatchObject({ chartId: chosen.chartId, shared: 'updated', confidence: 'high', preselected: true });
    expect(u.results[0]!.reasons[0]).toMatch(/atualizada pelo charter/);

    // A chart sumiu do Encore: busca normal, sem nada marcado como "mesma chart".
    const gone = { ...hint!, chartId: 1, md5: 'e'.repeat(32) };
    const g = await b.sources.searchDTO(await b.sourcesWant(target), { hint: gone });
    expect(g.hint!.found).toBe('none');
    expect(g.results.every((x) => x.shared === null)).toBe(true);
  });

  it('reexportar leva as dicas recebidas adiante; mudar a música descarta a dica e o arquivo velho', async () => {
    const { studio: c } = await openStudio('reexporta');
    const vm = await c.importPreset(presetPath);
    const out2 = mkdtempSync(join(tmpdir(), 'ycs-share-out2-'));
    const p = join(out2, 'Reenvio.preset');
    const res = await c.exportProject(vm.summary.id, p, { draft: true, overwrite: true });
    expect(res.hints.count).toBe(1);
    const entryId = vm.tiers[0]!.songs[0]!.entryId;
    expect(JSON.parse(readFileSync(res.hints.path!, 'utf8')).songs[0]).toMatchObject({ entryId, chartId: chosen.chartId });

    const other: SongIdentity = { Identifier: 'SongTuple', SongTuple: { Artist: 'Kaiser Chiefs', Title: 'Ruby', Source: 'customs', Charter: 'Outro' } };
    const changed = await c.command(vm.summary.id, { type: 'setSongIdentity', entryId, identity: other });
    expect(changed.chartHints).toBe(0);
    expect(changed.tiers[0]!.songs[0]!.sharedHint).toBeNull();
    const again = await c.exportProject(vm.summary.id, p, { draft: true, overwrite: true });
    expect(again.hints).toEqual({ path: null, count: 0 });
    expect(existsSync(join(out2, 'Reenvio.chart-sources.json'))).toBe(false);
  });

  it('duplicar leva as dicas (Ids novos); arquivo de outra campanha é recusado', async () => {
    const { studio: d } = await openStudio('duplica');
    const vm = await d.importPreset(presetPath);
    const copy = await d.duplicateProject(vm.summary.id, 'Cópia');
    const cvm = await d.getProject(copy.id);
    expect(cvm.chartHints).toBe(1);
    expect(cvm.tiers[0]!.songs[0]!.entryId).not.toBe(vm.tiers[0]!.songs[0]!.entryId);
    expect(cvm.tiers[0]!.songs[0]!.sharedHint).toMatchObject({ charter: 'Charter Exemplo' });
    await expect(d.loadChartHints(copy.id, join(out, 'Minha campanha.chart-sources.json'))).rejects.toThrow(/outra campanha/);
  });

  it('carregar à mão: arquivo inválido é recusado; um nome ocupado por outro arquivo não é sobrescrito', async () => {
    const { studio: e, root } = await openStudio('manual');
    const created = await e.createProject({ name: 'Sem dicas' });
    const bad = join(root, 'ruim.json');
    writeFileSync(bad, JSON.stringify({ qualquer: 'coisa' }));
    await expect(e.loadChartHints(created.summary.id, bad)).rejects.toThrow(/não é um arquivo de dicas/);

    const vm = await e.importPreset(presetPath);
    const out3 = mkdtempSync(join(tmpdir(), 'ycs-share-out3-'));
    const occupied = join(out3, 'X.chart-sources.json');
    writeFileSync(occupied, 'não é json');
    const res = await e.exportProject(vm.summary.id, join(out3, 'X.preset'), { draft: true });
    expect(res.ok).toBe(true);
    expect(res.hints.count).toBe(0);
    expect(res.warnings.some((w) => /arquivo de dicas de charts não/.test(w))).toBe(true);
    expect(readFileSync(occupied, 'utf8')).toBe('não é json');
    // Sem pedir as dicas, nada é gravado nem conferido.
    const res2 = await e.exportProject(vm.summary.id, join(out3, 'Y.preset'), { draft: true, hints: false });
    expect(res2.hints).toEqual({ path: null, count: 0 });
    expect(existsSync(join(out3, 'Y.chart-sources.json'))).toBe(false);
  });
});
