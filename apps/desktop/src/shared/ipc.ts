/** API exposta ao renderer (window.ycs). Só tipos — implementação no preload/main. */
import type {
  AiProgressEvent,
  AiSettings,
  AiStatusDTO,
  AiUsageEntry,
  ArtOptionDTO,
  ArtistChartDTO,
  ArtistSummary,
  BandDossier,
  ContextDepth,
  ContextMode,
  DossierSummary,
  EstimateDTO,
  PlanDraftDTO,
  PlanInput,
  PlanIssue,
  ProviderId,
  TestKeyResult,
  EditorCommand,
  ExportResult,
  LibraryDTO,
  LibrarySyncResult,
  NewProjectInput,
  ProjectSummary,
  ProjectVM,
  AppSettings,
  CatalogCheckDTO,
  CatalogDTO,
  CoverAutoFillDTO,
  CoverChoiceInput,
  CoverGameDTO,
  CoverOptionDTO,
  CoverSourceStatusDTO,
  GameCareerInput,
  GameDetailDTO,
  PlanPreviewDTO,
  TargetInstrument,
  ChartSearchDTO,
  ChartSearchInput,
  DownloadJobDTO,
  SongTargetInput,
  InstallDTO,
  SourcesSettings,
  SourcesStatusDTO,
  UndoOutcome,
} from '@ycs/services';
import type { AppInfo, UpdateState } from './update';

export type { AppInfo, UpdateState } from './update';

export interface InstalledInfo {
  channel: string;
  file: string;
}

