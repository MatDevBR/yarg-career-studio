import { beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setLocale } from '@ycs/core';
import { Studio } from './studio.ts';

const row = (name: string) => ({ Name: name, Artist: 'Banda', Charter: 'Tester', chartsAvailable: 16 });
const write = (file: string, names: string[]) => writeFileSync(file, JSON.stringify(names.map(row), null, 2));

describe('songs.json acompanhado (recarregado sozinho quando muda)', () => {
  let root: string;
  let file: string;
  let studio: Studio;
  const open = () => Studio.open(join(root, 'app'), { yargEnv: { USERPROFILE: join(root, 'sem-yarg') } });

  beforeEach(async () => {
    setLocale('pt-BR');
    root = mkdtempSync(join(tmpdir(), 'ycs-libsync-'));
    file = join(root, 'export', 'songs.json');
    (await import('node:fs')).mkdirSync(join(root, 'export'));
    write(file, ['A', 'B']);
    studio = await open();
    await studio.importLibrary(file);
  });

  it('o import guarda o vínculo; a Biblioteca mostra o arquivo acompanhado', () => {
    expect(studio.library.meta?.sourcePath).toBe(file);
    expect(studio.getLibrary()).toMatchObject({ autoSync: true, sourcePath: file });
  });

  it('arquivo regravado com uma música a mais → updated, +1', async () => {
    write(file, ['A', 'B', 'C']);
    const r = await studio.syncLibrary();
    expect(r).toMatchObject({ status: 'updated', added: 1, removed: 0 });
    expect(r.library.stats?.entries).toBe(3);
    expect(studio.library.snapshot?.entries).toHaveLength(3);
  });

  it('nada mudou → unchanged; mesmo conteúdo regravado → unchanged', async () => {
    expect((await studio.syncLibrary()).status).toBe('unchanged');
    writeFileSync(file, readFileSync(file));
    expect((await studio.syncLibrary()).status).toBe('unchanged');
  });

  it('arquivo pela metade (YARG ainda gravando) → invalid, e a cópia anterior fica intacta', async () => {
    writeFileSync(file, '[{"Name": "A", "Artist"');
    expect((await studio.syncLibrary()).status).toBe('invalid');
    expect(studio.library.snapshot?.entries).toHaveLength(2);
    // Quando termina de gravar, a próxima checagem pega.
    write(file, ['A', 'B', 'C', 'D']);
    expect(await studio.syncLibrary()).toMatchObject({ status: 'updated', added: 2 });
  });

  it('arquivo apagado → missing, biblioteca intacta; o arquivo nunca é alterado pelo app', async () => {
    const before = readFileSync(file);
    await studio.syncLibrary();
    expect(readFileSync(file)).toEqual(before);
    rmSync(file);
    expect((await studio.syncLibrary()).status).toBe('missing');
    expect(studio.library.snapshot?.entries).toHaveLength(2);
  });

  it('ao abrir o app, recarrega o que mudou enquanto estava fechado', async () => {
    write(file, ['A']);
    const again = await open();
    expect(again.library.snapshot?.entries).toHaveLength(1);
  });

  it('parar de acompanhar mantém a biblioteca; meta antiga sem vínculo não quebra', async () => {
    await studio.unlinkLibrarySource();
    expect(studio.getLibrary()).toMatchObject({ autoSync: false, sourcePath: null, loaded: true });
    write(file, ['A', 'B', 'C']);
    expect((await studio.syncLibrary()).status).toBe('unlinked');
    const again = await open();
    expect(again.library.snapshot?.entries).toHaveLength(2);
    expect(again.getLibrary().autoSync).toBe(false);
  });
});
