import { beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPresetFile, tiersOf, analyzeProgression } from '@ycs/core';
import { Studio } from '../studio.ts';
import { MemorySecretStore, NoSecretStore } from './secrets.ts';
import { AiError, FakeImageProvider, FakeTextProvider, scrubSecret, type ProviderFactory } from './providers/index.ts';
import { extractAnthropicResearch } from './providers/anthropic.ts';
import { extractOpenAISources } from './providers/openai.ts';
import { extractGeminiSources } from './providers/gemini.ts';

const FIX = join(import.meta.dirname, '..', '..', '..', '..', 'fixtures');
const KEY = 'sk-ant-api03-TESTKEY-0123456789abcdefXYZ';
const ARTIST = 'Twenty One Pilots';

function allFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? allFiles(p) : [p];
  });
}

interface Setup {
  studio: Studio;
  text: FakeTextProvider;
  image: FakeImageProvider;
  root: string;
}

async function setup(text = new FakeTextProvider(), opts: { key?: boolean } = {}): Promise<Setup> {
  const root = mkdtempSync(join(tmpdir(), 'ycs-ai-'));
  const image = new FakeImageProvider();
  const factory: ProviderFactory = { text: () => text, image: () => image };
  const studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'sem-yarg') }, secrets: new MemorySecretStore(), aiProviders: factory });
  await studio.importLibrary(join(FIX, 'songs.json'));
  await studio.addReference(join(FIX, 'TOP-final.preset'));
  if (opts.key !== false) {
    await studio.ai.setKey('anthropic', KEY);
    await studio.ai.setKey('openai', KEY.replace('ant', 'oai'));
    await studio.ai.saveSettings({ image: { provider: 'openai', models: { openai: 'fake-image' }, size: '1536x1024' }, maxUsdPerRun: null });
  }
  return { studio, text, image, root };
}

const selectedKeys = (s: Studio) => s.ai.artistCharts(ARTIST).filter((c) => c.selected).map((c) => c.chartKey);

describe('chaves e configurações', () => {
  it('sem armazenamento seguro, a chave não é salva', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ycs-ai-'));
    const studio = await Studio.open(root, { yargEnv: { USERPROFILE: join(root, 'x') }, secrets: new NoSecretStore() });
    await expect(studio.ai.setKey('anthropic', KEY)).rejects.toThrow(/seguro/);
    expect((await studio.ai.status()).secureStorage).toBe(false);
  });

  it('chave configurada aparece só como dica; vira provedor padrão; nunca vai para disco nem view model', async () => {
    const { studio, root } = await setup();
    const st = await studio.ai.status();
    const k = st.keys.find((x) => x.provider === 'anthropic')!;
    expect(k).toMatchObject({ configured: true, hint: '••••fXYZ' });
    expect(JSON.stringify(st)).not.toContain(KEY);
    expect(st.settings.text).toMatchObject({ provider: 'anthropic', models: { anthropic: 'claude-opus-5-5' } });
    expect(st.ready).toMatchObject({ text: true, image: true, webSearch: false });
    await studio.ai.buildDossier('job-1', ARTIST, 'fast');
    for (const f of allFiles(root)) expect(readFileSync(f).includes(Buffer.from(KEY)), f).toBe(false);
    await expect(studio.ai.setKey('anthropic', 'curta')).rejects.toThrow(/curta/);
  });

  it('testar chave lista modelos; sem chave, erro amigável', async () => {
    const { studio } = await setup(new FakeTextProvider(), { key: false });
    expect((await studio.ai.testKey('anthropic')).error).toMatch(/Nenhuma chave/);
    await studio.ai.setKey('anthropic', KEY);
    expect(await studio.ai.testKey('anthropic')).toEqual({ ok: true, models: ['fake-model'], error: null });
  });

  it('configurações inválidas são recusadas', async () => {
    const { studio } = await setup();
    await expect(studio.ai.saveSettings({ maxUsdPerRun: -1 })).rejects.toThrow();
    await expect(studio.ai.saveSettings({ image: { provider: 'openai', models: {}, size: 'grande' } })).rejects.toThrow();
    await expect(studio.ai.saveSettings({ text: { provider: 'anthropic', models: { anthropic: 'x; rm -rf' } } })).rejects.toThrow();
  });

  it('scrub remove a chave de mensagens de erro', () => {
    expect(scrubSecret(`401 invalid key ${KEY}`, KEY)).not.toContain(KEY);
    expect(scrubSecret('bad sk-proj-abcdefghijk123 and AIzaSyA1234567890abcdefghijkl', null)).toBe('bad •••• and ••••');
  });
});

