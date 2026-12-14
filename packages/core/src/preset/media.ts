/** Identificação de mídia por assinatura e leitura de dimensões do cabeçalho (sem decodificar). */

export type MediaKind = 'png' | 'jpeg' | 'unknown';

export interface MediaInfo {
  kind: MediaKind;
  width: number | null;
  height: number | null;
  /** Para PNG: tipo de cor do IHDR (2 = RGB, 6 = RGBA...). */
  pngColorType?: number;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function sniffMedia(bytes: Uint8Array): MediaInfo {
  if (bytes.length >= 24 && PNG_SIG.every((b, i) => bytes[i] === b)) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const isIhdr = bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52;
    if (!isIhdr) return { kind: 'png', width: null, height: null };
    return { kind: 'png', width: dv.getUint32(16), height: dv.getUint32(20), pngColorType: bytes[25] ?? 0 };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: 'jpeg', ...jpegSize(bytes) };
  }
  return { kind: 'unknown', width: null, height: null };
}

function jpegSize(bytes: Uint8Array): { width: number | null; height: number | null } {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return { width: null, height: null };
    const marker = bytes[i + 1]!;
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    // SOF0..SOF15 exceto DHT(C4), JPG(C8), DAC(CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[i + 5]! << 8) | bytes[i + 6]!, width: (bytes[i + 7]! << 8) | bytes[i + 8]! };
    }
    i += 2 + len;
  }
  return { width: null, height: null };
}

export const SUPPORTED_IMAGE_EXTENSIONS: Record<string, MediaKind> = {
  '.png': 'png',
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
}
