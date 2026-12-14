/** Modo copiar e colar: funciona sem chave e sem chamar nenhum provedor. */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Studio } from '../studio.ts';
import { NoSecretStore } from './secrets.ts';
import type { ProviderFactory } from './providers/index.ts';

const FIX = join(import.meta.dirname, '..', '..', '..', '..', 'fixtures');
const ARTIST = 'Twenty One Pilots';

const noNetwork: ProviderFactory = {
  text: () => {
    throw new Error('provedor de texto não deveria ser usado no modo copiar e colar');
  },
  image: () => {
    throw new Error('provedor de imagem não deveria ser usado no modo copiar e colar');
  },
};

async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'ycs-chat-'));
  const studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, secrets: new NoSecretStore(), aiProviders: noNetwork });
  await studio.importLibrary(join(FIX, 'songs.json'));
  await studio.addReference(join(FIX, 'TOP-final.preset'));
  return { studio, root };
}

const inputOf = (s: Studio) => ({
  artist: ARTIST,
  chartKeys: s.ai.artistCharts(ARTIST).filter((c) => c.selected).map((c) => c.chartKey),
  useDossier: true,
  chapters: 'auto' as const,
  encore: false,
  instructions: '',
});

/** Simula o que um chatbot devolveria: prosa + bloco json, um capítulo por álbum. */
function fakeChatbotPlanAnswer(prompt: string, mutate?: (plan: { tiers: { songs: string[] }[] }) => void): string {
  const byAlbum = new Map<string, string[]>();
  for (const line of prompt.split('\n')) {
    if (!line.startsWith('{"ref":')) continue;
    const c = JSON.parse(line) as { ref: string; album: string | null };
    const k = c.album ?? '—';
    byAlbum.set(k, [...(byAlbum.get(k) ?? []), c.ref]);
  }
  const venues = ['Starter', 'Small', 'Medium', 'Large', 'Epic'];
  const plan = {
    title: `Rock Band: ${ARTIST}`,
    description: 'Uma turnê pelas eras da banda.',
    tiers: [...byAlbum].map(([album, songs], i) => ({
      name: `${album} — capítulo ${i + 1}`,
      description: `A era de ${album}.`,
      unlockText: i === 0 ? '' : 'Uma nova era começa.',
      completionText: 'Rumo à próxima.',
      venueSize: venues[Math.min(i, 4)],
      isBonus: false,
      songs,
      rationale: 'Agrupado por álbum.',
    })),
    artPrompts: [1, 2, 3].map((n) => ({ label: `Proposta ${n}`, prompt: `stage lights ${n}` })),
  };
  mutate?.(plan);
  return `Claro! Montei a campanha:\n\n\`\`\`json\n${JSON.stringify(plan, null, 2)}\n\`\`\`\n\nSe quiser, posso ajustar os textos.`;
}