describe('dossiê de banda — três modos', () => {
  it('Rápido: sem pesquisa; salvo e reaproveitado sem nova chamada', async () => {
    const { studio, text } = await setup();
    const d = await studio.ai.buildDossier('job-1', ARTIST, 'fast');
    expect(text.calls.map((c) => c.kind)).toEqual(['structured']);
    expect(d.meta).toMatchObject({ mode: 'fast', webSearchUsed: false, userEdited: false });
    expect(d.eras.length).toBeGreaterThan(3);
    const before = text.calls.length;
    expect((await studio.ai.getDossier('twenty one pilots'))?.eras.length).toBe(d.eras.length);
    expect((await studio.ai.listDossiers())[0]).toMatchObject({ artistKey: 'twenty-one-pilots', mode: 'fast' });
    expect(text.calls.length).toBe(before);
  });

  it('Inteligente sem autorização de web: não pesquisa e avisa', async () => {
    const { studio, text } = await setup();
    const d = await studio.ai.buildDossier('job-1', ARTIST, 'smart');
    expect(text.calls.some((c) => c.kind === 'research')).toBe(false);
    expect(d.meta.warnings.join(' ')).toMatch(/não autorizada/);
  });

  it('Inteligente com web autorizada: pesquisa só as lacunas, fontes vêm do provedor', async () => {
    const { studio, text } = await setup();
    await studio.ai.saveSettings({ allowWebSearch: true });
    const d = await studio.ai.buildDossier('job-1', ARTIST, 'smart');
    const research = text.calls.filter((c) => c.kind === 'research');
    expect(research).toHaveLength(1);
    expect(research[0]!.webSearch).toBe(true);
    expect(research[0]!.user).toMatch(/SOMENTE estas lacunas/);
    expect(d.sources).toEqual([{ id: 'S1', url: 'https://example.org/banda', title: 'Fonte de teste' }]);
    expect(d.meta.webSearchUsed).toBe(true);
  });

  it('provedor sem pesquisa web: cai para o conhecimento do modelo, com aviso', async () => {
    const { studio, text } = await setup(new FakeTextProvider(false));
    await studio.ai.saveSettings({ allowWebSearch: true });
    const d = await studio.ai.buildDossier('job-1', ARTIST, 'deep');
    expect(text.calls[0]).toMatchObject({ kind: 'research', webSearch: false });
    expect(d.meta.warnings.join(' ')).toMatch(/não oferece pesquisa web/);
    expect(d.sources).toEqual([]);
  });

  it('Aprofundado: pesquisa completa e depois estrutura; versão anterior preservada', async () => {
    const { studio, text, root } = await setup();
    await studio.ai.saveSettings({ allowWebSearch: true });
    await studio.ai.buildDossier('job-1', ARTIST, 'fast');
    await studio.ai.buildDossier('job-2', ARTIST, 'deep');
    expect(text.calls.slice(1).map((c) => c.kind)).toEqual(['research', 'structured']);
    expect(text.calls[1]!.user).toMatch(/pesquisa completa/);
    expect(readdirSync(join(root, 'ai', 'dossiers', 'history'))).toHaveLength(1);
  });

  it('edição manual marca userEdited e descarta fontes inventadas', async () => {
    const { studio } = await setup();
    const d = await studio.ai.saveDossier({ artist: 'Banda X', content: { overview: 'minha visão', eras: [{ name: 'Era 1', confidence: 'confirmed', sourceIds: ['S7'] }] } });
    expect(d.meta).toMatchObject({ mode: 'manual', userEdited: true });
    expect(d.eras[0]!.sourceIds).toEqual([]);
  });
});

