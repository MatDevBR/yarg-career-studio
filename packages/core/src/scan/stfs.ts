// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
import { tx } from '../i18n.ts';
/**
 * Leitura mínima de pacotes CON/LIVE/PIRS (STFS), reproduzindo YARG.Core @ 0ddc666
 * (IO/ConHandler/CONFile.cs, CONFileStream.cs, CONFileListing.cs). Somente leitura e por
 * acesso aleatório: lê cabeçalho, tabela de arquivos e o arquivo pedido — nunca o pacote todo.
 */

/** Leitor de acesso aleatório (fornecido pelo host: arquivo aberto, buffer em memória...). */
export interface RandomAccess {
  size: number;
  read(offset: number, length: number): Uint8Array;
}

export const FIRSTBLOCK_OFFSET = 0xc000;
const BYTES_PER_BLOCK = 0x1000;
const BLOCKS_PER_SECTION = 170;
const NUM_BLOCKS_SQUARED = 170 * 170;
const BYTES_PER_HASH_ENTRY = 0x18;
const NEXT_BLOCK_HASH_OFFSET = 0x15;
const FLAG_CONSECUTIVE = 0x40;
const FLAG_DIRECTORY = 0x80;

export class StfsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StfsError';
  }
}

export interface StfsListing {
  name: string;
  flags: number;
  blockCount: number;
  blockOffset: number;
  pathIndex: number;
  length: number;
}

export interface StfsPackage {
  shift: number;
  listings: StfsListing[];
}

export function isStfsMagic(head: Uint8Array): boolean {
  if (head.length < 4) return false;
  const m = String.fromCharCode(head[0]!, head[1]!, head[2]!, head[3]!);
  return m === 'CON ' || m === 'LIVE' || m === 'PIRS';
}

export function calculateBlockLocation(blockNum: number, shift: number): number {
  let blockAdjust = 0;
  if (blockNum >= BLOCKS_PER_SECTION) {
    blockAdjust += (Math.floor(blockNum / BLOCKS_PER_SECTION) + 1) << shift;
    if (blockNum >= NUM_BLOCKS_SQUARED) blockAdjust += (Math.floor(blockNum / NUM_BLOCKS_SQUARED) + 1) << shift;
  }
  return FIRSTBLOCK_OFFSET + (blockAdjust + blockNum) * BYTES_PER_BLOCK;
}

export function openStfs(io: RandomAccess): StfsPackage {
  if (io.size <= FIRSTBLOCK_OFFSET) throw new StfsError(tx('Arquivo pequeno demais para um pacote CON.', 'File too small for a CON package.'));
  if (!isStfsMagic(io.read(0, 4))) throw new StfsError(tx('Assinatura CON/LIVE/PIRS ausente.', 'Missing CON/LIVE/PIRS signature.'));
  const h = io.read(0x340, 0x44);
  const entryId = ((h[0]! << 24) | (h[1]! << 16) | (h[2]! << 8) | h[3]!) >>> 0;
  const shift = ((entryId + 0xfff) & 0xf000) >> 0xc !== 0xb ? 1 : 0;
  const tableBlocks = h[0x3c]! | (h[0x3d]! << 8);
  const firstBlock = (h[0x3e]! << 16) | (h[0x3f]! << 8) | h[0x40]!;
  if (tableBlocks === 0 || tableBlocks > 64) throw new StfsError(tx('Tabela de arquivos inválida.', 'Invalid file table.'));

  const listings: StfsListing[] = [];
  outer: for (let b = 0; b < tableBlocks; b++) {
    const loc = calculateBlockLocation(firstBlock + b, shift);
    if (loc + BYTES_PER_BLOCK > io.size) throw new StfsError(tx('Tabela de arquivos fora do pacote.', 'File table outside the package.'));
    const block = io.read(loc, BYTES_PER_BLOCK);
    for (let p = 0; p < BYTES_PER_BLOCK; p += 0x40) {
      const e = block.subarray(p, p + 0x40);
      if (e[0] === 0) break outer;
      const nameLen = e[0x28]! & 0x3f;
      const pathIndex = (((e[0x32]! << 8) | e[0x33]!) << 16) >> 16; // int16 com sinal
      const rawName = new TextDecoder('utf-8').decode(e.subarray(0, nameLen));
      const root = pathIndex < 0 ? '' : `${listings[pathIndex]?.name ?? ''}/`;
      listings.push({
        name: root + rawName,
        flags: e[0x28]! & 0xc0,
        blockCount: (e[0x2b]! << 16) | (e[0x2a]! << 8) | e[0x29]!,
        blockOffset: (e[0x31]! << 16) | (e[0x30]! << 8) | e[0x2f]!,
        pathIndex,
        length: ((e[0x34]! << 24) | (e[0x35]! << 16) | (e[0x36]! << 8) | e[0x37]!) >>> 0,
      });
    }
  }
  return { shift, listings };
}

/** Lê um arquivo do pacote pelo caminho exato (sensível a maiúsculas, como o YARG). */
export function readStfsFile(io: RandomAccess, pkg: StfsPackage, path: string, maxBytes = 16 * 1024 * 1024): Uint8Array | null {
  const f = pkg.listings.find((l) => l.name === path && !(l.flags & FLAG_DIRECTORY));
  if (!f) return null;
  if (f.length > maxBytes) throw new StfsError(tx(`${path} grande demais.`, `${path} is too large.`));
  const out = new Uint8Array(f.length);
  let written = 0;
  let block = f.blockOffset;
  if (f.flags & FLAG_CONSECUTIVE) {
    while (written < f.length) {
      const inSection = BLOCKS_PER_SECTION - (block % BLOCKS_PER_SECTION);
      const numBlocks = Math.min(inSection, Math.ceil((f.length - written) / BYTES_PER_BLOCK));
      const bytes = Math.min(numBlocks * BYTES_PER_BLOCK, f.length - written);
      out.set(io.read(calculateBlockLocation(block, pkg.shift), bytes), written);
      written += bytes;
      block += numBlocks;
    }
    return out;
  }
  for (let guard = 0; written < f.length; guard++) {
    if (guard > f.blockCount + 1) throw new StfsError(tx('Cadeia de blocos inválida.', 'Invalid block chain.'));
    const loc = calculateBlockLocation(block, pkg.shift);
    const bytes = Math.min(BYTES_PER_BLOCK, f.length - written);
    out.set(io.read(loc, bytes), written);
    written += bytes;
    if (written >= f.length) break;
    const blockOffset = block % BLOCKS_PER_SECTION;
    const hashLocation = loc - (blockOffset + 1) * BYTES_PER_BLOCK;
    const idx = blockOffset * BYTES_PER_HASH_ENTRY + NEXT_BLOCK_HASH_OFFSET;
    const nb = io.read(hashLocation + idx, 3);
    block = (nb[0]! << 16) | (nb[1]! << 8) | nb[2]!;
  }
  return out;
}

/** Leitor em memória (testes). */
export function memoryReader(bytes: Uint8Array): RandomAccess {
  return { size: bytes.length, read: (o, l) => bytes.subarray(o, Math.min(bytes.length, o + l)) };
}
