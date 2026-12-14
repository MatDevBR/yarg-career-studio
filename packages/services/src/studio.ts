/**
 * Fachada da aplicação. Dona do estado; a interface só envia comandos e recebe view models.
 * Nada aqui escreve nas pastas do YARG (o @ycs/host recusa).
 */
import { basename, dirname, extname, join } from 'node:path';
import { existsSync } from 'node:fs';
import { readFile, rm, stat } from 'node:fs/promises';
import {
  addSong,
  addTier,

  findSong,
  moveSong,
  moveTier,
  proposeSourceFixes,
  compareScanWithConfirmed,
  readPresetFile,
  removeSong,
  removeTier,
  setCampaignFields,
  setSongDescription,
  setSongIdentity,
  setTierFields,
  sniffMedia,
  str,
  tiersOf,
  writePresetZip,
  withProvisional,
  wantFromTemplateSong,
  wantFromTuple,
  originHintsFor,
  allSongs,
  identityOf,
  songDisplayName,
  TARGET_INSTRUMENTS,
  activeHints,
  buildChartHints,
  hintSongsOf,
  parseChartHints,
  storeHints,
  ChartHintsError,
  CHART_HINTS_MAX_BYTES,
  CHART_HINTS_SUFFIX,
  type ChartHint,
  type ParsedChartHints,
  type ChartWant,
  type TargetInstrument,
  type CareerPresetDoc,
  type LibrarySnapshot,
  type SongIdentity,
} from '@ycs/core';
import { readBytes, writeFileAtomic } from '@ycs/host';
import { AppPaths, ensureDir, readJsonFile, writeJsonFile } from './store.ts';
import { LibraryStore, MappingStore, ReferenceStore, ScanStore } from './libraryStores.ts';
import { ProjectStore, type ProjectSession } from './projectStore.ts';
import { analyzePackage, buildLibraryVM, buildProjectVM, buildSummary, type VMContext } from './viewModel.ts';
import type { EditorCommand, ExportResult, LibraryDTO, LibrarySyncResult, NewProjectInput, ProjectSummary, ProjectVM, ScanInfoDTO } from './api.ts';
import { AiService } from './ai/aiService.ts';
import { NoSecretStore, type SecretStore } from './ai/secrets.ts';
import { realProviders, type ProviderFactory } from './ai/providers/index.ts';
import { AI_LANGUAGE_DEFAULT, getLocale, isLocale, setLocale, tx, type Locale } from '@ycs/core';
import { prepareDataDir, type PrepareDataOptions, type PrepareDataReport } from './migrations.ts';
import { normalizeUpdatePrefs, type UpdatePrefs } from './update/policy.ts';
import { CatalogService, type CoverArtProvider } from './catalog/catalogService.ts';
import type { GameCareerInput } from './catalog/catalogApi.ts';
import { CoverSearchService } from './catalog/coverSearch.ts';
import type { FetchLike } from './catalog/steamGridDb.ts';
import { SourcesService } from './sources/sourcesService.ts';
import type { PostFetch } from './sources/provider.ts';
import type { GetFetch } from './sources/installer.ts';
import type { SongTargetInput } from './sources/sourcesApi.ts';

export interface StudioOptions {
  mediaUrl?: (projectId: string, name: string, version: string) => string;
  /** Ambiente usado para achar as pastas do YARG (padrão: process.env). */
  yargEnv?: NodeJS.ProcessEnv;
  /** Armazenamento seguro das chaves de API (desktop: safeStorage). Sem ele, o modo IA não guarda chaves. */
  secrets?: SecretStore;
  /** Fábrica de provedores de IA (testes/captura injetam provedores falsos). */
  aiProviders?: ProviderFactory;
  /** Idioma usado quando o usuário ainda não escolheu (desktop: o idioma do Windows). */
  defaultLocale?: Locale;
  /**
   * Guarda da pasta de dados (desktop): versão dos dados, backup automático na troca de versão do
   * app e migrações. Sem ele (testes, CLI), a pasta é usada como está.
   */
  dataGuard?: Omit<PrepareDataOptions, 'now'>;
  /** Pasta dos templates embutidos do Game Careers (desktop: resources/catalog/games). */
  catalogDir?: string | null;
  /** Provedores de capa extras (ex.: um serviço externo no futuro). O local vem sempre primeiro. */
  coverProviders?: CoverArtProvider[];
  /** fetch usado na busca de capas do SteamGridDB (testes/captura injetam um simulado). */
  coverFetch?: FetchLike;
  /** Versão do app (User-Agent das fontes de charts). Padrão: a do guarda de dados. */
  appVersion?: string;
  /** fetch da API e dos arquivos das fontes de charts (testes/captura injetam simulados). */
  sourcesApiFetch?: PostFetch;
  sourcesFileFetch?: GetFetch;
  /** Avisado quando a fila de downloads ou as instalações mudam. */
  onSourcesChange?: () => void;
  /** Rede simulada nas fontes de charts (modo de captura). */
  sourcesFake?: boolean;
}