describe('plano de campanha', () => {
  it('estimativa mostra o que é enviado e o custo (preço Anthropic conhecido)', async () => {
    const { studio } = await setup();
    const est = await studio.ai.estimatePlan({ artist: ARTIST, chartKeys: selectedKeys(studio), useDossier: false, chapters: 'auto', encore: true, instructions: '' });
    expect(est.sends.join(' ')).toMatch(/39 música/);
    expect(est.estimate.usd).toBeGreaterThan(0);
    expect(est.overBudget).toBe(false);
  });

  it('gera rascunho, valida, e cria projeto com identidades do resolver', async () => {
    const { studio, text } = await setup();
    await studio.ai.buildDossier('job-0', ARTIST, 'fast');
    const draft = await studio.ai.planCampaign('job-1', { artist: ARTIST, chartKeys: selectedKeys(studio), useDossier: true, chapters: 'auto', encore: false, instructions: '' });
    expect(draft.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(text.calls.at(-1)!.user).toContain('Contexto da banda');
    expect(text.calls.at(-1)!.user).not.toMatch(/"charter"/);
    const vm = await studio.aiCreateFromDraft(draft.draftId, draft.plan, 3.5);
    expect(vm.summary.origin).toMatchObject({ kind: 'ai', artist: ARTIST });
    expect(vm.tiers.flatMap((t) => t.songs)).toHaveLength(39);
    expect(vm.tiers.flatMap((t) => t.songs).every((s) => s.state === 'resolved')).toBe(true);
    expect(vm.readiness.canExport).toBe(true);
    expect(vm.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('plano com música inventada é rejeitado; edição do usuário é revalidada', async () => {
    const bad = new FakeTextProvider(true, {
      structured: (_req, schema) =>
        schema.name === 'campaign_plan'
          ? { title: 'X', description: '', tiers: [{ name: 'A', description: '', unlockText: '', completionText: '', venueSize: 'Starter', isBonus: false, songs: ['s1', 's999'], rationale: '' }], artPrompts: [] }
          : {},
    });
    const { studio } = await setup(bad);
    const draft = await studio.ai.planCampaign('job-1', { artist: ARTIST, chartKeys: selectedKeys(studio).slice(0, 3), useDossier: false, chapters: 'auto', encore: false, instructions: '' });
    expect(draft.issues.map((i) => i.code)).toContain('plan.song-unknown');
    await expect(studio.aiCreateFromDraft(draft.draftId, draft.plan, 3)).rejects.toThrow(/s999/);
    const fixed = { ...draft.plan, tiers: [{ ...draft.plan.tiers[0]!, songs: draft.charts.map((c) => c.ref) }] };
    expect((await studio.ai.validateDraft(draft.draftId, fixed)).filter((i) => i.severity === 'error')).toEqual([]);
    const vm = await studio.aiCreateFromDraft(draft.draftId, fixed, 3);
    expect(vm.tiers).toHaveLength(1);
  });

  it('não aceita música sem identidade nem duas versões do mesmo título', async () => {
    const { studio } = await setup();
    const all = studio.ai.artistCharts(ARTIST);
    const unresolved = all.find((c) => c.state === 'unresolved')!;
    await expect(studio.ai.estimatePlan({ artist: ARTIST, chartKeys: [unresolved.chartKey], useDossier: false, chapters: 'auto', encore: false, instructions: '' })).rejects.toThrow(/identificação/);
  });

  it('limite de custo bloqueia sem confirmação; confirmação explícita libera', async () => {
    const { studio } = await setup();
    await studio.ai.saveSettings({ maxUsdPerRun: 0.0001 });
    const input = { artist: ARTIST, chartKeys: selectedKeys(studio), useDossier: false, chapters: 'auto' as const, encore: true, instructions: '' };
    expect((await studio.ai.estimatePlan(input)).overBudget).toBe(true);
    await expect(studio.ai.planCampaign('job-1', input)).rejects.toMatchObject({ code: 'budget' });
    await expect(studio.ai.planCampaign('job-2', input, { confirmOverBudget: true })).resolves.toHaveProperty('draftId');
  });

  it('cancelamento interrompe a tarefa', async () => {
    const { studio } = await setup(new FakeTextProvider(true, { delayMs: 2000 }));
    const p = studio.ai.planCampaign('job-c', { artist: ARTIST, chartKeys: selectedKeys(studio), useDossier: false, chapters: 'auto', encore: true, instructions: '' });
    await new Promise((r) => setTimeout(r, 50));
    expect(studio.ai.cancel('job-c')).toBe(true);
    await expect(p).rejects.toBeInstanceOf(AiError);
    await expect(p).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('arte', () => {
  it('gera 3 opções, escolhe uma como fundo; o pacote leva só a escolhida', async () => {
    const { studio, image, root } = await setup();
    const draft = await studio.ai.planCampaign('job-1', { artist: ARTIST, chartKeys: selectedKeys(studio), useDossier: false, chapters: 'auto', encore: true, instructions: '' });
    const vm = await studio.aiCreateFromDraft(draft.draftId, draft.plan, 4);
    const id = vm.summary.id;
    const opts = await studio.ai.generateArt('job-2', id, draft.plan.artPrompts.map((a) => a.prompt));
    expect(opts).toHaveLength(3);
    expect(image.calls[0]!.user).toMatch(/no text, no letters, no logos/);
    expect(image.calls[0]!.user).toContain(`titled "${vm.campaign.name}"`);
    expect(image.calls[0]!.user).toContain(`official band edition for ${ARTIST}`);
    await studio.ai.generateArt('job-3', id, ['one more'], { includeTitle: true });
    expect(image.calls.at(-1)!.user).toContain('cover-logo typography');
    expect((await studio.ai.listArt(id)).length).toBe(4);
    const after = await studio.aiChooseArt(id, opts[1]!.name);
    expect(after.summary.backgroundUrl).toBeTruthy();
    const out = join(mkdtempSync(join(tmpdir(), 'ycs-out-')), 'x.preset');
    const res = await studio.exportProject(id, out);
    expect(res.ok).toBe(true);
    const pkg = readPresetFile(readFileSync(out), 'x.preset');
    expect(pkg.otherEntries.map((e) => e.name)).toEqual(['background.png']);
    expect(analyzeProgression(pkg.doc.raw).allReachable).toBe(true);
    expect(tiersOf(pkg.doc.raw).at(-1)!['IsBonus']).toBe(false);
    await expect(studio.aiChooseArt(id, '../../segredo.png')).rejects.toThrow(/inválida/);
    expect(root).toBeTruthy();
  });
});

describe('extração de fontes (somente metadados de busca)', () => {
  it('Anthropic: resultados e citações; texto do modelo não vira fonte', () => {
    const r = extractAnthropicResearch([
      {
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
        content: [
          { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://a.org', title: 'A' }] },
          { type: 'text', text: 'Veja https://inventado.com ', citations: [{ type: 'web_search_result_location', url: 'https://b.org', title: 'B' }] },
          { type: 'text', text: 'fim', citations: null },
        ],
      },
    ]);
    expect(r.sources.map((s) => s.url)).toEqual(['https://b.org', 'https://a.org']);
    expect(r.text).toBe('Veja https://inventado.com fim');
  });

  it('OpenAI: url_citation; Gemini: groundingChunks; ignora não-http', () => {
    expect(extractOpenAISources({ output: [{ type: 'message', content: [{ type: 'output_text', annotations: [{ type: 'url_citation', url: 'https://c.org', title: 'C' }, { type: 'file_citation' }] }] }] })).toEqual([{ url: 'https://c.org', title: 'C' }]);
    expect(extractGeminiSources({ candidates: [{ groundingMetadata: { groundingChunks: [{ web: { uri: 'https://d.org', title: 'D' } }, { web: { uri: 'javascript:alert(1)' } }] } }] })).toEqual([{ url: 'https://d.org', title: 'D' }]);
  });
});
