import { describe, expect, it } from 'vitest';
import {
  CHAT_DOSSIER_SCHEMA,
  ChatImportError,
  chatDossierPrompt,
  chatPlanPrompt,
  extractJsonFromChat,
  jsonTemplateOf,
  parseChatDossier,
  parseChatPlan,
  sanitizeChatSources,
} from './chat.ts';
import { CAMPAIGN_PLAN_SCHEMA, PLAN_VENUES } from './plan.ts';
import { libraryFactsOf } from './prompts.ts';

const facts = libraryFactsOf('Linkin Park', [
  { title: 'Papercut', album: 'Hybrid Theory', year: '2000' },
  { title: 'Numb', album: 'Meteora', year: '2003' },
]);
const charts = [
  { ref: 's1', title: 'Papercut', album: 'Hybrid Theory', year: '2000', genre: 'Nu Metal', lengthSec: 185 },
  { ref: 's2', title: 'Numb', album: 'Meteora', year: '2003', genre: 'Nu Metal', lengthSec: 187 },
];
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof ChatImportError ? e.code : 'other';
  }
  return 'ok';
};

describe('modelo de JSON a partir do schema', () => {
  it('gera JSON válido com dica dos enums para o plano e o dossiê', () => {
    const plan = jsonTemplateOf(CAMPAIGN_PLAN_SCHEMA) as { tiers: { venueSize: string; isBonus: boolean; songs: string[] }[] };
    expect(plan.tiers[0]!.venueSize).toBe(PLAN_VENUES.join(' | '));
    expect(plan.tiers[0]!.isBonus).toBe(false);
    expect(plan.tiers[0]!.songs).toEqual(['']);
    const dossier = jsonTemplateOf(CHAT_DOSSIER_SCHEMA) as { eras: { confidence: string }[]; sources: unknown[] };
    expect(dossier.eras[0]!.confidence).toBe('confirmed | uncertain | unknown');
    expect(dossier.sources).toEqual([{ id: '', url: '', title: '' }]);
    expect(() => JSON.parse(JSON.stringify(dossier))).not.toThrow();
  });
});

describe('prompts para copiar', () => {
  it('contexto: inclui fatos da biblioteca, profundidade, regra de fontes e o formato', () => {
    const fast = chatDossierPrompt(facts, 'fast', 'português do Brasil', null);
    expect(fast).toContain('Hybrid Theory (2000)');
    expect(fast).toContain('Não é preciso pesquisar');
    expect(fast).toContain('Nunca invente URLs');
    expect(fast).toContain('```json');
    expect(chatDossierPrompt(facts, 'deep', 'pt', { overview: 'x' })).toContain('CONTEXTO ANTERIOR');
  });

  it('campanha: todas as refs, palcos válidos, formato; sem charter, caminho ou Source', () => {
    const p = chatPlanPrompt('Linkin Park', null, charts, { chapters: 'auto', encore: true, language: 'pt', instructions: '' });
    expect(p).toContain('"ref":"s1"');
    expect(p).toContain('"ref":"s2"');
    expect(p).toContain(PLAN_VENUES.join(', '));
    expect(p).toContain('exatamente 3 itens');
    expect(p).not.toMatch(/charter|\\songs\\|Source/);
  });
});

describe('leitura da resposta colada', () => {
  it('aceita bloco ```json com texto em volta, JSON cru e aspas tipográficas', () => {
    expect(extractJsonFromChat('Claro! Aqui está:\n```json\n{"a": 1, "b": "x}"}\n```\nEspero ter ajudado.')).toEqual({ a: 1, b: 'x}' });
    expect(extractJsonFromChat('{"a": [1, 2]}')).toEqual({ a: [1, 2] });
    expect(extractJsonFromChat('Resposta: {“a”: “b”}')).toEqual({ a: 'b' });
    expect(extractJsonFromChat('```json\n{"a": [1, 2,], }\n```')).toEqual({ a: [1, 2] });
  });

  it('erros com código: vazio, sem JSON, cortado, inválido, grande demais', () => {
    expect(code(() => extractJsonFromChat('   '))).toBe('empty');
    expect(code(() => extractJsonFromChat('Desculpe, não posso ajudar.'))).toBe('no-json');
    expect(code(() => extractJsonFromChat('```json\n{"eras": [{"name": "Hybrid'))).toBe('truncated');
    expect(code(() => extractJsonFromChat('{"a": 1'))).toBe('truncated');
    expect(code(() => extractJsonFromChat('{"a": nope}'))).toBe('invalid');
    expect(code(() => extractJsonFromChat('{"a":"' + 'x'.repeat(600_000) + '"}'))).toBe('too-big');
  });

  it('fontes do chatbot: só http(s), sem duplicatas, ids renumerados e referências mantidas', () => {
    const { sources, idMap, dropped } = sanitizeChatSources([
      { id: 'A', url: 'javascript:alert(1)', title: 'x' },
      { id: 'B', url: 'https://example.org/lp', title: 'LP' },
      { id: 'C', url: 'https://example.org/lp', title: 'dup' },
      { id: 'D', url: 'ftp://x', title: 'x' },
    ]);
    expect(sources).toEqual([{ id: 'S1', url: 'https://example.org/lp', title: 'LP' }]);
    expect(idMap.get('B')).toBe('S1');
    expect(idMap.get('C')).toBe('S1');
    expect(dropped).toBe(2);
  });

  it('dossiê colado: saneado, refs de fontes remapeadas, aviso de links não conferidos', () => {
    const text = '```json\n' + JSON.stringify({
      overview: 'Banda de Agoura Hills.',
      eras: [{ name: 'Hybrid Theory', years: '2000', albums: ['Hybrid Theory'], summary: 's', mood: 'm', palette: [], imagery: [], themes: [], confidence: 'talvez', sourceIds: ['S7', 'S99'] }],
      discography: [],
      aesthetics: '',
      recurringThemes: [],
      milestones: [],
      notes: '',
      sources: [{ id: 'S7', url: 'https://example.org/ht', title: 'HT' }],
    }) + '\n```';
    const r = parseChatDossier(text);
    expect(r.sources).toEqual([{ id: 'S1', url: 'https://example.org/ht', title: 'HT' }]);
    expect(r.content.eras[0]!.sourceIds).toEqual(['S1']);
    expect(r.content.eras[0]!.confidence).toBe('uncertain');
    expect(r.warnings.join(' ')).toMatch(/não conseguiu conferi-los/);
    expect(r.warnings.join(' ')).toMatch(/1 referência/);
  });

  it('plano colado vira plano normalizado; lista no lugar de objeto é recusada', () => {
    const plan = parseChatPlan('```json\n{"title":"Rock Band: LP","description":"","tiers":[{"name":"A","songs":["s1"],"venueSize":"Starter","isBonus":false}],"artPrompts":[]}\n```');
    expect(plan.tiers[0]!.songs).toEqual(['s1']);
    expect(code(() => parseChatPlan('[1,2]'))).toBe('no-json');
  });
});
