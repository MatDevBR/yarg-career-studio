/** Adaptador Anthropic (Claude) — @anthropic-ai/sdk 1.20. Contratos em docs/AI-PROVIDERS.md. */
import Anthropic from '@anthropic-ai/sdk';
import { AiError, AI_ERROR_TEXT, dedupeSources, parseJsonOutput, scrubSecret, type FoundSource, type JsonSchemaSpec, type ResearchRequest, type ResearchResult, type StructuredResult, type TextProvider, type TextRequest, type Usage } from './types.ts';

/** Modelos com fallback no servidor em caso de recusa (beta server-side-fallback-2026-07-01). */
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);
const MAX_PAUSE_RESUMES = 4;

type Block = { type: string; [k: string]: unknown };
interface Msg {
  content: Block[];
  stop_reason: string | null;
  usage: { input_tokens: number; output_tokens: number; server_tool_use?: { web_search_requests?: number } | null };
}

export function mapAnthropicError(e: unknown, key: string | null): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new AiError('cancelled', AI_ERROR_TEXT.cancelled);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new AiError('auth', AI_ERROR_TEXT.auth);
  if (e instanceof Anthropic.RateLimitError) return new AiError('rate-limit', AI_ERROR_TEXT['rate-limit']);
  if (e instanceof Anthropic.APIConnectionError) return new AiError('network', AI_ERROR_TEXT.network);
  if (e instanceof Anthropic.APIError) return new AiError('provider', `${AI_ERROR_TEXT.provider} (${e.status ?? '?'}) ${scrubSecret(e.message, key)}`);
  return new AiError('provider', scrubSecret(e instanceof Error ? e.message : String(e), key));
}

function usageOf(m: Msg): Usage {
  return { inputTokens: m.usage.input_tokens, outputTokens: m.usage.output_tokens, webSearches: m.usage.server_tool_use?.web_search_requests ?? 0 };
}

function checkStop(m: Msg): void {
  if (m.stop_reason === 'refusal') throw new AiError('refusal', AI_ERROR_TEXT.refusal);
  if (m.stop_reason === 'max_tokens') throw new AiError('truncated', AI_ERROR_TEXT.truncated);
}

/** Texto e fontes de uma resposta (fontes só de blocos de resultado/citação de busca). */
export function extractAnthropicResearch(messages: readonly Msg[]): { text: string; sources: FoundSource[] } {
  const parts: string[] = [];
  const cited: FoundSource[] = [];
  const results: FoundSource[] = [];
  for (const m of messages) {
    for (const b of m.content) {
      if (b.type === 'text' && typeof b['text'] === 'string') {
        parts.push(b['text']);
        for (const c of (b['citations'] as Block[] | null) ?? []) {
          if (c.type === 'web_search_result_location') cited.push({ url: String(c['url'] ?? ''), title: String(c['title'] ?? '') });
        }
      } else if (b.type === 'web_search_tool_result' && Array.isArray(b['content'])) {
        for (const r of b['content'] as Block[]) if (r.type === 'web_search_result') results.push({ url: String(r['url'] ?? ''), title: String(r['title'] ?? '') });
      }
    }
  }
  return { text: parts.join('').trim(), sources: dedupeSources([...cited, ...results]) };
}

export class AnthropicTextProvider implements TextProvider {
  readonly id = 'anthropic' as const;
  readonly supportsWebSearch = true;
  private readonly client: Anthropic;

  constructor(private readonly apiKey: string) {
    this.client = new Anthropic({ apiKey, maxRetries: 2 });
  }

  async listModels(signal?: AbortSignal): Promise<string[]> {
    try {
      const out: string[] = [];
      for await (const m of this.client.models.list({ limit: 100 }, signal ? { signal } : {})) out.push(m.id);
      return out;
    } catch (e) {
      throw mapAnthropicError(e, this.apiKey);
    }
  }

  /** Streaming + finalMessage (evita timeout); fallback de recusa no servidor quando suportado. */
  private async send(body: Record<string, unknown>, model: string, signal?: AbortSignal): Promise<Msg> {
    const opts = signal ? { signal } : {};
    if (FALLBACK_MODELS.has(model)) {
      const stream = this.client.beta.messages.stream({ ...body, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as never, opts);
      return (await stream.finalMessage()) as unknown as Msg;
    }
    const stream = this.client.messages.stream(body as never, opts);
    return (await stream.finalMessage()) as unknown as Msg;
  }

  async research(req: ResearchRequest, signal?: AbortSignal): Promise<ResearchResult> {
    try {
      const messages: { role: 'user' | 'assistant'; content: unknown }[] = [{ role: 'user', content: req.user }];
      const tools = req.webSearch ? [{ type: 'web_search_20260209', name: 'web_search', max_uses: req.webSearch.maxUses }] : undefined;
      const responses: Msg[] = [];
      for (let i = 0; i <= MAX_PAUSE_RESUMES; i++) {
        const m = await this.send({ model: req.model, max_tokens: req.maxOutputTokens, system: req.system, messages, ...(tools ? { tools } : {}) }, req.model, signal);
        responses.push(m);
        if (m.stop_reason !== 'pause_turn') {
          checkStop(m);
          break;
        }
        // O servidor pausou o loop de busca: reenviar com a resposta, sem nova mensagem do usuário.
        messages.push({ role: 'assistant', content: m.content });
      }
      const { text, sources } = extractAnthropicResearch(responses);
      const usage = responses.reduce<Usage>((u, m) => {
        const x = usageOf(m);
        return { inputTokens: u.inputTokens + x.inputTokens, outputTokens: u.outputTokens + x.outputTokens, webSearches: u.webSearches + x.webSearches };
      }, { inputTokens: 0, outputTokens: 0, webSearches: 0 });
      if (!text) throw new AiError('bad-output', AI_ERROR_TEXT['bad-output']);
      return { text, sources, usage };
    } catch (e) {
      throw mapAnthropicError(e, this.apiKey);
    }
  }

  async structured(req: TextRequest, schema: JsonSchemaSpec, signal?: AbortSignal): Promise<StructuredResult> {
    try {
      const m = await this.send(
        {
          model: req.model,
          max_tokens: req.maxOutputTokens,
          system: req.system,
          messages: [{ role: 'user', content: req.user }],
          output_config: { format: { type: 'json_schema', schema: schema.schema } },
        },
        req.model,
        signal,
      );
      checkStop(m);
      const text = m.content.filter((b) => b.type === 'text').map((b) => String(b['text'] ?? '')).join('');
      return { data: parseJsonOutput(text), usage: usageOf(m) };
    } catch (e) {
      throw mapAnthropicError(e, this.apiKey);
    }
  }
}
