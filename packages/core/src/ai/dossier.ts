/**
 * Dossiê de banda: contexto estruturado, salvo localmente e reaproveitado entre campanhas.
 *
 * Regras:
 * - Incerteza é explícita (`confidence`). "unknown" é resposta válida; inventar não é.
 * - Via API, URLs de fontes vêm SOMENTE dos metadados de busca do provedor (nunca do texto do modelo).
 *   O modelo só referencia fontes por id (S1…Sn); ids desconhecidos são descartados.
 * - No modo copiar e colar (chatbot externo) não há metadados: as URLs são as que o chatbot escreveu,
 *   ficam marcadas como não conferidas (meta.sourcesUnverified) e só http(s) é aceito.
 * - As charts importadas são a fonte de verdade sobre quais músicas existem; o dossiê só dá contexto.
 */
import { normalizeForSearch } from '../library/normalize.ts';
import { tx } from '../i18n.ts';

export type Confidence = 'confirmed' | 'uncertain' | 'unknown';
export const CONFIDENCE_VALUES: readonly Confidence[] = ['confirmed', 'uncertain', 'unknown'];

/** Profundidade: Rápido = metadados + conhecimento do modelo; Inteligente = idem + web só nas lacunas; Aprofundado = pesquisa completa. */
export type ContextDepth = 'fast' | 'smart' | 'deep';
export const CONTEXT_DEPTHS: readonly ContextDepth[] = ['fast', 'smart', 'deep'];
/** Origem registrada no dossiê: uma profundidade via API, escrito à mão, ou colado de um chatbot externo. */
export type ContextMode = ContextDepth | 'manual' | 'chat';
export const CONTEXT_MODE_LABEL: Record<ContextMode, string> = {
  get fast() {
    return tx('Rápido', 'Fast');
  },
  get smart() {
    return tx('Inteligente', 'Smart');
  },
  get deep() {
    return tx('Aprofundado', 'Deep');
  },
  manual: 'Manual',
  get chat() {
    return tx('Chatbot (copiar e colar)', 'Chatbot (copy and paste)');
  },
};

export interface DossierSource {
  id: string;
  url: string;
  title: string;
}

export interface DossierEra {
  name: string;
  years: string;
  albums: string[];
  summary: string;
  mood: string;
  palette: string[];
  imagery: string[];
  themes: string[];
  confidence: Confidence;
  sourceIds: string[];
}

export interface DossierAlbum {
  title: string;
  year: string;
  era: string;
  confidence: Confidence;
}

export interface DossierMilestone {
  year: string;
  text: string;
  confidence: Confidence;
  sourceIds: string[];
}

/** Conteúdo produzido pela IA (ou escrito pelo usuário). */
export interface DossierContent {
  overview: string;
  eras: DossierEra[];
  discography: DossierAlbum[];
  aesthetics: string;
  recurringThemes: string[];
  milestones: DossierMilestone[];
  notes: string;
}

export interface DossierMeta {
  mode: ContextMode;
  provider: string | null;
  model: string | null;
  webSearchUsed: boolean;
  webSearches: number;
  promptVersion: string | null;
  createdAt: string;
  updatedAt: string;
  userEdited: boolean;
  warnings: string[];
  /** Fontes escritas pelo chatbot externo (modo copiar e colar): o app não conseguiu conferi-las. */
  sourcesUnverified?: boolean;
}

export interface BandDossier extends DossierContent {
  formatVersion: 1;
  artist: string;
  artistKey: string;
  sources: DossierSource[];
  meta: DossierMeta;
}

/** Chave estável do artista para arquivo e reuso ("Linkin Park" → "linkin-park"). */
export function artistKeyOf(artist: string): string {
  const k = normalizeForSearch(artist).replace(/\s+/g, '-').slice(0, 60);
  return k || 'artista';
}

export function emptyDossierContent(): DossierContent {
  return { overview: '', eras: [], discography: [], aesthetics: '', recurringThemes: [], milestones: [], notes: '' };
}

// ------------------------------------------------------------ JSON Schema (subconjunto comum)

const str = { type: 'string' } as const;
const strArr = { type: 'array', items: str } as const;
const conf = { type: 'string', enum: [...CONFIDENCE_VALUES] } as const;
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** Schema da etapa de estruturação. Sem minItems/maxLength: limites são do validador. */
export const DOSSIER_CONTENT_SCHEMA = obj({
  overview: str,
  eras: {
    type: 'array',
    items: obj({
      name: str,
      years: str,
      albums: strArr,
      summary: str,
      mood: str,
      palette: strArr,
      imagery: strArr,
      themes: strArr,
      confidence: conf,
      sourceIds: strArr,
    }),
  },
  discography: { type: 'array', items: obj({ title: str, year: str, era: str, confidence: conf }) },
  aesthetics: str,
  recurringThemes: strArr,
  milestones: { type: 'array', items: obj({ year: str, text: str, confidence: conf, sourceIds: strArr }) },
  notes: str,
});

// ------------------------------------------------------------ saneamento

const LIMITS = { text: 1200, short: 160, list: 24, eras: 20, albums: 60, milestones: 40 };

