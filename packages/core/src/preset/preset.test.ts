import { describe, expect, it } from 'vitest';
import { fixture, manifest, rawZip, sha256, text, bytesOf } from '../testing/fixtures.ts';
import { docFromJsonBytes, editDoc, serializeDoc, allSongs, withFormat } from './doc.ts';
import { readPresetFile, readPresetZip, readPackageMedia, writePresetZip, PRESET_JSON_ENTRY } from './package.ts';
import { validatePreset } from './validate.ts';
import { installedCareerFileName } from './installName.ts';
import { editorSongIdForTuple, editorSongIdForShortName } from './ids.ts';
import { sniffMedia } from './media.ts';
import { readZip, extractEntry } from '../zip/zip.ts';
import { identityOf } from '../career/ops.ts';

const PRESET_JSON_FIXTURES = ['TOP-final.json', 'TOP-v4.1-before-fixes.json', 'TOP-v4.1-trench-fix.json'];

describe('integridade das fixtures', () => {
  it('hashes conferem com manifest.json', () => {
    const m = manifest();
    for (const [name, hash] of Object.entries(m.sha256)) expect(sha256(fixture(name)), name).toBe(hash);
  });
});

describe('preset.json — round-trip byte a byte', () => {
  it.each(PRESET_JSON_FIXTURES)('%s sem edição reserializa idêntico', (name) => {
    const bytes = fixture(name);
    const doc = docFromJsonBytes(bytes);
    expect(doc.format.canonical).toBe(true);
    expect(doc.format.eol).toBe('\n');
    expect(sha256(serializeDoc(doc))).toBe(sha256(bytes));
    // Edição "vazia" também reproduz os bytes (mesma serialização Newtonsoft Indented)
    expect(sha256(serializeDoc(editDoc(doc, () => {})))).toBe(sha256(bytes));
  });

  it('variante CRLF (como o arquivo instalado em custom/careers) mantém CRLF', () => {
    const crlf = bytesOf(text(fixture('TOP-final.json')).replace(/\n/g, '\r\n'));
    const doc = docFromJsonBytes(crlf);
    expect(doc.format.eol).toBe('\r\n');
    expect(doc.format.canonical).toBe(true);
    expect(sha256(serializeDoc(editDoc(doc, () => {})))).toBe(sha256(crlf));
    // conversão explícita para LF reproduz o export
    expect(sha256(serializeDoc(withFormat(doc, { eol: '\n' })))).toBe(sha256(fixture('TOP-final.json')));
  });

  it('BOM é detectado e preservado', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...fixture('TOP-final.json')]);
    const doc = docFromJsonBytes(withBom);
    expect(doc.format.bom).toBe(true);
    expect(sha256(serializeDoc(editDoc(doc, () => {})))).toBe(sha256(withBom));
  });
});

