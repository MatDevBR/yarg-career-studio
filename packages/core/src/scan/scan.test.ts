import { describe, expect, it } from 'vitest';
import { replaceColorNames, stripRichTextTags } from './richtext.ts';
import { metadataFromSongIni } from './ini.ts';
import { parseSongsDta } from './dta.ts';
import { calculateBlockLocation, memoryReader, openStfs, readStfsFile, FIRSTBLOCK_OFFSET } from './stfs.ts';
import { metadataFromSng } from './sng.ts';
import { compareScanWithConfirmed, scanToReferences, type ScannedSong } from './index.ts';
import { resolveCampaign, resolveChart, type ConfirmedReference } from '../resolver/resolver.ts';
import { importSongsJson } from '../library/songsJson.ts';
import { docFromJsonBytes } from '../preset/doc.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe('rich text (RichTextUtils)', () => {
  it('troca nomes de cor por hex, como o jogo compara', () => {
    expect(replaceColorNames('<color=orange>Neversoft</color>')).toBe('<color=#ffa500>Neversoft</color>');
    expect(replaceColorNames('<color="red">x')).toBe('<color=#ff0000>x');
    expect(replaceColorNames('<color=Orange>x')).toBe('<color=Orange>x'); // sensível a caixa
    expect(replaceColorNames('<color=gray>x')).toBe('<color=gray>x'); // só "grey" existe
    expect(replaceColorNames('sem tags')).toBe('sem tags');
  });
  it('o export (songs.json) remove as tags', () => {
    expect(stripRichTextTags('<color=#ffa500>Neversoft</color>')).toBe('Neversoft');
    expect(stripRichTextTags('<b>A</b> <foo>B')).toBe('A <foo>B');
  });
});

describe('song.ini (SongMetadata.FillFromIni)', () => {
  const ini = (s: string) => metadataFromSongIni(enc(s));
  it('Source vem de icon; sem icon → "Unknown Source"', () => {
    expect(ini('[song]\nname = Car Radio\nartist = twenty one pilots\ncharter = Hoph2o\nicon = ccc\n')).toEqual({
      name: 'Car Radio',
      artist: 'twenty one pilots',
      charter: 'Hoph2o',
      source: 'ccc',
    });
    expect(ini('[Song]\nname=Redecorate\nartist=Twenty One Pilots\ncharter=Joshwantsmaccas\n')!.source).toBe('Unknown Source');
  });
  it('charter vazio presente bloqueia frets; frets só sem charter', () => {
    expect(ini('[song]\nname=a\ncharter=\nfrets=X\n')!.charter).toBe('Unknown Charter');
    expect(ini('[song]\nname=a\nfrets=X\n')!.charter).toBe('X');
  });
  it('sem name não é música; última chave e última seção vencem; espaços finais cortados', () => {
    expect(ini('[song]\nartist=x\n')).toBeNull();
    expect(ini('[song]\nname=a\nname=b  \t\n')!.name).toBe('b');
    expect(ini('[song]\nname=a\n[song]\nname=c\n')!.name).toBe('c');
  });
  it('tag de cor convertida (texto do jogo)', () => {
    expect(ini('[song]\nname=Bodies\ncharter=<color=orange>Neversoft</color>\nicon = ghwor\n')!.charter).toBe('<color=#ffa500>Neversoft</color>');
  });
  it('UTF-8 com BOM e fallback Latin-1', () => {
    expect(metadataFromSongIni(new Uint8Array([0xef, 0xbb, 0xbf, ...enc('[song]\nname=Ação\n')]))!.name).toBe('Ação');
    expect(metadataFromSongIni(latin1('[song]\nname=Ação\n'))!.name).toBe('Ação');
  });
  it('notes.chart completa só campos ausentes ou vazios', () => {
    const m = metadataFromSongIni(enc('[song]\nname=\nartist=Ini\n'), enc('[Song]\n{\n  Name = "Do Chart"\n  Artist = "Chart"\n  Charter = "C"\n}\n'));
    expect(m).toMatchObject({ name: 'Do Chart', artist: 'Ini', charter: 'C' });
  });
});

