/**
 * Preload (sandbox): expõe apenas chamadas tipadas ao main. Sem acesso a Node no renderer.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { IpcResult, YcsApi } from '../shared/ipc';

const CHANNEL = 'ycs:invoke';
const PROGRESS = 'ycs:ai-progress';
const UPDATE_STATE = 'ycs:update-state';
const SOURCES = 'ycs:sources';
const LIBRARY = 'ycs:library';

async function call(method: string, ...args: unknown[]): Promise<never> {
  const res = (await ipcRenderer.invoke(CHANNEL, method, args)) as IpcResult;
  if (!res.ok) throw Object.assign(new Error(res.error), { code: res.code });
  return res.value as never;
}

const api: YcsApi = {
  app: {
    settings: () => call('app.settings'),
    setLocale: (locale) => call('app.setLocale', locale),
    info: () => call('app.info'),
    openDataFolder: () => call('app.openDataFolder'),
  },
  updates: {
    state: () => call('updates.state'),
    check: () => call('updates.check'),
    download: () => call('updates.download'),
    install: (mode) => call('updates.install', mode),
    postpone: () => call('updates.postpone'),
    skip: (version) => call('updates.skip', version),
    setAutoCheck: (enabled) => call('updates.setAutoCheck', enabled),
    onState: (listener) => {
      const h = (_e: unknown, payload: Parameters<typeof listener>[0]) => listener(payload);
      ipcRenderer.on(UPDATE_STATE, h);
      return () => ipcRenderer.removeListener(UPDATE_STATE, h);
    },
  },
  projects: {
    list: () => call('projects.list'),
    get: (id) => call('projects.get', id),
    create: (input) => call('projects.create', input),
    importDialog: () => call('projects.importDialog'),
    command: (id, cmd) => call('projects.command', id, cmd),
    undo: (id) => call('projects.undo', id),
    redo: (id) => call('projects.redo', id),
    duplicate: (id, name) => call('projects.duplicate', id, name),
    remove: (id) => call('projects.remove', id),
    backgroundDialog: (id) => call('projects.backgroundDialog', id),
    removeBackground: (id) => call('projects.removeBackground', id),
    exportDialog: (id, draft, hints) => call('projects.exportDialog', id, draft, hints),
    chartHintsDialog: (id) => call('projects.chartHintsDialog', id),
    installed: (id) => call('projects.installed', id),
  },
  catalog: {
    list: () => call('catalog.list'),
    detail: (id) => call('catalog.detail', id),
    check: (id, careerId, instrument) => call('catalog.check', id, careerId, instrument),
    preview: (input) => call('catalog.preview', input),
    create: (input) => call('catalog.create', input),
    missingDialog: (input, format) => call('catalog.missingDialog', input, format),
    coverDialog: (id) => call('catalog.coverDialog', id),
    removeCover: (id) => call('catalog.removeCover', id),
    openUserFolder: () => call('catalog.openUserFolder'),
  },
  sources: {
    status: () => call('sources.status'),
    saveSettings: (patch) => call('sources.saveSettings', patch),
    chooseDestDialog: () => call('sources.chooseDestDialog'),
    search: (input) => call('sources.search', input),
    install: (chartId, target) => call('sources.install', chartId, target),
    jobs: () => call('sources.jobs'),
    cancel: (jobId) => call('sources.cancel', jobId),
    retry: (jobId) => call('sources.retry', jobId),
    clearFinished: () => call('sources.clearFinished'),
    installs: () => call('sources.installs'),
    undo: (installId) => call('sources.undo', installId),
    clearCache: () => call('sources.clearCache'),
    openPage: (chartId) => call('sources.openPage', chartId),
    openRhythmVerse: (copyText) => call('sources.openRhythmVerse', copyText),
    onJobs: (listener) => {
      const h = (_e: unknown, payload: Parameters<typeof listener>[0]) => listener(payload);
      ipcRenderer.on(SOURCES, h);
      return () => ipcRenderer.removeListener(SOURCES, h);
    },
  },
  covers: {
    status: () => call('covers.status'),
    setKey: (key) => call('covers.setKey', key),
    removeKey: () => call('covers.removeKey'),
    test: () => call('covers.test'),
    search: (term) => call('covers.search', term),
    grids: (gameId) => call('covers.grids', gameId),
    apply: (input) => call('covers.apply', input),
    setAuto: (enabled) => call('covers.setAuto', enabled),
    autoFill: () => call('covers.autoFill'),
  },
  library: {
    get: () => call('library.get'),
    importDialog: () => call('library.importDialog'),
    addReferencesDialog: () => call('library.addReferencesDialog'),
    removeReference: (refId) => call('library.removeReference', refId),
    scan: () => call('library.scan'),
    addScanFolderDialog: () => call('library.addScanFolderDialog'),
    removeScanFolder: (path) => call('library.removeScanFolder', path),
    unlinkSource: () => call('library.unlinkSource'),
    onChanged: (listener) => {
      const h = (_e: unknown, payload: Parameters<typeof listener>[0]) => listener(payload);
      ipcRenderer.on(LIBRARY, h);
      return () => ipcRenderer.removeListener(LIBRARY, h);
    },
  },
  ai: {
    status: () => call('ai.status'),
    setKey: (provider, key) => call('ai.setKey', provider, key),
    removeKey: (provider) => call('ai.removeKey', provider),
    testKey: (provider, kind) => call('ai.testKey', provider, kind),
    saveSettings: (patch) => call('ai.saveSettings', patch),
    usage: () => call('ai.usage'),
    artists: () => call('ai.artists'),
    artistCharts: (artist) => call('ai.artistCharts', artist),
    listDossiers: () => call('ai.listDossiers'),
    getDossier: (artist) => call('ai.getDossier', artist),
    saveDossier: (input) => call('ai.saveDossier', input),
    deleteDossier: (artist) => call('ai.deleteDossier', artist),
    estimateDossier: (artist, mode) => call('ai.estimateDossier', artist, mode),
    buildDossier: (jobId, artist, mode, confirm) => call('ai.buildDossier', jobId, artist, mode, confirm),
    estimatePlan: (input) => call('ai.estimatePlan', input),
    planCampaign: (jobId, input, confirm) => call('ai.planCampaign', jobId, input, confirm),
    validateDraft: (draftId, plan) => call('ai.validateDraft', draftId, plan),
    createFromDraft: (draftId, plan, stars) => call('ai.createFromDraft', draftId, plan, stars),
    estimateArt: (count) => call('ai.estimateArt', count),
    generateArt: (jobId, projectId, prompts, confirm, includeTitle) => call('ai.generateArt', jobId, projectId, prompts, confirm, includeTitle),
    listArt: (projectId) => call('ai.listArt', projectId),
    chooseArt: (projectId, name) => call('ai.chooseArt', projectId, name),
    deleteArt: (projectId, name) => call('ai.deleteArt', projectId, name),
    chatDossierPrompt: (artist, depth) => call('ai.chatDossierPrompt', artist, depth),
    importChatDossier: (artist, depth, text) => call('ai.importChatDossier', artist, depth, text),
    chatPlanPrompt: (input) => call('ai.chatPlanPrompt', input),
    draftFromChat: (input, text) => call('ai.draftFromChat', input, text),
    finalArtPrompt: (projectId, prompt, includeTitle) => call('ai.finalArtPrompt', projectId, prompt, includeTitle),
    artConcepts: (projectId) => call('ai.artConcepts', projectId),
    cancel: (jobId) => call('ai.cancel', jobId),
    onProgress: (listener) => {
      const h = (_e: unknown, payload: Parameters<typeof listener>[0]) => listener(payload);
      ipcRenderer.on(PROGRESS, h);
      return () => ipcRenderer.removeListener(PROGRESS, h);
    },
  },
  shell: {
    showItem: (path) => call('shell.showItem', path),
    openExternal: (url) => call('shell.openExternal', url),
    copyText: (text) => call('shell.copyText', text),
  },
};

contextBridge.exposeInMainWorld('ycs', api);