/** Preferências gerais do app (app-settings.json na pasta de dados). */
export interface AppSettings {
  locale: Locale;
  updates: UpdatePrefs;
}

export const MEDIA_SCHEME = 'ycs-media';
const coverUrl = (templateId: string, version: string) => `${MEDIA_SCHEME}://catalog/${templateId}?v=${encodeURIComponent(version)}`;
const defaultMediaUrl = (projectId: string, name: string, version: string) =>
  `${MEDIA_SCHEME}://project/${projectId}/${encodeURIComponent(name)}?v=${encodeURIComponent(version)}`;

export class Studio {
  readonly paths: AppPaths;
  readonly projects: ProjectStore;
  readonly library: LibraryStore;
  readonly references: ReferenceStore;
  readonly mappings: MappingStore;
  readonly scan: ScanStore;
  readonly ai: AiService;
  readonly catalog: CatalogService;
  /** Busca de capas no SteamGridDB (chave do usuário; nada é aplicado sem escolha). */
  readonly covers: CoverSearchService;
  /** Busca e instalação de charts (Chorus Encore); nada é baixado sem pedido explícito. */
  readonly sources: SourcesService;
  private readonly mediaUrl: StudioOptions['mediaUrl'];
  /** Conteúdo bruto de app-settings.json (campos desconhecidos são preservados ao gravar). */
  private settingsRaw: Record<string, unknown> = {};
  /** Resultado do guarda de dados na abertura (null sem dataGuard). */
  dataReport: PrepareDataReport | null = null;

  private constructor(root: string, options: StudioOptions) {
    this.paths = new AppPaths(root);
    this.projects = new ProjectStore(this.paths);
    this.library = new LibraryStore(this.paths);
    this.references = new ReferenceStore(this.paths);
    this.mappings = new MappingStore(this.paths);
    this.scan = new ScanStore(this.paths, options.yargEnv);
    this.mediaUrl = options.mediaUrl ?? defaultMediaUrl;
    const secrets = options.secrets ?? new NoSecretStore();
    this.ai = new AiService(root, secrets, options.aiProviders ?? realProviders, {
      library: () => this.library.snapshot,
      refs: () => [...this.references.all(), ...this.scan.refs()],
      mappings: () => this.mappings.all(),
      createProject: async (doc, origin) => (await this.projects.createFromDoc(doc, { kind: 'ai', ...origin })).meta.id,
      setProjectMedia: async (id, name, bytes) => this.projects.setMedia(await this.projects.get(id), name, bytes),
      listProjectMedia: async (id) => [...(await this.projects.get(id)).media.keys()],
      mediaUrl: (id, name, version) => this.mediaUrl!(id, name, version),
      setBackground: async (id, bytes) => {
        await this.setBackgroundBytes(id, bytes);
      },
      projectInfo: async (id) => {
        const vm = await this.getProject(id);
        return {
          name: vm.campaign.name,
          title: vm.campaign.title,
          description: vm.campaign.description,
          tiers: vm.tiers.map((t) => ({ name: t.name, isBonus: t.isBonus, songs: t.songs.map((s) => ({ artist: s.artist, libraryKeys: s.libraryKeys })) })),
        };
      },
    });
    this.sources = new SourcesService(root, {
      appVersion: options.appVersion ?? options.dataGuard?.appVersion ?? 'dev',
      library: () => this.library.snapshot,
      songFolders: () => this.scan.effectiveFolders(),
      ...(options.sourcesFake ? { fake: true } : {}),
      ...(options.sourcesApiFetch ? { apiFetch: options.sourcesApiFetch } : {}),
      ...(options.sourcesFileFetch ? { fileFetch: options.sourcesFileFetch } : {}),
      ...(options.onSourcesChange ? { onChange: options.onSourcesChange } : {}),
    });
    this.catalog = new CatalogService(root, options.catalogDir ?? null, {
      library: () => this.libraryWithInstalls(),
      refs: () => [...this.references.all(), ...this.scan.refs(), ...this.sources.refs()],
      mappings: () => this.mappings.all(),
      createProject: async (doc, origin) => (await this.projects.createFromDoc(doc, { kind: 'game', ...origin })).meta.id,
      setBackground: async (id, bytes) => {
        await this.setBackgroundBytes(id, bytes);
      },
      coverUrl,
    }, options.coverProviders ?? []);
    this.covers = new CoverSearchService(secrets, this.catalog, options.coverFetch);
  }

