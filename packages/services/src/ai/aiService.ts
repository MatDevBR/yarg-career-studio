/**
 * Orquestração do modo IA. Regras (CLAUDE.md, Spec §10):
 * - A IA só propõe; validadores determinísticos conferem; o usuário revisa antes de aplicar.
 * - A biblioteca importada é a fonte de verdade das músicas; identidades vêm do resolver.
 * - Pesquisa web só com autorização do usuário e suporte do provedor; senão, conhecimento do modelo.
 * - Chaves só no SecretStore; nunca em settings, histórico, view models ou mensagens de erro.
 */
import { existsSync } from 'node:fs';
import { appendFile, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BUILTIN_PRICES,
  CAMPAIGN_PLAN_SCHEMA,
  DOSSIER_CONTENT_SCHEMA,
  PROMPT_VERSION,
  actualCost,
  artBriefOf,
  artistKeyOf,
  buildCampaignFromPlan,
  chartForPrompt,
  chatDossierPrompt,
  chatPlanPrompt,
  dossierForPrompt,
  defaultArtConcepts,
  dossierGaps,
  emptyDossierContent,
  estimateCost,
  finalizeArtPrompt,
  libraryFactsOf,
  listArtists,
  newGuid,
  normalizePlan,
  parseChatDossier,
  parseChatPlan,
  planPrompt,
  researchPrompt,
  sanitizeDossierContent,
  selectArtistCharts,
  sniffMedia,
  structureDossierPrompt,
  validatePlan,
  type ArtBrief,
  type ArtConcept,
  type ArtProjectInfo,
  type ArtistChart,
  type BandDossier,
  type CampaignPlan,
  type CareerPresetDoc,
  type ChartMapping,
  type ConfirmedReference,
  type ContextDepth,
  type DossierSource,
  type LibraryFacts,
  type LibrarySnapshot,
  type PlanIssue,
  type PriceEntry,
  type TextCall,
} from '@ycs/core';
import { ensureDir, readJsonFile, writeJsonFile, assertSafeId } from '../store.ts';
import type {
  AiProgressEvent,
  AiSettings,
  AiStatusDTO,
  AiUsageEntry,
  ArtistChartDTO,
  ArtistSummary,
  DossierSummary,
  EstimateDTO,
  KeyStatus,
  PlanChartDTO,
  PlanDraftDTO,
  PlanInput,
  TestKeyResult,
  UsageDTO,
} from './aiApi.ts';
import { checkKeyShape, keyHint, secretName, type SecretStore } from './secrets.ts';
import {
  AiError,
  AI_ERROR_TEXT,
  PROVIDER_LABEL,
  type ImageProvider,
  type ImageProviderId,
  type ProviderId,
  type TextProvider,
  type TextProviderId,
  type Usage,
} from './providers/types.ts';
import type { ProviderFactory } from './providers/index.ts';
import { AI_LANGUAGE_DEFAULT, getLocale, tx } from '@ycs/core';

export const TEXT_PROVIDERS: readonly TextProviderId[] = ['anthropic', 'openai', 'gemini'];
export const IMAGE_PROVIDERS: readonly ImageProviderId[] = ['openai', 'gemini'];
const ALL_PROVIDERS: readonly ProviderId[] = ['anthropic', 'openai', 'gemini'];

/** Padrão só para a Anthropic (verificado); OpenAI/Gemini: o usuário escolhe na lista da conta. */
export const DEFAULT_TEXT_MODEL: Partial<Record<TextProviderId, string>> = { anthropic: 'claude-opus-5-5' };

const OUT_TOKENS = { research: 8000, structure: 16000, plan: 32000 };

export function defaultAiSettings(): AiSettings {
  return {
    formatVersion: 1,
    text: { provider: null, models: { ...DEFAULT_TEXT_MODEL } },
    image: { provider: null, models: {}, size: '1536x1024' },
    contextMode: 'smart',
    allowWebSearch: false,
    webSearchMaxUses: { smart: 3, deep: 10 },
    language: AI_LANGUAGE_DEFAULT[getLocale()],
    maxUsdPerRun: 1,
    prices: [],
  };
}

export interface AiHost {
  library(): LibrarySnapshot | null;
  refs(): ConfirmedReference[];
  mappings(): ChartMapping[];
  /** Cria um projeto a partir de um preset novo; devolve o id do projeto. */
  createProject(doc: CareerPresetDoc, origin: { artist: string; provider: string; model: string }): Promise<string>;
  /** Grava (ou remove) um arquivo de mídia do projeto (pasta media/, fora do pacote exportado). */
  setProjectMedia(projectId: string, name: string, bytes: Uint8Array | null): Promise<void>;
  listProjectMedia(projectId: string): Promise<string[]>;
  mediaUrl(projectId: string, name: string, version: string): string;
  setBackground(projectId: string, bytes: Uint8Array): Promise<void>;
  /** Dados da campanha usados no brief da arte (título, capítulos, artistas e chaves da biblioteca). */
  projectInfo(projectId: string): Promise<ProjectArtInfo>;
}

export interface ProjectArtInfo {
  name: string | null;
  title: string | null;
  description: string | null;
  tiers: { name: string; isBonus: boolean; songs: { artist: string | null; libraryKeys: string[] }[] }[];
}

interface Draft {
  draftId: string;
  artist: string;
  createdAt: string;
  charts: { ref: string; chartKey: string; title: string; album: string | null; year: string | null }[];
  plan: CampaignPlan;
  provider: string;
  model: string;
}

interface ResearchOutcome {
  notes: string | null;
  sources: DossierSource[];
  warnings: string[];
  webSearches: number;
}

const ART_DIR = 'ai-art';
const ART_RE = /^ai-art\/[a-zA-Z0-9-]+\.(png|jpg|webp)$/;

export class AiService {
  private settingsCache: AiSettings | null = null;
  private readonly jobs = new Map<string, AbortController>();
  private readonly drafts = new Map<string, Draft>();
  private listener: ((e: AiProgressEvent) => void) | null = null;

