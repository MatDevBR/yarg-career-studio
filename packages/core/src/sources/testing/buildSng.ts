// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
/**
 * Só para testes: monta um .sng sintético no layout do YARG.Core (SngFile.cs).
 * O conteúdo é lixo de poucos bytes; nada de música ou chart real.
 */
export interface SngSpec {
  version?: number;
  metadata?: Record<string, string>;
  files?: Record<string, Uint8Array | string>;
}

export function buildSng(spec: SngSpec = {}): Uint8Array {
  const enc = new TextEncoder();
  const meta = Object.entries(spec.metadata ?? { name: 'Test Song', artist: 'Test Artist', charter: 'Tester' });
  const files = Object.entries(spec.files ?? { 'notes.chart': '[Song]\n{\n}\n', 'song.opus': 'OggS-fake-audio' }).map(([n, d]) => [n, typeof d === 'string' ? enc.encode(d) : d] as const);

  const parts: Uint8Array[] = [];
  const u32 = (v: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    return b;
  };
  const i32 = (v: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v, true);
    return b;
  };
  const i64 = (v: number) => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigInt64(0, BigInt(v), true);
    return b;
  };
  const cat = (xs: Uint8Array[]) => {
    const out = new Uint8Array(xs.reduce((s, x) => s + x.length, 0));
    let p = 0;
    for (const x of xs) {
      out.set(x, p);
      p += x.length;
    }
    return out;
  };

  const metaBody = cat(meta.flatMap(([k, v]) => [i32(enc.encode(k).length), enc.encode(k), i32(enc.encode(v).length), enc.encode(v)]));
  const header = cat([enc.encode('SNGPKG'), u32(spec.version ?? 1), new Uint8Array(16)]);
  const metaSection = cat([i64(metaBody.length + 8), i64(meta.length), metaBody]);

  // Tamanho do índice depende só dos nomes; as posições vêm depois dele e do uint64 de dados.
  const entrySize = files.reduce((s, [n]) => s + 1 + enc.encode(n).length + 16, 0);
  const dataStart = header.length + metaSection.length + 16 + entrySize + 8;
  let pos = dataStart;
  const entries: Uint8Array[] = [];
  for (const [n, d] of files) {
    const nb = enc.encode(n);
    entries.push(new Uint8Array([nb.length]), nb, i64(d.length), i64(pos));
    pos += d.length;
  }
  const index = cat([i64(entrySize + 8), i64(files.length), ...entries]);
  const data = cat(files.map(([, d]) => d));
  parts.push(header, metaSection, index, i64(data.length), data);
  return cat(parts);
}

/** RandomAccess sobre bytes em memória. */
export function memIo(bytes: Uint8Array) {
  return { size: bytes.length, read: (o: number, l: number) => bytes.subarray(o, Math.min(bytes.length, o + l)) };
}