  static async open(root: string, options: StudioOptions = {}): Promise<Studio> {
    const s = new Studio(root, options);
    // Idioma antes de qualquer mensagem: o escolhido pelo usuário, senão o padrão do sistema.
    const saved = await readJsonFile<Record<string, unknown>>(join(root, 'app-settings.json'));
    s.settingsRaw = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    setLocale(isLocale(s.settingsRaw['locale']) ? s.settingsRaw['locale'] : (options.defaultLocale ?? 'pt-BR'));
    // Versão dos dados + backup antes de qualquer leitura/escrita dos stores.
    if (options.dataGuard) s.dataReport = await prepareDataDir(root, options.dataGuard);
    await ensureDir(root);
    await Promise.all([s.library.load(), s.references.load(), s.mappings.load(), s.scan.load(), s.catalog.load(), s.sources.load()]);
    // songs.json acompanhado que mudou com o app fechado (melhor esforço; só leitura do arquivo).
    await s.syncLibrary().catch(() => null);
    // Biblioteca já carregada e nunca escaneada: identifica as Sources (leitura apenas).
    if (s.library.snapshot && !s.scan.result && s.scan.effectiveFolders().length > 0) {
      try {
        await s.scan.run();
      } catch {
        /* pastas inacessíveis: o usuário escaneia pela Biblioteca */
      }
    }
    return s;
  }

  /** songs.json + charts instaladas pelo app que o YARG ainda não exportou (provisórias). */
  libraryWithInstalls(): LibrarySnapshot | null {
    const lib = this.library.snapshot;
    return lib ? withProvisional(lib, this.sources.installs()) : null;
  }

  /** Monta o pedido de busca de charts a partir de uma música de template ou de projeto. */
  async sourcesWant(target: SongTargetInput): Promise<ChartWant> {
    const instrument = target?.instrument;
    if (!(TARGET_INSTRUMENTS as readonly string[]).includes(instrument)) throw new Error(tx('Instrumento inválido.', 'Invalid instrument.'));
    if (target.kind === 'template') {
      const { template, song } = this.catalog.templateSong(String(target.templateId), String(target.songId));
      return wantFromTemplateSong(song, instrument as TargetInstrument, originHintsFor(template));
    }
    if (target.kind === 'project') {
      const s = await this.projects.get(String(target.projectId));
      const loc = allSongs(s.doc.raw).find((l) => String(l.song['Id'] ?? '') === String(target.entryId));
      if (!loc) throw new Error(tx('Música não encontrada no projeto.', 'Song not found in the project.'));
      const id = identityOf(loc.song);
      if (id?.Identifier === 'SongTuple') return wantFromTuple(id.SongTuple, instrument as TargetInstrument);
      return wantFromTuple({ Artist: '', Title: songDisplayName(loc.song) }, instrument as TargetInstrument);
    }
    throw new Error(tx('Música inválida.', 'Invalid song.'));
  }

  // ------------------------------------------------------------ preferências gerais

  private get appSettingsFile(): string {
    return join(this.paths.root, 'app-settings.json');
  }

  appSettings(): AppSettings {
    return { locale: getLocale(), updates: normalizeUpdatePrefs(this.settingsRaw['updates']) };
  }

  /** Grava app-settings.json mesclando com o que já existe (nunca descarta campos de outras versões). */
  private async saveAppSettings(patch: Record<string, unknown>): Promise<void> {
    this.settingsRaw = { ...this.settingsRaw, ...patch };
    await writeJsonFile(this.appSettingsFile, this.settingsRaw);
  }

