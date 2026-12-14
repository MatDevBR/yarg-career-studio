/**
 * Documento de preset de carreira com preservação total ("raw-preserving").
 *
 * A árvore JSON original é a fonte da verdade: campos desconhecidos, ordem de chaves e IDs
 * nunca são descartados. Leitura via acessores tipados; edição via `editDoc`, que clona,
 * aplica o patch e marca o documento como alterado. Sem alterações, a serialização devolve
 * exatamente os bytes originais.
 */
import {
  cloneJson,
  isJsonObject,
  parseJsonBytes,
  serializeJsonBytes,
  type JsonObject,
  type JsonTextFormat,
  type JsonValue,
} from '../json/jsonText.ts';
import { tx } from '../i18n.ts';

export interface CareerPresetDoc {
  readonly raw: JsonObject;
  readonly format: JsonTextFormat;
  /** Bytes exatos de preset.json como lidos (null para documentos criados do zero). */
  readonly originalBytes: Uint8Array | null;
  readonly dirty: boolean;
}

export class PresetFormatError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'PresetFormatError';
  }
}

export const NEW_DOC_FORMAT: JsonTextFormat = { bom: false, eol: '\n', trailingNewline: false, canonical: true };

/** Lê bytes de preset.json. Exige objeto JSON na raiz; demais checagens ficam no validador. */
export function docFromJsonBytes(bytes: Uint8Array): CareerPresetDoc {
  const { value, format } = parseJsonBytes(bytes, { rejectUnsafeIntegers: true });
  if (!isJsonObject(value)) throw new PresetFormatError(tx('preset.json deve conter um objeto JSON na raiz.', 'preset.json must contain a JSON object at the root.'), 'preset.not-object');
  return { raw: value, format, originalBytes: bytes, dirty: false };
}

export function docFromRaw(raw: JsonObject, format: JsonTextFormat = NEW_DOC_FORMAT): CareerPresetDoc {
  return { raw: cloneJson(raw), format, originalBytes: null, dirty: true };
}

export function serializeDoc(doc: CareerPresetDoc): Uint8Array {
  if (!doc.dirty && doc.originalBytes) return doc.originalBytes;
  return serializeJsonBytes(doc.raw, doc.format);
}

/** Aplica um patch sobre um clone. O documento original não é modificado. */
export function editDoc(doc: CareerPresetDoc, mutate: (raw: JsonObject) => void): CareerPresetDoc {
  const raw = cloneJson(doc.raw);
  mutate(raw);
  return { raw, format: doc.format, originalBytes: doc.originalBytes, dirty: true };
}

/** Documento com outro formato de texto (ex.: CRLF do arquivo instalado vs LF do export). */
export function withFormat(doc: CareerPresetDoc, format: Partial<Omit<JsonTextFormat, 'canonical'>>): CareerPresetDoc {
  return { ...doc, format: { ...doc.format, ...format }, dirty: true };
}

// ------------------------------------------------------------- acessores

export function str(obj: JsonObject, key: string): string | null {
  const v = obj[key];
  return typeof v === 'string' ? v : null;
}

export function tiersOf(raw: JsonObject): JsonObject[] {
  const t = raw['Tiers'];
  return Array.isArray(t) ? t.filter(isJsonObject) : [];
}

export function songsOf(tier: JsonObject): JsonObject[] {
  const s = tier['Songs'];
  return Array.isArray(s) ? s.filter(isJsonObject) : [];
}

export interface SongLocation {
  tierIndex: number;
  songIndex: number;
  tier: JsonObject;
  song: JsonObject;
}

export function allSongs(raw: JsonObject): SongLocation[] {
  const out: SongLocation[] = [];
  tiersOf(raw).forEach((tier, tierIndex) =>
    songsOf(tier).forEach((song, songIndex) => out.push({ tierIndex, songIndex, tier, song })),
  );
  return out;
}

export function findTier(raw: JsonObject, tierId: string): { tier: JsonObject; index: number } | null {
  const tiers = tiersOf(raw);
  const index = tiers.findIndex((t) => t['Id'] === tierId);
  return index < 0 ? null : { tier: tiers[index]!, index };
}

export function findSong(raw: JsonObject, songEntryId: string): SongLocation | null {
  return allSongs(raw).find((l) => l.song['Id'] === songEntryId) ?? null;
}

/** Texto curto para exibir uma entrada (Description é só fallback de exibição, nunca chave). */
export function songDisplayName(song: JsonObject): string {
  const tuple = song['SongTuple'];
  if (isJsonObject(tuple) && typeof tuple['Title'] === 'string') return tuple['Title'];
  return str(song, 'Description') ?? str(song, 'ShortName') ?? String(song['Id'] ?? '?');
}

export function asJsonValue<T>(v: T): JsonValue {
  return v as unknown as JsonValue;
}
