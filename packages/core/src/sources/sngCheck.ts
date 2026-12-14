// SPDX-License-Identifier: LGPL-3.0-only
// Reproduz lógica do YARG/YARG.Core (LGPL-3.0). Veja THIRD-PARTY-NOTICES.md.
/**
 * Validação estrutural de um .sng baixado, antes de ele entrar numa pasta de músicas (puro, sem disco).
 *
 * Layout (YARG.Core IO/SngHandler/SngFile.cs; conferido num .sng real do Encore em dez/2026):
 *   "SNGPKG" | uint32 versão | 16 bytes de chave
 *   metadados: int64 tamanho (inclui o contador) | uint64 nº de pares | pares (int32 len + UTF-8) x2
 *   índice:    int64 tamanho (inclui o contador) | uint64 nº de arquivos |
 *              (byte len, nome UTF-8, int64 tamanho, int64 posição)*
 *   uint64 tamanho dos dados | dados
 * O YARG só aceita a música com um arquivo de notas (notes.mid / notes.midi / notes.chart) e ao menos
 * um stem de áudio reconhecido; os nomes no índice são comparados em minúsculas.
 */
import { tx } from '../i18n.ts';
import type { RandomAccess } from '../scan/stfs.ts';
import { isSngMagic, metadataFromSng } from '../scan/sng.ts';
import type { ScannedMetadata } from '../scan/ini.ts';

export const SNG_NOTES_FILES = ['notes.mid', 'notes.midi', 'notes.chart'] as const;
export const SNG_AUDIO_STEMS = ['song', 'guitar', 'bass', 'rhythm', 'keys', 'vocals', 'vocals_1', 'vocals_2', 'drums', 'drums_1', 'drums_2', 'drums_3', 'drums_4', 'crowd'] as const;
export const SNG_AUDIO_EXTS = ['.opus', '.ogg', '.mp3', '.wav', '.aiff'] as const;

export interface SngEntry {
  name: string;
  length: number;
  position: number;
}

export interface SngInspection {
  ok: boolean;
  /** Motivo legível quando `ok` é false. */
  problem: string | null;
  version: number | null;
  metadata: ScannedMetadata | null;
  files: SngEntry[];
  notesFile: string | null;
  audioFiles: string[];
}

const MAX_FILES = 4096;
const MAX_INDEX_BYTES = 4 * 1024 * 1024;

function isAudioStem(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return false;
  const stem = name.slice(0, dot);
  const ext = name.slice(dot);
  return (SNG_AUDIO_STEMS as readonly string[]).includes(stem) && (SNG_AUDIO_EXTS as readonly string[]).includes(ext);
}

export function inspectSng(io: RandomAccess): SngInspection {
  const out: SngInspection = { ok: false, problem: null, version: null, metadata: null, files: [], notesFile: null, audioFiles: [] };
  const fail = (pt: string, en: string): SngInspection => ({ ...out, ok: false, problem: tx(pt, en) });

  if (io.size < 42 || !isSngMagic(io.read(0, 6))) return fail('O arquivo não é um .sng (assinatura SNGPKG ausente).', 'The file is not a .sng (missing SNGPKG signature).');
  const vh = io.read(6, 4);
  out.version = new DataView(vh.buffer, vh.byteOffset, 4).getUint32(0, true);

  out.metadata = metadataFromSng(io);
  if (!out.metadata) return fail('Os metadados do .sng estão ilegíveis ou sem nome da música.', 'The .sng metadata is unreadable or has no song name.');

  const mh = io.read(26, 8);
  const metaLen = Number(new DataView(mh.buffer, mh.byteOffset, 8).getBigInt64(0, true));
  const idxAt = 26 + 8 + metaLen;
  if (idxAt + 16 > io.size) return fail('O .sng termina antes do índice de arquivos.', 'The .sng ends before its file index.');

  const ih = io.read(idxAt, 16);
  const idv = new DataView(ih.buffer, ih.byteOffset, 16);
  const idxLen = Number(idv.getBigInt64(0, true));
  const count = Number(idv.getBigUint64(8, true));
  if (idxLen < 8 || idxLen > MAX_INDEX_BYTES || count > MAX_FILES || idxAt + 8 + idxLen > io.size) return fail('Índice de arquivos do .sng inválido.', 'Invalid .sng file index.');

  const body = io.read(idxAt + 16, idxLen - 8);
  const bdv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const dec = new TextDecoder('utf-8', { fatal: false });
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 1 > body.length) return fail('Índice de arquivos do .sng cortado.', 'Truncated .sng file index.');
    const nl = body[p]!;
    p += 1;
    if (p + nl + 16 > body.length) return fail('Índice de arquivos do .sng cortado.', 'Truncated .sng file index.');
    const name = dec.decode(body.subarray(p, p + nl)).toLowerCase();
    p += nl;
    const length = Number(bdv.getBigInt64(p, true));
    const position = Number(bdv.getBigInt64(p + 8, true));
    p += 16;
    if (!name || name.includes('/') || name.includes('\\') || name === '.' || name === '..') return fail(`Nome de arquivo inválido dentro do .sng: "${name}".`, `Invalid file name inside the .sng: "${name}".`);
    if (length < 0 || position < 0 || position + length > io.size) return fail(`O arquivo "${name}" aponta para fora do .sng (download incompleto?).`, `"${name}" points outside the .sng (incomplete download?).`);
    out.files.push({ name, length, position });
  }

  out.notesFile = SNG_NOTES_FILES.find((n) => out.files.some((f) => f.name === n && f.length > 0)) ?? null;
  out.audioFiles = out.files.filter((f) => f.length > 0 && isAudioStem(f.name)).map((f) => f.name);
  if (!out.notesFile) return fail('O .sng não tem arquivo de notas (notes.mid ou notes.chart).', 'The .sng has no notes file (notes.mid or notes.chart).');
  if (!out.audioFiles.length) return fail('O .sng não tem áudio reconhecido pelo YARG.', 'The .sng has no audio YARG recognizes.');
  return { ...out, ok: true, problem: null };
}
