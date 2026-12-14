/**
 * Leitor/gravador ZIP mínimo e defensivo para pacotes `.preset`.
 *
 * Usa apenas `node:zlib` (deflate raw + crc32). Não suporta ZIP64, criptografia, multi-disco
 * nem métodos além de 0 (stored) e 8 (deflate): esses casos são REJEITADOS com erro claro,
 * nunca contornados. Nada do conteúdo do pacote é executado.
 */
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { tx } from '../i18n.ts';

export class ZipError extends Error {
  constructor(message: string, public readonly code: string, public readonly entry?: string) {
    super(message);
    this.name = 'ZipError';
  }
}

export interface ZipLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
  /** Razão máxima descompactado/compactado para entradas acima de 1 MiB (proteção contra bombas). */
  maxCompressionRatio: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 256,
  maxEntryBytes: 64 * 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024,
  maxCompressionRatio: 200,
};

export interface ZipEntry {
  name: string;
  /** Bytes originais do nome, para regravar sem alteração. */
  nameBytes: Uint8Array;
  method: number;
  flags: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  dosTime: number;
  dosDate: number;
  isDirectory: boolean;
  /** Bytes compactados exatamente como estão no arquivo (permite cópia sem recompressão). */
  compressedData: Uint8Array;
}

export interface ZipArchive {
  entries: ZipEntry[];
  comment: Uint8Array;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_EOCD_LOCATOR = 0x07064b50;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_DATA_DESCRIPTOR = 0x0008;
const FLAG_UTF8 = 0x0800;
const FLAG_STRONG_ENCRYPTION = 0x0040;

const utf8 = new TextDecoder('utf-8', { fatal: false });
const utf8Strict = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function decodeName(bytes: Uint8Array, flags: number): string {
  if (flags & FLAG_UTF8) {
    try {
      return utf8Strict.decode(bytes);
    } catch {
      throw new ZipError(tx('Nome de entrada marcado como UTF-8 mas inválido.', 'Entry name flagged as UTF-8 but invalid.'), 'zip.name-encoding');
    }
  }
  return utf8.decode(bytes);
}

/**
 * Valida um nome de entrada: relativo, sem travessia, sem drive, sem barra invertida,
 * sem caracteres de controle. Retorna o motivo da rejeição ou null.
 */
export function unsafeEntryNameReason(name: string): string | null {
  if (name.length === 0) return tx('nome vazio', 'empty name');
  if (name.length > 255) return 'nome longo demais';
  if (/[\u0000-\u001f\u007f]/.test(name)) return tx('caracteres de controle no nome', 'control characters in the name');
  if (name.includes('\\')) return tx('barra invertida no nome (caminho Windows)', 'backslash in the name (Windows path)');
  if (name.startsWith('/')) return 'caminho absoluto';
  if (/^[a-zA-Z]:/.test(name)) return tx('letra de unidade no nome', 'drive letter in the name');
  const segments = name.replace(/\/$/, '').split('/');
  for (const seg of segments) {
    if (seg === '' ) return tx('segmento vazio no caminho', 'empty segment in the path');
    if (seg === '.' || seg === '..') return tx('travessia de diretório', 'directory traversal');
    if (/[<>:"|?*]/.test(seg)) return tx('caractere inválido no Windows', 'character not allowed on Windows');
    if (/[. ]$/.test(seg)) return tx('segmento termina com ponto ou espaço', 'segment ends with a dot or space');
  }
  return null;
}

function findEocd(bytes: Uint8Array): number {
  const dv = view(bytes);
  const min = Math.max(0, bytes.length - (0xffff + 22));
  for (let i = bytes.length - 22; i >= min; i--) {
    if (dv.getUint32(i, true) === SIG_EOCD) {
      const commentLen = dv.getUint16(i + 20, true);
      if (i + 22 + commentLen === bytes.length) return i;
    }
  }
  throw new ZipError(tx('Arquivo não é um ZIP válido (fim do diretório central não encontrado).', 'File is not a valid ZIP (end of central directory not found).'), 'zip.no-eocd');
}

/** Lê a estrutura do ZIP e valida nomes, limites e consistência entre cabeçalhos. Não descompacta. */
export function readZip(bytes: Uint8Array, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipArchive {
  if (bytes.length < 22) throw new ZipError(tx('Arquivo pequeno demais para ser um ZIP.', 'File too small to be a ZIP.'), 'zip.too-small');
  const dv = view(bytes);
  const eocd = findEocd(bytes);
  if (eocd >= 20 && dv.getUint32(eocd - 20, true) === SIG_ZIP64_EOCD_LOCATOR) {
    throw new ZipError(tx('ZIP64 não é suportado.', 'ZIP64 is not supported.'), 'zip.zip64');
  }
  const diskNo = dv.getUint16(eocd + 4, true);
  const cdDisk = dv.getUint16(eocd + 6, true);
  const entriesOnDisk = dv.getUint16(eocd + 8, true);
  const totalEntries = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  const commentLen = dv.getUint16(eocd + 20, true);
  if (diskNo !== 0 || cdDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new ZipError(tx('ZIP multi-disco não é suportado.', 'Multi-disk ZIP is not supported.'), 'zip.multidisk');
  }
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipError(tx('ZIP64 não é suportado.', 'ZIP64 is not supported.'), 'zip.zip64');
  }
  if (totalEntries > limits.maxEntries) {
    throw new ZipError(`Pacote tem ${totalEntries} entradas (limite ${limits.maxEntries}).`, 'zip.too-many-entries');
  }
  if (cdOffset + cdSize > eocd) throw new ZipError(tx('Diretório central fora dos limites do arquivo.', 'Central directory out of the file bounds.'), 'zip.bad-cd');

  const entries: ZipEntry[] = [];
  const seen = new Map<string, string>();
  let total = 0;
  let p = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (p + 46 > eocd || dv.getUint32(p, true) !== SIG_CENTRAL) {
      throw new ZipError(tx('Diretório central corrompido.', 'Corrupted central directory.'), 'zip.bad-cd');
    }
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const dosTime = dv.getUint16(p + 12, true);
    const dosDate = dv.getUint16(p + 14, true);
    const crc = dv.getUint32(p + 16, true);
    const compressedSize = dv.getUint32(p + 20, true);
    const uncompressedSize = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const cmtLen = dv.getUint16(p + 32, true);
    const diskStart = dv.getUint16(p + 34, true);
    const localOffset = dv.getUint32(p + 42, true);
    const nameBytes = bytes.slice(p + 46, p + 46 + nameLen);
    const name = decodeName(nameBytes, flags);
    p += 46 + nameLen + extraLen + cmtLen;

    if (flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION)) {
      throw new ZipError(tx(`Entrada criptografada não é suportada: ${name}`, `Encrypted entry is not supported: ${name}`), 'zip.encrypted', name);
    }
    if (method !== 0 && method !== 8) {
      throw new ZipError(tx(`Método de compressão ${method} não suportado em ${name}`, `Compression method ${method} not supported in ${name}`), 'zip.method', name);
    }
    if (diskStart !== 0) throw new ZipError(tx('ZIP multi-disco não é suportado.', 'Multi-disk ZIP is not supported.'), 'zip.multidisk', name);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new ZipError(tx('ZIP64 não é suportado.', 'ZIP64 is not supported.'), 'zip.zip64', name);
    }
    const reason = unsafeEntryNameReason(name);
    if (reason) throw new ZipError(tx(`Nome de entrada inseguro "${name}": ${reason}.`, `Unsafe entry name "${name}": ${reason}.`), 'zip.unsafe-name', name);
    const key = name.toLowerCase();
    if (seen.has(key)) throw new ZipError(tx(`Entrada duplicada no pacote: ${name}`, `Duplicate entry in the package: ${name}`), 'zip.duplicate', name);
    seen.set(key, name);

    if (uncompressedSize > limits.maxEntryBytes) {
      throw new ZipError(`Entrada ${name} grande demais (${uncompressedSize} bytes).`, 'zip.entry-too-large', name);
    }
    total += uncompressedSize;
    if (total > limits.maxTotalBytes) throw new ZipError(tx('Conteúdo total do pacote excede o limite.', 'Total package content exceeds the limit.'), 'zip.total-too-large', name);
    if (uncompressedSize > 1024 * 1024 && uncompressedSize / Math.max(1, compressedSize) > limits.maxCompressionRatio) {
      throw new ZipError(tx(`Razão de compressão suspeita em ${name}.`, `Suspicious compression ratio in ${name}.`), 'zip.ratio', name);
    }

    // Cabeçalho local
    if (localOffset + 30 > cdOffset || dv.getUint32(localOffset, true) !== SIG_LOCAL) {
      throw new ZipError(tx(`Cabeçalho local inválido para ${name}.`, `Invalid local header for ${name}.`), 'zip.bad-local', name);
    }
    const lMethod = dv.getUint16(localOffset + 8, true);
    const lNameLen = dv.getUint16(localOffset + 26, true);
    const lExtraLen = dv.getUint16(localOffset + 28, true);
    const lName = decodeName(bytes.subarray(localOffset + 30, localOffset + 30 + lNameLen), flags);
    if (lName !== name || lMethod !== method) {
      throw new ZipError(tx(`Cabeçalho local diverge do diretório central em ${name}.`, `Local header differs from the central directory in ${name}.`), 'zip.header-mismatch', name);
    }
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > cdOffset) throw new ZipError(tx(`Dados de ${name} fora dos limites.`, `Data of ${name} out of bounds.`), 'zip.bad-local', name);
    if (!(flags & FLAG_DATA_DESCRIPTOR)) {
      const lCrc = dv.getUint32(localOffset + 14, true);
      const lCsize = dv.getUint32(localOffset + 18, true);
      const lUsize = dv.getUint32(localOffset + 22, true);
      if (lCrc !== crc || lCsize !== compressedSize || lUsize !== uncompressedSize) {
        throw new ZipError(tx(`Cabeçalho local diverge do diretório central em ${name}.`, `Local header differs from the central directory in ${name}.`), 'zip.header-mismatch', name);
      }
    }