describe('songs.dta (DTAEntry + ParseDTA)', () => {
  const dta = `
('fairlylocal'
   ('name' "Fairly Local")
   ('artist' "Twenty One Pilots")
   ('song_id' 1645306632)
   ('game_origin' #ifdef CUSTOMSOURCE 3rs #else ugc_plus #endif)
;Song authored by ThreeAreEss
)
(bandito
   (name "Bandito")
   (artist "Twenty One Pilots")
   ('game_origin' 'ugc_plus')
   ('author' "ThreeAreEss")
   ('song' ('name' "songs/bandito/bandito"))
)
(UGC_custom (name "X") (artist "Y") (game_origin ugc))
(other (name "Z \\qquoted\\q") (game_origin #ifdef OTHER foo #else bar #endif) (encoding latin1))
(stressedout (name "Stressed Out") (artist "Twenty One Pilots") (author "Harmonix, Rhythm Authors") (game_origin rb4_dlc) (song_id 1020145))
`;
  const songs = parseSongsDta(latin1(dta));
  it('regras de game_origin, author e song_id', () => {
    expect(songs.map((s) => [s.nodeName, s.name, s.charter, s.source, s.songId ?? null])).toEqual([
      ['fairlylocal', 'Fairly Local', 'ThreeAreEss', '3rs', '1645306632'],
      ['bandito', 'Bandito', 'ThreeAreEss', 'customs', null],
      ['UGC_custom', 'X', 'Unknown Charter', 'ugc', null],
      ['other', 'Z "quoted"', 'Unknown Charter', 'customs', null],
      ['stressedout', 'Stressed Out', 'Harmonix, Rhythm Authors', 'rb4_dlc', '1020145'],
    ]);
  });
  it('name aninhado em (song ...) não sobrescreve o nome', () => {
    expect(songs[1]!.name).toBe('Bandito');
  });
});

/** Monta um pacote STFS mínimo (shift 0) com um arquivo consecutivo e um encadeado pela tabela de hash. */
function fakeCon(files: { name: string; data: Uint8Array; consecutive: boolean }[]): Uint8Array {
  const blocks = 1 + files.reduce((n, f) => n + Math.ceil(f.data.length / 0x1000), 0);
  const total = calculateBlockLocation(blocks, 0) + 0x1000;
  const out = new Uint8Array(total);
  out.set(enc('CON '), 0);
  out.set([0x00, 0x00, 0xad, 0x0e], 0x340); // entryId → shift 0
  out[0x37c] = 1; // 1 bloco de tabela
  out.set([0, 0, 0], 0x37e); // tabela no bloco 0
  let block = 1;
  files.forEach((f, i) => {
    const nb = Math.ceil(f.data.length / 0x1000);
    const e = FIRSTBLOCK_OFFSET + i * 0x40;
    const nameBytes = enc(f.name);
    out.set(nameBytes, e);
    out[e + 0x28] = nameBytes.length | (f.consecutive ? 0x40 : 0);
    out.set([nb & 0xff, (nb >> 8) & 0xff, nb >> 16], e + 0x29);
    out.set([block & 0xff, (block >> 8) & 0xff, block >> 16], e + 0x2f);
    out.set([0xff, 0xff], e + 0x32); // raiz
    out.set([(f.data.length >>> 24) & 0xff, (f.data.length >> 16) & 0xff, (f.data.length >> 8) & 0xff, f.data.length & 0xff], e + 0x34);
    for (let b = 0; b < nb; b++) {
      out.set(f.data.subarray(b * 0x1000, (b + 1) * 0x1000), calculateBlockLocation(block + b, 0));
      if (!f.consecutive) {
        // próximo bloco na tabela de hash (antes do primeiro bloco da seção)
        const cur = block + b;
        const hashLoc = calculateBlockLocation(cur, 0) - ((cur % 170) + 1) * 0x1000;
        const idx = (cur % 170) * 0x18 + 0x15;
        const next = cur + 1;
        out.set([next >> 16, (next >> 8) & 0xff, next & 0xff], hashLoc + idx);
      }
    }
    block += nb;
  });
  return out;
}

describe('STFS (CON)', () => {
  it('lê arquivo consecutivo e encadeado sem carregar o pacote inteiro', () => {
    const big = new Uint8Array(0x2800).map((_, i) => i % 251);
    const con = fakeCon([
      { name: 'songs.dta', data: enc('(a (name "A") (game_origin ugc_plus))'), consecutive: true },
      { name: 'big.bin', data: big, consecutive: false },
    ]);
    const io = memoryReader(con);
    const pkg = openStfs(io);
    expect(pkg.shift).toBe(0);
    expect(pkg.listings.map((l) => l.name)).toEqual(['songs.dta', 'big.bin']);
    expect(new TextDecoder().decode(readStfsFile(io, pkg, 'songs.dta')!)).toContain('game_origin');
    expect(readStfsFile(io, pkg, 'big.bin')).toEqual(big);
    expect(readStfsFile(io, pkg, 'SONGS.DTA')).toBeNull(); // caminho sensível a caixa
  });
  it('rejeita arquivo que não é CON', () => {
    expect(() => openStfs(memoryReader(new Uint8Array(0xd000)))).toThrow(/Assinatura/);
  });
});

