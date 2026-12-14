/**
 * Modo "copiar e colar": sem API. O app monta um prompt completo para o usuário colar num chatbot
 * (ChatGPT, Gemini, Claude…) e lê de volta a resposta colada.
 *
 * A resposta colada é dado NÃO confiável: só é lida como JSON (nunca executada), com limite de
 * tamanho, e passa pelos mesmos saneadores/validadores do modo API (sanitizeDossierContent,
 * normalizePlan + validatePlan). Músicas continuam restritas às refs s1…sN da biblioteca.
 */
import { DOSSIER_CONTENT_SCHEMA, sanitizeDossierContent, type ContextDepth, type DossierContent, type DossierSource } from './dossier.ts';
import { CAMPAIGN_PLAN_SCHEMA, PLAN_VENUES, normalizePlan, type CampaignPlan } from './plan.ts';
import { getLocale, tx } from '../i18n.ts';
import { factsBlock, honestyRules, planPrompt, type LibraryFacts, type PlanOptions } from './prompts.ts';

/** Tamanho máximo aceito para uma resposta colada. */
export const CHAT_MAX_PASTE = 500_000;
const MAX_SOURCES = 30;

// ------------------------------------------------------------ modelo de JSON a partir do schema

interface SchemaNode {
  type?: string;
  enum?: readonly string[];
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
}

/**
 * Exemplo de JSON gerado do próprio JSON Schema (o schema continua sendo a única fonte do formato).
 * Strings vazias, enums como "A | B | C", booleanos false e um item de exemplo em cada lista.
 */
export function jsonTemplateOf(schema: unknown): unknown {
  const n = (schema ?? {}) as SchemaNode;
  if (n.enum) return n.enum.join(' | ');
  switch (n.type) {
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(n.properties ?? {})) out[k] = jsonTemplateOf(v);
      return out;
    }
    case 'array':
      return [jsonTemplateOf(n.items)];
    case 'boolean':
      return false;
    case 'number':
    case 'integer':
      return 0;
    default:
      return '';
  }
}

const SOURCE_SCHEMA = { type: 'object', properties: { id: { type: 'string' }, url: { type: 'string' }, title: { type: 'string' } } };

/** Schema do dossiê no modo chatbot: o conteúdo + a lista de fontes que o próprio chatbot informa. */
export const CHAT_DOSSIER_SCHEMA = {
  ...DOSSIER_CONTENT_SCHEMA,
  properties: { ...DOSSIER_CONTENT_SCHEMA.properties, sources: { type: 'array', items: SOURCE_SCHEMA } },
};

const fence = (v: unknown) => '```json\n' + JSON.stringify(v, null, 2).replace(/\[\s*""\s*\]/g, '[""]') + '\n```';

// ------------------------------------------------------------ prompts

const DEPTH_TASK_EN: Record<ContextDepth, string> = {
  fast: 'Use only what you already know about the band. No research needed.',
  smart:
    'Use what you already know. If you have web search access, use it ONLY to confirm what is uncertain (eras, years, which era each library album belongs to). If you do not, mark those parts as uncertain.',
  deep: 'If you have web search access, do a complete research on the band: discography (studio albums and years), eras and how the sound evolved, the visual aesthetic of each era (colors, imagery, outfits, covers), recurring lyrical themes and important events (formation, lineup changes, milestones). If you do not, use your knowledge and mark confidence carefully.',
};

const DEPTH_TASK: Record<ContextDepth, string> = {
  fast: 'Use apenas o que você já sabe sobre a banda. Não é preciso pesquisar.',
  smart:
    'Use o que você já sabe. Se você tiver acesso à pesquisa na web, use-a SOMENTE para confirmar o que estiver incerto (eras, anos, a que era pertence cada álbum da biblioteca). Se não tiver, marque essas partes como incertas.',
  deep: 'Se você tiver acesso à pesquisa na web, faça uma pesquisa completa sobre a banda: discografia (álbuns de estúdio e anos), eras e como a sonoridade evoluiu, estética visual de cada era (cores, imagens, figurinos, capas), temas recorrentes nas letras e acontecimentos importantes (formação, mudanças de integrantes, marcos). Se não tiver, use seu conhecimento e marque a confiança com cuidado.',
};

