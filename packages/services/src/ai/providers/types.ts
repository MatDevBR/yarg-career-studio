import { tx } from '@ycs/core';
/**
 * Contrato interno dos provedores de IA. Os adaptadores (anthropic/openai/gemini) traduzem para os
 * SDKs oficiais; nada fora desta pasta conhece os SDKs. Contratos verificados em docs/AI-PROVIDERS.md.
 */

export type TextProviderId = 'anthropic' | 'openai' | 'gemini';
export type ImageProviderId = 'openai' | 'gemini';
export type ProviderId = TextProviderId;

export const PROVIDER_LABEL: Record<ProviderId, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  gemini: 'Google (Gemini)',
};

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  webSearches: number;
}

export interface FoundSource {
  url: string;
  title: string;
}

export interface TextRequest {
  model: string;
  system: string;
  user: string;
  maxOutputTokens: number;
}

export interface ResearchRequest extends TextRequest {
  /** null = sem pesquisa web (só conhecimento do modelo). */
  webSearch: { maxUses: number } | null;
}

export interface ResearchResult {
  text: string;
  /** Somente fontes vindas dos metadados de busca do provedor. */
  sources: FoundSource[];
  usage: Usage;
}

export interface JsonSchemaSpec {
  name: string;
  schema: Record<string, unknown>;
}

export interface StructuredResult {
  data: unknown;
  usage: Usage;
}

export interface TextProvider {
  readonly id: TextProviderId;
  readonly supportsWebSearch: boolean;
  listModels(signal?: AbortSignal): Promise<string[]>;
  research(req: ResearchRequest, signal?: AbortSignal): Promise<ResearchResult>;
  structured(req: TextRequest, schema: JsonSchemaSpec, signal?: AbortSignal): Promise<StructuredResult>;
}

export interface GeneratedImage {
  bytes: Uint8Array;
  mime: string;
}

export interface ImageRequest {
  model: string;
  prompt: string;
  /** Tamanho WxH (OpenAI). */
  size: string;
  /** Proporção (Gemini). */
  aspectRatio: '16:9';
}

export interface ImageProvider {
  readonly id: ImageProviderId;
  listModels(signal?: AbortSignal): Promise<string[]>;
  generate(req: ImageRequest, signal?: AbortSignal): Promise<GeneratedImage>;
}

export type AiErrorCode = 'auth' | 'rate-limit' | 'refusal' | 'truncated' | 'bad-output' | 'cancelled' | 'network' | 'unsupported' | 'budget' | 'no-key' | 'provider';

/** Erro amigável. A mensagem NUNCA contém a chave (ver scrub). */
export class AiError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

const AI_ERROR_PAIRS: Record<AiErrorCode, [string, string]> = {
  auth: ['Chave de API recusada pelo provedor. Confira a chave nas Configurações.', 'API key rejected by the provider. Check the key in Settings.'],
  'rate-limit': ['Limite de uso do provedor atingido (ou sem saldo de API). Tente mais tarde ou confira o faturamento na conta do provedor.', "Provider usage limit reached (or no API credit). Try again later or check billing in the provider's account."],
  refusal: ['O provedor recusou o pedido.', 'The provider refused the request.'],
  truncated: ['A resposta foi cortada antes de terminar.', 'The answer was cut off before finishing.'],
  'bad-output': ['A IA respondeu em formato inesperado.', 'The AI answered in an unexpected format.'],
  cancelled: ['Cancelado.', 'Cancelled.'],
  network: ['Sem conexão com o provedor.', 'No connection to the provider.'],
  unsupported: ['Recurso não suportado por este provedor/modelo.', 'Feature not supported by this provider/model.'],
  budget: ['A estimativa passa do limite de custo por execução definido nas Configurações.', 'The estimate exceeds the per-run cost limit set in Settings.'],
  'no-key': ['Nenhuma chave configurada para este provedor.', 'No key configured for this provider.'],
  provider: ['Erro no provedor de IA.', 'AI provider error.'],
};

/** Mensagens por código, no idioma atual (lidas na hora de lançar o erro). */
export const AI_ERROR_TEXT: Readonly<Record<AiErrorCode, string>> = new Proxy({} as Record<AiErrorCode, string>, {
  get: (_t, code) => {
    const pair = AI_ERROR_PAIRS[code as AiErrorCode];
    return pair ? tx(pair[0], pair[1]) : undefined;
  },
});

/** Remove qualquer ocorrência da chave (e de padrões de chave) de um texto. */
export function scrubSecret(text: string, key: string | null): string {
  let out = text;
  if (key && key.length >= 8) out = out.split(key).join('••••');
  return out.replace(/\b(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,})\b/g, '••••');
}

export function parseJsonOutput(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(t);
  } catch {
    throw new AiError('bad-output', AI_ERROR_TEXT['bad-output']);
  }
}

export function dedupeSources(list: FoundSource[]): FoundSource[] {
  const seen = new Set<string>();
  const out: FoundSource[] = [];
  for (const s of list) {
    if (!s.url || !/^https?:\/\//i.test(s.url) || seen.has(s.url)) continue;
    seen.add(s.url);
    out.push({ url: s.url, title: s.title || s.url });
  }
  return out;
}