describe('pacote .preset (ZIP)', () => {
  it('lê TOP-final.preset: preset.json + background.png na raiz, JSON idêntico ao extraído', () => {
    const pkg = readPresetZip(fixture('TOP-final.preset'));
    expect(pkg.container).toBe('zip');
    expect(pkg.presetEntry?.name).toBe(PRESET_JSON_ENTRY);
    expect(pkg.otherEntries.map((e) => e.name)).toEqual(['background.png']);
    expect(sha256(serializeDoc(pkg.doc))).toBe(sha256(fixture('TOP-final.json')));
    const bg = readPackageMedia(pkg, 'background.png')!;
    expect(sniffMedia(bg)).toMatchObject({ kind: 'png', width: 1600, height: 1440, pngColorType: 2 });
    expect(pkg.doc.raw['Id']).toBe(manifest().campaign_id);
  });

  it('valida sem erros: 7 tiers, 40 músicas', () => {
    const pkg = readPresetZip(fixture('TOP-final.preset'));
    const report = validatePreset(pkg);
    expect(report.issues.filter((i) => i.severity !== 'info')).toEqual([]);
    expect(report.ok).toBe(true);
    expect(allSongs(pkg.doc.raw)).toHaveLength(40);
    expect((pkg.doc.raw['Tiers'] as unknown[]).length).toBe(7);
  });

  it('reempacotar sem edição preserva preset.json e background.png byte a byte', () => {
    const original = fixture('TOP-final.preset');
    const pkg = readPresetZip(original);
    const rebuilt = writePresetZip(pkg);
    const again = readPresetZip(rebuilt);
    expect(sha256(serializeDoc(again.doc))).toBe(sha256(fixture('TOP-final.json')));
    expect(sha256(readPackageMedia(again, 'background.png')!)).toBe(sha256(readPackageMedia(pkg, 'background.png')!));
    expect(readZip(rebuilt).entries.map((e) => e.name)).toEqual(['preset.json', 'background.png']);
  });

  it('reempacotar com edição grava preset.json novo e mantém a mídia', () => {
    const pkg = readPresetZip(fixture('TOP-final.preset'));
    const edited = { ...pkg, doc: editDoc(pkg.doc, (raw) => (raw['Title'] = 'Teste')) };
    const again = readPresetZip(writePresetZip(edited));
    expect(again.doc.raw['Title']).toBe('Teste');
    expect(again.doc.raw['Id']).toBe(pkg.doc.raw['Id']);
    expect(sha256(readPackageMedia(again, 'background.png')!)).toBe(sha256(readPackageMedia(pkg, 'background.png')!));
  });

  it('campos desconhecidos sobrevivem a edição e reempacotamento', () => {
    const pkg = readPresetZip(fixture('TOP-final.preset'));
    const withExtra = editDoc(pkg.doc, (raw) => {
      raw['FutureField'] = { nested: [1, 2] };
      ((raw['Tiers'] as Record<string, unknown>[])[0]!)['TierExtra'] = 'x';
    });
    const edited = editDoc(withExtra, (raw) => (raw['Description'] = 'nova'));
    const again = readPresetZip(writePresetZip({ ...pkg, doc: edited }));
    expect(again.doc.raw['FutureField']).toEqual({ nested: [1, 2] });
    expect(((again.doc.raw['Tiers'] as Record<string, unknown>[])[0]!)['TierExtra']).toBe('x');
    const report = validatePreset(again);
    expect(report.issues.filter((i) => i.code === 'field.unknown')).toHaveLength(2);
  });
});

describe('contratos verificados no código do YARG', () => {
  it('nome do arquivo instalado: corta 20 chars, sanitiza, anexa id[0..8]', () => {
    expect(installedCareerFileName('Rock Band: Twenty One Pilots', '5924acf4-c768-4ed3-9212-ce75ceeeb52f')).toBe('Rock_Band__Twenty_On.5924acf4.json');
    expect(installedCareerFileName('Ação', 'ABCDEF12-0000-0000-0000-000000000000')).toBe('A__o.abcdef12.json');
  });

  it('Id do editor (MD5 → System.Guid) bate com as entradas re-selecionadas no editor', () => {
    const doc = docFromJsonBytes(fixture('TOP-final.json'));
    const matches = allSongs(doc.raw)
      .filter(({ song }) => {
        const id = identityOf(song)!;
        const expected = id.Identifier === 'SongTuple' ? editorSongIdForTuple(id.SongTuple) : id.Identifier === 'ShortName' ? editorSongIdForShortName(id.ShortName) : '';
        return expected === song['Id'];
      })
      .map(({ song }) => song['Description']);
    expect(matches).toEqual(['Holding on to You', 'Stressed Out', 'Ride', 'Fairly Local', 'Lane Boy', 'Redecorate']);
  });

  it('Stressed Out usa ShortName "1020145" como string', () => {
    const doc = docFromJsonBytes(fixture('TOP-final.json'));
    const so = allSongs(doc.raw).find(({ song }) => song['Description'] === 'Stressed Out')!.song;
    expect(so['Identifier']).toBe('ShortName');
    expect(so['ShortName']).toBe('1020145');
    expect(typeof so['ShortName']).toBe('string');
    expect(so['SongTuple']).toBeNull();
  });
});