/** Prompt único (pesquisa + estruturação) para gerar o contexto da banda num chatbot externo. */
export function chatDossierPrompt(facts: LibraryFacts, depth: ContextDepth, language: string, previous: unknown | null): string {
  if (getLocale() === 'en') {
    return `I need your help preparing a band's context for a rhythm game: a career campaign (Rock Band style) where each era of the band becomes a chapter.

${honestyRules()}

WHAT TO DO
${DEPTH_TASK_EN[depth]}

PLAYER'S LIBRARY DATA
${factsBlock(facts)}
${previous ? `\nPREVIOUS CONTEXT (update, correct and complete it, keeping what was already right)\n${JSON.stringify(previous)}\n` : ''}
HOW TO FILL IT IN
- eras: career phases in chronological order, with albums, years, summary, mood, color palette, visual imagery/symbols and themes. Include the eras of the albums present in the library.
- confidence: "confirmed" only when you are sure (or confirmed it in a source); "uncertain" when it is likely; "unknown" when you don't know.
- sources: ONLY pages you actually consulted now (full URL and title), with ids "S1", "S2"… If you did not research, leave the list empty. Never invent URLs.
- sourceIds: ids from the sources list that support that era or milestone (or an empty list).
- discography: known studio albums, with the name of the matching era.
- Use "" when you don't know. Write the texts in ${language}.

RESPONSE FORMAT
Reply ONLY with a JSON code block, with no text before or after and no comments, exactly in this format (repeat list items as many times as needed; in fields with "a | b | c" pick one of the values):
${fence(jsonTemplateOf(CHAT_DOSSIER_SCHEMA))}`;
  }
  return `Preciso da sua ajuda para preparar o contexto de uma banda para um jogo de ritmo: uma campanha de carreira (estilo Rock Band) em que cada era da banda vira um capítulo.

${honestyRules()}

O QUE FAZER
${DEPTH_TASK[depth]}

DADOS DA BIBLIOTECA DO JOGADOR
${factsBlock(facts)}
${previous ? `\nCONTEXTO ANTERIOR (atualize, corrija e complete, mantendo o que já estava certo)\n${JSON.stringify(previous)}\n` : ''}
COMO PREENCHER
- eras: fases da carreira em ordem cronológica, com álbuns, anos, resumo, clima (mood), paleta de cores, imagens/símbolos visuais e temas. Inclua as eras dos álbuns presentes na biblioteca.
- confidence: "confirmed" só quando você tem certeza (ou confirmou numa fonte); "uncertain" quando é provável; "unknown" quando não sabe.
- sources: SOMENTE páginas que você realmente consultou agora (URL completa e título), com ids "S1", "S2"… Se não pesquisou, deixe a lista vazia. Nunca invente URLs.
- sourceIds: ids da lista sources que sustentam aquela era ou marco (ou lista vazia).
- discography: álbuns de estúdio conhecidos, com o nome da era correspondente.
- Use "" quando não souber. Escreva os textos em ${language}.

FORMATO DA RESPOSTA
Responda SOMENTE com um bloco de código JSON, sem texto antes ou depois e sem comentários, exatamente neste formato (repita os itens das listas quantas vezes precisar; nos campos com "a | b | c" escolha um dos valores):
${fence(jsonTemplateOf(CHAT_DOSSIER_SCHEMA))}`;
}