  async setUpdatePrefs(patch: Partial<UpdatePrefs>): Promise<AppSettings> {
    const current = normalizeUpdatePrefs(this.settingsRaw['updates']);
    const raw = this.settingsRaw['updates'] && typeof this.settingsRaw['updates'] === 'object' ? (this.settingsRaw['updates'] as Record<string, unknown>) : {};
    await this.saveAppSettings({ updates: { ...raw, ...current, ...patch } });
    return this.appSettings();
  }

  /**
   * Troca o idioma do app e grava a escolha. O idioma dos textos da IA acompanha a troca só
   * se ainda estiver no padrão do idioma anterior (um valor escolhido pelo usuário é mantido).
   */
  async setLocale(locale: Locale): Promise<AppSettings> {
    if (!isLocale(locale)) throw new Error(tx('Idioma não suportado.', 'Unsupported language.'));
    const previous = getLocale();
    setLocale(locale);
    await this.saveAppSettings({ locale });
    const ai = await this.ai.settings();
    if (previous !== locale && ai.language === AI_LANGUAGE_DEFAULT[previous]) await this.ai.saveSettings({ language: AI_LANGUAGE_DEFAULT[locale] });
    return this.appSettings();
  }

  private scanInfo(): ScanInfoDTO {
    const r = this.scan.result;
    const confirmed = this.references.all();
    return {
      folders: this.scan.effectiveFolders(),
      foldersFromYarg: this.scan.folders === null,
      last: r
        ? { scannedAt: r.scannedAt, songs: r.songs.length, stats: r.stats, errors: r.errors.slice(0, 20), errorCount: r.errors.length }
        : null,
      agreement: r && confirmed.length > 0 ? compareScanWithConfirmed(r.songs, confirmed) : null,
    };
  }

  /** Projetos enxergam as charts instaladas pelo app (provisórias); a tela Biblioteca, só o songs.json. */
  private ctx(withInstalls = true): VMContext {
    return {
      scan: this.scanInfo(),
      library: withInstalls ? this.libraryWithInstalls() : this.library.snapshot,
      libraryMeta: this.library.meta,
      refs: [...this.references.all(), ...this.scan.refs(), ...(withInstalls ? this.sources.refs() : [])],
      references: this.references.list(),
      mappings: this.mappings.all(),
      mediaUrl: this.mediaUrl!,
    };
  }

  // ------------------------------------------------------------ projetos

