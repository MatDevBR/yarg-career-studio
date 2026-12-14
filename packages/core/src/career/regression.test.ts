/**
 * Regressões reais do protótipo: as correções de Source (Trench, Shy Away) e a reescrita
 * narrativa (V5) reproduzidas por operações de edição, com resultado BYTE A BYTE igual
 * aos arquivos reais e IDs intactos.
 */
import { describe, expect, it } from 'vitest';
import { fixture, sha256 } from '../testing/fixtures.ts';
import { docFromJsonBytes, serializeDoc, allSongs, type CareerPresetDoc } from '../preset/doc.ts';
import { diffPresets } from '../preset/diff.ts';
import { identityOf, setCampaignFields, setSongIdentity, setTierFields, type SongIdentity } from './ops.ts';
import { extractReferences, proposeSourceFixes } from '../resolver/resolver.ts';
import type { JsonValue } from '../json/jsonText.ts';

const load = (name: string) => docFromJsonBytes(fixture(name));

function applySourceFix(doc: CareerPresetDoc, entryId: string, source: string): CareerPresetDoc {
  const loc = allSongs(doc.raw).find((l) => l.song['Id'] === entryId)!;
  const id = identityOf(loc.song) as Extract<SongIdentity, { Identifier: 'SongTuple' }>;
  return setSongIdentity(doc, entryId, { Identifier: 'SongTuple', SongTuple: { ...id.SongTuple, Source: source } });
}

const TRENCH = ['Neon Gravestones', 'Bandito', 'Chlorine', 'My Blood', 'The Hype', 'Nico and the Niners', 'Cut My Lip', 'Morph', 'Pet Cheetah', 'Jumpsuit', 'Levitate'];

describe('Trench antes/depois', () => {
  it('diff real: exatamente 11 Sources 3rs → customs, nada mais', () => {
    const changes = diffPresets(load('TOP-v4.1-before-fixes.json').raw, load('TOP-v4.1-trench-fix.json').raw);
    expect(changes).toHaveLength(11);
    for (const c of changes) {
      expect(c.kind).toBe('changed');
      expect(c.path).toMatch(/\.SongTuple\.Source$/);
      expect([c.before, c.after]).toEqual(['3rs', 'customs']);
    }
    expect(changes.map((c) => c.label)).toEqual(TRENCH);
  });

  it('11 × setSongIdentity sobre before-fixes = bytes de trench-fix', () => {
    let doc = load('TOP-v4.1-before-fixes.json');
    for (const c of diffPresets(doc.raw, load('TOP-v4.1-trench-fix.json').raw)) {
      const entryId = /Songs\[([^\]]+)\]/.exec(c.path)![1]!;
      doc = applySourceFix(doc, entryId, String(c.after));
    }
    expect(sha256(serializeDoc(doc))).toBe(sha256(fixture('TOP-v4.1-trench-fix.json')));
  });
});

describe('Shy Away + narrativa V5: trench-fix → final', () => {
  it('diff real: 1 Source de Shy Away + textos; IDs/ordem/critérios intactos', () => {
    const changes = diffPresets(load('TOP-v4.1-trench-fix.json').raw, load('TOP-final.json').raw);
    const sources = changes.filter((c) => c.path.endsWith('.Source'));
    expect(sources.map((c) => [c.label, c.before, c.after])).toEqual([['Shy Away', '3rs', 'customs']]);
    const allowed = /(^Title$|^Name$|^Description$|\.(Description|CustomUnlockText|CompletionBonusText|Name)$|\.SongTuple\.Source$)/;
    for (const c of changes) {
      expect(c.kind, c.path).toBe('changed');
      expect(c.path, c.path).toMatch(allowed);
    }
    expect(changes.some((c) => /Id$|UnlockCriteria|VenueSize|Identifier/.test(c.path))).toBe(false);
  });

  it('aplicar as mesmas mudanças por operações reproduz TOP-final byte a byte', () => {
    let doc = load('TOP-v4.1-trench-fix.json');
    for (const c of diffPresets(doc.raw, load('TOP-final.json').raw)) {
      const tierMatch = /^Tiers\[([^\]]+)\]\.(\w+)$/.exec(c.path);
      const songMatch = /Songs\[([^\]]+)\]\.SongTuple\.Source$/.exec(c.path);
      if (songMatch) doc = applySourceFix(doc, songMatch[1]!, String(c.after));
      else if (tierMatch) doc = setTierFields(doc, tierMatch[1]!, { [tierMatch[2]!]: c.after as JsonValue } as never);
      else doc = setCampaignFields(doc, { [c.path]: c.after as string } as never);
    }
    expect(sha256(serializeDoc(doc))).toBe(sha256(fixture('TOP-final.json')));
  });
});

describe('propostas de correção a partir de referências confirmadas', () => {
  const refs = extractReferences(load('TOP-final.json'), { kind: 'user-confirmed-in-game', file: 'TOP-final.json', build: 'b4472' });

  it('before-fixes: propõe 11 de Trench + Shy Away; Fairly Local continua 3rs', () => {
    const { proposals, conflicts } = proposeSourceFixes(load('TOP-v4.1-before-fixes.json'), refs);
    expect(conflicts).toEqual([]);
    expect(proposals.map((p) => p.label)).toEqual([...TRENCH, 'Shy Away']);
    expect(proposals.every((p) => p.from === '3rs' && p.to === 'customs')).toBe(true);
    expect(proposals.some((p) => p.label === 'Fairly Local')).toBe(false);
  });

  it('aplicar as propostas deixa todas as músicas iguais às da final, com os mesmos IDs', () => {
    let doc = load('TOP-v4.1-before-fixes.json');
    for (const p of proposeSourceFixes(doc, refs).proposals) doc = applySourceFix(doc, p.songEntryId, p.to);
    const songsNow = allSongs(doc.raw).map((l) => l.song);
    const songsFinal = allSongs(load('TOP-final.json').raw).map((l) => l.song);
    expect(songsNow).toEqual(songsFinal);
    // Fairly Local preservado em 3rs (sem correção global por charter ThreeAreEss)
    const fl = songsNow.find((s) => s['Description'] === 'Fairly Local')!;
    expect((fl['SongTuple'] as Record<string, string>)['Source']).toBe('3rs');
  });

  it('final já está consistente: nenhuma proposta', () => {
    expect(proposeSourceFixes(load('TOP-final.json'), refs).proposals).toEqual([]);
  });
});