    entries.push({
      name,
      nameBytes,
      method,
      flags,
      crc32: crc,
      compressedSize,
      uncompressedSize,
      dosTime,
      dosDate,
      isDirectory: name.endsWith('/'),
      compressedData: bytes.slice(dataStart, dataEnd),
    });
  }
  return { entries, comment: bytes.slice(eocd + 22, eocd + 22 + commentLen) };
}

/** Descompacta uma entrada verificando tamanho e CRC-32. */
export function extractEntry(entry: ZipEntry): Uint8Array {
  let data: Uint8Array;
  if (entry.method === 0) {
    data = entry.compressedData;
  } else {
    try {
      data = new Uint8Array(inflateRawSync(entry.compressedData, { maxOutputLength: Math.max(1, entry.uncompressedSize) }));
    } catch (err) {
      throw new ZipError(tx(`Falha ao descompactar ${entry.name}: ${(err as Error).message}`, `Failed to decompress ${entry.name}: ${(err as Error).message}`), 'zip.inflate', entry.name);
    }
  }
  if (data.length !== entry.uncompressedSize) {
    throw new ZipError(tx(`Tamanho descompactado incorreto em ${entry.name}.`, `Wrong decompressed size in ${entry.name}.`), 'zip.size-mismatch', entry.name);
  }
  if ((crc32(data) >>> 0) !== (entry.crc32 >>> 0)) {
    throw new ZipError(tx(`CRC-32 incorreto em ${entry.name} (arquivo corrompido).`, `Wrong CRC-32 in ${entry.name} (corrupted file).`), 'zip.crc', entry.name);
  }
  return data;
}

