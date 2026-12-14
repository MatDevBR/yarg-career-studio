import { tx } from '../i18n.ts';
/**
 * Texto JSON com preservação de formato.
 *
 * Contrato verificado (docs/DISCOVERY.md): o YARG serializa presets com Newtonsoft.Json
 * `Formatting.Indented` (2 espaços, `"chave": valor`). Para os arquivos reais da fixture,
 * `JSON.stringify(valor, null, 2)` reproduz o texto byte a byte. O arquivo instalado em
 * `custom/careers` usa CRLF, o `preset.json` exportado usa LF: detectamos e mantemos.
 */

export type Eol = '\n' | '\r\n';

export interface JsonTextFormat {
  bom: boolean;
  eol: Eol;
  trailingNewline: boolean;
  /** true quando re-serializar o valor parseado reproduz exatamente o texto original. */
  canonical: boolean;
}

export type JsonValue = null | boolean | number | string | bigint | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export class JsonFormatError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'JsonFormatError';
  }
}

// ignoreBOM: true → o BOM chega como U+FEFF e é detectado/preservado explicitamente.
const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const utf8Encoder = new TextEncoder();

/** Decodifica UTF-8 estrito (rejeita bytes inválidos) e informa se havia BOM. */
export function decodeUtf8(bytes: Uint8Array): { text: string; bom: boolean } {
  let text: string;
  try {
    text = utf8Decoder.decode(bytes);
  } catch {
    throw new JsonFormatError(tx('O arquivo não é UTF-8 válido.', 'The file is not valid UTF-8.'), 'json.encoding');
  }
  if (text.charCodeAt(0) === 0xfeff) return { text: text.slice(1), bom: true };
  return { text, bom: false };
}

export function encodeUtf8(text: string, bom = false): Uint8Array {
  const body = utf8Encoder.encode(text);
  if (!bom) return body;
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf], 0);
  out.set(body, 3);
  return out;
}

type Reviver = (this: unknown, key: string, value: unknown, context?: { source?: string }) => unknown;

export interface ParseOptions {
  /**
   * Chaves cujos inteiros devem virar `bigint` (sem perda acima de 2^53).
   * Requer o "JSON.parse source text access" (Node >= 21 / Chromium >= 114).
   */
  bigintKeys?: ReadonlySet<string>;
  /** Se true, números inteiros fora do intervalo seguro e não listados em bigintKeys geram erro. */
  rejectUnsafeIntegers?: boolean;
}

/** Parse com controle de inteiros grandes. Lança JsonFormatError com mensagem clara. */
export function parseJson(text: string, options: ParseOptions = {}): JsonValue {
  const { bigintKeys, rejectUnsafeIntegers = true } = options;
  let unsafe: string | null = null;
  const reviver: Reviver = function (key, value, context) {
    if (typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)) {
      const source = context?.source;
      if (bigintKeys?.has(key) && source && /^-?\d+$/.test(source)) return BigInt(source);
      if (rejectUnsafeIntegers && unsafe === null) unsafe = `${key}=${source ?? value}`;
    }
    if (typeof value === 'number' && bigintKeys?.has(key) && Number.isInteger(value)) {
      return BigInt(context?.source ?? value);
    }
    return value;
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text, reviver as Parameters<typeof JSON.parse>[1]);
  } catch (err) {
    throw new JsonFormatError(tx(`JSON malformado: ${(err as Error).message}`, `Malformed JSON: ${(err as Error).message}`), 'json.syntax');
  }
  if (unsafe !== null) {
    throw new JsonFormatError(tx(`Número inteiro grande demais para ser preservado sem perda: ${unsafe}`, `Integer too large to be preserved without loss: ${unsafe}`), 'json.unsafe-integer');
  }
  return parsed as JsonValue;
}

/** Serializa no estilo Newtonsoft Indented (2 espaços). `bigint` é escrito como literal inteiro. */
export function stringifyIndented(value: JsonValue): string {
  const hasBigint = containsBigint(value);
  if (!hasBigint) return JSON.stringify(value, null, 2);
  const marker = '\u0000BIGINT:';
  const text = JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? `${marker}${v.toString()}` : v), 2);
  return text.replace(new RegExp(`"${marker}(-?\\d+)"`, 'g'), '$1');
}

function containsBigint(value: JsonValue): boolean {
  if (typeof value === 'bigint') return true;
  if (Array.isArray(value)) return value.some(containsBigint);
  if (value !== null && typeof value === 'object') return Object.values(value).some(containsBigint);
  return false;
}

/** Detecta EOL e newline final de um texto JSON (sem BOM). */
export function detectFormat(text: string, bom: boolean): Omit<JsonTextFormat, 'canonical'> {
  const eol: Eol = text.includes('\r\n') ? '\r\n' : '\n';
  const trailingNewline = text.endsWith('\n');
  return { bom, eol, trailingNewline };
}

export function applyFormat(lfText: string, format: Omit<JsonTextFormat, 'canonical'>): string {
  let out = lfText;
  if (format.trailingNewline && !out.endsWith('\n')) out += '\n';
  if (format.eol === '\r\n') out = out.replace(/\r?\n/g, '\r\n');
  return out;
}

export interface ParsedJsonText<T extends JsonValue = JsonValue> {
  value: T;
  format: JsonTextFormat;
}

/** Lê bytes UTF-8 → valor + formato; `canonical` indica se o round-trip será byte-idêntico. */
export function parseJsonBytes<T extends JsonValue = JsonValue>(bytes: Uint8Array, options: ParseOptions = {}): ParsedJsonText<T> {
  const { text, bom } = decodeUtf8(bytes);
  const value = parseJson(text, options) as T;
  const base = detectFormat(text, bom);
  const canonical = applyFormat(stringifyIndented(value), base) === text;
  return { value, format: { ...base, canonical } };
}

export function serializeJsonBytes(value: JsonValue, format: Omit<JsonTextFormat, 'canonical'>): Uint8Array {
  return encodeUtf8(applyFormat(stringifyIndented(value), format), format.bom);
}

export function isJsonObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Clone profundo que preserva bigint e a ordem das chaves. */
export function cloneJson<T extends JsonValue>(value: T): T {
  return structuredClone(value);
}