/** Prompt único da campanha (as mesmas regras do modo API) para colar num chatbot externo. */
export function chatPlanPrompt(artist: string, dossier: unknown | null, charts: readonly Record<string, string | number>[], options: PlanOptions): string {
  const p = planPrompt(artist, dossier, charts, options);
  if (getLocale() === 'en') {
    return `${p.system}

${p.user}

RESPONSE FORMAT
Reply ONLY with a JSON code block, with no text before or after and no comments, exactly in this format:
- In "songs", use only the "ref" values from the list above (e.g. "s3"), each exactly once.
- "venueSize" must be one of: ${PLAN_VENUES.join(', ')}.
- "artPrompts" must have exactly 3 items.
${fence(jsonTemplateOf(CAMPAIGN_PLAN_SCHEMA))}`;
  }
  return `${p.system}

${p.user}

FORMATO DA RESPOSTA
Responda SOMENTE com um bloco de código JSON, sem texto antes ou depois e sem comentários, exatamente neste formato:
- Em "songs", use apenas os valores de "ref" da lista acima (ex.: "s3"), cada um exatamente uma vez.
- "venueSize" deve ser um destes: ${PLAN_VENUES.join(', ')}.
- "artPrompts" deve ter exatamente 3 itens.
${fence(jsonTemplateOf(CAMPAIGN_PLAN_SCHEMA))}`;
}

// ------------------------------------------------------------ leitura da resposta colada

export type ChatImportErrorCode = 'empty' | 'too-big' | 'no-json' | 'truncated' | 'invalid';

export class ChatImportError extends Error {
  constructor(
    readonly code: ChatImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ChatImportError';
  }
}

const CHAT_ERROR_TEXT_EN: Record<ChatImportErrorCode, string> = {
  empty: "Paste the chatbot's answer into the field.",
  'too-big': 'The pasted answer is too large (limit of 500 thousand characters).',
  'no-json': "I couldn't find the JSON in the answer. Copy the chatbot's whole answer, including the code block.",
  truncated: 'The answer looks incomplete (the JSON ends in the middle). Ask the chatbot to "continue", or to repeat only the JSON, and paste everything again.',
  invalid: 'The JSON in the answer has a format error. Ask the chatbot: "Repeat the answer only as valid JSON, without comments".',
};

const CHAT_ERROR_TEXT: Record<ChatImportErrorCode, string> = {
  empty: 'Cole a resposta do chatbot no campo.',
  'too-big': 'A resposta colada é grande demais (limite de 500 mil caracteres).',
  'no-json': 'Não encontrei o JSON na resposta. Copie a resposta inteira do chatbot, incluindo o bloco de código.',
  truncated: 'A resposta parece incompleta (o JSON termina no meio). Peça "continue" ao chatbot, ou peça para ele repetir só o JSON, e cole tudo de novo.',
  invalid: 'O JSON da resposta tem erro de formato. Peça ao chatbot: "Repita a resposta apenas como JSON válido, sem comentários".',
};

const fail = (code: ChatImportErrorCode): never => {
  throw new ChatImportError(code, (getLocale() === 'en' ? CHAT_ERROR_TEXT_EN : CHAT_ERROR_TEXT)[code]);
};