// ---------------------------------------------------------------- escrita

export type ZipWriteEntry =
  | { kind: 'data'; name: string; data: Uint8Array; /** força armazenar sem compressão */ store?: boolean }
  | { kind: 'preserved'; entry: ZipEntry };

export interface ZipWriteOptions {
  /** Data gravada nas entradas novas. Padrão: agora. */
  mtime?: Date;
}

function toDos(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

interface PreparedEntry {
  nameBytes: Uint8Array;
  flags: number;
  method: number;
  dosTime: number;
  dosDate: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  data: Uint8Array;
}

/** Monta um ZIP com entradas na ordem dada. Entradas preservadas são copiadas sem recompressão. */
export function writeZip(entries: ZipWriteEntry[], options: ZipWriteOptions = {}): Uint8Array {
  const dos = toDos(options.mtime ?? new Date());
  const names = new Set<string>();
  const prepared: PreparedEntry[] = entries.map((e) => {
    const name = e.kind === 'data' ? e.name : e.entry.name;
    const reason = unsafeEntryNameReason(name);
    if (reason) throw new ZipError(tx(`Nome de entrada inseguro "${name}": ${reason}.`, `Unsafe entry name "${name}": ${reason}.`), 'zip.unsafe-name', name);
    if (names.has(name.toLowerCase())) throw new ZipError(`Entrada duplicada: ${name}`, 'zip.duplicate', name);
    names.add(name.toLowerCase());
    if (e.kind === 'preserved') {
      const s = e.entry;
      return {
        nameBytes: s.nameBytes,
        flags: s.flags & FLAG_UTF8,
        method: s.method,
        dosTime: s.dosTime,
        dosDate: s.dosDate,
        crc32: s.crc32 >>> 0,
        compressedSize: s.compressedData.length,
        uncompressedSize: s.uncompressedSize,
        data: s.compressedData,
      };
    }
    const nameBytes = encoder.encode(name);
    const nonAscii = nameBytes.some((b) => b >= 0x80);
    let method = 0;
    let data = e.data;
    if (!e.store && e.data.length > 0) {
      const deflated = new Uint8Array(deflateRawSync(e.data, { level: 9 }));
      if (deflated.length < e.data.length) {
        method = 8;
        data = deflated;
      }
    }
    return {
      nameBytes,
      flags: nonAscii ? FLAG_UTF8 : 0,
      method,
      dosTime: dos.time,
      dosDate: dos.date,
      crc32: crc32(e.data) >>> 0,
      compressedSize: data.length,
      uncompressedSize: e.data.length,
      data,
    };
  });

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const e of prepared) {
    const local = new Uint8Array(30 + e.nameBytes.length);
    const ldv = view(local);
    ldv.setUint32(0, SIG_LOCAL, true);
    ldv.setUint16(4, 20, true);
    ldv.setUint16(6, e.flags, true);
    ldv.setUint16(8, e.method, true);
    ldv.setUint16(10, e.dosTime, true);
    ldv.setUint16(12, e.dosDate, true);
    ldv.setUint32(14, e.crc32, true);
    ldv.setUint32(18, e.compressedSize, true);
    ldv.setUint32(22, e.uncompressedSize, true);
    ldv.setUint16(26, e.nameBytes.length, true);
    ldv.setUint16(28, 0, true);
    local.set(e.nameBytes, 30);

    const central = new Uint8Array(46 + e.nameBytes.length);
    const cdv = view(central);
    cdv.setUint32(0, SIG_CENTRAL, true);
    cdv.setUint16(4, 20, true); // made by: MS-DOS/FAT, spec 2.0
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, e.flags, true);
    cdv.setUint16(10, e.method, true);
    cdv.setUint16(12, e.dosTime, true);
    cdv.setUint16(14, e.dosDate, true);
    cdv.setUint32(16, e.crc32, true);
    cdv.setUint32(20, e.compressedSize, true);
    cdv.setUint32(24, e.uncompressedSize, true);
    cdv.setUint16(28, e.nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    central.set(e.nameBytes, 46);

    localParts.push(local, e.data);
    centralParts.push(central);
    offset += local.length + e.data.length;
  }
  const cdSize = centralParts.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const edv = view(eocd);
  edv.setUint32(0, SIG_EOCD, true);
  edv.setUint16(8, prepared.length, true);
  edv.setUint16(10, prepared.length, true);
  edv.setUint32(12, cdSize, true);
  edv.setUint32(16, offset, true);

  const out = new Uint8Array(offset + cdSize + eocd.length);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}