describe('.sng (metadados)', () => {
  it('lê pares chave/valor e aplica as regras do ini', () => {
    const pairs: [string, string][] = [['name', 'Song'], ['artist', 'Band'], ['frets', 'Me'], ['icon', 'custom']];
    const body: number[] = [];
    for (const [k, v] of pairs) {
      const kb = enc(k), vb = enc(v);
      body.push(...new Uint8Array(new Int32Array([kb.length]).buffer), ...kb, ...new Uint8Array(new Int32Array([vb.length]).buffer), ...vb);
    }
    const head = new Uint8Array(42);
    head.set(enc('SNGPKG'), 0);
    const dv = new DataView(head.buffer);
    dv.setBigInt64(26, BigInt(body.length + 8), true);
    dv.setBigUint64(34, BigInt(pairs.length), true);
    const file = new Uint8Array([...head, ...body]);
    expect(metadataFromSng(memoryReader(file))).toEqual({ name: 'Song', artist: 'Band', charter: 'Me', source: 'custom' });
  });
});

describe('referências do scan e hierarquia de evidências', () => {
  const scanned: ScannedSong[] = [
    { format: 'con', path: 'x/bandito', name: 'Bandito', artist: 'Twenty One Pilots', charter: 'ThreeAreEss', source: 'customs' },
    { format: 'ini', path: 'x/bodies/song.ini', name: 'Bodies', artist: 'Drowning Pool', charter: '<color=#ffa500>Neversoft</color>', source: 'ghwor' },
  ];
  const refs = scanToReferences(scanned);
  const lib = importSongsJson(
    enc(JSON.stringify([
      { Name: 'Bandito', Artist: 'Twenty One Pilots', Charter: 'ThreeAreEss', songlength: 1, chartsAvailable: 0 },
      { Name: 'Bodies', Artist: 'Drowning Pool', Charter: 'Neversoft', songlength: 1, chartsAvailable: 0 },
    ])),
  );

  it('casa o export sem tags e usa o texto do jogo com tags na identidade', () => {
    const r = resolveChart(lib.entries[1]!, refs);
    expect(r.state).toBe('resolved');
    expect(r.identity).toEqual({ Identifier: 'SongTuple', SongTuple: { Artist: 'Drowning Pool', Title: 'Bodies', Source: 'ghwor', Charter: '<color=#ffa500>Neversoft</color>' } });
  });

  it('confirmado no jogo vence o scan, mas a divergência aparece', () => {
    const inGame: ConfirmedReference = {
      identity: { Identifier: 'SongTuple', SongTuple: { Artist: 'Twenty One Pilots', Title: 'Bandito', Source: '3rs', Charter: 'ThreeAreEss' } },
      description: 'Bandito',
      provenance: { kind: 'user-confirmed-in-game' },
    };
    const r = resolveChart(lib.entries[0]!, [...refs, inGame]);
    expect(r.state).toBe('resolved');
    expect(r.identity).toMatchObject({ SongTuple: { Source: '3rs' } });
    expect(r.reasons.join(' ')).toMatch(/Divergência.*customs/);
  });

  it('scan vence mapeamento manual', () => {
    const r = resolveChart(lib.entries[0]!, refs, [
      { chartKey: lib.entries[0]!.key, identity: { Identifier: 'SongTuple', SongTuple: { Artist: 'Twenty One Pilots', Title: 'Bandito', Source: 'x', Charter: 'ThreeAreEss' } }, provenance: { kind: 'user-manual' } },
    ]);
    expect(r.identity).toMatchObject({ SongTuple: { Source: 'customs' } });
  });

  it('entrada de campanha com Source que contraria o scan fica não resolvida', () => {
    const doc = docFromJsonBytes(enc(JSON.stringify({
      Name: 'T', Id: '11111111-1111-1111-1111-111111111111', Type: 'Career', Version: 1,
      Tiers: [{ Name: 'A', Id: '22222222-2222-2222-2222-222222222222', Songs: [{ Id: '33333333-3333-3333-3333-333333333333', SongTuple: { Artist: 'Twenty One Pilots', Title: 'Bandito', Source: '3rs', Charter: 'ThreeAreEss' }, Identifier: 'SongTuple' }] }],
    })));
    const [res] = resolveCampaign(doc, lib, refs);
    expect(res!.state).toBe('unresolved');
    expect(res!.reasons.join(' ')).toMatch(/customs/);
  });

  it('mede a concordância com referências confirmadas', () => {
    const inGame: ConfirmedReference[] = [
      { identity: { Identifier: 'SongTuple', SongTuple: { Artist: 'Twenty One Pilots', Title: 'Bandito', Source: 'customs', Charter: 'ThreeAreEss' } }, description: null, provenance: { kind: 'user-confirmed-in-game' } },
      { identity: { Identifier: 'SongTuple', SongTuple: { Artist: 'X', Title: 'Y', Source: 'z', Charter: 'w' } }, description: null, provenance: { kind: 'user-confirmed-in-game' } },
    ];
    expect(compareScanWithConfirmed(scanned, inGame)).toEqual({ agree: 1, disagree: [], missing: ['Y'] });
  });
});
