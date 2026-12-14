import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findInstalledCareers, isInsideProtectedRoot, protectedYargRoots, writeFileAtomic } from './index.ts';

// Simula o antivírus segurando o arquivo: as próximas N chamadas de rename falham com EPERM.
const renameFails = vi.hoisted(() => ({ left: 0 }));
vi.mock('node:fs/promises', async (orig) => {
  const m = await orig<typeof import('node:fs/promises')>();
  return {
    ...m,
    rename: async (a: string, b: string) => {
      if (renameFails.left > 0) {
        renameFails.left--;
        throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      }
      return m.rename(a, b);
    },
  };
});

describe('gravação atômica', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ycs-host-'));

  it('grava e não deixa temporários', async () => {
    const target = join(dir, 'a.preset');
    await writeFileAtomic(target, new Uint8Array([1, 2, 3]));
    expect([...readFileSync(target)]).toEqual([1, 2, 3]);
    expect(readdirSync(dir).filter((f) => f.includes('.tmp-'))).toEqual([]);
  });

  it('não sobrescreve sem permissão explícita', async () => {
    const target = join(dir, 'b.preset');
    writeFileSync(target, 'original');
    await expect(writeFileAtomic(target, new Uint8Array([9]))).rejects.toThrow(/já existe/);
    expect(readFileSync(target, 'utf8')).toBe('original');
    await writeFileAtomic(target, new Uint8Array([9]), { overwrite: true });
    expect([...readFileSync(target)]).toEqual([9]);
  });

  it('rename bloqueado por instantes (EPERM): tenta de novo; bloqueado sempre: erro sem temporários', async () => {
    const target = join(dir, 'c.json');
    renameFails.left = 2;
    await writeFileAtomic(target, new Uint8Array([7]));
    expect([...readFileSync(target)]).toEqual([7]);
    renameFails.left = 99;
    await expect(writeFileAtomic(target, new Uint8Array([8]), { overwrite: true })).rejects.toThrow(/Falha ao finalizar/);
    renameFails.left = 0;
    expect([...readFileSync(target)]).toEqual([7]);
    expect(readdirSync(dir).filter((f) => f.includes('.tmp-'))).toEqual([]);
  });
});

describe('carreiras instaladas (somente leitura)', () => {
  it('encontra pelo sufixo do Id e confirma lendo o arquivo', async () => {
    const home = mkdtempSync(join(tmpdir(), 'ycs-home-'));
    const careers = join(home, 'AppData', 'LocalLow', 'YARC', 'YARG', 'nightly', 'custom', 'careers');
    mkdirSync(careers, { recursive: true });
    writeFileSync(join(careers, 'Rock_Band__Twenty_On.5924acf4.json'), '﻿{"Id":"5924acf4-c768-4ed3-9212-ce75ceeeb52f"}');
    writeFileSync(join(careers, 'Outra.5924acf4.json'), '{"Id":"5924acf4-0000-0000-0000-000000000000"}');
    const found = await findInstalledCareers('5924ACF4-C768-4ED3-9212-CE75CEEEB52F', { USERPROFILE: home });
    expect(found).toEqual([{ channel: 'nightly', file: join(careers, 'Rock_Band__Twenty_On.5924acf4.json') }]);
    expect(await findInstalledCareers('5924acf4-c768-4ed3-9212-ce75ceeeb52f', { USERPROFILE: join(home, 'nada') })).toEqual([]);
  });
});

describe('pastas de dados do YARG são protegidas', () => {
  const roots = protectedYargRoots({ USERPROFILE: 'C:\\Users\\Teste', LOCALAPPDATA: 'C:\\Users\\Teste\\AppData\\Local' });

  it('detecta destinos dentro de LocalLow\\YARC e Local\\YARC', () => {
    expect(isInsideProtectedRoot('C:\\Users\\Teste\\AppData\\LocalLow\\YARC\\YARG\\nightly\\custom\\careers\\x.json', roots)).toBe(true);
    expect(isInsideProtectedRoot('C:\\Users\\Teste\\AppData\\Local\\YARC\\YARG Installs\\x', roots)).toBe(true);
    expect(isInsideProtectedRoot('C:\\Users\\Teste\\Documents\\x.preset', roots)).toBe(false);
    expect(isInsideProtectedRoot('C:\\Users\\Teste\\AppData\\LocalLow\\YARC-outro\\x.preset', roots)).toBe(false);
  });

  it('recusa gravar lá', async () => {
    // Subpasta inexistente: mesmo que a proteção falhasse, a gravação não aconteceria.
    const real = join(process.env['USERPROFILE'] ?? '', 'AppData', 'LocalLow', 'YARC', '__ycs_teste_inexistente__', 'x.preset');
    await expect(writeFileAtomic(real, new Uint8Array([1]))).rejects.toThrow(/pastas de dados do YARG/);
  });
});