function s(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function list(v: unknown, maxItems = LIMITS.list, maxLen = LIMITS.short): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => s(x, maxLen)).filter(Boolean).slice(0, maxItems);
}
function confidence(v: unknown): Confidence {
  return CONFIDENCE_VALUES.includes(v as Confidence) ? (v as Confidence) : 'uncertain';
}

export interface SanitizeResult {
  content: DossierContent;
  warnings: string[];
}

/**
 * Normaliza o conteúdo vindo da IA ou do usuário: corta tamanhos, força enums e remove
 * referências a fontes inexistentes. Nunca lança por conteúdo; lança só se não for objeto.
 */
export function sanitizeDossierContent(input: unknown, knownSourceIds: ReadonlySet<string>): SanitizeResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error(tx('Contexto inválido: esperado um objeto.', 'Invalid context: expected an object.'));
  const o = input as Record<string, unknown>;
  const warnings: string[] = [];
  let dropped = 0;
  const refs = (v: unknown) => {
    const all = list(v, 20, 10);
    const ok = all.filter((id) => knownSourceIds.has(id));
    dropped += all.length - ok.length;
    return ok;
  };
  const eras = (Array.isArray(o['eras']) ? o['eras'] : []).slice(0, LIMITS.eras).map((e) => {
    const x = (e ?? {}) as Record<string, unknown>;
    return {
      name: s(x['name'], LIMITS.short),
      years: s(x['years'], 40),
      albums: list(x['albums']),
      summary: s(x['summary'], LIMITS.text),
      mood: s(x['mood'], LIMITS.short * 2),
      palette: list(x['palette'], 10, 40),
      imagery: list(x['imagery'], 12),
      themes: list(x['themes'], 12),
      confidence: confidence(x['confidence']),
      sourceIds: refs(x['sourceIds']),
    } satisfies DossierEra;
  }).filter((e) => e.name);
  const discography = (Array.isArray(o['discography']) ? o['discography'] : []).slice(0, LIMITS.albums).map((a) => {
    const x = (a ?? {}) as Record<string, unknown>;
    return { title: s(x['title'], LIMITS.short), year: s(x['year'], 20), era: s(x['era'], LIMITS.short), confidence: confidence(x['confidence']) } satisfies DossierAlbum;
  }).filter((a) => a.title);
  const milestones = (Array.isArray(o['milestones']) ? o['milestones'] : []).slice(0, LIMITS.milestones).map((m) => {
    const x = (m ?? {}) as Record<string, unknown>;
    return { year: s(x['year'], 20), text: s(x['text'], 400), confidence: confidence(x['confidence']), sourceIds: refs(x['sourceIds']) } satisfies DossierMilestone;
  }).filter((m) => m.text);
  if (dropped > 0) warnings.push(tx(`${dropped} referência(s) a fontes inexistentes foram descartadas.`, `${dropped} reference(s) to nonexistent sources were discarded.`));
  return {
    content: {
      overview: s(o['overview'], LIMITS.text * 2),
      eras,
      discography,
      aesthetics: s(o['aesthetics'], LIMITS.text),
      recurringThemes: list(o['recurringThemes']),
      milestones,
      notes: s(o['notes'], LIMITS.text * 2),
    },
    warnings,
  };
}

/** Álbuns presentes na biblioteca do usuário que o dossiê não associa a nenhuma era. */
export function albumsWithoutEra(content: DossierContent, libraryAlbums: readonly string[]): string[] {
  const covered = new Set<string>();
  for (const e of content.eras) for (const a of e.albums) covered.add(normalizeForSearch(a));
  for (const a of content.discography) if (a.era) covered.add(normalizeForSearch(a.title));
  const out: string[] = [];
  for (const a of libraryAlbums) {
    const k = normalizeForSearch(a);
    if (k && !covered.has(k) && !out.includes(a)) out.push(a);
  }
  return out;
}

/** Lacunas que justificam pesquisa no modo Inteligente. */
export function dossierGaps(content: DossierContent, libraryAlbums: readonly string[]): string[] {
  const gaps: string[] = [];
  if (content.eras.length === 0) gaps.push('Nenhuma era identificada.');
  for (const e of content.eras) if (e.confidence !== 'confirmed') gaps.push(tx(`Era "${e.name}" com confiança ${e.confidence}.`, `Era "${e.name}" with confidence ${e.confidence}.`));
  for (const a of albumsWithoutEra(content, libraryAlbums)) gaps.push(tx(`Álbum da biblioteca sem era: "${a}".`, `Library album without an era: "${a}".`));
  for (const a of content.discography) if (a.confidence === 'unknown') gaps.push(tx(`Álbum "${a.title}" sem dados confiáveis.`, `Album "${a.title}" without reliable data.`));
  return gaps;
}

/** Contexto compacto para os prompts de plano (sem metadados internos). */
export function dossierForPrompt(d: BandDossier): unknown {
  return {
    artist: d.artist,
    overview: d.overview,
    eras: d.eras.map((e) => ({ name: e.name, years: e.years, albums: e.albums, summary: e.summary, mood: e.mood, palette: e.palette, imagery: e.imagery, themes: e.themes, confidence: e.confidence })),
    discography: d.discography,
    aesthetics: d.aesthetics,
    recurringThemes: d.recurringThemes,
    milestones: d.milestones.map((m) => ({ year: m.year, text: m.text, confidence: m.confidence })),
    notes: d.notes,
  };
}
