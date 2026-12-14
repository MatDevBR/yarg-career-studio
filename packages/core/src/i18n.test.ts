import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, localeFromSystem, setLocale, tx } from './i18n.ts';
import { newCampaign } from './career/ops.ts';
import { packageFromParts } from './preset/package.ts';
import { validatePreset } from './preset/validate.ts';
import { normalizePlan } from './ai/plan.ts';
import { planPrompt } from './ai/prompts.ts';
import { chatDossierPrompt, chatPlanPrompt, extractJsonFromChat } from './ai/chat.ts';
import { defaultArtConcepts, type ArtBrief } from './ai/art.ts';

// Trechos que denunciariam português sobrando num prompt em inglês.
const PT_MARKERS = /\b(Responda|Escreva|Você|não|músicas|capítulo|Regras de honestidade|Artista:)\b/;

const facts = { artist: 'Linkin Park', albums: [{ album: 'Meteora', year: '2003', songs: 2 }], songTitles: ['Numb', 'Faint'] };
const charts = [{ ref: 's1', title: 'Numb', album: 'Meteora' }];
const planOpts = { chapters: 'auto' as const, encore: true, language: 'English', instructions: '' };
const brief: ArtBrief = { title: 'Rock Band: Linkin Park', description: '', focus: { kind: 'artist', artist: 'Linkin Park' }, chapters: [], genres: [], eras: [] };

afterEach(() => setLocale('pt-BR'));

describe('idioma das mensagens', () => {
  it('padrão pt-BR; tx escolhe pelo idioma atual', () => {
    expect(getLocale()).toBe('pt-BR');
    expect(tx('olá', 'hello')).toBe('olá');
    setLocale('en');
    expect(tx('olá', 'hello')).toBe('hello');
    expect(() => setLocale('fr' as never)).toThrow();
  });

  it('idioma do sistema → idioma suportado', () => {
    expect(localeFromSystem('pt-BR')).toBe('pt-BR');
    expect(localeFromSystem('pt')).toBe('pt-BR');
    expect(localeFromSystem('pt-PT')).toBe('pt-BR');
    expect(localeFromSystem('en-US')).toBe('en');
    expect(localeFromSystem('es-ES')).toBe('en');
    expect(localeFromSystem(undefined)).toBe('en');
  });

  it('validação do preset em inglês', () => {
    const pkg = packageFromParts(newCampaign({ name: '' }), new Map());
    setLocale('en');
    const messages = validatePreset(pkg).issues.map((i) => i.message);
    expect(messages).toContain('Name is required (YARG uses it in the installed file name).');
    expect(messages).toContain('Tiers must be a list with at least one chapter.');
    setLocale('pt-BR');
    expect(validatePreset(pkg).issues.map((i) => i.message)).toContain('Tiers deve ser uma lista com pelo menos um capítulo.');
  });

  it('erros de plano e de resposta colada em inglês', () => {
    setLocale('en');
    expect(() => normalizePlan([])).toThrow('Invalid plan: expected an object.');
    expect(() => extractJsonFromChat('')).toThrow("Paste the chatbot's answer into the field.");
  });

  it('prompts inteiros em inglês, sem trechos em português', () => {
    setLocale('en');
    const p = planPrompt('Linkin Park', null, charts, planOpts);
    expect(p.system).toContain('Honesty rules:');
    expect(p.system).toContain('Write all texts (except the art prompts) in English.');
    expect(p.user).toContain('Artist: Linkin Park');
    for (const text of [p.system, p.user, chatPlanPrompt('Linkin Park', null, charts, planOpts), chatDossierPrompt(facts, 'deep', 'English', null)]) {
      expect(text).not.toMatch(PT_MARKERS);
    }
    expect(chatPlanPrompt('Linkin Park', null, charts, planOpts)).toContain('RESPONSE FORMAT');
    // Em pt-BR continua igual ao de antes.
    setLocale('pt-BR');
    expect(planPrompt('Linkin Park', null, charts, { ...planOpts, language: 'português do Brasil' }).system).toContain('Regras de honestidade:');
  });

  it('rótulos das propostas de arte em inglês', () => {
    setLocale('en');
    expect(defaultArtConcepts(brief).map((c) => c.label)).toEqual(['Band cover', 'Eras', 'Final tour']);
    setLocale('pt-BR');
    expect(defaultArtConcepts(brief).map((c) => c.label)).toEqual(['Capa da banda', 'Eras', 'Turnê final']);
  });
});
