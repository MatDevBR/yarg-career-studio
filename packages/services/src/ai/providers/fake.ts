/**
 * Provedor falso, determinístico e sem rede. Usado nos testes e no modo de captura de telas
 * (YCS_AI_FAKE=1). Nunca é oferecido ao usuário como provedor real.
 */
import { crc32, deflateSync } from 'node:zlib';
import type { GeneratedImage, ImageProvider, ImageRequest, JsonSchemaSpec, ResearchRequest, ResearchResult, StructuredResult, TextProvider, TextRequest, Usage } from './types.ts';

export interface FakeCall {
  kind: 'research' | 'structured' | 'image' | 'list';
  model: string;
  webSearch?: boolean;
  schema?: string;
  user?: string;
}

const usage = (req: { user: string }): Usage => ({ inputTokens: Math.ceil(req.user.length / 4), outputTokens: 500, webSearches: 0 });

/** Plano plausível a partir das refs presentes no prompt (agrupadas por álbum quando possível). */
export function fakePlanFromPrompt(user: string): unknown {
  const charts = [...user.matchAll(/^\{"ref":"(s\d+)".*$/gm)].map((m) => JSON.parse(m[0]) as { ref: string; title: string; album?: string });
  const groups = new Map<string, string[]>();
  for (const c of charts) groups.set(c.album ?? 'Singles', [...(groups.get(c.album ?? 'Singles') ?? []), c.ref]);
  const venues = ['Starter', 'Small', 'Medium', 'Large', 'Epic'];
  const entries = [...groups.entries()];
  const artist = /Artista: (.+)/.exec(user)?.[1] ?? 'Banda';
  return {
    title: `Rock Band: ${artist}`,
    description: `Uma turnê pelas eras de ${artist}.`,
    tiers: entries.map(([album, refs], i) => ({
      name: `${album} — Capítulo ${i + 1}`,
      description: `A era de ${album} começa aqui.`,
      unlockText: `Chegou a hora de ${album}.`,
      completionText: i < entries.length - 1 ? 'A próxima era espera.' : 'A turnê terminou.',
      venueSize: venues[Math.min(venues.length - 1, Math.floor((i * venues.length) / Math.max(1, entries.length)))],
      isBonus: false,
      songs: refs,
      rationale: `Músicas do álbum ${album}.`,
    })),
    artPrompts: [1, 2, 3].map((n) => ({ label: `Proposta ${n}`, prompt: `abstract stage lights, variation ${n}` })),
  };
}

export function fakeDossier(user: string): unknown {
  const albums = [...user.matchAll(/^- (.+?)(?: \((\d{4})\))?: \d+ chart/gm)].map((m) => ({ title: m[1]!, year: m[2] ?? '' }));
  return {
    overview: 'Contexto de teste gerado sem rede.',
    eras: albums.map((a) => ({ name: a.title, years: a.year, albums: [a.title], summary: `Era ${a.title}.`, mood: 'intenso', palette: ['preto', 'vermelho'], imagery: ['palco'], themes: ['superação'], confidence: 'uncertain', sourceIds: [] })),
    discography: albums.map((a) => ({ title: a.title, year: a.year, era: a.title, confidence: 'uncertain' })),
    aesthetics: 'Luzes de palco.',
    recurringThemes: ['superação'],
    milestones: [],
    notes: '',
  };
}

export class FakeTextProvider implements TextProvider {
  readonly id = 'anthropic' as const;
  readonly calls: FakeCall[] = [];
  constructor(
    readonly supportsWebSearch = true,
    private readonly overrides: { structured?: (req: TextRequest, schema: JsonSchemaSpec) => unknown; delayMs?: number } = {},
  ) {}

  private async wait(signal?: AbortSignal) {
    if (!this.overrides.delayMs) return;
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, this.overrides.delayMs);
      signal?.addEventListener('abort', () => {
        clearTimeout(t);
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      });
    });
  }

  async listModels(): Promise<string[]> {
    this.calls.push({ kind: 'list', model: '' });
    return ['fake-model'];
  }

  async research(req: ResearchRequest, signal?: AbortSignal): Promise<ResearchResult> {
    this.calls.push({ kind: 'research', model: req.model, webSearch: req.webSearch !== null, user: req.user });
    await this.wait(signal);
    const web = req.webSearch !== null && this.supportsWebSearch;
    return {
      text: 'Notas de pesquisa de teste. [nenhuma URL aqui]',
      sources: web ? [{ url: 'https://example.org/banda', title: 'Fonte de teste' }] : [],
      usage: { ...usage(req), webSearches: web ? 1 : 0 },
    };
  }

  async structured(req: TextRequest, schema: JsonSchemaSpec, signal?: AbortSignal): Promise<StructuredResult> {
    this.calls.push({ kind: 'structured', model: req.model, schema: schema.name, user: req.user });
    await this.wait(signal);
    const data = this.overrides.structured?.(req, schema) ?? (schema.name === 'campaign_plan' ? fakePlanFromPrompt(req.user) : fakeDossier(req.user));
    return { data, usage: usage(req) };
  }
}

export class FakeImageProvider implements ImageProvider {
  readonly id = 'openai' as const;
  readonly calls: FakeCall[] = [];
  async listModels(): Promise<string[]> {
    return ['fake-image'];
  }
  async generate(req: ImageRequest): Promise<GeneratedImage> {
    this.calls.push({ kind: 'image', model: req.model, user: req.prompt });
    const seed = [...req.prompt].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    return { bytes: gradientPng(320, 180, seed), mime: 'image/png' };
  }
}

/** PNG RGB mínimo (gradiente) — sem dependências, só para testes/capturas. */
export function gradientPng(w: number, h: number, seed: number): Uint8Array {
  const a = [(seed & 0xff) / 2, ((seed >> 8) & 0xff) / 3, ((seed >> 16) & 0xff) / 2];
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = Math.min(255, a[0]! + (x * 120) / w);
      raw[o + 1] = Math.min(255, a[1]! + (y * 60) / h);
      raw[o + 2] = Math.min(255, a[2]! + 80);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