export interface YcsApi {
  app: {
    settings(): Promise<AppSettings>;
    /** Grava o idioma; o renderer recarrega a janela em seguida. */
    setLocale(locale: AppSettings['locale']): Promise<AppSettings>;
    info(): Promise<AppInfo>;
    /** Abre a pasta de dados (caminho fixo, decidido pelo main) no Explorer. */
    openDataFolder(): Promise<void>;
  };
  updates: {
    state(): Promise<UpdateState>;
    /** Verificação manual (ignora "pular esta versão"). */
    check(): Promise<UpdateState>;
    download(): Promise<UpdateState>;
    /** now = reinicia e instala; on-quit = instala ao fechar o app. */
    install(mode: 'now' | 'on-quit'): Promise<UpdateState>;
    /** "Mais tarde": esconde o aviso até a próxima abertura. */
    postpone(): Promise<UpdateState>;
    skip(version: string): Promise<UpdateState>;
    setAutoCheck(enabled: boolean): Promise<UpdateState>;
    onState(listener: (s: UpdateState) => void): () => void;
  };
  projects: {
    list(): Promise<ProjectSummary[]>;
    get(id: string): Promise<ProjectVM>;
    create(input: NewProjectInput): Promise<ProjectVM>;
    importDialog(): Promise<ProjectVM | null>;
    command(id: string, cmd: EditorCommand): Promise<ProjectVM>;
    undo(id: string): Promise<ProjectVM>;
    redo(id: string): Promise<ProjectVM>;
    duplicate(id: string, name?: string): Promise<ProjectSummary>;
    remove(id: string): Promise<void>;
    backgroundDialog(id: string): Promise<ProjectVM | null>;
    removeBackground(id: string): Promise<ProjectVM>;
    /** `hints` (padrão true): grava também o arquivo de dicas de charts ao lado do .preset. */
    exportDialog(id: string, draft: boolean, hints?: boolean): Promise<ExportResult | null>;
    installed(id: string): Promise<InstalledInfo[]>;
    /** Carrega o arquivo de dicas de charts (.chart-sources.json) de uma campanha compartilhada. */
    chartHintsDialog(id: string): Promise<{ vm: ProjectVM; loaded: number; skipped: number } | null>;
  };
  /** Game Careers: catálogo local de templates (sem rede, sem IA). */
  catalog: {
    /** Relê os templates (embutidos + pasta do usuário). */
    list(): Promise<CatalogDTO>;
    detail(id: string): Promise<GameDetailDTO>;
    check(id: string, careerId: string, instrument: TargetInstrument): Promise<CatalogCheckDTO>;
    preview(input: GameCareerInput): Promise<PlanPreviewDTO>;
    /** Cria um projeto novo a partir do template (o template não muda). */
    create(input: GameCareerInput): Promise<ProjectVM>;
    missingDialog(input: GameCareerInput, format: 'txt' | 'csv'): Promise<{ path: string; count: number } | null>;
    coverDialog(id: string): Promise<GameDetailDTO | null>;
    removeCover(id: string): Promise<GameDetailDTO>;
    openUserFolder(): Promise<void>;
  };
  /** Capas do SteamGridDB (chave do usuário; a rede fica no main e a chave nunca chega aqui). */
  covers: {
    status(): Promise<CoverSourceStatusDTO>;
    setKey(key: string): Promise<CoverSourceStatusDTO>;
    removeKey(): Promise<CoverSourceStatusDTO>;
    test(): Promise<{ ok: boolean; error: string | null }>;
    search(term: string): Promise<CoverGameDTO[]>;
    grids(gameId: number): Promise<CoverOptionDTO[]>;
    /** Baixa a capa escolhida e grava como capa do jogo; devolve o detalhe atualizado. */
    apply(input: CoverChoiceInput): Promise<GameDetailDTO>;
    /** Liga/desliga a busca automática de capas para jogos sem capa. */
    setAuto(enabled: boolean): Promise<CoverSourceStatusDTO>;
    /** Busca automática agora (jogos sem capa; não troca capas existentes). */
    autoFill(): Promise<CoverAutoFillDTO>;
  };
  /**
   * Busca e instalação de charts (Chorus Encore). Desligado por padrão; a rede fica no main e o
   * renderer só manda identificadores (nenhuma URL de download sai daqui).
   */
  sources: {
    status(): Promise<SourcesStatusDTO>;
    saveSettings(patch: Partial<SourcesSettings>): Promise<SourcesStatusDTO>;
    /** Escolhe a pasta de destino num diálogo do sistema. */
    chooseDestDialog(): Promise<SourcesStatusDTO | null>;
    search(input: ChartSearchInput): Promise<ChartSearchDTO>;
    /** Enfileira a instalação de uma chart vista na última busca. */
    /** `target`: a música de onde veio a busca (define a subpasta da campanha). */
    install(chartId: number, target?: SongTargetInput): Promise<DownloadJobDTO[]>;
    jobs(): Promise<DownloadJobDTO[]>;
    cancel(jobId: string): Promise<DownloadJobDTO[]>;
    retry(jobId: string): Promise<DownloadJobDTO[]>;
    clearFinished(): Promise<DownloadJobDTO[]>;
    installs(): Promise<InstallDTO[]>;
    undo(installId: string): Promise<{ outcome: UndoOutcome; installs: InstallDTO[] }>;
    clearCache(): Promise<number>;
    /** Abre a página da chart no Encore (com confirmação). */
    openPage(chartId: number): Promise<void>;
    /** Copia o texto de busca e abre o RhythmVerse (com confirmação). */
    openRhythmVerse(copyText: string): Promise<void>;
    /** Fila de downloads mudou (main → renderer). */
    onJobs(listener: (jobs: DownloadJobDTO[]) => void): () => void;
  };
  library: {
    get(): Promise<LibraryDTO>;
    importDialog(): Promise<LibraryDTO | null>;
    addReferencesDialog(): Promise<LibraryDTO | null>;
    removeReference(refId: string): Promise<LibraryDTO>;
    scan(): Promise<LibraryDTO>;
    addScanFolderDialog(): Promise<LibraryDTO | null>;
    removeScanFolder(path: string): Promise<LibraryDTO>;
    /** Para de acompanhar o songs.json (a biblioteca carregada continua). */
    unlinkSource(): Promise<LibraryDTO>;
    /** O songs.json acompanhado mudou e foi recarregado (main → renderer). */
    onChanged(listener: (result: LibrarySyncResult) => void): () => void;
  };
  ai: {
    status(): Promise<AiStatusDTO>;
    setKey(provider: ProviderId, key: string): Promise<AiStatusDTO>;
    removeKey(provider: ProviderId): Promise<AiStatusDTO>;
    testKey(provider: ProviderId, kind: 'text' | 'image'): Promise<TestKeyResult>;
    saveSettings(patch: Partial<AiSettings>): Promise<AiStatusDTO>;
    usage(): Promise<AiUsageEntry[]>;
    artists(): Promise<ArtistSummary[]>;
    artistCharts(artist: string): Promise<ArtistChartDTO[]>;
    listDossiers(): Promise<DossierSummary[]>;
    getDossier(artist: string): Promise<BandDossier | null>;
    saveDossier(input: { artist: string; content: unknown }): Promise<BandDossier>;
    deleteDossier(artist: string): Promise<void>;
    estimateDossier(artist: string, mode: ContextDepth): Promise<EstimateDTO>;
    buildDossier(jobId: string, artist: string, mode: ContextDepth, confirmOverBudget: boolean): Promise<BandDossier>;
    estimatePlan(input: PlanInput): Promise<EstimateDTO>;
    planCampaign(jobId: string, input: PlanInput, confirmOverBudget: boolean): Promise<PlanDraftDTO>;
    validateDraft(draftId: string, plan: unknown): Promise<PlanIssue[]>;
    createFromDraft(draftId: string, plan: unknown, starsPerSong: number): Promise<ProjectVM>;
    estimateArt(count: number): Promise<EstimateDTO>;
    generateArt(jobId: string, projectId: string, prompts: string[], confirmOverBudget: boolean, includeTitle: boolean): Promise<ArtOptionDTO[]>;
    listArt(projectId: string): Promise<ArtOptionDTO[]>;
    chooseArt(projectId: string, name: string): Promise<ProjectVM>;
    deleteArt(projectId: string, name: string): Promise<void>;
    cancel(jobId: string): Promise<boolean>;
    // Modo copiar e colar (sem API): nenhum destes usa chave nem rede.
    chatDossierPrompt(artist: string, depth: ContextDepth): Promise<{ text: string; chars: number }>;
    importChatDossier(artist: string, depth: ContextDepth, text: string): Promise<BandDossier>;
    chatPlanPrompt(input: PlanInput): Promise<{ text: string; chars: number }>;
    draftFromChat(input: PlanInput, text: string): Promise<PlanDraftDTO>;
    finalArtPrompt(projectId: string, prompt: string, includeTitle: boolean): Promise<string>;
    artConcepts(projectId: string): Promise<{ label: string; prompt: string }[]>;
    onProgress(listener: (e: AiProgressEvent) => void): () => void;
  };
  shell: {
    showItem(path: string): Promise<void>;
    /** Abre um link http(s) no navegador do sistema, após confirmação. */
    openExternal(url: string): Promise<void>;
    /** Copia texto para a área de transferência (prompts do modo copiar e colar). */
    copyText(text: string): Promise<void>;
  };
}

