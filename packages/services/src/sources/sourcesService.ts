/**
 * Orquestra a busca e a aquisição de charts: busca no provedor → ranking (core) → "já tenho" →
 * fila de downloads → instalação → histórico. Nada é baixado sem um pedido explícito (`install`).
 *
 * - O recurso começa DESLIGADO; desligado, nenhum método faz rede.
 * - A interface só envia identificadores (chartId); a chart a baixar vem das buscas feitas aqui,
 *   então nenhuma URL vinda do renderer chega ao instalador.
 * - As instalações entram na biblioteca como entradas PROVISÓRIAS (`provisionalEntries`) até o
 *   songs.json reexportado trazer a mesma chart; a identidade vem do próprio .sng (`installReferences`).
 */
import { join, resolve, sep } from 'node:path';
import { existsSync, statSync } from 'node:fs';
import {
  installReferences,
  OwnedIndex,
  provisionalEntries,
  rankCharts,
  searchText,
  stripRichTextTags,
  targetDifficulties,
  tx,
  originLabel,
  preselect,
  hintRelation,
  campaignFolderName,
  type ChartHint,
  type ChartWant,
  type ConfirmedReference,
  type LibraryEntry,
  type LibrarySnapshot,
  type Ownership,
  type RankedChart,
  type RemoteChart,
  type SourceInstrument,
} from '@ycs/core';
import { readJsonFile, writeJsonFile, ensureDir } from '../store.ts';
import { EncoreProvider } from './encoreProvider.ts';
import { ChartSourceError, type PostFetch } from './provider.ts';
import { SearchCache } from './searchCache.ts';
import { ChartInstaller, InstallError, type GetFetch, type InstallRecord, type UndoOutcome } from './installer.ts';
import { DownloadQueue, type DownloadJob } from './downloadQueue.ts';
import { rhythmVerseLink } from './rhythmVerseLink.ts';
import { fakeEncore, type FakeEncore } from './sourcesFake.ts';
import type { ChartResultDTO, ChartSearchDTO, DownloadJobDTO, InstallDTO, SourcesSettings, SourcesStatusDTO } from './sourcesApi.ts';

export interface SourcesServiceOptions {
  appVersion: string;
  /** Biblioteca atual (songs.json), para "já tenho". */
  library: () => LibrarySnapshot | null;
  /** Pastas de músicas conhecidas (para sugerir e conferir o destino). */
  songFolders?: () => string[];
  apiFetch?: PostFetch;
  fileFetch?: GetFetch;
  /** Chamado quando a fila ou o histórico mudam (o desktop repassa à interface). */
  onChange?: () => void;
  retryDelayMs?: number;
  /** Rede simulada (modo de captura). */
  fake?: boolean;
  /** Raízes protegidas (testes); padrão: pastas de dados do YARG. */
  protectedRoots?: string[];
}

export interface SearchOutcome {
  query: string;
  found: number;
  ranked: (RankedChart & { owned: Ownership | null })[];
  excluded: { chart: RemoteChart; reason: string; owned: Ownership | null }[];
}

export const DEFAULT_SOURCES_SETTINGS: SourcesSettings = { enabled: false, destDir: null, noVideo: true, folderPerCampaign: true };

const MAX_KNOWN = 2000;

