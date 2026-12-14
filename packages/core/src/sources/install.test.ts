import { beforeAll, describe, expect, it } from 'vitest';
import { setLocale } from '../i18n.ts';
import { inspectSng } from './sngCheck.ts';
import { campaignFolderName, installFileName, isAllowedChartDownload, safeNamePart } from './install.ts';

describe('campaignFolderName', () => {
  it('gera um único segmento seguro a partir do nome da campanha', () => {
    expect(campaignFolderName('Rock Band 3')).toBe('Rock Band 3');
    expect(campaignFolderName('Guitar Hero: Warriors of Rock')).toBe('Guitar Hero Warriors of Rock');
    expect(campaignFolderName('<color=red>Minha</color> campanha / v2')).toBe('Minha campanha v2');
    expect(campaignFolderName('..\\..\\Windows')).not.toMatch(/[\\/]/);
    expect(campaignFolderName('..')).toBe('');
    expect(campaignFolderName('   ')).toBe('');
    expect(campaignFolderName('CON')).toBe('_CON');
    expect(campaignFolderName('X'.repeat(300)).length).toBeLessThanOrEqual(80);
  });
});
import { buildSng, memIo } from './testing/buildSng.ts';

beforeAll(() => setLocale('pt-BR'));

describe('inspectSng', () => {
  it('aceita um .sng com notas e áudio e lê metadados e índice', () => {
    const r = inspectSng(memIo(buildSng({ metadata: { name: 'Song', artist: 'Band', charter: '<color=#ffa500>Neversoft</color>' }, files: { 'NOTES.MID': 'x', 'guitar.ogg': 'y', 'album.jpg': 'z' } })));
    expect(r.ok).toBe(true);
    expect(r.version).toBe(1);
    expect(r.metadata).toMatchObject({ name: 'Song', artist: 'Band', charter: '<color=#ffa500>Neversoft</color>' });
    expect(r.notesFile).toBe('notes.mid');
    expect(r.audioFiles).toEqual(['guitar.ogg']);
    expect(r.files.map((f) => f.name)).toEqual(['notes.mid', 'guitar.ogg', 'album.jpg']);
  });

  it('recusa sem assinatura, sem nome, sem notas ou sem áudio', () => {
    expect(inspectSng(memIo(new TextEncoder().encode('PK\u0003\u0004 not a sng at all, just padding bytes....'))).problem).toMatch(/SNGPKG/);
    expect(inspectSng(memIo(buildSng({ metadata: { artist: 'x' } }))).problem).toMatch(/nome/);
    expect(inspectSng(memIo(buildSng({ files: { 'song.ogg': 'a' } }))).problem).toMatch(/notas/);
    expect(inspectSng(memIo(buildSng({ files: { 'notes.chart': 'a', 'song.flac': 'b', 'video.webm': 'c' } }))).problem).toMatch(/áudio/);
    expect(inspectSng(memIo(buildSng({ files: { 'notes.chart': '', 'song.ogg': 'b' } }))).ok).toBe(false);
  });

  it('download cortado: arquivo apontando para fora do .sng', () => {
    const full = buildSng();
    const r = inspectSng(memIo(full.subarray(0, full.length - 3)));
    expect(r.ok).toBe(false);
    expect(r.problem).toMatch(/fora do \.sng|índice/);
  });

  it('recusa nomes com caminho dentro do índice', () => {
    expect(inspectSng(memIo(buildSng({ files: { '../notes.chart': 'a', 'song.ogg': 'b' } }))).problem).toMatch(/inválido/);
  });
});

describe('isAllowedChartDownload', () => {
  const md5 = 'a0ee1ae78e3fe474485b2f4ae6ce6253';
  it('só files.enchor.us no formato documentado', () => {
    expect(isAllowedChartDownload(`https://files.enchor.us/${md5}.sng`)).toBe(true);
    expect(isAllowedChartDownload(`https://files.enchor.us/${md5}_novideo.sng`)).toBe(true);
    for (const bad of [
      `http://files.enchor.us/${md5}.sng`,
      `https://files.enchor.us.evil.example/${md5}.sng`,
      `https://evil.example/files.enchor.us/${md5}.sng`,
      `https://files.enchor.us/${md5}.zip`,
      `https://files.enchor.us/../${md5}.sng`,
      `https://files.enchor.us/${md5}.sng?x=1`,
      `https://user@files.enchor.us/${md5}.sng`,
      `https://files.enchor.us:8443/${md5}.sng`,
      'https://drive.google.com/uc?id=1',
      'nada',
    ])
      expect(isAllowedChartDownload(bad), bad).toBe(false);
  });
});

describe('installFileName', () => {
  const chart = { provider: 'encore' as const, chartId: 372561, artist: 'Living Colour', title: 'Cult of Personality', charter: 'Harmonix' };
  it('Artista - Título [charter] (encore-id).sng', () => {
    expect(installFileName(chart)).toBe('Living Colour - Cult of Personality [Harmonix] (encore-372561).sng');
    expect(installFileName(chart, 2)).toBe('Living Colour - Cult of Personality [Harmonix] (encore-372561) (2).sng');
    expect(installFileName({ ...chart, charter: null })).toBe('Living Colour - Cult of Personality (encore-372561).sng');
  });

  it('remove caracteres proibidos no Windows, rich text e nomes reservados', () => {
    const n = installFileName({ ...chart, artist: 'AC/DC', title: 'What? <b>Now</b>: "Live"|*', charter: 'a\\b.' });
    expect(n).toBe('AC DC - What Now Live [a b] (encore-372561).sng');
    expect(n).not.toMatch(/[<>:"/\\|?*]/);
    expect(safeNamePart('CON')).toBe('_CON');
    expect(safeNamePart('nul.txt')).toBe('_nul.txt');
    expect(safeNamePart('fim... ')).toBe('fim');
  });

  it('nomes enormes ficam curtos', () => {
    expect(installFileName({ ...chart, artist: 'A'.repeat(500), title: 'T'.repeat(500), charter: 'C'.repeat(500) }).length).toBeLessThanOrEqual(190);
  });
});