  async listProjects(): Promise<ProjectSummary[]> {
    const ctx = this.ctx();
    const out: ProjectSummary[] = [];
    for (const id of await this.projects.listIds()) {
      try {
        out.push(buildSummary(await this.projects.get(id), ctx));
      } catch {
        /* projeto ilegível: não derruba a estante */
      }
    }
    for (const p of out) {
      p.sharedPresetIdWith = out.filter((o) => o.id !== p.id && o.presetId.toLowerCase() === p.presetId.toLowerCase()).map((o) => o.id);
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getProject(id: string): Promise<ProjectVM> {
    return buildProjectVM(await this.projects.get(id), this.ctx());
  }

  async createProject(input: NewProjectInput): Promise<ProjectVM> {
    if (!input.name.trim()) throw new Error(tx('Dê um nome ao jogo.', 'Give the game a name.'));
    const s = await this.projects.create({ ...input, name: input.name.trim() });
    return buildProjectVM(s, this.ctx());
  }

  async importPreset(filePath: string): Promise<ProjectVM> {
    const s = await this.projects.importPreset(filePath);
    // Dicas de charts que vieram junto ("<campanha>.chart-sources.json" na mesma pasta), se houver.
    // Melhor esforço: um arquivo ruim não impede a importação; dá para carregar de novo na Revisão.
    const hintsPath = Studio.chartHintsPathFor(filePath);
    if (existsSync(hintsPath)) await this.attachChartHints(s, hintsPath).catch(() => null);
    return buildProjectVM(s, this.ctx());
  }

  /** "Minha campanha.preset" → "Minha campanha.chart-sources.json" (mesma pasta). */
  static chartHintsPathFor(presetPath: string): string {
    return join(dirname(presetPath), basename(presetPath, extname(presetPath)) + CHART_HINTS_SUFFIX);
  }

  private async readChartHints(path: string): Promise<ParsedChartHints> {
    if ((await stat(path)).size > CHART_HINTS_MAX_BYTES) throw new ChartHintsError(tx('O arquivo de dicas é grande demais.', 'The chart hints file is too large.'));
    return parseChartHints(await readFile(path, 'utf8'));
  }

  private async attachChartHints(s: ProjectSession, path: string): Promise<{ loaded: number; skipped: number }> {
    const parsed = await this.readChartHints(path);
    const presetId = str(s.doc.raw, 'Id');
    if (parsed.file.presetId && presetId && parsed.file.presetId.toLowerCase() !== presetId.toLowerCase())
      throw new ChartHintsError(tx('Este arquivo de dicas é de outra campanha (o Id não confere).', 'This chart hints file belongs to another campaign (the Id does not match).'));
    const stored = storeHints(parsed.file, hintSongsOf(s.doc.raw));
    const replaced = new Set(stored.map((h) => h.hint.entryId));
    s.meta.chartHints = [...(s.meta.chartHints ?? []).filter((h) => !replaced.has(h.hint.entryId)), ...stored];
    await this.projects.save(s);
    return { loaded: stored.length, skipped: parsed.skipped + parsed.file.songs.length - stored.length };
  }

  /** Carrega um arquivo de dicas de charts para um projeto já importado. */
  async loadChartHints(projectId: string, filePath: string): Promise<{ vm: ProjectVM; loaded: number; skipped: number }> {
    const s = await this.projects.get(projectId);
    const r = await this.attachChartHints(s, filePath);
    return { vm: buildProjectVM(s, this.ctx()), ...r };
  }

  /** Nome que vira a subpasta das charts: o título do jogo (Carreiras de jogos) ou o nome da campanha. */
  async sourcesCampaign(target: SongTargetInput | null | undefined): Promise<string | null> {
    try {
      if (target?.kind === 'template') return this.catalog.templateSong(String(target.templateId), String(target.songId)).template.game.title || null;
      if (target?.kind === 'project') {
        const s = await this.projects.get(String(target.projectId));
        return str(s.doc.raw, 'Name') || null;
      }
    } catch {
      /* alvo inválido: instala na pasta de destino */
    }
    return null;
  }

  /** Dica da campanha compartilhada para uma música do projeto (ou null). */
  async sourcesHint(target: SongTargetInput): Promise<ChartHint | null> {
    if (target?.kind !== 'project') return null;
    const s = await this.projects.get(String(target.projectId));
    return activeHints(s.meta.chartHints, hintSongsOf(s.doc.raw)).get(String(target.entryId)) ?? null;
  }

  async duplicateProject(id: string, name?: string): Promise<ProjectSummary> {
    const src = await this.projects.get(id);
    const s = await this.projects.duplicate(id, name ?? `${str(src.doc.raw, 'Name') ?? tx('Campanha', 'Campaign')}${tx(' (cópia)', ' (copy)')}`);
    return buildSummary(s, this.ctx());
  }

  async deleteProject(id: string): Promise<void> {
    await this.projects.delete(id);
  }

  async undo(id: string): Promise<ProjectVM> {
    const s = await this.projects.get(id);
    await this.projects.undo(s);
    return buildProjectVM(s, this.ctx());
  }

  async redo(id: string): Promise<ProjectVM> {
    const s = await this.projects.get(id);
    await this.projects.redo(s);
    return buildProjectVM(s, this.ctx());
  }

  async command(id: string, cmd: EditorCommand): Promise<ProjectVM> {
    const s = await this.projects.get(id);
    const next = await this.apply(s, cmd);
    if (next !== s.doc) await this.projects.commit(s, next);
    return buildProjectVM(s, this.ctx());
  }

  private async remember(chartKey: string | undefined, identity: SongIdentity): Promise<void> {
    if (!chartKey) return;
    await this.mappings.set({ chartKey, identity, provenance: { kind: 'user-manual', note: tx('Escolhido no editor do Career Studio.', 'Chosen in the Career Studio editor.') } });
  }

  private async apply(s: ProjectSession, cmd: EditorCommand): Promise<CareerPresetDoc> {
    const doc = s.doc;
    switch (cmd.type) {
      case 'setCampaign':
        return setCampaignFields(doc, cmd.fields);
      case 'setTier':
        return setTierFields(doc, cmd.tierId, cmd.fields as never);
      case 'addTier':
        return addTier(doc, { Name: cmd.name || tx('Novo capítulo', 'New chapter') }, cmd.atIndex).doc;
      case 'removeTier':
        return removeTier(doc, cmd.tierId);
      case 'moveTier':
        return moveTier(doc, cmd.tierId, cmd.toIndex);
      case 'addSong': {
        validateIdentityShape(cmd.identity);
        await this.remember(cmd.rememberForChart, cmd.identity);
        const opts = { ...(cmd.description !== undefined ? { description: cmd.description } : {}), ...(cmd.index !== undefined ? { index: cmd.index } : {}) };
        return addSong(doc, cmd.tierId, cmd.identity, opts).doc;
      }
      case 'setSongIdentity': {
        validateIdentityShape(cmd.identity);
        await this.remember(cmd.rememberForChart, cmd.identity);
        let next = setSongIdentity(doc, cmd.entryId, cmd.identity);
        // Mantém Description coerente quando ela era só o título anterior.
        const before = findSong(doc.raw, cmd.entryId)?.song;
        const prevTitle = before && typeof (before['SongTuple'] as Record<string, unknown> | null)?.['Title'] === 'string' ? (before['SongTuple'] as Record<string, string>)['Title'] : null;
        if (cmd.identity.Identifier === 'SongTuple' && before?.['Description'] === prevTitle && prevTitle !== cmd.identity.SongTuple.Title) {
          next = setSongDescription(next, cmd.entryId, cmd.identity.SongTuple.Title);
        }
        return next;
      }
      case 'setSongDescription':
        return setSongDescription(doc, cmd.entryId, cmd.description);
      case 'removeSong':
        return removeSong(doc, cmd.entryId);
      case 'moveSong':
        return moveSong(doc, cmd.entryId, cmd.toTierId, cmd.toIndex);
      case 'applyCriteria': {
        let next = doc;
        for (const v of cmd.values) {
          if (!Number.isInteger(v.criteria) || v.criteria < 0) throw new Error(tx('Requisito deve ser inteiro ≥ 0.', 'Requirement must be an integer ≥ 0.'));
          next = setTierFields(next, v.tierId, { UnlockCriteria: v.criteria });
        }
        return next;
      }
      case 'applySourceFixes': {
        const wanted = new Set(cmd.entryIds);
        let next = doc;
        for (const p of proposeSourceFixes(doc, [...this.references.all(), ...this.scan.refs()]).proposals) {
          if (!wanted.has(p.songEntryId)) continue;
          const song = findSong(next.raw, p.songEntryId)!.song;
          const t = song['SongTuple'] as Record<string, string>;
          next = setSongIdentity(next, p.songEntryId, { Identifier: 'SongTuple', SongTuple: { Artist: t['Artist']!, Title: t['Title']!, Source: p.to, Charter: t['Charter']! } });
        }
        return next;
      }
    }
  }

  /** Define a imagem de fundo do menu da carreira (copiada para o projeto). Não entra no desfazer. */
  async setBackground(id: string, filePath: string): Promise<ProjectVM> {
    return this.setBackgroundBytes(id, await readBytes(filePath));
  }

  async setBackgroundBytes(id: string, bytes: Uint8Array): Promise<ProjectVM> {
    const s = await this.projects.get(id);
    const info = sniffMedia(bytes);
    if (info.kind === 'unknown') throw new Error(tx('A imagem precisa ser PNG ou JPEG.', 'The image must be PNG or JPEG.'));
    const name = info.kind === 'png' ? 'background.png' : 'background.jpg';
    const prev = str(s.doc.raw, 'BackgroundImageName');
    await this.projects.setMedia(s, name, bytes);
    if (prev && prev !== name && !s.meta.preservedEntries.includes(prev)) await this.projects.setMedia(s, prev, null);
    if (prev !== name) await this.projects.commit(s, setCampaignFields(s.doc, { BackgroundImageName: name }));
    else await this.projects.save(s);
    return buildProjectVM(s, this.ctx());
  }

  async removeBackground(id: string): Promise<ProjectVM> {
    const s = await this.projects.get(id);
    const prev = str(s.doc.raw, 'BackgroundImageName');
    if (prev) {
      await this.projects.commit(s, setCampaignFields(s.doc, { BackgroundImageName: null }));
    }
    return buildProjectVM(s, this.ctx());
  }

  // ------------------------------------------------------------ modo IA (wrappers que devolvem view models)

  async aiCreateFromDraft(draftId: string, plan: unknown, starsPerSong: number): Promise<ProjectVM> {
    return this.getProject(await this.ai.createFromDraft(draftId, plan, starsPerSong));
  }

  async aiChooseArt(projectId: string, name: string): Promise<ProjectVM> {
    await this.ai.chooseArt(projectId, name, async (pid, n) => {
      const bytes = (await this.projects.get(pid)).media.get(n);
      if (!bytes) throw new Error(tx('Arte não encontrada no projeto.', 'Art not found in the project.'));
      return bytes;
    });
    return this.getProject(projectId);
  }

  // ------------------------------------------------------------ Game Careers

  /** Cria a campanha a partir do template (projeto novo) e devolve o view model. */
  async catalogCreate(input: GameCareerInput): Promise<ProjectVM> {
    return this.getProject(await this.catalog.create(input));
  }

  mediaPath(projectId: string, name: string): string | null {
    return this.projects.mediaPath(projectId, name);
  }

  // ------------------------------------------------------------ exportação

  private buildPackageBytes(s: ProjectSession): Uint8Array {
    const media = new Map<string, Uint8Array>();
    const add = (name: unknown) => {
      if (typeof name === 'string' && s.media.has(name) && !media.has(name)) media.set(name, s.media.get(name)!);
    };
    add(s.doc.raw['BackgroundImageName']);
    for (const t of tiersOf(s.doc.raw)) add(t['MediaFilename']);
    for (const n of s.meta.preservedEntries) add(n);
    return writePresetZip({ doc: s.doc, container: 'zip', presetEntry: null, otherEntries: [] }, { media });
  }

  async exportProject(id: string, outPath: string, options: { draft?: boolean; overwrite?: boolean; hints?: boolean } = {}): Promise<ExportResult> {
    const s = await this.projects.get(id);
    if (extname(outPath).toLowerCase() !== '.preset') throw new Error(tx('O arquivo de saída deve ter extensão .preset.', 'The output file must have the .preset extension.'));
    const bytes = this.buildPackageBytes(s);
    const check = readPresetFile(bytes, 'export.preset'); // relê o que será gravado
    // Mesmo contexto da Revisão (songs.json + charts instaladas pelo app + todas as evidências).
    const ready = analyzePackage(check, this.ctx(), { allowDraft: options.draft ?? false }).readiness;
    const presetId = str(check.doc.raw, 'Id');
    if (!ready.canExport) return { ok: false, path: null, blockers: ready.blockers, warnings: ready.warnings, presetId, draft: ready.isDraft, hints: { path: null, count: 0 } };
    await writeFileAtomic(outPath, bytes, { overwrite: options.overwrite ?? false });
    s.meta.lastExport = { path: outPath, at: new Date().toISOString(), presetId: presetId ?? '', draft: ready.isDraft };
    await this.projects.save(s);
    const warnings = [...ready.warnings];
    let hints: ExportResult['hints'] = { path: null, count: 0 };
    if (options.hints !== false) {
      try {
        hints = await this.writeChartHints(s, outPath, presetId);
      } catch (e) {
        warnings.push(tx(`A campanha foi exportada, mas o arquivo de dicas de charts não: ${(e as Error).message}`, `The campaign was exported, but the chart hints file was not: ${(e as Error).message}`));
      }
    }
    return { ok: true, path: outPath, blockers: [], warnings, presetId, draft: ready.isDraft, hints };
  }

  /**
   * Grava "<campanha>.chart-sources.json" ao lado do .preset com as charts do Encore usadas (as
   * instaladas pelo app e as dicas recebidas). Sem dicas, apaga um arquivo antigo da MESMA campanha
   * para não deixar informação velha; nunca substitui um arquivo que não seja de dicas.
   */
  private async writeChartHints(s: ProjectSession, presetPath: string, presetId: string | null): Promise<ExportResult['hints']> {
    const path = Studio.chartHintsPathFor(presetPath);
    const file = buildChartHints(presetId, hintSongsOf(s.doc.raw), this.sources.installs(), s.meta.chartHints ?? []);
    let previous: ParsedChartHints | null = null;
    if (existsSync(path)) {
      try {
        previous = await this.readChartHints(path);
      } catch {
        throw new Error(tx(`já existe um arquivo com esse nome que não é de dicas (${path}).`, `a file with that name already exists and is not a hints file (${path}).`));
      }
    }
    if (!file.songs.length) {
      if (previous && (!previous.file.presetId || previous.file.presetId.toLowerCase() === (presetId ?? '').toLowerCase())) await rm(path, { force: true });
      return { path: null, count: 0 };
    }
    await writeFileAtomic(path, new TextEncoder().encode(JSON.stringify(file, null, 2) + '\n'), { overwrite: true });
    return { path, count: file.songs.length };
  }

  // ------------------------------------------------------------ biblioteca e referências

  getLibrary(): LibraryDTO {
    return buildLibraryVM(this.ctx(false));
  }

  async importLibrary(filePath: string): Promise<LibraryDTO> {
    await this.library.import(filePath);
    // Primeira vez: se as pastas do YARG forem encontradas, já calcula as Sources (somente leitura).
    if (!this.scan.result && this.scan.effectiveFolders().length > 0) {
      try {
        await this.scan.run();
      } catch {
        /* sem pastas acessíveis: o usuário escaneia depois */
      }
    }
    return this.getLibrary();
  }

  /**
   * Recarrega o songs.json acompanhado se ele mudou (o YARG salvou por cima). Quando muda e as
   * pastas já foram escaneadas antes, escaneia de novo para identificar as charts novas.
   */
  async syncLibrary(): Promise<LibrarySyncResult> {
    const before = new Set(this.library.snapshot?.entries.map((e) => e.key) ?? []);
    const status = await this.library.refreshFromSource();
    let added = 0;
    let removed = 0;
    if (status === 'updated') {
      const after = new Set(this.library.snapshot?.entries.map((e) => e.key) ?? []);
      for (const k of after) if (!before.has(k)) added++;
      for (const k of before) if (!after.has(k)) removed++;
      if (this.scan.result && this.scan.effectiveFolders().length > 0) {
        try {
          await this.scan.run();
        } catch {
          /* pastas inacessíveis: o resultado anterior continua */
        }
      }
    }
    return { status, added, removed, library: this.getLibrary() };
  }

  /** Para de acompanhar o songs.json (a biblioteca carregada continua). */
  async unlinkLibrarySource(): Promise<LibraryDTO> {
    await this.library.unlinkSource();
    return this.getLibrary();
  }

  /** Lê as pastas de músicas (somente leitura) e calcula Source/Charter como o YARG. */
  async scanSongs(folders?: string[]): Promise<LibraryDTO> {
    if (folders) await this.scan.setFolders(folders);
    await this.scan.run();
    return this.getLibrary();
  }

  async setScanFolders(folders: string[]): Promise<LibraryDTO> {
    await this.scan.setFolders(folders);
    return this.getLibrary();
  }

  async addReference(filePath: string): Promise<LibraryDTO> {
    await this.references.add(filePath);
    return this.getLibrary();
  }

  async removeReference(refId: string): Promise<LibraryDTO> {
    await this.references.remove(refId);
    return this.getLibrary();
  }
}

/** Rejeita identidades malformadas vindas da interface antes de tocar no documento. */
function validateIdentityShape(identity: SongIdentity): void {
  switch (identity?.Identifier) {
    case 'SongTuple': {
      const t = identity.SongTuple;
      for (const k of ['Artist', 'Title', 'Source', 'Charter'] as const) {
        if (typeof t?.[k] !== 'string') throw new Error(tx(`SongTuple.${k} inválido.`, `Invalid SongTuple.${k}.`));
      }
      return;
    }
    case 'ShortName':
      if (typeof identity.ShortName !== 'string' || !identity.ShortName) throw new Error(tx('ShortName inválido.', 'Invalid ShortName.'));
      return;
    case 'SongHash':
      if (typeof identity.SongHash !== 'string' || !/^[0-9a-fA-F]{40}$/.test(identity.SongHash)) throw new Error(tx('SongHash inválido.', 'Invalid SongHash.'));
      return;
    case 'SongId':
      if (typeof identity.SongId !== 'string') throw new Error(tx('SongId inválido.', 'Invalid SongId.'));
      return;
    default:
      throw new Error(tx('Identificação de música inválida.', 'Invalid song identification.'));
  }
}

