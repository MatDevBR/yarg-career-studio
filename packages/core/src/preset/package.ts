/**
 * Pacote `.preset` (ZIP) — leitura e escrita não destrutivas.
 *
 * Contrato (CareerContainer/ export @ 6eeb988a): ZIP com `preset.json` + mídias referenciadas
 * gravadas pelo próprio nome de arquivo na raiz. Import do YARG lê `preset.json`, exige
 * `Type == "Career"` e rejeita Id já instalado. Renomear um JSON para `.preset` NÃO é válido.
 */
import { crc32 } from 'node:zlib';
import { extractEntry, readZip, writeZip, ZipError, type ZipEntry, type ZipLimits, type ZipWriteEntry } from '../zip/zip.ts';
import { docFromJsonBytes, serializeDoc, PresetFormatError, type CareerPresetDoc } from './doc.ts';
import { tx } from '../i18n.ts';

export const PRESET_JSON_ENTRY = 'preset.json';

export interface PresetPackage {
  doc: CareerPresetDoc;
  /** Origem: ZIP `.preset` ou JSON solto (ex.: arquivo instalado em custom/careers). */
  container: 'zip' | 'json';
  /** Entrada original de preset.json (para cópia exata quando o JSON não muda). */
  presetEntry: ZipEntry | null;
  /** Demais entradas, na ordem original (mídias e desconhecidas — sempre preservadas). */
  otherEntries: ZipEntry[];
}

export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Lê um `.preset` (ZIP). Lança ZipError/PresetFormatError/JsonFormatError com mensagens claras. */
export function readPresetZip(bytes: Uint8Array, limits?: ZipLimits): PresetPackage {
  if (!looksLikeZip(bytes)) {
    throw new PresetFormatError(
      tx('O arquivo .preset não é um ZIP. Renomear um JSON para .preset não é um pacote válido.', 'The .preset file is not a ZIP. Renaming a JSON to .preset does not make a valid package.'),
      'preset.not-zip',
    );
  }
  const archive = readZip(bytes, limits);
  const presetEntry = archive.entries.find((e) => e.name === PRESET_JSON_ENTRY) ?? null;
  if (!presetEntry) {
    const nested = archive.entries.find((e) => e.name.toLowerCase().endsWith('/preset.json'));
    throw new PresetFormatError(
      nested
        ? tx(`preset.json está em subpasta (${nested.name}); o YARG espera a entrada na raiz do ZIP.`, `preset.json is inside a subfolder (${nested.name}); YARG expects it at the root of the ZIP.`)
        : tx('O pacote não contém preset.json na raiz.', 'The package has no preset.json at the root.'),
      'preset.missing-json',
    );
  }
  // Extrai e valida CRC de TODAS as entradas, para detectar corrupção antes de qualquer uso.
  for (const e of archive.entries) if (!e.isDirectory) extractEntry(e);
  const doc = docFromJsonBytes(extractEntry(presetEntry));
  return {
    doc,
    container: 'zip',
    presetEntry,
    otherEntries: archive.entries.filter((e) => e !== presetEntry),
  };
}

/** Lê um JSON solto de carreira (sem mídia embutida). */
export function readPresetJson(bytes: Uint8Array): PresetPackage {
  return { doc: docFromJsonBytes(bytes), container: 'json', presetEntry: null, otherEntries: [] };
}

/** Detecta pelo conteúdo e pela extensão. `.preset` precisa ser ZIP. */
export function readPresetFile(bytes: Uint8Array, fileName: string, limits?: ZipLimits): PresetPackage {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.preset') || looksLikeZip(bytes)) return readPresetZip(bytes, limits);
  return readPresetJson(bytes);
}

/** Bytes de uma mídia do pacote (verificando CRC). */
export function readPackageMedia(pkg: PresetPackage, name: string): Uint8Array | null {
  const entry = pkg.otherEntries.find((e) => e.name === name);
  return entry ? extractEntry(entry) : null;
}

export function packageEntryNames(pkg: PresetPackage): string[] {
  return pkg.otherEntries.map((e) => e.name);
}

/**
 * Monta um pacote em memória a partir de um documento e mídias soltas (ex.: projeto salvo em
 * pasta), para validação e exportação. As mídias entram como entradas sem compressão.
 */
export function packageFromParts(doc: CareerPresetDoc, media: ReadonlyMap<string, Uint8Array>): PresetPackage {
  const enc = new TextEncoder();
  const otherEntries: ZipEntry[] = [...media].map(([name, data]) => ({
    name,
    nameBytes: enc.encode(name),
    method: 0,
    flags: 0,
    crc32: crc32(data) >>> 0,
    compressedSize: data.length,
    uncompressedSize: data.length,
    dosTime: 0,
    dosDate: 0x21, // 1980-01-01
    isDirectory: false,
    compressedData: data,
  }));
  return { doc, container: 'zip', presetEntry: null, otherEntries };
}

export interface WritePresetOptions {
  /**
   * Mídias novas ou substituídas (nome → bytes) e remoções (nome → null).
   * Entradas existentes não citadas são preservadas byte a byte.
   */
  media?: ReadonlyMap<string, Uint8Array | null>;
  mtime?: Date;
}

/**
 * Monta o ZIP: preset.json primeiro (como no export do YARG), depois entradas preservadas
 * na ordem original, depois mídias novas. Nada é escrito em disco aqui.
 */
export function writePresetZip(pkg: PresetPackage, options: WritePresetOptions = {}): Uint8Array {
  const media = options.media ?? new Map<string, Uint8Array | null>();
  for (const name of media.keys()) {
    // Nomes são validados pelo gravador (sem travessia). Entradas em subpasta só existem para
    // preservar conteúdo desconhecido de pacotes importados; mídias referenciadas pelo preset
    // precisam estar na raiz (checado pelo validador).
    if (name === PRESET_JSON_ENTRY) throw new ZipError(tx('preset.json não pode ser enviado como mídia.', 'preset.json cannot be added as media.'), 'zip.reserved-name', name);
  }
  const entries: ZipWriteEntry[] = [];
  if (!pkg.doc.dirty && pkg.presetEntry) entries.push({ kind: 'preserved', entry: pkg.presetEntry });
  else entries.push({ kind: 'data', name: PRESET_JSON_ENTRY, data: serializeDoc(pkg.doc) });

  const handled = new Set<string>();
  for (const e of pkg.otherEntries) {
    if (media.has(e.name)) {
      handled.add(e.name);
      const replacement = media.get(e.name);
      if (replacement) entries.push({ kind: 'data', name: e.name, data: replacement });
      continue; // null → removida intencionalmente
    }
    entries.push({ kind: 'preserved', entry: e });
  }
  for (const [name, data] of media) {
    if (!handled.has(name) && data) entries.push({ kind: 'data', name, data });
  }
  return writeZip(entries, options.mtime ? { mtime: options.mtime } : {});
}
