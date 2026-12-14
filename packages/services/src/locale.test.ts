import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getLocale, setLocale } from '@ycs/core';
import { Studio } from './studio.ts';

const tempRoot = () => mkdtempSync(join(tmpdir(), 'ycs-locale-'));
const open = (root: string, defaultLocale?: 'pt-BR' | 'en') =>
  Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, ...(defaultLocale ? { defaultLocale } : {}) });

afterEach(() => setLocale('pt-BR'));

describe('idioma do app', () => {
  it('primeiro uso segue o idioma do sistema; mensagens e IA em inglês', async () => {
    const root = tempRoot();
    const studio = await open(root, 'en');
    expect(studio.appSettings()).toMatchObject({ locale: 'en', updates: { checkOnStartup: true } });
    expect(existsSync(join(root, 'app-settings.json'))).toBe(false);
    await expect(studio.createProject({ name: '  ' })).rejects.toThrow('Give the game a name.');
    expect((await studio.ai.settings()).language).toBe('English');
  });

  it('a escolha é gravada e vale mais que o idioma do sistema', async () => {
    const root = tempRoot();
    const studio = await open(root, 'en');
    await studio.setLocale('pt-BR');
    expect(JSON.parse(readFileSync(join(root, 'app-settings.json'), 'utf8'))).toEqual({ locale: 'pt-BR' });
    setLocale('en');
    const again = await open(root, 'en');
    expect(getLocale()).toBe('pt-BR');
    expect(again.appSettings().locale).toBe('pt-BR');
    await expect(again.createProject({ name: '' })).rejects.toThrow('Dê um nome ao jogo.');
    await expect(again.setLocale('fr' as never)).rejects.toThrow();
  });

  it('idioma da IA acompanha a troca só quando está no padrão', async () => {
    const root = tempRoot();
    const studio = await open(root);
    expect((await studio.ai.settings()).language).toBe('português do Brasil');
    await studio.setLocale('en');
    expect((await studio.ai.settings()).language).toBe('English');
    await studio.ai.saveSettings({ language: 'Español' });
    await studio.setLocale('pt-BR');
    expect((await studio.ai.settings()).language).toBe('Español');
  });
});
