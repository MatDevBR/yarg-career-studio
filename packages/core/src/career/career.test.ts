import { describe, expect, it } from 'vitest';
import { fixture, sha256 } from '../testing/fixtures.ts';
import { docFromJsonBytes, allSongs, tiersOf, serializeDoc } from '../preset/doc.ts';
import { readPresetZip, readPresetJson, writePresetZip, readPackageMedia } from '../preset/package.ts';
import { validatePreset } from '../preset/validate.ts';
import { diffPresets } from '../preset/diff.ts';
import { analyzeProgression, suggestUnlockCriteria } from './progression.ts';
import { editorSongIdForTuple } from '../preset/ids.ts';
import {
  addSong,
  addSongs,
  addTier,
  duplicateAsNewCampaign,
  moveSong,
  moveTier,
  newCampaign,
  removeSong,
  setTierFields,
  setCampaignFields,
} from './ops.ts';

const final = () => docFromJsonBytes(fixture('TOP-final.json'));
const idsOf = (raw: Record<string, unknown>) => [raw['Id'], ...tiersOf(raw as never).map((t) => t['Id']), ...allSongs(raw as never).map((l) => l.song['Id'])];

describe('progressão do piloto', () => {
  it('0/10/46/90/102/134/150, 200 estrelas nominais, tudo alcançável', () => {
    const p = analyzeProgression(final().raw);
    expect(p.tiers.map((t) => t.criteria)).toEqual([0, 10, 46, 90, 102, 134, 150]);
    expect(p.tiers.map((t) => t.songCount)).toEqual([3, 9, 11, 3, 8, 4, 2]);
    expect(p.totalSongs).toBe(40);
    expect(p.totalNominalStars).toBe(200);
    expect(p.allReachable).toBe(true);
    // Requisitos cumulativos: com Vessel+Blurryface+Trench (115 estrelas) tanto Scaled and Icy (90)
    // quanto Clancy (102) já são alcançáveis; Breach e Encore abrem juntos com 170.
    expect(p.tiers.map((t) => t.unlockStep)).toEqual([0, 1, 2, 3, 3, 4, 4]);
    expect(p.tiers.map((t) => t.availableAtUnlock)).toEqual([0, 15, 60, 115, 115, 170, 170]);
    expect(p.tiers.filter((t) => t.isBonus).map((t) => t.name)).toEqual(['Bonus Tracks — The Encore']);
  });

  it('sugestão de requisitos: média de N estrelas por música anterior, sempre alcançável', () => {
    const s = suggestUnlockCriteria(final().raw, 3.5);
    // músicas antes de cada tier: 0, 3, 12, 23, 26, 34, 38
    expect(s.map((x) => x.suggested)).toEqual([0, 11, 42, 81, 91, 119, 133]);
    expect(s.map((x) => x.current)).toEqual([0, 10, 46, 90, 102, 134, 150]);
    expect(suggestUnlockCriteria(final().raw, 5).map((x) => x.suggested)).toEqual([0, 15, 60, 115, 130, 170, 190]);
    expect(() => suggestUnlockCriteria(final().raw, 6)).toThrow();
  });

  it('100% das estrelas gera aviso; margem baixa gera aviso', () => {
    const pkg = readPresetJson(fixture('TOP-final.json'));
    const tiers = tiersOf(pkg.doc.raw);
    const all = setTierFields(pkg.doc, String(tiers[1]!['Id']), { UnlockCriteria: 15 });
    expect(validatePreset({ ...pkg, doc: all }).issues.map((i) => i.code)).toContain('progression.requires-all');
    const tight = setTierFields(pkg.doc, String(tiers[1]!['Id']), { UnlockCriteria: 14 });
    expect(validatePreset({ ...pkg, doc: tight }).issues.map((i) => i.code)).toContain('progression.low-margin');
  });
});

describe('edição preserva IDs', () => {
  it('mudanças visuais/narrativas não alteram IDs, ordem, critérios nem identificação', () => {
    const doc0 = final();
    const t0 = String(tiersOf(doc0.raw)[0]!['Id']);
    const doc = setTierFields(setCampaignFields(doc0, { Title: 'Novo título', Description: 'nova' }), t0, { Description: 'x', CompletionBonusText: 'y' });
    expect(idsOf(doc.raw)).toEqual(idsOf(doc0.raw));
    const changes = diffPresets(doc0.raw, doc.raw);
    expect(changes.map((c) => c.path).sort()).toEqual(['Description', 'Title', `Tiers[${t0}].CompletionBonusText`, `Tiers[${t0}].Description`].sort());
  });

  it('Id e Songs de tier são protegidos', () => {
    const doc = final();
    expect(() => setTierFields(doc, String(tiersOf(doc.raw)[0]!['Id']), { Id: 'x' } as never)).toThrow(/protegido/);
  });

  it('mover música entre capítulos mantém o Id e aparece no diff como movida', () => {
    const doc0 = final();
    const tiers = tiersOf(doc0.raw);
    const song = allSongs(doc0.raw)[0]!.song;
    const doc = moveSong(doc0, String(song['Id']), String(tiers[1]!['Id']), 0);
    expect(allSongs(doc.raw).find((l) => l.song['Id'] === song['Id'])!.tierIndex).toBe(1);
    expect(diffPresets(doc0.raw, doc.raw).filter((c) => c.kind === 'moved').map((c) => c.label)).toContain('Car Radio');
    expect(new Set(idsOf(doc.raw))).toEqual(new Set(idsOf(doc0.raw)));
  });

  it('remover música não gera ruído de reordenação nas demais', () => {
    const doc0 = final();
    const doc = removeSong(doc0, String(allSongs(doc0.raw)[0]!.song['Id']));
    const changes = diffPresets(doc0.raw, doc.raw);
    expect(changes.map((c) => c.kind)).toEqual(['removed']);
  });

  it('mover tier', () => {
    const doc0 = final();
    const last = tiersOf(doc0.raw)[6]!;
    const doc = moveTier(doc0, String(last['Id']), 0);
    expect(tiersOf(doc.raw)[0]!['Id']).toBe(last['Id']);
  });
});

