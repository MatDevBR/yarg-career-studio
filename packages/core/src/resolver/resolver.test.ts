import { describe, expect, it } from 'vitest';
import { fixture } from '../testing/fixtures.ts';
import { docFromJsonBytes, editDoc } from '../preset/doc.ts';
import { importSongsJson } from '../library/songsJson.ts';
import { extractReferences, knownSources, manualTupleIdentity, resolveCampaign, resolveChart } from './resolver.ts';
import { exportReadiness } from '../career/readiness.ts';
import { validatePreset } from '../preset/validate.ts';
import { readPresetJson } from '../preset/package.ts';

const lib = importSongsJson(fixture('songs.json'));
const final = docFromJsonBytes(fixture('TOP-final.json'));
const refs = extractReferences(final, { kind: 'user-confirmed-in-game', file: 'TOP-final.json', build: 'b4472' });
const entry = (name: string, charter?: string) => lib.entries.find((e) => e.name === name && (!charter || e.charter === charter))!;

describe('resolução da campanha piloto', () => {
  it('com referências confirmadas: 40/40 resolvidas', () => {
    const res = resolveCampaign(final, lib, refs);
    expect(res).toHaveLength(40);
    expect(res.filter((r) => r.state !== 'resolved').map((r) => r.label)).toEqual([]);
    const nav = res.find((r) => r.label === 'Navigating')!;
    expect(nav.libraryMatches.map((e) => e.charter)).toEqual(['ThreeAreEss, Carl Mylo']);
  });

  it('sem referências: Source não é verificável pelo songs.json → manual-unverified (nunca resolved)', () => {
    const res = resolveCampaign(final, lib, []);
    expect(res.every((r) => r.state === 'manual-unverified')).toBe(true);
  });

  it('chart ausente da biblioteca fica unresolved e bloqueia export', () => {
    const doc = editDoc(final, (raw: any) => (raw.Tiers[0].Songs[0].SongTuple.Charter = 'Outro Charter'));
    const res = resolveCampaign(doc, lib, refs);
    expect(res[0]!.state).toBe('unresolved');
    const report = validatePreset({ ...readPresetJson(fixture('TOP-final.json')), doc });
    const blocked = exportReadiness(report, res);
    expect(blocked.canExport).toBe(false);
    const draft = exportReadiness(report, res, { allowDraft: true });
    expect(draft.canExport).toBe(true);
    expect(draft.isDraft).toBe(true);
  });

  it('caixa diferente em Artist não casa (YARG compara exato)', () => {
    const doc = editDoc(final, (raw: any) => (raw.Tiers[0].Songs[0].SongTuple.Artist = 'Twenty One Pilots'));
    expect(resolveCampaign(doc, lib, refs)[0]!.state).toBe('unresolved');
  });
});

describe('Sources conhecidas (só atalho de digitação)', () => {
  it('lista as Sources das referências com contagem', () => {
    expect(knownSources(refs)).toEqual([
      { source: '3rs', count: 17 },
      { source: 'customs', count: 14 },
      { source: 'ccc', count: 4 },
      { source: 'rb4_dlc', count: 3 },
      { source: 'Unknown Source', count: 1 },
    ]);
  });
});

describe('resolução por chart da biblioteca', () => {
  it('Fairly Local → 3rs; Bandito → customs (mesmo charter, sem regra global)', () => {
    const fl = resolveChart(entry('Fairly Local'), refs);
    const ba = resolveChart(entry('Bandito'), refs);
    expect(fl.state).toBe('resolved');
    expect(ba.state).toBe('resolved');
    expect(fl.identity).toMatchObject({ SongTuple: { Source: '3rs', Charter: 'ThreeAreEss' } });
    expect(ba.identity).toMatchObject({ SongTuple: { Source: 'customs', Charter: 'ThreeAreEss' } });
  });

  it('Navigating Hoph2o (não usado na campanha) fica sem resolução', () => {
    expect(resolveChart(entry('Navigating', 'Hoph2o'), refs).state).toBe('unresolved');
  });

  it('Stressed Out: ShortName confirmado só por título → ambíguo, requer confirmação', () => {
    const r = resolveChart(entry('Stressed Out'), refs);
    expect(r.state).toBe('ambiguous');
    expect(r.references[0]!.identity).toEqual({ Identifier: 'ShortName', ShortName: '1020145' });
  });

  it('conID nunca vira ShortName; Playlist nunca vira Source', () => {
    const so = entry('Stressed Out');
    expect(so.conId).toBe('stressedout');
    const r = resolveChart(so, []);
    expect(r.state).toBe('unresolved');
    expect(r.identity).toBeNull();
  });

  it('Source divergente entre referências → ambíguo', () => {
    const before = docFromJsonBytes(fixture('TOP-v4.1-before-fixes.json'));
    const mixed = [...refs, ...extractReferences(before, { kind: 'yarg-editor-export', file: 'before' })];
    expect(resolveChart(entry('Bandito'), mixed).state).toBe('ambiguous');
  });

  it('mapeamento manual fica marcado como não verificado e copia textos exatos', () => {
    const e = entry('Navigating', 'Hoph2o');
    const identity = manualTupleIdentity(e, 'ccc');
    expect(identity).toEqual({ Identifier: 'SongTuple', SongTuple: { Artist: 'twenty one pilots', Title: 'Navigating', Source: 'ccc', Charter: 'Hoph2o' } });
    const r = resolveChart(e, refs, [{ chartKey: e.key, identity, provenance: { kind: 'user-manual' } }]);
    expect(r.state).toBe('manual-unverified');
  });
});
