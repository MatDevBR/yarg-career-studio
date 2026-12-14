/** Adaptador OpenAI — openai 7.73 (Responses API + Images). Contratos em docs/AI-PROVIDERS.md. */
import OpenAI from 'openai';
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

type Item = { type: string; [k: string]: unknown };
interface Resp {
  status?: string | null;
  incomplete_details?: { reason?: string } | null;
  output: Item[];
  output_text: string;
  usage?: { input_tokens: number; output_tokens: number } | null;
}

export function mapOpenAIError(e: unknown, key: string | null): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof OpenAI.APIUserAbortError) return new AiError('cancelled', AI_ERROR_TEXT.cancelled);
  if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) return new AiError('auth', AI_ERROR_TEXT.auth);
  if (e instanceof OpenAI.RateLimitError) return new AiError('rate-limit', AI_ERROR_TEXT['rate-limit']);
  if (e instanceof OpenAI.APIConnectionError) return new AiError('network', AI_ERROR_TEXT.network);
  if (e instanceof OpenAI.APIError) return new AiError('provider', `${AI_ERROR_TEXT.provider} (${e.status ?? '?'}) ${scrubSecret(e.message, key)}`);
  return new AiError('provider', scrubSecret(e instanceof Error ? e.message : String(e), key));
}

function check(r: Resp): void {
  if (r.status === 'incomplete') {
    const reason = r.incomplete_details?.reason;
    throw new AiError(reason === 'content_filter' ? 'refusal' : 'truncated', reason === 'content_filter' ? AI_ERROR_TEXT.refusal : AI_ERROR_TEXT.truncated);
  }
  for (const it of r.output) {
    if (it.type !== 'message') continue;
    for (const c of (it['content'] as Item[]) ?? []) if (c.type === 'refusal') throw new AiError('refusal', `${AI_ERROR_TEXT.refusal} ${String(c['refusal'] ?? '')}`.trim());
  }
}

function usageOf(r: Resp): Usage {
  return {
    inputTokens: r.usage?.input_tokens ?? 0,
    outputTokens: r.usage?.output_tokens ?? 0,
    webSearches: r.output.filter((i) => i.type === 'web_search_call').length,
  };
}

/** Fontes só das anotações url_citation (metadados da busca). */
export function extractOpenAISources(r: Pick<Resp, 'output'>): FoundSource[] {
  const out: FoundSource[] = [];
  for (const it of r.output) {
    if (it.type !== 'message') continue;
    for (const c of (it['content'] as Item[]) ?? []) {
      for (const a of (c['annotations'] as Item[]) ?? []) {
        if (a.type === 'url_citation') out.push({ url: String(a['url'] ?? ''), title: String(a['title'] ?? '') });
      }
    }
  }
  return dedupeSources(out);
}

export class OpenAITextProvider implements TextProvider {
  readonly id = 'openai' as const;
  readonly supportsWebSearch = true;
  private readonly client: OpenAI;

  constructor(private readonly apiKey: string) {
    this.client = new OpenAI({ apiKey, maxRetries: 2 });
  }

  async listModels(signal?: AbortSignal): Promise<string[]> {
    return listOpenAIModels(this.client, this.apiKey, signal);
  }

  async research(req: ResearchRequest, signal?: AbortSignal): Promise<ResearchResult> {
    try {
      const r = (await this.client.responses.create(
        {
          model: req.model,
          instructions: req.system,
          input: req.user,
          max_output_tokens: req.maxOutputTokens,
          ...(req.webSearch ? { tools: [{ type: 'web_search' }] } : {}),
        } as never,
        signal ? { signal } : {},
      )) as unknown as Resp;
      check(r);
      if (!r.output_text) throw new AiError('bad-output', AI_ERROR_TEXT['bad-output']);
      const usage = usageOf(r);
      return { text: r.output_text.trim(), sources: extractOpenAISources(r), usage };
    } catch (e) {
      throw mapOpenAIError(e, this.apiKey);
    }
  }

  async structured(req: TextRequest, schema: JsonSchemaSpec, signal?: AbortSignal): Promise<StructuredResult> {
    try {
      const r = (await this.client.responses.create(
        {
          model: req.model,
          instructions: req.system,
          input: req.user,
          max_output_tokens: req.maxOutputTokens,
          text: { format: { type: 'json_schema', name: schema.name, schema: schema.schema, strict: true } },
        } as never,
        signal ? { signal } : {},
      )) as unknown as Resp;
      check(r);
      return { data: parseJsonOutput(r.output_text), usage: usageOf(r) };
    } catch (e) {
      throw mapOpenAIError(e, this.apiKey);
    }
  }
}

async function listOpenAIModels(client: OpenAI, key: string, signal?: AbortSignal): Promise<string[]> {
  try {
    const out: string[] = [];
    for await (const m of client.models.list(signal ? { signal } : {})) out.push(m.id);
    return out.sort();
  } catch (e) {
    throw mapOpenAIError(e, key);
  }
}

export class OpenAIImageProvider implements ImageProvider {
  readonly id = 'openai' as const;
  private readonly client: OpenAI;

  constructor(private readonly apiKey: string) {
    this.client = new OpenAI({ apiKey, maxRetries: 1 });
  }

  async listModels(signal?: AbortSignal): Promise<string[]> {
    return (await listOpenAIModels(this.client, this.apiKey, signal)).filter((m) => /image|dall-e/i.test(m));
  }

  async generate(req: ImageRequest, signal?: AbortSignal): Promise<GeneratedImage> {
    try {
      const r = await this.client.images.generate({ model: req.model, prompt: req.prompt, size: req.size, n: 1, output_format: 'png' } as never, signal ? { signal } : {});
      const b64 = (r as { data?: { b64_json?: string | null }[] }).data?.[0]?.b64_json;
      if (!b64) throw new AiError('bad-output', tx('O provedor não devolveu a imagem.', 'The provider did not return the image.'));
      return { bytes: new Uint8Array(Buffer.from(b64, 'base64')), mime: 'image/png' };
    } catch (e) {
      throw mapOpenAIError(e, this.apiKey);
    }
  }
}
