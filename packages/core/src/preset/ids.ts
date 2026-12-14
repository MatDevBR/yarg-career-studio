// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
import { createHash, randomUUID } from 'node:crypto';
import { tx } from '../i18n.ts';

/**
 * IDs são tratados como strings GUID opacas. `System.Guid.Parse` aceita qualquer versão/variante,
 * e a fixture real contém GUIDs não-v4 (derivados de MD5 pelo editor), então não validamos versão.
 */
const GUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export const EMPTY_GUID = '00000000-0000-0000-0000-000000000000';

export function isGuid(value: unknown): value is string {
  return typeof value === 'string' && GUID_RE.test(value);
}

export function newGuid(): string {
  return randomUUID();
}

/**
 * Converte 16 bytes em GUID textual com a ordem de bytes de `new System.Guid(byte[])`:
 * os 3 primeiros grupos são little-endian, os 2 últimos na ordem original.
 */
export function dotnetGuidFromBytes(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new Error('GUID requer 16 bytes');
  const hex = (from: number, to: number, reverse: boolean) => {
    const part = Array.from(bytes.subarray(from, to));
    if (reverse) part.reverse();
    return part.map((b) => b.toString(16).padStart(2, '0')).join('');
  };
  return [hex(0, 4, true), hex(4, 6, true), hex(6, 8, true), hex(8, 10, false), hex(10, 16, false)].join('-');
}

function md5Guid(text: string): string {
  return dotnetGuidFromBytes(new Uint8Array(createHash('md5').update(text, 'utf8').digest()));
}

export interface SongTupleValue {
  Artist: string;
  Title: string;
  Source: string;
  Charter: string;
}

/**
 * Id de entrada de música como o editor de carreira do YARG o calcula
 * (Assets/Script/Career/CareerSong.cs @ 6eeb988a):
 *  - SongTuple: new Guid(MD5(UTF8("{Artist} - {Title} - {Source} - {Charter}")))
 *  - ShortName: new Guid(MD5(UTF8(shortName)))
 * Verificado contra a fixture: entradas re-selecionadas no editor batem exatamente.
 */
export function editorSongIdForTuple(tuple: SongTupleValue): string {
  return md5Guid(`${tuple.Artist} - ${tuple.Title} - ${tuple.Source} - ${tuple.Charter}`);
}

export function editorSongIdForShortName(shortName: string): string {
  return md5Guid(shortName);
}

/** SongHash: new Guid(MD5(hashBytes)). `hashHex` são 40 dígitos hexadecimais. */
export function editorSongIdForHash(hashHex: string): string {
  if (!/^[0-9a-fA-F]{40}$/.test(hashHex)) throw new Error(tx('SongHash deve ter 40 dígitos hexadecimais', 'SongHash must have 40 hexadecimal digits'));
  const bytes = Buffer.from(hashHex, 'hex');
  return dotnetGuidFromBytes(new Uint8Array(createHash('md5').update(bytes).digest()));
}