  constructor(
    private readonly root: string,
    private readonly secrets: SecretStore,
    private readonly providers: ProviderFactory,
    private readonly host: AiHost,
  ) {}

  private get dir() {
    return join(this.root, 'ai');
  }
  private get dossierDir() {
    return join(this.dir, 'dossiers');
  }

  onProgress(listener: ((e: AiProgressEvent) => void) | null): void {
    this.listener = listener;
  }

  private progress(jobId: string, stage: string, message: string) {
    this.listener?.({ jobId, stage, message });
  }

  // ------------------------------------------------------------ configurações e chaves

  async settings(): Promise<AiSettings> {
    if (!this.settingsCache) {
      const saved = await readJsonFile<Partial<AiSettings>>(join(this.dir, 'settings.json'));
      const d = defaultAiSettings();
      this.settingsCache = saved
        ? { ...d, ...saved, text: { ...d.text, ...saved.text, models: { ...d.text.models, ...saved.text?.models } }, image: { ...d.image, ...saved.image }, webSearchMaxUses: { ...d.webSearchMaxUses, ...saved.webSearchMaxUses } }
        : d;
    }
    return this.settingsCache;
  }

  async saveSettings(patch: Partial<AiSettings>): Promise<AiStatusDTO> {
    const cur = await this.settings();
    const next: AiSettings = {
      ...cur,
      ...patch,
      formatVersion: 1,
      text: { ...cur.text, ...patch.text, models: { ...cur.text.models, ...patch.text?.models } },
      image: { ...cur.image, ...patch.image, models: { ...cur.image.models, ...patch.image?.models } },
      webSearchMaxUses: { ...cur.webSearchMaxUses, ...patch.webSearchMaxUses },
    };
    validateSettings(next);
    await ensureDir(this.dir);
    await writeJsonFile(join(this.dir, 'settings.json'), next);
    this.settingsCache = next;
    return this.status();
  }

  private async key(provider: ProviderId): Promise<string | null> {
    return this.secrets.available() ? this.secrets.get(secretName(provider)) : null;
  }

  async status(): Promise<AiStatusDTO> {
    const settings = await this.settings();
    const keys: KeyStatus[] = [];
    for (const p of ALL_PROVIDERS) {
      const k = await this.key(p);
      keys.push({ provider: p, label: PROVIDER_LABEL[p], configured: !!k, hint: k ? keyHint(k) : null });
    }
    const has = (p: ProviderId | null) => !!p && keys.some((k) => k.provider === p && k.configured);
    return {
      secureStorage: this.secrets.available(),
      keys,
      settings,
      ready: {
        text: has(settings.text.provider) && !!settings.text.models[settings.text.provider!],
        image: has(settings.image.provider) && !!settings.image.models[settings.image.provider!],
        webSearch: settings.allowWebSearch,
      },
      builtinPrices: [...BUILTIN_PRICES],
    };
  }

  async setKey(provider: ProviderId, key: string): Promise<AiStatusDTO> {
    if (!ALL_PROVIDERS.includes(provider)) throw new Error('Provedor desconhecido.');
    if (!this.secrets.available()) throw new Error(tx('O Windows não ofereceu armazenamento seguro para a chave; ela não foi salva.', 'Windows did not provide secure storage for the key; it was not saved.'));
    const problem = checkKeyShape(key);
    if (problem) throw new Error(problem);
    await this.secrets.set(secretName(provider), key.trim());
    // Primeiro provedor configurado vira o padrão (o usuário pode trocar).
    const s = await this.settings();
    const patch: Partial<AiSettings> = {};
    if (!s.text.provider && TEXT_PROVIDERS.includes(provider as TextProviderId)) patch.text = { ...s.text, provider: provider as TextProviderId };
    if (!s.image.provider && IMAGE_PROVIDERS.includes(provider as ImageProviderId)) patch.image = { ...s.image, provider: provider as ImageProviderId };
    return Object.keys(patch).length ? this.saveSettings(patch) : this.status();
  }

  async removeKey(provider: ProviderId): Promise<AiStatusDTO> {
    await this.secrets.delete(secretName(provider));
    return this.status();
  }

  /** Chamada mínima (listar modelos): confirma a chave e devolve os modelos da conta. */
  async testKey(provider: ProviderId, kind: 'text' | 'image' = 'text'): Promise<TestKeyResult> {
    const key = await this.key(provider);
    if (!key) return { ok: false, models: [], error: AI_ERROR_TEXT['no-key'] };
    try {
      const models =
        kind === 'image' && IMAGE_PROVIDERS.includes(provider as ImageProviderId)
          ? await this.providers.image(provider as ImageProviderId, key).listModels()
          : await this.providers.text(provider as TextProviderId, key).listModels();
      await this.log({ kind: 'test', provider, model: '', inputTokens: 0, outputTokens: 0, webSearches: 0, images: 0, usd: 0, ok: true, error: null });
      return { ok: true, models, error: null };
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('provider', String(e));
      return { ok: false, models: [], error: err.message };
    }
  }

  private async textProvider(): Promise<{ provider: TextProvider; model: string; id: TextProviderId }> {
    const s = await this.settings();
    const id = s.text.provider;
    if (!id) throw new AiError('no-key', tx('Escolha um provedor de texto nas Configurações de IA.', 'Choose a text provider in the AI Settings.'));
    const key = await this.key(id);
    if (!key) throw new AiError('no-key', `${AI_ERROR_TEXT['no-key']} (${PROVIDER_LABEL[id]})`);
    const model = s.text.models[id];
    if (!model) throw new AiError('no-key', tx(`Escolha o modelo de texto de ${PROVIDER_LABEL[id]} nas Configurações (botão Testar lista os modelos da sua conta).`, `Choose the ${PROVIDER_LABEL[id]} text model in Settings (the Test button lists the models in your account).`));
    return { provider: this.providers.text(id, key), model, id };
  }

