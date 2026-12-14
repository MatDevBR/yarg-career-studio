/** Tipos de versão/atualização trocados entre main e renderer (só tipos e constantes). */

/** Onde as releases são publicadas (repo público só de binários; o código continua privado). */
export const RELEASES_OWNER = 'MatDevBR';
export const RELEASES_REPO = 'yarg-career-studio-releases';
export const RELEASES_PAGE = `https://github.com/${RELEASES_OWNER}/${RELEASES_REPO}/releases`;

export type ReleaseChannelName = 'alpha' | 'beta' | 'rc' | 'stable';

export interface AppInfo {
  version: string;
  channel: ReleaseChannelName;
  electron: string;
  chrome: string;
  /** installer = instalado pelo Setup (atualiza sozinho); portable = .exe portátil; dev = código-fonte. */
  mode: 'installer' | 'portable' | 'dev';
  dataDir: string;
  backupsDir: string;
  /** Backup criado nesta abertura (troca de versão), se houve. */
  backupCreated: string | null;
  /** Versão anterior quando esta abertura é a primeira depois de uma atualização. */
  updatedFrom: string | null;
}

export type UpdateStatus = 'disabled' | 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'verifying' | 'ready' | 'error';

export type UpdateErrorKind = 'offline' | 'no-releases' | 'download' | 'signature' | 'install' | 'other';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  /** Por que as atualizações estão desligadas nesta build (status 'disabled'). */
  disabledReason: 'dev' | 'no-key' | 'capture' | null;
  /** Portátil: só avisa e abre a página de download. */
  portable: boolean;
  checkOnStartup: boolean;
  available: { version: string; notes: string; date: string | null; sizeBytes: number | null; pageUrl: string } | null;
  progress: { percent: number; transferred: number; total: number; bytesPerSecond: number } | null;
  error: { kind: UpdateErrorKind; message: string } | null;
  lastCheckAt: string | null;
  /** Verificação automática achou versão nova: o renderer abre o diálogo (uma vez por abertura). */
  prompt: boolean;
  installOnQuit: boolean;
  /** A instalação iniciada na última sessão não terminou (versão alvo). */
  previousInstallFailed: string | null;
  /** Feed e chave de teste ativos (YCS_UPDATE_FEED_URL + YCS_UPDATE_PUBKEY). */
  testFeed: boolean;
}