function sameOrInside(child: string, parent: string): boolean {
  const norm = (p: string) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  const c = norm(child);
  const p = norm(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
}

export class SourcesService {
  readonly provider: EncoreProvider;
  readonly installer: ChartInstaller;
  readonly queue: DownloadQueue;
  private readonly cache: SearchCache;
  private readonly fake: FakeEncore | null;
  private records: InstallRecord[] = [];
  private settings: SourcesSettings = { ...DEFAULT_SOURCES_SETTINGS };
  /** Charts vistas nas buscas desta sessão (chartId → chart), para instalar sem confiar no renderer. */
  private readonly known = new Map<number, RemoteChart>();
  private readonly opts: SourcesServiceOptions;
  /** Erro ao ler o histórico (ilegível): as instalações ficam bloqueadas até resolver. */
  historyError: string | null = null;

  constructor(
    readonly root: string,
    opts: SourcesServiceOptions,
  ) {
    const dir = join(root, 'sources');
    this.fake = opts.fake && !opts.apiFetch && !opts.fileFetch ? fakeEncore() : null;
    if (this.fake) opts = { ...opts, apiFetch: this.fake.apiFetch, fileFetch: this.fake.fileFetch };
    this.opts = opts;
    // No modo simulado o cache fica só na memória: os arquivos falsos só existem neste processo.
    this.cache = new SearchCache({ dir: this.fake ? null : join(dir, 'cache') });
    this.provider = new EncoreProvider({ appVersion: opts.appVersion, cache: this.cache, ...(opts.apiFetch ? { fetch: opts.apiFetch } : {}) });
    this.installer = new ChartInstaller({
      manifestPath: join(dir, 'installs.json'),
      userAgent: `YARG-Career-Studio/${opts.appVersion}`,
      ...(opts.fileFetch ? { fetch: opts.fileFetch } : {}),
      ...(opts.protectedRoots ? { protectedRoots: opts.protectedRoots } : {}),
    });
    let finished = 0;
    this.queue = new DownloadQueue(this.installer, {
      ...(opts.retryDelayMs !== undefined ? { retryDelayMs: opts.retryDelayMs } : {}),
      onChange: (jobs) => {
        const done = jobs.filter((j) => j.state === 'done').length;
        if (done !== finished) {
          finished = done;
          void this.load().then(() => this.opts.onChange?.());
        } else this.opts.onChange?.();
      },
    });
  }

  private get settingsFile(): string {
    return join(this.root, 'sources', 'settings.json');
  }

  async load(): Promise<void> {
    const saved = await readJsonFile<Partial<SourcesSettings>>(this.settingsFile).catch(() => null);
    this.settings = normalizeSettings(saved);
    try {
      this.records = await this.installer.list();
      this.historyError = null;
    } catch (e) {
      this.records = [];
      this.historyError = e instanceof InstallError ? e.message : String(e);
    }
  }

  // ------------------------------------------------------------ configurações

  status(): SourcesStatusDTO {
    const songFolders = this.opts.songFolders?.() ?? [];
    return {
      ...this.settings,
      songFolders,
      destWarning: this.destWarning(this.settings.destDir, songFolders),
      installs: this.installs().length,
      historyError: this.historyError,
      pausedUntil: this.provider.gate.pausedTill(),
      fake: !!this.opts.fake,
    };
  }

  async saveSettings(patch: Partial<SourcesSettings>): Promise<SourcesStatusDTO> {
    const next = normalizeSettings({ ...this.settings, ...patch });
    if (patch.destDir !== undefined && next.destDir) this.installer.checkDestination(next.destDir);
    this.settings = next;
    await ensureDir(join(this.root, 'sources'));
    await writeJsonFile(this.settingsFile, this.settings);
    return this.status();
  }

  private destWarning(dest: string | null, folders: string[]): string | null {
    if (!dest) return tx('Escolha a pasta onde as charts serão instaladas.', 'Choose the folder where charts will be installed.');
    try {
      this.installer.checkDestination(dest);
    } catch (e) {
      return (e as Error).message;
    }
    if (folders.length && !folders.some((f) => sameOrInside(dest, f)))
      return tx(
        'Essa pasta não está entre as pastas de músicas do YARG: o YARG não vai encontrar as charts instaladas nela até você adicioná-la no jogo.',
        'This folder is not one of YARG’s song folders: YARG will not find charts installed there until you add it in the game.',
      );
    return null;
  }

  private assertEnabled(): void {
    if (!this.settings.enabled)
      throw new ChartSourceError('bad-request', tx('A busca de charts está desativada. Ative em Configurações › Fontes de charts.', 'Chart search is turned off. Turn it on in Settings › Chart sources.'));
  }

  // ------------------------------------------------------------ biblioteca

  /** Instalações cujo arquivo ainda existe. */
  installs(): InstallRecord[] {
    return this.records.filter((r) => existsSync(r.path));
  }

  provisional(library: LibrarySnapshot | null = this.opts.library()): LibraryEntry[] {
    return provisionalEntries(this.installs(), library);
  }

  refs(): ConfirmedReference[] {
    return installReferences(this.installs());
  }

  // ------------------------------------------------------------ busca

  /** Busca e classifica para uma música; não baixa nada. */
  async search(want: ChartWant, o: { fresh?: boolean; signal?: AbortSignal; text?: string } = {}): Promise<SearchOutcome> {
    const query = (o.text ?? searchText(want)).trim();
    this.fake?.setWant(want);
    const page = await this.provider.search(query, { perPage: 50, ...(o.fresh ? { fresh: true } : {}), ...(o.signal ? { signal: o.signal } : {}) });
    return this.classify(want, query, page.found, page.charts);
  }

  private classify(want: ChartWant, query: string, found: number, charts: RemoteChart[]): SearchOutcome {
    for (const c of charts) this.remember(c);
    const result = rankCharts(want, charts);
    const lib = this.opts.library();
    const owned = new OwnedIndex([...(lib?.entries ?? []), ...this.provisional(lib)], this.installs());
    return {
      query,
      found,
      ranked: result.ranked.map((r) => ({ ...r, owned: owned.of(r.chart) })),
      excluded: result.excluded.map((x) => ({ ...x, owned: owned.of(x.chart) })),
    };
  }

  /**
   * A MESMA chart indicada pelo arquivo de dicas de uma campanha compartilhada, pela busca avançada
   * por hash (md5; depois chartHash). Devolve null quando ela não existe mais no Encore, e o
   * chamador cai na busca normal.
   */
  private async searchByHint(want: ChartWant, hint: ChartHint, fresh?: boolean): Promise<SearchOutcome | null> {
    const tries = [...(hint.md5 ? [{ md5: [hint.md5] }] : []), ...(hint.chartHash ? [{ chartHash: [hint.chartHash] }] : [])];
    this.fake?.setWant(want);
    for (const h of tries) {
      let charts: RemoteChart[];
      try {
        charts = (await this.provider.findByHash(h, fresh ? { fresh: true } : {})).charts;
      } catch (e) {
        // Pedido recusado ou resposta estranha: segue para a busca normal. Limite/rede/ocupado sobem.
        if (e instanceof ChartSourceError && (e.kind === 'bad-request' || e.kind === 'too-broad' || e.kind === 'response')) return null;
        throw e;
      }
      const same = charts.filter((c) => hintRelation(hint, c) === 'exact');
      // A consulta devolvida é o texto normal: "Buscar" na interface traz as outras versões.
      if (same.length) return this.classify(want, searchText(want), same.length, same);
    }
    return null;
  }

  /**
   * Busca para a interface (exige o recurso ativado). Com `hint` (campanha compartilhada), procura
   * antes a mesma chart por hash; um texto editado pelo usuário faz sempre a busca normal.
   */
  async searchDTO(want: ChartWant, o: { text?: string; fresh?: boolean; hint?: ChartHint | null } = {}): Promise<ChartSearchDTO> {
    this.assertEnabled();
    const text = o.text?.replace(/[\u0000-\u001f]/g, ' ').trim();
    const hint = o.hint ?? null;
    const byHint = hint && !text ? await this.searchByHint(want, hint, o.fresh) : null;
    const r = byHint ?? (await this.search(want, { ...(text ? { text } : {}), ...(o.fresh ? { fresh: true } : {}) }));
    const rel = (c: RemoteChart) => (hint ? hintRelation(hint, c) : null);
    // A dica do autor pesa mais que o texto: a mesma chart (ou ela atualizada) sobe para o topo com confiança alta.
    const ranked = r.ranked
      .map((x) => {
        const shared = rel(x.chart);
        if (!shared) return { ...x, shared };
        const why =
          shared === 'exact'
            ? tx('Mesma chart usada por quem compartilhou a campanha', 'Same chart used by whoever shared the campaign')
            : tx('Mesma chart da campanha compartilhada, atualizada pelo charter depois', 'Same chart as the shared campaign, updated by the charter since');
        return { ...x, shared, confidence: 'high' as const, reasons: [why, ...x.reasons] };
      })
      .sort((a, b) => Number(!!b.shared) - Number(!!a.shared));
    const top = ranked.find((x) => x.shared && !ownedAlready(x.owned)) ?? preselect({ ranked, excluded: [] });
    const status = !hint ? null : ranked.some((x) => x.shared === 'exact') ? 'exact' : ranked.some((x) => x.shared === 'updated') ? 'updated' : 'none';
    return {
      query: r.query,
      want: { title: want.title, artist: want.artist, instrument: want.instrument },
      found: r.found,
      results: ranked.map((x) => ({ ...resultDTO(x, want, top?.chart.chartId === x.chart.chartId), shared: x.shared })),
      excluded: r.excluded.map((x) => ({ chartId: x.chart.chartId, title: x.chart.title, artist: x.chart.artist, charter: x.chart.charter, reason: x.reason, shared: rel(x.chart) })),
      rhythmVerse: rhythmVerseLink(want),
      hint: hint && status ? { title: hint.title, artist: hint.artist, charter: hint.charter, found: status } : null,
    };
  }

  private remember(c: RemoteChart): void {
    this.known.delete(c.chartId);
    this.known.set(c.chartId, c);
    while (this.known.size > MAX_KNOWN) this.known.delete(this.known.keys().next().value as number);
  }

  /** Página da chart no Encore (só de charts vistas numa busca). */
  pageUrl(chartId: number): string {
    const c = this.known.get(Number(chartId));
    if (!c) throw new ChartSourceError('bad-request', tx('Faça a busca de novo.', 'Search again.'));
    return c.pageUrl;
  }

  // ------------------------------------------------------------ downloads

  /**
   * Enfileira a instalação de uma chart vista numa busca, no destino configurado.
   * `campaign`: nome do jogo/campanha de onde veio a busca; vira a subpasta quando `folderPerCampaign`.
   */
  install(chartId: number, o: { campaign?: string | null } = {}): DownloadJobDTO[] {
    this.assertEnabled();
    if (this.historyError) throw new InstallError('disk', this.historyError);
    const chart = this.known.get(Number(chartId));
    if (!chart) throw new ChartSourceError('bad-request', tx('Essa chart não veio de uma busca recente. Busque de novo.', 'That chart did not come from a recent search. Search again.'));
    const dest = this.settings.destDir;
    if (!dest) throw new InstallError('no-dir', tx('Escolha a pasta de destino em Configurações › Fontes de charts.', 'Choose the destination folder in Settings › Chart sources.'));
    this.installer.checkDestination(dest);
    const subDir = this.settings.folderPerCampaign && o.campaign ? campaignFolderName(o.campaign) || null : null;
    this.queue.add(chart, dest, { noVideo: this.settings.noVideo, subDir });
    return this.jobsDTO();
  }

  enqueue(chart: RemoteChart, destDir: string, o: { noVideo?: boolean } = {}): string {
    return this.queue.add(chart, destDir, o);
  }

  jobs(): DownloadJob[] {
    return this.queue.list();
  }

  jobsDTO(): DownloadJobDTO[] {
    return this.queue.list().map((j) => ({
      id: j.id,
      chartId: j.chart.chartId,
      title: j.chart.title,
      artist: j.chart.artist,
      charter: j.chart.charter,
      state: j.state,
      received: j.received,
      total: j.total,
      attempts: j.attempts,
      error: j.error,
      path: j.path,
    }));
  }

  /** Espera a fila esvaziar e recarrega o histórico. */
  async settled(): Promise<void> {
    await this.queue.idle();
    await this.load();
  }

  installsDTO(): InstallDTO[] {
    const pendingIds = new Set(this.provisional().map((e) => e.provisional!.installId));
    return this.records
      .map((r) => ({
        id: r.id,
        chartId: r.chartId,
        title: stripRichTextTags(r.song.name),
        artist: stripRichTextTags(r.song.artist),
        charter: stripRichTextTags(r.song.charter),
        path: r.path,
        size: r.size,
        installedAt: r.installedAt,
        pending: pendingIds.has(r.id),
        missing: !existsSync(r.path),
      }))
      .sort((a, b) => b.installedAt.localeCompare(a.installedAt));
  }

  async undo(installId: string): Promise<UndoOutcome> {
    const out = await this.installer.undo(installId);
    await this.load();
    this.opts.onChange?.();
    return out;
  }

  async clearCache(): Promise<number> {
    return this.cache.clear();
  }
}

function normalizeSettings(v: Partial<SourcesSettings> | null | undefined): SourcesSettings {
  const d = DEFAULT_SOURCES_SETTINGS;
  const dest = typeof v?.destDir === 'string' && v.destDir.trim() ? v.destDir.trim() : null;
  let destDir: string | null = null;
  if (dest) {
    try {
      destDir = statSync(dest).isDirectory() ? resolve(dest) : dest;
    } catch {
      destDir = dest;
    }
  }
  return {
    enabled: typeof v?.enabled === 'boolean' ? v.enabled : d.enabled,
    destDir,
    noVideo: typeof v?.noVideo === 'boolean' ? v.noVideo : d.noVideo,
    folderPerCampaign: typeof v?.folderPerCampaign === 'boolean' ? v.folderPerCampaign : d.folderPerCampaign,
  };
}

/** "Já tenho" que impede a pré-seleção (outra versão da música não impede). */
const ownedAlready = (o: Ownership | null) => o === 'installed' || o === 'same-chart';

function resultDTO(r: RankedChart & { owned: Ownership | null }, want: ChartWant, preselected: boolean): ChartResultDTO {
  const c = r.chart;
  return {
    chartId: c.chartId,
    title: c.title,
    artist: c.artist,
    album: c.album,
    year: c.year,
    charter: c.charter,
    lengthMs: c.lengthMs,
    hasVideo: c.hasVideo,
    origin: originLabel(c),
    originMatch: r.originMatch,
    confidence: r.confidence,
    support: r.support,
    difficulties: r.difficulties.length ? r.difficulties : targetDifficulties(c, want.instrument),
    instruments: (Object.keys(c.tracks) as SourceInstrument[]).filter((i) => (c.tracks[i]?.length ?? 0) > 0),
    drumType: c.drumType,
    hasVocals: c.hasVocals,
    reasons: r.reasons,
    owned: r.owned,
    preselected,
    pageUrl: c.pageUrl,
    shared: null,
  };
}