  private async imageProvider(): Promise<{ provider: ImageProvider; model: string; id: ImageProviderId; size: string }> {
    const s = await this.settings();
    const id = s.image.provider;
    if (!id) throw new AiError('no-key', tx('Escolha um provedor de imagem nas Configurações de IA.', 'Choose an image provider in the AI Settings.'));
    const key = await this.key(id);
    if (!key) throw new AiError('no-key', `${AI_ERROR_TEXT['no-key']} (${PROVIDER_LABEL[id]})`);
    const model = s.image.models[id];
    if (!model) throw new AiError('no-key', tx(`Escolha o modelo de imagem de ${PROVIDER_LABEL[id]} nas Configurações.`, `Choose the ${PROVIDER_LABEL[id]} image model in Settings.`));
    return { provider: this.providers.image(id, key), model, id, size: s.image.size };
  }

  private async prices(): Promise<PriceEntry[]> {
    return [...(await this.settings()).prices, ...BUILTIN_PRICES];
  }

  // ------------------------------------------------------------ jobs

  private async job<T>(jobId: string, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    assertSafeId(jobId);
    if (this.jobs.has(jobId)) throw new Error(tx('Tarefa já em andamento.', 'Task already running.'));
    const ctrl = new AbortController();
    this.jobs.set(jobId, ctrl);
    try {
      return await fn(ctrl.signal);
    } catch (e) {
      if (ctrl.signal.aborted) throw new AiError('cancelled', AI_ERROR_TEXT.cancelled);
      throw e;
    } finally {
      this.jobs.delete(jobId);
    }
  }

  cancel(jobId: string): boolean {
    const c = this.jobs.get(jobId);
    c?.abort();
    return !!c;
  }