describe('modo copiar e colar (sem API)', () => {
  it('status sem chave; contexto colado é salvo como "chat" com fontes não conferidas e histórico', async () => {
    const { studio, root } = await setup();
    expect((await studio.ai.status()).ready.text).toBe(false);
    const { text } = await studio.ai.chatDossierPrompt(ARTIST, 'smart');
    expect(text).toContain(`Artista: ${ARTIST}`);
    expect(text).not.toMatch(/charter/i);
    const answer = '```json\n' + JSON.stringify({
      overview: 'Duo de Columbus, Ohio.',
      eras: [{ name: 'Blurryface', years: '2015', albums: ['Blurryface'], summary: 's', mood: '', palette: ['vermelho', 'preto'], imagery: [], themes: [], confidence: 'confirmed', sourceIds: ['S1'] }],
      discography: [],
      aesthetics: '',
      recurringThemes: [],
      milestones: [],
      notes: '',
      sources: [{ id: 'S1', url: 'https://example.org/blurryface', title: 'Blurryface' }, { id: 'S2', url: 'javascript:alert(1)', title: 'x' }],
    }) + '\n```';
    const d = await studio.ai.importChatDossier(ARTIST, 'smart', answer);
    expect(d.meta).toMatchObject({ mode: 'chat', provider: 'chat', sourcesUnverified: true, userEdited: false });
    expect(d.sources).toEqual([{ id: 'S1', url: 'https://example.org/blurryface', title: 'Blurryface' }]);
    expect(d.eras[0]!.sourceIds).toEqual(['S1']);
    // Reimportar guarda a versão anterior.
    await studio.ai.importChatDossier(ARTIST, 'fast', answer);
    expect(readdirSync(join(root, 'ai', 'dossiers', 'history'))).toHaveLength(1);
    // O prompt seguinte leva o contexto anterior para ser atualizado.
    expect((await studio.ai.chatDossierPrompt(ARTIST, 'fast')).text).toContain('CONTEXTO ANTERIOR');
  });

  it('campanha colada → rascunho → projeto com 39 músicas identificadas, pronto para exportar', async () => {
    const { studio } = await setup();
    const input = inputOf(studio);
    const { text } = await studio.ai.chatPlanPrompt(input);
    expect(text).toContain('FORMATO DA RESPOSTA');
    expect(text).not.toMatch(/"charter"/);
    const draft = await studio.ai.draftFromChat(input, fakeChatbotPlanAnswer(text));
    expect(draft.usage).toMatchObject({ provider: 'chat', usd: 0 });
    expect(draft.issues.filter((i) => i.severity === 'error')).toEqual([]);
    const vm = await studio.aiCreateFromDraft(draft.draftId, draft.plan, 3.5);
    expect(vm.summary.origin).toMatchObject({ kind: 'ai', artist: ARTIST, provider: 'chat' });
    expect(vm.tiers.flatMap((t) => t.songs)).toHaveLength(39);
    expect(vm.tiers.flatMap((t) => t.songs).every((s) => s.state === 'resolved')).toBe(true);
    expect(vm.readiness.canExport).toBe(true);
  });

  it('música inventada pelo chatbot vira erro e bloqueia a criação; resposta ruim é recusada', async () => {
    const { studio } = await setup();
    const input = inputOf(studio);
    const { text } = await studio.ai.chatPlanPrompt(input);
    const draft = await studio.ai.draftFromChat(input, fakeChatbotPlanAnswer(text, (p) => p.tiers[0]!.songs.push('s999')));
    expect(draft.issues.some((i) => i.code === 'plan.song-unknown' && i.severity === 'error')).toBe(true);
    await expect(studio.aiCreateFromDraft(draft.draftId, draft.plan, 3.5)).rejects.toThrow();
    await expect(studio.ai.draftFromChat(input, 'Desculpe, não consigo.')).rejects.toThrow(/Não encontrei o JSON/);
    await expect(studio.ai.draftFromChat(input, '```json\n{"title": "Rock Band')).rejects.toThrow(/incompleta/);
  });

  it('prompt de arte final: capa de edição da banda com título, eras do dossiê e restrições fixas', async () => {
    const { studio, root } = await setup();
    const dossier = '```json\n' + JSON.stringify({ overview: '', eras: [{ name: 'Blurryface', years: '2015', albums: ['Blurryface'], summary: '', mood: 'sombrio', palette: ['vermelho', 'preto'], imagery: ['mãos pintadas'], themes: [], confidence: 'confirmed', sourceIds: [] }], discography: [], aesthetics: '', recurringThemes: [], milestones: [], notes: '', sources: [] }) + '\n```';
    await studio.ai.importChatDossier(ARTIST, 'fast', dossier);
    const input = inputOf(studio);
    const draft = await studio.ai.draftFromChat(input, fakeChatbotPlanAnswer((await studio.ai.chatPlanPrompt(input)).text));
    const vm = await studio.aiCreateFromDraft(draft.draftId, draft.plan, 3.5);
    const id = vm.summary.id;
    const p = await studio.ai.finalArtPrompt(id, 'neon stage');
    expect(p).toContain('Concept: neon stage');
    expect(p).toContain(`titled "${vm.campaign.name}"`);
    expect(p).toContain(`official band edition for ${ARTIST}`);
    expect(p).toMatch(/Blurryface \(mood sombrio; colors vermelho, preto; symbols mãos pintadas\)/);
    expect(p).toMatch(/not a faithful likeness/);
    expect(p).toMatch(/16:9/);
    expect(p).toMatch(/no text, no letters, no logos/);
    const withTitle = await studio.ai.finalArtPrompt(id, 'neon stage', { includeTitle: true });
    expect(withTitle).toContain(`render the title "${vm.campaign.name}" exactly once`);
    expect(withTitle).not.toMatch(/no letters/);
    const concepts = await studio.ai.artConcepts(id);
    expect(concepts.map((c) => c.label)).toEqual(['Capa da banda', 'Eras', 'Turnê final']);
    expect(concepts[1]!.prompt).toContain('Blurryface');
    expect(existsSync(join(root, 'secrets.bin'))).toBe(false);
  });
});
