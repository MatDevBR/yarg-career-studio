import { describe, expect, it, beforeAll } from 'vitest';
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readPresetFile, serializeDoc } from '@ycs/core';
import { Studio } from './studio.ts';

const FIX = join(import.meta.dirname, '..', '..', '..', 'fixtures');
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('Studio — fluxo completo em pasta temporária', () => {
  let root: string;
  let out: string;
  let studio: Studio;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'ycs-studio-'));
    out = mkdtempSync(join(tmpdir(), 'ycs-out-'));
    // Ambiente isolado: não lê as pastas reais do YARG do usuário.
    studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, "sem-yarg") } });
  });

  it('importa a biblioteca e referências', async () => {
    let lib = studio.getLibrary();
    expect(lib.loaded).toBe(false);
    lib = await studio.importLibrary(join(FIX, 'songs.json'));
    expect(lib.stats?.entries).toBe(641);
    expect(lib.charts.every((c) => c.state === 'unresolved' || c.state === 'ambiguous')).toBe(true);
    lib = await studio.addReference(join(FIX, 'TOP-final.preset'));
    expect(lib.references).toHaveLength(1);
    // mesma referência de novo não duplica
    lib = await studio.addReference(join(FIX, 'TOP-final.preset'));
    expect(lib.references).toHaveLength(1);
    const bandito = lib.charts.find((c) => c.name === 'Bandito')!;
    expect(bandito.state).toBe('resolved');
    expect(bandito.identity).toMatchObject({ SongTuple: { Source: 'customs' } });
    const so = lib.charts.find((c) => c.name === 'Stressed Out')!;
    expect(so.state).toBe('ambiguous');
    expect(so.options[0]!.identity).toEqual({ Identifier: 'ShortName', ShortName: '1020145' });
    expect(lib.knownSources[0]).toEqual({ source: '3rs', count: 17 });
  });

  it('importa o .preset preservando IDs e mídia; nada pendente', async () => {
    const vm = await studio.importPreset(join(FIX, 'TOP-final.preset'));
    expect(vm.summary.presetId).toBe('5924acf4-c768-4ed3-9212-ce75ceeeb52f');
    expect(vm.summary.songCount).toBe(40);
    expect(vm.summary.status).toEqual({ errors: 0, warnings: 0, pending: 0, unverified: 0 });
    expect(vm.summary.backgroundUrl).toMatch(/^ycs-media:\/\/project\//);
    expect(vm.changes).toEqual([]);
    expect(vm.readiness.canExport).toBe(true);
    // preset.json do projeto = bytes originais
    const saved = readFileSync(join(root, 'projects', vm.summary.id, 'preset.json'));
    expect(sha(saved)).toBe(sha(readFileSync(join(FIX, 'TOP-final.json'))));
  });

  it('edita com desfazer/refazer, salva e reabre', async () => {
    const [p] = await studio.listProjects();
    const id = p!.id;
    let vm = await studio.getProject(id);
    const tier = vm.tiers[0]!;
    vm = await studio.command(id, { type: 'setTier', tierId: tier.id, fields: { Name: 'Vessel (editado)' } });
    expect(vm.tiers[0]!.name).toBe('Vessel (editado)');
    expect(vm.canUndo).toBe(true);
    expect(vm.changes.map((c) => c.path)).toEqual([`Tiers[${tier.id}].Name`]);
    vm = await studio.undo(id);
    expect(vm.tiers[0]!.name).toBe('Vessel — The Beginning');
    vm = await studio.redo(id);
    expect(vm.tiers[0]!.name).toBe('Vessel (editado)');
    await expect(studio.command(id, { type: 'setTier', tierId: tier.id, fields: { Id: 'x' } })).rejects.toThrow(/protegido/);

    // nova instância lê do disco
    const again = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') } });
    const vm2 = await again.getProject(id);
    expect(vm2.tiers[0]!.name).toBe('Vessel (editado)');
    expect(vm2.tiers.flatMap((t) => t.songs.map((s) => s.entryId))).toEqual(vm.tiers.flatMap((t) => t.songs.map((s) => s.entryId)));
  });

  it('adicionar música manual fica não verificada e lembra o mapeamento', async () => {
    const [p] = await studio.listProjects();
    const lib = studio.getLibrary();
    const nav = lib.charts.find((c) => c.name === 'Navigating' && c.charter === 'Hoph2o')!;
    expect(nav.state).toBe('unresolved');
    const vm0 = await studio.getProject(p!.id);
    const identity = { Identifier: 'SongTuple' as const, SongTuple: { Artist: nav.artist, Title: nav.name, Source: 'ccc', Charter: nav.charter! } };
    const vm = await studio.command(p!.id, { type: 'addSong', tierId: vm0.tiers[6]!.id, identity, rememberForChart: nav.key });
    const added = vm.tiers[6]!.songs.at(-1)!;
    expect(added.state).toBe('manual-unverified');
    expect(vm.summary.status.unverified).toBe(1);
    expect(vm.issues.map((i) => i.code)).not.toContain('song.duplicate-reference');
    expect(studio.getLibrary().charts.find((c) => c.key === nav.key)!.state).toBe('manual-unverified');
    await studio.command(p!.id, { type: 'removeSong', entryId: added.entryId });
  });

  it('música pendente bloqueia exportação; rascunho explícito libera', async () => {
    const [p] = await studio.listProjects();
    const vm0 = await studio.getProject(p!.id);
    const identity = { Identifier: 'SongTuple' as const, SongTuple: { Artist: 'Ninguém', Title: 'Inexistente', Source: 'x', Charter: 'y' } };
    const vm = await studio.command(p!.id, { type: 'addSong', tierId: vm0.tiers[0]!.id, identity });
    expect(vm.summary.status.pending).toBe(1);
    const blocked = await studio.exportProject(p!.id, join(out, 'bloqueado.preset'));
    expect(blocked.ok).toBe(false);
    expect(existsSync(join(out, 'bloqueado.preset'))).toBe(false);
    const draft = await studio.exportProject(p!.id, join(out, 'rascunho.preset'), { draft: true });
    expect(draft.ok).toBe(true);
    expect(draft.draft).toBe(true);
    await studio.undo(p!.id);
  });

  it('exporta .preset válido com fundo e mesmo Id; recusa sobrescrever', async () => {
    const [p] = await studio.listProjects();
    const target = join(out, 'top.preset');
    const res = await studio.exportProject(p!.id, target);
    expect(res.ok).toBe(true);
    expect(res.presetId).toBe('5924acf4-c768-4ed3-9212-ce75ceeeb52f');
    const pkg = readPresetFile(new Uint8Array(readFileSync(target)), 'top.preset');
    expect(pkg.otherEntries.map((e) => e.name)).toEqual(['background.png']);
    await expect(studio.exportProject(p!.id, target)).rejects.toThrow(/já existe/);
    const ok = await studio.exportProject(p!.id, target, { overwrite: true });
    expect(ok.ok).toBe(true);
    expect((await studio.getProject(p!.id)).summary.lastExport?.path).toBe(target);
  });

  it('propostas de correção de Source a partir das referências', async () => {
    const vm0 = await studio.importPreset(join(FIX, 'TOP-v4.1-before-fixes.json'));
    expect(vm0.sourceFixes.map((f) => f.label)).toHaveLength(12);
    const vm = await studio.command(vm0.summary.id, { type: 'applySourceFixes', entryIds: vm0.sourceFixes.map((f) => f.songEntryId) });
    expect(vm.sourceFixes).toEqual([]);
    expect(vm.changes).toHaveLength(12);
    expect(vm.summary.presetId).toBe(vm0.summary.presetId);
  });

  it('duplicar cria IDs novos; excluir remove só o projeto', async () => {
    const list = await studio.listProjects();
    const same = list.filter((p) => p.presetId === '5924acf4-c768-4ed3-9212-ce75ceeeb52f');
    expect(same).toHaveLength(2);
    expect(same.every((p) => p.sharedPresetIdWith.length === 1)).toBe(true);
    const src = same.find((p) => p.backgroundUrl !== null)!;
    const copy = await studio.duplicateProject(src.id, 'Cópia');
    expect(copy.presetId).not.toBe(src.presetId);
    expect(copy.name).toBe('Cópia');
    expect(copy.backgroundUrl).not.toBeNull();
    await studio.deleteProject(copy.id);
    expect((await studio.listProjects()).some((p) => p.id === copy.id)).toBe(false);
    expect(existsSync(join(FIX, 'TOP-final.preset'))).toBe(true);
  });

  it('importa .json no layout instalado buscando a mídia na pasta irmã', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ycs-installed-'));
    const pkg = readPresetFile(new Uint8Array(readFileSync(join(FIX, 'TOP-final.preset'))), 'x.preset');
    const { readPackageMedia } = await import('@ycs/core');
    writeFileSync(join(dir, 'Rock_Band__Twenty_On.5924acf4.json'), readFileSync(join(FIX, 'TOP-final.json')));
    const { mkdirSync } = await import('node:fs');
    mkdirSync(join(dir, 'Rock_Band__Twenty_On.5924acf4'));
    writeFileSync(join(dir, 'Rock_Band__Twenty_On.5924acf4', 'background.png'), readPackageMedia(pkg, 'background.png')!);
    const vm = await studio.importPreset(join(dir, 'Rock_Band__Twenty_On.5924acf4.json'));
    expect(vm.summary.backgroundUrl).not.toBeNull();
    expect(vm.issues.filter((i) => i.severity === 'error')).toEqual([]);
    // JSON sem pasta irmã: fundo ausente vira erro claro
    const vm2 = await studio.importPreset(join(FIX, 'TOP-v4.1-trench-fix.json'));
    expect(vm2.issues.map((i) => i.code)).toContain('media.missing');
  });

  it('scan de pasta de músicas resolve Source automaticamente (somente leitura)', async () => {
    const songs = mkdtempSync(join(tmpdir(), 'ycs-songs-'));
    const { mkdirSync } = await import('node:fs');
    const car = join(songs, 'Pro Drums', 'twenty one pilots - Car Radio');
    mkdirSync(car, { recursive: true });
    writeFileSync(join(car, 'song.ini'), '[song]\r\nname = Car Radio\r\nartist = twenty one pilots\r\ncharter = Hoph2o\r\nicon = ccc\r\n');
    writeFileSync(join(car, 'notes.mid'), 'MThd');
    const lib = await studio.scanSongs([songs]);
    expect(lib.scan.last).toMatchObject({ songs: 1, stats: { ini: 1 } });
    expect(lib.scan.folders).toEqual([songs]);
    expect(lib.scan.foldersFromYarg).toBe(false);
    const nav = lib.charts.find((c) => c.name === 'Navigating' && c.charter === 'Hoph2o')!;
    expect(nav.state).not.toBe('resolved'); // não está na pasta escaneada
    // Car Radio: confirmado no jogo (ccc) e pasta (ccc) concordam
    expect(lib.charts.find((c) => c.name === 'Car Radio')!.reasons[0]).toMatch(/ccc/);
    expect(lib.scan.agreement?.agree).toBe(1);
    expect(existsSync(join(car, 'song.ini'))).toBe(true);
  });

  it('fundo: aceita PNG, recusa arquivo que não é imagem', async () => {
    const vm0 = await studio.createProject({ name: 'Nova campanha' });
    expect(vm0.summary.status.errors).toBeGreaterThan(0); // sem capítulos
    const notImage = join(out, 'x.png');
    writeFileSync(notImage, 'not an image');
    await expect(studio.setBackground(vm0.summary.id, notImage)).rejects.toThrow(/PNG ou JPEG/);
    const pkg = readPresetFile(new Uint8Array(readFileSync(join(FIX, 'TOP-final.preset'))), 'x.preset');
    const png = join(out, 'bg.png');
    writeFileSync(png, (await import('@ycs/core')).readPackageMedia(pkg, 'background.png')!);
    const vm = await studio.setBackground(vm0.summary.id, png);
    expect(vm.campaign.backgroundImageName).toBe('background.png');
    expect(vm.summary.backgroundUrl).not.toBeNull();
    expect(serializeDoc).toBeTypeOf('function');
  });
});