  private async log(entry: Omit<AiUsageEntry, 'at'>): Promise<void> {
    await ensureDir(this.dir);
    await appendFile(join(this.dir, 'history.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', 'utf8');
  }

  async usageHistory(limit = 50): Promise<AiUsageEntry[]> {
    const p = join(this.dir, 'history.jsonl');
    if (!existsSync(p)) return [];
    const lines = (await readFile(p, 'utf8')).trim().split('\n').filter(Boolean);
    return lines.slice(-limit).reverse().map((l) => JSON.parse(l) as AiUsageEntry);
  }

  private async usageDTO(id: string, model: string, u: Usage, images = 0): Promise<UsageDTO> {
    return { provider: id, model, inputTokens: u.inputTokens, outputTokens: u.outputTokens, webSearches: u.webSearches, images, usd: actualCost(model, { ...u, images }, await this.prices()) };
  }

  private async guardBudget(est: EstimateDTO, confirmOverBudget: boolean): Promise<void> {
    if (est.overBudget && !confirmOverBudget) throw new AiError('budget', tx(`${AI_ERROR_TEXT.budget} (estimativa US$ ${est.estimate.usd?.toFixed(4)}, limite US$ ${est.maxUsd?.toFixed(2)})`, `${AI_ERROR_TEXT.budget} (estimate US$ ${est.estimate.usd?.toFixed(4)}, limit US$ ${est.maxUsd?.toFixed(2)})`));
  }

  private async estimateDTO(text: TextCall[], images: { model: string; count: number }[], sends: string[], notes: string[]): Promise<EstimateDTO> {
    const s = await this.settings();
    const estimate = estimateCost({ text, images }, await this.prices());
    const overBudget = s.maxUsdPerRun !== null && estimate.usd !== null && estimate.usd > s.maxUsdPerRun;
    if (estimate.usd === null) notes.push(tx(`Preço desconhecido para: ${estimate.missingPrices.join(', ')}. Informe nas Configurações para ver o valor em dólares.`, `Unknown price for: ${estimate.missingPrices.join(', ')}. Enter it in Settings to see the amount in dollars.`));
    return { estimate, overBudget, maxUsd: s.maxUsdPerRun, sends, notes };
  }

  // ------------------------------------------------------------ biblioteca

  artists(): ArtistSummary[] {
    const lib = this.host.library();
    return lib ? listArtists(lib) : [];
  }

  private charts(artist: string): ArtistChart[] {
    const lib = this.host.library();
    if (!lib) throw new Error(tx('Importe o songs.json na Biblioteca antes de usar a IA.', 'Import songs.json in the Library before using the AI.'));
    return selectArtistCharts(lib, artist, this.host.refs(), this.host.mappings());
  }

  artistCharts(artist: string): ArtistChartDTO[] {
    return this.charts(artist).map((c) => ({
      ref: c.ref,
      chartKey: c.chartKey,
      title: c.title,
      artist: c.artist,
      album: c.album,
      year: c.year,
      lengthSec: c.lengthSec,
      charter: c.charter,
      playlist: c.playlist,
      state: c.state,
      reasons: c.reasons,
      isCollab: c.isCollab,
      drumsExpert: c.drumsExpert,
      duplicateOf: c.duplicateOf,
      selected: c.selected,
    }));
  }

  private facts(artist: string): LibraryFacts {
    const lib = this.host.library();
    if (!lib) return { artist, albums: [], songTitles: [] };
    return libraryFactsOf(artist, this.charts(artist).filter((c) => !c.duplicateOf));
  }

  // ------------------------------------------------------------ dossiês

  private dossierPath(artistKey: string) {
    if (!/^[a-z0-9-]{1,60}$/.test(artistKey)) throw new Error(tx('Chave de artista inválida.', 'Invalid artist key.'));
    return join(this.dossierDir, `${artistKey}.json`);
  }

  async listDossiers(): Promise<DossierSummary[]> {
    if (!existsSync(this.dossierDir)) return [];
    const out: DossierSummary[] = [];
    for (const f of await readdir(this.dossierDir)) {
      if (!f.endsWith('.json')) continue;
      const d = await readJsonFile<BandDossier>(join(this.dossierDir, f)).catch(() => null);
      if (!d) continue;
      out.push({
        artistKey: d.artistKey,
        artist: d.artist,
        mode: d.meta.mode,
        updatedAt: d.meta.updatedAt,
        eras: d.eras.length,
        sources: d.sources.length,
        uncertain: d.eras.filter((e) => e.confidence !== 'confirmed').length + d.milestones.filter((m) => m.confidence !== 'confirmed').length,
        userEdited: d.meta.userEdited,
      });
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getDossier(artist: string): Promise<BandDossier | null> {
    return readJsonFile<BandDossier>(this.dossierPath(artistKeyOf(artist)));
  }

  private async writeDossier(d: BandDossier): Promise<void> {
    await ensureDir(join(this.dossierDir, 'history'));
    const p = this.dossierPath(d.artistKey);
    if (existsSync(p)) {
      // Versão anterior preservada (o usuário pode ter editado).
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      await writeJsonFile(join(this.dossierDir, 'history', `${d.artistKey}.${stamp}.json`), await readJsonFile(p));
    }
    await writeJsonFile(p, d);
  }

  /** Edição manual (ou criação manual): saneia e marca como editado pelo usuário. */
  async saveDossier(input: { artist: string; content: unknown; sources?: DossierSource[] }): Promise<BandDossier> {
    const prev = await this.getDossier(input.artist);
    const sources = (input.sources ?? prev?.sources ?? []).filter((s) => /^https?:\/\//i.test(s.url));
    const { content, warnings } = sanitizeDossierContent(input.content, new Set(sources.map((s) => s.id)));
    const now = new Date().toISOString();
    const d: BandDossier = {
      formatVersion: 1,
      artist: input.artist.trim(),
      artistKey: artistKeyOf(input.artist),
      ...content,
      sources,
      meta: {
        ...(prev?.meta ?? { mode: 'manual', provider: null, model: null, webSearchUsed: false, webSearches: 0, promptVersion: null, createdAt: now, warnings: [] }),
        updatedAt: now,
        userEdited: true,
        warnings,
      },
    };
    await this.writeDossier(d);
    return d;
  }

  async deleteDossier(artist: string): Promise<void> {
    await rm(this.dossierPath(artistKeyOf(artist)), { force: true });
  }

  /** Plano de chamadas de um modo (para estimar sem gastar). */
  private async dossierCalls(mode: ContextDepth, facts: LibraryFacts, prev: BandDossier | null) {
    const s = await this.settings();
    const { provider, model } = await this.textProvider().catch(() => ({ provider: null, model: s.text.models[s.text.provider ?? 'anthropic'] ?? '?' }));
    const web = s.allowWebSearch && (provider?.supportsWebSearch ?? true);
    const structure = structureDossierPrompt(facts, mode === 'fast' ? null : 'x'.repeat(6000), [], s.language, prev ? dossierForPrompt(prev) : null);
    const calls: TextCall[] = [];
    if (mode === 'deep') calls.push({ model, inputText: researchPrompt('deep', facts, [], s.language).user, expectedOutputTokens: OUT_TOKENS.research, ...(web ? { webSearches: s.webSearchMaxUses.deep } : {}) });
    calls.push({ model, inputText: structure.system + structure.user, expectedOutputTokens: OUT_TOKENS.structure / 2 });
    if (mode === 'smart') {
      calls.push({ model, inputText: researchPrompt('smart', facts, ['lacunas'], s.language).user, expectedOutputTokens: OUT_TOKENS.research / 2, ...(web ? { webSearches: s.webSearchMaxUses.smart } : {}) });
      calls.push({ model, inputText: structure.system + structure.user, expectedOutputTokens: OUT_TOKENS.structure / 2 });
    }
    return { calls, web, model };
  }

  async estimateDossier(artist: string, mode: ContextDepth): Promise<EstimateDTO> {
    const facts = this.facts(artist);
    const { calls, web } = await this.dossierCalls(mode, facts, await this.getDossier(artist));
    const s = await this.settings();
    const sends = [tx(`Nome do artista: ${artist}`, `Artist name: ${artist}`), tx(`${facts.albums.length} álbum(ns) e ${facts.songTitles.length} título(s) de música da sua biblioteca`, `${facts.albums.length} album(s) and ${facts.songTitles.length} song title(s) from your library`), tx('Nenhum caminho de arquivo, charter, Source ou dado de perfil', 'No file paths, charters, Sources or profile data')];
    const notes: string[] = [];
    if (mode !== 'fast' && !s.allowWebSearch) notes.push(tx('Pesquisa web não autorizada nas Configurações: será usado só o conhecimento do modelo.', "Web search not allowed in Settings: only the model's knowledge will be used."));
    if (mode === 'smart') notes.push(tx('Modo Inteligente: a pesquisa (e o custo dela) só acontece se houver lacunas.', 'Smart mode: research (and its cost) only happens if there are gaps.'));
    if (web && mode !== 'fast') notes.push(tx('Com pesquisa web, o provedor consulta sites externos sobre a banda.', 'With web search, the provider looks up external sites about the band.'));
    return this.estimateDTO(calls, [], sends, notes);
  }

  private async research(jobId: string, tp: { provider: TextProvider; model: string; id: string }, mode: 'smart' | 'deep', facts: LibraryFacts, gaps: string[], signal: AbortSignal): Promise<ResearchOutcome> {
    const s = await this.settings();
    const warnings: string[] = [];
    let web: { maxUses: number } | null = null;
    if (!s.allowWebSearch) warnings.push(tx('Pesquisa web não autorizada: contexto baseado só no conhecimento do modelo.', "Web search not allowed: context based only on the model's knowledge."));
    else if (!tp.provider.supportsWebSearch) warnings.push(tx('O provedor escolhido não oferece pesquisa web: contexto baseado só no conhecimento do modelo.', "The chosen provider does not offer web search: context based only on the model's knowledge."));
    else web = { maxUses: mode === 'deep' ? s.webSearchMaxUses.deep : s.webSearchMaxUses.smart };
    this.progress(jobId, 'research', web ? tx('Pesquisando a banda na web…', 'Researching the band on the web…') : tx('Consultando o conhecimento do modelo…', "Consulting the model's knowledge…"));
    const p = researchPrompt(mode, facts, gaps, s.language);
    try {
      const r = await tp.provider.research({ model: tp.model, system: p.system, user: p.user, maxOutputTokens: OUT_TOKENS.research, webSearch: web }, signal);
      await this.log({ kind: 'dossier-research', ...(await this.usageDTO(tp.id, tp.model, r.usage)), ok: true, error: null });
      const sources = r.sources.map((src, i) => ({ id: `S${i + 1}`, url: src.url, title: src.title }));
      return { notes: r.text, sources, warnings, webSearches: r.usage.webSearches };
    } catch (e) {
      await this.log({ kind: 'dossier-research', provider: tp.id, model: tp.model, inputTokens: 0, outputTokens: 0, webSearches: 0, images: 0, usd: null, ok: false, error: e instanceof AiError ? e.code : 'provider' });
      throw e;
    }
  }

  private async structure(jobId: string, tp: { provider: TextProvider; model: string; id: string }, facts: LibraryFacts, notes: string | null, sources: DossierSource[], previous: unknown, signal: AbortSignal) {
    const s = await this.settings();
    this.progress(jobId, 'structure', tx('Organizando o contexto da banda…', "Organizing the band's context…"));
    const p = structureDossierPrompt(facts, notes, sources, s.language, previous);
    try {
      const r = await tp.provider.structured({ model: tp.model, system: p.system, user: p.user, maxOutputTokens: OUT_TOKENS.structure }, { name: 'band_dossier', schema: DOSSIER_CONTENT_SCHEMA as Record<string, unknown> }, signal);
      await this.log({ kind: 'dossier-structure', ...(await this.usageDTO(tp.id, tp.model, r.usage)), ok: true, error: null });
      return sanitizeDossierContent(r.data, new Set(sources.map((x) => x.id)));
    } catch (e) {
      await this.log({ kind: 'dossier-structure', provider: tp.id, model: tp.model, inputTokens: 0, outputTokens: 0, webSearches: 0, images: 0, usd: null, ok: false, error: e instanceof AiError ? e.code : 'provider' });
      throw e;
    }
  }

  /**
   * Gera (ou atualiza) o dossiê:
   * - fast: só estruturação com metadados + conhecimento do modelo.
   * - smart: estrutura; se houver lacunas e a web estiver autorizada, pesquisa só as lacunas e reestrutura.
   * - deep: pesquisa completa e então estrutura.
   */
  async buildDossier(jobId: string, artist: string, mode: ContextDepth, options: { confirmOverBudget?: boolean } = {}): Promise<BandDossier> {
    const est = await this.estimateDossier(artist, mode);
    await this.guardBudget(est, options.confirmOverBudget ?? false);
    return this.job(jobId, async (signal) => {
      const tp = await this.textProvider();
      const s = await this.settings();
      const facts = this.facts(artist);
      const prev = await this.getDossier(artist);
      const previous = prev ? dossierForPrompt(prev) : null;
      const warnings: string[] = [];
      let sources: DossierSource[] = [];
      let webSearches = 0;
      let content;
      if (mode === 'deep') {
        const r = await this.research(jobId, tp, 'deep', facts, [], signal);
        warnings.push(...r.warnings);
        sources = r.sources;
        webSearches += r.webSearches;
        const st = await this.structure(jobId, tp, facts, r.notes, sources, previous, signal);
        content = st.content;
        warnings.push(...st.warnings);
      } else {
        const first = await this.structure(jobId, tp, facts, null, [], previous, signal);
        content = first.content;
        warnings.push(...first.warnings);
        const gaps = dossierGaps(content, facts.albums.map((a) => a.album));
        if (mode === 'smart' && gaps.length > 0) {
          if (s.allowWebSearch && tp.provider.supportsWebSearch) {
            const r = await this.research(jobId, tp, 'smart', facts, gaps, signal);
            sources = r.sources;
            webSearches += r.webSearches;
            const st = await this.structure(jobId, tp, facts, r.notes, sources, content, signal);
            content = st.content;
            warnings.push(...r.warnings, ...st.warnings);
          } else {
            warnings.push(
              s.allowWebSearch
                ? tx('O provedor não oferece pesquisa web: lacunas mantidas como incertas.', 'The provider does not offer web search: gaps kept as uncertain.')
                : tx(`${gaps.length} lacuna(s) encontradas; pesquisa web não autorizada, então ficaram marcadas como incertas.`, `${gaps.length} gap(s) found; web search not allowed, so they were marked as uncertain.`),
            );
          }
        }
      }
      const now = new Date().toISOString();
      const d: BandDossier = {
        formatVersion: 1,
        artist: prev?.artist ?? artist,
        artistKey: artistKeyOf(artist),
        ...content,
        sources,
        meta: { mode, provider: tp.id, model: tp.model, webSearchUsed: webSearches > 0, webSearches, promptVersion: PROMPT_VERSION, createdAt: prev?.meta.createdAt ?? now, updatedAt: now, userEdited: false, warnings },
      };
      await this.writeDossier(d);
      this.progress(jobId, 'done', 'Contexto salvo.');
      return d;
    });
  }

  // ------------------------------------------------------------ plano

  private selected(input: PlanInput): ArtistChart[] {
    const all = this.charts(input.artist);
    const wanted = new Set(input.chartKeys);
    const chosen = all.filter((c) => wanted.has(c.chartKey));
    if (chosen.length === 0) throw new Error(tx('Selecione ao menos uma música.', 'Select at least one song.'));
    const bad = chosen.filter((c) => !c.identity);
    if (bad.length > 0) throw new Error(tx(`Estas músicas não têm identificação para o YARG e não podem entrar: ${bad.map((c) => c.title).join(', ')}.`, `These songs have no identification for YARG and cannot be included: ${bad.map((c) => c.title).join(', ')}.`));
    const titles = new Map<string, string>();
    for (const c of chosen) {
      const k = c.title.toLowerCase();
      if (titles.has(k)) throw new Error(tx(`"${c.title}" foi selecionada em duas versões; escolha só uma.`, `"${c.title}" was selected in two versions; choose only one.`));
      titles.set(k, c.ref);
    }
    return chosen;
  }

  async estimatePlan(input: PlanInput): Promise<EstimateDTO> {
    const s = await this.settings();
    const chosen = this.selected(input);
    const dossier = input.useDossier ? await this.getDossier(input.artist) : null;
    const p = planPrompt(input.artist, dossier ? dossierForPrompt(dossier) : null, chosen.map(chartForPrompt), { chapters: input.chapters, encore: input.encore, language: s.language, instructions: input.instructions });
    const model = s.text.models[s.text.provider ?? 'anthropic'] ?? '?';
    return this.estimateDTO(
      [{ model, inputText: p.system + p.user, expectedOutputTokens: OUT_TOKENS.plan / 2 }],
      [],
      [tx(`Nome do artista e ${chosen.length} música(s): título, álbum, ano, gênero e duração`, `Artist name and ${chosen.length} song(s): title, album, year, genre and length`), dossier ? tx('O contexto salvo da banda', "The band's saved context") : tx('Sem contexto salvo', 'No saved context'), tx('Suas instruções', 'Your instructions'), tx('Nenhum caminho de arquivo, charter, Source ou dado de perfil', 'No file paths, charters, Sources or profile data')],
      [],
    );
  }

  async planCampaign(jobId: string, input: PlanInput, options: { confirmOverBudget?: boolean } = {}): Promise<PlanDraftDTO> {
    const est = await this.estimatePlan(input);
    await this.guardBudget(est, options.confirmOverBudget ?? false);
    return this.job(jobId, async (signal) => {
      const s = await this.settings();
      const tp = await this.textProvider();
      const chosen = this.selected(input);
      const dossier = input.useDossier ? await this.getDossier(input.artist) : null;
      this.progress(jobId, 'plan', tx('Montando capítulos, textos e progressão…', 'Building chapters, texts and progression…'));
      const p = planPrompt(input.artist, dossier ? dossierForPrompt(dossier) : null, chosen.map(chartForPrompt), { chapters: input.chapters, encore: input.encore, language: s.language, instructions: input.instructions.slice(0, 2000) });
      let r;
      try {
        r = await tp.provider.structured({ model: tp.model, system: p.system, user: p.user, maxOutputTokens: OUT_TOKENS.plan }, { name: 'campaign_plan', schema: CAMPAIGN_PLAN_SCHEMA as Record<string, unknown> }, signal);
      } catch (e) {
        await this.log({ kind: 'plan', provider: tp.id, model: tp.model, inputTokens: 0, outputTokens: 0, webSearches: 0, images: 0, usd: null, ok: false, error: e instanceof AiError ? e.code : 'provider' });
        throw e;
      }
      const usage = await this.usageDTO(tp.id, tp.model, r.usage);
      await this.log({ kind: 'plan', ...usage, ok: true, error: null });
      const plan = normalizePlan(r.data);
      const draft: Draft = {
        draftId: newGuid(),
        artist: input.artist,
        createdAt: new Date().toISOString(),
        charts: chosen.map((c) => ({ ref: c.ref, chartKey: c.chartKey, title: c.title, album: c.album, year: c.year })),
        plan,
        provider: tp.id,
        model: tp.model,
      };
      this.drafts.set(draft.draftId, draft);
      await ensureDir(join(this.dir, 'drafts'));
      await writeJsonFile(join(this.dir, 'drafts', `${draft.draftId}.json`), draft);
      this.progress(jobId, 'done', tx('Plano pronto para revisão.', 'Plan ready for review.'));
      return this.draftDTO(draft, usage);
    });
  }

  private draftDTO(d: Draft, usage: UsageDTO): PlanDraftDTO {
    const charts: PlanChartDTO[] = d.charts.map((c) => ({ ref: c.ref, title: c.title, album: c.album, year: c.year }));
    return { draftId: d.draftId, artist: d.artist, plan: d.plan, charts, issues: validatePlan(d.plan, new Set(d.charts.map((c) => c.ref))), usage };
  }

  private async draft(draftId: string): Promise<Draft> {
    assertSafeId(draftId);
    const d = this.drafts.get(draftId) ?? (await readJsonFile<Draft>(join(this.dir, 'drafts', `${draftId}.json`)));
    if (!d) throw new Error(tx('Rascunho não encontrado. Gere o plano de novo.', 'Draft not found. Generate the plan again.'));
    this.drafts.set(draftId, d);
    return d;
  }

  /** Revalida um plano editado pelo usuário contra as charts do rascunho (fonte de verdade no main). */
  async validateDraft(draftId: string, plan: unknown): Promise<PlanIssue[]> {
    const d = await this.draft(draftId);
    return validatePlan(normalizePlan(plan), new Set(d.charts.map((c) => c.ref)));
  }

  /**
   * Cria o projeto a partir do plano revisado. Identidades: resolvidas AGORA pelo resolver
   * (a biblioteca pode ter mudado desde o plano); refs desconhecidas são recusadas.
   */
  async createFromDraft(draftId: string, editedPlan: unknown, starsPerSong: number): Promise<string> {
    const d = await this.draft(draftId);
    const plan = normalizePlan(editedPlan);
    const current = new Map(this.charts(d.artist).map((c) => [c.chartKey, c]));
    const map = new Map<string, { identity: NonNullable<ArtistChart['identity']>; title: string }>();
    for (const c of d.charts) {
      const now = current.get(c.chartKey);
      if (now?.identity) map.set(c.ref, { identity: now.identity, title: now.title });
    }
    const doc = buildCampaignFromPlan(plan, map, { starsPerSong });
    const id = await this.host.createProject(doc, { artist: d.artist, provider: d.provider, model: d.model });
    await rm(join(this.dir, 'drafts', `${draftId}.json`), { force: true });
    this.drafts.delete(draftId);
    return id;
  }

  // ------------------------------------------------------------ modo copiar e colar (sem API)
  // Nenhum destes métodos usa chave, rede ou provedor: o usuário leva o prompt a um chatbot externo
  // e cola a resposta, que passa pelos mesmos saneadores e validadores do modo API.

  /** Prompt de contexto da banda para colar num chatbot (mostrado ao usuário antes de copiar). */
  async chatDossierPrompt(artist: string, depth: ContextDepth): Promise<{ text: string; chars: number }> {
    const s = await this.settings();
    const prev = await this.getDossier(artist);
    const text = chatDossierPrompt(this.facts(artist), depth, s.language, prev ? dossierForPrompt(prev) : null);
    return { text, chars: text.length };
  }

  /** Lê a resposta colada e salva o dossiê (a versão anterior vai para o histórico). */
  async importChatDossier(artist: string, depth: ContextDepth, text: string): Promise<BandDossier> {
    const { content, sources, warnings } = parseChatDossier(text);
    const prev = await this.getDossier(artist);
    const now = new Date().toISOString();
    const d: BandDossier = {
      formatVersion: 1,
      artist: prev?.artist ?? artist.trim(),
      artistKey: artistKeyOf(artist),
      ...content,
      sources,
      meta: {
        mode: 'chat',
        provider: 'chat',
        model: tx(`chatbot externo (${depth === 'fast' ? 'rápido' : depth === 'smart' ? 'inteligente' : 'aprofundado'})`, `external chatbot (${depth})`),
        webSearchUsed: sources.length > 0,
        webSearches: 0,
        promptVersion: PROMPT_VERSION,
        createdAt: prev?.meta.createdAt ?? now,
        updatedAt: now,
        userEdited: false,
        warnings,
        sourcesUnverified: sources.length > 0,
      },
    };
    await this.writeDossier(d);
    return d;
  }

  /** Prompt da campanha para colar num chatbot (mesmas regras do modo API). */
  async chatPlanPrompt(input: PlanInput): Promise<{ text: string; chars: number }> {
    const s = await this.settings();
    const chosen = this.selected(input);
    const dossier = input.useDossier ? await this.getDossier(input.artist) : null;
    const text = chatPlanPrompt(input.artist, dossier ? dossierForPrompt(dossier) : null, chosen.map(chartForPrompt), {
      chapters: input.chapters,
      encore: input.encore,
      language: s.language,
      instructions: input.instructions.slice(0, 2000),
    });
    return { text, chars: text.length };
  }

  /** Resposta colada → rascunho para revisão (validado contra as músicas selecionadas). */
  async draftFromChat(input: PlanInput, text: string): Promise<PlanDraftDTO> {
    const chosen = this.selected(input);
    const plan = parseChatPlan(text);
    const draft: Draft = {
      draftId: newGuid(),
      artist: input.artist,
      createdAt: new Date().toISOString(),
      charts: chosen.map((c) => ({ ref: c.ref, chartKey: c.chartKey, title: c.title, album: c.album, year: c.year })),
      plan,
      provider: 'chat',
      model: 'chatbot externo',
    };
    this.drafts.set(draft.draftId, draft);
    await ensureDir(join(this.dir, 'drafts'));
    await writeJsonFile(join(this.dir, 'drafts', `${draft.draftId}.json`), draft);
    return this.draftDTO(draft, { provider: 'chat', model: 'chatbot externo', inputTokens: 0, outputTokens: 0, webSearches: 0, images: 0, usd: 0 });
  }

  /** Brief da arte: título, foco (uma banda ou mistura), capítulos, gêneros e, se houver dossiê da banda, as eras. */
  private async artBrief(projectId: string): Promise<ArtBrief> {
    const p = await this.host.projectInfo(projectId);
    const genreOf = new Map((this.host.library()?.entries ?? []).map((e) => [e.key, e.genre]));
    const info: ArtProjectInfo = {
      name: p.name,
      title: p.title,
      description: p.description,
      tiers: p.tiers.map((t) => ({
        name: t.name,
        isBonus: t.isBonus,
        songs: t.songs.map((s) => ({ artist: s.artist, genre: s.libraryKeys.map((k) => genreOf.get(k)).find(Boolean) ?? null })),
      })),
    };
    const brief = artBriefOf(info);
    if (brief.focus.kind !== 'artist') return brief;
    const dossier = await this.getDossier(brief.focus.artist);
    return dossier ? artBriefOf(info, () => dossier) : brief;
  }

  /** 3 conceitos de capa iniciais para a campanha (editáveis), conforme o foco. */
  async artConcepts(projectId: string): Promise<ArtConcept[]> {
    return defaultArtConcepts(await this.artBrief(projectId));
  }

  /** Prompt de arte final (estilo de capa + campanha + restrições fixas), para gerar a imagem num chatbot externo. */
  async finalArtPrompt(projectId: string, prompt: string, options: { includeTitle?: boolean } = {}): Promise<string> {
    return finalizeArtPrompt(String(prompt ?? '').slice(0, 4000), await this.artBrief(projectId), { includeTitle: options.includeTitle === true });
  }

  // ------------------------------------------------------------ arte

  async estimateArt(count: number): Promise<EstimateDTO> {
    const s = await this.settings();
    const model = s.image.models[s.image.provider ?? 'openai'] ?? '?';
    return this.estimateDTO([], [{ model, count }], [tx('Os prompts de arte (texto em inglês) — nenhuma imagem sua é enviada', 'The art prompts (English text) — none of your images are sent')], []);
  }

  async listArt(projectId: string): Promise<{ name: string; url: string; label: string; createdAt: string }[]> {
    const names = (await this.host.listProjectMedia(projectId)).filter((n) => ART_RE.test(n)).sort().reverse();
    return names.map((name) => ({ name, url: this.host.mediaUrl(projectId, name, name), label: name.split('/')[1]!, createdAt: '' }));
  }

  /** Gera as opções de arte (uma imagem por prompt). Ficam na pasta do projeto; o pacote só leva a escolhida. */
  async generateArt(jobId: string, projectId: string, prompts: string[], options: { confirmOverBudget?: boolean; includeTitle?: boolean } = {}) {
    const clean = prompts.map((p) => String(p ?? '').trim().slice(0, 4000)).filter(Boolean).slice(0, 3);
    const brief = await this.artBrief(projectId);
    if (clean.length === 0) throw new Error(tx('Informe ao menos um prompt de arte.', 'Enter at least one art prompt.'));
    const est = await this.estimateArt(clean.length);
    await this.guardBudget(est, options.confirmOverBudget ?? false);
    return this.job(jobId, async (signal) => {
      const ip = await this.imageProvider();
      const batch = newGuid().slice(0, 8);
      const out: { name: string; url: string; label: string; createdAt: string }[] = [];
      for (const [i, prompt] of clean.entries()) {
        this.progress(jobId, 'image', tx(`Gerando arte ${i + 1} de ${clean.length}…`, `Generating art ${i + 1} of ${clean.length}…`));
        try {
          const img = await ip.provider.generate({ model: ip.model, prompt: finalizeArtPrompt(prompt, brief, { includeTitle: options.includeTitle === true }), size: ip.size, aspectRatio: '16:9' }, signal);
          const kind = sniffMedia(img.bytes).kind;
          if (kind !== 'png' && kind !== 'jpeg') throw new AiError('bad-output', tx('O provedor devolveu uma imagem em formato não suportado (o YARG aceita PNG ou JPEG).', 'The provider returned an image in an unsupported format (YARG accepts PNG or JPEG).'));
          const name = `${ART_DIR}/${batch}-${i + 1}.${kind === 'png' ? 'png' : 'jpg'}`;
          await this.host.setProjectMedia(projectId, name, img.bytes);
          await this.log({ kind: 'image', ...(await this.usageDTO(ip.id, ip.model, { inputTokens: 0, outputTokens: 0, webSearches: 0 }, 1)), ok: true, error: null });
          out.push({ name, url: this.host.mediaUrl(projectId, name, name), label: tx(`Opção ${i + 1}`, `Option ${i + 1}`), createdAt: new Date().toISOString() });
        } catch (e) {
          await this.log({ kind: 'image', provider: ip.id, model: ip.model, inputTokens: 0, outputTokens: 0, webSearches: 0, images: 0, usd: null, ok: false, error: e instanceof AiError ? e.code : 'provider' });
          throw e;
        }
      }
      this.progress(jobId, 'done', 'Artes prontas.');
      return out;
    });
  }

  /** Usa uma opção gerada como fundo da campanha (mesmo caminho do "Escolher imagem"). */
  async chooseArt(projectId: string, name: string, readMedia: (projectId: string, name: string) => Promise<Uint8Array>): Promise<void> {
    if (!ART_RE.test(name)) throw new Error(tx('Arte inválida.', 'Invalid art.'));
    await this.host.setBackground(projectId, await readMedia(projectId, name));
  }

  async deleteArt(projectId: string, name: string): Promise<void> {
    if (!ART_RE.test(name)) throw new Error(tx('Arte inválida.', 'Invalid art.'));
    await this.host.setProjectMedia(projectId, name, null);
  }
}

function validateSettings(s: AiSettings): void {
  if (s.text.provider !== null && !TEXT_PROVIDERS.includes(s.text.provider)) throw new Error(tx('Provedor de texto inválido.', 'Invalid text provider.'));
  if (s.image.provider !== null && !IMAGE_PROVIDERS.includes(s.image.provider)) throw new Error(tx('Provedor de imagem inválido.', 'Invalid image provider.'));
  if (!['fast', 'smart', 'deep'].includes(s.contextMode)) throw new Error(tx('Modo de contexto inválido.', 'Invalid context mode.'));
  if (!/^\d{3,4}x\d{3,4}$/.test(s.image.size)) throw new Error(tx('Tamanho de imagem inválido (ex.: 1536x1024).', 'Invalid image size (e.g. 1536x1024).'));
  for (const k of ['smart', 'deep'] as const) {
    const v = s.webSearchMaxUses[k];
    if (!Number.isInteger(v) || v < 1 || v > 30) throw new Error(tx('Número de buscas web deve ser entre 1 e 30.', 'Number of web searches must be between 1 and 30.'));
  }
  if (s.maxUsdPerRun !== null && !(s.maxUsdPerRun > 0 && s.maxUsdPerRun <= 100)) throw new Error(tx('Limite de custo deve ser entre 0 e 100 dólares (ou sem limite).', 'Cost limit must be between 0 and 100 dollars (or no limit).'));
  for (const m of Object.values(s.text.models).concat(Object.values(s.image.models))) {
    if (m !== undefined && !/^[A-Za-z0-9._:/@-]{1,120}$/.test(m)) throw new Error(tx(`Nome de modelo inválido: ${m}`, `Invalid model name: ${m}`));
  }
  for (const p of s.prices) {
    if (!p.model || !p.userDefined) throw new Error(tx('Preço inválido.', 'Invalid price.'));
    for (const v of [p.inputPerMTok, p.outputPerMTok, p.perImage, p.perWebSearch]) if (v !== undefined && !(v >= 0 && v < 10000)) throw new Error(tx('Preço inválido.', 'Invalid price.'));
  }
  if (!s.language.trim() || s.language.length > 60) throw new Error(tx('Idioma inválido.', 'Invalid language.'));
}

export { emptyDossierContent };
