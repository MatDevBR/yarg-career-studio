// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
/** Decodificação de texto como o YARG.Core faz (YARGTextReader @ 0ddc666). */

const utf8Strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function decodeLatin1(bytes: Uint8Array): string {
  // TextDecoder('latin1') é windows-1252 no WHATWG; para ISO-8859-1 exato mapeamos byte a byte.
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

/** UTF-8 estrito; se falhar, Latin-1 (ISO-8859-1). */
export function decodeUtf8OrLatin1(bytes: Uint8Array): string {
  try {
    return utf8Strict.decode(bytes);
  } catch {
    return decodeLatin1(bytes);
  }
}

/**
 * Texto de song.ini: BOM UTF-16/32 → respectivo; BOM UTF-8 é pulado; senão UTF-8 estrito
 * com fallback para Latin-1 no arquivo inteiro.
 */
export function decodeIniText(bytes: Uint8Array): string {
  if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
    const little = bytes[0] === 0xff;
    const utf32 = little && bytes.length >= 4 && bytes[2] === 0 && bytes[3] === 0;
    if (utf32) {
      let s = '';
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 4; i + 3 < bytes.length; i += 4) s += String.fromCodePoint(dv.getUint32(i, true));
      return s;
    }
    return new TextDecoder(little ? 'utf-16le' : 'utf-16be').decode(bytes.subarray(2));
  }
  const body = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes;
  return decodeUtf8OrLatin1(body);
}

/** Corta caracteres finais <= 32 (como ExtractText do YARG). */
export function trimEndControl(s: string): string {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) <= 32) end--;
  return s.slice(0, end);
}

