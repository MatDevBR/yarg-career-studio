/**
 * Processo main: dono do estado (Studio), diálogos nativos e protocolo de mídia.
 * Segurança: renderer com sandbox + contextIsolation, sem Node; IPC com lista fechada de métodos;
 * navegação externa bloqueada; nada é escrito nas pastas do YARG (o @ycs/host recusa).
 */
import { app, BrowserWindow, clipboard, dialog, ipcMain, net, protocol, shell, type IpcMainInvokeEvent } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AiError, ChartSourceError, InstallError, RHYTHMVERSE_SONGS_PAGE, channelOf, DataTooNewError, FakeImageProvider, FakeTextProvider, fakeSteamGridDbFetch, MEDIA_SCHEME, SGDB_SECRET, MemorySecretStore, MigrationError, Studio, type StudioOptions } from '@ycs/services';
import { findInstalledCareers } from '@ycs/host';
import { localeFromSystem, tx } from '@ycs/core';
import { AI_PROGRESS_CHANNEL, IPC_CHANNEL, IPC_METHODS, LIBRARY_CHANNEL, SOURCES_CHANNEL, UPDATE_STATE_CHANNEL, type AppInfo, type IpcMethod, type IpcResult } from '../shared/ipc';
import { SafeStorageSecretStore } from './secrets';
import { UpdateController } from './update/updater';
import { LibrarySync } from './librarySync';

app.setName('YARG Career Studio');
/**
 * Produção × desenvolvimento: o app instalado (ou portátil) usa %APPDATA%\YARG Career Studio; o
 * código-fonte (npm run app, Abrir Career Studio.cmd) usa %APPDATA%\YARG Career Studio (dev). Assim
 * testar o código nunca toca os dados reais, e os dois podem ficar abertos ao mesmo tempo (o lock
 * de instância única é por pasta). Para testar com os dados reais: npm run dev:seed (copia).
 * A pasta de instalação nunca guarda dados: atualizar ou desinstalar não apaga nada daqui.
 */
const isDev = !app.isPackaged;
// YCS_DATA_DIR (testes/captura) isola TUDO: dados, logs, cache do Chromium e arquivos do updater
// ficam em <pasta>-userdata, nunca na pasta real do usuário.
const testDataDir = process.env['YCS_DATA_DIR'];
app.setPath('userData', testDataDir ? `${testDataDir}-userdata` : join(app.getPath('appData'), isDev ? 'YARG Career Studio (dev)' : 'YARG Career Studio'));
const isPortable = !!process.env['PORTABLE_EXECUTABLE_FILE'];

protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let studio: Studio;
let mainWindow: BrowserWindow | null = null;

let updates: UpdateController | null = null;
let librarySync: LibrarySync | null = null;

const dataDir = () => process.env['YCS_DATA_DIR'] ?? join(app.getPath('userData'), 'studio');
const secretsFile = () => join(app.getPath('userData'), 'secrets.bin');
/** Backups automáticos ficam fora da pasta de dados (com YCS_DATA_DIR: <pasta>-backups). */
/** Templates embutidos do Game Careers: resources/catalog/games no app instalado, catalog/ no código. */
const catalogDir = () => (app.isPackaged ? join(process.resourcesPath, 'catalog', 'games') : join(__dirname, '../../../../catalog/games'));
const backupsDir = () => (process.env['YCS_DATA_DIR'] ? `${process.env['YCS_DATA_DIR']}-backups` : join(app.getPath('userData'), 'backups'));

function appInfo(): AppInfo {
  return {
    version: app.getVersion(),
    channel: channelOf(app.getVersion()),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    mode: isDev ? 'dev' : isPortable ? 'portable' : 'installer',
    dataDir: dataDir(),
    backupsDir: backupsDir(),
    backupCreated: studio.dataReport?.backupDir ?? null,
    updatedFrom: studio.dataReport && !studio.dataReport.firstRun && studio.dataReport.previousAppVersion !== app.getVersion() ? studio.dataReport.previousAppVersion : null,
  };
}

