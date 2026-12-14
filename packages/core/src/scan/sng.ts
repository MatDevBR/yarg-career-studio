// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
/**
 * Metadados de .sng (YARG.Core IO/SngHandler/SngFile.cs @ 0ddc666):
 * "SNGPKG" | uint32 versão | 16 bytes de chave | seção de metadados:
 *   int64 tamanho (inclui o contador) | uint64 nº de pares | (int32 len, UTF-8 chave, int32 len, UTF-8 valor)*
 * Chaves sensíveis a maiúsculas; valores UTF-8 sem corte. Depois valem as regras do song.ini.
 */
import type { RandomAccess } from './stfs.ts';
import { replaceColorNames } from './richtext.ts';
import { DEFAULT_ARTIST, DEFAULT_CHARTER, DEFAULT_NAME, DEFAULT_SOURCE, type ScannedMetadata } from './ini.ts';

export function isSngMagic(head: Uint8Array): boolean {
  return head.length >= 6 && String.fromCharCode(...head.subarray(0, 6)) === 'SNGPKG';
}

export function metadataFromSng(io: RandomAccess): ScannedMetadata | null {
  if (io.size < 6 + 4 + 16 + 16 || !isSngMagic(io.read(0, 6))) return null;
  const head = io.read(26, 16);
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const sectionLen = Number(dv.getBigInt64(0, true));
  const pairs = Number(dv.getBigUint64(8, true));
  if (sectionLen < 8 || sectionLen > 1024 * 1024 || pairs > 10000) return null;
  const body = io.read(42, sectionLen - 8);
  const bdv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const dec = new TextDecoder('utf-8');
  const map = new Map<string, string>();
  let p = 0;
  for (let i = 0; i < pairs && p + 4 <= body.length; i++) {
    const kl = bdv.getInt32(p, true);
    p += 4;
    const key = dec.decode(body.subarray(p, p + kl));
    p += kl;
    const vl = bdv.getInt32(p, true);
    p += 4;
    map.set(key, replaceColorNames(dec.decode(body.subarray(p, p + vl))));
    p += vl;
  }
  if (!map.has('name')) return null;
  const pick = (k: string, d: string) => {
    const v = map.get(k);
    return v !== undefined && v.length > 0 ? v : d;
  };
  const charter = map.has('charter') ? pick('charter', DEFAULT_CHARTER) : map.has('frets') ? pick('frets', DEFAULT_CHARTER) : DEFAULT_CHARTER;
  return { name: pick('name', DEFAULT_NAME), artist: pick('artist', DEFAULT_ARTIST), charter, source: pick('icon', DEFAULT_SOURCE) };
}
