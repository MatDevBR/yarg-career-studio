import { describe, expect, it } from 'vitest';
import { importSongsJson } from '../library/songsJson.ts';
import { resolveChart, type EntryResolution } from '../resolver/resolver.ts';
import { exportReadiness } from '../career/readiness.ts';
import { originMatches } from './rank.ts';
import { originHintsFor } from './want.ts';
import type { RemoteChart } from './types.ts';
import { installReferences, isPendingResolution, isProvisionalKey, provisionalEntries, provisionalFit, withProvisional, type InstalledChart } from './pending.ts';

const enc = new TextEncoder();
const lib = (rows: object[]) => importSongsJson(enc.encode(JSON.stringify(rows)));
const inst = (over: Partial<InstalledChart> = {}): InstalledChart => ({
  id: 'a1',
  provider: 'encore',
  chartId: 1,
  md5: 'f'.repeat(32),
  path: 'D:/Songs/Ruby.sng',
  song: { name: 'Ruby', artist: 'Kaiser Chiefs', charter: '<color=#ffa500>Neversoft</color>', source: 'gh3' },
  tracks: { guitar: ['expert'] },
  drumType: null,
  hasVocals: false,
  ...over,
});

describe('entradas provisórias', () => {
  it('texto sem rich text (como o songs.json) e chave própria', () => {
    const [e] = provisionalEntries([inst()], null);
    expect(e).toMatchObject({ key: 'install:a1', name: 'Ruby', artist: 'Kaiser Chiefs', charter: 'Neversoft', chartsAvailable: null });
    expect(isProvisionalKey(e!.key)).toBe(true);
    expect(e!.provisional).toMatchObject({ installId: 'a1', path: 'D:/Songs/Ruby.sng' });
  });

  it('somem quando o songs.json já tem a mesma chart; duplicadas entram uma vez só', () => {
    const l = lib([{ Name: 'Ruby', Artist: 'Kaiser Chiefs', Charter: 'Neversoft' }]);
    expect(provisionalEntries([inst()], l)).toEqual([]);
    expect(withProvisional(l, [inst()])).toBe(l);
    expect(provisionalEntries([inst(), inst({ id: 'b2' })], null)).toHaveLength(1);
    const other = lib([{ Name: 'Ruby', Artist: 'Kaiser Chiefs', Charter: 'Outro' }]);
    expect(withProvisional(other, [inst()]).entries).toHaveLength(2);
  });

  it('a identidade vem do .sng e resolve a entrada provisória e a futura do songs.json', () => {
    const refs = installReferences([inst()]);
    expect(refs[0]).toMatchObject({ identity: { Identifier: 'SongTuple', SongTuple: { Artist: 'Kaiser Chiefs', Title: 'Ruby', Source: 'gh3', Charter: '<color=#ffa500>Neversoft</color>' } }, provenance: { kind: 'local-scan' } });
    const [prov] = provisionalEntries([inst()], null);
    expect(resolveChart(prov!, refs).state).toBe('resolved');
    const exported = lib([{ Name: 'Ruby', Artist: 'Kaiser Chiefs', Charter: 'Neversoft' }]).entries[0]!;
    expect(resolveChart(exported, refs).identity).toEqual(refs[0]!.identity);
  });

  it('compatibilidade pelo que o provedor informou', () => {
    const p = provisionalEntries([inst({ tracks: { drums: ['expert'] }, drumType: 'fiveLane' })], null)[0]!.provisional!;
    expect(provisionalFit(p, 'drums')).toBe('unknown');
    expect(provisionalFit(p, 'five-lane-drums')).toBe('yes');
    expect(provisionalFit(p, 'guitar')).toBe('no');
  });
});

describe('exportação com charts instaladas que o YARG ainda não exportou', () => {
  const report = { issues: [], errorCount: 0, warningCount: 0 } as never;
  const res = (over: Partial<EntryResolution>): EntryResolution => ({
    songEntryId: 'e1', tierId: 't1', tierIndex: 0, songIndex: 0, label: 'Ruby', identifier: 'SongTuple',
    state: 'resolved', libraryMatches: [], reference: null, reasons: [], ...over,
  });
  const [prov] = provisionalEntries([inst()], null);
  const real = lib([{ Name: 'Ruby', Artist: 'Kaiser Chiefs', Charter: 'Neversoft' }]).entries[0]!;

  it('só provisória → pendente: libera com aviso', () => {
    expect(isPendingResolution(res({ libraryMatches: [prov!] }))).toBe(true);
    const r = exportReadiness(report, [res({ libraryMatches: [prov!] })]);
    expect(r.canExport).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/Ruby.*ainda não vista pelo YARG/);
  });

  it('no songs.json → sem aviso; sem chart nenhuma continua bloqueando', () => {
    expect(isPendingResolution(res({ libraryMatches: [real] }))).toBe(false);
    expect(isPendingResolution(res({ libraryMatches: [] }))).toBe(false);
    expect(exportReadiness(report, [res({ libraryMatches: [real] })]).warnings).toEqual([]);
    expect(exportReadiness(report, [res({ state: 'unresolved', reasons: ['x'] })]).canExport).toBe(false);
  });
});

describe('originHintsFor', () => {
  const chart = (icon: string | null, packName: string | null) => ({ origin: { icon, packName } }) as RemoteChart;
  it('título do template casa com o packName real, sem depender da pontuação', () => {
    const gh3 = originHintsFor({ id: 'gh3-legends-of-rock', game: { title: 'Guitar Hero III: Legends of Rock' } as never });
    expect(gh3).toEqual({ icons: ['gh3'], packNames: ['Guitar Hero III: Legends of Rock'] });
    expect(originMatches(chart(null, 'Guitar Hero III - Legends of Rock'), gh3)).toBe(true);
    expect(originMatches(chart('gh3', null), gh3)).toBe(true);
    const sh = originHintsFor({ id: 'gh-smash-hits', game: { title: 'Guitar Hero Smash Hits' } as never });
    expect(originMatches(chart(null, 'Guitar Hero: Smash Hits'), sh)).toBe(true);
    const rb2 = originHintsFor({ id: 'rock-band-2', game: { title: 'Rock Band 2' } as never });
    expect(rb2.icons).toEqual([]);
    expect(originMatches(chart('rbb', 'Rock Band Blitz'), rb2)).toBe(false);
  });
});