/** Recorta o primeiro objeto JSON balanceado a partir de `start` (respeitando strings). null = não fechou. */
function balancedObject(text: string, start: number): string | null {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * Extrai e interpreta o JSON de uma resposta de chatbot colada pelo usuário.
 * Tolera: bloco ```json, texto antes/depois, aspas tipográficas e vírgula sobrando no fim de listas.
 * Não "conserta" conteúdo: isso é papel dos saneadores e validadores.
 */
export function extractJsonFromChat(text: string): unknown {
  const raw = text ?? '';
  if (!raw.trim()) fail('empty');
  if (raw.length > CHAT_MAX_PASTE) fail('too-big');
  // Prefere o conteúdo do bloco de código, se houver; um bloco aberto e não fechado indica corte.
  const fences = [...raw.matchAll(/```[a-zA-Z]*[ \t]*\r?\n([\s\S]*?)```/g)].map((m) => m[1] ?? '').filter((b) => b.includes('{'));
  const openFence = /```[a-zA-Z]*[ \t]*\r?\n(?![\s\S]*```)/.exec(raw);
  const region = fences.length > 0 ? fences.sort((a, b) => b.length - a.length)[0]! : openFence ? raw.slice(openFence.index + openFence[0].length) : raw;
  const start = region.indexOf('{');
  if (start < 0) fail(openFence ? 'truncated' : 'no-json');
  const body = balancedObject(region, start) ?? balancedObject(region.replace(/[“”]/g, '"'), start);
  if (body === null) return fail('truncated');
  const attempts = [body, body.replace(/[“”]/g, '"'), body.replace(/[“”]/g, '"').replace(/,(\s*[}\]])/g, '$1')];
  for (const a of attempts) {
    try {
      return JSON.parse(a);
    } catch {
      /* próxima tentativa */
    }
  }
  return fail('invalid');
}

/**
 * Fontes informadas pelo chatbot: só http(s), sem duplicatas, no máximo 30, ids renumerados S1…Sn.
 * Devolve também o mapa id antigo → id novo, para manter as referências das eras e marcos.
 */
export function sanitizeChatSources(input: unknown): { sources: DossierSource[]; idMap: Map<string, string>; dropped: number } {
  const list = Array.isArray(input) ? input : [];
  const sources: DossierSource[] = [];
  const idMap = new Map<string, string>();
  const byUrl = new Map<string, string>();
  let dropped = 0;
  for (const raw of list) {
    const x = (raw ?? {}) as Record<string, unknown>;
    const url = typeof x['url'] === 'string' ? x['url'].trim() : '';
    let ok = false;
    try {
      const u = new URL(url);
      ok = (u.protocol === 'http:' || u.protocol === 'https:') && url.length <= 2000;
    } catch {
      ok = false;
    }
    const oldId = typeof x['id'] === 'string' ? x['id'].trim() : '';
    if (!ok) {
      dropped++;
      continue;
    }
    const existing = byUrl.get(url);
    if (existing) {
      if (oldId) idMap.set(oldId, existing);
      continue;
    }
    if (sources.length >= MAX_SOURCES) {
      dropped++;
      continue;
    }
    const id = `S${sources.length + 1}`;
    const title = typeof x['title'] === 'string' && x['title'].trim() ? x['title'].trim().slice(0, 200) : url;
    sources.push({ id, url, title });
    byUrl.set(url, id);
    if (oldId) idMap.set(oldId, id);
  }
  return { sources, idMap, dropped };
}

function remapIds(v: unknown, idMap: ReadonlyMap<string, string>): unknown {
  return Array.isArray(v) ? v.map((id) => (typeof id === 'string' ? (idMap.get(id.trim()) ?? id) : id)) : v;
}

/** Resposta colada → conteúdo do dossiê saneado + fontes (não conferidas) + avisos. */
export function parseChatDossier(text: string): { content: DossierContent; sources: DossierSource[]; warnings: string[] } {
  const data = extractJsonFromChat(text);
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return fail('invalid');
  const o = data as Record<string, unknown>;
  const { sources, idMap, dropped } = sanitizeChatSources(o['sources']);
  const withIds = {
    ...o,
    eras: Array.isArray(o['eras']) ? o['eras'].map((e) => ({ ...(e as object), sourceIds: remapIds((e as Record<string, unknown> | null)?.['sourceIds'], idMap) })) : o['eras'],
    milestones: Array.isArray(o['milestones']) ? o['milestones'].map((m) => ({ ...(m as object), sourceIds: remapIds((m as Record<string, unknown> | null)?.['sourceIds'], idMap) })) : o['milestones'],
  };
  const { content, warnings } = sanitizeDossierContent(withIds, new Set(sources.map((s) => s.id)));
  if (dropped > 0) warnings.push(tx(`${dropped} fonte(s) com endereço inválido ou em excesso foram descartadas.`, `${dropped} source(s) with an invalid address or over the limit were discarded.`));
  if (sources.length > 0) warnings.push(tx('Links informados pelo chatbot: o app não conseguiu conferi-los. Abra e confira antes de confiar.', 'Links provided by the chatbot: the app could not check them. Open and check them before trusting them.'));
  if (content.eras.length === 0) warnings.push(tx('Nenhuma era veio na resposta.', 'No era came in the answer.'));
  return { content, sources, warnings };
}

/** Resposta colada → plano normalizado (a validação contra as músicas é feita por validatePlan). */
export function parseChatPlan(text: string): CampaignPlan {
  const data = extractJsonFromChat(text);
  try {
    return normalizePlan(data);
  } catch {
    return fail('invalid');
  }
}