/** Métodos permitidos no canal IPC (lista fechada). */
export const IPC_METHODS = [
  'app.settings',
  'app.setLocale',
  'app.info',
  'app.openDataFolder',
  'updates.state',
  'updates.check',
  'updates.download',
  'updates.install',
  'updates.postpone',
  'updates.skip',
  'updates.setAutoCheck',
  'projects.list',
  'projects.get',
  'projects.create',
  'projects.importDialog',
  'projects.command',
  'projects.undo',
  'projects.redo',
  'projects.duplicate',
  'projects.remove',
  'projects.backgroundDialog',
  'projects.removeBackground',
  'projects.exportDialog',
  'projects.chartHintsDialog',
  'projects.installed',
  'catalog.list',
  'catalog.detail',
  'catalog.check',
  'catalog.preview',
  'catalog.create',
  'catalog.missingDialog',
  'catalog.coverDialog',
  'catalog.removeCover',
  'catalog.openUserFolder',
  'covers.status',
  'covers.setKey',
  'covers.removeKey',
  'covers.test',
  'covers.search',
  'covers.grids',
  'covers.apply',
  'covers.setAuto',
  'covers.autoFill',
  'sources.status',
  'sources.saveSettings',
  'sources.chooseDestDialog',
  'sources.search',
  'sources.install',
  'sources.jobs',
  'sources.cancel',
  'sources.retry',
  'sources.clearFinished',
  'sources.installs',
  'sources.undo',
  'sources.clearCache',
  'sources.openPage',
  'sources.openRhythmVerse',
  'library.get',
  'library.importDialog',
  'library.addReferencesDialog',
  'library.removeReference',
  'library.scan',
  'library.addScanFolderDialog',
  'library.removeScanFolder',
  'library.unlinkSource',
  'ai.status',
  'ai.setKey',
  'ai.removeKey',
  'ai.testKey',
  'ai.saveSettings',
  'ai.usage',
  'ai.artists',
  'ai.artistCharts',
  'ai.listDossiers',
  'ai.getDossier',
  'ai.saveDossier',
  'ai.deleteDossier',
  'ai.estimateDossier',
  'ai.buildDossier',
  'ai.estimatePlan',
  'ai.planCampaign',
  'ai.validateDraft',
  'ai.createFromDraft',
  'ai.estimateArt',
  'ai.generateArt',
  'ai.listArt',
  'ai.chooseArt',
  'ai.deleteArt',
  'ai.cancel',
  'ai.chatDossierPrompt',
  'ai.importChatDossier',
  'ai.chatPlanPrompt',
  'ai.draftFromChat',
  'ai.finalArtPrompt',
  'ai.artConcepts',
  'shell.showItem',
  'shell.openExternal',
  'shell.copyText',
] as const;
export type IpcMethod = (typeof IPC_METHODS)[number];

export type IpcResult = { ok: true; value: unknown } | { ok: false; error: string; code?: string };
export const IPC_CHANNEL = 'ycs:invoke';
/** Canal só de saída (main → renderer) com o progresso das tarefas de IA. */
export const AI_PROGRESS_CHANNEL = 'ycs:ai-progress';
/** Canal só de saída (main → renderer) com o estado das atualizações. */
export const UPDATE_STATE_CHANNEL = 'ycs:update-state';

/** Canal só de saída (main → renderer) com a fila de downloads de charts. */
export const SOURCES_CHANNEL = 'ycs:sources';

/** Canal só de saída (main → renderer): o songs.json acompanhado foi recarregado. */
export const LIBRARY_CHANNEL = 'ycs:library';