describe('pacotes malformados ou maliciosos são rejeitados com erro claro', () => {
  const presetJson = fixture('TOP-final.json');

  it('JSON renomeado para .preset', () => {
    expect(() => readPresetFile(presetJson, 'x.preset')).toThrow(/não é um ZIP/);
  });
  it('sem preset.json', () => {
    expect(() => readPresetZip(rawZip([{ name: 'other.json', data: presetJson }]))).toThrow(/não contém preset.json/);
  });
  it('preset.json em subpasta', () => {
    expect(() => readPresetZip(rawZip([{ name: 'pasta/preset.json', data: presetJson }]))).toThrow(/subpasta/);
  });
  it.each([
    ['../evil.png', /travessia/],
    ['/abs.png', /absoluto/],
    ['C:/x.png', /unidade|inválido/],
    ['a\\b.png', /barra invertida/],
  ])('nome inseguro %s', (name, re) => {
    expect(() => readPresetZip(rawZip([{ name: 'preset.json', data: presetJson }, { name, data: new Uint8Array([1]) }]))).toThrow(re);
  });
  it('entradas duplicadas (inclusive por caixa)', () => {
    expect(() =>
      readPresetZip(rawZip([{ name: 'preset.json', data: presetJson }, { name: 'a.png', data: new Uint8Array([1]) }, { name: 'A.PNG', data: new Uint8Array([2]) }])),
    ).toThrow(/duplicada/);
  });
  it('CRC incorreto', () => {
    expect(() => readPresetZip(rawZip([{ name: 'preset.json', data: presetJson, crc: 1234 }]))).toThrow(/CRC/);
  });
  it('entrada criptografada', () => {
    expect(() => readPresetZip(rawZip([{ name: 'preset.json', data: presetJson, flags: 1 }]))).toThrow(/criptografada/);
  });
  it('tamanho declarado acima do limite (bomba)', () => {
    expect(() => readPresetZip(rawZip([{ name: 'preset.json', data: presetJson, declaredSize: 2 ** 31 }]))).toThrow(/grande demais/);
  });
  it('JSON inválido dentro do pacote', () => {
    expect(() => readPresetZip(rawZip([{ name: 'preset.json', data: bytesOf('{ "Type": ') }]))).toThrow(/JSON malformado/);
  });
  it('arquivo truncado', () => {
    const full = fixture('TOP-final.preset');
    expect(() => readPresetZip(full.slice(0, 5000))).toThrow();
  });
  it('mídia referenciada ausente vira erro de validação', () => {
    const pkg = readPresetZip(rawZip([{ name: 'preset.json', data: presetJson }]));
    const report = validatePreset(pkg);
    expect(report.issues.map((i) => i.code)).toContain('media.missing');
    expect(report.ok).toBe(false);
  });
  it('extrair entradas do ZIP real verifica CRC de todas', () => {
    const archive = readZip(fixture('TOP-final.preset'));
    for (const e of archive.entries) expect(() => extractEntry(e)).not.toThrow();
  });
});

describe('validação semântica', () => {
  const base = () => readPresetZip(fixture('TOP-final.preset'));
  const codes = (mutate: (raw: Record<string, any>) => void) => {
    const pkg = base();
    return validatePreset({ ...pkg, doc: editDoc(pkg.doc, mutate as never) }).issues.map((i) => `${i.severity}:${i.code}`);
  };

  it('Type diferente de Career', () => expect(codes((r) => (r.Type = 'HighwayPreset'))).toContain('error:root.type'));
  it('enum desconhecido não é "corrigido"', () => expect(codes((r) => (r.Tiers[0].VenueSize = 'Huge'))).toContain('error:enum.unknown'));
  it('GUID duplicado', () => expect(codes((r) => (r.Tiers[1].Songs[0].Id = r.Tiers[0].Songs[0].Id))).toContain('error:id.duplicate'));
  it('GUID vazio', () => expect(codes((r) => (r.Tiers[0].Id = '00000000-0000-0000-0000-000000000000'))).toContain('error:tier.id'));
  it('tupla incompleta', () => expect(codes((r) => (r.Tiers[0].Songs[0].SongTuple.Source = ''))).toContain('error:song.tuple-incomplete'));
  it('Identifier SongHash com hash zero', () => expect(codes((r) => (r.Tiers[0].Songs[0].Identifier = 'SongHash'))).toContain('error:song.hash-zero'));
  it('ShortName numérico (não string)', () => expect(codes((r) => (r.Tiers[1].Songs[0].ShortName = 1020145))).toContain('error:song.shortname'));
  it('música repetida gera aviso, não erro', () => {
    const c = codes((r) => r.Tiers[0].Songs.push({ ...r.Tiers[0].Songs[0], Id: '11111111-2222-3333-4444-555555555555' }));
    expect(c).toContain('warning:song.duplicate-reference');
    expect(c.filter((x) => x.startsWith('error'))).toEqual([]);
  });
  it('requisito inalcançável', () => expect(codes((r) => (r.Tiers[6].UnlockCriteria = 201))).toContain('error:progression.unreachable'));
  it('CompletionMode de playlist gera aviso de não validado', () =>
    expect(codes((r) => (r.Tiers[0].CompletionMode = 'FullTierPlaylist'))).toContain('warning:unverified.completion-mode'));
});
