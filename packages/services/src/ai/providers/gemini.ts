/** Adaptador Google Gemini — @google/genai 3.9. Contratos em docs/AI-PROVIDERS.md. */
import { ApiError, GoogleGenAI } from '@google/genai';
import {
  AiError,
  AI_ERROR_TEXT,
  dedupeSources,
  parseJsonOutput,
  scrubSecret,
  type FoundSource,
  type GeneratedImage,
  type ImageProvider,
  type ImageRequest,
  type JsonSchemaSpec,
  type ResearchRequest,
  type ResearchResult,
  type StructuredResult,
  type TextProvider,
  type TextRequest,
  type Usage,
} from './types.ts';
import { tx } from '@ycs/core';

interface GResp {
  text?: string | undefined;
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; inlineData?: { data?: string; mimeType?: string } }[] };
    groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[]; webSearchQueries?: string[] };
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

export function mapGeminiError(e: unknown, key: string | null): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof Error && e.name === 'AbortError') return new AiError('cancelled', AI_ERROR_TEXT.cancelled);
  if (e instanceof ApiError) {
    if (e.status === 401 || e.status === 403) return new AiError('auth', AI_ERROR_TEXT.auth);
    if (e.status === 400 && /api key/i.test(e.message)) return new AiError('auth', AI_ERROR_TEXT.auth);
    if (e.status === 429) return new AiError('rate-limit', AI_ERROR_TEXT['rate-limit']);
    return new AiError('provider', `${AI_ERROR_TEXT.provider} (${e.status}) ${scrubSecret(e.message, key)}`);
  }
  if (e instanceof TypeError && /fetch/i.test(e.message)) return new AiError('network', AI_ERROR_TEXT.network);
  return new AiError('provider', scrubSecret(e instanceof Error ? e.message : String(e), key));
}

function check(r: GResp): void {
  if (r.promptFeedback?.blockReason) throw new AiError('refusal', `${AI_ERROR_TEXT.refusal} (${r.promptFeedback.blockReason})`);
  const reason = r.candidates?.[0]?.finishReason;
  if (reason === 'MAX_TOKENS') throw new AiError('truncated', AI_ERROR_TEXT.truncated);
  if (reason === 'SAFETY' || reason === 'PROHIBITED_CONTENT' || reason === 'BLOCKLIST' || reason === 'IMAGE_SAFETY') throw new AiError('refusal', `${AI_ERROR_TEXT.refusal} (${reason})`);
}

function usageOf(r: GResp): Usage {
  const u = r.usageMetadata ?? {};
  return {
    inputTokens: u.promptTokenCount ?? 0,
    outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
    webSearches: r.candidates?.[0]?.groundingMetadata?.webSearchQueries?.length ?? 0,
  };
}

export function extractGeminiSources(r: GResp): FoundSource[] {
  const chunks = r.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  return dedupeSources(chunks.map((c) => ({ url: c.web?.uri ?? '', title: c.web?.title ?? '' })));
}

async function listGeminiModels(ai: GoogleGenAI, key: string, filter: (actions: string[], name: string) => boolean): Promise<string[]> {
  try {
    const out: string[] = [];
    const pager = await ai.models.list();
    for await (const m of pager) {
      const name = (m.name ?? '').replace(/^models\//, '');
      if (name && filter(m.supportedActions ?? [], name)) out.push(name);
    }
    return out.sort();
  } catch (e) {
    throw mapGeminiError(e, key);
  }
}

export class GeminiTextProvider implements TextProvider {
  readonly id = 'gemini' as const;
  readonly supportsWebSearch = true;
  private readonly ai: GoogleGenAI;

  constructor(private readonly apiKey: string) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  listModels(): Promise<string[]> {
    return listGeminiModels(this.ai, this.apiKey, (actions, name) => actions.includes('generateContent') && !/image|tts|embedding/i.test(name));
  }

  async research(req: ResearchRequest, signal?: AbortSignal): Promise<ResearchResult> {
    try {
      const r = (await this.ai.models.generateContent({
        model: req.model,
        contents: req.user,
        config: {
          systemInstruction: req.system,
          maxOutputTokens: req.maxOutputTokens,
          ...(req.webSearch ? { tools: [{ googleSearch: {} }] } : {}),
          ...(signal ? { abortSignal: signal } : {}),
        },
      })) as unknown as GResp;
      check(r);
      const text = (r.text ?? '').trim();
      if (!text) throw new AiError('bad-output', AI_ERROR_TEXT['bad-output']);
      return { text, sources: extractGeminiSources(r), usage: usageOf(r) };
    } catch (e) {
      throw mapGeminiError(e, this.apiKey);
    }
  }

  async structured(req: TextRequest, schema: JsonSchemaSpec, signal?: AbortSignal): Promise<StructuredResult> {
    try {
      const r = (await this.ai.models.generateContent({
        model: req.model,
        contents: req.user,
        config: {
          systemInstruction: req.system,
          maxOutputTokens: req.maxOutputTokens,
          responseMimeType: 'application/json',
          responseJsonSchema: schema.schema,
          ...(signal ? { abortSignal: signal } : {}),
        },
      })) as unknown as GResp;
      check(r);
      return { data: parseJsonOutput(r.text ?? ''), usage: usageOf(r) };
    } catch (e) {
      throw mapGeminiError(e, this.apiKey);
    }
  }
}

export class GeminiImageProvider implements ImageProvider {
  readonly id = 'gemini' as const;
  private readonly ai: GoogleGenAI;

  constructor(private readonly apiKey: string) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  listModels(): Promise<string[]> {
    return listGeminiModels(this.ai, this.apiKey, (actions, name) => actions.includes('generateContent') && /image/i.test(name));
  }

  async generate(req: ImageRequest, signal?: AbortSignal): Promise<GeneratedImage> {
    try {
      const r = (await this.ai.models.generateContent({
        model: req.model,
        contents: req.prompt,
        config: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: req.aspectRatio }, ...(signal ? { abortSignal: signal } : {}) },
      })) as unknown as GResp;
      check(r);
      for (const p of r.candidates?.[0]?.content?.parts ?? []) {
        if (p.inlineData?.data) return { bytes: new Uint8Array(Buffer.from(p.inlineData.data, 'base64')), mime: p.inlineData.mimeType ?? 'image/png' };
      }
      throw new AiError('bad-output', tx('O provedor não devolveu a imagem.', 'The provider did not return the image.'));
    } catch (e) {
      throw mapGeminiError(e, this.apiKey);
    }
  }
}