function rendererUrl(hash = ''): { url?: string; file?: string; hash: string } {
  const dev = process.env['ELECTRON_RENDERER_URL'];
  if (dev) return { url: `${dev}${hash ? `#${hash}` : ''}`, hash };
  return { file: join(__dirname, '../renderer/index.html'), hash };
}

async function load(win: BrowserWindow, hash = '') {
  const target = rendererUrl(hash);
  if (target.url) await win.loadURL(target.url);
  else await win.loadFile(target.file!, target.hash ? { hash: target.hash } : {});
}

function isTrustedSender(e: IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? '';
  const dev = process.env['ELECTRON_RENDERER_URL'];
  return url.startsWith('file://') || (dev !== undefined && url.startsWith(dev));
}

const presetFilters = () => [{ name: tx('Campanha YARG', 'YARG campaign'), extensions: ['preset', 'json'] }];

type Handler = (...args: never[]) => Promise<unknown> | unknown;
function handlers(): Record<IpcMethod, Handler> {
  const win = () => mainWindow ?? undefined;
  return {
    'app.settings': () => studio.appSettings(),
    'app.setLocale': (locale: never) => studio.setLocale(locale),
    'app.info': () => appInfo(),
    'app.openDataFolder': async () => {
      const err = await shell.openPath(dataDir());
      if (err) throw new Error(err);
    },
    'updates.state': () => updates!.get(),
    'updates.check': () => updates!.check(true),
    'updates.download': () => updates!.download(),
    'updates.install': (mode: 'now' | 'on-quit') => updates!.install(mode === 'now' ? 'now' : 'on-quit'),
    'updates.postpone': () => updates!.postpone(),
    'updates.skip': (version: string) => updates!.skip(version),
    'updates.setAutoCheck': (enabled: boolean) => updates!.setAutoCheck(enabled),
    'projects.list': () => studio.listProjects(),
    'projects.get': (id: string) => studio.getProject(id),
    'projects.create': (input: Parameters<Studio['createProject']>[0]) => studio.createProject(input),
    'projects.importDialog': async () => {
      const r = await dialog.showOpenDialog(win()!, { title: tx('Importar campanha (.preset ou .json)', 'Import campaign (.preset or .json)'), filters: presetFilters(), properties: ['openFile'] });
      return r.canceled || !r.filePaths[0] ? null : studio.importPreset(r.filePaths[0]);
    },
    'projects.command': (id: string, cmd: Parameters<Studio['command']>[1]) => studio.command(id, cmd),
    'projects.undo': (id: string) => studio.undo(id),
    'projects.redo': (id: string) => studio.redo(id),
    'projects.duplicate': (id: string, name?: string) => studio.duplicateProject(id, name),
    'projects.remove': async (id: string) => {
      const r = await dialog.showMessageBox(win()!, {
        type: 'warning',
        buttons: [tx('Remover da estante', 'Remove from shelf'), tx('Cancelar', 'Cancel')],
        defaultId: 1,
        cancelId: 1,
        title: tx('Remover projeto', 'Remove project'),
        message: tx('Remover este projeto do Career Studio?', 'Remove this project from Career Studio?'),
        detail: tx('Apaga apenas o projeto salvo no Career Studio. Músicas, presets instalados e saves do YARG não são tocados.', 'Deletes only the project saved in Career Studio. Songs, installed presets and YARG saves are not touched.'),
      });
      if (r.response === 0) await studio.deleteProject(id);
    },
    'projects.backgroundDialog': async (id: string) => {
      const r = await dialog.showOpenDialog(win()!, { title: tx('Imagem de fundo do menu da carreira', 'Career menu background image'), filters: [{ name: tx('Imagens', 'Images'), extensions: ['png', 'jpg', 'jpeg'] }], properties: ['openFile'] });
      return r.canceled || !r.filePaths[0] ? null : studio.setBackground(id, r.filePaths[0]);
    },
    'projects.removeBackground': (id: string) => studio.removeBackground(id),
    'projects.exportDialog': async (id: string, draft: boolean, hints?: boolean) => {
      const vm = await studio.getProject(id);
      const safeName = (vm.summary.name || tx('campanha', 'campaign')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || tx('campanha', 'campaign');
      const r = await dialog.showSaveDialog(win()!, {
        title: tx('Exportar campanha', 'Export campaign'),
        defaultPath: join(app.getPath('documents'), `${safeName}.preset`),
        filters: [{ name: tx('Preset de carreira do YARG', 'YARG career preset'), extensions: ['preset'] }],
      });
      if (r.canceled || !r.filePath) return null;
      // O diálogo do sistema já confirmou a substituição de arquivo existente.
      return studio.exportProject(id, r.filePath, { draft, overwrite: true, hints: hints !== false });
    },
    'projects.chartHintsDialog': async (id: string) => {
      const r = await dialog.showOpenDialog(win()!, {
        title: tx('Dicas de charts da campanha', 'Campaign chart hints'),
        filters: [{ name: tx('Dicas de charts', 'Chart hints'), extensions: ['json'] }],
        properties: ['openFile'],
      });
      return r.canceled || !r.filePaths[0] ? null : studio.loadChartHints(id, r.filePaths[0]);
    },
    'projects.installed': async (id: string) => {
      const vm = await studio.getProject(id);
      return findInstalledCareers(vm.summary.presetId);
    },
    'catalog.list': async () => {
      await studio.catalog.load();
      return studio.catalog.list();
    },
    'catalog.detail': (id: string) => studio.catalog.detail(id),
    'catalog.check': (id: string, careerId: string, instrument: never) => studio.catalog.check(id, careerId, instrument),
    'catalog.preview': (input: never) => studio.catalog.preview(input),
    'catalog.create': (input: never) => studio.catalogCreate(input),
    'catalog.missingDialog': async (input: Parameters<Studio['catalogCreate']>[0], format: 'txt' | 'csv') => {
      const fmt = format === 'csv' ? 'csv' : 'txt';
      const list = studio.catalog.missingList(input, fmt);
      const r = await dialog.showSaveDialog(win()!, {
        title: tx('Exportar lista de músicas que faltam', 'Export list of missing songs'),
        defaultPath: join(app.getPath('documents'), list.suggestedName),
        filters: fmt === 'csv' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: tx('Texto', 'Text'), extensions: ['txt'] }],
      });
      if (r.canceled || !r.filePath) return null;
      // UTF-8 com BOM: o Excel e o Bloco de Notas abrem acentos corretamente.
      writeFileSync(r.filePath, '\uFEFF' + list.text, 'utf8');
      return { path: r.filePath, count: list.count };
    },
    'catalog.coverDialog': async (id: string) => {
      const r = await dialog.showOpenDialog(win()!, { title: tx('Capa do jogo (PNG ou JPEG)', 'Game cover (PNG or JPEG)'), filters: [{ name: tx('Imagens', 'Images'), extensions: ['png', 'jpg', 'jpeg'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return null;
      await studio.catalog.setCover(id, readFileSync(r.filePaths[0]));
      return studio.catalog.detail(id);
    },
    'catalog.removeCover': async (id: string) => {
      // Pelo serviço de capas: a busca automática não traz de volta uma capa removida.
      await studio.covers.removeCover(String(id ?? ''));
      return studio.catalog.detail(id);
    },
    'sources.status': () => studio.sources.status(),
    'sources.saveSettings': (patch: Parameters<Studio['sources']['saveSettings']>[0]) => {
      const p = patch && typeof patch === 'object' ? patch : {};
      // destDir: só uma das pastas de músicas conhecidas; outra pasta, só pelo diálogo do sistema.
      const { destDir, ...rest } = p;
      const known = studio.sources.status().songFolders;
      const pick = typeof destDir === 'string' && known.includes(destDir) ? { destDir } : {};
      return studio.sources.saveSettings({ ...rest, ...pick });
    },
    'sources.chooseDestDialog': async () => {
      const st = studio.sources.status();
      const r = await dialog.showOpenDialog(win()!, {
        title: tx('Pasta onde instalar as charts', 'Folder to install charts into'),
        ...(st.destDir ?? st.songFolders[0] ? { defaultPath: (st.destDir ?? st.songFolders[0])! } : {}),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (r.canceled || !r.filePaths[0]) return null;
      return studio.sources.saveSettings({ destDir: r.filePaths[0] });
    },
    'sources.search': async (input: { target: never; text?: string; fresh?: boolean }) => {
      const want = await studio.sourcesWant(input?.target);
      const hint = await studio.sourcesHint(input?.target);
      return studio.sources.searchDTO(want, { ...(typeof input?.text === 'string' ? { text: input.text.slice(0, 1000) } : {}), fresh: input?.fresh === true, hint });
    },
    // A subpasta vem do alvo (título do jogo ou nome da campanha), resolvido aqui; o renderer não manda caminhos.
    'sources.install': async (chartId: number, target?: never) => studio.sources.install(Number(chartId), { campaign: await studio.sourcesCampaign(target) }),
    'sources.jobs': () => studio.sources.jobsDTO(),
    'sources.cancel': (jobId: string) => (studio.sources.queue.cancel(String(jobId ?? '')), studio.sources.jobsDTO()),
    'sources.retry': (jobId: string) => (studio.sources.queue.retry(String(jobId ?? '')), studio.sources.jobsDTO()),
    'sources.clearFinished': () => (studio.sources.queue.clearFinished(), studio.sources.jobsDTO()),
    'sources.installs': () => studio.sources.installsDTO(),
    'sources.undo': async (installId: string) => {
      const r = await dialog.showMessageBox(win()!, {
        type: 'warning',
        buttons: [tx('Remover a chart', 'Remove the chart'), tx('Cancelar', 'Cancel')],
        defaultId: 1,
        cancelId: 1,
        title: tx('Desfazer instalação', 'Undo installation'),
        message: tx('Apagar o arquivo .sng instalado pelo Career Studio?', 'Delete the .sng file installed by Career Studio?'),
        detail: tx('Só é apagado se o arquivo ainda for exatamente o que foi instalado. Campanhas que usam essa música deixam de encontrá-la.', 'It is only deleted if the file is still exactly what was installed. Campaigns using this song will no longer find it.'),
      });
      if (r.response !== 0) return { outcome: 'unknown' as const, installs: studio.sources.installsDTO() };
      const outcome = await studio.sources.undo(String(installId ?? ''));
      return { outcome, installs: studio.sources.installsDTO() };
    },
    'sources.clearCache': () => studio.sources.clearCache(),
    'sources.openPage': async (chartId: number) => confirmOpenExternal(studio.sources.pageUrl(Number(chartId))),
    'sources.openRhythmVerse': async (copyText: string) => {
      clipboard.writeText(String(copyText ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 300));
      await confirmOpenExternal(RHYTHMVERSE_SONGS_PAGE, tx('O texto da busca foi copiado: cole no campo de busca do RhythmVerse.', 'The search text was copied: paste it into the RhythmVerse search box.'));
    },
    'covers.status': () => studio.covers.status(),
    'covers.setKey': (key: string) => studio.covers.setKey(String(key ?? '')),
    'covers.removeKey': () => studio.covers.removeKey(),
    'covers.test': () => studio.covers.test(),
    'covers.search': (term: string) => studio.covers.search(String(term ?? '')),
    'covers.grids': (gameId: number) => studio.covers.grids(Number(gameId)),
    'covers.setAuto': (enabled: boolean) => studio.covers.setAuto(enabled === true),
    'covers.autoFill': () => studio.covers.autoFill(),
    'covers.apply': async (input: Parameters<Studio['covers']['apply']>[0]) => {
      await studio.covers.apply(input);
      return studio.catalog.detail(String(input?.templateId ?? ''));
    },
    'catalog.openUserFolder': async () => {
      mkdirSync(studio.catalog.userDir, { recursive: true });
      const err = await shell.openPath(studio.catalog.userDir);
      if (err) throw new Error(err);
    },
    'library.get': () => studio.getLibrary(),
    'library.importDialog': async () => {
      const r = await dialog.showOpenDialog(win()!, { title: tx('Importar exportação de músicas do YARG (songs.json)', 'Import YARG song export (songs.json)'), filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return null;
      const lib = await studio.importLibrary(r.filePaths[0]);
      librarySync?.refresh();
      return lib;
    },
    'library.addReferencesDialog': async () => {
      const r = await dialog.showOpenDialog(win()!, {
        title: tx('Adicionar campanhas confirmadas no jogo', 'Add campaigns confirmed in game'),
        filters: presetFilters(),
        properties: ['openFile', 'multiSelections'],
      });
      if (r.canceled || r.filePaths.length === 0) return null;
      for (const p of r.filePaths) await studio.addReference(p);
      return studio.getLibrary();
    },
    'library.removeReference': (refId: string) => studio.removeReference(refId),
    'library.scan': () => studio.scanSongs(),
    'library.addScanFolderDialog': async () => {
      const r = await dialog.showOpenDialog(win()!, { title: tx('Pasta de músicas (a mesma configurada no YARG)', 'Songs folder (the same one set in YARG)'), properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      const current = studio.getLibrary().scan.folders;
      return studio.setScanFolders([...current, r.filePaths[0]]);
    },
    'library.removeScanFolder': (path: string) => studio.setScanFolders(studio.getLibrary().scan.folders.filter((f) => f !== path)),
    'library.unlinkSource': async () => {
      const lib = await studio.unlinkLibrarySource();
      librarySync?.refresh();
      return lib;
    },
    'ai.status': () => studio.ai.status(),
    'ai.setKey': (provider: never, key: string) => studio.ai.setKey(provider, key),
    'ai.removeKey': (provider: never) => studio.ai.removeKey(provider),
    'ai.testKey': (provider: never, kind: 'text' | 'image') => studio.ai.testKey(provider, kind),
    'ai.saveSettings': (patch: never) => studio.ai.saveSettings(patch),
    'ai.usage': () => studio.ai.usageHistory(),
    'ai.artists': () => studio.ai.artists(),
    'ai.artistCharts': (artist: string) => studio.ai.artistCharts(artist),
    'ai.listDossiers': () => studio.ai.listDossiers(),
    'ai.getDossier': (artist: string) => studio.ai.getDossier(artist),
    'ai.saveDossier': (input: never) => studio.ai.saveDossier(input),
    'ai.deleteDossier': (artist: string) => studio.ai.deleteDossier(artist),
    'ai.estimateDossier': (artist: string, mode: never) => studio.ai.estimateDossier(artist, mode),
    'ai.buildDossier': (jobId: string, artist: string, mode: never, confirm: boolean) => studio.ai.buildDossier(jobId, artist, mode, { confirmOverBudget: confirm === true }),
    'ai.estimatePlan': (input: never) => studio.ai.estimatePlan(input),
    'ai.planCampaign': (jobId: string, input: never, confirm: boolean) => studio.ai.planCampaign(jobId, input, { confirmOverBudget: confirm === true }),
    'ai.validateDraft': (draftId: string, plan: unknown) => studio.ai.validateDraft(draftId, plan),
    'ai.createFromDraft': (draftId: string, plan: unknown, stars: number) => studio.aiCreateFromDraft(draftId, plan, stars),
    'ai.estimateArt': (count: number) => studio.ai.estimateArt(count),
    'ai.generateArt': (jobId: string, projectId: string, prompts: string[], confirm: boolean, includeTitle: boolean) =>
      studio.ai.generateArt(jobId, projectId, prompts, { confirmOverBudget: confirm === true, includeTitle: includeTitle === true }),
    'ai.listArt': (projectId: string) => studio.ai.listArt(projectId),
    'ai.chooseArt': (projectId: string, name: string) => studio.aiChooseArt(projectId, name),
    'ai.deleteArt': (projectId: string, name: string) => studio.ai.deleteArt(projectId, name),
    'ai.cancel': (jobId: string) => studio.ai.cancel(jobId),
    'ai.chatDossierPrompt': (artist: string, depth: never) => studio.ai.chatDossierPrompt(artist, depth),
    'ai.importChatDossier': (artist: string, depth: never, text: string) => studio.ai.importChatDossier(artist, depth, String(text ?? '')),
    'ai.chatPlanPrompt': (input: never) => studio.ai.chatPlanPrompt(input),
    'ai.draftFromChat': (input: never, text: string) => studio.ai.draftFromChat(input, String(text ?? '')),
    'ai.finalArtPrompt': (projectId: string, prompt: string, includeTitle: boolean) => studio.ai.finalArtPrompt(projectId, prompt, { includeTitle: includeTitle === true }),
    'ai.artConcepts': (projectId: string) => studio.ai.artConcepts(projectId),
    'shell.copyText': (text: string) => {
      const t = String(text ?? '');
      if (t.length > 1_000_000) throw new Error(tx('Texto grande demais para copiar.', 'Text too large to copy.'));
      clipboard.writeText(t);
    },
    'shell.showItem': (path: string) => {
      shell.showItemInFolder(path);
    },
    'shell.openExternal': async (url: string) => confirmOpenExternal(url),
  };
}

async function confirmOpenExternal(url: string, note?: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(tx('Endereço inválido.', 'Invalid address.'));
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error(tx('Só links http(s) podem ser abertos.', 'Only http(s) links can be opened.'));
  const r = await dialog.showMessageBox(mainWindow!, {
    type: 'question',
    buttons: [tx('Abrir no navegador', 'Open in browser'), tx('Cancelar', 'Cancel')],
    defaultId: 0,
    cancelId: 1,
    title: tx('Abrir fonte externa', 'Open external source'),
    message: tx('Abrir este endereço no navegador?', 'Open this address in the browser?'),
    detail: note ? `${parsed.toString()}

${note}` : parsed.toString(),
  });
  if (r.response === 0) await shell.openExternal(parsed.toString());
}

function registerIpc() {
  const table = handlers();
  const allowed = new Set<string>(IPC_METHODS);
  ipcMain.handle(IPC_CHANNEL, async (e, method: string, args: unknown[]): Promise<IpcResult> => {
    if (!isTrustedSender(e)) return { ok: false, error: tx('Origem não confiável.', 'Untrusted origin.') };
    if (!allowed.has(method)) return { ok: false, error: tx(`Método desconhecido: ${method}`, `Unknown method: ${method}`) };
    try {
      const fn = table[method as IpcMethod] as (...a: unknown[]) => unknown;
      return { ok: true, value: await fn(...(Array.isArray(args) ? args : [])) };
    } catch (err) {
      const code = err instanceof AiError ? err.code : err instanceof ChartSourceError || err instanceof InstallError ? err.kind : undefined;
      return { ok: false, error: err instanceof Error ? err.message : String(err), ...(code ? { code } : {}) };
    }
  });
}

function registerMediaProtocol() {
  protocol.handle(MEDIA_SCHEME, async (req) => {
    try {
      const u = new URL(req.url);
      const [, projectId, ...rest] = u.pathname.split('/');
      const name = decodeURIComponent(rest.join('/'));
      const path =
        u.hostname === 'project' && projectId ? studio.mediaPath(projectId, name)
        : u.hostname === 'catalog' && projectId ? studio.catalog.coverPath(projectId)
        : null;
      if (!path) return new Response('not found', { status: 404 });
      return net.fetch(pathToFileURL(path).toString());
    } catch {
      return new Response('bad request', { status: 400 });
    }
  });
}

const devIcon = join(__dirname, '../../build/icon.png');

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#0a0c11',
    title: isDev ? 'YARG Career Studio (DEV)' : 'YARG Career Studio',
    autoHideMenuBar: true,
    // No app empacotado o ícone vem do .exe; no modo dev, do PNG gerado por scripts/make-icon.mjs.
    ...(!app.isPackaged && existsSync(devIcon) ? { icon: devIcon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('focus', () => librarySync?.onFocus());
  win.webContents.on('will-navigate', (e, url) => {
    const dev = process.env['ELECTRON_RENDERER_URL'];
    if (!(url.startsWith('file://') || (dev && url.startsWith(dev)))) e.preventDefault();
  });
  win.once('ready-to-show', () => {
    if (!process.env['YCS_CAPTURE_DIR']) win.show();
  });
  return win;
}

/** Modo de verificação: renderiza rotas e salva capturas PNG (usado no desenvolvimento). */
async function captureMode(dir: string) {
  // Cada item: "rota" ou "rota|seletor CSS a clicar depois de carregar" (separados por ";;").
  const routes = (process.env['YCS_CAPTURE_ROUTES'] ?? '/').split(';;');
  mkdirSync(dir, { recursive: true });
  const win = createWindow();
  mainWindow = win;
  const wait = () => new Promise((r) => setTimeout(r, Number(process.env['YCS_CAPTURE_DELAY'] ?? 1500)));
  for (const [i, item] of routes.entries()) {
    const [route, click] = item.split('|');
    // Recarrega do zero: trocar só o hash do mesmo arquivo manteria o estado da tela anterior.
    await win.loadURL('about:blank');
    await load(win, route ?? '/');
    await wait();
    // Passos separados por ">>": "seletor" clica; "text:Rótulo" clica no primeiro botão/link com esse texto;
    // "scroll:seletor" rola até o elemento; "fill:seletor@arquivo" preenche um campo com o conteúdo do arquivo;
    // "wait:ms" só espera.
    for (const step of (click ?? '').split('>>').map((s) => s.trim()).filter(Boolean)) {
      if (step.startsWith('wait:')) {
        await new Promise((r) => setTimeout(r, Number(step.slice(5)) || 1000));
        continue;
      }
      const fill = step.startsWith('fill:') ? step.slice(5).split('@') : null;
      const js = fill
        ? `(() => { const el = document.querySelector(${JSON.stringify(fill[0])}); if (!el) return false; const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set; set.call(el, ${JSON.stringify(readFileSync(fill.slice(1).join('@'), 'utf8'))}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`
        : step.startsWith('text:')
        ? `(() => { const t = ${JSON.stringify(step.slice(5))}; const el = [...document.querySelectorAll('button,a')].find((b) => b.textContent.includes(t) && !b.disabled); if (el) el.click(); return !!el; })()`
        : step.startsWith('scroll:')
          ? `(() => { const el = document.querySelector(${JSON.stringify(step.slice(7))}); if (el) el.scrollIntoView({ block: 'center' }); return !!el; })()`
          : `(() => { const el = document.querySelector(${JSON.stringify(step)}); if (el) el.click(); return !!el; })()`;
      const ok = await win.webContents.executeJavaScript(js);
      if (!ok) console.warn(`[captura] não encontrado: ${step}`);
      await wait();
    }
    const img = await win.webContents.capturePage();
    writeFileSync(join(dir, `${String(i).padStart(2, '0')}.png`), img.toPNG());
  }
  app.quit();
}

/**
 * Provedores de IA. YCS_AI_FAKE=1 só é aceito no modo de captura (verificação visual sem rede):
 * provedores falsos e chaves fictícias em memória. Fora disso, sempre os provedores reais.
 */
const fakeAi = () => !app.isPackaged && !!process.env['YCS_CAPTURE_DIR'] && process.env['YCS_AI_FAKE'] === '1';

/** SteamGridDB simulado (respostas e imagens fictícias), também só no modo de captura. */
/** Encore simulado (resultados e .sng fictícios), também só no modo de captura. */
const fakeSources = () => !app.isPackaged && !!process.env['YCS_CAPTURE_DIR'] && process.env['YCS_SOURCES_FAKE'] === '1';

const fakeCovers = () => !app.isPackaged && !!process.env['YCS_CAPTURE_DIR'] && process.env['YCS_COVERS_FAKE'] === '1';

async function studioOptions(): Promise<StudioOptions> {
  const opts = await baseStudioOptions();
  if (fakeCovers()) {
    await opts.secrets?.set(SGDB_SECRET, 'captura-chave-ficticia-0000');
    return { ...opts, coverFetch: fakeSteamGridDbFetch() };
  }
  return opts;
}

async function baseStudioOptions(): Promise<StudioOptions> {
  if (fakeAi()) {
    const secrets = new MemorySecretStore();
    const text = new FakeTextProvider();
    const image = new FakeImageProvider();
    return { secrets, aiProviders: { text: () => text, image: () => image } };
  }
  // Modo captura (verificação visual) nunca lê as chaves reais do usuário.
  if (process.env['YCS_CAPTURE_DIR']) return { secrets: new MemorySecretStore() };
  return { secrets: new SafeStorageSecretStore(secretsFile()) };
}

// Uma instância por pasta de dados: abrir de novo só traz a janela existente para frente.
const captureRun = !!process.env['YCS_CAPTURE_DIR'];
if (!captureRun && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(start);
}

async function start() {
  const capture = process.env['YCS_CAPTURE_DIR'];
  try {
    // Primeiro uso: idioma do Windows (pt* → português, senão inglês). Depois, o escolhido nas Configurações.
    studio = await Studio.open(dataDir(), {
      ...(await studioOptions()),
      catalogDir: catalogDir(),
      appVersion: app.getVersion(),
      ...(fakeSources() ? { sourcesFake: true } : {}),
      onSourcesChange: () => mainWindow?.webContents.send(SOURCES_CHANNEL, studio.sources.jobsDTO()),
      defaultLocale: localeFromSystem(process.env['YCS_LANG'] ?? app.getLocale()),
      // Versão dos dados + backup automático quando a versão do app muda (nunca no modo captura).
      ...(capture
        ? {}
        : { dataGuard: { appVersion: app.getVersion(), backupsDir: backupsDir(), extraFiles: process.env['YCS_DATA_DIR'] ? [] : [secretsFile()] } }),
    });
  } catch (e) {
    // Dados de versão mais nova, migração com falha (já restaurada) ou pasta ilegível: explica e fecha
    // sem tocar em nada.
    const known = e instanceof DataTooNewError || e instanceof MigrationError;
    dialog.showErrorBox(
      tx('YARG Career Studio não pôde abrir os dados', 'YARG Career Studio could not open the data'),
      [
        e instanceof Error ? e.message : String(e),
        '',
        `${tx('Pasta de dados', 'Data folder')}: ${dataDir()}`,
        `Backups: ${backupsDir()}`,
        ...(known ? [] : ['', tx('Veja docs/RELEASES.md › Recuperação.', 'See docs/RELEASES.md › Recovery.')]),
      ].join('\n'),
    );
    app.quit();
    return;
  }
  if (fakeAi()) {
    // Chaves fictícias (memória) pelo caminho normal: o primeiro provedor configurado vira o padrão.
    await studio.ai.setKey('anthropic', 'fake-key-para-captura-0000000000');
    await studio.ai.setKey('openai', 'fake-key-para-captura-1111111111');
    const s = await studio.ai.settings();
    await studio.ai.saveSettings({ image: { ...s.image, models: { ...s.image.models, openai: 'fake-image' } } });
  }
  studio.ai.onProgress((e) => mainWindow?.webContents.send(AI_PROGRESS_CHANNEL, e));
  registerMediaProtocol();
  updates = new UpdateController({
    studio,
    emit: (s) => mainWindow?.webContents.send(UPDATE_STATE_CHANNEL, s),
    logDir: join(app.getPath('userData'), 'logs'),
    portable: isPortable,
    // Captura só liga o updater com feed de teste (verificação visual do fluxo de atualização).
    disabledReason: isDev ? 'dev' : capture && !process.env['YCS_UPDATE_FEED_URL'] ? 'capture' : null,
  });
  registerIpc();
  // songs.json acompanhado: recarrega sozinho quando o YARG salva por cima.
  librarySync = new LibrarySync(studio, (r) => mainWindow?.webContents.send(LIBRARY_CHANNEL, r));
  librarySync.refresh();
  if (capture) {
    await updates.startup();
    return captureMode(capture);
  }
  mainWindow = createWindow();
  await load(mainWindow);
  await updates.startup();
}

app.on('window-all-closed', () => app.quit());