describe('cópia com IDs novos (intencional)', () => {
  it('todos os IDs mudam, são únicos, e o conteúdo musical é o mesmo', () => {
    const doc0 = final();
    const copy = duplicateAsNewCampaign(doc0, { Name: 'Cópia de teste', Title: 'Cópia de teste' });
    const a = idsOf(doc0.raw);
    const b = idsOf(copy.raw);
    expect(new Set(b).size).toBe(b.length);
    expect(b.filter((id) => a.includes(id))).toEqual([]);
    const strip = (raw: Record<string, unknown>) => allSongs(raw as never).map((l) => ({ ...l.song, Id: undefined }));
    expect(strip(copy.raw)).toEqual(strip(doc0.raw));
    const report = validatePreset({ ...readPresetJson(fixture('TOP-final.json')), doc: copy });
    expect(report.issues.filter((i) => i.severity !== 'info' && i.code !== 'media.external')).toEqual([]);
  });
});

describe('addSongs (várias músicas numa edição só)', () => {
  it('dá o mesmo resultado que addSong em laço, inclusive Id novo para música repetida', () => {
    const base = addTier(newCampaign({ name: 'X', description: '' }), { Name: 'T', VenueSize: 'Small' });
    const a = { Artist: 'A', Title: 'Um', Source: 's', Charter: 'c' };
    const items = [
      { identity: { Identifier: 'SongTuple' as const, SongTuple: a } },
      { identity: { Identifier: 'ShortName' as const, ShortName: '1020145' }, description: 'Stressed Out' },
      { identity: { Identifier: 'SongTuple' as const, SongTuple: a } },
    ];
    let loop = base.doc;
    for (const it of items) loop = addSong(loop, base.tierId, it.identity, { description: it.description }).doc;
    const batch = addSongs(base.doc, base.tierId, items);
    const songs = (d: typeof loop) => allSongs(d.raw).map((l) => ({ ...l.song }));
    const [l, b] = [songs(loop), songs(batch)];
    // A repetida ganha GUID aleatório nas duas formas: compara o resto e confere que o Id não colide.
    expect(b.map((x, i) => (i === 2 ? { ...x, Id: '' } : x))).toEqual(l.map((x, i) => (i === 2 ? { ...x, Id: '' } : x)));
    expect(new Set(b.map((x) => x['Id'])).size).toBe(3);
    expect(base.doc.raw).not.toBe(batch.raw);
    expect(allSongs(base.doc.raw)).toHaveLength(0);
  });
});

describe('campanha nova do zero → .preset', () => {
  it('cria, adiciona capítulo e músicas, valida e exporta com fundo', () => {
    let doc = newCampaign({ name: 'Minha Campanha', description: 'teste', source: 'career_studio' });
    const t = addTier(doc, { Name: 'Capítulo 1', VenueSize: 'Small' });
    doc = t.doc;
    const tuple = { Artist: 'twenty one pilots', Title: 'Car Radio', Source: 'ccc', Charter: 'Hoph2o' };
    const s1 = addSong(doc, t.tierId, { Identifier: 'SongTuple', SongTuple: tuple });
    doc = s1.doc;
    expect(s1.songEntryId).toBe(editorSongIdForTuple(tuple));
    // mesma música de novo → Id diferente (não colide)
    const s2 = addSong(doc, t.tierId, { Identifier: 'SongTuple', SongTuple: tuple });
    expect(s2.songEntryId).not.toBe(s1.songEntryId);
    doc = addSong(s2.doc, t.tierId, { Identifier: 'ShortName', ShortName: '1020145' }, { description: 'Stressed Out' }).doc;
    doc = setCampaignFields(doc, { BackgroundImageName: 'background.png' });

    const keys = Object.keys(doc.raw);
    expect(keys).toEqual(['Title', 'Description', 'BackgroundImageName', 'Source', 'Version', 'Name', 'Id', 'Type', 'Tiers']);
    expect(Object.keys(tiersOf(doc.raw)[0]!)).toEqual([
      'Name', 'Id', 'Description', 'Songs', 'CustomUnlockText', 'BackgroundImage', 'CompletionBonusText', 'CompletionBonus',
      'MediaFilename', 'VenueSize', 'VenueHint', 'UnlockType', 'UnlockCriteria', 'CompletionMode', 'IsBonus',
    ]);
    expect(Object.keys(allSongs(doc.raw)[0]!.song)).toEqual(['Id', 'SongId', 'SongHash', 'ShortName', 'SongTuple', 'Identifier', 'Description']);

    const bg = readPackageMedia(readPresetZip(fixture('TOP-final.preset')), 'background.png')!;
    const zip = writePresetZip({ doc, container: 'zip', presetEntry: null, otherEntries: [] }, { media: new Map([['background.png', bg]]) });
    const back = readPresetZip(zip);
    expect(sha256(serializeDoc(back.doc))).toBe(sha256(serializeDoc(doc)));
    const report = validatePreset(back);
    expect(report.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(report.issues.map((i) => i.code)).toContain('song.duplicate-reference');
  });
});
